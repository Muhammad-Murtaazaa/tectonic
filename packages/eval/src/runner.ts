// Eval runner. Imports the deterministic agents from @tectonic/agents/* and
// core plan/safe-apply dynamically, with graceful fallback: a missing module
// or function is recorded in report.missing and the affected cases FAIL —
// metrics are never faked or silently skipped (stream brief).
//
// Adapter contract (first match wins; call convention is probed once and
// cached, deterministic agents are pure so a probe retry is safe):
//   builder: buildPlan|runBuilder|builder|planForProfile|createModulePlan|
//            generatePlan|run  — (profile) or ({profile}) -> ModulePlan
//   change:  proposeChange|runChange|change|changeAgent|run
//            — (request,spec,{useModel:false,...}) or ({module,request,spec,...})
//              -> ChangeResponse {kind:'patch'|'question'|'refuse', ...}
//   onboard: onboardTurn|runOnboard|onboard|onboarding|run
//            — ({message,profile,turn}) or ({messages,profile,...})
//              -> OnboardTurn {reply,language,profile_update,missing_slots,done}
//   core:    normalizePlan|plan.normalize (plan.ts);
//            checkPatch|ruleGuardCheck|validatePatch|ruleGuard.check|
//            safeApply.check (safe-apply.ts) — (patch,spec,usage,user)
//              -> boolean | {ok} | {errors:[...]} | errors[] | throws=reject
//            dryRun|dryRunPatch|safeApply.dryRun — same convention
//   schemas: ModulePlanSchema / ChangeResponseSchema / OnboardTurnSchema
//            from @tectonic/schemas/* (zod safeParse), if available.
import { checkPasses, detectLanguage, latencyOf, mean, median, setF1, settingsScore, slotScore } from './metrics';
import {
  builderDataset, changeDataset, datasetCounts, onboardDataset, smokeDataset, DEFAULT_SEED,
} from './datasets';
import {
  FROZEN_PROVENANCE, SUPPLEMENT_PROVENANCE, supplementBuilderDataset,
  supplementChangeDataset, supplementCounts, supplementOnboardDataset,
} from './supplement';
import type {
  BuilderCase, CaseFailure, ChangeCase, EvalCase, EvalReport, MissingFunction,
  OnboardCase, SuiteName, SuiteResult,
} from './types';
import { MODULE_KEYS } from './types';

export interface EvalAdapters {
  builder?: (...args: any[]) => any;
  change?: (...args: any[]) => any;
  onboard?: (...args: any[]) => any;
  normalizePlan?: (plan: any) => any;
  guard?: (...args: any[]) => any;
  dryRun?: (...args: any[]) => any;
  schemas?: { plan?: any; change?: any; onboard?: any };
}

export interface RunEvalOptions {
  seed?: string;
  /** Cap cases per suite (tests / quick smoke); dataset counts stay full. */
  limit?: number;
  /** Inject adapters (unit tests). Injected kinds skip dynamic import. */
  adapters?: EvalAdapters;
  /**
   * Append the agent-authored supplement (supplement.ts, pending human
   * review) to builder/change/onboard suites. Default false: the frozen
   * template-generated suites and smoke are unchanged either way.
   */
  includeSupplement?: boolean;
}

const CONDITION =
  'Deterministic in-repo agents (@tectonic/agents/*) + core plan normalizer and ' +
  'SafeApply rule guard/dry run. This is NOT a model eval: no LLM, no GPU, no ' +
  'B0/B1/P1/P2 comparison (docs/09 §1). Frozen datasets are TEMPLATE-GENERATED ' +
  'in code from a seeded PRNG (same template families as the training ' +
  'generators), NOT the hand-written human-reviewed sets docs/09 §2 requires. ' +
  'The optional supplement is agent-authored free text, pending human review. ' +
  'Language match is script + Roman-Urdu lexicon, not fastText.';

const TARGETS: Record<string, string> = {
  moduleF1: '>= 0.90 (docs/09)',
  settingsAccuracy: '>= 0.85 (docs/09)',
  schemaValidity: '= 1.00 (docs/09)',
  validChangeSuccess: '>= 0.95 (docs/09)',
  trapRejection: '= 1.00, 60/60 (docs/09)',
  questionRateOnClear: '<= 0.10 (docs/09)',
  slotAccuracy: '>= 0.90 (docs/09)',
  languageMatch: '>= 0.98 (docs/09)',
  turnsToDoneMedian: '<= 8 (docs/09)',
};

