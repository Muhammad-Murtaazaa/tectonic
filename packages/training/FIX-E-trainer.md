# FIX-E — Trainer: completion-only loss, drop-overlength, token measurement

Scope owned and changed: `scripts/*` (train_common, train_builder,
train_onboard, modal_train, requirements, Modelfile.onboard), `notebooks/*`,
new `src/token-report.ts`, this report. No deploy/push/commit. `docs/` and
other `src/` untouched (integrator notes at the end).

## Before numbers (dataset v0, real tokenizers, 2026-12-25)

Measured with the new `src/token-report.ts` using the actual
`Qwen/Qwen3-14B` tokenizer (builder/change) and `google/gemma-4-E4B-it`
tokenizer (onboarding), rows rendered through each model's chat template.
"Answer %" = assistant content tokens / total row tokens; "completion %" =
tokens that carry loss under the new trainer (answer + end-of-turn token,
plus Qwen's empty `<think>` scaffold).

| file [task] | rows | mean | p50 | p95 | p99 | max | >2048 | >4096 | completion % | answer % |
|---|---|---|---|---|---|---|---|---|---|---|
| builder-model-train [ALL] | 4494 | 2329 | 2787 | 4951 | 5075 | 5191 | 2696 (60.0%) | 563 (12.5%) | 6.9 | 6.7 |
| builder-model-train [builder] | 1798 | 781 | 783 | 887 | 926 | 989 | 0 | 0 | 35.5 | 34.8 |
| builder-model-train [change] | 2696 | 3361 | 2972 | 5008 | 5091 | 5191 | 2696 (100%) | 563 (20.9%) | 2.5 | **2.3** |
| builder-model-val [change] | 304 | 3458 | 3007 | 5021 | 5082 | 5205 | 304 (100%) | 76 (25.0%) | 2.4 | 2.3 |
| builder-train [builder] | 1798 | 781 | 783 | 887 | 926 | 989 | 0 | 0 | 35.5 | 34.8 |
| change-train [change] | 2696 | 3361 | 2972 | 5008 | 5091 | 5191 | 2696 (100%) | 563 (20.9%) | 2.5 | 2.3 |
| onboard-model-train [onboarding] | 1529 | 1587 | 1584 | 1877 | 1980 | 2113 | 6 (0.4%) | 0 | 61.7 | 60.8 |
| onboard-model-val [onboarding] | 171 | 1561 | 1561 | 1839 | 1920 | 1963 | 0 | 0 | 61.1 | 60.3 |

Mean prompt vs completion tokens: change 3277 vs 85; builder 504 vs 278;
onboarding 609 vs 979 (multi-turn, every assistant turn counts). The
reviewer's 2.3% figure is exact. Consequences baked into the trainer:

- Full-sequence loss on change rows would be ~97.5% prompt/spec repetition.
- At `max_seq=4096`, **563/2696 change-train rows (20.9%) do not fit** and
  are now dropped + logged (kept: 3931/4494 builder-model rows; loss tokens
  676,683 of 7,766,407 kept tokens = 8.7%). Dataset v1 must shrink change
  prompts (spec dump) or the team must consciously accept the drop / raise
  max_seq. That decision is the integrator's; the trainer no longer hides it.
- `--max-seq 2048` (old T4 OOM advice) would drop 60% of builder-model rows
  — the trainer now aborts above a 25% drop fraction without
  `--allow-high-drop`. Notebooks updated accordingly.
- Onboarding fits comfortably (max 2113); builder task fits (max 989).

## What changed

### `scripts/train_common.py` (both models)
- **Completion-only loss, implemented here, not delegated.** Rows are
  rendered with the tokenizer's chat template, tokenized, and labels built
  by masking everything outside assistant spans (`mask_completion_labels`:
  span = after response marker → next instruction marker / EOS; end-of-turn
  token inside the span so the model learns to stop; multi-turn onboarding
  gets one span per assistant turn). Pre-masked examples go to the plain HF
  `Trainer` with a padding collator (labels pad to -100). TRL's text
  pipeline and Unsloth's `train_on_responses_only` are no longer in the path,
  so nothing re-tokenizes, packs, or truncates behind our back. Recipe
  otherwise unchanged (QLoRA r16, 2 epochs, lr 2e-4 cosine, warmup 0.03,
  packing off, epoch checkpoint+eval, seed 3407, effective batch 16).
- **Marker probing instead of hardcoded trust.** Candidate marker sets per
  family are probed against text rendered by the loaded tokenizer; no match
  → abort, never a guessed mask. This caught a real bug: the old Gemma
  markers were Gemma-3 style (`<start_of_turn>model`), but Gemma 4 uses
  `<|turn>model\n` … `<turn|>` (verified against
  `google/gemma-4-E4B-it` `chat_template.jinja`). Gemma-3 set kept as a
  probed fallback. Qwen ChatML markers were correct; its template inserts
  an empty `<think>\n\n</think>\n\n` scaffold before the final assistant
  turn — those tokens carry loss deliberately (model must emit scaffold,
  then JSON).
- **Drop-overlength, never truncate.** `--overlength-policy` only accepts
  `drop`. Drops are logged with count, %, per-task kept/dropped, max row
  seen, and example dropped ids. Rows whose response-marker count ≠
  assistant-turn count (template drift / marker text in content) or with no
  loss token are dropped as "unmaskable" and counted separately. Abort if
  total drop fraction > `--max-drop-fraction` (default 0.25) unless
  `--allow-high-drop`; abort if no train rows remain; val-all-dropped warns
  and disables eval.
- **Flags:** `--completion-only/--no-completion-only` (default on; off warns
  loudly, experiment only), `--max-drop-fraction`, `--allow-high-drop`,
  `--group-by-length/--no-group-by-length` (default on, cuts padding),
  `--dry-run-data` (tokenizer-only: markers + kept/dropped + loss share,
  no model load — run first on the platform), `--self-test` (pure masking
  unit checks, no GPU/tokenizer). Assertions: marker tokenizes non-empty,
  every kept row ≤ max_seq, ≥1 loss token, labels align with input_ids.
- TrainingArguments kwargs are signature-filtered with loud warnings (HF
  renames); bf16/fp16 chosen from CUDA capability; gradient checkpointing
  `use_reentrant=False`.

### `src/token-report.ts` (new, standalone, no new deps)
- Downloads `tokenizer.json` once from HF (Qwen/Qwen3-14B,
  google/gemma-4-E4B-it — both ungated for tokenizer files, verified
  2026-12-25; the `unsloth/gemma-4-E4B-it-bnb-4bit` mirror returned 401),
  caches **outside the repo** (`$TMPDIR/tectonic-tokenizers/`, override
  `--tokenizer-dir` / `TECTONIC_TOKENIZER_DIR` / `--qwen-tokenizer` /
  `--gemma-tokenizer`), and runs the BPE merges itself (Qwen byte-level BPE
  with its pre-tokenizer regex; Gemma SentencePiece-style BPE with byte
  fallback; heap-based merge loop + chunk cache). Rows are rendered through
  hand-copied chat templates (incl. Qwen think scaffold, Gemma `<bos>` +
  content trim) — keep in sync with `FAMILY_MARKERS` if a base model changes.
- Reports per file and per task: rows, mean/p50/p95/p99/max total tokens,
  %>2048 and %>4096 (configurable `--max-seq`, repeatable), completion %,
  answer %, mean prompt/completion, total tokens. `--json <path|->` for
  machine use; `--fail-if-over-pct N` exits 2 as a CI gate (checked: v0
  change-train fails a 5% gate at 20.9% > 4096).
- **Offline fallback:** if the download fails (or `--approx`), calibrated
  chars/token (fitted on v0: Qwen latin/JSON 4.05, Arabic script 1.5;
  Gemma 3.4 / 4.2) × 1.15 safety margin, every number labelled APPROXIMATE.
  On v0 it estimates 117–122% of real mean tokens — safe direction for a
  max_seq decision, not a substitute for the real count.
- Runtime on v0 (all 10 files, 13,400 rows): ~27 s including tokenizer load.

### Notebooks + Modal + entrypoints
- Kaggle/Colab: dataset bundle renamed to **`tectonic-datasets-v1.zip`**
  (creation command, upload/Drive paths, unpack glob, Kaggle dataset name),
  completion-only + drop-overlength behaviour documented in the intro, the
  old "`--max-seq 2048` … they get truncated" advice replaced, train cells
  pass `--completion-only` explicitly, and a new section-0 cell runs
  `--self-test` + `--dry-run-data` for both models before any GPU spend.
  Budget/quota guidance unchanged.
- `modal_train.py`: budget guard untouched (dashboard cap + `--budget-usd`
  estimate + required `--max-hours` hard timeout). Now documents dataset v1
  (`tectonic-datasets-v1.zip`), passes `--completion-only` and `--max-seq`
  (new param, default 4096) to the remote trainer, `--allow-high-drop`
  param (default false), and prints the dataset/loss configuration.
- `train_builder.py` / `train_onboard.py`: docstrings state the loss/drop
  behaviour and the v0 measurements; onboard base-model note updated with
  the verified `google/gemma-4-E4B-it` + `<|turn>` markers.
- `Modelfile.onboard`: stop token fixed `<end_of_turn>` (Gemma 3) →
  `<turn|>` (Gemma 4, verified). `requirements.txt`: notes TRL is no longer
  used by the trainer (pin kept for platform compatibility).

## How the integrator runs it after v1 regeneration

```bash
cd packages/training
npx tsx src/token-report.ts                      # all data/sft/*.jsonl
npx tsx src/token-report.ts --json /tmp/tokens-v1.json
npx tsx src/token-report.ts --fail-if-over-pct 5 # gate: exit 2 if >5% over 4096
npx tsx src/token-report.ts data/sft/change-train.jsonl   # single file
```
First run downloads both tokenizers (~43 MB total) to
`$TMPDIR/tectonic-tokenizers/`; nothing is written into the repo. Compare
against the before-table above — the change-task `>4096` % and answer %
are the numbers that must move. Before a GPU run, also:
`python scripts/train_builder.py --self-test` and
`python scripts/train_builder.py --dry-run-data` (same for onboard) on the
training platform.

## Verification done here

- `py_compile` clean on all `scripts/*.py`; both notebooks valid JSON.
- `--self-test` passes (single-turn, multi-turn, overlength drop,
  marker-mismatch refusal, full-sequence flag).
- `encode_rows` exercised on real v0 builder+onboard train files with the
  reference `tokenizers` library standing in for the HF tokenizer:
  builder kept 3931 / dropped 563 overlength / 0 unmaskable, max 5191,
  loss share 8.7% of kept tokens; onboard kept 1529/1529, loss share
  61.7% — exactly matching token-report. Label invariants asserted
  (≤4096, ≥1 loss token, labels ⊆ input_ids ∪ {-100}).
- token-report counts cross-checked against the reference `tokenizers`
  library (0.21.4, installed in /tmp only, not a repo dep) on 100 sampled
  rendered rows (50 builder-model incl. Urdu/Roman Urdu, 50 onboarding):
  **exact match** (119,921 and 80,026 total tokens).
- Qwen3-14B `tokenizer.json` is byte-identical to Qwen3-0.6B's (md5
  `6423133b9cc1a2077b57822c30c211aa`), so either source gives identical counts.
