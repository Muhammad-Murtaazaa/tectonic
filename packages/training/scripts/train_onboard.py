"""Train the Tectonic onboarding model: Gemma E4B-class QLoRA (docs/06 section 8).

Data: packages/training/data/sft/onboard-model-{train,val}.jsonl
Dataset v3-deterministic (bundle tectonic-datasets-v3.zip): core onboarding
+ train-ready auxiliary (MASSIVE Urdu 200, Aya Urdu 250, Tatoeba en-ur
150), aux split 90/10 and shuffled in. Aya assistant rows are Urdu prose
(not JSON) by design. Excluded/reference slices never train.
Export target: GGUF Q4_K_M -> Ollama `tectonic-onboard:v1` (MODEL_ONBOARDING).
Train this one FIRST on free tiers: it is far smaller than the 14B builder,
so it proves the whole pipeline (data -> train -> GGUF -> Ollama -> eval)
inside one Kaggle/Colab session before you spend quota on the builder.

Loss is completion-only (every assistant turn; user/system masked) and
rows over --max-seq are dropped + logged, never truncated -- see
train_common.py. Onboarding rows are short (v0 max 2113 Gemma tokens), so
drops should be ~0 at 4096; check with --dry-run-data.

Examples:
  python train_onboard.py --profile t4
  python train_onboard.py --profile a100 --out /vol/runs/onboard-v1
  python train_onboard.py --profile t4 --resume outputs/onboard/checkpoint-123

Base model: the build pack's serving target is the Ollama tag `gemma4:e4b`.
Verified 2026-12-25: google/gemma-4-E4B-it exists on HF and its tokenizer
is ungated; its chat template uses <|turn>user / <|turn>model / <turn|>
(NOT Gemma 3's <start_of_turn>), which train_common probes for at runtime.
The Unsloth 4-bit id below was NOT verifiable (401 from the dev VM) --
CONFIRM it on Hugging Face before running and override with --base-model
if it differs (e.g. the google/ id with load_in_4bit quantizing on load).
"""

from train_common import build_arg_parser, train

# CONFIRM on HF: must be the Gemma release matching Ollama tag gemma4:e4b.
DEFAULT_BASE_MODEL = "unsloth/gemma-4-E4B-it-unsloth-bnb-4bit"


def main() -> None:
    parser = build_arg_parser(
        __doc__,
        default_data="../data/sft/onboard-model-train.jsonl",
        default_val="../data/sft/onboard-model-val.jsonl",
        default_out="outputs/onboard",
        default_base_model=DEFAULT_BASE_MODEL,
    )
    args = parser.parse_args()
    train(args, family="gemma")


if __name__ == "__main__":
    main()