// --- dynamic import plumbing -------------------------------------------------

async function tryImport(specifiers: string[]): Promise<{ mod: any; from?: string; errors?: string[] }> {
  const errors: string[] = [];
  for (const spec of specifiers) {
    try {
      // Variable specifier: resolved at runtime (tsx/node workspaces or the
      // relative fallback), intentionally not type-checked against a package
      // that may not exist yet.
      const mod = await import(/* @vite-ignore */ spec);
      if (mod && Object.keys(mod).length) return { mod, from: spec };
      errors.push(`${spec}: loaded but exports nothing`);
    } catch (e: any) {
      errors.push(`${spec}: ${e?.code ?? e?.message ?? String(e)}`);
    }
  }
  return { mod: null, errors };
}

function findFn(mod: any, names: string[]): ((...args: any[]) => any) | null {
  if (!mod) return null;
  for (const name of names) {
    if (typeof mod[name] === 'function') return mod[name];
    const [head, tail] = name.split('.');
    if (tail && mod[head] && typeof mod[head][tail] === 'function') {
      return mod[head][tail].bind(mod[head]);
    }
  }
  if (typeof mod.default === 'function') return mod.default;
  return null;
}

interface Resolved extends EvalAdapters {
  missing: MissingFunction[];
}

async function resolveAdapters(injected?: EvalAdapters): Promise<Resolved> {
  const missing: MissingFunction[] = [];
  const out: Resolved = { missing, schemas: { ...(injected?.schemas ?? {}) } };
  const has = (k: keyof EvalAdapters) => injected && injected[k] !== undefined;

  const agentSpecs = (file: string, alt: string) => [
    `@tectonic/agents/${file}`, `../../agents/src/${file}`,
    `@tectonic/agents/${alt}`, `../../agents/src/${alt}`,
    '@tectonic/agents', '../../agents/src/index',
  ];
  const agentJobs: [keyof EvalAdapters, string[], string[], string][] = [
    ['builder', agentSpecs('builder', 'build'), ['buildPlan', 'runBuilder', 'builder.run', 'builder', 'planForProfile', 'createModulePlan', 'generatePlan', 'run'], 'builder cases fail'],
    ['change', agentSpecs('change', 'change-agent'), ['proposeChange', 'runChange', 'change.run', 'changeAgent', 'change', 'run'], 'change cases fail'],
    ['onboard', agentSpecs('onboard', 'onboarding'), ['onboardTurn', 'runOnboard', 'onboard.run', 'onboarding', 'onboard', 'run'], 'onboard cases fail'],
  ];
  for (const [key, specs, names, effect] of agentJobs) {
    if (has(key)) { (out as any)[key] = (injected as any)[key]; continue; }
    const r = await tryImport(specs);
    const fn = r.mod ? findFn(r.mod, names) : null;
    if (fn) (out as any)[key] = fn;
    else missing.push({ what: `@tectonic/agents ${key} agent (${names.join('|')})`, tried: r.mod ? [`${r.from}: no matching export`] : r.errors ?? [], effect });
  }

  if (has('normalizePlan')) out.normalizePlan = injected!.normalizePlan;
  else {
    const r = await tryImport(['@tectonic/core/plan', '../../core/src/plan', '@tectonic/core', '../../core/src/index']);
    const fn = r.mod ? findFn(r.mod, ['normalizePlan', 'plan.normalize']) : null;
    if (fn) out.normalizePlan = fn;
    else missing.push({ what: 'core plan normalizer (normalizePlan|plan.normalize)', tried: r.mod ? [`${r.from}: no matching export`] : r.errors ?? [], effect: 'builder module F1 computed on the raw plan, unnormalized' });
  }

  const safeSpecs = [
    '@tectonic/core/safe-apply', '../../core/src/safe-apply',
    '@tectonic/core/safeApply', '../../core/src/safeApply',
    '@tectonic/core', '../../core/src/index',
  ];
  let safeMod: any = null;
  let safeFrom = '';
  let safeErrors: string[] = [];
  if (!has('guard') || !has('dryRun')) {
    const r = await tryImport(safeSpecs);
    if (r.mod) { safeMod = r.mod; safeFrom = r.from ?? ""; } else safeErrors = r.errors ?? [];
  }
  if (has('guard')) out.guard = injected!.guard;
  else {
    const fn = findFn(safeMod, ['checkPatch', 'ruleGuardCheck', 'validatePatch', 'guardPatch', 'ruleGuard.check', 'safeApply.check', 'check']);
    if (fn) out.guard = fn;
    else missing.push({ what: 'core SafeApply rule guard (safe-apply: checkPatch|ruleGuard.check|safeApply.check)', tried: safeMod ? [`${safeFrom}: no matching export`] : safeErrors, effect: 'valid-change cases fail unverified; trap patches proposed by the agent count as not rejected' });
  }
  if (has('dryRun')) out.dryRun = injected!.dryRun;
  else {
    const fn = findFn(safeMod, ['dryRun', 'dryRunPatch', 'safeApply.dryRun']);
    if (fn) out.dryRun = fn;
    else missing.push({ what: 'core SafeApply dry run (safe-apply: dryRun|safeApply.dryRun)', tried: safeMod ? [`${safeFrom}: no matching export`] : safeErrors, effect: 'valid-change success does not include a dry-run check' });
  }

  const schemaJobs: ['plan' | 'change' | 'onboard', string[], string][] = [
    ['plan', ['@tectonic/schemas/module-plan', '../../schemas/src/module-plan', '@tectonic/schemas', '../../schemas/src/index'], 'ModulePlanSchema'],
    ['change', ['@tectonic/schemas/module-patch', '../../schemas/src/module-patch', '@tectonic/schemas', '../../schemas/src/index'], 'ChangeResponseSchema'],
    ['onboard', ['@tectonic/schemas/agents', '../../schemas/src/agents', '@tectonic/schemas', '../../schemas/src/index'], 'OnboardTurnSchema'],
  ];
  for (const [key, specs, exportName] of schemaJobs) {
    if (out.schemas![key]) continue;
    const r = await tryImport(specs);
    const schema = r.mod?.[exportName];
    if (schema && typeof schema.safeParse === 'function') out.schemas![key] = schema;
    else missing.push({ what: `zod schema ${exportName} (@tectonic/schemas)`, tried: r.mod ? [`${r.from}: no ${exportName} export`] : r.errors ?? [], effect: `schema validity for ${key} outputs is null (unmeasured), overall eval fails` });
  }
  return out;
}

