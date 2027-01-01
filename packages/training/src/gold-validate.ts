// Gold-set validator (agent-authored builder examples, pending human review, data/gold/).
// Run: npx tsx packages/training/src/gold-validate.ts [path-to-jsonl]
// Checks count, schemas, closure, finance, language/script sanity, dedupe
// and leakage vs the frozen eval sets; prints stats; exit 1 on any failure.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BusinessProfileSchema, ModulePlanSchema } from '../../schemas/src/index';
import { closureHolds, normalizePlan } from '../../core/src/plan';
import { BUILDER_SYSTEM_PROMPT } from './prompts';
import { validateExample } from './validate';
import { evalFingerprints, leakageReason, normalizeText } from './leakage';
import type { TrainExample } from './types';

const EXPECTED_COUNT = 150;
const ARABIC_SCRIPT = /[؀-ۿݐ-ݿࢠ-ࣿﭐ-﷿ﹰ-﻿]/;

const here = dirname(fileURLToPath(import.meta.url));
const path = process.argv[2]
  ? resolve(process.argv[2])
  : resolve(here, '../data/gold/gold-builder.jsonl');

const errors: string[] = [];
const fail = (id: string, msg: string) => errors.push(`${id}: ${msg}`);

let lines: string[];
try {
  lines = readFileSync(path, 'utf8').split('\n').filter((l) => l.trim());
} catch (err: any) {
  console.error(`gold-validate: cannot read ${path}: ${err?.message ?? err}`);
  process.exit(1);
}

const examples: TrainExample[] = [];
lines.forEach((line, i) => {
  try {
    examples.push(JSON.parse(line));
  } catch {
    fail(`line ${i + 1}`, 'not valid JSON');
  }
});
if (examples.length !== EXPECTED_COUNT) {
  fail('count', `expected ${EXPECTED_COUNT} examples, found ${examples.length}`);
}

const seenIds = new Set<string>();
const seenDescriptions = new Map<string, string>();
const seenProfiles = new Map<string, string>();
let fingerprints: Set<string> | null = null;
try {
  fingerprints = evalFingerprints();
} catch (err: any) {
  fail('leakage', `could not load eval fingerprints: ${err?.message ?? err}`);
}

const byCategory = new Map<string, number>();
const byLanguage = new Map<string, number>();
const byModule = new Map<string, number>();
const planSizes = new Map<number, number>();
let withQuestions = 0;
let withNotes = 0;
let withJudgement = 0;
let thresholds = 0;
let uomPlans = 0;
let lotPlans = 0;

