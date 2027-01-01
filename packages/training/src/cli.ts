// CLI: tsx packages/training/src/cli.ts [--seed S] [--out DIR]
//        [--builder N] [--change N] [--onboarding N]
// Prints a summary table and exits 1 when dataset targets are missed:
// kept builder<1950 / change<2950 / onboarding<1500, synthetic builder+change
// outside 3000-5000, onboarding >3000, Urdu+Roman Urdu <30%
// of change or onboarding, any eval leakage in kept data, or the v3.1
// train-ready auxiliary contract broken (missing allowlist file, kept
// aux rows != expected target, function mix != 319, excluded-source rows
// in a mix). CORD is optional: absent is fine, present-but-empty is not.
import { pathToFileURL } from 'node:url';
import { BUNDLE_NAME, DATASET_VERSION, runPipeline, type PipelineOptions } from './pipeline';
import type { Task } from './types';

const TARGETS: Record<Task, number> = { builder: 1950, change: 2950, onboarding: 1500 };
const MIN_URDU_SHARE = 0.3;

export function parseArgs(argv: string[]): PipelineOptions {
  const opts: PipelineOptions = { counts: {} };
  const take = (flag: string, i: number): string => {
    const value = argv[i + 1];
    if (value === undefined || value.startsWith('--')) throw new Error(`${flag} needs a value`);
    return value;
  };
  const takeCount = (flag: string, i: number): number => {
    const n = Number(take(flag, i));
    if (!Number.isInteger(n) || n < 0) throw new Error(`${flag} needs a non-negative integer`);
    return n;
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    switch (arg) {
      case '--seed': opts.seed = take(arg, i++); break;
      case '--out': opts.outDir = take(arg, i++); break;
      case '--builder': opts.counts!.builder = takeCount(arg, i++); break;
      case '--change': opts.counts!.change = takeCount(arg, i++); break;
      case '--onboarding': opts.counts!.onboarding = takeCount(arg, i++); break;
      case '--help':
      case '-h':
        console.log('Usage: tsx packages/training/src/cli.ts [--seed S] [--out DIR] '
          + '[--builder N] [--change N] [--onboarding N]');
        process.exit(0);
        break;
      default:
        throw new Error(`unknown argument "${arg}" (try --help)`);
    }
  }
  return opts;
}

const pct = (part: number, whole: number): string =>
  whole ? `${((100 * part) / whole).toFixed(1)}%` : '—';