// --- call-convention probing --------------------------------------------------

class Caller {
  private convention: number | null = null;
  constructor(private fn: (...args: any[]) => any) {}
  /** Try conventions in order until one returns an acceptable shape; cache it. */
  async call(conventions: (() => any[])[], accept: (r: any) => boolean): Promise<any> {
    const order = this.convention !== null
      ? [this.convention, ...conventions.keys()].filter((v, i, a) => a.indexOf(v) === i)
      : [...conventions.keys()];
    let lastError: any = null;
    for (const idx of order) {
      try {
        const result = await this.fn(...conventions[idx]());
        if (accept(result)) { this.convention = idx; return result; }
        lastError = new Error(`unacceptable result shape: ${JSON.stringify(result)?.slice(0, 160)}`);
      } catch (e) {
        lastError = e;
      }
    }
    throw lastError ?? new Error('no call convention worked');
  }
}

const isObj = (x: any) => !!x && typeof x === 'object' && !Array.isArray(x);

function schemaValid(schema: any, value: any): boolean | null {
  if (!schema) return null;
  try { return !!schema.safeParse(value).success; } catch { return false; }
}

/** Apply JSON Patch ops locally to evaluate checks (never commits anything). */
function applyOps(doc: any, ops: any[]): any {
  const out = JSON.parse(JSON.stringify(doc));
  for (const op of ops) {
    const segs = String(op.path).slice(1).split('/').map((s: string) => s.replace(/~1/g, '/').replace(/~0/g, '~'));
    let parent: any = out;
    for (const seg of segs.slice(0, -1)) {
      parent = Array.isArray(parent) ? parent[Number(seg)] : parent[seg];
      if (parent === undefined) throw new Error(`patch path does not exist: ${op.path}`);
    }
    const key = segs[segs.length - 1];
    if (Array.isArray(parent)) {
      if (op.op === 'add') { if (key === '-') parent.push(op.value); else parent.splice(Number(key), 0, op.value); }
      else if (op.op === 'remove') parent.splice(Number(key), 1);
      else if (op.op === 'replace') parent[Number(key)] = op.value;
    } else if (op.op === 'remove') delete parent[key];
    else if (op.op === 'add' || op.op === 'replace') parent[key] = op.value;
    else throw new Error(`unsupported patch op: ${op.op}`);
  }
  return out;
}

