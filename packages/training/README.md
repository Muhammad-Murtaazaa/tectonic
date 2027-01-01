# @tectonic/training

Synthetic SFT data pipeline + fine-tuning scripts for Tectonic's two models:
`tectonic-builder:v1` (Qwen3-14B; builder + change tasks) and `tectonic-onboard:v1`
(Gemma E4B; onboarding dialogues in EN / Urdu script / Roman Urdu).
Method: 4-bit QLoRA (Unsloth), rank 16, α 16, 2 epochs, lr 2e-4, max seq 4096,
export GGUF Q4_K_M for Ollama. Background: `docs/06-ai-agents.md` §8.
**Step-by-step runbook (accounts, run order, eval gate): [`docs/ai-training.md`](../../docs/ai-training.md).**
Training has not been run yet (no GPU in the VM); the app runs on its deterministic
fallback until a trained model passes eval and the env vars are switched.

> **⛔ Dataset v0 is DO-NOT-TRAIN (2026-12-25 review).** The frozen eval
> suites are template-generated from the same template families as the
> v0 generators (skeleton overlap: builder 2.1%, change 3.7%, onboarding
> 50.2%, despite 0 exact overlap), no teacher/human review has touched
> v0, the gold set is agent-authored pending human review, the human 5%
> check has not been done, and v0 input formats are superseded
> (free-text builder, spec-slice change, contrastive pairs, realistic
> onboarding). **v3-deterministic is superseded by v3.1-deterministic** (seed
> `tectonic-train-v3` unchanged, bundle `tectonic-datasets-v3.1.zip`): the pipeline
> (`src/pipeline.ts`) now emits v3.1 — core synthetic plus a train-ready
> external auxiliary allowlist shuffled into the model mixes (builder:
> function-calling 319 + Donut invoices 150 + CORD bills 278 grounded;
> onboard: MASSIVE Urdu 80 + Aya Urdu 100 + Tatoeba en-ur 60; aux split
> 90/10 per file; function mix 319 = 6.4% of core builder+change 5,000, the
> single function number — When2Call + 81 no-call rows excluded). `data/auxiliary-excluded/`
> and `data/reference/` never train and are not in the bundle/hash.
> On-disk `data/sft/` + `DATA_CARD.md` are v3.1 (regenerated with
> `npm run train:data`); re-run the 5% review sample
> (`data/REVIEW_SAMPLE_5PCT.md`, full untruncated labels) and
> `src/token-report.ts` on the v3.1 mixes before training. Gold + supplement are
> agent-authored pending human review; scores are generator-copy metrics
> until human eval (`docs/eval-human-kit.md`). No teacher pass yet.
> See `data/DATA_CARD.md`.

## Commands

```bash
npm run train:data        # regenerate v3-deterministic dataset -> data/sft/*.jsonl (bundle tectonic-datasets-v3.zip)
npm run eval -- --suite all   # frozen eval sets; promotion gate, see docs/09-testing.md
```

Training itself runs on an external GPU (Kaggle / Modal / Colab / Lightning), not here:
open `notebooks/kaggle-train.ipynb` (or `colab-train.ipynb`), attach the `data/sft/`
files as a dataset, run onboarding first, then builder. On Modal, run
`scripts/modal_train.py` — set a budget cap in Modal billing before any run.
After training: `scripts/export_gguf.py`, download adapter + GGUF, then
`ollama create tectonic-builder:v1 -f scripts/Modelfile.builder` (likewise
`tectonic-onboard:v1` / `Modelfile.onboard`) and set `MODEL_BUILDER`,
`MODEL_ONBOARDING`, `OLLAMA_URL`. Full order and troubleshooting: `docs/ai-training.md`.

## Layout

