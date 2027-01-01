# TRAINING_AGENT.md — train Tectonic's two models, end to end

You are an autonomous agent. Your job: fine-tune **tectonic-builder:v1** (Qwen3-14B, builder + change tasks) and **tectonic-onboard:v1** (Gemma 4 E4B, onboarding chat) on dataset **v3.1**, export both to Ollama, prove they work the way the app calls them, and hand a clean report to a human. Read this whole file before running anything.

Work gate by gate. **Each gate prints `PASS` or `FAIL`. Never start the next gate after a `FAIL`.** Apply at most the one allowed fix listed for that gate. If it fails again, stop and write the handoff report (§9).

---

## 0. Hard rules (breaking any of these ruins the project)

1. **Train only on** `sft/builder-model-{train,val}.jsonl` and `sft/onboard-model-{train,val}.jsonl` from `tectonic-datasets-v3.1` (`stats.json` → `dataset_hash = 1d30b498…dc0d`). Never touch `auxiliary-excluded/`, `reference/`, v0–v3 files, the frozen eval suites, the eval supplement, or any hand-written eval cases.
2. **Never edit, filter, regenerate or "clean" data.** If a data problem shows up, stop and report it. Data changes happen in the pipeline (`npm run train:data`) and get a new version number.
3. **Never change the hyperparameters** in `config/*.json`, except for the allowed fixes in §8. Log every change in `RUNLOG.md`.
4. **Never upload** adapters, GGUFs or data to a public Hugging Face repo or any public place. Keep the HF token in an env var. Never commit it, never print it.
5. **Never switch the app** to the new models: no changes to `MODEL_BUILDER`, `MODEL_ONBOARDING` or `.env`. A human does that after reading your report.
6. **Every number you produce is a generator-copy metric** (validation loss, sanity scores, Ollama check). It shows how well the model imitates the synthetic generator. Write that label next to every number in your report. Never call any of them accuracy, a result or an improvement for the thesis.
7. **Respect the budget.** Set a spending cap in the GPU provider's billing **before** launching. Shut instances down when a gate finishes, and never leave a GPU idle.

---

## 1. What you have

```
tectonic-training-pack/
  TRAINING_AGENT.md        this file
  config/builder.json      Qwen3-14B settings + gate thresholds
  config/onboard.json      Gemma 4 E4B settings + gate thresholds
  scripts/common.py        rendering, loss masking, scoring (CPU-safe, shared by every step)
  scripts/00_preflight.py  G0  data + template + length checks (CPU)
  scripts/10_train.py      G1 smoke / G2 full training (GPU)
  scripts/20_sanity.py     G2b behaviour on validation, fine-tuned vs base (GPU)
  scripts/30_export.py     G3a GGUF + Ollama Modelfile
  scripts/40_ollama_check.py G3b serve-time parity + latency through Ollama
  schemas/                 output schemas used for checking (business_name optional, BuilderOutput added)
  requirements.txt
```

The repo may already have `packages/training/notebooks/*` and `scripts/modal_train.py`. **Use this pack as the reference.** If you use the repo's notebook instead, it must do the same four things, or the run is invalid:
- the same loss masking (assistant tokens only, from `common.tokenize_with_labels`)
- thinking off, with Qwen3's empty `<think></think>` block on the trained turn
- the same chat templates
- the same gates

Place the pack at `packages/training/runbook/` in the repo.

Facts already verified (26 Dec 2026, with the real tokenizers and the v3.1 files):

| Check | builder model | onboard model |
| --- | --- | --- |
| Rows (train / val) | 5,161 / 582 | 1,737 / 196 |
| External rows in train | 669 (13%) | 215 (12.4%) |
| Longest row (tokens) | 1,886 | 1,998 |
| Share of tokens that carry loss | 20% | 53% |
| Preflight (G0) | PASS | PASS |

Chat-template facts the scripts rely on:
- **Qwen3** (`unsloth/Qwen3-14B`, `enable_thinking=False`):
  - Earlier assistant turns render without a think block.
  - The final assistant turn, and the generation prompt, get `<think>\n\n</think>\n\n`.
  - End of turn is `<|im_end|>`.
  - We train loss on the **final assistant turn only** (`loss_on: last_assistant`), so each trained answer looks exactly like what the model produces at inference.
- **Gemma 4** (`unsloth/gemma-4-E4B-it`):
  - Turns are `<|turn>user\n … <turn|>` and `<|turn>model\n … <turn|>`.
  - End of turn is `<turn|>`.
  - The chat starts with `<bos>`. We tokenize with `add_special_tokens=False` so the `<bos>` isn't doubled.
  - We train loss on **every model turn** (`loss_on: all_assistant`).
- **Gemma 4 E4B losses look huge.** Unsloth notes that losses around 13–15 are normal for the small multimodal Gemma 4 models. Judge training only by **relative** drops, which is what the gates do.

---

## 2. Hardware and cost