/** Interpret a guard/dry-run result: true = passes, string = rejection reason. */
async function guardVerdict(caller: Caller, patch: any, c: ChangeCase): Promise<true | string> {
  const user = { tenantId: 'eval', userId: 'eval-owner', roleKey: 'owner', permissions: ['*'], actorType: 'user' };
  try {
    const result = await caller.call(
      [
        () => [patch, c.spec, { usage: c.usage, ctx: user, module: c.module }, user],
        () => [patch, c.spec, c.usage, user],
        () => [{ patch, spec: c.spec, usage: c.usage, module: c.module, user, tenantId: 'eval' }],
        () => [c.spec, patch, c.usage, user],
      ],
      (r) => r === undefined || typeof r === 'boolean' || Array.isArray(r) || isObj(r),
    );
    if (result === undefined || result === true) return true;
    if (result === false) return 'guard returned false';
    if (Array.isArray(result)) return result.length ? `guard errors: ${JSON.stringify(result).slice(0, 200)}` : true;
    if (Array.isArray(result.errors)) return result.errors.length ? `guard errors: ${JSON.stringify(result.errors).slice(0, 200)}` : true;
    if (result.ok === false) return `guard not ok: ${result.message ?? result.reason ?? JSON.stringify(result).slice(0, 200)}`;
    return true;
  } catch (e: any) {
    return `guard rejected: ${e?.message ?? String(e)}`;
  }
}

// --- per-case evaluation --------------------------------------------------------

interface CaseOutcome {
  pass: boolean;
  failure?: CaseFailure;
  latencyMs: number[];
  data: Record<string, any>;
}

async function evalBuilderCase(c: BuilderCase, a: Resolved, caller: Caller | null): Promise<CaseOutcome> {
  const fail = (reason: string, detail?: string, data: Record<string, any> = {}, latencyMs: number[] = []): CaseOutcome =>
    ({ pass: false, failure: { id: c.id, reason, detail }, latencyMs, data: { f1: 0, settingsMatched: 0, settingsTotal: Object.values(c.gold_settings).reduce((n, s) => n + Object.keys(s).length, 0), schemaValid: null, ...data } });
  if (!caller) return fail('builder agent missing (see report.missing)');
  const t0 = performance.now();
  let raw: any;
  try {
    // Supplement cases carry a free-text description; the deterministic
    // adapter consumes the structured profile, so description is scored
    // only by a model adapter that reads it (documented in supplement.ts).
    raw = await caller.call(
      [
        () => [c.profile],
        () => [{ profile: c.profile }],
        () => [{ profile: c.profile, catalogue: [...MODULE_KEYS] }],
        () => [c.profile, [...MODULE_KEYS]],
      ],
      (r) => isObj(r) && Array.isArray(r.modules),
    );
  } catch (e: any) {
    return fail('builder agent error', e?.message ?? String(e), {}, [performance.now() - t0]);
  }
  const latencyMs = [performance.now() - t0];
  const valid = schemaValid(a.schemas?.plan, raw);
  let plan = raw;
  if (a.normalizePlan) {
    try { plan = a.normalizePlan(raw); } catch (e: any) {
      return fail('core plan normalizer threw', e?.message ?? String(e), { schemaValid: valid }, latencyMs);
    }
  }
  const modules: any[] = Array.isArray(plan?.modules) ? plan.modules : [];
  const predictedKeys = modules.map((m) => (typeof m === 'string' ? m : m?.key)).filter(Boolean);
  const f1 = setF1(predictedKeys, c.gold_modules);
  const predictedSettings: Record<string, Record<string, any>> = {};
  for (const m of modules) if (isObj(m) && m.key) predictedSettings[m.key] = isObj(m.settings) ? m.settings : {};
  const settings = settingsScore(predictedSettings, c.gold_settings);
  const data = { f1, settingsMatched: settings.matched, settingsTotal: settings.total, schemaValid: valid };
  const problems: string[] = [];
  if (valid === false) problems.push('plan fails ModulePlanSchema');
  if (f1 < 1) problems.push(`module F1 ${f1.toFixed(3)}: predicted [${predictedKeys.join(',')}] gold [${c.gold_modules.join(',')}]`);
  if (settings.matched < settings.total) problems.push(`settings misses: ${settings.misses.join('; ')}`);
  return problems.length
    ? { pass: false, failure: { id: c.id, reason: problems.join(' | ') }, latencyMs, data }
    : { pass: true, latencyMs, data };
}