```
src/
  types.ts        TrainExample contract, Task/Language, the 10 trap categories
  prompts.ts      system prompts shared with the agents (train/serve parity)
  prng.ts         seeded PRNG; seed in types.ts (DEFAULT_TRAIN_SEED = 'tectonic-train-v3'), version in pipeline.ts (v3-deterministic)
  ...             generators per task + pipeline (validate, dedupe, leakage, split, export)
data/
  sft/builder-model-{train,val}.jsonl    TRAIN-READY builder mix: core builder+change + function/Donut/CORD aux
  sft/onboard-model-{train,val}.jsonl    TRAIN-READY onboard mix: core onboarding + MASSIVE/Aya/Tatoeba aux
  auxiliary/                             train-ready external allowlist only (joins mixes + hash)
  auxiliary-excluded/ + reference/       excluded/reference slices — never train, not in bundle/hash
  DATA_CARD.md    dataset contents, counts, coverage  <- source of truth for counts
  stats.json      same counts, machine-readable
scripts/
  train_builder.py / train_onboard.py    Unsloth QLoRA training entry points
  export_gguf.py                        merge adapter, convert to GGUF Q4_K_M
  eval_model.py                         quick model-side checks
  modal_train.py                        Modal (A100) training entry point
  Modelfile.builder / Modelfile.onboard Ollama model definitions
  requirements.txt                      Python deps for the scripts/notebooks
notebooks/
  kaggle-train.ipynb / colab-train.ipynb
```

Final dataset counts live in [`data/DATA_CARD.md`](data/DATA_CARD.md) and
`data/stats.json` — not in this README. Targets: ≥ 2,000 builder+change examples,
≥ 1,000 onboarding dialogues (≥ 30% Urdu scripts), all 10 trap categories covered.

## How the pipeline works

- **Generators** (one per task: builder, change, onboarding) each emit
  `TrainExample[]` (`src/types.ts`): chat `messages` whose assistant content is a JSON
  string matching the task schema, plus `raw` input/output and provenance for
  validation. Change examples carry `expect` (`apply` / `question` / `reject`), the
  module, the spec, and field-usage facts; onboarding examples carry the final merged
  profile. Generation is seeded and deterministic — same seed, same dataset.
- **Validators** filter before anything is written: schema validation of every output,
  plus the app's own rule guard and dry run for change patches (a patch example is
  kept only if SafeApply would accept it; trap examples only if it would reject).
  Generators report `attempted` and per-reason `dropped` counts so silent data loss
  is visible in the data card.
- **Leakage check:** every surviving example is checked against the eval sets
  (frozen template-generated suites: builder 120, change 120 + 60 traps, onboard
  100; plus the agent-authored supplement: 60/64/40, pending human review).
  Exact overlaps are dropped — eval data is never trained on. Exact zero is
  not enough: `templateFamilyOverlap()` in `src/leakage.ts` also reports
  template-family (skeleton) overlap, which must be published in the data
  card. The frozen suites are **not** hand-written or human-reviewed.
- **Auxiliary (v3):** only the allowlisted files in `data/auxiliary/` join the
  mixes (see banner for counts). Aux rows are validated (`src/aux-validate.ts`),
  excluded-source-checked (taskmaster/banking/clinc/UCI/When2Call/World Bank/
  Online Retail rows are dropped wherever they appear), deduped against core,
  eval-leakage-checked, split 90/10 per file (stratified, seeded) and shuffled
  into the core rows; they keep source/licence `meta` in the mix files.
  CORD is optional and must be grounded (bill text, not image refs).
  Function-calling slice carries an OpenAI-generated-content licence risk
  (Apache-2.0 metadata does not clear OpenAI output terms) — capped,
  source-tagged, removable; see the data card.
- **Split & export:** de-duplicated examples are split train/val per model and written
  as JSONL chat rows under `data/sft/`, with `DATA_CARD.md` + `stats.json` describing
  exactly what was produced (core counts, mix counts/ratios, excluded table).

Promotion rule: a trained model replaces the current one only if
`npm run eval -- --suite all` beats it on **every** metric in `docs/09-testing.md`
(module F1 ≥ 0.90, valid change ≥ 95%, traps 60/60, language match ≥ 98%, latency
targets, …). Otherwise the deterministic fallback stays.
