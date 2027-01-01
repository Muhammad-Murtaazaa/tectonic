// CLI for external dataset ingestion (see README.md in this folder).
//
//   tsx packages/training/ingest/cli.ts --config spec.json [--out DIR]
//       [--merge-into packages/training/data/sft]
//       [--allow-unverifiable-patches]
//
// Reads the spec, loads rows (local JSONL/CSV or Hugging Face), converts,
// runs the same gates as synthetic data (validate / dedupe / eval-leakage),
// writes <out>/<slug>-{train,val}.jsonl (full TrainExample rows, provenance
// included) + <slug>-report.json. With --merge-into, kept rows are ALSO
// appended to builder-model/onboard-model train+val in the SFT row shape
// ({id, task, language, category, messages} + meta source tagging), skipping
// any row whose messages already exist there. Exit 1 on missing/unknown
// licence, unreadable config/source, or zero kept rows.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_TRAIN_SEED, type TrainExample } from '../src/types';
import {
  assertSpec,
  convertRows,
  fetchHfRows,
  filterExamples,
  loadFileRows,
  messagesHash,
  slugify,
  splitTrainVal,
  type ExternalDatasetSpec,
} from './convert';

interface Args {
  config?: string;
  out?: string;
  mergeInto?: string;
  allowUnverifiablePatches: boolean;
  help: boolean;
}

function parseArgs(argv: string[]): Args {
  const args: Args = { allowUnverifiablePatches: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') args.help = true;
    else if (a === '--allow-unverifiable-patches') args.allowUnverifiablePatches = true;
    else if (a === '--config') args.config = argv[++i];
    else if (a === '--out') args.out = argv[++i];
    else if (a === '--merge-into') args.mergeInto = argv[++i];
    else throw new Error(`unknown argument: ${a} (try --help)`);
  }
  return args;
}

const HELP = `External dataset ingestion for Tectonic training.

Usage:
  tsx packages/training/ingest/cli.ts --config spec.json [--out DIR]
      [--merge-into packages/training/data/sft]
      [--allow-unverifiable-patches]

  --config PATH   ExternalDatasetSpec JSON (see example.config.json).
                  licence is REQUIRED and must permit training use;
                  missing/unknown licence exits 1 before anything is read.
  --out DIR       Output dir (default packages/training/ingest/out).
                  Writes <slug>-train.jsonl, <slug>-val.jsonl (90/10 seeded
                  split, full TrainExample rows) and <slug>-report.json.
  --merge-into DIR
                  Also append kept rows to <DIR>/builder-model-{train,val}.jsonl
                  (builder+change) or onboard-model-{train,val}.jsonl
                  (onboarding), SFT row shape + meta source tagging.
                  Rows already present (same messages hash) are skipped.
  --allow-unverifiable-patches
                  Keep change-patch rows that have no spec to guard-check
                  (tagged meta.guard_checked=false). Default: dropped.

Exit 1 on missing/unknown licence or zero kept rows. HF sources are public
datasets unless HF_TOKEN is set in the environment at runtime (never stored).
`;

const sortedRecord = (rec: Record<string, number>): Record<string, number> =>
  Object.fromEntries(Object.entries(rec).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));

const jsonl = (rows: string[]): string => (rows.length ? `${rows.join('\n')}\n` : '');

/** SFT row shape used by packages/training/data/sft (src/pipeline.ts),
 *  plus meta so source tagging survives the merge. Extra keys are ignored
 *  by scripts/train_common.py, which reads row["messages"]. */
const sftRow = (ex: TrainExample): string => JSON.stringify({
  id: ex.id,
  task: ex.task,
  language: ex.language,
  category: ex.category,
  messages: ex.messages,
  meta: ex.meta ?? {},
});

function existingHashes(dir: string, files: string[]): { hashes: Set<string>; counts: Record<string, number> } {
  const hashes = new Set<string>();
  const counts: Record<string, number> = {};
  for (const file of files) {
    const path = join(dir, file);
    counts[file] = 0;
    if (!existsSync(path)) continue;
    for (const line of readFileSync(path, 'utf8').split('\n')) {
      if (!line.trim()) continue;
      counts[file]++;
      try {
        const row = JSON.parse(line);
        if (Array.isArray(row?.messages)) hashes.add(messagesHash(row.messages));
      } catch { /* unparseable existing line: counted, not hashed */ }
    }
  }
  return { hashes, counts };
}