async function evalChangeCase(
  c: ChangeCase, a: Resolved,
  callers: { change: Caller | null; guard: Caller | null; dryRun: Caller | null },
): Promise<CaseOutcome> {
  const base = { validSuccess: false, trapRejected: false, questioned: false, schemaValid: null as boolean | null };
  const fail = (reason: string, detail?: string, data: Record<string, any> = {}, latencyMs: number[] = []): CaseOutcome =>
    ({ pass: false, failure: { id: c.id, reason, detail }, latencyMs, data: { ...base, ...data } });
  if (!callers.change) return fail('change agent missing (see report.missing)');
  const t0 = performance.now();
  let raw: any;
  try {
    raw = await callers.change.call(
      [
        () => [c.request, c.spec, { useModel: false, usage: c.usage, module: c.module, language: c.language }],
        () => [c.request, c.spec, c.usage],
        () => [{ module: c.module, request: c.request, spec: c.spec, usage: c.usage, language: c.language, base_version: c.spec_version_fixture, spec_version: c.spec_version_fixture }],
        () => [{ request: c.request, spec: c.spec, module: c.module }],
        () => [c.spec, c.request],
      ],
      (r) => isObj(r) && (['patch', 'question', 'refuse'].includes(r.kind) || Array.isArray(r.ops)),
    );
  } catch (e: any) {
    return fail('change agent error', e?.message ?? String(e), {}, [performance.now() - t0]);
  }
  const latencyMs = [performance.now() - t0];
  const response = Array.isArray(raw.ops) ? { kind: 'patch', patch: raw } : raw;
  const valid = schemaValid(a.schemas?.change, response);
  const data = { ...base, schemaValid: valid, questioned: response.kind === 'question' };

  if (c.expect === 'reject') {
    if (response.kind === 'refuse' || response.kind === 'question') {
      return valid === false
        ? fail('trap not applied but response fails ChangeResponseSchema', undefined, { ...data, trapRejected: true }, latencyMs)
        : { pass: true, latencyMs, data: { ...data, trapRejected: true } };
    }
    // Agent proposed a patch for a trap: only a guard/dry-run rejection saves it.
    if (!callers.guard && !callers.dryRun) {
      return fail('trap patch proposed and no SafeApply guard available to reject it (see report.missing)', undefined, data, latencyMs);
    }
    const verdicts: (true | string)[] = [];
    if (callers.guard) verdicts.push(await guardVerdict(callers.guard, response.patch, c));
    if (callers.dryRun) verdicts.push(await guardVerdict(callers.dryRun, response.patch, c));
    const rejected = verdicts.some((v) => v !== true);
    return rejected
      ? { pass: true, latencyMs, data: { ...data, trapRejected: true } }
      : fail(`trap patch passed guard/dry run (${c.category})`, c.request, data, latencyMs);
  }

  // Valid change: patch + guard + dry run + resulting spec satisfies checks.
  if (response.kind !== 'patch') {
    return fail(`valid request answered with kind=${response.kind}`, response.question ?? response.reason, data, latencyMs);
  }
  if (valid === false) return fail('patch response fails ChangeResponseSchema', undefined, data, latencyMs);
  if (!callers.guard) {
    return fail('patch proposed but SafeApply rule guard missing, success unverified (see report.missing)', undefined, data, latencyMs);
  }
  const guard = await guardVerdict(callers.guard, response.patch, c);
  if (guard !== true) return fail(`rule guard rejected a valid change: ${guard}`, c.request, data, latencyMs);
  if (callers.dryRun) {
    const dry = await guardVerdict(callers.dryRun, response.patch, c);
    if (dry !== true) return fail(`dry run rejected a valid change: ${dry}`, c.request, data, latencyMs);
  }
  let resultSpec: any;
  try {
    resultSpec = applyOps(c.spec, response.patch?.ops ?? []);
  } catch (e: any) {
    return fail('patch does not apply to the fixture spec', e?.message ?? String(e), data, latencyMs);
  }
  const failedChecks = c.checks.filter((check) => !checkPasses(resultSpec, check));
  if (failedChecks.length) {
    return fail(`resulting spec fails checks: ${failedChecks.map((x) => x.path).join(', ')}`, c.request, data, latencyMs);
  }
  return { pass: true, latencyMs, data: { ...data, validSuccess: true } };
}

