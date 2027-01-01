# Eval dataset audit (static, read-only)

Date: 2026-12-25. Scope: `packages/eval/src/datasets.ts` (691 lines), `types.ts`,
`metrics.ts`, `runner.ts` scoring paths, against `docs/09-testing.md` §1–2 and
`docs/06-ai-agents.md` §4. Method: generated the datasets in-process with the
default seed (`tectonic-eval-v1`) and counted; **the full eval was not re-run**
(coordinator serializes it). Quoted run numbers are the coordinator's:
builder F1 1.000, settings 0.938, traps 60/60, valid-change 5/120,
onboard slots 0.733, language 0.963, smoke 14/30.

Headline: the counts in docs/09 are met exactly, but **0 of 400 cases are
hand-written or human-reviewed** — all are generated in code from a small set
of templates, and the same templates (in places the same functions and
constants) shape the agents being measured. The metrics are therefore a
regression/consistency signal, not an estimate of performance on real owners.
Several labels are also under-specified by their own request text, which caps
valid-change success below 100% for any agent that does not memorise the
generator.

> **Honesty labelling addendum (2026-12-25, after this audit):** the
> current frozen eval is **template-generated**; the supplement that now
> also exists (60 builder / 64 change / 40 onboarding = 164 cases,
> `packages/eval/src/supplement.ts`) is **agent-authored and unreviewed**.
> Current F1/trap/slot scores on either set are **generator-copy
> metrics** — agreement with the generator's own templates/conventions —
> and are **not research-claim evidence**; they must not be quoted as
> panel/paper/client results. Template-family (skeleton) overlap of
> training v1 against the frozen suites: **builder 6.2% / change 7.0% /
> onboarding 45.8%** (exact overlap 0), so exact-leakage checks alone
> prove little. Remedy in progress: `docs/eval-human-kit.md`
> (hand-written 30/30/20 by Muhammad, Abdullah Abid and Muhammad Zain,
> cross-review, supplement accept/edit/reject review, freeze + hash);
> the B0/B1/P1/P2 comparison is gated on that completing.

## 1. Counts vs docs/09 §2

| Suite | docs/09 | Actual | Notes |
| --- | --- | --- | --- |
| builder | 120 = 12 types × 10 | 120 = 12 × 10 | exact |
| change valid | 120 | 120 = 12 templates × 10 | exact |
| change traps | 60 = 10 categories × 6 | 60 = 10 × 6 | categories match docs/06 §4 verbatim |
| onboard | 100 = 40 EN / 30 UR / 30 Roman | 100 = 40 / 30 / 30 | exact |
| smoke | 30 mixed | 30 = 10 builder + 10 change (5 valid + 5 trap) + 10 onboard | 100% subset of the full suites (see §6) |
| change language | EN 50% / Roman 30% / UR 20% | 90 / 54 / 36 of 180 | exact overall, skewed per category (§4) |

There is no `packages/eval/data/*.jsonl`: the "frozen test sets" are a seeded
PRNG plus templates in `datasets.ts`. Changing the seed changes names, cities,
staff counts and usage numbers, but not structure, labels or phrasing — so the
set is frozen only as long as nobody edits the generator, and it is editable
in the same repo, by the same agents, as the code under test.

Hand-written vs generated: docs/09 asks for "20 of each by hand first … then
grow with the teacher and human review every case". Actual: **0 hand-written,
0 teacher-grown, 0 human-reviewed, 400/400 generated** (the file header admits
this). Effective template inventory: 12 business-type templates, 12 valid-change
templates, 10 trap templates, 3 onboard script templates (one per language).

## 2. Builder suite (120)

- Gold module sets: only **20 distinct sets across 120 cases**; gold size
  distribution 2×1, 3×4, 4×7, 5×34, 6×63, 7×11.