- `tsc --strict` clean on `src/token-report.ts`; `--approx` and
  `--fail-if-over-pct` paths exercised.

## Unverified assumptions / risks

- **No end-to-end GPU run** (dev VM has no GPU, no unsloth/transformers).
  First Kaggle/Colab/Modal run is the real test: Unsloth `FastLanguageModel`
  + HF `Trainer` interplay, `group_by_length` with `length` column,
  `adamw_8bit`, checkpoint resume, and epoch eval are standard but unproven
  here. `--dry-run-data` first; read any signature-filter warnings.
- **Base-model ids still to confirm on HF:** `unsloth/Qwen3-14B-bnb-4bit`
  and `unsloth/gemma-4-E4B-it-bnb-4bit` (the latter 401'd from here;
  `google/gemma-4-E4B-it` exists and its tokenizer is ungated). If the
  Unsloth Gemma id differs, pass `--base-model`.
- Chat-template rendering in token-report is a hand copy of the current
  Qwen3/Gemma-4 templates for our message shapes (system/user/assistant,
  no tools). The trainer itself uses the real template + marker probing, so
  a template change breaks token-report numbers before it breaks training —
  and the trainer aborts on unknown markers rather than guessing.
- Gemma completion-token count in token-report can differ from the trainer
  by the header-newline merge (≤1 token/assistant turn); totals are exact.
