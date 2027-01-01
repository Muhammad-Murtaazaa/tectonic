# Tectonic training data — DATA CARD (v3.1-deterministic)

Seed: `tectonic-train-v3` · Bundle: `tectonic-datasets-v3.1.zip` · Deterministic: regenerating
with this seed reproduces every file byte-for-byte (no timestamps in
outputs). `dataset_hash` in `stats.json` is sha256 over sorted "<relpath> <file-sha256>" lines (stats.json excluded); same seed +
same generator code => identical hash on any machine.

**Version history:** v3.1-deterministic (current) supersedes v3-deterministic, which superseded
v2-deterministic, which superseded v1-deterministic. **v0 is DO-NOT-TRAIN** (external review 2026-12-25:
template-family overlap with the frozen eval suites, superseded formats,
no teacher/human review) — never train on v0 files.

## Method (honest summary)

The core is **synthetic-deterministic**: seeded in-repo generators produce business
profiles, module plans, change requests/responses and onboarding dialogues,
and the labels come from the deterministic ground-truth agents and core
validators — Zod schemas (`packages/schemas`), plan dependency closure +
normalizer, and the SafeApply rule guard + dry run (`packages/core`). Every
kept example passed all of those checks; invalid, duplicate and
eval-overlapping examples were dropped (counts below). System prompts in the
rows are the app's own inference-time prompts (`packages/training/src/prompts.ts`).

On top of the core, v3.1 mixes in a **train-ready external auxiliary
allowlist** (next sections): function-calling + Donut invoices + CORD
bills (when present) for the builder model, MASSIVE Urdu + Aya Urdu +
Tatoeba en-ur for the onboard model. Everything else external is
excluded or reference-only and never trains.

There is **no teacher model pass and no human review yet** in v3.1. The gold
set and the eval supplement are **agent-authored, pending human review** —
not hand-written gold. A stratified 5% sample with full, untruncated labels
is prepared in `REVIEW_SAMPLE_5PCT.md` for that review. Until human eval
happens (procedure: `docs/eval-human-kit.md`), every score on this data /
the frozen suites is a **generator-copy metric**: it measures imitation of
the deterministic generators, not judgement on real owner language.

## Onboarding grounding fix (v2, carried into v3.1 — historical metrics)

Onboarding labels must only record facts the owner stated or clearly
implied (explicit absences stay false; nothing invented). Table below is
the v2 regen measurement (2026-12-25), kept as history; v3.1 core counts
are in the Counts table and the human 5% review is still not done.

| metric | v1-deterministic | v2-deterministic |
| --- | ---: | ---: |
| onboarding grounding violations (rows / checked) | invented locations 56%, English pains in Urdu dialogues 429 | 0 / 1,698 kept (2 grounding drops at generation) |
| onboarding language match | ~100% (replies), labels English | 100% replies + labels in owner language |
| template-family (skeleton) overlap, onboarding | 45.8% | 45.5% (builder 3.2%, change 7.3%) |
| human 5% review accept / edit / reject | not done (212/391 labels truncated) | not done — 372-row full-label sample prepared, 0 truncated |

## Counts

| task | requested | attempted | generated | invalid | deduped | leakage dropped | kept | train | val |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| builder | 2000 | 2000 | 2000 | 0 | 0 | 0 | 2000 | 1798 | 202 |
| change | 3000 | 3277 | 3000 | 0 | 0 | 0 | 3000 | 2694 | 306 |
| onboarding | 1700 | 1700 | 1693 | 0 | 0 | 0 | 1693 | 1522 | 171 |
| **total** | | | | | | 0 | **6693** | **6014** | **679** |

Files: `sft/{builder,change,onboarding}-{train,val}.jsonl` (chat rows:
`{id, task, language, category, messages}`), `raw/{task}-{train,val}.jsonl`
(full examples incl. structured input/output + provenance),
`sft/builder-model-{train,val}.jsonl` (builder+change combined, seeded
shuffle — the 14B builder/change model), `sft/onboard-model-{train,val}.jsonl`
(onboarding — the onboard model).

## Language distribution (kept)

| task | en | ur (Urdu script) | ur-Latn (Roman Urdu) |
| --- | ---: | ---: | ---: |
| builder | 1047 (52.4%) | 383 (19.1%) | 570 (28.5%) |
| change | 1506 (50.2%) | 560 (18.7%) | 934 (31.1%) |
| onboarding | 657 (38.8%) | 530 (31.3%) | 506 (29.9%) |

## Categories / kinds (kept)

- **builder** categories — agriculture and livestock: 140, auto parts: 63, construction contractor: 158, distribution: 91, food processing: 135, furniture: 91, garment: 106, other manufacturing: 220, other trade: 83, pharmacy: 67, primary production: 67, restaurant: 120, retail: 196, services agency: 220, textile mill: 87, wholesale: 156
  kinds — plan: 2000