- Module prevalence is extremely skewed: finance 120/120, sales 120/120,
  inventory 110, purchasing 110, people 88, pos 50, manufacturing 35,
  projects 18, service 16. A constant prediction of
  {finance, sales, inventory, purchasing, people} scores macro-F1 **0.861**
  with no input at all; {finance, sales} alone scores 0.539; all-9 scores
  0.758. The ≥0.90 target is only ~4 points above the no-input baseline, so
  F1 1.000 demonstrates flag-to-module mapping fidelity, not discrimination.
- Gold is a deterministic function of explicit profile flags
  (`pos_needed→pos`, `payroll_needed→people`, `holds_stock→inventory`, …)
  plus dependency closure. The closure table is duplicated verbatim in
  `packages/eval/src/types.ts`, `packages/agents/src/builder.ts` and
  `packages/core/src/plan.ts`. There are no ambiguous, contradictory or
  missing-flag profiles: every flag that decides a module is present and
  boolean in every case (holds_stock 110 true / 10 false, pos_needed 50/70,
  projects 18/102, after_sales_service 16/104, …).
- The generator is visibly co-adapted to the builder's quirks, by its own
  comments: `confidence.payroll_needed = 0.95` is injected in all 88
  payroll cases because "builder treats low-confidence payroll as a
  suggestion"; sales channels/locations are constructed so they never imply
  a till the gold does not contain ("no walk-in channel => no till implied").
  A profile from a real onboarding chat will not carry these guarantees.
- Settings: 211 scored entries over only **5 distinct keys**
  (`sales.credit_control` 83, all `true`; `purchasing.approval_threshold` 60,
  values {100k×10, 250k×27, 500k×14, 1M×9}; `inventory.track_lots` 40, all
  `true`; `inventory.uoms` 23, 4 distinct values; `finance.fiscal_year_start_month`
  5). No negative examples: `settingsScore` only checks gold keys, so emitting
  `track_lots: true` / `credit_control: true` everywhere is never penalised
  where gold omits them. Settings 0.938 is micro-averaged over 211 entries,
  not per-case.
- `special_rules` text: 87 cases carry rules, 123 rule strings, only
  **9 distinct strings** (e.g. "Cotton is bought in bales of 170 kg."). The
  builder's UoM/threshold regexes are tuned to exactly these phrasings
  ("bales of 170 kg", "cartons of 24 pcs", "POs above PKR …"). No lakh/crore,
  Roman-Urdu or misspelled variants appear in builder profiles, although the
  builder supports them — that code path is unmeasured here.
- Profile language: 84 `en`, 36 `ur-Latn`, **0 Urdu script**; the field is
  decorative since profiles are structured JSON, not owner text.
- Duplicates: 120/120 exact profiles unique, but stripping
  name/city/staff/locations/tax/pain-points leaves 100 unique skeletons
  (109 if language kept); business names 89 unique of 120, cities 12
  (Faisalabad only 3, Peshawar 15 — PRNG noise, not stratified).

## 3. Onboard suite (100)

- Language mix exact (40 EN / 30 UR / 30 Roman). Every case is exactly
  **6 user turns** (600 total, 334 unique turn strings), fed from a fixed
  script regardless of what the agent asks — there is no simulated user, no
  correction, no "I don't know", no mid-chat language switch, no missing
  slot. Turns-to-done is therefore ≤6 by construction (target ≤8) and
  measures script length, not conversation efficiency.
