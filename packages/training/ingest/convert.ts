// External dataset ingestion for the Tectonic training pipeline.
//
// Muhammad will name external datasets later; this module is the path they
// travel: spec (with a REQUIRED licence) -> rows (local JSONL/CSV or the
// Hugging Face datasets-server) -> TrainExample[] -> the SAME gates the
// synthetic v0 data passes (validateExample, dedupe by messages hash,
// leakage vs the frozen eval sets). Nothing external is trusted: a row that
// fails schema / plan-closure / SafeApply guard checks, duplicates another
// row, or overlaps eval is dropped and counted, never repaired silently.
//
// Licence rule (docs/ai-training.md §9): the licence must permit training
// use. Missing / empty / "unknown" licence throws before any row is read,
// and such a dataset is never merged. This module cannot judge whether a
// named licence permits training — that check is human, recorded in the
// spec's `licence` string, and cross-checked against the HF card when the
// source is Hugging Face (mismatch = warning, never a silent override).
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { canonicalJson, evalFingerprints, leakageReason, sha256 } from '../src/leakage';
import { rngFor, shuffle } from '../src/prng';
import { BUILDER_SYSTEM_PROMPT, changeSystemPrompt, onboardingSystemPrompt } from '../src/prompts';
import type { ChatMessage, Language, Task, TrainExample } from '../src/types';
import { validateExample } from '../src/validate';

export type ExternalSourceKind = 'jsonl' | 'csv' | 'hf';
export type MappingMode = 'messages' | 'instruction' | 'builder' | 'change' | 'onboarding';

export interface ExternalSource {
  kind: ExternalSourceKind;
  /** jsonl/csv: local file path (relative to cwd, or to the config file). */
  path?: string;
  /** hf: Hugging Face dataset id, e.g. "org/name". Public datasets only
   *  unless HF_TOKEN is set in the environment at runtime (never stored). */
  hfId?: string;
  /** hf: dataset config/subset. Default "default". */
  config?: string;
  /** hf: split name. Default "train". */
  split?: string;
  /** Max rows to take. Default: all rows for files, 10000 for HF. */
  limit?: number;
}

/**
 * Column mapping: every value is a column name in the source rows (dotted
 * paths like "meta.category" work). `mode` picks the conversion; when
 * omitted it is inferred from which columns are mapped / present.
 */
export interface ExternalMapping {
  mode?: MappingMode;
  /** (a) chat-format column: [{role, content}, ...] (array or JSON string). */
  messages?: string;
  /** (b) instruction/output columns; optional system column, else the
   *  default system prompt for the task (../src/prompts). */
  instruction?: string;
  output?: string;
  system?: string;
  /** (c) builder: BusinessProfile JSON column + ModulePlan JSON column. */
  profile?: string;
  plan?: string;
  /** (d) change: request text + ChangeResponse JSON. `spec` (ModuleSpec
   *  JSON) and `usage` are optional, but a patch without a spec cannot be
   *  guard-validated: it is tagged meta.guard_checked=false, counted
   *  separately, and dropped by filterExamples unless the spec sets
   *  allowUnverifiablePatches. Question/refuse rows are schema-checked
   *  either way. `expect` column: apply|question|reject (else derived
   *  from the response kind). `module` column: module key. */
  request?: string;
  response?: string;
  spec?: string;
  usage?: string;
  expect?: string;
  module?: string;
  /** (e) onboarding: dialogue column ([{role, content}, ...]) OR paired
   *  userTurns + assistantTurns array columns. `finalProfile` optional. */
  dialogue?: string;
  userTurns?: string;
  assistantTurns?: string;
  finalProfile?: string;
  /** Category column; else row.category, else "external". */
  category?: string;
  /** Language column (en|ur|ur-Latn, aliases accepted). */
  language?: string;
}

export interface ExternalDatasetSpec {
  /** Human name; also slugified into example ids ext-<slug>-000001. */
  name: string;
  /** REQUIRED. Must permit training use, e.g. "Apache-2.0",
   *  "CC-BY-4.0 (training use permitted, attribution in data card)".
   *  Missing / empty / "unknown" (and friends) throws. */
  licence: string;
  source: ExternalSource;
  task: Task;
  /** Fixed language for every row, OR the name of a per-row language
   *  column (anything that is not en|ur|ur-Latn is read as a column).
   *  Falls back to mapping.language, profile/turn language, then "en". */
  language?: Language | string;
  mapping: ExternalMapping;
  /** Keep patch examples that have no spec to guard-check against
   *  (tagged meta.guard_checked=false). Default false: dropped. */
  allowUnverifiablePatches?: boolean;
  /** Free-text note: what this dataset is for / why it was chosen. */
  notes?: string;
}

