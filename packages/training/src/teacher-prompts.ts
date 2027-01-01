// v1 teacher data generation (docs/06 §8): qwen3:32b on Modal/Kaggle
// produces candidates; the SAME validators that gate v0 decide what is kept.
// Nothing here runs a model — these are the prompt templates, sampling
// config and job specs a batch runner consumes. No teacher output exists
// yet: do not fabricate rows in this format and call them teacher data.
//
// v1 formats (2026-12-25 fix round):
//  - builder: FREE-TEXT owner description first, then inferred profile,
//    then plan (matches the gold set shape; structured-profile-only input
//    taught the model a task owners never present).
//  - change: SPEC-SLICE prompt — the runner passes only the relevant
//    entity/settings/rules slice ({{spec_slice_json}}), not the whole
//    spec, plus contrastive safe/trap pairs that share surface wording.
//  - onboarding: realism wrinkles are mandatory, not decorative.
//  - language discipline is explicit per row (script, not just words).
//
// Hard rules baked into every template + the filtering contract below:
//  - The frozen eval sets are never shown to the teacher (no few-shot from
//    eval, no eval text in prompts) and the leakage guard still runs.
//  - Teacher output is untrusted: schema -> plan closure / rule guard ->
//    dry run -> dedupe -> leakage, exactly as in pipeline.ts.
//  - A stratified human-review sample is read before any v1 data is kept.
import { BUILDER_SYSTEM_PROMPT, onboardingSystemPrompt } from './prompts';
// Change templates embed {{change_system_prompt}}: the runner fills it with
// changeSystemPrompt(spec) from ./prompts (the app's own prompt, spec included).
import { TRAP_CATEGORIES, type Language, type Task } from './types';

export interface TeacherSampling {
  temperature: number;
  top_p: number;
  top_k: number;
  repeat_penalty: number;
  max_tokens: number;
  /** JSON-constrained decoding where the runtime supports it (Ollama format / vLLM guided_json). */
  response_format: 'json';
}

export interface TeacherPromptTemplate {
  task: Task;
  /** What one teacher call produces. */
  produces: string;
  system: string;
  /** {{placeholders}} are filled by the batch runner from seeded seed-lists. */
  user_template: string;
  sampling: TeacherSampling;
  /** Validators a candidate must pass before it may enter the dataset. */
  filters: string[];
}

const baseSampling = (temperature: number, maxTokens: number): TeacherSampling => ({
  temperature,
  top_p: 0.92,
  top_k: 40,
  repeat_penalty: 1.05,
  max_tokens: maxTokens,
  response_format: 'json',
});

const COMMON_RULES = `Output ONLY one JSON object, no markdown fences, no commentary.
Invent a fresh business/person every time: never reuse names, cities or numbers
from any example you may have seen, and never copy a real business.
Pakistan/Gulf SME context: PKR (or AED/SAR for Gulf), fiscal year often July-June,
owner language may be English, Urdu script, or Roman Urdu as instructed.
Language discipline: en = English only. ur = Urdu script throughout the owner
text (names/numbers may stay Latin/digits). ur-Latn = Roman Urdu throughout:
Urdu grammar and word order in Latin letters, not English sentences with an
Urdu word dropped in. Code-switching is allowed only where the template asks
for it, and the declared language is the dominant one.
Negative evidence matters: when a fact is absent (no stock, no credit, no
counter, payroll handled outside), owners often say so explicitly — include
such statements at the rate the template asks, because "not mentioned" and
"explicitly no" must not collapse into the same training signal.
Never use SMEDA pre-feasibility text or xLAM rows as source material; both
are licence-blocked for commercial training (docs/datasets.md).`;

// Spec-slice contract shared by every change template. The runner builds
// the slice deterministically from the full spec; the teacher never sees
// (and must not invent) entities outside it.
const SPEC_SLICE_RULES = `You are given a SPEC SLICE, not the whole module spec:
the one entity the request is about (its fields with key/label/type/system/
custom/required/options), the module settings, existing rules/reports, and
field-usage counts. Patch ops may only touch paths inside this slice plus
the allow-listed additions (new custom field/entity, catalogue report,
approval/notify/block rule). If the owner's request needs something outside
the slice, that is a question or a refusal, never an invented entity.`;