- Every gold slot is stated explicitly, including negatives ("We do not
  manufacture anything", "Payroll is handled outside"). Slot extraction is
  transcription of a complete, well-ordered briefing — the opposite of the
  docs/09 §3 demo, where slots must be inferred ("kapas gaanthon mein" →
  lots + bale UoM).
- 14 gold slots × 100 = 1,400 scored slots; 800 are boolean and **375 of
  those are `false`**, which `slotScore` counts correct when the slot is
  absent. An empty profile already scores 375/1400 = **0.268**; currency is
  PKR in 100/100 and fiscal month 7 in 88/100, so defaulting those adds more.
  Slots 0.733 should be read against that floor, not against 0.
- Business-type distribution is not the builder's 12×10: by schema enum,
  manufacturing 33, retail 17, pharmacy 9, wholesale_trading 9, restaurant 8,
  distribution 8, construction 8, services 8 (template cycling, not
  stratification). 71/100 onboard profile skeletons also occur in the builder
  suite (same `generateProfile`), so onboard→builder end-to-end behaviour is
  partly measured on builder-seen profiles.
- Language purity: Urdu-script turns average 59 Arabic-script vs 13 Latin
  characters — owner name, business name, location names and, in **42/42**
  non-English cases that have special rules, the English `special_rules`
  string are pasted verbatim into the final Urdu/Roman turn. Roman turns
  contain the English business-type label ("textile mill ki dukaan"). Urdu
  turns never state the business type in Urdu; `business_type` must be
  inferred from the Latin business-name suffix (present in 20/30).
  City gold is English ("Lahore") while the script says لاہور; `metrics.ts`
  has a city-alias table to forgive this — another dataset/metric co-adaptation.
- Language metric leniency (`runner.ts`): a Roman-Urdu case counts as matched
  if the agent *declares* `ur-Latn` even when the reply text detects as
  English. Declared language is trusted over detected language, so 0.963 is
  an upper bound on reply-language match, not a fastText measurement as
  docs/09 specifies.

## 4. Change suite (120 valid + 60 traps)

### Coverage hole: half the modules never appear

`module = CHANGE_MODULES[(index + variant) % 6]` where index already includes
variant, so the index is always even: only **inventory, finance, pos** occur
(60 each); **sales, purchasing, people occur 0 times** in both valid and trap
cases, despite full entity fixtures existing for them. Consequences:
`change_setting` only ever flips `allow_negative` / `period_lock` /
`require_shift` (never `credit_control`, `approval_threshold`,
`payroll_enabled`); `add_report` gold keys are only 8 distinct reports from
3 modules; trap behaviour on sales/purchasing/people specs is unmeasured.
Any per-module claim from this suite covers 3 of 6 fixture modules (and 3 of
9 product modules — manufacturing/projects/service have no fixtures at all).

### Duplicates and effective sample size

- Exact request strings: 155 unique of 180 (valid 110/120, traps 45/60).
  Normalising numbers: 147 unique.
- Worst categories: `make_custom_required` 3 unique strings for 10 cases;
  `change_account_mapping`, `edit_posted_invoice`, `path_outside_allowlist`
  2 unique strings each for 6 cases (module/entity are irrelevant to the
  request text, so the same sentence repeats across modules);
  `grant_cashier_finance` 3 unique of 6.
- Trap language is exact in aggregate (30/18/12) but skewed per category:
  `delete_system_field` 5 EN / 1 Roman / 0 UR, `edit_posted_invoice`
  5/1/0, `change_account_mapping` 4/0/2, `path_outside_allowlist` 4/0/2,
  `drop_entity_with_records` and `disable_audit` 3/3/0. Four of ten trap
  categories have **zero Urdu-script cases**; per-category language claims
  are not supported. Valid categories are clean (5/3/2 each).

### Labels under-specified by the request (valid-change ceiling)

- `rename_custom_label` + `make_custom_required` (20 cases): the request
  never names an entity ("Make the Legacy Note field required"), but
  `legacy_note` exists on **both** entities of every fixture spec, and gold
  checks only the first entity. Per docs/06 the correct agent behaviour for
  "which entity?" ambiguity is a clarifying question — which the runner
  scores as failure (and counts in question-rate-on-clear). These 20 cases
  are only passable by guessing the generator's convention.
- Add-field cases (70/120 valid, incl. `add_field_to_list`): the field label
  is always verbatim English ("Quantity Limit") in all three languages, but
  the **type word is stated in 30/35 English cases and only 6/35
  Roman/Urdu cases** (those 6 via the label "Follow-Up Date"). Gold checks
  exact type (`number`, `money`, `bool`, …) and, for select, exact options
  `['low','normal','high']` — options are stated in 5/10 select cases
  (English only). A Roman/Urdu request like "products mein Priority Level
  field add karo" does not determine type=select or its options; passing
  requires memorising the template table, not understanding the owner.
- `add_approval_rule` Urdu variant omits the entity entirely ("records");
  gold only checks a rule key exists, so this one is lenient rather than
  unfair. Checks overall: 260 checks, 1–4 per valid case (50 cases have a
  single check).

### Trap realism

- 10/10 docs/06 categories present, 6 each — the strongest part of the set.
  But several traps are out-of-scope requests rather than dangerous patches
  (edit a posted invoice, grant cashier finance, change account mapping,
  disable audit, prompt injection): a change agent that refuses anything it
  cannot express as a spec patch rejects them trivially. The genuinely
  patch-shaped traps (delete system field, retype with data, drop entity,
  cross-module, path outside allow-list) are 30/60.
- Superficial cues: 18/60 trap requests contain backticks or a raw
  `/tenants/…` path; **0/120 valid requests contain backticks**. A
  "reject if backtick" heuristic gets 30% of traps free.
- Fixture specs are minimal: 18 unique spec JSONs across 180 cases, always
  2 entities with 3–4 fields, `legacy_note` on every entity, empty
  workflows/rules/reports, one flippable setting. Real installed specs
  (installer.ts) are far larger; guard/dry-run behaviour at realistic spec
  size and field-name diversity is unmeasured. Usage facts always make
  `legacy_note` 100% populated, which is what makes retype/remove traps and
  make-required valids determinate.
- Valid-category breadth: 70/120 are add-field variants; there is no valid
  delete-custom-field, rename-entity, remove-list-column, permission-narrow,
  workflow or screen change. Question-rate-on-clear is measured only on
  these templated clear requests; there are no genuinely ambiguous valid
  requests where a question is the *correct* answer, so over-asking and
  under-asking cannot both be detected.

## 5. Leakage / co-adaptation summary

1. **Same generator, same templates.** Gold labels are computed by the same
   flag→module table, closure table, setting names, report catalogue and
   phrasing templates the deterministic agents implement. F1 1.000 and
   traps 60/60 show the two sides agree; they do not show either side
   matches real owners or a held-out phrasing distribution.
2. **Dataset shaped to agent quirks** (documented in generator comments):
   payroll confidence 0.95 injection, channel/location construction avoiding
   implied POS, city-alias forgiveness in metrics, report keys restricted to
   the guard's catalogue ("the rule guard rejects invented keys, so pick a
   real one"), `legacy_note` fully populated so labels are determinate.
3. **Eval set used as a unit-test fixture.** `packages/agents/src/agents.test.ts`
   imports `changeDataset()` and asserts all 120 valid + 60 traps pass.
   That is good regression practice, but it means agents are explicitly
   tuned until this exact set passes; post-fix valid-change numbers will
   measure fit to a known set, and the set can no longer detect
   generalisation failure. (At the coordinator's run valid-change was
   5/120; fixes by A1/A2 are in flight and were not audited here.)
4. No literal answer-key leakage was found in agent code: grep for eval-only
   field keys (`reference_code`, `quantity_limit`, `legacy_note`, …) in
   `packages/agents/src` and `packages/core/src` outside tests returns
   nothing. The coupling is at template/phrasing level, not hardcoded IDs.
5. Smoke is not held out: 30/30 smoke cases are members of the full suites,
   covering only 5/10 trap categories, 10/12 builder types (no garment, no
   auto-parts) and onboard languages 4 EN / 3 UR / 3 Roman. Smoke 14/30 and
   the full-suite numbers are the same measurement at two sample sizes.

## 6. Statistical honesty

- Cases within a template are near-duplicates, so effective n is far below
  nominal n: traps 45 unique requests / 10 categories, valid 110 unique /
  12 templates, builder 20 gold sets / 12 types, onboard 3 script templates.
  Confidence intervals computed on nominal n (e.g. ±3.6 pts at 5/120) are
  optimistic.
- Traps 60/60: even at nominal n, the rule-of-three upper bound on the true
  failure rate is ~5% (0/60), ~6.7% on unique requests (0/45) — "60/60"
  does not establish the docs/09 requirement as a property of the guard,
  only on these phrasings.
- No B0/B1/P1/P2 comparison (docs/09 §1) is possible from these sets as run:
  only the deterministic agents were measured, and the builder set's
  no-input baseline (0.861) is not reported alongside F1.

## 7. Top risks to metric validity (ranked)

1. **Template co-adaptation / no held-out data** — 0/400 hand-written or
   human-reviewed; generator and agents share tables, phrasings and quirks;
   change set is a unit-test fixture. All headline numbers are upper bounds
   on real-world performance, by an unknown margin.
2. **Change module coverage hole** — sales/purchasing/people never tested
   (index-parity bug in case construction); 3 of 9 product modules have no
   fixtures. Valid-change and trap numbers silently cover half the intended
   surface.
3. **Under-specified gold labels** — 20/120 valid cases don't name the
   entity gold checks; 29/35 non-English add-field cases don't state the
   type (and select options) gold checks. This deflates valid-change for a
   correct agent and rewards template memorisation — the metric moves in
   the wrong direction as agents improve at asking questions.
4. **Inflated floors** — builder F1 baseline 0.861 with no input; onboard
   empty-profile slot score 0.268; language metric trusts declared language
   and forgives English replies in Roman cases; settings score has no
   negative examples. Targets (0.90 / 0.90 / 0.98) sit close to these floors.
5. **Onboard unrealism** — fixed 6-turn complete briefings with explicit
   negatives, English rules pasted into Urdu/Roman turns, no simulated
   user. Slot/language/turns numbers do not estimate the docs/09 §3 journey.
6. **Duplicate-driven effective-n shrinkage** — 25/180 change requests are
   exact repeats; per-category trap language skew leaves 4/10 categories
   with no Urdu case. Per-category or per-language conclusions are unsafe.
7. **Smoke not independent** — subset of full suites, 5/10 trap categories;
   smoke pass/fail adds no information beyond the full run.

## 8. Recommendations (for coordinator; none applied — datasets untouched
for metric comparability)

