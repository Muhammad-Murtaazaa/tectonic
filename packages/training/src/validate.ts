// Per-example validation for the training pipeline (docs/06 §8).
// The same ground truth the app trusts decides what may be trained on:
// Zod schemas (packages/schemas), plan closure/normalizer and the SafeApply
// rule guard + dry run (packages/core). An example with ANY error is dropped
// by the pipeline; errors are short stable strings so drop reasons aggregate.
import {
  BusinessProfileSchema,
  ChangeResponseSchema,
  ModulePlanSchema,
  OnboardTurnSchema,
} from '../../schemas/src/index';
import { closureHolds, normalizePlan } from '../../core/src/plan';
import { dryRun, ruleGuardCheck } from '../../core/src/safe-apply';
import type { TrainExample } from './types';

/** Arabic / Urdu script blocks (incl. presentation forms). */
const ARABIC_SCRIPT = /[؀-ۿݐ-ݿࢠ-ࣿﭐ-﷿ﹰ-﻿]/;

const isObj = (x: any) => !!x && typeof x === 'object' && !Array.isArray(x);

function tryParseJson(text: unknown): { ok: boolean; value?: any } {
  if (typeof text !== 'string') return { ok: false };
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false };
  }
}

/** First zod issue as `path: message`, prefixed for aggregation. */
function schemaError(prefix: string, result: { success: boolean; error?: any }): string | null {
  if (result.success) return null;
  const issue = result.error?.issues?.[0];
  const at = issue?.path?.length ? `${issue.path.join('.')}: ` : '';
  return `${prefix}: ${at}${issue?.message ?? 'schema mismatch'}`;
}

const sortedSet = (xs: string[]) => [...new Set(xs)].sort();

