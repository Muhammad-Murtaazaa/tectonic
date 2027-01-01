# FIX-C — Builder dataset free-text round

Scope owned and changed: `src/gen-profiles.ts`, `src/gen-builder.ts`,
`data/gold/*`, `data/seeds/*`, new `src/accept-builder.test.ts`, this
report. No deploy/push/commit. `data/sft/*`, `data/raw/*`, `stats.json`,
`DATA_CARD.md` were NOT regenerated (pipeline-owned); integrator reruns
the pipeline after the validator patches below.

## Row format v2 (backward-compatible raw fields)

```jsonc
messages: [
  { role: "system",    content: BUILDER_FREETEXT_SYSTEM_PROMPT },
  { role: "user",      content: "<owner free-text description, en/ur/ur-Latn>" },
  { role: "assistant", content: "{\"profile\": <extracted BusinessProfile>, \"plan\": <ModulePlan>}" }
]
raw.input  = { description, profile }   // profile = extracted target
raw.output = { profile, plan }          // mirrors assistant JSON
raw.assumptions = [ "fiscal_year_start_month=7 default for PK (not stated)", ... ]
raw.judgement   = [ "udhaar_cue_credit", "payroll_pain_to_people", ... ]
meta = { seed_id, city, currency, staff_count, modules, questions, judgement, unknown }
```

The model input contains no yes/no flags to copy. Facts are stated, cued
(udhaar khata → credit, godam → stock locations, salary pain → payroll,
warranty → service, site/event jobs → projects), inferred from the trade
(confidence 0.75–0.85), or left unknown (field omitted). Unknown walk-in
always becomes a question and never a POS guess; unknown credit omits
`credit_control`; defaults (fiscal month, currency-from-city, unnamed
descriptor) are explicit in `raw.assumptions`. Reasons/questions/notes are
in the owner's language/script; finance reasons use 12 skeletons per
language (other modules 4–6), description sentences are combinatorial
pools so no sentence skeleton reaches 5% of rows.

Gold rows use the identical format.

## Before / after (2,000 builder rows, seed `tectonic-train-v0`)

Before = committed `data/raw/builder-*.jsonl` + reviewer counts where
noted. After = `generateBuilder('tectonic-train-v0', 2000)`, asserted by
`src/accept-builder.test.ts` (14 tests, passing).

| Metric | Before | After |
|---|---|---|
| Model input | profile JSON with yes/no flags | owner free-text description |
| Assistant target | plan only | `{profile, plan}` (extraction is a target) |
| ur rows with Urdu script | 0/407 | 407/407 (>40% Arabic-script letters each) |
| ur-Latn rows with Roman Urdu markers | 215/589 | 589/589 |
| "Urdu" rows containing no Urdu (reviewer) | 996 | 0 |
| Gulf AED/SAR rows | 169 | 130 (expat-plausible categories only) |
| Gulf rows with PKR/lakh approval limits | 91 | 0 (local AED/SAR tiers, `approval_currency` set) |
| Gulf chart | `pk_sme_*` | `gulf_sme_generic` |
| Neighbourhood ∉ its city | 315/349 (reviewer) | 0 (city→area map, `AREAS_BY_CITY`; other-city locations city-prefixed) |
| Credit contradictions | 183 (reviewer) / 161 (my recount) | 0 |
| Payroll requested, people missing | 263 | 0 (54 documented micro-family deferrals, extracted `payroll_needed:false` + plan note) |
| Walk-in unknown: ask vs guess | 112 ask / 87 guess | 285 ask / 0 guess |
| Chart: construction/services | `pk_sme_trading` (332 rows) | `generic_construction` / `generic_services`; agriculture `generic_agriculture`, primary `generic_primary_production` |
| Finance reason templates | 1 pattern, English always | 12 skeletons/language, owner's language, max skeleton 9.6% of en rows |
| Filler sentence skeleton ≥5% of rows | top sentence 18% | top real sentence 3.9% |
| Categories / seed types sampled | 12 / 0 | 16 categories / all 464 seeds (4–5 rows each) |
| Judgement rows (cue/deferral/ask) | 0 labelled | 1,322/2,000 (66%) |
| Rows with ≥1 unknown profile field | 0 labelled (flags omitted silently) | 1,607/2,000, unknowns in `meta.unknown` |
| Module-vs-extracted-boolean agreement | 97.0% | 96.7% (not 100%; deferrals: purchasing micro 71, purchasing no-stock 65, payroll micro 54, manufacturing workshop, service brand-warranty, outsourced making 30) |
| Determinism / closure / leakage | — | byte-identical regen, closure + normalizePlan no-op, 0 eval leakage, 0 duplicate descriptions |

Judgement kinds after: udhaar-cue credit 525, godam locations 538,
payroll-pain→people 351, walk-in-unknown-ask 285, plus deferrals above.

## Decisions

- **People module:** planned whenever payroll/salary handling is asked
  for, although `people` is a preview module in `packages/modules`
  (same precedent as manufacturing/projects/service, also preview and
  already planned). Only exception: micro family business (≤6 staff,
  drawer salaries) → documented deferral note, no people module.
- **Chart templates:** `packages/modules/src/charts.ts` ships only
  `pk_sme_trading|retail|manufacturing`. Construction/services/
  agriculture/primary/Gulf therefore get documented generic ids
  (`generic_construction`, `generic_services`, `generic_agriculture`,
  `generic_primary_production`, `gulf_sme_generic`) instead of the wrong
  `pk_sme_trading`. Installer already falls back to its standard chart
  for unknown ids; integrator should ship real templates (below).