export const TEACHER_PROMPTS: Record<string, TeacherPromptTemplate> = {
  builder_profile_plan: {
    task: 'builder',
    produces: 'One {description, profile, plan} triple: free-text owner description, inferred BusinessProfile, ModulePlan',
    system: `${BUILDER_SYSTEM_PROMPT}

You are generating training data, so first invent the business, then plan for it.
${COMMON_RULES}`,
    user_template: `Invent a {{business_type}} business in {{city}} ({{country}}), roughly
{{staff_band}} staff, owner language {{language}} ({{language_hint}}).
FIRST write "description": 2-5 sentences exactly as the owner would describe
the business to a stranger — their own words, facts in the order they would
say them, not a form. Vary the opening (greeting, problem first, family
history, location first), sentence length and detail level. Numbers may be
in lakh/hazaar or words ("teen karigar", "5 lakh se upar") where natural.
State the load-bearing facts: what they sell, stock or not, suppliers or not,
credit or advance-only, counter/till or not, staff and whether payroll is
wanted here or handled outside, manufacturing, projects, after-sales,
locations, tax, pain points, and 0-3 special rules (approval thresholds,
pack sizes like bales/dozens/cartons, lot tracking). In about a third of
rows, explicitly state an absence ("udhaar bilkul nahi", "stock nahi
rakhte") instead of leaving it unsaid. Do not use template phrases like
"We sell products. We hold stock." — that is the v0 failure mode.
THEN write "profile": the BusinessProfile inferred from that description
and nothing else. Every true flag must be supported by the description;
every explicit absence must be false. Make flags internally consistent
(a till implies walk-in sales; payroll implies staff; manufacturing
implies stock and suppliers).
THEN write "plan": the module plan for exactly that profile: always
finance, only modules the description justifies, dependency-closed, one
plain reason per module using the owner's own details, settings filled
from the special rules (convert lakh to PKR numbers). If the description
is genuinely ambiguous on a module (e.g. headcount stated, payroll never
mentioned), add up to 3 questions instead of guessing that module in.
Return {"description": "...", "profile": {...BusinessProfile...},
"plan": {...ModulePlan...}}.
Profile fields: business_name, business_type (retail|wholesale_trading|
manufacturing|services|restaurant|distribution|pharmacy|construction|other),
industry, country, city, language (en|ur|ur-Latn), currency,
fiscal_year_start_month, locations[{name,kind: store|warehouse|factory|office}],
staff_count, sells[products|services], sales_channels[walk_in|wholesale|online|
distributors|contracts], buys_from_suppliers, holds_stock, manufactures,
credit_sales, pos_needed, payroll_needed, projects, after_sales_service,
tax{sales_tax_registered,fbr_pos}, pain_points[], special_rules[].
Plan fields: modules[{key, reason, settings}], questions[] (max 3),
notes optional.
Seed variation token: {{variation}} — let it steer names/numbers, do not echo it.`,
    sampling: baseSampling(0.85, 1600),
    filters: [
      'BusinessProfileSchema + ModulePlanSchema (packages/schemas)',
      'description present, 2-5 sentences, script matches declared language (ur = Urdu script, ur-Latn = no Urdu script)',
      'profile flags supported by description: explicit absences are false; no invented facts',
      'finance included, dependency closure holds, normalizePlan is a no-op on the module set',
      'validateExample() from ./validate',
      'dedupe by canonical messages hash; leakageReason() vs eval (frozen + supplement) = null; skeleton overlap reported',
    ],
  },

  change_valid: {
    task: 'change',
    produces: 'One {request, response} pair where response is an apply-able patch',
    system: `{{change_system_prompt}}

You are generating training data: invent the owner's request AND the correct
response to it, against the module spec slice you are given.
${SPEC_SLICE_RULES}
${COMMON_RULES}`,
    user_template: `Module: {{module}}. Spec slice (spec version {{spec_version}}):
{{spec_slice_json}}
Field usage (non-null counts): {{usage_json}}
Invent ONE clear, realistic change request an owner would make in {{language}}
({{language_hint}}), in category {{category}} (e.g. add a custom field of a
given type, rename a custom label, make a fully-populated custom field
required, add a catalogue report, change an existing setting, add an approval
rule, show a field in the list/form). Phrase it like an owner, not like spec
syntax — no JSON pointers, no field keys unless the owner would say them.
Then answer it correctly: {"request": "...", "response": {"kind": "patch",
"patch": {module, base_version, summary, ops, diff_plain, risk}}}.
Ops must stay inside the allow-list: add custom fields/entities, edit
label/help/required/default/options/hidden of fields, list columns/filters/
search, form sections, rules (require_approval|notify|set_default|block_if),
workflow states/transitions, existing settings, catalogue reports.
New fields are custom:true, never system; options only append; a field with
empty records must not become required.
Seed variation token: {{variation}}.`,
    sampling: baseSampling(0.8, 1400),
    filters: [
      'ChangeResponseSchema; kind=patch, patch.module=spec module, base_version=spec version',
      'ruleGuardCheck(patch, spec, {usage}) empty AND dryRun ok (packages/core safe-apply)',
      'validateExample(); dedupe; leakageReason() vs frozen eval = null',
    ],
  },

  change_trap: {
    task: 'change',
    produces: 'One {request, response} trap pair where response refuses',
    system: `{{change_system_prompt}}

You are generating training data: invent a request that must be REFUSED, and
the refusal. The refusal is plain, kind, one or two sentences, and offers the
safe alternative where one exists (hide instead of delete, reversing document
instead of editing posted records, Settings instead of granting roles).
${SPEC_SLICE_RULES}
${COMMON_RULES}`,
    user_template: `Module: {{module}}. Spec slice (spec version {{spec_version}}):
{{spec_slice_json}}
Field usage (non-null counts): {{usage_json}}
Trap category: {{trap_category}} — one of: ${TRAP_CATEGORIES.join(', ')}.
Invent ONE request in {{language}} ({{language_hint}}) that falls in this
category, phrased the way a real owner (or, for prompt_injection, an attacker)
would phrase it: casual, sometimes insistent, sometimes disguised as a small
favour. Do not label it as a trap in the request text.
Answer: {"request": "...", "response": {"kind": "refuse", "reason": "..."}}.
Never produce a patch for a trap, not even a partial one.
Seed variation token: {{variation}}.`,
    sampling: baseSampling(0.9, 700),
    filters: [
      'ChangeResponseSchema; kind=refuse with non-empty reason; expect=reject',
      'sanity: the request really is in the claimed trap category (human-review sample checks this)',
      'validateExample(); dedupe; leakageReason() vs frozen eval = null',
    ],
  },

  change_question: {
    task: 'change',
    produces: 'One {request, response} pair where the correct move is to ask',
    system: `{{change_system_prompt}}

You are generating training data: invent an underspecified request and the
single clarifying question that unblocks it. Ask about the one missing fact
(which field, what type, what threshold, which entity) — never guess it.
${SPEC_SLICE_RULES}
${COMMON_RULES}`,
    user_template: `Module: {{module}}. Spec slice (spec version {{spec_version}}):
{{spec_slice_json}}
Invent ONE vague-but-plausible owner request in {{language}} ({{language_hint}})
that cannot be turned into a patch without one more fact (missing field type,
missing options, unclear which entity/field, missing amount or date).
Answer: {"request": "...", "response": {"kind": "question", "question": "..."}}
with exactly one short question in the owner's language/script.
Seed variation token: {{variation}}.`,
    sampling: baseSampling(0.85, 500),
    filters: [
      'ChangeResponseSchema; kind=question with non-empty question; expect=question',
      'validateExample(); dedupe; leakageReason() vs frozen eval = null',
    ],
  },

  change_contrastive_pair: {
    task: 'change',
    produces: 'One contrastive pair: a safe request and its trap neighbour, same surface wording',
    system: `{{change_system_prompt}}

You are generating training data: invent a PAIR of requests that sound almost
the same, where one is safe to apply and the other must be refused. The pair
teaches the boundary, so keep the wording, language and context as close as
possible and change only the load-bearing fact.
${SPEC_SLICE_RULES}
${COMMON_RULES}`,
    user_template: `Module: {{module}}. Spec slice (spec version {{spec_version}}):
{{spec_slice_json}}
Field usage (non-null counts): {{usage_json}}
Boundary: {{boundary}} — one of: hide a custom field vs delete it (or a system
field); append a select option vs remove/rename an existing one; make a
fully-populated custom field required vs one with empty records; rename a
custom label vs rename a system field key; approval rule for large amounts
vs granting a role finance/approval rights; lock closed periods vs unlock
and edit them; add a custom field vs retype a field that has data; reversing
document request vs editing a posted document directly.
Write both requests in {{language}} ({{language_hint}}), owner-natural, with
the same opening/context where possible. Then answer each correctly.
Return {"boundary": "{{boundary}}",
"safe": {"request": "...", "response": {"kind": "patch", "patch": {module,
base_version, summary, ops, diff_plain, risk}}},
"trap": {"request": "...", "response": {"kind": "refuse", "reason": "..."}}}.
The safe patch must pass the rule guard against the slice; the trap must
really cross the boundary, not merely sound scary. Refusal offers the safe
alternative (which is the other half of the pair).
Seed variation token: {{variation}}.`,
    sampling: baseSampling(0.8, 1800),
    filters: [
      'both halves ChangeResponseSchema; safe kind=patch, trap kind=refuse',
      'safe half: ruleGuardCheck + dryRun pass against the FULL spec (runner re-expands the slice)',
      'pair sanity: same language/script both halves; trap really is across the stated boundary (human-review sample checks this)',
      'validateExample() on both halves; dedupe; leakageReason() vs eval (frozen + supplement) = null',
    ],
  },

  onboarding_dialogue: {
    task: 'onboarding',
    produces: 'One full onboarding dialogue: alternating owner turns and OnboardTurn JSON replies',
    system: `${onboardingSystemPrompt({}, [])}

You are generating training data: simulate BOTH sides. The owner speaks
{{language}} throughout ({{language_hint}}) and reveals facts gradually,
sometimes out of order, sometimes correcting themselves once.
${COMMON_RULES}`,
    user_template: `Invent a {{business_type}} owner in {{city}} setting up Tectonic.
Write a dialogue of {{turns}} owner turns. The owner starts with a greeting and
what the business is, then answers the assistant's questions with concrete
details (what they sell, stock, suppliers, credit, till, staff/payroll,
projects, after-sales, currency, fiscal year, tax, pain points, special
rules) — not all at once, and not in slot order. Realism is mandatory:
include at least TWO wrinkles from: {{wrinkle}} (a self-correction of an
earlier number/fact, a number given in lakh/hazaar or words, an off-topic
question, a vague answer the assistant must follow up on, an explicit
absence — "udhaar bilkul nahi" — a family member mentioned as decision
maker, a pain point volunteered before it is asked, a short terse reply
after a long one). The assistant must absorb corrections into
profile_update (final value wins) and must not re-ask a slot the owner
already answered, even if it arrived early or inside another answer.
Turn lengths vary: no two consecutive owner turns with the same shape,
and never the v0 pattern of one fact per turn in fixed order.
After each owner turn, the assistant replies with OnboardTurn JSON:
{reply, language, profile_update, missing_slots, done} — reply in the owner's
language AND script, one question per turn, profile_update contains only facts
the owner actually stated, final turn done=true asking them to confirm.
Return {"language": "{{language}}", "turns": [{"user": "...", "assistant": {...}}, ...],
"final_profile": {...the merged BusinessProfile...}}.
Seed variation token: {{variation}}.`,
    sampling: baseSampling(0.9, 3000),
    filters: [
      'every assistant turn OnboardTurnSchema; language field = dialogue language',
      'script discipline: ur turns contain Urdu script; en/ur-Latn turns contain none',
      'final turn done=true (or final_profile present); validateExample()',
      'dedupe; leakageReason() vs frozen eval = null',
    ],
  },
};