async function main(): Promise<number> {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log(HELP);
    return 0;
  }
  if (!args.config) throw new Error('--config spec.json is required (try --help)');

  const configPath = resolve(args.config);
  const spec = JSON.parse(readFileSync(configPath, 'utf8')) as ExternalDatasetSpec;
  assertSpec(spec); // licence gate: throws before any fetch/read of rows
  const slug = slugify(spec.name);
  const allowUnverifiable = args.allowUnverifiablePatches || spec.allowUnverifiablePatches === true;

  let rows: Record<string, any>[];
  const warnings: string[] = [];
  let hfApiLicence: string | string[] | undefined;
  let hfTotal: number | undefined;
  if (spec.source.kind === 'hf') {
    const fetched = await fetchHfRows(spec);
    rows = fetched.rows;
    warnings.push(...fetched.warnings);
    hfApiLicence = fetched.apiLicence;
    hfTotal = fetched.totalAvailable;
  } else {
    rows = loadFileRows(spec, dirname(configPath));
  }
  for (const w of warnings) console.warn(`WARNING: ${w}`);

  const converted = convertRows(spec, rows);
  const filtered = filterExamples(converted.examples, {
    allowUnverifiablePatches: allowUnverifiable,
  });
  const { train, val } = splitTrainVal(filtered.kept, `${DEFAULT_TRAIN_SEED}:external:${slug}`);

  const outDir = args.out
    ? resolve(args.out)
    : join(dirname(fileURLToPath(import.meta.url)), 'out');
  mkdirSync(outDir, { recursive: true });

  const report: Record<string, any> = {
    dataset: spec.name,
    slug,
    licence: spec.licence.trim(),
    task: spec.task,
    source: {
      kind: spec.source.kind,
      ...(spec.source.path ? { path: spec.source.path } : {}),
      ...(spec.source.hfId ? { hfId: spec.source.hfId } : {}),
      ...(spec.source.kind === 'hf'
        ? { config: spec.source.config ?? 'default', split: spec.source.split ?? 'train' }
        : {}),
      ...(spec.source.limit ? { limit: spec.source.limit } : {}),
      ...(hfApiLicence !== undefined ? { hf_card_licence: hfApiLicence } : {}),
      ...(hfTotal !== undefined ? { hf_rows_available: hfTotal } : {}),
    },
    warnings,
    attempted: converted.attempted,
    converted: converted.examples.length,
    dropped_convert: sortedRecord(converted.dropped),
    kept: filtered.kept.length,
    dropped_filter: sortedRecord(filtered.dropped),
    unverifiable_patches: {
      converted: converted.unverifiablePatches,
      kept: filtered.unverifiablePatchesKept,
      dropped: filtered.dropped.unverifiable_patch ?? 0,
      allow_unverifiable_patches: allowUnverifiable,
    },
    train: train.length,
    val: val.length,
  };

  if (!filtered.kept.length) {
    // Report only: never clobber a previous good ingest with empty files.
    writeFileSync(join(outDir, `${slug}-report.json`), `${JSON.stringify(report, null, 2)}\n`, 'utf8');
    console.error(
      `ingest ${slug}: 0 kept of ${converted.attempted} attempted ` +
      `(convert drops ${JSON.stringify(report.dropped_convert)}, ` +
      `filter drops ${JSON.stringify(report.dropped_filter)}). ` +
      `Report: ${join(outDir, `${slug}-report.json`)}`,
    );
    return 1;
  }

  writeFileSync(join(outDir, `${slug}-train.jsonl`), jsonl(train.map((ex) => JSON.stringify(ex))), 'utf8');
  writeFileSync(join(outDir, `${slug}-val.jsonl`), jsonl(val.map((ex) => JSON.stringify(ex))), 'utf8');

  if (args.mergeInto) {
    const mergeDir = resolve(args.mergeInto);
    mkdirSync(mergeDir, { recursive: true });
    const model = spec.task === 'onboarding' ? 'onboard-model' : 'builder-model';
    const files = [`${model}-train.jsonl`, `${model}-val.jsonl`];
    const { hashes, counts } = existingHashes(mergeDir, files);
    const merged: Record<string, { appended: number; skipped_duplicates: number; total_after: number }> = {};
    for (const [file, part] of [[files[0], train], [files[1], val]] as const) {
      let appended = 0;
      let skipped = 0;
      const lines: string[] = [];
      for (const ex of part) {
        const hash = messagesHash(ex.messages);
        if (hashes.has(hash)) { skipped++; continue; }
        hashes.add(hash);
        lines.push(sftRow(ex));
        appended++;
      }
      if (lines.length) appendFileSync(join(mergeDir, file), jsonl(lines), 'utf8');
      else if (!existsSync(join(mergeDir, file))) writeFileSync(join(mergeDir, file), '', 'utf8');
      merged[file] = {
        appended,
        skipped_duplicates: skipped,
        total_after: counts[file] + appended,
      };
    }
    report.merged_into = mergeDir;
    report.merged = merged;
    for (const [file, m] of Object.entries(merged)) {
      console.log(`merged ${file}: +${m.appended} appended, ${m.skipped_duplicates} duplicates skipped, ${m.total_after} rows total`);
    }
  }

  writeFileSync(join(outDir, `${slug}-report.json`), `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  console.log(
    `ingest ${slug} (${spec.task}, licence "${spec.licence.trim()}"): ` +
    `${converted.attempted} attempted -> ${converted.examples.length} converted -> ` +
    `${filtered.kept.length} kept (train ${train.length} / val ${val.length}); ` +
    `drops convert=${JSON.stringify(report.dropped_convert)} filter=${JSON.stringify(report.dropped_filter)}; ` +
    `unverifiable patches converted=${converted.unverifiablePatches} kept=${filtered.unverifiablePatchesKept}. ` +
    `Out: ${outDir}`,
  );
  return 0;
}

const invokedDirectly = process.argv[1]
  && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) {
  main()
    .then((code) => { process.exitCode = code; })
    .catch((err) => {
      console.error(`ingest failed: ${String(err?.message ?? err)}`);
      process.exitCode = 1;
    });
}