export interface ConvertResult {
  examples: TrainExample[];
  attempted: number;
  /** Rows that could not be converted at all, by stable reason. */
  dropped: Record<string, number>;
  /** Converted change-patch examples with no spec (guard not checked).
   *  Counted separately; filterExamples drops them by default. */
  unverifiablePatches: number;
}

export interface FilterResult {
  kept: TrainExample[];
  attempted: number;
  /** Dropped by reason: invalid:<validator prefix> | duplicate |
   *  eval_leakage | unverifiable_patch. */
  dropped: Record<string, number>;
  /** Unverifiable patches among the KEPT rows (only when allowed). */
  unverifiablePatchesKept: number;
}

export interface HfFetchResult {
  rows: Record<string, any>[];
  warnings: string[];
  /** Licence declared on the HF card (cardData.license), if any. */
  apiLicence?: string | string[];
  totalAvailable?: number;
}

const LANGUAGES: Language[] = ['en', 'ur', 'ur-Latn'];
const LANGUAGE_ALIASES: Record<string, Language> = {
  en: 'en', english: 'en', eng: 'en',
  ur: 'ur', urdu: 'ur', 'ur-pk': 'ur',
  'ur-latn': 'ur-Latn', 'ur_latn': 'ur-Latn', 'roman-urdu': 'ur-Latn',
  'roman urdu': 'ur-Latn', roman: 'ur-Latn',
};
const UNKNOWN_LICENCES = new Set([
  '', 'unknown', 'n/a', 'na', 'none', 'tbd', 'todo', '?', '-', 'unspecified',
  'not specified', 'no licence', 'no license', 'proprietary',
]);
const DEFAULT_HF_LIMIT = 10000;
const HF_PAGE_SIZE = 100; // datasets-server rows API max length per request

const isObj = (x: any): x is Record<string, any> =>
  !!x && typeof x === 'object' && !Array.isArray(x);

