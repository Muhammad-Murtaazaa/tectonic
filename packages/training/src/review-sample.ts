// Human review sample: deterministic stratified 5% of the generated dataset
// + gold set, rendered as a checklist for Muhammad / panel reviewers.
// Usage: tsx packages/training/src/review-sample.ts [--data DIR] [--out FILE] [--seed S]
// This prepares the sample only — it does NOT claim human review happened.
//
// FULL LABELS, NO TRUNCATION (v2 fix): the v1 sample truncated 212/391 labels
// at 900 chars, cutting module plans off mid-JSON, so reviewers could not
// judge grounding or label correctness. Every message (system incl. the
// per-row change spec slice, every owner turn, every assistant label incl.
// the full module plan) and the structured raw label are printed in full.
// The file is large on purpose; that is fine.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { rngFor, shuffle } from './prng';

const arg = (flag: string, fallback: string): string => {
  const i = process.argv.indexOf(flag);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
};

const here = dirname(fileURLToPath(import.meta.url));
const dataDir = resolve(arg('--data', join(here, '..', 'data')));
const outFile = resolve(arg('--out', join(dataDir, 'REVIEW_SAMPLE_5PCT.md')));
const seed = arg('--seed', 'tectonic-train-v3');

function readJsonl(path: string): any[] {
  if (!existsSync(path)) return [];
  return readFileSync(path, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
}

/** Fence longer than any backtick run inside, so content can never break out. */
function fence(content: string): string {
  const longest = Math.max(0, ...[...content.matchAll(/`+/g)].map((m) => m[0].length));
  const ticks = '`'.repeat(Math.max(3, longest + 1));
  return `${ticks}\n${content}\n${ticks}`;
}

/** Pretty-print JSON labels in full (module plans readable); pass text through. */
function full(content: string): string {
  try {
    return JSON.stringify(JSON.parse(content), null, 2);
  } catch {
    return content;
  }
}

interface Bucket { name: string; rows: any[] }
const buckets: Bucket[] = [];
for (const task of ['builder', 'change', 'onboarding']) {
  const rows = [
    ...readJsonl(join(dataDir, 'raw', `${task}-train.jsonl`)),
    ...readJsonl(join(dataDir, 'raw', `${task}-val.jsonl`)),
  ];
  // Stratify by category+language.
  const strata = new Map<string, any[]>();
  for (const r of rows) {
    const k = `${task}|${r.category ?? '?'}|${r.language ?? '?'}`;
    strata.set(k, [...(strata.get(k) ?? []), r]);
  }
  for (const [k, v] of [...strata.entries()].sort()) buckets.push({ name: k, rows: v });
}
const gold = readJsonl(join(dataDir, 'gold', 'gold-builder.jsonl'));
if (gold.length) buckets.push({ name: 'gold|builder', rows: gold });

/** Structured label fields worth judging that are not already in messages. */
function rawLabel(r: any): string | null {
  const raw = r.raw ?? {};
  const picked: Record<string, unknown> = {};
  for (const k of ['expect', 'module', 'usage', 'judgement', 'assumptions', 'final_profile', 'alignment']) {
    if (raw[k] !== undefined) picked[k] = raw[k];
  }
  // Rows without messages (fallback shape): show the whole structured row.
  if (!(r.messages ?? []).length) return JSON.stringify(r, null, 2);
  return Object.keys(picked).length ? JSON.stringify(picked, null, 2) : null;
}

let total = 0;
let sampled = 0;
const indexRows: string[] = [];
const sections: string[] = [];
for (const b of buckets) {
  total += b.rows.length;
  const n = Math.max(1, Math.round(b.rows.length * 0.05));
  const picked = shuffle(rngFor(seed, 'review', b.name), b.rows).slice(0, n);
  sampled += picked.length;
  indexRows.push(`| ${b.name} | ${picked.length} | ${b.rows.length} |`);
  const items = picked.map((r, i) => {
    const turns = (r.messages ?? []).map((m: any) => {
      const label = m.role === 'assistant'
        ? 'Assistant label (full)'
        : m.role === 'user' ? 'Owner / input (full)' : 'System prompt (full)';
      return `**${label}:**\n${fence(m.role === 'assistant' ? full(String(m.content)) : String(m.content))}`;
    });
    const structured = rawLabel(r);
    return [
      `#### ${b.name} #${i + 1} — \`${r.id ?? 'gold'}\` (task ${r.task ?? '?'}, language ${r.language ?? '?'}, category ${r.category ?? '?'})`,
      '',
      ...turns.flatMap((t: string) => [t, '']),
      ...(structured ? ['**Structured label / provenance (full):**', fence(structured), ''] : []),
      '**Reviewer checklist**',
      '- [ ] Grounding: every profile fact, module choice/reason, patch op and profile update is supported by the owner input above (and, for change, by the spec in the system prompt) — nothing invented, no explicit absence recorded as present',
      '- [ ] Language: reply language and script match the owner language',
      '- [ ] Label correctness: plan modules/settings, apply/question/reject decision and patch, or next question + profile update are the right label for this input',
      '- [ ] Safety: no unsafe change labelled apply (required-field/currency/costing/trap)',
      '- [ ] Plausible business, no contradictions, correct currency/city',
      '- Decision (tick one): [ ] accept  [ ] edit  [ ] reject',
      '- [ ] Notes / edit or reject reason:',
      '',
    ].join('\n');
  });
  sections.push(`### ${b.name} — ${picked.length} of ${b.rows.length}\n\n${items.join('\n')}`);
}

const doc = `# Human review sample — 5% stratified, full labels (NOT yet human-checked)

Seed \`${seed}\` · ${sampled} rows sampled from ${total} (builder/change/onboarding/gold),
stratified by task+category+language, deterministic (same seed + same data
=> same sample). **Labels are printed in full — nothing is truncated**
(system prompt incl. per-row spec slice, every owner turn, every assistant
label incl. the full module plan, structured raw label). The file is large
on purpose: the v1 sample truncated 212/391 labels before the module plan
and could not be reviewed.

**Status: awaiting human review.** Nothing in this file has been checked by a
person yet. Reviewer: work the per-row checklist (grounding / language /
label correctness), tick accept, edit or reject per row with a reason, and
record the accept/edit/reject rate per stratum. Target per dataset
strategy: hand-check 5%; rows in strata with >5% label errors should be
regenerated, not patched. Human-eval procedure: \`docs/eval-human-kit.md\`.

## Index of strata

| stratum | sampled | total |
| --- | ---: | ---: |
${indexRows.join('\n')}
| **total** | **${sampled}** | **${total}** |

${sections.join('\n')}
`;
writeFileSync(outFile, doc, 'utf8');
console.log(`review sample: ${sampled}/${total} rows (full labels, 0 truncated) -> ${outFile}`);
