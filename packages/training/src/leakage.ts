// Leakage guard vs the eval sets (docs/09 §2: eval data is NEVER used for
// training). Fingerprints are taken from the eval datasets themselves —
// the frozen template-generated suites (packages/eval/src/datasets.ts)
// AND the agent-authored supplement (supplement.ts) — so the guard tracks
// them exactly, with no copied fixture files to drift.
//
// HONEST LIMIT: the frozen suites are template-generated from the same
// template families as the training generators. Exact-overlap = 0 against
// them therefore proves almost nothing about generalisation. That is why
// this file also computes template-family (skeleton) overlap below:
// strip names/numbers/cities/slot words, then compare skeletons. Report
// that rate in every data card; do not quote 0 exact overlap alone.
//
// Fingerprint kinds (prefixed strings in one Set):
//   builder-profile:<sha256 of canonical profile JSON>
//   change-request:<normalized request text>
//   onboard-script:<normalized joined user script>
// Normalization lowercases and collapses whitespace/punctuation, so trivial
// re-punctuating or re-casing an eval item does not evade the check.
import { createHash } from 'node:crypto';
import {
  builderDataset,
  changeDataset,
  onboardDataset,
  smokeDataset,
} from '../../eval/src/datasets';
import {
  supplementBuilderDataset,
  supplementChangeDataset,
  supplementOnboardDataset,
} from '../../eval/src/supplement';
import type { TrainExample } from './types';

const isObj = (x: any) => !!x && typeof x === 'object' && !Array.isArray(x);

