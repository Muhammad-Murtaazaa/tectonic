"""Export a trained LoRA adapter to GGUF Q4_K_M + Ollama Modelfile.

Loads base+adapter through Unsloth, merges, writes GGUF via
save_pretrained_gguf(quantization_method="q4_k_m"), copies the matching
Modelfile next to it as model.gguf, and prints the exact `ollama create`
command and env vars to plug the model into Tectonic.

Examples:
  python export_gguf.py --which builder --adapter outputs/builder --out exports/builder-v1
  python export_gguf.py --which onboard --adapter outputs/onboard --out exports/onboard-v1

Notes:
  * --adapter is the dir train_*.py saved (adapter_config.json inside).
    Unsloth resolves the base model from the adapter config; --base-model is
    only needed if that recorded id is wrong/unreachable, and must then be
    the SAME base the adapter was trained on.
  * GGUF export needs llama.cpp tooling; Unsloth fetches/builds it on first
    use, which needs network + a C++ toolchain on the platform. If the
    platform blocks that, export on a machine that has them -- the adapter
    dir is portable.
  * Syntax-checked only in the dev VM; not run end-to-end there (no GPU).
"""

from __future__ import annotations

import argparse
import shutil
import sys
from pathlib import Path

TARGETS = {
    "builder": {
        "modelfile": "Modelfile.builder",
        "ollama_name": "tectonic-builder:v1",
        "env_var": "MODEL_BUILDER",
    },
    "onboard": {
        "modelfile": "Modelfile.onboard",
        "ollama_name": "tectonic-onboard:v1",
        "env_var": "MODEL_ONBOARDING",
    },
}


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--which", choices=sorted(TARGETS), required=True)
    p.add_argument("--adapter", required=True,
                   help="adapter dir saved by train_builder.py / train_onboard.py")
    p.add_argument("--out", required=True, help="export dir for model.gguf + Modelfile")
    p.add_argument("--base-model", default=None,
                   help="override base HF id (must match training base)")
    p.add_argument("--quantization", default="q4_k_m",
                   help="GGUF quantization (default: q4_k_m)")
    p.add_argument("--max-seq", type=int, default=4096)
    args = p.parse_args()
    target = TARGETS[args.which]

    adapter = Path(args.adapter)
    if not (adapter / "adapter_config.json").exists():
        raise SystemExit(f"{adapter} has no adapter_config.json -- "
                         "point --adapter at the train script's --out dir.")
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)

    # Unsloth first, before transformers/peft (patch order matters).
    from unsloth import FastLanguageModel

    model, tokenizer = FastLanguageModel.from_pretrained(
        model_name=args.base_model or str(adapter),
        max_seq_length=args.max_seq,
        dtype=None,
        load_in_4bit=True,
    )
    if args.base_model:
        # Base was loaded explicitly, so attach the adapter ourselves.
        from peft import PeftModel
        model = PeftModel.from_pretrained(model, str(adapter))

    try:
        model.save_pretrained_gguf(
            str(out), tokenizer, quantization_method=args.quantization)
    except TypeError:
        # Older/newer Unsloth signature drift: positional fallback.
        print("WARNING: save_pretrained_gguf signature differs; retrying "
              "positional form.", file=sys.stderr)
        model.save_pretrained_gguf(str(out), tokenizer, args.quantization)

    ggufs = sorted(out.glob("*.gguf"))
    if not ggufs:
        raise SystemExit(f"no .gguf produced in {out} -- check Unsloth/llama.cpp output above")
    # Modelfile expects ./model.gguf; normalise whatever name Unsloth chose.
    model_gguf = out / "model.gguf"
    if ggufs[0].resolve() != model_gguf.resolve():
        shutil.copyfile(ggufs[0], model_gguf)

    modelfile_src = Path(__file__).resolve().parent / target["modelfile"]
    if not modelfile_src.exists():
        raise SystemExit(f"missing {modelfile_src} (ships next to this script)")
    shutil.copyfile(modelfile_src, out / target["modelfile"])

    print(f"\nExported {model_gguf} + {out / target['modelfile']}")
    print("\nCreate the Ollama model (run on the machine serving Ollama):")
    print(f"  cd {out}")
    print(f"  ollama create {target['ollama_name']} -f {target['modelfile']}")
    print("\nPlug it into Tectonic (env):")
    print(f"  {target['env_var']}={target['ollama_name']}")
    print("  OLLAMA_URL=http://localhost:11434")
    print("\nThen gate it: python eval_model.py "
          f"--{args.which} {target['ollama_name']}")
    print("Promote only if it beats the current model on EVERY eval metric "
          "(docs/09-testing.md).")


if __name__ == "__main__":
    main()