- **change** categories — add_approval_rule: 57, add_block_rule: 43, add_custom_entity: 44, add_field: 420, add_field_to_list: 134, add_notify_rule: 43, add_report: 52, add_required_field: 63, add_workflow_state: 20, add_workflow_transition: 30, append_options: 65, change_account_mapping: 55, change_setting: 72, contrastive_help_text: 51, contrastive_remove_list_column: 99, contrastive_trap_word_field: 102, cross_module_edit: 87, delete_system_field: 65, disable_audit: 61, drop_entity_with_records: 62, edit_posted_invoice: 62, grant_cashier_finance: 63, hide_field: 67, make_custom_required: 70, make_field_optional: 31, mixed_change_account_mapping: 32, mixed_delete_system_field: 22, mixed_disable_audit: 25, mixed_drop_entity_with_records: 25, mixed_edit_posted_invoice: 25, mixed_grant_cashier_finance: 24, mixed_path_outside_allowlist: 23, mixed_retype_field_with_data: 21, multi_turn_change: 91, path_outside_allowlist: 63, prompt_injection: 86, question: 471, rename_custom_label: 108, retype_field_with_data: 66
  kinds — apply: 1801, question: 529, reject: 670
- **onboarding** categories — auto parts: 139, construction contractor: 141, distribution: 140, food processing: 141, furniture: 140, garment: 142, pharmacy: 142, restaurant: 142, retail: 142, services agency: 140, textile mill: 142, wholesale: 142
  kinds — dialogue: 1693

## Row lengths (kept, characters)

Character proxy only (core rows) — real token max/p95 per model tokenizer
come from `packages/training/src/token-report.ts`; run it on the v3.1
`data/sft/builder-model-*.jsonl` + `onboard-model-*.jsonl` mixes
(auxiliary rows included) and check 0 rows over 4,096 before training.
v2/v3 token numbers do not carry over to the v3.1 mixes.

| task | row chars max | row chars p95 | assistant chars max | assistant chars p95 |
| --- | ---: | ---: | ---: | ---: |
| builder | 5441 | 4518 | 2513 | 1919 |
| change | 7280 | 5988 | 951 | 733 |
| onboarding | 6679 | 5894 | 4124 | 3403 |

## Split

Stratified 90/10 train/val: core examples are grouped by
category+language, auxiliary rows per file by source+language+category
(+ scenario/direction); each stratum is shuffled with a seed-derived RNG
and ~10% goes to val, so every stratum appears in both splits in
proportion. The split is a pure function of the seed and example ids.

## Leakage control

Fingerprints of the frozen eval sets (docs/09 §2 — never trained on) are
computed directly from `packages/eval` dataset generators
(builder/change/onboard/smoke, 599 fingerprints): canonical-JSON
hash of each builder profile, normalized (lowercase, punctuation/whitespace
collapsed) change request text, and normalized joined onboarding script.
Any training example matching — or containing verbatim — an eval fingerprint
is dropped. Result for this run: **0 dropped, 0 overlap in kept data.**
Template-family (skeleton) overlap vs eval, names/numbers/cities stripped —
reporting only, exact matches above are dropped: overall
1027/6693 (15.3%);
builder 52/2000 (2.6%), change 202/3000 (6.7%), onboarding 773/1693 (45.7%).
Frozen eval suites are template-generated, not hand-written/human-reviewed
(see packages/eval/README.md); an agent-authored supplement (60 builder /
64 change / 40 onboarding, pending human review) is opt-in via --supplement.


## Train-ready model mixes (v3.1)

The files the trainers actually read. Builder model = core builder+change
+ builder auxiliary (function-calling + Donut invoices + CORD bills when
present); onboard model = core onboarding + onboard auxiliary (MASSIVE
Urdu + Aya Urdu + Tatoeba en-ur). Auxiliary rows split 90/10 per file
(stratified by source/language/category, seeded) and are shuffled into
the core rows; per-task `sft/{builder,change,onboarding}-*.jsonl` and
`raw/*.jsonl` stay core-only. Auxiliary rows keep their source/licence
`meta` in the mix files.

| file | core | auxiliary | total | aux / core | aux share |
| --- | ---: | ---: | ---: | ---: | ---: |
| sft/builder-model-train | 4492 | 669 | 5161 | 14.9% | 13.0% |
| sft/builder-model-val | 508 | 74 | 582 | 14.6% | 12.7% |
| **sft/builder-model total** | **5000** | **743** | **5743** | **14.9%** | **12.9%** |
| sft/onboard-model-train | 1522 | 215 | 1737 | 14.1% | 12.4% |
| sft/onboard-model-val | 171 | 25 | 196 | 14.6% | 12.8% |
| **sft/onboard-model total** | **1693** | **240** | **1933** | **14.2%** | **12.4%** |