export function slugify(name: string): string {
  const slug = String(name ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || 'dataset';
}

/**
 * Validate the parts of a spec every entry point needs. Throws on a
 * missing/unknown licence — that is the hard gate, checked before any
 * fetching or conversion happens.
 */
export function assertSpec(spec: ExternalDatasetSpec): void {
  if (!isObj(spec)) throw new Error('spec: not an object');
  if (typeof spec.name !== 'string' || !spec.name.trim()) {
    throw new Error('spec.name: required (human name for the dataset)');
  }
  const licence = typeof spec.licence === 'string' ? spec.licence.trim() : '';
  if (UNKNOWN_LICENCES.has(licence.toLowerCase())) {
    throw new Error(
      `spec.licence: required and must permit training use; got ${JSON.stringify(spec.licence ?? null)}. ` +
      'Unknown licence = not merged. Confirm the licence allows training, then name it in the spec.',
    );
  }
  if (!['builder', 'change', 'onboarding'].includes(spec.task)) {
    throw new Error(`spec.task: must be builder|change|onboarding, got ${JSON.stringify(spec.task)}`);
  }
  if (!isObj(spec.source) || !['jsonl', 'csv', 'hf'].includes(spec.source.kind)) {
    throw new Error('spec.source.kind: must be jsonl|csv|hf');
  }
  if (spec.source.limit !== undefined &&
      (!Number.isInteger(spec.source.limit) || spec.source.limit < 1)) {
    throw new Error(`spec.source.limit: must be a positive integer, got ${JSON.stringify(spec.source.limit)}`);
  }
  if (!isObj(spec.mapping)) throw new Error('spec.mapping: required object (column mapping)');
}

// --- row field access -------------------------------------------------------

/** Column lookup with dotted-path support ("a.b.c"). */
function field(row: Record<string, any>, column: string | undefined): any {
  if (!column) return undefined;
  let cur: any = row;
  for (const part of column.split('.')) {
    if (!isObj(cur) && !Array.isArray(cur)) return undefined;
    cur = (cur as Record<string, any>)[part];
  }
  return cur;
}

class ConvertError extends Error {
  constructor(public reason: string) { super(reason); }
}

function requiredField(row: Record<string, any>, column: string | undefined, what: string): any {
  if (!column) throw new ConvertError(`mapping_missing:${what}`);
  const value = field(row, column);
  if (value === undefined || value === null || (typeof value === 'string' && !value.trim())) {
    throw new ConvertError(`missing_field:${column}`);
  }
  return value;
}

/** Parse a value that may already be structured or a JSON string. */
function parseMaybeJson(value: any, column: string): any {
  if (typeof value !== 'string') return value;
  const text = value.trim();
  if (!text.startsWith('{') && !text.startsWith('[')) return value;
  try {
    return JSON.parse(text);
  } catch {
    throw new ConvertError(`bad_json:${column}`);
  }
}

function asObject(value: any, column: string): Record<string, any> {
  const parsed = parseMaybeJson(value, column);
  if (!isObj(parsed)) throw new ConvertError(`not_an_object:${column}`);
  return parsed;
}

function asText(value: any): string {
  if (typeof value === 'string') return value;
  return JSON.stringify(value);
}

function resolveLanguage(
  spec: ExternalDatasetSpec, row: Record<string, any>, fallback?: any,
): Language {
  const candidates: any[] = [];
  if (spec.language && LANGUAGES.includes(spec.language as Language)) return spec.language as Language;
  if (spec.language) candidates.push(field(row, spec.language)); // column name
  if (spec.mapping.language) candidates.push(field(row, spec.mapping.language));
  candidates.push(fallback);
  for (const c of candidates) {
    if (c === undefined || c === null || c === '') continue;
    const lang = LANGUAGE_ALIASES[String(c).trim().toLowerCase()];
    if (!lang) throw new ConvertError(`unknown_language:${String(c).trim().slice(0, 32)}`);
    return lang;
  }
  return 'en';
}

function resolveCategory(spec: ExternalDatasetSpec, row: Record<string, any>): string {
  const fromMapping = spec.mapping.category ? field(row, spec.mapping.category) : undefined;
  const raw = fromMapping ?? row.category;
  const category = typeof raw === 'string' ? raw.trim() : '';
  return category || 'external';
}

/** Default system prompt per task, matching ../src/prompts (inference parity).
 *  Change without a spec: the app prompt minus its spec line, so the row
 *  still teaches the task shape without embedding a fake spec. */
export function defaultSystemPrompt(task: Task, spec?: any): string {
  if (task === 'builder') return BUILDER_SYSTEM_PROMPT;
  if (task === 'onboarding') return onboardingSystemPrompt({}, []);
  if (isObj(spec)) return changeSystemPrompt(spec);
  return changeSystemPrompt({ key: 'unknown', version: 1 });
}

const ROLE_ALIASES: Record<string, ChatMessage['role']> = {
  system: 'system', user: 'user', human: 'user',
  assistant: 'assistant', gpt: 'assistant', model: 'assistant', bot: 'assistant',
};

function normalizeMessages(value: any, column: string): ChatMessage[] {
  const parsed = parseMaybeJson(value, column);
  if (!Array.isArray(parsed) || !parsed.length) {
    throw new ConvertError(`bad_messages:${column}`);
  }
  return parsed.map((m: any, i: number) => {
    if (!isObj(m)) throw new ConvertError(`bad_messages:${column}[${i}]`);
    const role = ROLE_ALIASES[String(m.role ?? m.from ?? '').trim().toLowerCase()];
    if (!role) throw new ConvertError(`bad_role:${column}[${i}]`);
    let content = m.content ?? m.value ?? m.text;
    if (Array.isArray(content)) {
      // Content-parts shape [{type:'text', text:'...'}, ...] -> joined text.
      content = content.map((p: any) => (typeof p === 'string' ? p : p?.text ?? '')).join('');
    }
    if (content === undefined || content === null || String(content).trim() === '') {
      throw new ConvertError(`empty_message:${column}[${i}]`);
    }
    return { role, content: asText(content) };
  });
}

function tryParse(text: string): any {
  try { return JSON.parse(text); } catch { return undefined; }
}

const KIND_TO_EXPECT: Record<string, string> = {
  patch: 'apply', question: 'question', refuse: 'reject',
};

/**
 * Derive `raw` (structured input/output + provenance) from finished
 * messages, so validateExample and the leakage guard see the same surface
 * they see for synthetic data. Optional mapped columns (spec/usage/expect/
 * module/finalProfile) are folded in when present.
 */
function rawFromMessages(
  spec: ExternalDatasetSpec, row: Record<string, any>, messages: ChatMessage[],
): TrainExample['raw'] {
  const m = spec.mapping;
  const userTurns = messages.filter((x) => x.role === 'user').map((x) => x.content);
  const assistantTurns = messages.filter((x) => x.role === 'assistant').map((x) => x.content);
  const lastAssistant = assistantTurns.length ? tryParse(assistantTurns[assistantTurns.length - 1]) : undefined;

  if (spec.task === 'builder') {
    const profile = userTurns.length ? tryParse(userTurns[userTurns.length - 1]) : undefined;
    return {
      input: isObj(profile) && isObj(profile.profile) ? profile.profile : (profile ?? userTurns[userTurns.length - 1] ?? ''),
      output: isObj(lastAssistant) && isObj(lastAssistant.plan) ? lastAssistant.plan : (lastAssistant ?? assistantTurns[assistantTurns.length - 1] ?? ''),
    };
  }

  if (spec.task === 'change') {
    const response = isObj(lastAssistant) ? lastAssistant : undefined;
    const raw: TrainExample['raw'] = {
      input: { request: userTurns[userTurns.length - 1] ?? '' },
      output: response ?? assistantTurns[assistantTurns.length - 1] ?? '',
    };
    const expectCol = m.expect ? field(row, m.expect) : undefined;
    raw.expect = typeof expectCol === 'string' && expectCol.trim()
      ? expectCol.trim()
      : (response ? KIND_TO_EXPECT[response.kind] : undefined);
    const specValue = m.spec ? field(row, m.spec) : undefined;
    if (specValue !== undefined && specValue !== null && specValue !== '') {
      raw.spec = asObject(specValue, m.spec!);
    }
    const usageValue = m.usage ? field(row, m.usage) : undefined;
    if (usageValue !== undefined && usageValue !== null && usageValue !== '') {
      raw.usage = asObject(usageValue, m.usage!);
    }
    const moduleCol = m.module ? field(row, m.module) : undefined;
    raw.module = (typeof moduleCol === 'string' && moduleCol.trim() ? moduleCol.trim() : undefined)
      ?? raw.spec?.key
      ?? response?.patch?.module;
    return raw;
  }

  // onboarding
  const raw: TrainExample['raw'] = {
    input: userTurns,
    output: assistantTurns.map((t) => tryParse(t) ?? t),
  };
  const finalProfile = m.finalProfile ? field(row, m.finalProfile) : undefined;
  if (finalProfile !== undefined && finalProfile !== null && finalProfile !== '') {
    raw.final_profile = asObject(finalProfile, m.finalProfile!);
  }
  return raw;
}

/** A patch with no spec cannot be guard-checked; everything else can. */
function isUnverifiablePatch(ex: TrainExample): boolean {
  return ex.task === 'change'
    && isObj(ex.raw?.output)
    && ex.raw.output.kind === 'patch'
    && !isObj(ex.raw.spec);
}

function inferMode(spec: ExternalDatasetSpec, row: Record<string, any>): MappingMode {
  const m = spec.mapping;
  if (m.mode) return m.mode;
  if (m.messages || Array.isArray(row.messages)) return 'messages';
  if (m.profile || m.plan) return 'builder';
  if (m.request || m.response) return 'change';
  if (m.dialogue || m.userTurns || m.assistantTurns) return 'onboarding';
  if (m.instruction || m.output) return 'instruction';
  // No mapping hints: fall back to the task's natural shape / common names.
  if (spec.task === 'builder' && (row.profile !== undefined || row.plan !== undefined)) return 'builder';
  if (spec.task === 'change' && (row.request !== undefined || row.response !== undefined)) return 'change';
  if (spec.task === 'onboarding' && (row.dialogue !== undefined || row.user_turns !== undefined)) return 'onboarding';
  return 'instruction';
}

function convertRow(
  spec: ExternalDatasetSpec, row: Record<string, any>, index: number,
): TrainExample {
  const m = spec.mapping;
  const mode = inferMode(spec, row);
  let messages: ChatMessage[];
  let raw: TrainExample['raw'] | undefined;
  let languageFallback: any;

  const systemFromRow = (): string | undefined => {
    const v = m.system ? field(row, m.system) : undefined;
    return typeof v === 'string' && v.trim() ? v : undefined;
  };
  const withSystem = (msgs: ChatMessage[], specForPrompt?: any): ChatMessage[] =>
    msgs[0]?.role === 'system'
      ? msgs
      : [{ role: 'system', content: systemFromRow() ?? defaultSystemPrompt(spec.task, specForPrompt) }, ...msgs];

  if (mode === 'messages') {
    const column = m.messages ?? 'messages';
    messages = withSystem(normalizeMessages(requiredField(row, column, 'messages'), column));
  } else if (mode === 'instruction') {
    const instruction = requiredField(row, m.instruction ?? 'instruction', 'instruction');
    const output = requiredField(row, m.output ?? 'output', 'output');
    messages = withSystem([
      { role: 'user', content: asText(instruction) },
      { role: 'assistant', content: asText(output) },
    ]);
  } else if (mode === 'builder') {
    const profileCol = m.profile ?? 'profile';
    const planCol = m.plan ?? 'plan';
    const profileRaw = asObject(requiredField(row, profileCol, 'profile'), profileCol);
    const profile = isObj(profileRaw.profile) ? profileRaw.profile : profileRaw;
    const planRaw = asObject(requiredField(row, planCol, 'plan'), planCol);
    const plan = isObj(planRaw.plan) ? planRaw.plan : planRaw;
    languageFallback = profile.language;
    messages = withSystem([
      { role: 'user', content: JSON.stringify(profile) },
      { role: 'assistant', content: JSON.stringify(plan) },
    ]);
    raw = { input: profile, output: plan };
  } else if (mode === 'change') {
    const requestCol = m.request ?? 'request';
    const responseCol = m.response ?? 'response';
    const request = requiredField(row, requestCol, 'request');
    const response = asObject(requiredField(row, responseCol, 'response'), responseCol);
    const specValue = m.spec ? field(row, m.spec) : undefined;
    const moduleSpec = specValue !== undefined && specValue !== null && specValue !== ''
      ? asObject(specValue, m.spec!)
      : undefined;
    messages = withSystem([
      { role: 'user', content: asText(request) },
      { role: 'assistant', content: JSON.stringify(response) },
    ], moduleSpec);
    // rawFromMessages folds in spec/usage/expect/module columns.
    raw = rawFromMessages(spec, row, messages);
  } else {
    // onboarding
    let dialogue: ChatMessage[];
    if (m.dialogue || (!m.userTurns && !m.assistantTurns && row.dialogue !== undefined)) {
      const column = m.dialogue ?? 'dialogue';
      dialogue = normalizeMessages(requiredField(row, column, 'dialogue'), column);
    } else {
      const userCol = m.userTurns ?? 'user_turns';
      const assistantCol = m.assistantTurns ?? 'assistant_turns';
      const users = parseMaybeJson(requiredField(row, userCol, 'userTurns'), userCol);
      const assistants = parseMaybeJson(requiredField(row, assistantCol, 'assistantTurns'), assistantCol);
      if (!Array.isArray(users) || !Array.isArray(assistants) || !users.length) {
        throw new ConvertError('bad_dialogue_turns');
      }
      if (users.length !== assistants.length) {
        // Training rows end on an assistant turn; a trailing user turn (or a
        // missing reply) is a data bug, not something to trim silently.
        throw new ConvertError('dialogue_turn_mismatch');
      }
      dialogue = users.flatMap((u: any, i: number): ChatMessage[] => [
        { role: 'user', content: asText(u) },
        { role: 'assistant', content: asText(assistants[i]) },
      ]);
    }
    messages = withSystem(dialogue);
    const lastAssistant = [...messages].reverse().find((x) => x.role === 'assistant');
    languageFallback = lastAssistant ? tryParse(lastAssistant.content)?.language : undefined;
  }

  raw = raw ?? rawFromMessages(spec, row, messages);
  const language = resolveLanguage(spec, row, languageFallback);
  const slug = slugify(spec.name);

  const ex: TrainExample = {
    id: `ext-${slug}-${String(index + 1).padStart(6, '0')}`,
    task: spec.task,
    language,
    category: resolveCategory(spec, row),
    messages,
    raw,
    meta: {
      source_dataset: spec.name,
      licence: spec.licence.trim(),
      external: true,
      source_row: index + 1,
    },
  };
  if (spec.task === 'change') {
    ex.meta!.guard_checked = !isUnverifiablePatch(ex);
  }
  return ex;
}

/**
 * Convert source rows to TrainExamples. Conversion is structural only —
 * schema/guard/leakage judgement happens in filterExamples, so a converted
 * example is not yet trainable. Rows that cannot even be structured are
 * dropped here with a stable reason.
 */
export function convertRows(
  spec: ExternalDatasetSpec, rows: Record<string, any>[],
): ConvertResult {
  assertSpec(spec);
  const examples: TrainExample[] = [];
  const dropped: Record<string, number> = {};
  let unverifiablePatches = 0;
  rows.forEach((row, i) => {
    if (!isObj(row)) {
      dropped.row_not_an_object = (dropped.row_not_an_object ?? 0) + 1;
      return;
    }
    try {
      const ex = convertRow(spec, row, i);
      if (isUnverifiablePatch(ex)) unverifiablePatches++;
      examples.push(ex);
    } catch (err) {
      const reason = err instanceof ConvertError ? err.reason : `convert_error:${String((err as Error)?.message ?? err).slice(0, 64)}`;
      dropped[reason] = (dropped[reason] ?? 0) + 1;
    }
  });
  return { examples, attempted: rows.length, dropped, unverifiablePatches };
}

/**
 * The gates, in pipeline order: (0) unverifiable patches pre-checked —
 * validateExample would flag their missing spec, but they deserve their
 * own count and an explicit opt-in to keep; (1) validateExample (schemas,
 * plan closure, SafeApply guard + dry run); (2) dedupe by messages hash;
 * (3) leakage vs the frozen eval sets — zero overlap, eval is never
 * trained on.
 */
export function filterExamples(
  examples: TrainExample[],
  options: {
    allowUnverifiablePatches?: boolean;
    /** Precomputed eval fingerprints (default: evalFingerprints()). */
    fingerprints?: Set<string>;
    /** Messages hashes already in the target dataset (merge dedupe). */
    seenHashes?: Set<string>;
  } = {},
): FilterResult {
  const fps = options.fingerprints ?? evalFingerprints();
  const seen = new Set(options.seenHashes ?? []);
  const kept: TrainExample[] = [];
  const dropped: Record<string, number> = {};
  let unverifiablePatchesKept = 0;
  const drop = (reason: string) => { dropped[reason] = (dropped[reason] ?? 0) + 1; };

  for (const ex of examples) {
    const unverifiable = isUnverifiablePatch(ex);
    if (unverifiable && !options.allowUnverifiablePatches) {
      drop('unverifiable_patch');
      continue;
    }
    let errors = validateExample(ex);
    if (unverifiable) {
      // Kept only by explicit opt-in: every OTHER error still drops it;
      // only the known missing-spec error is waived, and the row stays
      // tagged meta.guard_checked=false.
      errors = errors.filter((e) => !e.startsWith('change.patch: raw.spec missing'));
      ex.meta = { ...(ex.meta ?? {}), guard_checked: false };
    }
    if (errors.length) {
      drop(`invalid:${errors[0].split(':')[0]}`);
      continue;
    }
    const hash = sha256(canonicalJson(ex.messages));
    if (seen.has(hash)) {
      drop('duplicate');
      continue;
    }
    seen.add(hash);
    if (leakageReason(ex, fps)) {
      drop('eval_leakage');
      continue;
    }
    if (unverifiable) unverifiablePatchesKept++;
    kept.push(ex);
  }
  return { kept, attempted: examples.length, dropped, unverifiablePatchesKept };
}

/** Messages hash used for dedupe (same recipe as src/pipeline.ts). */
export const messagesHash = (messages: ChatMessage[]): string =>
  sha256(canonicalJson(messages));

/**
 * Seeded stratified 90/10 split (category|language strata, like the main
 * pipeline). Deterministic: same examples + seed => same split, no
 * Math.random. Small strata may contribute 0 val rows; a 1-row dataset
 * is all train.
 */
export function splitTrainVal(
  examples: TrainExample[], seed: string,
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
    const bucket = shuffle(rngFor(seed, 'external-split', key), strata.get(key)!);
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

// --- local file readers (no new deps) ---------------------------------------

/**
 * CSV parser: header row required; quoted fields may contain commas,
 * newlines and "" escaped quotes; CRLF and a UTF-8 BOM are handled.
 * A row whose field count differs from the header throws (with the
 * record number) rather than silently truncating data.
 */
export function parseCsv(text: string): Record<string, string>[] {
  const src = text.replace(/^\uFEFF/, '');
  const records: string[][] = [];
  let record: string[] = [];
  let fieldBuf = '';
  let inQuotes = false;
  let i = 0;
  const endField = () => { record.push(fieldBuf); fieldBuf = ''; };
  const endRecord = () => { endField(); records.push(record); record = []; };

  while (i < src.length) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') { fieldBuf += '"'; i += 2; continue; }
        inQuotes = false; i++; continue;
      }
      fieldBuf += ch; i++; continue;
    }
    if (ch === '"' && fieldBuf === '') { inQuotes = true; i++; continue; }
    if (ch === ',') { endField(); i++; continue; }
    if (ch === '\r') { i++; continue; }
    if (ch === '\n') { endRecord(); i++; continue; }
    fieldBuf += ch; i++;
  }
  if (inQuotes) throw new Error('csv: unterminated quoted field');
  if (fieldBuf !== '' || record.length) endRecord();

  const rows = records.filter((r) => !(r.length === 1 && r[0].trim() === ''));
  if (!rows.length) return [];
  const header = rows[0].map((h) => h.trim());
  if (header.some((h) => !h)) throw new Error('csv: header has an empty column name');
  if (new Set(header).size !== header.length) throw new Error('csv: duplicate column names in header');
  return rows.slice(1).map((r, idx) => {
    if (r.length !== header.length) {
      throw new Error(`csv: record ${idx + 2} has ${r.length} fields, header has ${header.length}`);
    }
    return Object.fromEntries(header.map((h, j) => [h, r[j]]));
  });
}