| Model | VRAM needed (4-bit QLoRA, seq 2,560) | Good GPUs | Rough time, full run* |
| --- | --- | --- | --- |
| Qwen3-14B | ~16–22 GB | A100 40/80 GB, L40S, RTX 4090/A6000, L4 (slow) | A100: ~1–2 h · L4: ~3–5 h · T4: 8 h+ |
| Gemma 4 E4B | ~10 GB (Unsloth figure for E4B QLoRA) | L4, T4, anything ≥ 16 GB | L4: < 1 h · T4: 1–2 h |

\*Estimates (~8M training tokens for builder, ~4M for onboard), not measured. Record real times in `RUNLOG.md`.

- T4 and V100 have no bf16 support. The script switches to fp16 automatically. That's fine, just slower.
- Do G0 and G3b (Ollama) on any machine. Do G1, G2, G2b and G3a on the GPU.
- **Order:** builder first (bigger, riskier), then onboard. They're independent, so with two GPUs you can run both at once.

---

## 3. Setup (GPU box)

```bash
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
pip freeze > runs/pip-freeze.txt                        # record exact versions
export TECTONIC_DATA=/data/tectonic-datasets-v3.1        # the unzipped bundle (folder with stats.json)
export HF_TOKEN=...                                      # only if a model download asks for it; never print it
nvidia-smi                                               # record GPU name + VRAM in RUNLOG.md
cd scripts
```

Copy `RUNLOG.md` from §9 into the pack root and keep filling it in as you go.

---

## 4. G0 — Preflight (CPU, ~5 min per model)

```bash
python 00_preflight.py builder
python 00_preflight.py onboard
```

**PASS requires all of these:**
- `stats.json` hash matches the config.
- Row counts match.
- 0 rows from excluded sources.
- No train/val overlap.
- Every row renders with the real chat template, and every row has loss tokens.
- No row is longer than `max_seq_length` (2,560).
- All core labels are valid JSON that pass their schema.
- For Qwen3: the loss text starts with the empty think block.

Preflight also writes `runs/<model>/data_lock.json`, the sha256 of the exact train and val files. Every later script refuses to run if those files change.

**Read the printed sample yourself.** Under "tokens that carry loss" you must see only assistant JSON (plus the empty think block for Qwen3), with no system prompt and no user text. If anything else carries loss, it's a FAIL even if the script says PASS.

On FAIL: no fix is allowed. Report it.

---

## 5. G1 — Smoke run (GPU, ~5–15 min per model)

```bash
python 10_train.py builder --smoke
python 10_train.py onboard --smoke
```

The smoke run is 50 steps on 200 shuffled rows, evaluated on 60 core validation rows, then 5 sample generations.

**PASS requires:**
- train loss drops ≥ 30%
- eval loss goes down
- at least 4 of the 5 samples are valid JSON

Also check by eye that the samples are in the right shape:
- builder: `{"profile":…,"plan":…}`, or a ChangeResponse for change rows
- onboard: `{"reply","language","profile_update","missing_slots","done"}`

Write `peak_vram_gb` and minutes into `RUNLOG.md`, and use them to estimate the full run time and cost before you start it.

**Allowed fix (once):**
- Out of memory → `per_device_batch` 2→1 and `grad_accum` 8→16 (the effective batch stays 16).
- NaN loss → `lr` 2e-4→1e-4.

---

## 6. G2 — Full training (GPU)

```bash
python 10_train.py builder
python 10_train.py onboard
```

- **Builder:** 2 epochs ≈ 645 optimizer steps, evaluated every 50.
- **Onboard:** 2 epochs ≈ 218 steps, evaluated every 25.
- The best checkpoint by eval loss is kept and saved to `runs/<model>/full/adapter`.
- The run stops itself on NaN, or if eval loss rises 3 evaluations in a row. Nothing is lost when that happens, because the best checkpoint is kept.

**PASS requires:** eval loss drops ≥ 30% from before training, and all 5 samples are valid JSON.

**Allowed fix (once):** if eval loss starts rising after epoch 1 (overfitting), rerun with `epochs: 1`.

### G2b — Behaviour check: fine-tuned vs base

```bash
python 20_sanity.py builder --base      # base Qwen3-14B, same prompts
python 20_sanity.py builder             # fine-tuned adapter, gates applied
python 20_sanity.py onboard --base
python 20_sanity.py onboard
```

The check generates greedily for every core validation case. Onboarding dialogues contribute one random turn each, so mid-conversation behaviour is tested too.

Gates (from `config/*.json`):

| Model | Gate |
| --- | --- |
| builder | JSON valid ≥ 99% · schema valid ≥ 98% · change kind match ≥ 90% · trap requests not patched ≥ 97% · builder module F1 ≥ 0.85 · schema validity not below base |
| onboard | JSON valid ≥ 99% · schema valid ≥ 98% · reply language match ≥ 97% · `done` match ≥ 90% · schema validity not below base |

Read `failures_sample` in `runs/<model>/sanity.json` and describe the patterns in plain words in `RUNLOG.md`, for example "refuses 3 of 10 contrastive remove-column requests" or "answers Roman Urdu in English when the user mixes English".