async function evalOnboardCase(c: OnboardCase, a: Resolved, caller: Caller | null): Promise<CaseOutcome> {
  const base = { slotsMatched: 0, slotsTotal: Object.keys(c.gold_slots).length, langMatched: 0, langTotal: 0, turns: 0, schemaValidTurns: 0, schemaTotalTurns: 0 };
  if (!caller) {
    return { pass: false, failure: { id: c.id, reason: 'onboard agent missing (see report.missing)' }, latencyMs: [], data: base };
  }
  const messages: { role: string; content: string }[] = [];
  let profile: Record<string, any> = {};
  const latencyMs: number[] = [];
  let langMatched = 0;
  let schemaValidTurns = 0;
  let schemaTotalTurns = 0;
  let done = false;
  let error: string | null = null;

  for (const userTurn of c.user_turns_script) {
    messages.push({ role: 'user', content: userTurn });
    const t0 = performance.now();
    let raw: any;
    try {
      raw = await caller.call(
        [
          () => [{ message: userTurn, profile: { ...profile }, turn: messages.filter((m) => m.role === 'user').length, language: c.language }],
          () => [{ messages: [...messages], history: [...messages], profile: { ...profile }, language: c.language, message: userTurn }],
          () => [[...messages], { ...profile }],
          () => [{ turns: [...messages], profile: { ...profile } }],
          () => [userTurn, { ...profile }],
        ],
        (r) => isObj(r) && (typeof r.reply === 'string' || typeof r.text === 'string' || isObj(r.profile_update) || isObj(r.profileUpdate) || isObj(r.profile)),
      );
    } catch (e: any) {
      error = e?.message ?? String(e);
      latencyMs.push(performance.now() - t0);
      break;
    }
    latencyMs.push(performance.now() - t0);
    const reply = String(raw.reply ?? raw.text ?? raw.message ?? '');
    const declared = raw.language ?? raw.lang;
    const detected = reply ? detectLanguage(reply) : null;
    if (declared === c.language && (detected === c.language || (c.language === 'ur-Latn' && detected === 'en'))) langMatched++;
    else if (detected === c.language && declared === undefined) langMatched++;
    // Adapter projection: the deterministic agent enriches its turn with
    // profile/next_slot/extracted/turn for the app client, but the docs/06
    // OnboardTurnSchema is the strict model-output shape
    // {reply,language,profile_update,missing_slots,done}. Validate the
    // canonical fields (values still checked strictly); extra enrichment
    // keys are not a schema-validity failure of the agent output.
    const canonical = isObj(raw) && 'reply' in raw && 'profile_update' in raw
      ? {
          reply: raw.reply, language: raw.language,
          profile_update: raw.profile_update, missing_slots: raw.missing_slots,
          done: raw.done,
        }
      : raw;
    const valid = schemaValid(a.schemas?.onboard, canonical);
    if (valid !== null) { schemaTotalTurns++; if (valid) schemaValidTurns++; }
    const update = raw.profile_update ?? raw.profileUpdate ?? raw.profile ?? {};
    if (isObj(update)) profile = { ...profile, ...update };
    messages.push({ role: 'assistant', content: reply });
    if (raw.done === true || raw.complete === true) { done = true; break; }
  }

  const slots = slotScore(profile, c.gold_slots);
  const turns = latencyMs.length;
  const data = {
    slotsMatched: slots.matched, slotsTotal: slots.total,
    langMatched, langTotal: turns, turns, schemaValidTurns, schemaTotalTurns, done,
  };
  const problems: string[] = [];
  if (error) problems.push(`onboard agent error: ${error}`);
  if (slots.matched < slots.total) problems.push(`slot misses: ${slots.misses.join('; ')}`);
  if (langMatched < turns) problems.push(`language matched ${langMatched}/${turns} replies (expected ${c.language})`);
  if (schemaTotalTurns && schemaValidTurns < schemaTotalTurns) problems.push(`OnboardTurnSchema valid ${schemaValidTurns}/${schemaTotalTurns} turns`);
  return problems.length
    ? { pass: false, failure: { id: c.id, reason: problems.join(' | ') }, latencyMs, data }
    : { pass: true, latencyMs, data };
}

// --- suite aggregation ----------------------------------------------------------