export function main(argv: string[] = process.argv.slice(2)): number {
  let stats;
  try {
    stats = runPipeline(parseArgs(argv));
  } catch (err: any) {
    console.error(`train:data failed: ${String(err?.message ?? err)}`);
    return 1;
  }

  console.log(`Tectonic training data ${DATASET_VERSION} (supersedes v2-deterministic; v0 DO-NOT-TRAIN) — seed "${stats.seed}" -> ${stats.outDir}`);
  console.log(`bundle: ${BUNDLE_NAME} · same seed + same generator code => identical dataset hash`);
  console.log('');
  console.log('task        kept   train    val   en      ur      ur-Latn  ur+roman');
  for (const task of ['builder', 'change', 'onboarding'] as Task[]) {
    const s = stats.tasks[task];
    const urdu = (s.by_language.ur ?? 0) + (s.by_language['ur-Latn'] ?? 0);
    console.log(
      `${task.padEnd(11)} ${String(s.kept).padStart(5)} ${String(s.train).padStart(6)} `
      + `${String(s.val).padStart(6)}  ${pct(s.by_language.en ?? 0, s.kept).padStart(6)}  `
      + `${pct(s.by_language.ur ?? 0, s.kept).padStart(6)}  `
      + `${pct(s.by_language['ur-Latn'] ?? 0, s.kept).padStart(7)}  ${pct(urdu, s.kept).padStart(7)}`,
    );
  }
  console.log(`${'total'.padEnd(11)} ${String(stats.totals.kept).padStart(5)} `
    + `${String(stats.totals.train).padStart(6)} ${String(stats.totals.val).padStart(6)}`);
  console.log('');

  for (const task of ['builder', 'change', 'onboarding'] as Task[]) {
    const s = stats.tasks[task];
    const drops: string[] = [];
    const genDropped = Object.values(s.generator_dropped).reduce((a, b) => a + b, 0);
    if (genDropped) {
      drops.push(`generator ${genDropped} (${Object.entries(s.generator_dropped)
        .map(([k, v]) => `${k}:${v}`).join(', ')})`);
    }
    if (s.invalid) {
      drops.push(`invalid ${s.invalid} (${Object.entries(s.invalid_by_reason)
        .map(([k, v]) => `${k}:${v}`).join(', ')})`);
    }
    if (s.deduped) drops.push(`deduped ${s.deduped}`);
    if (s.leakage_dropped) drops.push(`leakage ${s.leakage_dropped}`);
    console.log(`${task}: attempted ${s.attempted}, generated ${s.generated}`
      + (drops.length ? `, dropped — ${drops.join('; ')}` : ', no drops'));
  }
  console.log(`eval fingerprints: ${stats.leakage.eval_fingerprints}, `
    + `leakage dropped: ${stats.leakage.dropped}, kept overlap: ${stats.leakage.kept_overlap}`);
  const aux = stats.auxiliary;
  console.log(`auxiliary (train-ready allowlist): ${aux.kept_rows} kept of ${aux.input_rows} input `
    + `(train ${aux.train_rows} / val ${aux.val_rows}), dropped ${JSON.stringify(aux.dropped_by_reason)}`);
  for (const f of aux.per_file) {
    console.log(`  ${f.file} -> ${f.model}: ${f.present ? `${f.kept} kept (train ${f.train} / val ${f.val})` : 'absent'}`
      + `${f.expected_rows !== null ? `, expected ${f.expected_rows}` : ' (optional)'}`);
  }
  if (aux.function_mix) {
    console.log(`function mix: ${aux.function_mix.rows} rows = `
      + `${(aux.function_mix.ratio_of_core * 100).toFixed(1)}% of core builder+change `
      + `${aux.function_mix.core_builder_change} (single number; When2Call excluded)`);
  }
  for (const [label, m] of [['builder-model', stats.mixes.builder_model],
    ['onboard-model', stats.mixes.onboard_model]] as const) {
    console.log(`${label} mix: core ${m.core_total} + auxiliary ${m.auxiliary_total} = ${m.total} `
      + `(aux ${(m.auxiliary_ratio_of_core * 100).toFixed(1)}% of core; `
      + `train ${m.train.total}, val ${m.val.total})`);
  }
  console.log(`excluded/reference: ${stats.excluded.total_rows} rows listed, `
    + `${stats.excluded.in_mixes} in mixes, in dataset hash: ${stats.excluded.in_dataset_hash}`);
  console.log(`dataset hash: ${stats.dataset_hash} (${stats.hash_method})`);
  console.log('');

  const failures: string[] = [];
  for (const task of ['builder', 'change', 'onboarding'] as Task[]) {
    const s = stats.tasks[task];
    if (s.kept < TARGETS[task]) {
      failures.push(`${task} kept ${s.kept} < target ${TARGETS[task]}`);
    }
    if (task !== 'builder') {
      const urdu = (s.by_language.ur ?? 0) + (s.by_language['ur-Latn'] ?? 0);
      const share = s.kept ? urdu / s.kept : 0;
      if (share < MIN_URDU_SHARE) {
        failures.push(`${task} ur+ur-Latn ${pct(urdu, s.kept)} < 30%`);
      }
    }
  }
  const synthetic = stats.tasks.builder.kept + stats.tasks.change.kept;
  if (synthetic < 3000 || synthetic > 5000) {
    failures.push(`synthetic builder+change ${synthetic} outside 3000-5000 (dataset strategy)`);
  }
  if (stats.tasks.onboarding.kept > 3000) {
    failures.push(`onboarding kept ${stats.tasks.onboarding.kept} > 3000 (dataset strategy)`);
  }
  if (stats.leakage.kept_overlap > 0) {
    failures.push(`eval leakage in kept data: ${stats.leakage.kept_overlap}`);
  }
  // v3.1 train-ready auxiliary contract (coordinator regen gate).
  if (!aux.present) {
    failures.push('auxiliary/ absent: v3.1 mixes would be core-only');
  }
  for (const file of aux.missing_expected) {
    failures.push(`train-ready auxiliary file missing: auxiliary/${file}`);
  }
  for (const f of aux.per_file) {
    if (f.present && f.expected_rows !== null && f.kept !== f.expected_rows) {
      failures.push(`auxiliary/${f.file} kept ${f.kept} != expected ${f.expected_rows} `
        + `(dropped ${JSON.stringify(f.dropped_by_reason)})`);
    }
    if (f.present && f.optional && f.kept === 0) {
      failures.push(`auxiliary/${f.file} present but 0 rows kept `
        + `(dropped ${JSON.stringify(f.dropped_by_reason)}) — fix it or remove the file`);
    }
  }
  if (aux.function_mix && aux.function_mix.rows !== 319) {
    failures.push(`function mix ${aux.function_mix.rows} != 319 (single v3.1 number)`);
  }
  if (stats.mixes.excluded_source_rows > 0) {
    failures.push(`excluded-source rows in mixes: ${stats.mixes.excluded_source_rows}`);
  }

  if (failures.length) {
    console.error('TARGETS MISSED:');
    for (const f of failures) console.error(`  - ${f}`);
    return 1;
  }
  console.log('All targets met.');
  return 0;
}

const invokedAsScript = process.argv[1]
  && import.meta.url === pathToFileURL(process.argv[1]).href;
if (invokedAsScript) process.exit(main());