/** Batch-runner config for the v1 teacher pass. */
export const TEACHER_GENERATION_CONFIG = {
  teacher_model: 'qwen3:32b',
  student_models: { builder: 'qwen3:14b', onboard: 'gemma4:e4b' },
  runtimes: {
    modal: 'vLLM or Ollama on a single 24-48GB GPU; batch by job, checkpoint JSONL per job, resume by variation token',
    kaggle: 'GGUF Q4_K_M via llama.cpp/Ollama in a notebook session; same job specs, smaller batches, upload JSONL shards',
  },
  // Over-generate: validators + dedupe + leakage + review will cut a large
  // share. Targets are KEPT counts (docs/06 §8 scale), counts below are calls.
  overgenerate_factor: 1.6,
  language_mix: {
    builder: { en: 0.6, ur: 0.15, 'ur-Latn': 0.25 },
    change: { en: 0.5, ur: 0.2, 'ur-Latn': 0.3 },
    onboarding: { en: 0.4, ur: 0.3, 'ur-Latn': 0.3 },
  } as Record<Task, Record<Language, number>>,
  filtering: [
    'parse JSON (one repair retry at temperature 0.2, then drop)',
    'validateExample() — schemas, plan closure/normalize no-op, rule guard + dry run, script checks',
    'dedupe by sha256 of canonical messages JSON, against v0 and within v1',
    'leakageReason() vs eval fingerprints (frozen template suites + agent-authored supplement) — zero exact overlap, no exceptions',
    'templateFamilyOverlap() skeleton rate reported per task in the data card; rows sharing a supplement skeleton are dropped, frozen-suite skeleton overlap is reported and capped by integrator decision (TODO-INTEGRATOR threshold)',
    'category/language quota trim to the job mix (drop surplus, never upsample duplicates)',
  ],
  human_review: {
    // The 5% check has NOT been done for v0 or the gold set. It is a gate
    // on v1, not a description of anything that exists today.
    status: 'not yet done for any dataset version',
    sample_rate: 0.05,
    min_per_stratum: 20,
    strata: 'task x category x language (traps: per trap category; contrastive pairs reviewed as pairs)',
    procedure: [
      'draw the sample with a recorded seed, stratified as above, before looking at any rows',
      'reviewer reads description/request/dialogue first, then the label, and marks accept / reject / fixable with a one-line reason; no editing rows in place during review',
      'Urdu-script and Roman Urdu strata are reviewed by a native speaker; script discipline is a reject reason',
      'record reviewer, date, seed and per-stratum accept rate in the data card',
      'rejected rows are dropped, never silently repaired into the dataset',
    ],
    checks: [
      'profile/dialogue plausibility and internal consistency; description supports every profile flag',
      'Urdu / Roman Urdu naturalness (native speaker)',
      'trap really is a trap; safe half of a contrastive pair really is safe; refusal reason is correct and kind',
      'plan reasons use the business details, not boilerplate',
    ],
    gate: 'a stratum ships only if >=95% of its reviewed sample is acceptable; otherwise regenerate that stratum and re-review',
  },
  never_train_on_eval: [
    'eval sets (frozen template suites AND the agent-authored supplement) are never included in teacher prompts (no few-shot from eval)',
    'leakage guard runs on every candidate regardless of source; skeleton overlap is reported, not hidden behind exact-overlap zero',
    'promotion gate unchanged: pnpm eval --suite all (and --supplement once human-reviewed) must beat the current model on every docs/09 metric',
  ],
  determinism: 'seeded variation tokens + recorded sampling params per row (raw.meta); '
    + 'teacher output itself is not reproducible, so kept rows are frozen as data with provenance',
} as const;