examples.forEach((ex, i) => {
  const id = typeof ex?.id === 'string' ? ex.id : `line ${i + 1}`;
  const expectedId = `gold-builder-${String(i + 1).padStart(3, '0')}`;
  if (ex.id !== expectedId) fail(id, `id should be ${expectedId} (sequential, in file order)`);
  if (seenIds.has(ex.id)) fail(id, 'duplicate id');
  seenIds.add(ex.id);
  if (ex.task !== 'builder') fail(id, `task must be builder, got ${String(ex.task)}`);
  if (ex.meta?.gold !== true) fail(id, 'meta.gold must be true');
  if (ex.meta?.source !== 'agent-authored-2026-12-25') {
    fail(id, `meta.source must be agent-authored-2026-12-25, got ${String(ex.meta?.source)}`);
  }
  if (ex.meta?.judgement_note) withJudgement++;

  // Shared pipeline validation: message shape, profile + plan schemas,
  // finance, closure, normalizePlan no-op, raw/assistant agreement.
  for (const e of validateExample(ex)) fail(id, e);

  const [system, user, assistant] = ex.messages ?? [];
  if (system?.content !== BUILDER_SYSTEM_PROMPT) {
    fail(id, 'system message is not BUILDER_SYSTEM_PROMPT verbatim');
  }
  const description = ex.raw?.input?.description;
  const profile = ex.raw?.input?.profile;
  const plan = ex.raw?.output?.plan ?? ex.raw?.output;
  if (typeof description !== 'string' || !description.trim()) {
    fail(id, 'raw.input.description missing');
  } else if (user?.content !== description) {
    fail(id, 'user message differs from raw.input.description');
  }
  const profileCheck = BusinessProfileSchema.safeParse(profile);
  if (!profileCheck.success) {
    fail(id, `profile schema: ${profileCheck.error.issues[0]?.message ?? 'invalid'}`);
  } else if (profile.language !== ex.language) {
    fail(id, `profile.language ${profile.language} !== example language ${ex.language}`);
  }
  const planCheck = ModulePlanSchema.safeParse(plan);
  if (!planCheck.success) {
    fail(id, `plan schema: ${planCheck.error.issues[0]?.message ?? 'invalid'}`);
  } else {
    const keys = plan.modules.map((m: any) => m.key);
    if (!keys.includes('finance')) fail(id, 'finance must always be included');
    if (!closureHolds(keys)) fail(id, `dependency closure does not hold for [${keys.join(', ')}]`);
    const normalized = normalizePlan(plan).modules.map((m) => m.key).sort();
    if (JSON.stringify(normalized) !== JSON.stringify([...keys].sort())) {
      fail(id, 'normalizePlan changes the module set (plan was not already closed)');
    }
    try {
      const asst = JSON.parse(assistant?.content ?? '');
      if (JSON.stringify(asst.plan ?? asst) !== JSON.stringify(plan)) {
        fail(id, 'assistant JSON differs from raw.output plan');
      }
    } catch {
      fail(id, 'assistant content is not valid JSON');
    }
    planSizes.set(keys.length, (planSizes.get(keys.length) ?? 0) + 1);
    for (const m of plan.modules) {
      byModule.set(m.key, (byModule.get(m.key) ?? 0) + 1);
      if (m.settings?.approval_threshold) thresholds++;
      if (m.key === 'inventory' && m.settings?.uoms?.length) uomPlans++;
      if (m.key === 'inventory' && m.settings?.track_lots) lotPlans++;
    }
    if (plan.questions?.length) withQuestions++;
    if (plan.notes) withNotes++;
  }

  // Language / script sanity on the owner's own words.
  const text = typeof description === 'string' ? description : '';
  if (ex.language === 'ur' && !ARABIC_SCRIPT.test(text)) {
    fail(id, 'language ur but description has no Urdu/Arabic script');
  }
  if ((ex.language === 'en' || ex.language === 'ur-Latn') && ARABIC_SCRIPT.test(text)) {
    fail(id, `language ${ex.language} but description contains Urdu/Arabic script`);
  }

  // Dedupe: no repeated description or identical inferred profile.
  const descKey = normalizeText(text);
  if (descKey && seenDescriptions.has(descKey)) {
    fail(id, `duplicate description (same as ${seenDescriptions.get(descKey)})`);
  } else if (descKey) {
    seenDescriptions.set(descKey, id);
  }
  const profileKey = JSON.stringify(profile ?? {});
  if (seenProfiles.has(profileKey)) {
    fail(id, `duplicate profile (same as ${seenProfiles.get(profileKey)})`);
  } else {
    seenProfiles.set(profileKey, id);
  }

  // Leakage vs the frozen eval sets (zero overlap required).
  if (fingerprints) {
    const reason = leakageReason(ex, fingerprints);
    if (reason) fail(id, `leakage: ${reason}`);
  }

  byCategory.set(ex.category, (byCategory.get(ex.category) ?? 0) + 1);
  byLanguage.set(ex.language, (byLanguage.get(ex.language) ?? 0) + 1);
});

const sorted = (m: Map<any, number>) =>
  [...m.entries()].sort((a, b) => String(a[0]).localeCompare(String(b[0])));

console.log(`gold-builder: ${examples.length} examples from ${path}`);
console.log(`  languages: ${sorted(byLanguage).map(([k, v]) => `${k}=${v}`).join(' ')}`);
console.log(`  categories (${byCategory.size}): ${sorted(byCategory).map(([k, v]) => `${k}=${v}`).join(' ')}`);
console.log(`  modules: ${sorted(byModule).map(([k, v]) => `${k}=${v}`).join(' ')}`);
console.log(`  plan sizes: ${sorted(planSizes).map(([k, v]) => `${k} modules x${v}`).join(', ')}`);
console.log(
  `  questions=${withQuestions} notes=${withNotes} judgement_notes=${withJudgement} ` +
  `approval_thresholds=${thresholds} uom_plans=${uomPlans} lot_tracking=${lotPlans}`,
);

if (errors.length) {
  console.error(`\ngold-validate: FAIL (${errors.length} error${errors.length === 1 ? '' : 's'})`);
  for (const e of errors) console.error(`  ${e}`);
  process.exit(1);
}
console.log('gold-validate: PASS (count, schemas, closure, finance, script, dedupe, leakage)');