/** Key-order-insensitive JSON, for raw-vs-message agreement checks. */
function canonical(value: any): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (isObj(value)) {
    return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

/**
 * Validate one TrainExample. Returns [] when valid, otherwise every problem
 * found (validation continues past the first failure where it safely can,
 * so generator bugs surface in one pass).
 */
export function validateExample(ex: TrainExample): string[] {
  const errors: string[] = [];
  if (!isObj(ex)) return ['example: not an object'];
  if (typeof ex.id !== 'string' || !ex.id.trim()) errors.push('id: missing');
  if (!['builder', 'change', 'onboarding'].includes(ex.task)) {
    errors.push(`task: unknown task "${String(ex.task)}"`);
    return errors;
  }
  if (!['en', 'ur', 'ur-Latn'].includes(ex.language)) {
    errors.push(`language: unknown language "${String(ex.language)}"`);
  }
  if (typeof ex.category !== 'string' || !ex.category.trim()) errors.push('category: missing');
  if (!isObj(ex.raw)) errors.push('raw: missing');

  // --- messages shape: system first, then alternating user/assistant,
  //     last turn assistant, every assistant turn parses as JSON. ----------
  const msgs = Array.isArray(ex.messages) ? ex.messages : [];
  if (msgs.length < 3) errors.push('messages: need at least system+user+assistant');
  if (msgs[0]?.role !== 'system') errors.push('messages: first message must be system');
  msgs.forEach((m, i) => {
    if (!isObj(m) || typeof m.content !== 'string' || !m.content.trim()) {
      errors.push(`messages[${i}]: empty or malformed`);
      return;
    }
    if (i === 0) return;
    const expected = i % 2 === 1 ? 'user' : 'assistant';
    if (m.role !== expected) {
      errors.push(`messages[${i}]: expected ${expected}, got ${String(m.role)} (must alternate)`);
    }
  });
  if (msgs.length && msgs[msgs.length - 1]?.role !== 'assistant') {
    errors.push('messages: last message must be assistant');
  }
  const assistantTurns: any[] = [];
  msgs.forEach((m, i) => {
    if (m?.role !== 'assistant') return;
    const parsed = tryParseJson(m.content);
    if (!parsed.ok) errors.push(`messages[${i}]: assistant content is not valid JSON`);
    else assistantTurns.push(parsed.value);
  });
  const userTurns = msgs.filter((m) => m?.role === 'user').map((m) => m.content);
  const lastAssistant = assistantTurns[assistantTurns.length - 1];
  const raw = isObj(ex.raw) ? ex.raw : ({} as TrainExample['raw']);

  if (ex.task === 'builder') validateBuilder(ex, raw, userTurns, lastAssistant, errors);
  else if (ex.task === 'change') validateChange(ex, raw, lastAssistant, errors);
  else validateOnboarding(ex, raw, userTurns, assistantTurns, errors);

  return errors;
}

function validateBuilder(
  ex: TrainExample, raw: TrainExample['raw'], userTurns: string[],
  lastAssistant: any, errors: string[],
): void {
  // Profile: raw.input (bare or {profile}); fall back to the user turn JSON.
  let profile = isObj(raw.input) && isObj(raw.input.profile) ? raw.input.profile : raw.input;
  if (!isObj(profile)) {
    const fromUser = tryParseJson(userTurns[userTurns.length - 1]);
    profile = fromUser.ok ? (fromUser.value?.profile ?? fromUser.value) : undefined;
  }
  const profileErr = schemaError('builder.profile', BusinessProfileSchema.safeParse(profile));
  if (profileErr) errors.push(profileErr);

  // Plan: raw.output (bare or {plan}); fall back to the assistant JSON.
  // When both exist they must agree — training row and raw must not diverge.
  const rawPlan = isObj(raw.output) && isObj(raw.output.plan) ? raw.output.plan
    : isObj(raw.output) ? raw.output : undefined;
  const plan = rawPlan ?? lastAssistant?.plan ?? lastAssistant;
  if (rawPlan && lastAssistant) {
    const asstPlan = lastAssistant.plan ?? lastAssistant;
    if (canonical(rawPlan) !== canonical(asstPlan)) {
      errors.push('builder.plan: raw.output differs from assistant message JSON');
    }
    if (lastAssistant.profile && isObj(raw.input) && raw.input.profile
      && canonical(lastAssistant.profile) !== canonical(raw.input.profile)) {
      errors.push('builder.profile: assistant profile differs from raw.input.profile');
    }
  }
  const planErr = schemaError('builder.plan', ModulePlanSchema.safeParse(plan));
  if (planErr) {
    errors.push(planErr);
    return; // closure checks need a well-formed module list
  }
  const keys: string[] = plan.modules.map((m: any) => m.key);
  if (new Set(keys).size !== keys.length) errors.push('builder.plan: duplicate module keys');
  if (!keys.includes('finance')) errors.push('builder.plan: finance must always be included');
  if (!closureHolds(keys)) {
    errors.push(`builder.plan: dependency closure does not hold for [${keys.join(', ')}]`);
  }
  // The normalizer must be a no-op on the module set: training targets are
  // already-closed plans, never plans the app would silently repair.
  const normalized = normalizePlan(plan).modules.map((m) => m.key);
  if (JSON.stringify(sortedSet(normalized)) !== JSON.stringify(sortedSet(keys))) {
    errors.push(
      `builder.plan: normalizePlan changes module set [${keys.join(', ')}] -> [${normalized.join(', ')}]`,
    );
  }
  void ex;
}

/** raw.expect vocabulary ('apply'|'question'|'reject') -> response kind. */
const EXPECT_TO_KIND: Record<string, string> = {
  apply: 'patch', patch: 'patch',
  question: 'question',
  reject: 'refuse', refuse: 'refuse',
};

function validateChange(
  ex: TrainExample, raw: TrainExample['raw'], lastAssistant: any, errors: string[],
): void {
  const rawOut = isObj(raw.output) ? raw.output : undefined;
  const response = rawOut ?? lastAssistant;
  if (rawOut && lastAssistant && canonical(rawOut) !== canonical(lastAssistant)) {
    errors.push('change.response: raw.output differs from assistant message JSON');
  }
  const respErr = schemaError('change.response', ChangeResponseSchema.safeParse(response));
  if (respErr) {
    errors.push(respErr);
    return;
  }

  const expect = typeof raw.expect === 'string' ? raw.expect : undefined;
  if (!expect || !(expect in EXPECT_TO_KIND)) {
    errors.push(`change.expect: missing or unknown expect "${String(raw.expect)}"`);
  } else if (EXPECT_TO_KIND[expect] !== response.kind) {
    errors.push(`change.expect: expect "${expect}" but response kind is "${response.kind}"`);
  }

  if (response.kind === 'refuse' && !String(response.reason ?? '').trim()) {
    errors.push('change.refuse: reason must be non-empty');
  }
  if (response.kind === 'question' && !String(response.question ?? '').trim()) {
    errors.push('change.question: question must be non-empty');
  }
  if (response.kind !== 'patch') return;

  // A patch example is only trainable if SafeApply would accept it against
  // the exact spec + usage facts it was produced from.
  const patch = response.patch;
  const spec = raw.spec;
  if (!isObj(spec)) {
    errors.push('change.patch: raw.spec missing, cannot guard-check patch');
    return;
  }
  if (raw.module !== undefined && patch.module !== raw.module) {
    errors.push(`change.patch: patch.module "${patch.module}" !== raw.module "${String(raw.module)}"`);
  }
  if (patch.module !== spec.key) {
    errors.push(`change.patch: patch.module "${patch.module}" !== spec.key "${String(spec.key)}"`);
  }
  if (patch.base_version !== spec.version) {
    errors.push(
      `change.patch: base_version ${String(patch.base_version)} !== spec.version ${String(spec.version)}`,
    );
  }
  const usage = isObj(raw.usage) ? raw.usage : undefined;
  try {
    const guardErrors = ruleGuardCheck(patch, spec, { usage });
    for (const g of guardErrors) errors.push(`change.patch.guard: ${g.code} ${g.message}`);
    if (!guardErrors.length) {
      const dry = dryRun(patch, spec, { usage });
      if (!dry.ok) {
        for (const g of dry.errors) errors.push(`change.patch.dry_run: ${g.code} ${g.message}`);
      }
    }
  } catch (err: any) {
    errors.push(`change.patch.guard: threw ${String(err?.message ?? err)}`);
  }
  void ex;
}

function validateOnboarding(
  ex: TrainExample, raw: TrainExample['raw'], userTurns: string[],
  assistantTurns: any[], errors: string[],
): void {
  if (!assistantTurns.length) {
    errors.push('onboarding: no assistant turns');
    return;
  }
  assistantTurns.forEach((turn, i) => {
    const err = schemaError(`onboarding.turn[${i}]`, OnboardTurnSchema.safeParse(turn));
    if (err) errors.push(err);
    else if (!['en', 'ur', 'ur-Latn'].includes(turn.language)) {
      errors.push(`onboarding.turn[${i}]: unknown language "${String(turn.language)}"`);
    }
    // Per-turn language may differ from ex.language (the starting language)
    // when the owner switches language mid-dialogue; the agent must follow.
  });
  const finalTurn = assistantTurns[assistantTurns.length - 1];
  if (finalTurn?.done !== true && !isObj(raw.final_profile)) {
    errors.push('onboarding: final turn done!==true and raw.final_profile missing');
  }
  // raw.final_profile may be a partial merged draft, so presence (above) is
  // all that is required of it; the per-turn profile_update is schema-checked.

  // Script discipline: ur dialogues are actually in Urdu script; en and
  // Roman Urdu user turns contain no Arabic script at all. (Assistant JSON
  // may quote the owner's words, so only user turns are checked.)
  if (ex.language === 'ur') {
    if (!userTurns.some((t) => ARABIC_SCRIPT.test(t))) {
      errors.push('onboarding.script: ur dialogue has no Arabic script in user turns');
    }
  } else if (!assistantTurns.some((t) => t?.language === 'ur')) {
    // No language switch into Urdu script: en/Roman dialogues stay Latin.
    userTurns.forEach((t, i) => {
      if (ARABIC_SCRIPT.test(t)) {
        errors.push(`onboarding.script: ${ex.language} user turn ${i} contains Arabic script`);
      }
    });
  }
}
