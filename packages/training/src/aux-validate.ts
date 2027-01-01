// Auxiliary (external, licence-clean) row validation — stream G, v3 train-ready.
//
// v3: only the allowlisted files in pipeline.ts (function-calling, Donut
// invoices, CORD if present -> builder model; MASSIVE, Aya, Tatoeba ->
// onboard model) join the SFT mixes. Everything else external lives in
// data/auxiliary-excluded/ or data/reference/ and must never reach a mix;
// EXCLUDED_AUX_SOURCE_RE below is the row-level second line behind that
// file allowlist (a mis-filed excluded row is dropped, not trained on).
//
// Core rows are validated by ./validate.ts against the ERP schemas.
// Auxiliary rows (function/JSON mix, Urdu/onboarding support, bill reading,
// retail demo sample) deliberately do NOT match those schemas, so they get
// their own validator here instead of being waved through or silently
// dropped. Every auxiliary row must carry source + licence tags, pass a
// credential-scrub check, respect length caps, and match the shape of its
// aux task type. Licence VERDICTS live in docs/datasets.md; this file only
// enforces that a row is tagged and that known-blocked / share-alike
// licences never enter the auxiliary mix (share-alike sets stay segregated
// until Muhammad decides the posture — see docs/datasets.md decisions).
import { evalFingerprints, normalizeText } from './leakage';
import type { TrainExample } from './types';

export const AUX_TASKS = [
  'function-calling', // Hermes json-mode + Glaive + ToolACE (builder JSON mix)
  'onboarding-aux', // MASSIVE ur-PK intent/slots (Taskmaster excluded in v3)
  'urdu-sft', // Aya dataset Urdu subset (never Aya models)
  'translation', // Tatoeba en<->ur sentence pairs (onboard language support)
  'bill-reading', // CORD v2 grounded receipt text -> items/total JSON
  'invoice-extraction', // Donut synthetic invoices -> fields/items/summary JSON
  'retail-sample', // Online Retail II sample — EXCLUDED in v3, shape kept so
  // the excluded file can still be validated; never train-ready.
] as const;

/** Aux tasks that may join a v3 train-ready mix (retail-sample may not). */
export const TRAIN_READY_AUX_TASKS = [
  'function-calling', 'onboarding-aux', 'urdu-sft', 'translation',
  'bill-reading', 'invoice-extraction',
] as const;

/** Sources excluded from v3 training wherever they appear (file, source tag,
 * category or id): off-domain intent/dialogue sets, tabular UCI records,
 * When2Call (so the function mix is one number: 319), World Bank reference
 * facts and the Online Retail demo sample. */
export const EXCLUDED_AUX_SOURCE_RE =
  /(taskmaster|banking\s?77|clinc|ai4i|\buci\b|when\s?2\s?call|world\s?bank|online[-_ ]?retail)/i;

/** True when a row (or its file name) belongs to a v3-excluded source. */
export function isExcludedAuxSource(
  ex: Pick<TrainExample, 'id' | 'category' | 'meta'>, fileName = '',
): boolean {
  const haystack = [
    fileName, ex.id ?? '', ex.category ?? '',
    String(ex.meta?.source_dataset ?? ''), String(ex.meta?.converter ?? ''),
  ].join(' ');
  return EXCLUDED_AUX_SOURCE_RE.test(haystack);
}
export type AuxTask = (typeof AUX_TASKS)[number];

/** Function/JSON mix hard cap: 5–10% of core builder+change (2000+3000). */
export const FUNCTION_MIX_MIN = 0.05;
export const FUNCTION_MIX_MAX = 0.10;
export const CORE_BUILDER_CHANGE = 5000;

export const AUX_MAX_ROW_CHARS = 12000;
export const AUX_MAX_ASSISTANT_CHARS = 6000;

const UNKNOWN_LICENCES = new Set([
  '', 'unknown', 'n/a', 'na', 'none', 'tbd', 'todo', '?', '-', 'unspecified',
  'not specified', 'no licence', 'no license', 'proprietary',
]);

