// Training-data pipeline (docs/06 §8): generate -> validate -> dedupe ->
// leakage-check vs frozen eval -> stratified 90/10 split -> JSONL export +
// stats.json + DATA_CARD.md.
//
// Deterministic by construction: same seed => byte-identical files and
// hashes on any machine. No timestamps, no absolute paths, no Math.random
// in any output; map keys are sorted before serialization.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateBuilder } from './gen-builder';
import { generateChange } from './gen-change';
import { generateOnboarding } from './gen-onboarding';
import { canonicalJson, evalFingerprints, leakageReason, sha256, templateFamilyOverlap } from './leakage';
import { rngFor, shuffle } from './prng';
import { DEFAULT_TRAIN_SEED, type GenResult, type Task, type TrainExample } from './types';
import { validateExample } from './validate';
import {
  assertFunctionMixCap, auxLeakageReason, isExcludedAuxSource, validateAuxExample,
} from './aux-validate';

export interface PipelineOptions {
  seed?: string;
  /** Output directory; default packages/training/data (repo-relative). */
  outDir?: string;
  counts?: { builder?: number; change?: number; onboarding?: number };
}

export interface TaskStats {
  requested: number;
  attempted: number;
  generated: number;
  generator_dropped: Record<string, number>;
  invalid: number;
  invalid_by_reason: Record<string, number>;
  deduped: number;
  leakage_dropped: number;
  leakage_by_reason: Record<string, number>;
  kept: number;
  train: number;
  val: number;
  by_language: Record<string, number>;
  by_category: Record<string, number>;
  by_kind: Record<string, number>;
  /** Character lengths of kept rows (all messages joined / assistant only).
   * Real token max/p95 come from src/token-report.ts (needs the model
   * tokenizers); chars here are the pipeline-side proxy, labelled as such. */
  length_chars: { row_max: number; row_p95: number; assistant_max: number; assistant_p95: number };
}

export interface PipelineStats {
  seed: string;
  version: string;
  supersedes: string;
  bundle_name: string;
  hash_method: string;
  method: string;
  split: { train_ratio: number; val_ratio: number; stratification: string };
  leakage: { eval_fingerprints: number; dropped: number; kept_overlap: number;
    template_family_overlap: ReturnType<typeof templateFamilyOverlap> };
  tasks: Record<Task, TaskStats>;
  totals: { kept: number; train: number; val: number };
  /** Train-ready external auxiliary data (data/auxiliary/ allowlist only).
   * Core counts above are unchanged; auxiliary rows join only the
   * model-facing mixes (see `mixes`). Always present; `present:false`
   * when data/auxiliary/ is absent (core-only run). */
  auxiliary: AuxiliaryStats;
  /** data/auxiliary-excluded/ + data/reference/: listed for the data card,
   * never in mixes, never in the dataset hash / v3.1 bundle. */
  excluded: ExcludedStats;
  /** Model-facing train-ready mixes: core + allowlisted auxiliary. */
  mixes: MixesStats;
  files: Record<string, { rows: number; sha256: string }>;
  dataset_hash: string;
}

/** Dataset version emitted by this pipeline. v2-deterministic is superseded
 * by v3.1-deterministic; v0 remains DO-NOT-TRAIN. */
export const DATASET_VERSION = 'v3.1-deterministic';
export const SUPERSEDES = 'v3-deterministic (superseded); v2-deterministic (superseded); v1-deterministic (superseded); v0 DO-NOT-TRAIN';
/** Default seed (unchanged from v3; v3.1 is an auxiliary cleanup, core identical), re-exported from types.ts so the two cannot drift:
 * a plain `npm run train:data` regenerates v3.1. */
export const DATASET_SEED = DEFAULT_TRAIN_SEED;
/** Bundle the coordinator ships for GPU training (train-ready files only;
 * auxiliary-excluded/ and reference/ are not bundled). */
export const BUNDLE_NAME = 'tectonic-datasets-v3.1.zip';
/** dataset_hash = sha256 of the sorted "<relpath> <file-sha256>" lines for
 * every emitted file incl. DATA_CARD.md (stats.json excluded: it contains
 * the hash). Same seed + same generator code => byte-identical files and
 * therefore an identical dataset_hash on any machine. */
export const HASH_METHOD = 'sha256 over sorted "<relpath> <file-sha256>" lines (stats.json excluded)';

const TASKS: Task[] = ['builder', 'change', 'onboarding'];
const DEFAULT_COUNTS: Record<Task, number> = { builder: 2000, change: 3000, onboarding: 1700 };
const GENERATORS: Record<Task, (seed: string, count: number) => GenResult> = {
  builder: generateBuilder,
  change: generateChange,
  onboarding: generateOnboarding,
};

const sortedRecord = (rec: Record<string, number>): Record<string, number> =>
  Object.fromEntries(Object.entries(rec).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));

function countBy(examples: TrainExample[], key: (ex: TrainExample) => string): Record<string, number> {
  const rec: Record<string, number> = {};
  for (const ex of examples) rec[key(ex)] = (rec[key(ex)] ?? 0) + 1;
  return sortedRecord(rec);
}

const p95 = (xs: number[]): number =>
  xs.length ? [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(0.95 * xs.length))] : 0;
const lengthChars = (examples: TrainExample[]) => {
  const rows = examples.map((ex) => ex.messages.reduce((n, m) => n + m.content.length, 0));
  const asst = examples.map((ex) =>
    ex.messages.filter((m) => m.role === 'assistant').reduce((n, m) => n + m.content.length, 0));
  return {
    row_max: rows.length ? Math.max(...rows) : 0,
    row_p95: p95(rows),
    assistant_max: asst.length ? Math.max(...asst) : 0,
    assistant_p95: p95(asst),
  };
};

const kindOf = (ex: TrainExample): string =>
  String(ex.raw?.expect ?? ex.raw?.output?.kind ?? (ex.task === 'builder' ? 'plan' : 'dialogue'));

/**
 * Stratified 90/10 split: group by category+language, shuffle each stratum
 * with a seeded RNG (stable per stratum), take ~10% as val. Output order is
 * by hash(seed:id) so categories/languages interleave deterministically
 * instead of arriving in generator blocks.
 */
export function stratifiedSplit(
  examples: TrainExample[], seed: string, task: Task,
): { train: TrainExample[]; val: TrainExample[] } {
  const strata = new Map<string, TrainExample[]>();
  for (const ex of examples) {
    const key = `${ex.category}|${ex.language}`;
    const bucket = strata.get(key);
    if (bucket) bucket.push(ex);
    else strata.set(key, [ex]);
  }
  const train: TrainExample[] = [];
  const val: TrainExample[] = [];
  for (const key of [...strata.keys()].sort()) {
    const bucket = shuffle(rngFor(seed, 'split', task, key), strata.get(key)!);
    let valCount = Math.round(bucket.length * 0.1);
    if (bucket.length > 1) valCount = Math.min(valCount, bucket.length - 1);
    else valCount = 0;
    val.push(...bucket.slice(0, valCount));
    train.push(...bucket.slice(valCount));
  }
  const byHash = (a: TrainExample, b: TrainExample) => {
    const ha = sha256(`${seed}:${a.id}`);
    const hb = sha256(`${seed}:${b.id}`);
    return ha < hb ? -1 : ha > hb ? 1 : 0;
  };
  return { train: train.sort(byHash), val: val.sort(byHash) };
}