/** JSONL reader: one JSON object per line; blank lines skipped. A file
 *  containing a single JSON array of objects is also accepted. */
export function parseJsonl(text: string): Record<string, any>[] {
  const trimmed = text.trim();
  if (!trimmed) return [];
  if (trimmed.startsWith('[')) {
    const parsed = JSON.parse(trimmed);
    if (!Array.isArray(parsed)) throw new Error('jsonl: top-level JSON is not an array');
    return parsed;
  }
  const rows: Record<string, any>[] = [];
  text.split('\n').forEach((line, idx) => {
    if (!line.trim()) return;
    try {
      rows.push(JSON.parse(line));
    } catch {
      throw new Error(`jsonl: line ${idx + 1} is not valid JSON`);
    }
  });
  return rows;
}

/** Load rows for a jsonl/csv spec from disk (path resolved against cwd,
 *  or baseDir when given — the CLI passes the config file's directory as
 *  a fallback). Applies source.limit. */
export function loadFileRows(
  spec: ExternalDatasetSpec, baseDir?: string,
): Record<string, any>[] {
  assertSpec(spec);
  if (spec.source.kind === 'hf') {
    throw new Error('loadFileRows: source.kind is hf; use fetchHfRows');
  }
  if (!spec.source.path) throw new Error(`spec.source.path: required for kind ${spec.source.kind}`);
  const candidates = [resolve(spec.source.path)];
  if (baseDir) candidates.push(resolve(baseDir, spec.source.path));
  let text: string | undefined;
  let lastErr: any;
  for (const candidate of candidates) {
    try { text = readFileSync(candidate, 'utf8'); break; } catch (err) { lastErr = err; }
  }
  if (text === undefined) {
    throw new Error(`cannot read ${spec.source.path}: ${String(lastErr?.message ?? lastErr)}`);
  }
  const rows = spec.source.kind === 'csv' ? parseCsv(text) : parseJsonl(text);
  return spec.source.limit ? rows.slice(0, spec.source.limit) : rows;
}