/** Licences that must never enter this mix: share-alike (segregated pending
 * a posture decision) and anything non-commercial / research-only. */
const BLOCKED_LICENCE_RE =
  /(cc[- ]by[- ]sa|cc[- ]by[- ]nc|cdla-sharing|share-?alike|non-?commercial|research (purposes )?only)/i;

const isObj = (x: any): x is Record<string, any> =>
  !!x && typeof x === 'object' && !Array.isArray(x);
const hasUrduScript = (s: string): boolean =>
  /[؀-ۿݐ-ݿࢠ-ࣿﭐ-﷿ﹰ-﻿]/.test(s);

// --- Credential scrubbing ---------------------------------------------------
// Synthetic datasets (ToolACE especially) contain credential-LIKE values:
// api keys, passwords, tokens, cookies in dialogue/arguments. The model must
// never learn to echo secrets, so values are replaced before a row is kept
// and the validator re-checks. Patterns target credential VALUES, not the
// mere word "password" (a tool parameter named password is legitimate).

const CREDENTIAL_PATTERNS: { name: string; re: RegExp; replace: string }[] = [
  // key = "value" / "api_key": "value" / password: value (quoted or bare token)
  {
    name: 'credential_assignment',
    re: /((?:api[_-]?key|access[_-]?token|auth[_-]?token|secret[_-]?key|client[_-]?secret|password|passwd|private[_-]?key|session[_-]?id|cookie)\s*["']?\s*[:=]\s*["'])([^"'\s]{4,})(["'])/gi,
    replace: '$1[REDACTED]$3',
  },
  {
    name: 'credential_assignment_bare',
    re: /((?:api[_-]?key|access[_-]?token|auth[_-]?token|secret[_-]?key|client[_-]?secret|password|passwd)\s*[:=]\s*)([A-Za-z0-9_\-.+/=]{6,})/gi,
    replace: '$1[REDACTED]',
  },
  { name: 'bearer_token', re: /\bBearer\s+[A-Za-z0-9_\-.+/=]{8,}/g, replace: 'Bearer [REDACTED]' },
  { name: 'openai_style_key', re: /\bsk-[A-Za-z0-9_\-]{16,}\b/g, replace: '[REDACTED]' },
  { name: 'aws_access_key', re: /\bAKIA[0-9A-Z]{16}\b/g, replace: '[REDACTED]' },
  { name: 'github_token', re: /\bgh[pousr]_[A-Za-z0-9]{20,}\b/g, replace: '[REDACTED]' },
  { name: 'jwt', re: /\beyJ[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{5,}\b/g, replace: '[REDACTED]' },
  {
    name: 'private_key_block',
    re: /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
    replace: '[REDACTED]',
  },
  // Long hex/base64 blobs labelled as key/token/secret nearby are covered
  // above; a bare 40+ char hex string in an argument value is credential-like.
  { name: 'long_hex_secret', re: /(["'])([0-9a-fA-F]{40,})\1/g, replace: '$1[REDACTED]$1' },
];

export interface ScrubResult { text: string; scrubbed: number; kinds: string[] }

/** Replace credential-like values with [REDACTED]; count replacements. */
export function scrubCredentials(text: string): ScrubResult {
  let out = String(text ?? '');
  let scrubbed = 0;
  const kinds: string[] = [];
  for (const { name, re, replace } of CREDENTIAL_PATTERNS) {
    out = out.replace(re, (...args: any[]) => {
      // A value that is already a placeholder/redaction is not a credential.
      const whole = String(args[0]);
      if (/\[REDACTED\]|your[_-]|example|placeholder|xxxx|\*\*\*/i.test(whole)) return whole;
      scrubbed++;
      if (!kinds.includes(name)) kinds.push(name);
      return replace.replace(/\$(\d)/g, (_m, d) => String(args[Number(d)] ?? ''));
    });
  }
  return { text: out, scrubbed, kinds };
}

/** Credential-like values still present (validator side; [REDACTED] is clean). */
export function findCredentials(text: string): string[] {
  return scrubCredentials(text).kinds;
}

/** Scrub every message + raw payload of a row in place-copy; returns count. */
export function scrubExample<T extends TrainExample>(ex: T): { example: T; scrubbed: number; kinds: string[] } {
  let scrubbed = 0;
  const kinds = new Set<string>();
  const scrub = (s: string): string => {
    const r = scrubCredentials(s);
    scrubbed += r.scrubbed;
    r.kinds.forEach((k) => kinds.add(k));
    return r.text;
  };
  const deep = (v: any): any => {
    if (typeof v === 'string') return scrub(v);
    if (Array.isArray(v)) return v.map(deep);
    if (isObj(v)) return Object.fromEntries(Object.entries(v).map(([k, val]) => [k, deep(val)]));
    return v;
  };
  const example = {
    ...ex,
    messages: ex.messages.map((m) => ({ ...m, content: scrub(m.content) })),
    raw: deep(ex.raw),
  } as T;
  return { example, scrubbed, kinds: [...kinds] };
}

// --- Row validation ---------------------------------------------------------

function parseAssistantJson(ex: TrainExample): any {
  const last = [...ex.messages].reverse().find((m) => m.role === 'assistant');
  if (!last) return undefined;
  try { return JSON.parse(last.content); } catch { return undefined; }
}

const billShape = (ex: TrainExample): string[] => {
    const out = parseAssistantJson(ex);
    if (!isObj(out)) return ['assistant_not_json_object'];
    const errs: string[] = [];
    if (!Array.isArray(out.items)) errs.push('items_not_array');
    else if (out.items.some((i: any) => !isObj(i)
      || typeof (i.name ?? i.item_desc) !== 'string'
      || !(i.name ?? i.item_desc).trim())) {
      errs.push('item_bad_shape');
    }
    // CORD carries total; Donut carries summary{total_gross_worth,...}.
    if (out.total === undefined && !isObj(out.summary)
      && !(Array.isArray(out.items) && out.items.length)) {
      errs.push('bill_empty');
    }
    return errs;
};

const SHAPE_CHECKS: Record<AuxTask, (ex: TrainExample) => string[]> = {
  'function-calling': (ex) => {
    const out = parseAssistantJson(ex);
    if (!isObj(out)) return ['assistant_not_json_object'];
    if (ex.meta?.json_mode === true) return []; // schema-faithful JSON object
    if (out.kind === 'question') {
      return typeof out.question === 'string' && out.question.trim()
        ? [] : ['question_missing_text'];
    }
    if (!Array.isArray(out.tool_calls) || !out.tool_calls.length) {
      return ['tool_calls_missing'];
    }
    const bad = out.tool_calls.some(
      (c: any) => !isObj(c) || typeof c.name !== 'string' || !c.name.trim() || !isObj(c.arguments),
    );
    return bad ? ['tool_call_bad_shape'] : [];
  },
  'onboarding-aux': (ex) => {
    // MASSIVE rows: assistant JSON {intent, slots, language}.
    // Taskmaster rows: natural dialogue, meta.dialogue=true, ends assistant.
    if (ex.meta?.dialogue === true) {
      const body = ex.messages.filter((m) => m.role !== 'system');
      if (body.length < 2 || body[body.length - 1].role !== 'assistant') {
        return ['dialogue_must_end_assistant'];
      }
      return body.some((m) => m.role === 'user' && m.content.trim())
        ? [] : ['dialogue_no_user_turn'];
    }
    const out = parseAssistantJson(ex);
    if (!isObj(out)) return ['assistant_not_json_object'];
    const errs: string[] = [];
    if (typeof out.intent !== 'string' || !out.intent.trim()) errs.push('intent_missing');
    if (!isObj(out.slots)) errs.push('slots_not_object');
    if (out.language !== 'ur') errs.push('intent_language_not_ur');
    return errs;
  },
  'urdu-sft': (ex) => {
    const user = ex.messages.filter((m) => m.role === 'user').map((m) => m.content).join('\n');
    const last = [...ex.messages].reverse().find((m) => m.role === 'assistant');
    const errs: string[] = [];
    if (!hasUrduScript(user)) errs.push('user_no_urdu_script');
    if (!last || !hasUrduScript(last.content)) errs.push('assistant_no_urdu_script');
    if (ex.language !== 'ur') errs.push('language_tag_not_ur');
    return errs;
  },
  'bill-reading': billShape,
  'invoice-extraction': billShape,
  translation: (ex) => {
    // Tatoeba rows: assistant JSON {reply, language}; reply script must
    // match the declared language (Urdu script for ur).
    const out = parseAssistantJson(ex);
    if (!isObj(out)) return ['assistant_not_json_object'];
    const errs: string[] = [];
    if (typeof out.reply !== 'string' || !out.reply.trim()) errs.push('reply_missing');
    if (!['en', 'ur'].includes(out.language)) errs.push('reply_language_invalid');
    else if (out.language === 'ur' && typeof out.reply === 'string'
      && !hasUrduScript(out.reply)) errs.push('reply_no_urdu_script');
    return errs;
  },
  'retail-sample': (ex) => {
    const out = parseAssistantJson(ex);
    if (!isObj(out)) return ['assistant_not_json_object'];
    const errs: string[] = [];
    if (typeof out.invoice !== 'string' || !out.invoice.trim()) errs.push('invoice_missing');
    if (!Array.isArray(out.lines) || !out.lines.length) errs.push('lines_missing');
    if (typeof out.total !== 'number' || !Number.isFinite(out.total)) errs.push('total_not_number');
    return errs;
  },
};

/**
 * Validate one auxiliary row. Returns error strings (empty = keepable).
 * Source + licence tags are required on every row; blocked/share-alike
 * licences are rejected here as a second line behind docs/datasets.md.
 */
export function validateAuxExample(ex: TrainExample): string[] {
  const errs: string[] = [];
  if (!ex || typeof ex !== 'object') return ['row_not_an_object'];
  if (!ex.id?.trim()) errs.push('id_missing');
  if (!['builder', 'change', 'onboarding'].includes(ex.task)) errs.push('task_invalid');
  if (!['en', 'ur', 'ur-Latn'].includes(ex.language)) errs.push('language_invalid');
  if (!ex.category?.startsWith('external:')) errs.push('category_not_external');

  const meta = ex.meta ?? {};
  if (meta.external !== true) errs.push('meta_external_missing');
  if (meta.auxiliary !== true) errs.push('meta_auxiliary_missing');
  const source = typeof meta.source_dataset === 'string' ? meta.source_dataset.trim() : '';
  if (!source) errs.push('meta_source_missing');
  const licence = typeof meta.licence === 'string' ? meta.licence.trim() : '';
  if (UNKNOWN_LICENCES.has(licence.toLowerCase())) errs.push('meta_licence_missing_or_unknown');
  else if (BLOCKED_LICENCE_RE.test(licence)) errs.push('meta_licence_blocked_or_share_alike');
  const auxTask = meta.aux_task as AuxTask;
  if (!AUX_TASKS.includes(auxTask)) errs.push('meta_aux_task_invalid');

  const msgs = ex.messages ?? [];
  if (!Array.isArray(msgs) || msgs.length < 2) errs.push('messages_too_few');
  else {
    if (msgs[0].role !== 'system') errs.push('messages_no_system_first');
    if (msgs[msgs.length - 1].role !== 'assistant') errs.push('messages_must_end_assistant');
    if (!msgs.some((m) => m.role === 'user' && m.content?.trim())) errs.push('messages_no_user');
    if (msgs.some((m) => !['system', 'user', 'assistant'].includes(m.role) || typeof m.content !== 'string' || !m.content.trim())) {
      errs.push('message_bad_shape');
    }
  }
  const rowChars = msgs.reduce((n, m) => n + (m.content?.length ?? 0), 0);
  if (rowChars > AUX_MAX_ROW_CHARS) errs.push('row_too_long');
  const assistantChars = msgs
    .filter((m) => m.role === 'assistant')
    .reduce((n, m) => n + m.content.length, 0);
  if (assistantChars > AUX_MAX_ASSISTANT_CHARS) errs.push('assistant_too_long');

  const credKinds = new Set<string>();
  for (const m of msgs) findCredentials(m.content ?? '').forEach((k) => credKinds.add(k));
  if (credKinds.size) errs.push(`credentials_present:${[...credKinds].join(',')}`);

  if (AUX_TASKS.includes(auxTask) && msgs.length >= 2) errs.push(...SHAPE_CHECKS[auxTask](ex));
  return errs;
}

// --- Mix cap + leakage ------------------------------------------------------

/** Function-calling share of the builder+change training mix. */
export function functionMixRatio(functionRows: number, coreBuilderChange = CORE_BUILDER_CHANGE): number {
  if (!Number.isInteger(functionRows) || functionRows < 0) {
    throw new Error(`functionRows must be a non-negative integer, got ${functionRows}`);
  }
  if (!(coreBuilderChange > 0)) throw new Error('coreBuilderChange must be positive');
  // Share measured against core builder+change, per the stream-G brief:
  // 5-10% of core 5000 = 250-500 auxiliary function rows.
  return functionRows / coreBuilderChange;
}

/**
 * Hard cap enforcement: function/JSON auxiliary rows must stay within
 * 5–10% of core builder+change (2000+3000=5000, so 250–500 rows; the
 * fetch target ~400 sits mid-band). Throws outside the band.
 */
export function assertFunctionMixCap(
  functionRows: number,
  coreBuilderChange = CORE_BUILDER_CHANGE,
): { ratio: number; minRows: number; maxRows: number } {
  const ratio = functionMixRatio(functionRows, coreBuilderChange);
  const minRows = Math.ceil(FUNCTION_MIX_MIN * coreBuilderChange);
  const maxRows = Math.floor(FUNCTION_MIX_MAX * coreBuilderChange);
  if (functionRows > maxRows) {
    throw new Error(
      `function-calling mix cap exceeded: ${functionRows} rows is ${(ratio * 100).toFixed(1)}% `
      + `of builder+change mix (max ${FUNCTION_MIX_MAX * 100}%, ${maxRows} rows on core ${coreBuilderChange})`,
    );
  }
  if (functionRows > 0 && functionRows < minRows) {
    throw new Error(
      `function-calling mix below floor: ${functionRows} rows is ${(ratio * 100).toFixed(1)}% `
      + `of builder+change mix (min ${FUNCTION_MIX_MIN * 100}%, ${minRows} rows on core ${coreBuilderChange})`,
    );
  }
  return { ratio, minRows, maxRows };
}

/**
 * Eval-leakage check for auxiliary rows, using the same fingerprints as the
 * core pipeline (./leakage.ts). Auxiliary user text must not equal or
 * contain a whole eval change-request / onboarding script, and must not
 * equal an eval builder description. Returns a reason or null.
 */
export function auxLeakageReason(
  ex: TrainExample,
  fps: Set<string> = evalFingerprints(),
): string | null {
  const userText = normalizeText(
    ex.messages.filter((m) => m.role === 'user').map((m) => m.content).join('\n'),
  );
  if (!userText) return null;
  if (fps.has(`change-request:${userText}`)) return 'eval_change_request_exact';
  if (fps.has(`onboard-script:${userText}`)) return 'eval_onboard_script_exact';
  if (fps.has(`builder-description:${userText}`)) return 'eval_builder_description_exact';
  // Containment: a whole eval request/script embedded in a longer aux turn.
  // Only payloads long enough to be distinctive (short generic requests
  // like "add a field" would false-positive on unrelated external data).
  for (const fp of fps) {
    const sep = fp.indexOf(':');
    const kind = fp.slice(0, sep);
    if (kind === 'builder-profile') continue; // hash payload, not text
    const payload = fp.slice(sep + 1);
    if (payload.length >= 40 && userText.includes(payload)) {
      return `eval_${kind.replace(/-/g, '_')}_contained`;
    }
  }
  return null;
}