const sftRow = (ex: TrainExample): string => JSON.stringify({
  id: ex.id, task: ex.task, language: ex.language, category: ex.category, messages: ex.messages,
  // Auxiliary rows keep source/licence provenance in the mix file itself
  // (train_common.py ignores extra fields); core rows have no meta.
  ...(ex.meta ? { meta: ex.meta } : {}),
});
const rawRow = (ex: TrainExample): string => canonicalJson(ex);
const jsonl = (rows: string[]): string => (rows.length ? `${rows.join('\n')}\n` : '');

export type AuxModel = 'builder' | 'onboard';

/**
 * v3.1 train-ready auxiliary allowlist — the ONLY external files that join
 * the model mixes and the dataset hash. Everything else external lives in
 * data/auxiliary-excluded/ (off-domain / demo / superseded slices) or
 * data/reference/ (World Bank facts) and is listed in stats/card only.
 * `expected_rows` is the v3.1 target the CLI gate checks kept rows against;
 * CORD is optional (rebuilt grounded slice may be dropped entirely), so
 * the pipeline handles it present or absent.
 *
 * Count formula at target counts (core builder 2,000 + change 3,000 +
 * onboarding 1,700 kept):
 *   builder-model = 5,000 core + 319 function + 150 Donut (+ CORD grounded)
 *   onboard-model = 1,693 core + 80 MASSIVE + 100 Aya + 60 Tatoeba
 *     (aux 240 total, ~12% of onboard train; v3 was 600 / 26%)
 *   function mix  = 319 / 5,000 core builder+change = 6.4% (band 5-10%;
 *     v3.1 dropped the 81 Glaive/ToolACE no-call question-kind rows).
 * Each aux file splits 90/10 (stratified, seeded) before shuffling in, so
 * e.g. function-calling contributes ~287 train / ~32 val at target.
 */
export const TRAIN_READY_AUX_FILES = [
  { file: 'function-calling.jsonl', model: 'builder', aux_task: 'function-calling', expected_rows: 319, optional: false },
  { file: 'extra-invoices-donut.jsonl', model: 'builder', aux_task: 'invoice-extraction', expected_rows: 150, optional: false },
  { file: 'cord-bills.jsonl', model: 'builder', aux_task: 'bill-reading', expected_rows: null, optional: true },
  { file: 'massive-urdu.jsonl', model: 'onboard', aux_task: 'onboarding-aux', expected_rows: 80, optional: false },
  { file: 'aya-urdu.jsonl', model: 'onboard', aux_task: 'urdu-sft', expected_rows: 100, optional: false },
  { file: 'extra-tatoeba-en-ur.jsonl', model: 'onboard', aux_task: 'translation', expected_rows: 60, optional: false },
] as const;

export interface AuxFileStats {
  file: string;
  model: AuxModel;
  aux_task: string;
  present: boolean;
  optional: boolean;
  expected_rows: number | null;
  input_rows: number;
  kept: number;
  train: number;
  val: number;
  dropped: number;
  dropped_by_reason: Record<string, number>;
  by_source: Record<string, number>;
}

export interface AuxiliaryStats {
  present: boolean;
  /** Kept train-ready rows (the rows that join the mixes). */
  total_rows: number;
  input_rows: number;
  kept_rows: number;
  train_rows: number;
  val_rows: number;
  /** Train-ready files in the dataset hash: allowlisted .jsonl + manifests
   * + READMEs under auxiliary/. Ignored/excluded files never appear here. */
  files: Record<string, { rows: number; sha256: string }>;
  per_file: AuxFileStats[];
  /** Non-optional allowlist files absent from auxiliary/. */
  missing_expected: string[];
  /** Files under auxiliary/ that are NOT train-ready (not allowlisted):
   * excluded from mixes and hash, listed so a stale v2 file is visible. */
  ignored_files: { file: string; rows: number; reason: string }[];
  dropped_by_reason: Record<string, number>;
  leakage_dropped: number;
  deduped: number;
  invalid: number;
  excluded_source_dropped: number;
  length_chars: { row_max: number; row_p95: number; assistant_max: number; assistant_p95: number };
  /** Single function-mix number: kept function-calling rows in the mixes.
   * When2Call and the 81 no-call rows are excluded, so there is no second slice. */
  function_mix?: { rows: number; input_rows: number; core_builder_change: number;
    ratio_of_core: number; band_rows: [number, number] };
  datasets: { key: string; name: string; licence: string; aux_task: string;
    fetched: number; kept: number; file: string; status: string }[];
}

export interface ExcludedEntry {
  dir: string;
  file: string;
  rows: number;
  reason: string;
}

export interface ExcludedStats {
  present_dirs: string[];
  manifest_dirs: string[];
  total_rows: number;
  /** Invariants, asserted in tests: excluded/reference rows train nothing. */
  in_mixes: 0;
  in_dataset_hash: false;
  entries: ExcludedEntry[];
}

export interface MixPart {
  core: number;
  auxiliary: number;
  total: number;
  auxiliary_ratio_of_core: number;
  auxiliary_share_of_total: number;
  by_aux_file: Record<string, number>;
}

export interface MixesStats {
  builder_model: { train: MixPart; val: MixPart; core_total: number;
    auxiliary_total: number; total: number; auxiliary_ratio_of_core: number };
  onboard_model: { train: MixPart; val: MixPart; core_total: number;
    auxiliary_total: number; total: number; auxiliary_ratio_of_core: number };
  /** Recounted over emitted mix rows; must be 0. */
  excluded_source_rows: number;
}

interface AuxResult {
  stats: AuxiliaryStats;
  builder: { train: TrainExample[]; val: TrainExample[] };
  onboard: { train: TrainExample[]; val: TrainExample[] };
}

const ratio4 = (part: number, whole: number): number =>
  whole ? Number((part / whole).toFixed(4)) : 0;

function readJsonIfPresent(path: string): any {
  if (!existsSync(path)) return undefined;
  try { return JSON.parse(readFileSync(path, 'utf8')); } catch { return undefined; }
}

const countJsonlRows = (content: string): number =>
  content.split('\n').filter((l) => l.trim()).length;

/** CORD rows must be grounded: the bill text itself in the user turn, not
 * just an image reference the text model cannot see (v2's ungrounded
 * shape). Donut rows already carry the invoice text. */
function isUngroundedBill(ex: TrainExample): boolean {
  const user = ex.messages.filter((m) => m.role === 'user')
    .map((m) => m.content).join('\n').trim();
  try {
    const parsed = JSON.parse(user);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      && 'image_ref' in parsed) {
      const substantive = Object.keys(parsed)
        .filter((k) => !['image_ref', 'task'].includes(k));
      return substantive.length === 0;
    }
  } catch { /* plain bill text: grounded */ }
  return false;
}