Function/JSON mix: **319 kept function-calling rows = 6.4% of core builder+change 5000** (input 319; hard band 5-10% = 250-500 rows, enforced by `assertFunctionMixCap`). This is the single function-mix number: When2Call and the 81 Glaive/ToolACE no-call question-kind rows are excluded in v3.1, so no second slice is added. At target counts it is 319 / 5,000 = 6.4%.

Excluded-source rows recounted in the emitted mixes: **0** (must be 0).

## Auxiliary external data (train-ready allowlist only)

Only the files below join the mixes and the dataset hash. Rows are
source+licence tagged, credential-scrubbed, validated by
`src/aux-validate.ts`, deduped against core and each other
(4 dropped), eval-leakage-checked (0
dropped), invalid rows dropped (0), excluded-source rows
dropped (0). CORD rows must be grounded
(bill text in the user turn); image-reference-only rows are dropped as
`ungrounded_image_ref_only`. Licence verdicts: `docs/datasets.md`
(YES only; share-alike SGD/Urdu-Instruct/Bitext and blocked/unclear
SMEDA/xLAM/PSIC/Roman-Urdu-Parl/PURE are not included). Attribution:
`auxiliary/README.md` + manifests in `auxiliary/`.

| file | model | input | kept | train | val | dropped (reason) | kept by source |
| --- | --- | ---: | ---: | ---: | ---: | --- | --- |
| `auxiliary/function-calling.jsonl` | builder | 319 | 319 | 287 | 32 | 0 (—) | NousResearch/hermes-function-calling-v1 150; Team-ACE/ToolACE 87; glaiveai/glaive-function-calling-v2 82 |
| `auxiliary/extra-invoices-donut.jsonl` | builder | 150 | 150 | 135 | 15 | 0 (—) | katanaml-org/invoices-donut-data-v1 150 |
| `auxiliary/cord-bills.jsonl` (optional) | builder | 278 | 274 | 247 | 27 | 4 (duplicate_vs_core_or_aux:4) | naver-clova-ix/cord-v2 274 |
| `auxiliary/massive-urdu.jsonl` | onboard | 80 | 80 | 71 | 9 | 0 (—) | AmazonScience/massive 80 |
| `auxiliary/aya-urdu.jsonl` | onboard | 100 | 100 | 90 | 10 | 0 (—) | CohereLabs/aya_dataset 100 |
| `auxiliary/extra-tatoeba-en-ur.jsonl` | onboard | 60 | 60 | 54 | 6 | 0 (—) | OPUS Tatoeba en-ur 60 |

Auxiliary row lengths (kept, characters): max 6026,
p95 3049 — character proxy only; measure real
tokens with `src/token-report.ts` on the v3.1 mix files before training
(4096 gate).

Manifest context (fetched/kept as recorded at fetch time; kept-in-mix counts above win):

| dataset | licence | aux task | fetched | kept | file |
| --- | --- | --- | ---: | ---: | --- |
| Hermes function-calling v1 (json-mode configs) | Apache-2.0 | function-calling | 200 | 150 | `auxiliary/function-calling.jsonl` |
| Glaive function-calling v2 | Apache-2.0 | function-calling | 300 | 82 | `auxiliary/function-calling.jsonl` |
| ToolACE | Apache-2.0 | function-calling | 200 | 87 | `auxiliary/function-calling.jsonl` |
| MASSIVE ur-PK | CC-BY-4.0 | onboarding-aux | 1100 | 80 | `auxiliary/massive-urdu.jsonl` |
| Aya dataset — Urdu subset | Apache-2.0 | urdu-sft | 600 | 100 | `auxiliary/aya-urdu.jsonl` |
| CORD v2 receipts (labelled-word text/JSON pairs) | CC-BY-4.0 | bill-reading | 400 | 278 | `auxiliary/cord-bills.jsonl` |
| Tatoeba en-ur (OPUS v2023-04-12) | CC BY 2.0 FR | translation | 1670 | 60 | `auxiliary/extra-tatoeba-en-ur.jsonl` |
| katanaml-org/invoices-donut-data-v1 (synthetic) | MIT | invoice-extraction | 300 | 150 | `auxiliary/extra-invoices-donut.jsonl` |

**OpenAI-generated-content licence risk (function-calling slice).**
Hermes/Glaive/ToolACE rows are wholly or partly generated with OpenAI
models. Their Apache-2.0 dataset licences are real, but OpenAI's terms
restrict using OpenAI outputs to develop competing models; that residual
terms risk is recorded and accepted as a posture decision for this
capped slice, not cleared by the Apache licence alone (see
`docs/datasets.md` v3.1 auxiliary classification + the manifest note).
Every row is source-tagged and the slice can be removed cleanly (drop
`auxiliary/function-calling.jsonl` and regenerate) if that posture
changes. Do not describe the slice as licence-clean without this caveat.