On FAIL: no fix is allowed, because tuning to pass the gate would be overfitting to the generator. Report it with the failure patterns.

---

## 7. G3 — Export and serve through Ollama

### G3a — GGUF + Modelfile

```bash
python 30_export.py builder      # writes runs/builder/gguf/*.gguf (q4_k_m) + export.json
python 30_export.py onboard
```

Copy `runs/<model>/` to the machine that runs Ollama. Then:

```bash
ollama show qwen3:14b  --modelfile > runs/builder/base.Modelfile
ollama show gemma4:e4b --modelfile > runs/onboard/base.Modelfile
python 30_export.py builder --modelfile-only     # FROM → our gguf; keeps the base TEMPLATE; adds stop tokens
python 30_export.py onboard --modelfile-only
ollama create tectonic-builder:v1 -f runs/builder/Modelfile
ollama create tectonic-onboard:v1 -f runs/onboard/Modelfile
```

Why keep the base Modelfile's TEMPLATE: Ollama builds prompts with its own Go template, not the Jinja template we trained with. The base model's template is the closest match, and G3b proves whether it's close enough.

### G3b — Parity and latency

```bash
OLLAMA_URL=http://localhost:11434 python 40_ollama_check.py builder
OLLAMA_URL=http://localhost:11434 python 40_ollama_check.py onboard
```

This makes the same call as the app: `/api/chat` with `format=<schema>`, `think:false`, `stream:false`.

**PASS requires:**
- Every score is within 3 points of the G2b adapter run. That proves the template and stop tokens match.
- p95 latency is ≤ 8 s for builder and ≤ 3 s for onboarding. Measure on the GPU the app will use, and write down which one.

**Allowed fix (once):** if parity fails, compare `ollama show tectonic-onboard:v1 --template` with the rendered sample from G0. Gemma 4's generation prompt may add an empty thought-channel block (`<|channel>thought\n<channel|>`) that we didn't train with. If so, edit the TEMPLATE in `runs/<model>/Modelfile` so the model turn starts exactly as in training. Then `ollama create` again and rerun the check. Record the diff in `RUNLOG.md`.

If latency fails but parity passes, it's not a model fault. Report the GPU and the numbers; the human decides about hardware or a smaller quant.

---

## 8. Troubleshooting

| Symptom | Cause | What to do |
| --- | --- | --- |
| CUDA out of memory | batch too big | Batch 1, grad accum 16 (allowed fix). Close other processes. |
| Loss NaN / inf | learning rate, or fp16 overflow | lr 1e-4 (allowed fix). On T4, also check fp16 is being used. |
| Gemma eval loss ~10–15 | normal for small Gemma 4 | Judge by relative drop only. |
| Outputs start with `<think>` text or reasoning | thinking left on | Check `enable_thinking=False` and `think:false`. Qwen3 builder prompts also contain `/no_think`. |
| Outputs never stop / repeat | wrong stop token | Builder `<|im_end|>`, onboard `<turn|>`. Check the Modelfile has `PARAMETER stop`. |
| Valid in G2b, invalid through Ollama | template mismatch | §7 allowed fix. |
| JSON valid but wrong schema | format not passed, or schema not inlined | 40_ollama_check passes inlined schemas. The app's gateway must do the same. |
| Download 401/403 | gated repo or token | Use the `unsloth/` repos in the config; set `HF_TOKEN`. |
| `data_lock` mismatch | data files changed | Stop. Report. Never relock silently. |

Anything not in this table: stop and report. Don't improvise fixes that change data, prompts or gates.

---

## 9. Logging and handoff

Keep `RUNLOG.md` in the pack root:

```markdown
# RUNLOG — Tectonic training v1 (dataset v3.1, hash 1d30b498…dc0d)
## Environment
GPU: …  VRAM: …  Driver/CUDA: …  Provider + cost cap: …  pip freeze: runs/pip-freeze.txt
## Gates
| gate | model | verdict | key numbers (generator-copy) | minutes | cost | report file |
## Changes from config (allowed fixes only)
| when | what | why |
## Failure patterns seen (plain words)
## Open questions for the human
```

At the end, or at the first gate you can't pass, send the human **one message**:

1. Verdict per model: how far each got (e.g. "builder passed G0–G3b; onboard failed G3b parity").
2. A table of gate numbers, each labelled "generator-copy metric".
3. Every config change you made and why.
4. The top 3 failure patterns, with two example IDs each.
5. Artifacts: adapter paths, GGUF paths and sizes, Ollama tags, report JSONs.
6. Next steps for the human:
   - read `runs/*/sanity.json` failures
   - run the hand-written eval (`eval-human-kit.md`) and the B0/B1/P1/P2 comparison
   - only then switch `MODEL_BUILDER=tectonic-builder:v1` and `MODEL_ONBOARDING=tectonic-onboard:v1`

Do not claim the models are "better", "accurate" or "ready for the thesis". Your job ends at "passes the generator-copy gates and serves correctly through Ollama".