/** v3.1: auxiliary no-call rows must not teach that the change agent's
 * {"kind":"question"} shape can hold arbitrary text. The 81 Glaive/ToolACE
 * no-call rows (51 with no question at all — haiku, dplyr prose) are
 * excluded; any aux row whose assistant JSON is kind=question without a
 * question mark is dropped here as a second line of defence. */
export function isQuestionKindWithoutQuestion(ex: TrainExample): boolean {
  const assistant = ex.messages.filter((m) => m.role === 'assistant').at(-1)?.content ?? '';
  try {
    const parsed = JSON.parse(assistant);
    if (parsed && typeof parsed === 'object' && parsed.kind === 'question') {
      const text = String(parsed.question ?? assistant);
      return !text.includes('?') && !text.includes('؟');
    }
  } catch { /* not JSON: not a question-kind row */ }
  return false;
}

/** v3.1: CORD answer values (item name/qty/price, subtotal, total) must
 * appear verbatim (case/whitespace-normalised) in the receipt text.
 * Rows with word-order scrambles or bad source values are dropped, so
 * 100% of kept CORD answer values are grounded in the input. Derived
 * fields (total_numeric, currency) are not literal receipt values. */
export function cordAnswerValuesUngrounded(ex: TrainExample): string[] {
  const norm = (s: unknown): string => String(s).toLowerCase().replace(/\s+/g, ' ').trim();
  const user = norm(ex.messages.filter((m) => m.role === 'user').map((m) => m.content).join('\n'));
  let ans: any;
  try { ans = JSON.parse(ex.messages.filter((m) => m.role === 'assistant').at(-1)?.content ?? ''); }
  catch { return ['unparseable_answer']; }
  const values: unknown[] = [];
  for (const item of Array.isArray(ans?.items) ? ans.items : []) {
    values.push(item?.name, item?.qty, item?.price);
  }
  values.push(ans?.subtotal, ans?.total);
  return values
    .filter((v) => v !== null && v !== undefined && String(v).trim() !== '')
    .map((v) => String(v))
    .filter((v) => !user.includes(norm(v)));
}

/** Stratified seeded 90/10 split for one aux file. Strata keep each
 * source/language/category (and MASSIVE scenario / Tatoeba direction)
 * represented in both splits in proportion. */
function auxSplit(
  rows: TrainExample[], seed: string, file: string,
): { train: TrainExample[]; val: TrainExample[] } {
  const strata = new Map<string, TrainExample[]>();
  for (const ex of rows) {
    const key = [ex.meta?.source_dataset ?? '', ex.language, ex.category,
      ex.meta?.scenario ?? '', ex.meta?.direction ?? ''].join('|');
    const bucket = strata.get(key);
    if (bucket) bucket.push(ex);
    else strata.set(key, [ex]);
  }
  const train: TrainExample[] = [];
  const val: TrainExample[] = [];
  for (const key of [...strata.keys()].sort()) {
    const bucket = shuffle(rngFor(seed, 'aux-split', file, key), strata.get(key)!);
    let valCount = Math.round(bucket.length * 0.1);
    if (bucket.length > 1) valCount = Math.min(valCount, bucket.length - 1);
    else valCount = 0;
    val.push(...bucket.slice(0, valCount));
    train.push(...bucket.slice(valCount));
  }
  return { train, val };
}

/**
 * Read train-ready auxiliary data. Only TRAIN_READY_AUX_FILES join the
 * mixes + dataset hash; any other file under auxiliary/ is ignored
 * (listed, not hashed, not trained on), so a pre-restructure v2 folder
 * degrades gracefully instead of silently training excluded slices.
 * Rows are validated (aux-validate), excluded-source-checked, deduped
 * against core + each other, and eval-leakage-checked; drops are counted
 * by reason. Absent auxiliary/ => core-only mixes, present:false.
 */