- **Manufacturing rule** (gold + generator deferral): transforms inputs
  into a saleable product AND (production for wholesale/distributors/
  other outlets/export, OR dedicated production premises with 10+
  production staff, OR repeat batch production needing work orders).
  Exceptions noted on the row: workshop job-work (radiator 113, carpentry
  121, tailoring 054), own-counter fresh prep (bakery 058, yogurt 150),
  outsourced making (049/118/119). Biscuit-for-distributors (063) and
  mithai karkhana, 12 staff (061, now manufacturing) meet the rule.
- **Business names:** name only if the owner gave it (full/partial);
  otherwise a plain descriptor (`unnamed retail business in Lahore`).
  Gold: 35 full + 34 partial given, 81 descriptor (was 72+ invented
  proper names by reviewer count; reasons scrubbed too).
- **Seeds provenance:** 26 formerly SMEDA-tagged seeds rewritten/renamed
  where distinctive and retagged `authored`; zero "SMEDA" strings remain
  in `data/seeds/*` or `data/gold/*`. Seed→category mapping documented in
  `data/seeds/README.md` and `seedCategory()` in `gen-profiles.ts`.
- **Gold provenance:** labelled agent-authored pending human review in
  README and per-row meta (`authored_by: agent`,
  `review_status: pending-human-review`). Reasons/questions/notes for the
  75 Urdu/Roman Urdu rows translated into the owner's language
  (agent-written, part of pending review). Judgement notes 14 → 18.

## Integrator changes required (files outside this stream)

1. **`src/prompts.ts`** — replace `BUILDER_SYSTEM_PROMPT` text with
   `BUILDER_FREETEXT_SYSTEM_PROMPT` exported from `src/gen-builder.ts`
   verbatim (then gen-builder/gold rows and inference agree; optionally
   gen-builder imports it back from prompts.ts and drops its copy).
2. **`src/validate.ts`** `validateBuilder` — assistant JSON is now
   `{profile, plan}`:
   ```ts
   const plan = rawPlan ?? lastAssistant?.plan ?? lastAssistant;
   if (rawPlan && lastAssistant) {
     const asstPlan = lastAssistant.plan ?? lastAssistant;
     if (canonical(rawPlan) !== canonical(asstPlan)) errors.push('builder.plan: raw.output differs from assistant message JSON');
     if (lastAssistant.profile && isObj(raw.input) && raw.input.profile
       && canonical(lastAssistant.profile) !== canonical(raw.input.profile)) {
       errors.push('builder.profile: assistant profile differs from raw.input.profile');
     }
   }
   ```
   Until this lands, `training.test.ts` fails on exactly that one error
   type for builder rows (onboarding/change pass; verified).
3. **`src/gold-validate.ts`** — four expectations: `meta.source` →
   `agent-authored-2026-12-25`; `const plan = ex.raw?.output?.plan ?? ex.raw?.output`;
   assistant agreement compares `JSON.parse(assistant).plan ?? parsed`;
   system prompt check against the new prompt (automatic once #1 lands).
   Until then it reports exactly those 4 error types ×150, nothing else
   (verified). `accept-builder.test.ts` covers v2 meanwhile.
4. **Pipeline rerun** after #2: regenerate `data/sft|raw`, `stats.json`,
   `DATA_CARD.md`. Builder categories are now the 16 seed categories
   (stratified split unaffected); leakage guard already reads
   `raw.input.profile`, no change needed. DATA_CARD method/limitations
   text should mention free-text builder rows + seed sampling.
5. **`packages/modules`** — ship real chart templates for
   `generic_services`, `generic_construction`, `generic_agriculture`,
   `generic_primary_production`, `gulf_sme_generic` (or map them in the
   installer); training labels already use these ids.
6. **`packages/agents/src/builder.ts`** (deterministic inference path)
   still: chart = trading for services/construction/Gulf, English
   single-template reasons, payroll low-confidence deferral, POS inferred
   from store locations. Align with the rules above or accept
   train/inference divergence for the deterministic fallback.
7. **Eval harness** — frozen builder eval is profile-JSON-in/plan-out;
   the fine-tuned model now expects description-in/`{profile, plan}`-out.
   Eval must render descriptions (or keep a profile-input adapter) and
   parse `.plan`; do not score the new model on the old format.
8. **`src/gen-onboarding.ts`** (other stream) — `specialFact` still
   phrases Gulf approval thresholds in lakh for ur-Latn; gen-profiles now
   returns local-currency Gulf amounts, so that template needs the
   currency form. Onboarding otherwise unaffected by gen-profiles changes
   (city-matched areas, credit-consistent rules, payroll confidence ≥0.9).

## Tests

- `vitest run packages/training/src/accept-builder.test.ts` — 14/14 pass
  (format, determinism, schemas, closure, language/script, finance
  template diversity, filler <5%, Gulf currency/chart, neighbourhood-city,
  credit, payroll→people, chart sector, walk-in ask-only, boolean-copy
  <99%, judgement/unknown shares, 464 seeds, no SMEDA provenance, gold
  format/name/manufacturing rule).
- `vitest run packages/training/src/training.test.ts` — 5/6 pass; the one
  failure is the predicted `validate.ts` format error above.
- `tsx packages/training/src/gold-validate.ts` — fails with exactly the
  4 predicted error types ×150 (see #3), no other defects.
- `tsc --noEmit` — no errors in owned files.

## Remaining gaps (honest)

- Gold set is agent-authored and unreviewed by humans; Urdu/Roman reason
  translations likewise.
- Builder category mix follows the seed list (services 604/2,000 rows);
  rebalance only by changing seed sampling weights, deliberately not done.
- Seed trade names are English phrases embedded in Urdu/Roman sentences
  (code-switching, as owners do); no Urdu transliteration table for 464
  trades.
- Description surface is combinatorial templates, not real owner speech;
  teacher/human paraphrase remains the v1 path.
