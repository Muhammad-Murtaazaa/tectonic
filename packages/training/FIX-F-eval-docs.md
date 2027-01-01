# FIX-F — eval provenance, leakage, licences/docs, teacher v1 path

Stream F, 2026-12-25. No deploy/push/commit. Owned files only; generator/
core/trainer files untouched by this stream (concurrent streams' changes
in the working tree are theirs).

## 1. Eval provenance verdict (evidence)

**The frozen eval suites are template-generated, not hand-written and not
human-reviewed. The docs/09 §2 claim ("Write 20 of each by hand first…
human review every case") is not true of what exists.**

Evidence in `packages/eval/src/datasets.ts` (cases untouched by this
stream; header comment only):

- Builder: 12 hard-coded `TypeTemplate`s × 10 variants; names from a
  15-prefix list, cities from a 12-city list, flags from fixed modular
  patterns (`i % 3`, `i % 5 === 2`, …), gold derived from those flags.
- Onboarding: one 6-turn script shape per language with yes/no slot
  sentences substituted (`onboardScript`); every case is the same
  sentences with different slots.
- Change: 12 valid templates × 10 variants + 10 trap builders × 6,
  fixed field fixtures (`legacy_note` on every entity), fixed request
  sentences per language.
- Smoke: index-picked subset of the above. There is no `packages/eval/data`
  directory and no hand-written case anywhere in the package.

Training generators use the same template families (same 12 business
types, same add-field/rename/required shapes, same onboarding slot
sentences), so the data card's "0 dropped, 0 overlap" proved little.

**Measured template-family (skeleton) overlap of training v0**
(`templateFamilyOverlap()`, sentence-level skeletons, names/numbers/
cities/slot words stripped; v0 raw train+val, 6,700 rows):

| task | exact overlap | skeleton vs frozen | skeleton vs supplement |
| --- | ---: | ---: | ---: |
| builder (2,000) | 0 | 2.1% | 0.4% |
| change (3,000) | 0 | 3.7% | 3.5% |
| onboarding (1,700) | 0 | **50.2%** | 0% |

Half of v0 onboarding rows share a template sentence skeleton with the
frozen onboarding suite. That is the co-adaptation the reviewer flagged,
now quantified.

Labelling done everywhere owned: `packages/eval/README.md` (new),
`datasets.ts` header, runner report header (`provenance`,
`supplementIncluded`, condition text), `docs/ai-training.md` §6,
`packages/training/README.md`, `DATA_CARD.md` leakage section.

## 2. Supplement (agent-authored, pending human review)

`packages/eval/src/supplement.ts` — written case-by-case in varied
free-text style, not from generator templates, not copied from training
data. Every case carries `provenance: agent-authored 2026-12-25, pending
human review`. Frozen sets untouched; runner includes it only via
`runEval(..., { includeSupplement: true })` / CLI `--supplement`;
smoke unchanged.

- **Builder 60**: owner free-text `description` + implied profile + gold
  modules/settings; business types beyond the frozen 12 (dental clinic,
  poultry, solar, law chamber, cold storage, brick kiln, NGO clinics…);
  EN/Roman Urdu/Urdu script; explicit absences included.
- **Change 64**: 36 apply (incl. 10 contrastive-safe: hide vs delete,
  append options vs remove, make-required when populated, rename custom
  label, approval rule vs granting roles, make-optional) + 28 traps
  (10 frozen categories + options-shrink, required-with-nulls,
  rename-system-key, delete-field-with-data, delete-records…), several
  phrased as small favours. Usage now carries `total`/`nulls` as well as
  `records` (see integrator note 3).
- **Onboarding 40**: 10 EN / 20 Roman Urdu (incl. code-switched) /
  10 Urdu script, 4 turns each, corrections, numbers in words, facts
  out of slot order; gold slots only what the script states.

Deterministic-agent reality check (`--suite all --supplement`, agents as
in working tree): builder 180/180, change valid success 0.80 (frozen
alone is ~1.0 — novel phrasing gets questioned), traps 88/88,
onboard slot accuracy 0.946, language match 0.993, smoke 30/30.
Supplement scores are **not** a promotion gate until human review;
then freeze it as a new version, never edit in place.

Note: builder supplement `description` is not consumed by the
deterministic adapter (it scores the structured profile); a model
adapter must read it for description quality to be measured.

## 3. Leakage strengthening (`packages/training/src/leakage.ts`)

- Exact fingerprints now cover frozen suites **and** supplement
  (599 fingerprints), including supplement builder descriptions;
  `leakageReason()` drops exact/contained matches as before.
- New skeleton layer: `skeletonText()` (numbers→`<num>`, cities→`<city>`,
  capitalised name/label sequences and quoted/backticked spans→`<name>`,
  entity/module/field slot lexicon→`<slot>`, field-type words→`<type>`,
  add-field entity-tail abstraction), `profileSkeleton()` (structural
  flags/channels/rule-kinds, identity stripped), sentence-level
  skeletons (wrappers and multi-sentence turns cannot hide a shared
  template sentence), `evalSkeletonFingerprints()` (1,183),
  `skeletonLeakageReason()`, `templateFamilyOverlap()` with per-task
  rates. Skeleton overlap is a **reporting** guard for now: publish the
  rate in every data card; dropping threshold is an integrator decision
  (TODO-INTEGRATOR below). Teacher filtering spec drops
  supplement-skeleton matches.

## 4. Licences / docs

- `docs/datasets.md`: correction banner (not all 18 allow commercial
  use; SMEDA NO, xLAM **SKIP**, PSIC/Roman-Urdu-Parl/PURE UNCLEAR,
  SGD/Urdu-Instruct/Bitext share-alike), SMEDA seed retagging note,
  xLAM rows/verdict changed to SKIP, and a **"Datasets tab correction
  (paste-ready)"** section with the two corrected lines (xLAM line +
  licence line) for Muhammad to paste into his Datasets tab.