function readAuxiliary(
  outDir: string,
  seed: string,
  coreMessageHashes: Set<string>,
  fps: Set<string>,
  coreBuilderChangeKept: number,
): AuxResult {
  const auxDir = join(outDir, 'auxiliary');
  const present = existsSync(auxDir);
  const names = present ? readdirSync(auxDir).sort() : [];
  const allowlist = new Map<string, (typeof TRAIN_READY_AUX_FILES)[number]>(
    TRAIN_READY_AUX_FILES.map((f) => [f.file, f]),
  );

  const files: AuxiliaryStats['files'] = {};
  const ignored: AuxiliaryStats['ignored_files'] = [];
  for (const name of names) {
    const isDoc = /^(manifest.*\.json|README.*\.md)$/.test(name);
    if (!allowlist.has(name) && !isDoc) {
      const content = readFileSync(join(auxDir, name), 'utf8');
      ignored.push({
        file: name,
        rows: name.endsWith('.jsonl') ? countJsonlRows(content) : 0,
        reason: 'not in v3.1 train-ready allowlist — excluded from mixes and dataset hash',
      });
      continue;
    }
    const content = readFileSync(join(auxDir, name), 'utf8');
    files[`auxiliary/${name}`] = {
      rows: name.endsWith('.jsonl') ? countJsonlRows(content) : 0,
      sha256: sha256(content),
    };
  }

  const seen = new Set(coreMessageHashes); // dedupe vs core, then within aux
  const seenIds = new Set<string>();
  const perFile: AuxFileStats[] = [];
  const droppedTotal: Record<string, number> = {};
  const keptAll: TrainExample[] = [];
  const splits: Record<AuxModel, { train: TrainExample[]; val: TrainExample[] }> = {
    builder: { train: [], val: [] },
    onboard: { train: [], val: [] },
  };
  let functionInput = 0;
  let functionKept = 0;

  for (const spec of TRAIN_READY_AUX_FILES) {
    const path = join(auxDir, spec.file);
    const filePresent = present && existsSync(path);
    const droppedByReason: Record<string, number> = {};
    const drop = (reason: string) => {
      droppedByReason[reason] = (droppedByReason[reason] ?? 0) + 1;
      droppedTotal[reason] = (droppedTotal[reason] ?? 0) + 1;
    };
    let inputRows = 0;
    const kept: TrainExample[] = [];
    if (filePresent) {
      const lines = readFileSync(path, 'utf8').split('\n').filter((l) => l.trim());
      inputRows = lines.length;
      for (const line of lines) {
        let ex: TrainExample;
        try { ex = JSON.parse(line); } catch { drop('invalid_json'); continue; }
        // Second line behind the file allowlist: an excluded-source row
        // mis-filed into a train-ready file is dropped, never trained on.
        if (isExcludedAuxSource(ex, spec.file)) { drop('excluded_source'); continue; }
        ex.meta = { ...(ex.meta ?? {}) };
        if (ex.meta.aux_task === undefined) ex.meta.aux_task = spec.aux_task;
        else if (ex.meta.aux_task !== spec.aux_task) { drop('aux_task_mismatch'); continue; }
        ex.meta.aux_file = spec.file;
        ex.meta.train_ready = true;
        const errors = validateAuxExample(ex);
        if (errors.length) { drop(`invalid:${errors[0].split(':')[0]}`); continue; }
        if (spec.file === 'cord-bills.jsonl' && isUngroundedBill(ex)) {
          drop('ungrounded_image_ref_only');
          continue;
        }
        if (spec.file === 'cord-bills.jsonl' && cordAnswerValuesUngrounded(ex).length) {
          drop('cord_answer_value_not_in_receipt_text');
          continue;
        }
        if (isQuestionKindWithoutQuestion(ex)) {
          drop('question_kind_without_question');
          continue;
        }
        if (seenIds.has(ex.id)) { drop('duplicate_id'); continue; }
        const hash = sha256(canonicalJson(ex.messages));
        if (seen.has(hash)) { drop('duplicate_vs_core_or_aux'); continue; }
        const leak = auxLeakageReason(ex, fps);
        if (leak) { drop(`eval_leakage:${leak}`); continue; }
        seenIds.add(ex.id);
        seen.add(hash);
        kept.push(ex);
      }
    }
    const split = auxSplit(kept, seed, spec.file);
    splits[spec.model].train.push(...split.train);
    splits[spec.model].val.push(...split.val);
    keptAll.push(...kept);
    if (spec.file === 'function-calling.jsonl') {
      functionInput = inputRows;
      functionKept = kept.length;
    }
    perFile.push({
      file: spec.file,
      model: spec.model,
      aux_task: spec.aux_task,
      present: filePresent,
      optional: spec.optional,
      expected_rows: spec.expected_rows,
      input_rows: inputRows,
      kept: kept.length,
      train: split.train.length,
      val: split.val.length,
      dropped: inputRows - kept.length,
      dropped_by_reason: sortedRecord(droppedByReason),
      by_source: countBy(kept, (ex) => String(ex.meta?.source_dataset ?? 'unknown')),
    });
  }

  // Manifest dataset summary, filtered to train-ready files only (a stale
  // v2 manifest listing excluded slices must not re-advertise them).
  const datasets: AuxiliaryStats['datasets'] = [];
  for (const manifestName of ['manifest.json', 'manifest-extra.json']) {
    const manifest = present ? readJsonIfPresent(join(auxDir, manifestName)) : undefined;
    if (!Array.isArray(manifest?.datasets)) continue;
    for (const d of manifest.datasets) {
      const file = String(d.file ?? '');
      if (!allowlist.has(file)) continue;
      datasets.push({
        key: String(d.key ?? file),
        name: String(d.name ?? d.dataset ?? file),
        licence: String(d.licence ?? ''),
        aux_task: String(d.aux_task ?? allowlist.get(file)?.aux_task ?? ''),
        fetched: Number(d.fetched ?? 0),
        kept: Number(d.kept_after_dedupe_leakage ?? d.kept ?? 0),
        file,
        status: String(d.status ?? 'merged'),
      });
    }
  }

  let functionMix: AuxiliaryStats['function_mix'];
  if (functionKept > 0) {
    // Hard cap: 5-10% of kept core builder+change. One number only —
    // kept function-calling.jsonl rows (When2Call + no-call rows excluded).
    const cap = assertFunctionMixCap(functionKept, coreBuilderChangeKept);
    functionMix = {
      rows: functionKept,
      input_rows: functionInput,
      core_builder_change: coreBuilderChangeKept,
      ratio_of_core: ratio4(functionKept, coreBuilderChangeKept),
      band_rows: [cap.minRows, cap.maxRows],
    };
  }

  const sumReason = (pred: (r: string) => boolean): number =>
    Object.entries(droppedTotal).filter(([r]) => pred(r))
      .reduce((n, [, v]) => n + v, 0);
  const stats: AuxiliaryStats = {
    present,
    total_rows: keptAll.length,
    input_rows: perFile.reduce((n, f) => n + f.input_rows, 0),
    kept_rows: keptAll.length,
    train_rows: splits.builder.train.length + splits.onboard.train.length,
    val_rows: splits.builder.val.length + splits.onboard.val.length,
    files,
    per_file: perFile,
    missing_expected: perFile.filter((f) => !f.present && !f.optional).map((f) => f.file),
    ignored_files: ignored,
    dropped_by_reason: sortedRecord(droppedTotal),
    leakage_dropped: sumReason((r) => r.startsWith('eval_leakage')),
    deduped: sumReason((r) => r.startsWith('duplicate')),
    invalid: sumReason((r) => r.startsWith('invalid')),
    excluded_source_dropped: droppedTotal.excluded_source ?? 0,
    length_chars: lengthChars(keptAll),
    ...(functionMix ? { function_mix: functionMix } : {}),
    datasets,
  };
  return { stats, builder: splits.builder, onboard: splits.onboard };
}

const EXCLUDED_DEFAULT_REASONS: [RegExp, string][] = [
  [/taskmaster/i, 'excluded: English task-dialogue domain mismatch for SME onboarding'],
  [/banking/i, 'excluded: English banking-intent slice, off-domain for onboarding'],
  [/clinc/i, 'excluded: English intent/out-of-scope slice, off-domain for onboarding'],
  [/ai4i|uci/i, 'excluded: tabular UCI record slice, not an ERP dialogue/JSON task'],
  [/when2call/i, 'excluded: When2Call no-call slice — function mix stays one number (319)'],
  [/worldbank|world-bank/i, 'reference only: World Bank Pakistan facts, not SFT rows'],
  [/online-retail/i, 'excluded: Online Retail demo/testing sample, not SFT'],
];

/**
 * Scan auxiliary-excluded/ + reference/ for stats/data-card listing only.
 * Reasons come from each dir's manifest when present (tolerates absence
 * or malformed manifests during development); rows never join mixes or
 * the dataset hash.
 */
function readExcluded(outDir: string): ExcludedStats {
  const entries: ExcludedEntry[] = [];
  const presentDirs: string[] = [];
  const manifestDirs: string[] = [];
  for (const dir of ['auxiliary-excluded', 'reference']) {
    const abs = join(outDir, dir);
    if (!existsSync(abs)) continue;
    presentDirs.push(dir);
    const names = readdirSync(abs).sort();
    const reasons = new Map<string, string>();
    let sawManifest = false;
    for (const name of names.filter((n) => /^manifest.*\.json$/.test(n))) {
      const manifest = readJsonIfPresent(join(abs, name));
      if (!manifest) continue;
      sawManifest = true;
      const list = manifest.datasets ?? manifest.entries ?? manifest.files ?? [];
      if (Array.isArray(list)) {
        for (const d of list) {
          const file = String(d?.file ?? d?.name ?? '');
          const reason = d?.reason ?? d?.exclusion_reason ?? d?.excluded_reason
            ?? d?.notes ?? d?.training_use ?? d?.status;
          if (file && reason) reasons.set(file, String(reason));
        }
      }
      if (typeof manifest.reason === 'string') reasons.set('*', manifest.reason);
    }
    if (sawManifest) manifestDirs.push(dir);
    for (const name of names) {
      if (/^(manifest.*\.json|README.*\.md)$/.test(name)) continue;
      const content = readFileSync(join(abs, name), 'utf8');
      const fallback = EXCLUDED_DEFAULT_REASONS.find(([re]) => re.test(name))?.[1]
        ?? (dir === 'reference'
          ? 'reference only: not SFT training rows'
          : 'excluded from v3.1 train-ready mix (not in allowlist)');
      entries.push({
        dir,
        file: name,
        rows: name.endsWith('.jsonl') ? countJsonlRows(content) : 0,
        reason: reasons.get(name) ?? reasons.get('*') ?? fallback,
      });
    }
  }
  return {
    present_dirs: presentDirs,
    manifest_dirs: manifestDirs,
    total_rows: entries.reduce((n, e) => n + e.rows, 0),
    in_mixes: 0,
    in_dataset_hash: false,
    entries,
  };
}