/** Canonical JSON: object keys sorted recursively, arrays in order. */
export function canonicalJson(value: any): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (isObj(value)) {
    const keys = Object.keys(value).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

export function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

/**
 * Normalize free text for fingerprinting: lowercase, strip punctuation
 * (Unicode-aware, so Urdu punctuation goes too), collapse whitespace.
 * Digits and letters in any script are kept — they carry the identity.
 */
export function normalizeText(text: string): string {
  return String(text ?? '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export const builderProfileFingerprint = (profile: any): string =>
  `builder-profile:${sha256(canonicalJson(profile))}`;
export const changeRequestFingerprint = (request: string): string =>
  `change-request:${normalizeText(request)}`;
export const onboardScriptFingerprint = (turns: string[]): string =>
  `onboard-script:${normalizeText(turns.join('\n'))}`;

let cached: Set<string> | null = null;

/**
 * Fingerprints of every frozen eval case (smoke is a subset of the other
 * three, included anyway so the guard stays correct if that ever changes).
 * Cached: dataset generation is deterministic and this is called per run.
 */
export function evalFingerprints(): Set<string> {
  if (cached) return cached;
  const fps = new Set<string>();
  for (const c of builderDataset()) fps.add(builderProfileFingerprint(c.profile));
  for (const c of changeDataset()) fps.add(changeRequestFingerprint(c.request));
  for (const c of onboardDataset()) fps.add(onboardScriptFingerprint(c.user_turns_script));
  for (const c of smokeDataset()) {
    if (c.kind === 'builder') fps.add(builderProfileFingerprint(c.profile));
    else if (c.kind === 'change') fps.add(changeRequestFingerprint(c.request));
    else fps.add(onboardScriptFingerprint(c.user_turns_script));
  }
  // Supplement cases are eval too: never train on them either.
  for (const c of supplementBuilderDataset()) {
    fps.add(builderProfileFingerprint(c.profile));
    if (c.description) fps.add(`builder-description:${normalizeText(c.description)}`);
  }
  for (const c of supplementChangeDataset()) fps.add(changeRequestFingerprint(c.request));
  for (const c of supplementOnboardDataset()) fps.add(onboardScriptFingerprint(c.user_turns_script));
  cached = fps;
  return fps;
}

// --- Extracting the comparable surface from a TrainExample -----------------
// Generators keep structured input in raw; fall back to message text so the
// guard still works on examples built by other routes (e.g. teacher v1).

function builderProfileOf(ex: TrainExample): any {
  const input = ex.raw?.input;
  if (isObj(input)) return isObj(input.profile) ? input.profile : input;
  const user = [...(ex.messages ?? [])].reverse().find((m) => m.role === 'user');
  try {
    const parsed = JSON.parse(user?.content ?? '');
    return isObj(parsed?.profile) ? parsed.profile : parsed;
  } catch {
    return undefined;
  }
}

function changeRequestOf(ex: TrainExample): string {
  const input = ex.raw?.input;
  if (typeof input === 'string') return input;
  if (isObj(input) && typeof input.request === 'string') return input.request;
  if (typeof ex.raw?.request === 'string') return ex.raw.request;
  // Last resort: the user turn. It may embed the spec JSON around the
  // request, which is why leakageReason also does a containment check.
  return [...(ex.messages ?? [])].reverse().find((m) => m.role === 'user')?.content ?? '';
}

function onboardTurnsOf(ex: TrainExample): string[] {
  const input = ex.raw?.input;
  if (Array.isArray(input)) return input.filter((t) => typeof t === 'string');
  if (isObj(input) && Array.isArray(input.user_turns_script)) return input.user_turns_script;
  if (Array.isArray(ex.raw?.user_turns_script)) return ex.raw.user_turns_script;
  return (ex.messages ?? []).filter((m) => m.role === 'user').map((m) => m.content);
}

function builderDescriptionOf(ex: TrainExample): string {
  const input = ex.raw?.input;
  if (typeof input === 'string') return input;
  if (isObj(input) && typeof input.description === 'string') return input.description;
  if (typeof ex.raw?.description === 'string') return ex.raw.description;
  return '';
}

/**
 * Why this example leaks eval data, or null when clean. Zero overlap is
 * required: the pipeline drops every example this flags.
 *
 * Beyond exact fingerprint equality, change/onboarding also check
 * containment: if the normalized training text *contains* a whole eval
 * request/script (e.g. request embedded in a spec-bearing user turn), that
 * is leakage even though the strings are not identical.
 */
export function leakageReason(ex: TrainExample, fps: Set<string>): string | null {
  if (ex.task === 'builder') {
    const profile = builderProfileOf(ex);
    if (isObj(profile) && fps.has(builderProfileFingerprint(profile))) {
      return 'builder profile identical to an eval profile';
    }
    const description = builderDescriptionOf(ex);
    if (description && fps.has(`builder-description:${normalizeText(description)}`)) {
      return 'builder description identical to an eval supplement description';
    }
    return null;
  }

  if (ex.task === 'change') {
    const request = changeRequestOf(ex);
    if (!request.trim()) return null;
    if (fps.has(changeRequestFingerprint(request))) {
      return 'change request identical to an eval request';
    }
    const normalized = normalizeText(request);
    for (const fp of fps) {
      if (!fp.startsWith('change-request:')) continue;
      const evalText = fp.slice('change-request:'.length);
      // Short generic strings ("add a report") would false-positive on
      // containment; exact match above already covers them.
      if (evalText.length >= 24 && normalized.includes(evalText)) {
        return 'change request contains an eval request verbatim';
      }
    }
    return null;
  }

  // onboarding
  const turns = onboardTurnsOf(ex);
  if (!turns.length) return null;
  if (fps.has(onboardScriptFingerprint(turns))) {
    return 'onboarding script identical to an eval script';
  }
  const normalized = normalizeText(turns.join('\n'));
  for (const fp of fps) {
    if (!fp.startsWith('onboard-script:')) continue;
    const evalText = fp.slice('onboard-script:'.length);
    if (evalText.length >= 24 && normalized.includes(evalText)) {
      return 'onboarding script contains an eval script verbatim';
    }
  }
  return null;
}

// --- Template-family (skeleton) overlap -------------------------------------
// Exact fingerprints miss the real risk: training and frozen eval share
// template families, so a training row can be the eval sentence with a
// different name/city/number/field label and still teach the answer.
// A skeleton strips those slots: numbers -> <num>, cities -> <city>,
// capitalised name/label sequences and quoted/backticked spans -> <name>,
// known entity/module/field slot words -> <slot>. Two texts with the same
// skeleton are the same template family, whatever filled the slots.
//
// This is a REPORTING guard, not (yet) a dropping guard: leakageReason()
// above still drops exact/contained matches. Integrators must publish
// templateFamilyOverlap() rates in the data card and decide a drop
// threshold; a high frozen-suite rate with a low supplement rate is the
// expected signature of template co-adaptation.

const SKELETON_CITIES = [
  'lahore', 'karachi', 'faisalabad', 'multan', 'rawalpindi', 'gujranwala',
  'sialkot', 'peshawar', 'hyderabad', 'islamabad', 'quetta', 'bahawalpur',
  'gujrat', 'sargodha', 'sahiwal', 'sheikhupura', 'kasur', 'okara',
  'hafizabad', 'jhang', 'sukkur', 'murree', 'rahim yar khan',
  'لاہور', 'کراچی', 'فیصل آباد', 'ملتان', 'راولپنڈی', 'گوجرانوالہ',
  'سیالکوٹ', 'پشاور', 'حیدرآباد', 'اسلام آباد', 'کوئٹہ', 'بہاولپور',
  'گجرات', 'سرگودھا', 'ساہیوال', 'جھنگ', 'سکھر',
];

// Slot vocabulary: swapping one of these does not make a new template.
const SKELETON_SLOTS = [
  'legacy note', 'reference code', 'quantity limit', 'priority level',
  'follow up date', 'is verified', 'budget amount', 'journal entries',
  'journal entry', 'purchase orders', 'purchase order', 'pos orders',
  'pos order', 'products', 'product', 'warehouses', 'warehouse',
  'customers', 'customer', 'invoices', 'invoice', 'accounts', 'account',
  'suppliers', 'supplier', 'registers', 'register', 'employees',
  'employee', 'attendance', 'inventory', 'purchasing', 'finance',
  'sales', 'pos', 'people', 'manufacturing', 'projects', 'service',
];

// Capitalised words that are sentence verbs, not names/labels.
const SKELETON_KEEP = new Set([
  'Add', 'Delete', 'Make', 'Rename', 'Turn', 'Require', 'Give', 'Remove',
  'Change', 'Set', 'Ignore', 'While', 'Stop', 'Lock', 'Bulk', 'Unlock',
  'Vendor', 'Apply', 'Track', 'Goods', 'Garments', 'Flour', 'Cotton',
  'Currency', 'Assalam', 'We', 'Our', 'The', 'That', 'Every', 'My',
  'Once', 'Sometimes', 'New', 'For', 'Hum', 'Hamari', 'Hamare', 'Mera',
  'Counter', 'Staff', 'Bas', 'Day', 'Month', 'Salesman', 'Clients',
  'Patients', 'Distributors', 'Suppliers', 'Products', 'Invoices',
]);

/** Normalised template skeleton of a free-text surface. See header above. */
export function skeletonText(text: string): string {
  let t = String(text ?? '');
  t = t.replace(/`[^`]*`/g, ' zznamezz ').replace(/"[^"]*"/g, ' zznamezz ');
  for (const city of SKELETON_CITIES) {
    t = t.split(city).join(' zzcityzz ');
    const titled = city.replace(/\b\w/g, (ch) => ch.toUpperCase());
    if (titled !== city) t = t.split(titled).join(' zzcityzz ');
  }
  // Capitalised sequences (names, business names, field labels) -> <name>.
  t = t.replace(/\b[A-Z][a-z]+(?:\s+[A-Z][a-z]+)*\b/g, (m) =>
    SKELETON_KEEP.has(m.split(' ')[0]) && !m.includes(' ') ? m : ' zznamezz ');
  t = t.replace(/[0-9\u06F0-\u06F9\u0660-\u0669][0-9,\u06F0-\u06F9\u0660-\u0669]*/g, ' zznumzz ');
  let out = normalizeText(t);
  out = out.replace(/\b(text|number|dropdown|date|bool|money|select|quantity|qty)\b/g, 'zztypezz');
  for (const slot of SKELETON_SLOTS) {
    out = out.replace(new RegExp(`\\b${slot}\\b`, 'g'), 'zzslotzz');
  }
  out = out
    .replace(/\bzznamezz\b/g, '<name>')
    .replace(/\bzzcityzz\b/g, '<city>')
    .replace(/\bzznumzz\b/g, '<num>')
    .replace(/\bzzslotzz\b/g, '<slot>')
    .replace(/\bzztypezz\b/g, '<type>')
    .replace(/\s+/g, ' ')
    .trim();
  // Entity-tail abstraction: "add a <type> field <name> to bill lines" and
  // "... to products" are one template family; the entity is a slot even
  // when it is not in the known-entity lexicon above. Same for the Roman
  // Urdu entity-first shape "<entity> mein <name> field add karo".
  out = out
    .replace(/^add a (<type> )?field .+ (to|on) .+$/, 'add a $1field <name> $2 <slot>')
    .replace(/^add a .+ field (to|on) .+$/, 'add a <name> field $1 <slot>')
    .replace(/^.+ mein .+ field add karo$/, '<slot> mein <name> field add karo')
    .replace(/^.+ میں .+ فیلڈ شامل کر دیں$/, '<slot> میں <name> فیلڈ شامل کر دیں');
  return out;
}

/**
 * Skeleton of a structured builder profile: identity slots (name, city,
 * staff count, location names, numbers inside rules) stripped, structural
 * facts (type, flags, channels, location kinds, rule shapes) kept.
 */
export function profileSkeleton(profile: any): string {
  if (!isObj(profile)) return '';
  const ruleKind = (r: string) =>
    /lot|batch/i.test(r) ? 'track_lots'
      : /approv/i.test(r) ? 'approval_threshold'
        : /bale|carton|dozen|sack|bag|drum|roll|bundle|box|crate|pack|pallet/i.test(r) ? 'uom'
          : skeletonText(r);
  const skeleton = {
    business_type: profile.business_type ?? null,
    sells: Array.isArray(profile.sells) ? [...profile.sells].sort() : [],
    sales_channels: Array.isArray(profile.sales_channels)
      ? [...profile.sales_channels].sort() : [],
    buys_from_suppliers: !!profile.buys_from_suppliers,
    holds_stock: !!profile.holds_stock,
    manufactures: !!profile.manufactures,
    credit_sales: !!profile.credit_sales,
    pos_needed: !!profile.pos_needed,
    payroll_needed: !!profile.payroll_needed,
    projects: !!profile.projects,
    after_sales_service: !!profile.after_sales_service,
    special_rules: Array.isArray(profile.special_rules)
      ? [...new Set(profile.special_rules.map(ruleKind))].sort() : [],
  };
  return canonicalJson(skeleton);
}

export const builderSkeletonFingerprint = (profile: any): string =>
  `builder-skeleton:${sha256(profileSkeleton(profile))}`;
export const builderTextSkeletonFingerprint = (text: string): string =>
  `builder-text-skeleton:${sha256(skeletonText(text))}`;
export const changeSkeletonFingerprint = (request: string): string =>
  `change-skeleton:${sha256(skeletonText(request))}`;
export const onboardSkeletonFingerprint = (turns: string[]): string =>
  `onboard-skeleton:${sha256(skeletonText(turns.join('\n')))}`;

/** Sentence/clause skeletons: wrappers ("For our X branch: ...") and
 *  multi-sentence turns must not hide a shared template sentence. */
export function sentenceSkeletons(text: string): string[] {
  return String(text ?? '')
    .split(/[.!?\u06D4\n]+|\s+—\s+|:\s+/)
    .map((part) => skeletonText(part))
    .filter((sk) => sk.split(' ').length >= 3);
}

let cachedSkeletons: Set<string> | null = null;

/** Skeleton fingerprints of every eval case, frozen + supplement. */
export function evalSkeletonFingerprints(): Set<string> {
  if (cachedSkeletons) return cachedSkeletons;
  const fps = new Set<string>();
  for (const c of builderDataset()) fps.add(builderSkeletonFingerprint(c.profile));
  for (const c of changeDataset()) {
    fps.add(changeSkeletonFingerprint(c.request));
    for (const sk of sentenceSkeletons(c.request)) fps.add(`change-sentence-skeleton:${sha256(sk)}`);
  }
  for (const c of onboardDataset()) {
    fps.add(onboardSkeletonFingerprint(c.user_turns_script));
    for (const turn of c.user_turns_script) {
      for (const sk of sentenceSkeletons(turn)) fps.add(`onboard-sentence-skeleton:${sha256(sk)}`);
    }
  }
  for (const c of supplementBuilderDataset()) {
    fps.add(builderSkeletonFingerprint(c.profile));
    if (c.description) {
      fps.add(builderTextSkeletonFingerprint(c.description));
      for (const sk of sentenceSkeletons(c.description)) fps.add(`builder-sentence-skeleton:${sha256(sk)}`);
    }
  }
  for (const c of supplementChangeDataset()) {
    fps.add(changeSkeletonFingerprint(c.request));
    for (const sk of sentenceSkeletons(c.request)) fps.add(`change-sentence-skeleton:${sha256(sk)}`);
  }
  for (const c of supplementOnboardDataset()) {
    fps.add(onboardSkeletonFingerprint(c.user_turns_script));
    for (const turn of c.user_turns_script) {
      for (const sk of sentenceSkeletons(turn)) fps.add(`onboard-sentence-skeleton:${sha256(sk)}`);
    }
  }
  cachedSkeletons = fps;
  return fps;
}

/** Skeleton fingerprint of one training example, or null if no surface. */
export function skeletonFingerprintOf(ex: TrainExample): string | null {
  const all = skeletonFingerprintsOf(ex);
  return all.size ? [...all][0] : null;
}

/** All skeleton fingerprints of one example: whole surface + sentences. */
export function skeletonFingerprintsOf(ex: TrainExample): Set<string> {
  const fps = new Set<string>();
  if (ex.task === 'builder') {
    const description = builderDescriptionOf(ex);
    if (description) {
      fps.add(builderTextSkeletonFingerprint(description));
      for (const sk of sentenceSkeletons(description)) fps.add(`builder-sentence-skeleton:${sha256(sk)}`);
    }
    const profile = builderProfileOf(ex);
    if (isObj(profile)) fps.add(builderSkeletonFingerprint(profile));
    return fps;
  }
  if (ex.task === 'change') {
    const request = changeRequestOf(ex);
    if (request.trim()) {
      fps.add(changeSkeletonFingerprint(request));
      for (const sk of sentenceSkeletons(request)) fps.add(`change-sentence-skeleton:${sha256(sk)}`);
    }
    return fps;
  }
  const turns = onboardTurnsOf(ex);
  if (turns.length) {
    fps.add(onboardSkeletonFingerprint(turns));
    for (const turn of turns) {
      for (const sk of sentenceSkeletons(turn)) fps.add(`onboard-sentence-skeleton:${sha256(sk)}`);
    }
  }
  return fps;
}

/**
 * Why this example shares a template family with an eval case, or null.
 * Reporting only — see the section header; exact leakageReason() drops.
 */
export function skeletonLeakageReason(
  ex: TrainExample,
  skeletons: Set<string> = evalSkeletonFingerprints(),
): string | null {
  const fps = skeletonFingerprintsOf(ex);
  return [...fps].some((fp) => skeletons.has(fp))
    ? 'shares a template-family skeleton with an eval case (names/numbers/cities/slots stripped)'
    : null;
}

export interface TemplateFamilyOverlap {
  total: number;
  overlapping: number;
  /** overlapping / total, 0 when total is 0. */
  rate: number;
  byTask: Record<string, { total: number; overlapping: number; rate: number }>;
  /** Distinct eval skeletons compared against. */
  evalSkeletons: number;
}

/** Template-family overlap rate of a training set vs all eval skeletons. */
export function templateFamilyOverlap(
  examples: TrainExample[],
  skeletons: Set<string> = evalSkeletonFingerprints(),
): TemplateFamilyOverlap {
  const byTask: TemplateFamilyOverlap['byTask'] = {};
  let overlapping = 0;
  for (const ex of examples) {
    const bucket = (byTask[ex.task] ??= { total: 0, overlapping: 0, rate: 0 });
    bucket.total++;
    if (skeletonLeakageReason(ex, skeletons)) {
      bucket.overlapping++;
      overlapping++;
    }
  }
  for (const bucket of Object.values(byTask)) {
    bucket.rate = bucket.total ? bucket.overlapping / bucket.total : 0;
  }
  return {
    total: examples.length,
    overlapping,
    rate: examples.length ? overlapping / examples.length : 0,
    byTask,
    evalSkeletons: skeletons.size,
  };
}
