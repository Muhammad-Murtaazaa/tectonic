"""Gate G3a — export the best adapter to GGUF and write an Ollama Modelfile. GPU box.

    python scripts/30_export.py builder
    python scripts/30_export.py onboard

Then, on the machine that runs Ollama (copy runs/<name>/gguf/ there first):

    ollama show qwen3:14b --modelfile  > runs/builder/base.Modelfile      # or gemma4:e4b
    python scripts/30_export.py builder --modelfile-only                  # rewrites FROM, keeps TEMPLATE
    ollama create tectonic-builder:v1 -f runs/builder/Modelfile

Why copy the base model's Modelfile: Ollama renders prompts with its own Go TEMPLATE, not the
Jinja template we trained with. Keeping the base model's TEMPLATE/stop params is the safest way
to keep train/serve parity; 40_ollama_check.py then proves it (gate G3b).
"""
import argparse
import glob
import json
import re
import sys
from pathlib import Path

from common import RUNS, check_lock, load_config, save_json


def export(cfg, name):
    import unsloth  # noqa: F401
    Loader = getattr(__import__("unsloth", fromlist=["x"]), "FastModel" if cfg["family"] == "gemma4" else "FastLanguageModel")
    adapter = RUNS / name / "full" / "adapter"
    if not adapter.exists():
        sys.exit(f"{adapter} missing — finish G2 first")
    model, tok = Loader.from_pretrained(model_name=str(adapter), max_seq_length=cfg["max_seq_length"], load_in_4bit=True)
    out = RUNS / name / "gguf"
    model.save_pretrained_gguf(str(out), tok, quantization_method=cfg["quant"])
    ggufs = sorted(set(glob.glob(str(out / "**" / "*.gguf"), recursive=True) + glob.glob(str(out) + "*.gguf")
                       + glob.glob(str(out) + "*/**/*.gguf", recursive=True)))
    quant = [g for g in ggufs if cfg["quant"].replace("_", "").lower() in Path(g).name.replace("_", "").replace("-", "").lower()] or ggufs
    if not quant:
        sys.exit("no .gguf produced — read the Unsloth log above")
    rep = {"gguf": quant[-1], "all": ggufs, "size_gb": round(Path(quant[-1]).stat().st_size / 1e9, 2)}
    save_json(RUNS / name / "export.json", rep)
    print(json.dumps(rep, indent=2))
    return rep


def write_modelfile(cfg, name):
    base = RUNS / name / "base.Modelfile"
    exp = RUNS / name / "export.json"
    if not base.exists():
        sys.exit(f"Run:  ollama show {cfg['ollama_base_tag']} --modelfile > {base}")
    gguf = json.loads(exp.read_text())["gguf"] if exp.exists() else None
    if not gguf:
        sys.exit("export.json missing; run without --modelfile-only first")
    src = base.read_text()
    lines, out = src.splitlines(), []
    for ln in lines:
        if ln.startswith("FROM "):
            out.append(f"FROM {Path(gguf).resolve()}")
        elif ln.startswith("#"):
            continue
        else:
            out.append(ln)
    text = "\n".join(out) + "\n"
    # make sure the stop tokens we trained with are present
    for st in cfg["stop_tokens"]:
        if f'PARAMETER stop "{st}"' not in text and f"PARAMETER stop {st}" not in text:
            text += f'PARAMETER stop "{st}"\n'
    # deterministic JSON tasks
    text = re.sub(r"PARAMETER temperature .*\n", "", text) + ("PARAMETER temperature 0.1\n" if name == "builder" else "PARAMETER temperature 0.6\n")
    if "TEMPLATE" not in text:
        sys.exit("base Modelfile has no TEMPLATE — do not continue; tell the human")
    mf = RUNS / name / "Modelfile"
    mf.write_text(text)
    print(text)
    print(f"\nWrote {mf}.  Next:  ollama create {cfg['name']}:{cfg['version']} -f {mf}")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("name", choices=["builder", "onboard"])
    ap.add_argument("--modelfile-only", action="store_true")
    a = ap.parse_args()
    cfg = load_config(a.name)
    if not a.modelfile_only:
        check_lock(cfg, a.name)
        export(cfg, a.name)
    else:
        write_modelfile(cfg, a.name)


if __name__ == "__main__":
    main()