function mixPart(core: TrainExample[], aux: TrainExample[]): MixPart {
  return {
    core: core.length,
    auxiliary: aux.length,
    total: core.length + aux.length,
    auxiliary_ratio_of_core: ratio4(aux.length, core.length),
    auxiliary_share_of_total: ratio4(aux.length, core.length + aux.length),
    by_aux_file: countBy(aux, (ex) => String(ex.meta?.aux_file ?? 'unknown')),
  };
}

function modelMix(
  core: { train: TrainExample[]; val: TrainExample[] },
  aux: { train: TrainExample[]; val: TrainExample[] },
): MixesStats['builder_model'] {
  const coreTotal = core.train.length + core.val.length;
  const auxTotal = aux.train.length + aux.val.length;
  return {
    train: mixPart(core.train, aux.train),
    val: mixPart(core.val, aux.val),
    core_total: coreTotal,
    auxiliary_total: auxTotal,
    total: coreTotal + auxTotal,
    auxiliary_ratio_of_core: ratio4(auxTotal, coreTotal),
  };
}

/** Run the full pipeline and write all outputs. Returns the stats object. */
export function runPipeline(opts: PipelineOptions = {}): PipelineStats & { outDir: string } {
  const seed = opts.seed ?? DATASET_SEED;
  const counts: Record<Task, number> = {
    builder: opts.counts?.builder ?? DEFAULT_COUNTS.builder,
    change: opts.counts?.change ?? DEFAULT_COUNTS.change,
    onboarding: opts.counts?.onboarding ?? DEFAULT_COUNTS.onboarding,
  };
  for (const task of TASKS) {
    if (!Number.isInteger(counts[task]) || counts[task] < 0) {
      throw new Error(`count for ${task} must be a non-negative integer, got ${counts[task]}`);
    }
  }
  // src/ -> packages/training/data, independent of the caller's cwd.
  const defaultOut = join(dirname(fileURLToPath(import.meta.url)), '..', 'data');
  const outDir = opts.outDir ? resolve(opts.outDir) : defaultOut;
  mkdirSync(join(outDir, 'sft'), { recursive: true });
  mkdirSync(join(outDir, 'raw'), { recursive: true });

  const fps = evalFingerprints();
  const seenMessages = new Set<string>(); // dedupe is global across tasks
  const splits = {} as Record<Task, { train: TrainExample[]; val: TrainExample[] }>;
  const keptAll: TrainExample[] = [];
  const taskStats = {} as Record<Task, TaskStats>;

  for (const task of TASKS) {
    const gen = GENERATORS[task](seed, counts[task]);

    // 1) Validate against schemas / plan closure / SafeApply guard+dry-run.
    const invalidByReason: Record<string, number> = {};
    let invalid = 0;
    const valid: TrainExample[] = [];
    for (const ex of gen.examples) {
      const errors = validateExample(ex);
      if (!errors.length) {
        valid.push(ex);
        continue;
      }
      invalid++;
      for (const bucket of new Set(errors.map((e) => e.split(':')[0]))) {
        invalidByReason[bucket] = (invalidByReason[bucket] ?? 0) + 1;
      }
    }

    // 2) Dedupe by sha256 of canonical messages JSON.
    let deduped = 0;
    const unique: TrainExample[] = [];
    for (const ex of valid) {
      const hash = sha256(canonicalJson(ex.messages));
      if (seenMessages.has(hash)) {
        deduped++;
        continue;
      }
      seenMessages.add(hash);
      unique.push(ex);
    }

    // 3) Leakage vs frozen eval sets — zero overlap required in kept data.
    const leakageByReason: Record<string, number> = {};
    const kept: TrainExample[] = [];
    for (const ex of unique) {
      const reason = leakageReason(ex, fps);
      if (reason) leakageByReason[reason] = (leakageByReason[reason] ?? 0) + 1;
      else kept.push(ex);
    }

    keptAll.push(...kept);

    // 4) Stratified 90/10 split.
    const split = stratifiedSplit(kept, seed, task);
    splits[task] = split;
    taskStats[task] = {
      requested: counts[task],
      attempted: gen.attempted,
      generated: gen.examples.length,
      generator_dropped: sortedRecord(gen.dropped ?? {}),
      invalid,
      invalid_by_reason: sortedRecord(invalidByReason),
      deduped,
      leakage_dropped: unique.length - kept.length,
      leakage_by_reason: sortedRecord(leakageByReason),
      kept: kept.length,
      train: split.train.length,
      val: split.val.length,
      by_language: countBy(kept, (ex) => ex.language),
      by_category: countBy(kept, (ex) => ex.category),
      by_kind: countBy(kept, kindOf),
      length_chars: lengthChars(kept),
    };
  }

  // --- Export ---------------------------------------------------------------
  const fileContents = new Map<string, { rows: number; content: string }>();
  const addFile = (rel: string, examples: TrainExample[], row: (ex: TrainExample) => string) => {
    fileContents.set(rel, { rows: examples.length, content: jsonl(examples.map(row)) });
  };
  for (const task of TASKS) {
    addFile(`sft/${task}-train.jsonl`, splits[task].train, sftRow);
    addFile(`sft/${task}-val.jsonl`, splits[task].val, sftRow);
    addFile(`raw/${task}-train.jsonl`, splits[task].train, rawRow);
    addFile(`raw/${task}-val.jsonl`, splits[task].val, rawRow);
  }
  // Train-ready auxiliary (allowlist only) + excluded/reference listing.
  // Aux rows are deduped vs core message hashes and leakage-checked
  // inside readAuxiliary; excluded dirs are scanned for the card only.
  const auxiliary = readAuxiliary(
    outDir, seed, seenMessages, fps,
    taskStats.builder.kept + taskStats.change.kept,
  );
  const excluded = readExcluded(outDir);

  // Model-facing train-ready mixes (v3.1): builder model = core
  // builder+change + builder aux (function-calling + Donut + CORD if
  // present); onboard model = core onboarding + onboard aux (MASSIVE +
  // Aya + Tatoeba). Aux rows arrive already split 90/10 per file; core
  // and aux are shuffled together with a seeded RNG. Per-task sft/raw
  // files above stay core-only.
  const builderCore = {
    train: [...splits.builder.train, ...splits.change.train],
    val: [...splits.builder.val, ...splits.change.val],
  };
  const mixRows: Record<string, TrainExample[]> = {};
  for (const part of ['train', 'val'] as const) {
    mixRows[`sft/builder-model-${part}.jsonl`] = shuffle(
      rngFor(seed, 'builder-model', part),
      [...builderCore[part], ...auxiliary.builder[part]],
    );
    mixRows[`sft/onboard-model-${part}.jsonl`] = shuffle(
      rngFor(seed, 'onboard-model', part),
      [...splits.onboarding[part], ...auxiliary.onboard[part]],
    );
  }
  for (const [rel, rows] of Object.entries(mixRows)) addFile(rel, rows, sftRow);
  const mixes: MixesStats = {
    builder_model: modelMix(builderCore, auxiliary.builder),
    onboard_model: modelMix(splits.onboarding, auxiliary.onboard),
    excluded_source_rows: Object.values(mixRows).flat()
      .filter((ex) => isExcludedAuxSource(ex)).length,
  };

  const files: PipelineStats['files'] = {};
  for (const rel of [...fileContents.keys()].sort()) {
    const { rows, content } = fileContents.get(rel)!;
    writeFileSync(join(outDir, rel), content, 'utf8');
    files[rel] = { rows, sha256: sha256(content) };
  }

  const totals = {
    kept: TASKS.reduce((n, t) => n + taskStats[t].kept, 0),
    train: TASKS.reduce((n, t) => n + taskStats[t].train, 0),
    val: TASKS.reduce((n, t) => n + taskStats[t].val, 0),
  };
  const leakageDropped = TASKS.reduce((n, t) => n + taskStats[t].leakage_dropped, 0);

  // Data card first (its hash joins the dataset hash), then stats.json.
  // stats.json itself is excluded from the hash — it contains the hash.
  const keptOverlap = keptAll.filter((ex) => leakageReason(ex, fps) !== null).length;
  const familyOverlap = templateFamilyOverlap(keptAll);
  Object.assign(files, auxiliary.stats.files);
  const card = dataCard(
    seed, taskStats, totals, fps.size, leakageDropped, keptOverlap, familyOverlap,
    auxiliary.stats, excluded, mixes,
  );
  writeFileSync(join(outDir, 'DATA_CARD.md'), card, 'utf8');
  files['DATA_CARD.md'] = { rows: 0, sha256: sha256(card) };

  const datasetHash = sha256(
    Object.entries(files).sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([rel, f]) => `${rel} ${f.sha256}`).join('\n'),
  );

  const stats: PipelineStats = {
    seed,
    version: DATASET_VERSION,
    supersedes: SUPERSEDES,
    bundle_name: BUNDLE_NAME,
    hash_method: HASH_METHOD,
    method: 'v3.1-deterministic: core synthetic (seeded generators + deterministic ground-truth agents, '
      + 'filtered by schemas / plan closure / SafeApply guard+dry-run) + train-ready external auxiliary '
      + 'allowlist only (builder: function-calling + Donut + CORD if present; onboard: MASSIVE + Aya + '
      + 'Tatoeba), aux validated/deduped-vs-core/eval-leakage-checked and split 90/10 per file; '
      + 'auxiliary-excluded/ + reference/ never train; gold + eval supplement agent-authored pending '
      + 'human review; no teacher pass yet, no human review yet — 5% full-label sample prepared, '
      + 'see REVIEW_SAMPLE_5PCT.md; scores are generator-copy metrics until human eval, '
      + 'see docs/eval-human-kit.md)',
    split: {
      train_ratio: 0.9,
      val_ratio: 0.1,
      stratification: 'core per category+language stratum; auxiliary per file by '
        + 'source+language+category(+scenario/direction) stratum; seeded shuffle, ~10% val per stratum',
    },
    leakage: {
      eval_fingerprints: fps.size,
      dropped: leakageDropped,
      // Recounted over kept data, not assumed: must be 0.
      kept_overlap: keptOverlap,
      template_family_overlap: familyOverlap,
    },
    tasks: taskStats,
    totals,
    auxiliary: auxiliary.stats,
    excluded,
    mixes,
    files: Object.fromEntries(Object.entries(files).sort(([a], [b]) => (a < b ? -1 : 1))),
    dataset_hash: datasetHash,
  };
  writeFileSync(join(outDir, 'stats.json'), `${JSON.stringify(stats, null, 2)}\n`, 'utf8');
  return { ...stats, outDir };
}