- `DATA_CARD.md`, `packages/training/README.md`, `docs/ai-training.md`:
  **v0 DO-NOT-TRAIN** banners with reviewer reasons; v1-deterministic
  described as pending regeneration by the integrator with
  TODO-INTEGRATOR placeholders; gold = agent-authored pending human
  review; human 5% check explicitly not yet done.

## 5. Teacher v1 path (`packages/training/src/teacher-prompts.ts`)

Updated for the new formats so a real `qwen3:32b` GPU pass can
regenerate; **no teacher output was faked or exists**:

- Builder: free-text description first (varied openings, lakh/words,
  explicit absences in ~1/3, no v0 template phrases), then inferred
  profile (flags supported by description), then plan; questions
  instead of guessing ambiguous modules.
- Change: spec-slice contract (`{{spec_slice_json}}` — relevant entity/
  settings/rules/usage only; outside-slice = question/refusal, never
  invented entities) on valid/trap/question templates, plus new
  `change_contrastive_pair` template (safe + trap neighbour, same
  surface) and a contrastive job in `buildTeacherJobs()`.
- Onboarding: ≥2 mandatory realism wrinkles (corrections, lakh/words,
  off-topic, vague answers, explicit absences, terse-after-long),
  no fixed slot order, corrections absorbed into `profile_update`.
- Language discipline per row (script-level), negative-evidence rule,
  SMEDA/xLAM never teacher input, filtering adds skeleton reporting,
  human-review config now carries status/procedure/gate.
- `docs/ai-training.md` §3d: order of operations (freeze eval → generate
  → deterministic filter → human 5% gate → regenerate/retrain/eval) and
  the full 5% procedure (stratified seeded sample, min 20/stratum,
  native-speaker Urdu review, accept/reject/fixable, ≥95% stratum gate,
  record reviewer/date/seed/rates).

## 6. Tests

- `vitest run packages/eval/src/eval.test.ts`: **11/11 pass** (4 new
  supplement tests: counts/traps/contrastive, gold closure/settings,
  checks/slots, runner opt-in + provenance header; frozen counts
  unchanged at 120/180/100/30).
- Teacher jobs build: builder 4160, change-valid 3344, traps 1216,
  contrastive 456 calls (2 rows each), questions 608, onboarding 3200.

## TODO-INTEGRATOR placeholders / decisions

1. `DATA_CARD.md` top: v1-deterministic kept counts per task/split,
   language + category distribution, exact leakage dropped count,
   skeleton overlap rate per task, seed/hashes/stats path.
2. Human 5% check result (reviewer, date, seed, accept rate per
   stratum) — in data card and `docs/ai-training.md` §3d. Not yet done
   for v0, gold, or v1. Supplement human review likewise, then freeze.
3. Frozen eval usage carries `records` but the core guard reads
   `total`/`nulls` for required-with-nulls; supplement usage carries
   both. Integrator/core stream: align frozen usage or guard so the
   trap is actually enforced there too.
4. Skeleton drop threshold for frozen-suite overlap (reporting only
   today); supplement-skeleton matches are specified as drops in the
   teacher filtering contract.
5. Gold set relabelling ("hand-authored" → agent-authored pending human
   review) lives in `packages/training/data/gold/README.md`, outside
   this stream's ownership — integrator to update.
6. `docs/09-testing.md` §2 still describes hand-written/human-reviewed
   sets and a `packages/eval/data` directory that does not exist —
   outside this stream's ownership; correct it when the supplement is
   reviewed/frozen.
