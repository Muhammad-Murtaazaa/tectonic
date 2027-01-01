# RUNLOG — Tectonic training v1 (dataset v3.1, hash 1d30b498…dc0d)
## Environment
GPU: none yet (G0 run on CPU in dev VM, 2026-12-26)  VRAM: n/a  Driver/CUDA: n/a  Provider + cost cap: pending Muhammad's GPU account + budget cap  pip freeze: CPU preflight venv only (transformers 5.27.1, tokenizers 0.23.3, Jinja2 3.1.6, jsonschema 4.26.0, referencing 0.37.0; no torch/unsloth)
Data: tectonic-datasets-v3.1.zip unzipped, TECTONIC_DATA set; data_lock.json written per model by G0.
## Gates
| gate | model | verdict | key numbers (generator-copy) | minutes | cost | report file |
| G0 | builder | PASS | rows 5,161/582, max 1,886 tok, p95 1,471, loss share 20.47%, label failures 0, mix builder core 1,798 + change core 2,694 + external 669 (generator-copy) | ~0.5 | 0 | runs/builder/00_preflight.json |
| G0 | onboard | PASS | rows 1,737/196, max 1,998 tok, p95 1,729, loss share 53.45%, label failures 0, mix core 1,522 + external 215 (generator-copy) | ~0.5 | 0 | runs/onboard/00_preflight.json |
Loss-sample eyeball check: builder loss text = empty `<think></think>` block + assistant JSON only; onboard loss text = model-turn JSON + `<turn|>` only. No system/user text carries loss.
## Changes from config (allowed fixes only)
| when | what | why |
| 2026-12-26 | none to config/hyperparameters/data | G0 only; jinja2 installed in CPU venv (unsloth normally pulls it) |
Repo alignment (not config): packages/training scripts/notebooks/modal aligned to this pack — max_seq 2560, warmup 0.05, base-model ids, builder last-assistant loss, thinking off, v3.1 labels. Remaining repo divergences flagged: batch profiles (t4 1x16 / a100 4x4 vs pack 2x8, same effective 16), epoch eval/save vs pack step eval/save + best checkpoint, Gemma FastLanguageModel vs pack FastModel, no G1–G3b gates in repo notebooks/modal. Use this pack for the real run.
## Failure patterns seen (plain words)
None at G0.
## Open questions for the human
- GPU account + spending cap before G1 (builder first: A100 40/80GB or L40S/4090; onboard: L4/T4 ≥16GB).
- 80 hand-written eval cases + supplement review before any score leaves generator-copy status.
- App model switch (MODEL_BUILDER/MODEL_ONBOARDING) is human-only after G3b report.

## G1 smoke — onboard (Colab T4, 2026-12-26)
- Transformers 5.18 API fixes: warmup_ratio -> warmup_steps (same 5%), group_by_length removed. No hyperparameter/data change.
- Gemma float32 forced on T4. Runtime disconnected once at step 20/50, resumed same session.
- 50/50 steps, train loss 1.072 -> 0.2133 (report drop 0.741), eval 0.5262 -> 0.2308 (drop 0.805), samples 5/5 json_valid, verdict PASS, fails [].
- Generator-copy metric only.