function pct(part: number, whole: number): string {
  return whole ? `${((100 * part) / whole).toFixed(1)}%` : '—';
}

/** Train-ready mixes + auxiliary + excluded sections of the data card.
 * All numbers come from this run's stats — nothing is copied from a
 * manifest claim (manifest rows are shown only as fetched/kept context). */
function auxCardSection(
  aux: AuxiliaryStats, excluded: ExcludedStats, mixes: MixesStats,
): string {
  const mixRows = (label: string, m: MixesStats['builder_model']) => [
    `| ${label}-train | ${m.train.core} | ${m.train.auxiliary} | ${m.train.total} | ${pct(m.train.auxiliary, m.train.core)} | ${pct(m.train.auxiliary, m.train.total)} |`,
    `| ${label}-val | ${m.val.core} | ${m.val.auxiliary} | ${m.val.total} | ${pct(m.val.auxiliary, m.val.core)} | ${pct(m.val.auxiliary, m.val.total)} |`,
    `| **${label} total** | **${m.core_total}** | **${m.auxiliary_total}** | **${m.total}** | **${pct(m.auxiliary_total, m.core_total)}** | **${pct(m.auxiliary_total, m.total)}** |`,
  ].join('\n');
  const perFileRows = aux.per_file.map((f) => {
    const drops = Object.entries(f.dropped_by_reason)
      .map(([k, v]) => `${k}:${v}`).join(', ') || '—';
    const sources = Object.entries(f.by_source)
      .map(([k, v]) => `${k} ${v}`).join('; ') || '—';
    return `| \`auxiliary/${f.file}\`${f.optional ? ' (optional)' : ''} | ${f.model} | ${f.present ? f.input_rows : 'absent'} | ${f.kept} | ${f.train} | ${f.val} | ${f.dropped} (${drops}) | ${sources} |`;
  }).join('\n');
  const datasetRows = aux.datasets.map((d) =>
    `| ${d.name} | ${d.licence} | ${d.aux_task} | ${d.fetched} | ${d.kept} | \`auxiliary/${d.file}\` |`).join('\n');
  const excludedRows = excluded.entries.map((e) =>
    `| \`${e.dir}/${e.file}\` | ${e.rows} | ${e.reason} |`).join('\n');
  const ignoredRows = aux.ignored_files.map((f) =>
    `| \`auxiliary/${f.file}\` | ${f.rows} | ${f.reason} |`).join('\n');
  const fm = aux.function_mix;

  return `
## Train-ready model mixes (v3.1)

The files the trainers actually read. Builder model = core builder+change
+ builder auxiliary (function-calling + Donut invoices + CORD bills when
present); onboard model = core onboarding + onboard auxiliary (MASSIVE
Urdu + Aya Urdu + Tatoeba en-ur). Auxiliary rows split 90/10 per file
(stratified by source/language/category, seeded) and are shuffled into
the core rows; per-task \`sft/{builder,change,onboarding}-*.jsonl\` and
\`raw/*.jsonl\` stay core-only. Auxiliary rows keep their source/licence
\`meta\` in the mix files.

| file | core | auxiliary | total | aux / core | aux share |
| --- | ---: | ---: | ---: | ---: | ---: |
${mixRows('sft/builder-model', mixes.builder_model)}
${mixRows('sft/onboard-model', mixes.onboard_model)}

${fm
    ? `Function/JSON mix: **${fm.rows} kept function-calling rows = `
      + `${(fm.ratio_of_core * 100).toFixed(1)}% of core builder+change `
      + `${fm.core_builder_change}** (input ${fm.input_rows}; hard band 5-10% = `
      + `${fm.band_rows[0]}-${fm.band_rows[1]} rows, enforced by `
      + `\`assertFunctionMixCap\`). This is the single function-mix number: `
      + `When2Call and the 81 Glaive/ToolACE no-call question-kind rows are excluded in v3.1, so no second slice is added. At target `
      + `counts it is 319 / 5,000 = 6.4%.`
    : 'Function/JSON mix: no function-calling rows kept in this run (auxiliary absent or empty) — mixes are core-only.'}

Excluded-source rows recounted in the emitted mixes: **${mixes.excluded_source_rows}** (must be 0).

## Auxiliary external data (train-ready allowlist only)

Only the files below join the mixes and the dataset hash. Rows are
source+licence tagged, credential-scrubbed, validated by
\`src/aux-validate.ts\`, deduped against core and each other
(${aux.deduped} dropped), eval-leakage-checked (${aux.leakage_dropped}
dropped), invalid rows dropped (${aux.invalid}), excluded-source rows
dropped (${aux.excluded_source_dropped}). CORD rows must be grounded
(bill text in the user turn); image-reference-only rows are dropped as
\`ungrounded_image_ref_only\`. Licence verdicts: \`docs/datasets.md\`
(YES only; share-alike SGD/Urdu-Instruct/Bitext and blocked/unclear
SMEDA/xLAM/PSIC/Roman-Urdu-Parl/PURE are not included). Attribution:
\`auxiliary/README.md\` + manifests in \`auxiliary/\`.
${aux.missing_expected.length
    ? `\n**Missing expected train-ready files in this run:** ${aux.missing_expected.map((f) => `\`auxiliary/${f}\``).join(', ')} — the CLI gate fails a real regen until they exist.\n`
    : ''}
| file | model | input | kept | train | val | dropped (reason) | kept by source |
| --- | --- | ---: | ---: | ---: | ---: | --- | --- |
${perFileRows}

Auxiliary row lengths (kept, characters): max ${aux.length_chars.row_max},
p95 ${aux.length_chars.row_p95} — character proxy only; measure real
tokens with \`src/token-report.ts\` on the v3.1 mix files before training
(4096 gate).

${aux.datasets.length
    ? `Manifest context (fetched/kept as recorded at fetch time; kept-in-mix counts above win):\n\n`
      + `| dataset | licence | aux task | fetched | kept | file |\n`
      + `| --- | --- | --- | ---: | ---: | --- |\n${datasetRows}\n`
    : ''}
**OpenAI-generated-content licence risk (function-calling slice).**
Hermes/Glaive/ToolACE rows are wholly or partly generated with OpenAI
models. Their Apache-2.0 dataset licences are real, but OpenAI's terms
restrict using OpenAI outputs to develop competing models; that residual
terms risk is recorded and accepted as a posture decision for this
capped slice, not cleared by the Apache licence alone (see
\`docs/datasets.md\` v3.1 auxiliary classification + the manifest note).
Every row is source-tagged and the slice can be removed cleanly (drop
\`auxiliary/function-calling.jsonl\` and regenerate) if that posture
changes. Do not describe the slice as licence-clean without this caveat.

## Excluded / reference data (never trained on)

\`auxiliary-excluded/\` and \`reference/\` are **not** in the mixes, **not**
in the dataset hash and **not** in the \`${BUNDLE_NAME}\` bundle; they are
listed here so the exclusion is auditable. Total listed rows:
${excluded.total_rows}.

${excluded.entries.length
    ? `| file | rows | reason |\n| --- | ---: | --- |\n${excludedRows}\n`
    : 'No excluded/reference directories present in this run.'}
${aux.ignored_files.length
    ? `\nNon-allowlisted files found under \`auxiliary/\` (ignored the same way):\n\n`
      + `| file | rows | reason |\n| --- | ---: | --- |\n${ignoredRows}\n`
    : ''}`;
}

function dataCard(
  seed: string,
  tasks: Record<Task, TaskStats>,
  totals: { kept: number; train: number; val: number },
  fingerprintCount: number,
  leakageDropped: number,
  keptOverlap: number,
  familyOverlap: ReturnType<typeof templateFamilyOverlap>,
  aux: AuxiliaryStats,
  excluded: ExcludedStats,
  mixes: MixesStats,
): string {
  const rows = TASKS.map((t) => {
    const s = tasks[t];
    return `| ${t} | ${s.requested} | ${s.attempted} | ${s.generated} | ${s.invalid} | ${s.deduped} | ${s.leakage_dropped} | ${s.kept} | ${s.train} | ${s.val} |`;
  }).join('\n');
  const langRows = TASKS.map((t) => {
    const s = tasks[t];
    const cell = (lang: string) => `${s.by_language[lang] ?? 0} (${pct(s.by_language[lang] ?? 0, s.kept)})`;
    return `| ${t} | ${cell('en')} | ${cell('ur')} | ${cell('ur-Latn')} |`;
  }).join('\n');
  const categoryLines = TASKS.map((t) => {
    const cats = Object.entries(tasks[t].by_category)
      .map(([k, v]) => `${k}: ${v}`).join(', ');
    const kinds = Object.entries(tasks[t].by_kind).map(([k, v]) => `${k}: ${v}`).join(', ');
    return `- **${t}** categories — ${cats || 'none'}\n  kinds — ${kinds || 'none'}`;
  }).join('\n');

  const lengthRows = TASKS.map((t) => {
    const l = tasks[t].length_chars;
    return `| ${t} | ${l.row_max} | ${l.row_p95} | ${l.assistant_max} | ${l.assistant_p95} |`;
  }).join('\n');

  return `# Tectonic training data — DATA CARD (${DATASET_VERSION})

