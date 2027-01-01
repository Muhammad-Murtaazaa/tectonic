"""Train the Tectonic builder+change model: Qwen3-14B QLoRA (docs/06 section 8).

Data: packages/training/data/sft/builder-model-{train,val}.jsonl
Dataset v3-deterministic (bundle tectonic-datasets-v3.zip): core
builder+change + train-ready auxiliary (function-calling 400 = 8% of core,
Donut invoices 150, CORD bills when present), aux split 90/10 and shuffled
in. Excluded/reference slices never train.
Export target: GGUF Q4_K_M -> Ollama `tectonic-builder:v1` (MODEL_BUILDER).

Loss is completion-only (prompt masked) and rows over --max-seq are
dropped + logged, never truncated -- see train_common.py. Measure the v3
mix with `npx tsx src/token-report.ts` and check the trainer's kept/dropped line
(or run --dry-run-data first). --max-seq 2048 would drop ~60% of builder
rows and aborts without --allow-high-drop; it is not an OOM fallback.

Examples:
  # Kaggle / Colab free T4
  python train_builder.py --profile t4
  # Modal A100
  python train_builder.py --profile a100 --out /vol/runs/builder-v1
  # Resume after a session dies
  python train_builder.py --profile t4 --resume outputs/builder/checkpoint-123

Base model: unsloth/Qwen3-14B-bnb-4bit is Unsloth's pre-quantized 4-bit build
of Qwen3-14B. CONFIRM the exact HF id exists / is the instruct variant you
want before a long run; override with --base-model. The Ollama baseline this
replaces is qwen3:14b, so train the matching instruct release, not a base
(non-instruct) checkpoint, unless you deliberately want base behaviour.
"""

from train_common import build_arg_parser, train

DEFAULT_BASE_MODEL = "unsloth/Qwen3-14B-unsloth-bnb-4bit"  # CONFIRM on HF before running


def main() -> None:
    parser = build_arg_parser(
        __doc__,
        default_data="../data/sft/builder-model-train.jsonl",
        default_val="../data/sft/builder-model-val.jsonl",
        default_out="outputs/builder",
        default_base_model=DEFAULT_BASE_MODEL,
    )
    args = parser.parse_args()
    train(args, family="qwen")


if __name__ == "__main__":
    main()