// --- Hugging Face -----------------------------------------------------------

function hfHeaders(): Record<string, string> {
  const headers: Record<string, string> = { accept: 'application/json' };
  // Gated datasets need Muhammad's own token, supplied via the environment
  // at runtime. It is read here, sent only to huggingface.co, and never
  // stored, logged, or written into any report.
  const token = process.env.HF_TOKEN;
  if (token) headers.authorization = `Bearer ${token}`;
  return headers;
}

const hfIdPath = (hfId: string): string =>
  hfId.split('/').map(encodeURIComponent).join('/');

/**
 * Fetch rows from the Hugging Face datasets-server rows API, paginating
 * (100/request) up to source.limit (default 10000).
 *
 * Licence check first: GET /api/datasets/{id} -> cardData.license. If the
 * card declares a licence and spec.licence does not mention it, that is a
 * WARNING in the result (a human reconciles; we never silently override
 * either side). If the card declares none, that is also a warning: the
 * spec licence stands, but it must have been verified by a human.
 * Metadata unreachable / gated without a token throws — no licence check,
 * no fetch.
 */
export async function fetchHfRows(
  spec: ExternalDatasetSpec,
  fetchFn: typeof fetch = fetch,
): Promise<HfFetchResult> {
  assertSpec(spec);
  const hfId = spec.source.hfId?.trim();
  if (!hfId) throw new Error('spec.source.hfId: required for kind hf (e.g. "org/name")');
  const config = spec.source.config ?? 'default';
  const split = spec.source.split ?? 'train';
  const limit = spec.source.limit ?? DEFAULT_HF_LIMIT;
  const warnings: string[] = [];

  const metaRes = await fetchFn(`https://huggingface.co/api/datasets/${hfIdPath(hfId)}`, {
    headers: hfHeaders(),
  });
  if (!metaRes.ok) {
    const hint = metaRes.status === 401 || metaRes.status === 403
      ? ' Dataset may be gated/private: set HF_TOKEN in the environment (your own token, never stored) and accept the dataset terms on huggingface.co first.'
      : '';
    throw new Error(`HF licence check failed: GET /api/datasets/${hfId} -> HTTP ${metaRes.status}.${hint}`);
  }
  const meta: any = await metaRes.json();
  const apiLicence: string | string[] | undefined = meta?.cardData?.license;
  const apiLicences = (Array.isArray(apiLicence) ? apiLicence : apiLicence ? [apiLicence] : [])
    .map((l) => String(l).trim()).filter(Boolean);
  if (!apiLicences.length) {
    warnings.push(
      `HF card for ${hfId} declares no licence; relying on spec.licence "${spec.licence}". ` +
      'Verify manually that it permits training use before merging.',
    );
  } else {
    const specLicence = spec.licence.toLowerCase();
    const mentioned = apiLicences.some((l) => specLicence.includes(l.toLowerCase()));
    if (!mentioned) {
      warnings.push(
        `Licence mismatch: HF card declares ${apiLicences.join(', ')} but spec.licence is "${spec.licence}". ` +
        'Reconcile by hand (which licence actually governs, and does it permit training?) before merging.',
      );
    }
  }
  if (meta?.gated) {
    warnings.push(`HF dataset ${hfId} is gated; rows fetched with the runtime HF_TOKEN if set.`);
  }

  const rows: Record<string, any>[] = [];
  let totalAvailable: number | undefined;
  while (rows.length < limit) {
    const length = Math.min(HF_PAGE_SIZE, limit - rows.length);
    const url = `https://huggingface.co/api/datasets/${hfIdPath(hfId)}/rows` +
      `?dataset=${encodeURIComponent(hfId)}&config=${encodeURIComponent(config)}` +
      `&split=${encodeURIComponent(split)}&offset=${rows.length}&length=${length}`;
    const res = await fetchFn(url, { headers: hfHeaders() });
    if (!res.ok) {
      const body = (await res.text().catch(() => '')).slice(0, 300);
      const hint = res.status === 401 || res.status === 403
        ? ' Gated/private dataset: set HF_TOKEN in the environment (never stored) and accept the terms first.'
        : res.status === 429 ? ' Rate limited by HF; stop and retry later.' : '';
      throw new Error(`HF rows fetch failed at offset ${rows.length}: HTTP ${res.status} ${body}.${hint}`);
    }
    const page: any = await res.json();
    if (typeof page?.num_rows_total === 'number') totalAvailable = page.num_rows_total;
    const pageRows: any[] = Array.isArray(page?.rows) ? page.rows : [];
    if (!pageRows.length) break;
    for (const entry of pageRows) {
      rows.push(isObj(entry?.row) ? entry.row : entry);
      if (rows.length >= limit) break;
    }
    if (totalAvailable !== undefined && rows.length >= totalAvailable) break;
    if (pageRows.length < length) break;
  }
  if (totalAvailable !== undefined && totalAvailable > rows.length && rows.length >= limit) {
    warnings.push(`Fetched ${rows.length} of ${totalAvailable} rows (source.limit=${limit}).`);
  }
  return { rows, warnings, apiLicence, totalAvailable };
}