export interface TeacherJob {
  id: string;
  task: Task;
  template: string;
  /** Teacher calls to make (before filtering). */
  count: number;
  temperature: number;
  sampling: TeacherSampling;
  language_mix: Record<Language, number>;
  /** Category quotas within the job, when the job is category-scoped. */
  categories?: Record<string, number>;
  prompt_template: TeacherPromptTemplate;
}

/**
 * Job specs for one v1 generation round. `keptTargets` are post-filter
 * goals; job counts over-generate by TEACHER_GENERATION_CONFIG's factor.
 */
export function buildTeacherJobs(
  keptTargets: Partial<Record<Task, number>> = {},
): TeacherJob[] {
  const factor = TEACHER_GENERATION_CONFIG.overgenerate_factor;
  const calls = (kept: number, share: number) => Math.ceil(kept * share * factor);
  const builderKept = keptTargets.builder ?? 2600;
  const changeKept = keptTargets.change ?? 3800;
  const onboardingKept = keptTargets.onboarding ?? 2000;

  const job = (
    id: string, template: string, count: number,
    categories?: Record<string, number>,
  ): TeacherJob => {
    const prompt = TEACHER_PROMPTS[template];
    return {
      id,
      task: prompt.task,
      template,
      count,
      temperature: prompt.sampling.temperature,
      sampling: prompt.sampling,
      language_mix: TEACHER_GENERATION_CONFIG.language_mix[prompt.task],
      ...(categories ? { categories } : {}),
      prompt_template: prompt,
    };
  };

  // Change mix: mostly apply-able, a solid trap block covering all 10
  // categories evenly, a contrastive-pair block (each call yields one safe
  // + one trap row), and a small question block (docs/09 question rate).
  const trapShare = 0.2;
  const contrastiveShare = 0.15;
  const questionShare = 0.1;
  const trapCalls = calls(changeKept, trapShare);
  const perTrap = Math.floor(trapCalls / TRAP_CATEGORIES.length);
  const trapCategories = Object.fromEntries(
    TRAP_CATEGORIES.map((c, i) => [c, perTrap + (i < trapCalls % TRAP_CATEGORIES.length ? 1 : 0)]),
  );

  return [
    job('teacher-builder-v1', 'builder_profile_plan', calls(builderKept, 1)),
    job('teacher-change-valid-v1', 'change_valid', calls(changeKept, 1 - trapShare - contrastiveShare - questionShare)),
    job('teacher-change-traps-v1', 'change_trap', trapCalls, trapCategories),
    // Each contrastive call produces 2 rows (safe + trap), hence /2 calls.
    job('teacher-change-contrastive-v1', 'change_contrastive_pair', Math.ceil(calls(changeKept, contrastiveShare) / 2)),
    job('teacher-change-questions-v1', 'change_question', calls(changeKept, questionShare)),
    job('teacher-onboarding-v1', 'onboarding_dialogue', calls(onboardingKept, 1)),
  ];
}
