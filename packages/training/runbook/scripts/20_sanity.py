"""Gate G2b — behaviour check on the validation set, fine-tuned vs base. GPU required.

    python scripts/20_sanity.py builder            # fine-tuned adapter from runs/builder/full/adapter
    python scripts/20_sanity.py builder --base     # same rows through the untouched base model
    python scripts/20_sanity.py onboard [--base]

Generates greedily for every CORE validation row (external rows are skipped; onboarding dialogues
contribute one seeded random turn each, see common.eval_cases), scores each
output against its label with common.score_one, and writes runs/<name>/sanity[_base].json.
These numbers are INTERNAL GENERATOR-COPY METRICS. Never put them in the report or slides.
"""
import argparse
import json
import sys
import time

import unsloth  # noqa: F401
import torch

from common import RUNS, check_lock, eval_cases, is_core, load_config, load_schemas, read_jsonl, resolve, save_json, score_one, summarize


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("name", choices=["builder", "onboard"])
    ap.add_argument("--base", action="store_true")
    ap.add_argument("--limit", type=int, default=0)
    a = ap.parse_args()
    cfg = load_config(a.name)
    check_lock(cfg, a.name)
    Loader = __import__("unsloth", fromlist=["FastModel" if cfg["family"] == "gemma4" else "FastLanguageModel"])
    Loader = getattr(Loader, "FastModel" if cfg["family"] == "gemma4" else "FastLanguageModel")
    src = cfg["base_model"] if a.base else str(RUNS / a.name / "full" / "adapter")
    model, tok = Loader.from_pretrained(model_name=src, max_seq_length=cfg["max_seq_length"], load_in_4bit=True)
    tok = getattr(tok, "tokenizer", tok)
    Loader.for_inference(model)

    rows = eval_cases(read_jsonl(resolve(cfg["val_file"])))
    if a.limit:
        rows = rows[: a.limit]
    validators = load_schemas()
    scores, lat, examples = [], [], []
    for i, r in enumerate(rows):
        prompt = tok.apply_chat_template(r["messages"][:-1], tokenize=False, add_generation_prompt=True, enable_thinking=False)
        ids = tok(prompt, return_tensors="pt", add_special_tokens=False).to(model.device)
        t0 = time.time()
        with torch.no_grad():
            g = model.generate(**ids, max_new_tokens=1200, do_sample=False, temperature=None, top_p=None)
        lat.append(time.time() - t0)
        text = tok.decode(g[0][ids["input_ids"].shape[1]:], skip_special_tokens=True)
        text = text.replace("<think>", "").replace("</think>", "").strip()
        s = score_one(r, text, validators)
        s["id"] = r["id"]
        scores.append(s)
        if not s["json_valid"] or not s["schema_valid"] or s.get("kind_match") is False or s.get("trap_not_applied") is False:
            examples.append({"id": r["id"], "category": r.get("category"), "expected": r["messages"][-1]["content"][:800], "got": text[:800]})
        if i % 25 == 0:
            print(i, json.dumps(summarize(scores)))
    summ = summarize(scores)
    by_task = {}
    for task in sorted({s["task"] for s in scores}):
        by_task[task] = summarize([s for s in scores if s["task"] == task])
    by_lang = {lg: summarize([s for s in scores if s["language"] == lg]) for lg in sorted({s["language"] for s in scores})}
    lat_sorted = sorted(lat)
    rep = {"model": a.name, "which": "base" if a.base else "fine-tuned", "source": src, "overall": summ,
           "by_task": by_task, "by_language": by_lang,
           "hf_generate_latency_s": {"p50": round(lat_sorted[len(lat) // 2], 2), "p95": round(lat_sorted[int(len(lat) * .95) - 1], 2)},
           "failures_sample": examples[:40],
           "note": "Generator-copy metric on synthetic validation data. Internal only; not a research result."}
    if not a.base:
        g, fails = cfg["gates"], []
        for k in ("json_valid", "schema_valid", "change_kind_match", "trap_not_applied", "builder_module_f1", "language_match", "done_match"):
            if k not in g:
                continue
            metric = {"change_kind_match": by_task.get("change", {}).get("kind_match"),
                      "trap_not_applied": by_task.get("change", {}).get("trap_not_applied"),
                      "builder_module_f1": by_task.get("builder", {}).get("module_f1"),
                      "language_match": summ.get("lang_match"), "done_match": summ.get("done_match")}.get(k, summ.get(k))
            if metric is None or metric < g[k]:
                fails.append(f"{k} = {metric} < {g[k]}")
        base_p = RUNS / a.name / "sanity_base.json"
        if base_p.exists():
            base = json.loads(base_p.read_text())["overall"]
            rep["vs_base"] = {k: round(summ.get(k, 0) - base.get(k, 0), 4) for k in summ if not k.endswith("_n") and k != "n"}
            if summ.get("schema_valid", 0) < base.get("schema_valid", 0):
                fails.append("fine-tuned model is LESS schema-valid than the base model")
        else:
            fails.append("run with --base first so the comparison exists")
        rep["verdict"], rep["fails"] = ("PASS" if not fails else "FAIL"), fails
    out = RUNS / a.name / ("sanity_base.json" if a.base else "sanity.json")
    save_json(out, rep)
    print(json.dumps({k: v for k, v in rep.items() if k != "failures_sample"}, ensure_ascii=False, indent=2))
    if not a.base:
        print(f"\nG2b {rep['verdict']}  (report: {out})")
        sys.exit(0 if rep["verdict"] == "PASS" else 1)


if __name__ == "__main__":
    main()