Seed: \`${seed}\` · Bundle: \`${BUNDLE_NAME}\` · Deterministic: regenerating
with this seed reproduces every file byte-for-byte (no timestamps in
outputs). \`dataset_hash\` in \`stats.json\` is ${HASH_METHOD}; same seed +
same generator code => identical hash on any machine.

**Version history:** v3.1-deterministic (current) supersedes v3-deterministic, which superseded
v2-deterministic, which superseded v1-deterministic. **v0 is DO-NOT-TRAIN** (external review 2026-12-25:
template-family overlap with the frozen eval suites, superseded formats,
no teacher/human review) — never train on v0 files.

## Method (honest summary)

The core is **synthetic-deterministic**: seeded in-repo generators produce business
profiles, module plans, change requests/responses and onboarding dialogues,
and the labels come from the deterministic ground-truth agents and core
validators — Zod schemas (\`packages/schemas\`), plan dependency closure +
normalizer, and the SafeApply rule guard + dry run (\`packages/core\`). Every
kept example passed all of those checks; invalid, duplicate and
eval-overlapping examples were dropped (counts below). System prompts in the
rows are the app's own inference-time prompts (\`packages/training/src/prompts.ts\`).

On top of the core, v3.1 mixes in a **train-ready external auxiliary
allowlist** (next sections): function-calling + Donut invoices + CORD
bills (when present) for the builder model, MASSIVE Urdu + Aya Urdu +
Tatoeba en-ur for the onboard model. Everything else external is
excluded or reference-only and never trains.

There is **no teacher model pass and no human review yet** in v3.1. The gold
set and the eval supplement are **agent-authored, pending human review** —
not hand-written gold. A stratified 5% sample with full, untruncated labels
is prepared in \`REVIEW_SAMPLE_5PCT.md\` for that review. Until human eval
happens (procedure: \`docs/eval-human-kit.md\`), every score on this data /
the frozen suites is a **generator-copy metric**: it measures imitation of
the deterministic generators, not judgement on real owner language.

## Onboarding grounding fix (v2, carried into v3.1 — historical metrics)

Onboarding labels must only record facts the owner stated or clearly
implied (explicit absences stay false; nothing invented). Table below is
the v2 regen measurement (2026-12-25), kept as history; v3.1 core counts
are in the Counts table and the human 5% review is still not done.

| metric | v1-deterministic | v2-deterministic |
| --- | ---: | ---: |
| onboarding grounding violations (rows / checked) | invented locations 56%, English pains in Urdu dialogues 429 | 0 / 1,698 kept (2 grounding drops at generation) |
| onboarding language match | ~100% (replies), labels English | 100% replies + labels in owner language |
| template-family (skeleton) overlap, onboarding | 45.8% | 45.5% (builder 3.2%, change 7.3%) |
| human 5% review accept / edit / reject | not done (212/391 labels truncated) | not done — 372-row full-label sample prepared, 0 truncated |

## Counts

| task | requested | attempted | generated | invalid | deduped | leakage dropped | kept | train | val |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
${rows}
| **total** | | | | | | ${leakageDropped} | **${totals.kept}** | **${totals.train}** | **${totals.val}** |

Files: \`sft/{builder,change,onboarding}-{train,val}.jsonl\` (chat rows:
\`{id, task, language, category, messages}\`), \`raw/{task}-{train,val}.jsonl\`
(full examples incl. structured input/output + provenance),
\`sft/builder-model-{train,val}.jsonl\` (builder+change combined, seeded
shuffle — the 14B builder/change model), \`sft/onboard-model-{train,val}.jsonl\`
(onboarding — the onboard model).

## Language distribution (kept)

| task | en | ur (Urdu script) | ur-Latn (Roman Urdu) |
| --- | ---: | ---: | ---: |
${langRows}

## Categories / kinds (kept)

${categoryLines}

## Row lengths (kept, characters)

Character proxy only (core rows) — real token max/p95 per model tokenizer
come from \`packages/training/src/token-report.ts\`; run it on the v3.1
\`data/sft/builder-model-*.jsonl\` + \`onboard-model-*.jsonl\` mixes
(auxiliary rows included) and check 0 rows over 4,096 before training.
v2/v3 token numbers do not carry over to the v3.1 mixes.

| task | row chars max | row chars p95 | assistant chars max | assistant chars p95 |
| --- | ---: | ---: | ---: | ---: |
${lengthRows}

## Split

Stratified 90/10 train/val: core examples are grouped by
category+language, auxiliary rows per file by source+language+category
(+ scenario/direction); each stratum is shuffled with a seed-derived RNG
and ~10% goes to val, so every stratum appears in both splits in
proportion. The split is a pure function of the seed and example ids.

## Leakage control

Fingerprints of the frozen eval sets (docs/09 §2 — never trained on) are
computed directly from \`packages/eval\` dataset generators
(builder/change/onboard/smoke, ${fingerprintCount} fingerprints): canonical-JSON
hash of each builder profile, normalized (lowercase, punctuation/whitespace
collapsed) change request text, and normalized joined onboarding script.
Any training example matching — or containing verbatim — an eval fingerprint
is dropped. Result for this run: **${leakageDropped} dropped, ${keptOverlap} overlap in kept data.**
Template-family (skeleton) overlap vs eval, names/numbers/cities stripped —
reporting only, exact matches above are dropped: overall
${familyOverlap.overlapping}/${familyOverlap.total} (${pct(familyOverlap.overlapping, familyOverlap.total)});
${Object.entries(familyOverlap.byTask).map(([t, b]) => `${t} ${b.overlapping}/${b.total} (${pct(b.overlapping, b.total)})`).join(', ')}.
Frozen eval suites are template-generated, not hand-written/human-reviewed
(see packages/eval/README.md); an agent-authored supplement (60 builder /
64 change / 40 onboarding, pending human review) is opt-in via --supplement.

${auxCardSection(aux, excluded, mixes)}

## Known limitations

- **Template paraphrase ceiling.** Generators paraphrase from finite template
  families; surface diversity is far below real owner language. Models may
  overfit phrasing and underperform on genuinely novel wording.
- **Co-adaptation to the deterministic agents.** Labels are whatever the
  rule-based ground truth produces, including its simplifications and blind
  spots. SFT on this data teaches the student to imitate those agents, not to exceed
  them; eval gains may partly measure imitation rather than judgement.
- **Not teacher- or human-reviewed yet.** No \`qwen3:32b\` teacher pass and no
  human spot-check has touched these rows; gold + supplement are
  agent-authored pending human review. Plausibility of profiles/dialogues
  and naturalness of Urdu/Roman Urdu are unverified beyond script checks.
  Scores are generator-copy metrics until human eval
  (\`docs/eval-human-kit.md\`).
- **Auxiliary domain shift.** External slices (function-calling, bills,
  MASSIVE intents, Aya/Tatoeba Urdu) teach format and language, not
  Tectonic's ERP semantics; they are capped/tagged so their share is
  visible above and removable per file. The function-calling slice also
  carries the OpenAI-generated-content licence risk noted above.
- Synthetic business names/cities/numbers only in core; auxiliary rows are
  public-dataset rows under their stated licences (see attribution).
- Change patches are validated against fixture specs, not live tenant specs.

## Teacher path (planned, not in this dataset)

Generate candidates with the \`qwen3:32b\` teacher (Modal/Kaggle) using
\`packages/training/src/teacher-prompts.ts\`, then filter through the exact
same validators, dedupe and leakage guard, with human review of a
stratified sample before anything is kept. Eval sets stay frozen and are
never shown to the teacher. Promotion still requires beating the current
model on every docs/09 metric (\`pnpm eval --suite all\`).
`;
}