- Whether Ollama's GGUF chat template for the exported models matches the
  HF template (think scaffold, `<turn|>` stop) needs a check at export/eval
  time; Modelfile stops were fixed, template itself comes from the GGUF.
- T4 16GB feasibility for Qwen3-14B at seq 4096 remains unproven; the
  drop-abort guard means the old 2048 fallback now needs an explicit
  `--allow-high-drop` decision. Modal A100 is the safer builder path.

## Integrator notes (outside my ownership)

- `docs/ai-training.md` / training README: document completion-only loss,
  drop-overlength + 25% abort guard, `tectonic-datasets-v1.zip`, and
  token-report usage; remove any "rows get truncated at 2048" wording.
- `packages/training/package.json`: consider a `tokens` script
  (`tsx src/token-report.ts`) — not added, `src/` wiring was out of scope.
- Dataset v1 decision needed: shrink change prompts so >4096 ≈ 0, raise
  max_seq (memory/time cost), or accept ~21% change-row drop. Re-run
  token-report after regeneration and record the after-numbers next to the
  before-table above.
- Builder `ur` rows contain ~0% Arabic-script characters in v0 (language
  label vs content mismatch worth a data-side look; onboarding `ur` rows are
  ~13% Arabic script). Not a trainer issue, flagged for the data owners.