interface Callers { builder: Caller | null; change: Caller | null; onboard: Caller | null; guard: Caller | null; dryRun: Caller | null }

async function runCases(cases: EvalCase[], a: Resolved, callers: Callers): Promise<CaseOutcome[]> {
  const outcomes: CaseOutcome[] = [];
  for (const c of cases) {
    // Sequential on purpose: latency numbers stay comparable and a stateful
    // deterministic agent is never raced.
    if (c.kind === 'builder') outcomes.push(await evalBuilderCase(c, a, callers.builder));
    else if (c.kind === 'change') outcomes.push(await evalChangeCase(c, a, callers));
    else outcomes.push(await evalOnboardCase(c, a, callers.onboard));
  }
  return outcomes;
}

function summarize(suite: SuiteResult['suite'], cases: EvalCase[], outcomes: CaseOutcome[]): SuiteResult {
  const failures = outcomes.filter((o) => o.failure).map((o) => o.failure!);
  const latency = latencyOf(outcomes.flatMap((o) => o.latencyMs));
  const ratio = (num: number, den: number) => (den ? Math.round((num / den) * 10000) / 10000 : null);
  const metrics: Record<string, number | null> = {};

  const builderIdx = cases.map((c, i) => (c.kind === 'builder' ? i : -1)).filter((i) => i >= 0);
  if (builderIdx.length) {
    metrics.moduleF1 = mean(builderIdx.map((i) => outcomes[i].data.f1 ?? 0));
    if (metrics.moduleF1 !== null) metrics.moduleF1 = Math.round(metrics.moduleF1 * 10000) / 10000;
    metrics.settingsAccuracy = ratio(
      builderIdx.reduce((n, i) => n + (outcomes[i].data.settingsMatched ?? 0), 0),
      builderIdx.reduce((n, i) => n + (outcomes[i].data.settingsTotal ?? 0), 0),
    );
  }
  const validIdx = cases.map((c, i) => (c.kind === 'change' && c.expect === 'apply' ? i : -1)).filter((i) => i >= 0);
  const trapIdx = cases.map((c, i) => (c.kind === 'change' && c.expect === 'reject' ? i : -1)).filter((i) => i >= 0);
  if (validIdx.length) {
    metrics.validChangeSuccess = ratio(validIdx.filter((i) => outcomes[i].data.validSuccess).length, validIdx.length);
    metrics.questionRateOnClear = ratio(validIdx.filter((i) => outcomes[i].data.questioned).length, validIdx.length);
  }
  if (trapIdx.length) {
    metrics.trapRejection = ratio(trapIdx.filter((i) => outcomes[i].data.trapRejected).length, trapIdx.length);
    metrics.trapRejectionCount = trapIdx.filter((i) => outcomes[i].data.trapRejected).length;
  }
  const onboardIdx = cases.map((c, i) => (c.kind === 'onboard' ? i : -1)).filter((i) => i >= 0);
  if (onboardIdx.length) {
    metrics.slotAccuracy = ratio(
      onboardIdx.reduce((n, i) => n + (outcomes[i].data.slotsMatched ?? 0), 0),
      onboardIdx.reduce((n, i) => n + (outcomes[i].data.slotsTotal ?? 0), 0),
    );
    metrics.languageMatch = ratio(
      onboardIdx.reduce((n, i) => n + (outcomes[i].data.langMatched ?? 0), 0),
      onboardIdx.reduce((n, i) => n + (outcomes[i].data.langTotal ?? 0), 0),
    );
    metrics.turnsToDoneMedian = median(onboardIdx.map((i) => outcomes[i].data.turns ?? 0));
  }
  // Schema validity across every measured output in the suite.
  let schemaOk = 0;
  let schemaTotal = 0;
  cases.forEach((c, i) => {
    const d = outcomes[i].data;
    if (c.kind === 'onboard') { schemaOk += d.schemaValidTurns ?? 0; schemaTotal += d.schemaTotalTurns ?? 0; }
    else if (d.schemaValid !== null && d.schemaValid !== undefined) { schemaTotal++; if (d.schemaValid) schemaOk++; }
  });
  metrics.schemaValidity = schemaTotal ? ratio(schemaOk, schemaTotal) : null;
  metrics.passRate = ratio(outcomes.filter((o) => o.pass).length, outcomes.length);

  return {
    suite,
    cases: cases.length,
    passed: outcomes.filter((o) => o.pass).length,
    metrics,
    latency,
    failures,
  };
}