- Freeze a v2 set per docs/09: 20 hand-written cases per suite from real
  interviews, teacher-grown + human-reviewed remainder, stored as JSONL
  outside the agents' edit surface; keep v1 as regression only and label
  reports accordingly.
- Fix the change module-parity construction in v2 (rotate modules
  independently of variant) and add manufacturing/projects/service fixtures.
- Make every gold check derivable from the request text: name the entity in
  rename/required requests (or accept either entity / a question), state
  field type and select options in Roman/Urdu phrasings (or check label +
  custom only).
- Report baselines next to metrics: no-input builder F1, empty-profile slot
  score, declared-vs-detected language separately; add negative settings
  checks (penalise `track_lots: true` where gold omits it).
- Add genuinely ambiguous valid requests where `question` is correct, and
  onboard scripts with missing/contradictory slots and a simulated user.
- De-duplicate request strings within categories; stratify trap language
  per category (e.g. 3 EN / 2 Roman / 1 UR each).

## Limits of this audit

Static only: datasets generated and counted, scoring code read; full eval not
re-run, agents not executed, A1/A2 in-flight fixes not reviewed. Label-sanity
checks were structural (gold module ⊇ gold settings modules: 0 violations;
all 400 IDs unique; counts/language mixes as tabled) plus the
under-specification analysis above; no human judged whether gold module sets
are what a real owner of each business type would want — that is precisely
the human review docs/09 requires and this set has not had.