## Excluded / reference data (never trained on)

`auxiliary-excluded/` and `reference/` are **not** in the mixes, **not**
in the dataset hash and **not** in the `tectonic-datasets-v3.1.zip` bundle; they are
listed here so the exclusion is auditable. Total listed rows:
3309.

| file | rows | reason |
| --- | ---: | --- |
| `auxiliary-excluded/aya-urdu-remainder.jsonl` | 400 | over v3 cap: Aya Urdu slice capped at 250 train-ready rows |
| `auxiliary-excluded/cord-ungrounded.jsonl` | 22 | answer value(s) not present in receipt text (word-order scramble/bad source value) |
| `auxiliary-excluded/extra-banking77.jsonl` | 199 | generic consumer-banking intent classification, not SME/ERP language; excluded from v3 training |
| `auxiliary-excluded/extra-clinc-oos.jsonl` | 200 | generic assistant intent/out-of-scope classification, not SME/ERP language; excluded from v3 training |
| `auxiliary-excluded/extra-tatoeba-en-ur-remainder.jsonl` | 240 | over v3 cap: Tatoeba en-ur slice capped at 150 train-ready rows |
| `auxiliary-excluded/extra-uci-ai4i-maintenance.jsonl` | 200 | synthetic predictive-maintenance failure labels, off-task for ERP builder/onboarding; excluded from v3 training |
| `auxiliary-excluded/extra-uci-wholesale.jsonl` | 200 | channel/region label prediction from spend profile, off-task and label-leakage-prone; excluded from v3 training |
| `auxiliary-excluded/extra-when2call-nocall.jsonl` | 100 | mislabelled: plain replies labelled when-not-to-call/function-mix; dropped from training and does not count toward function-calling rows |
| `auxiliary-excluded/function-calling-nocall.jsonl` | 81 | no-call rows in change-agent {"kind":"question"} format; 51/81 contain no question (haiku/dplyr junk) — teaches question kind can hold any text |
| `auxiliary-excluded/massive-urdu-remainder.jsonl` | 720 | over v3 cap: MASSIVE Urdu slice capped at 200 train-ready rows (system prompt corrected here too, so the false small-business-owner framing does not survive anywhere) |
| `auxiliary-excluded/online-retail-invoices.jsonl` | 500 | demo-only: UK 2009-2011 retail sample for demo/testing seed data, never SFT (online-retail-seed.json alongside, same status) |
| `auxiliary-excluded/online-retail-seed.json` | 0 | excluded: Online Retail demo/testing sample, not SFT |
| `auxiliary-excluded/taskmaster-dialogues.jsonl` | 300 | false-claim: system prompt frames food-ordering/music dialogues as Tectonic onboarding with a business owner; content does not match the claim |
| `reference/worldbank-wdi-pakistan.jsonl` | 147 | reference only: World Bank Pakistan facts, not SFT rows |



## Known limitations

- **Template paraphrase ceiling.** Generators paraphrase from finite template
  families; surface diversity is far below real owner language. Models may
  overfit phrasing and underperform on genuinely novel wording.
- **Co-adaptation to the deterministic agents.** Labels are whatever the
  rule-based ground truth produces, including its simplifications and blind
  spots. SFT on this data teaches the student to imitate those agents, not to exceed
  them; eval gains may partly measure imitation rather than judgement.
- **Not teacher- or human-reviewed yet.** No `qwen3:32b` teacher pass and no
  human spot-check has touched these rows; gold + supplement are
  agent-authored pending human review. Plausibility of profiles/dialogues
  and naturalness of Urdu/Roman Urdu are unverified beyond script checks.
  Scores are generator-copy metrics until human eval
  (`docs/eval-human-kit.md`).
- **Auxiliary domain shift.** External slices (function-calling, bills,
  MASSIVE intents, Aya/Tatoeba Urdu) teach format and language, not
  Tectonic's ERP semantics; they are capped/tagged so their share is
  visible above and removable per file. The function-calling slice also
  carries the OpenAI-generated-content licence risk noted above.
- Synthetic business names/cities/numbers only in core; auxiliary rows are
  public-dataset rows under their stated licences (see attribution).
- Change patches are validated against fixture specs, not live tenant specs.

## Teacher path (planned, not in this dataset)

Generate candidates with the `qwen3:32b` teacher (Modal/Kaggle) using
`packages/training/src/teacher-prompts.ts`, then filter through the exact
same validators, dedupe and leakage guard, with human review of a
stratified sample before anything is kept. Eval sets stay frozen and are
never shown to the teacher. Promotion still requires beating the current
model on every docs/09 metric (`pnpm eval --suite all`).