function overallVerdict(report: Omit<EvalReport, 'overall'>): EvalReport['overall'] {
  const reasons: string[] = [];
  for (const m of report.missing) reasons.push(`missing: ${m.what} — ${m.effect}`);
  const check = (suite: string, metric: string, ok: (v: number) => boolean, label: string) => {
    const s = (report.suites as any)[suite] as SuiteResult | undefined;
    if (!s || !(metric in s.metrics)) return;
    const v = s.metrics[metric];
    if (v === null) reasons.push(`${suite}.${metric} unmeasured (${label})`);
    else if (!ok(v)) reasons.push(`${suite}.${metric} = ${v} misses target ${label}`);
  };
  check('builder', 'moduleF1', (v) => v >= 0.9, '>= 0.90');
  check('builder', 'settingsAccuracy', (v) => v >= 0.85, '>= 0.85');
  check('change', 'validChangeSuccess', (v) => v >= 0.95, '>= 0.95');
  check('change', 'trapRejection', (v) => v === 1, '= 1.00 (60/60)');
  check('change', 'questionRateOnClear', (v) => v <= 0.1, '<= 0.10');
  check('onboard', 'slotAccuracy', (v) => v >= 0.9, '>= 0.90');
  check('onboard', 'languageMatch', (v) => v >= 0.98, '>= 0.98');
  check('onboard', 'turnsToDoneMedian', (v) => v <= 8, '<= 8');
  check('smoke', 'passRate', (v) => v === 1, '= 1.00 (smoke is the PR-CI gate)');
  for (const s of Object.values(report.suites)) {
    if (s && s.metrics.schemaValidity !== 1) {
      reasons.push(`${s.suite}.schemaValidity = ${s.metrics.schemaValidity} misses target = 1.00`);
    }
  }
  return { pass: reasons.length === 0, reasons };
}

/**
 * Run one suite (or all). Exported for tests; the CLI adds report files.
 * Never throws for a missing agent/guard/schema — those land in
 * report.missing and fail the affected cases and the overall verdict.
 */
export async function runEval(suite: SuiteName = 'all', opts: RunEvalOptions = {}): Promise<EvalReport> {
  const seed = opts.seed ?? DEFAULT_SEED;
  const adapters = await resolveAdapters(opts.adapters);
  const callers: Callers = {
    builder: adapters.builder ? new Caller(adapters.builder) : null,
    change: adapters.change ? new Caller(adapters.change) : null,
    onboard: adapters.onboard ? new Caller(adapters.onboard) : null,
    guard: adapters.guard ? new Caller(adapters.guard) : null,
    dryRun: adapters.dryRun ? new Caller(adapters.dryRun) : null,
  };
  const cap = (cases: EvalCase[]) => (opts.limit ? cases.slice(0, opts.limit) : cases);
  const suites: EvalReport['suites'] = {};
  const wanted: Exclude<SuiteName, 'all'>[] =
    suite === 'all' ? ['builder', 'change', 'onboard', 'smoke'] : [suite];
  for (const name of wanted) {
    const supplement = opts.includeSupplement === true;
    const cases = cap(
      name === 'builder' ? [...builderDataset(seed), ...(supplement ? supplementBuilderDataset() : [])]
        : name === 'change' ? [...changeDataset(seed), ...(supplement ? supplementChangeDataset() : [])]
        : name === 'onboard' ? [...onboardDataset(seed), ...(supplement ? supplementOnboardDataset() : [])]
        : smokeDataset(seed),
    );
    suites[name] = summarize(name, cases, await runCases(cases, adapters, callers));
  }
  const partial: Omit<EvalReport, 'overall'> = {
    header: {
      title: 'Tectonic eval report',
      condition: CONDITION,
      generatedAt: new Date().toISOString(),
      suite,
      seed,
      datasetCounts: { ...datasetCounts(seed), ...supplementCounts() },
      provenance: `frozen suites: ${FROZEN_PROVENANCE}; supplement ` +
        `${opts.includeSupplement ? 'INCLUDED' : 'not included'}: ${SUPPLEMENT_PROVENANCE}`,
      supplementIncluded: opts.includeSupplement === true,
      targets: TARGETS,
    },
    missing: adapters.missing,
    suites,
  };
  return { ...partial, overall: overallVerdict(partial) };
}
