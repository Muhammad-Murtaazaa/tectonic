"""Gate G3b — serve-time check through Ollama, exactly how the app calls the model.

    OLLAMA_URL=http://localhost:11434 python scripts/40_ollama_check.py builder [--limit 150]
    OLLAMA_URL=http://localhost:11434 python scripts/40_ollama_check.py onboard [--limit 150]

Calls /api/chat with format=<schema>, think=false, stream=false — the same call the app's
model-gateway makes — on the same validation cases as 20_sanity.py. Passes only if:
  * the served model scores within 3 points of the HF/adapter run (proves template parity), and
  * the latency p95 meets the PRD target (builder <= 8 s, onboarding <= 3 s) on this GPU.
Needs only `requests` + `jsonschema` (no GPU libs), so it can run on the Ollama box.
"""
import argparse
import json
import os
import sys
import time

import requests

from common import RUNS, SCHEMA_FOR_TASK, eval_cases, inline_schema, load_config, load_schemas, read_jsonl, resolve, save_json, score_one, summarize


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("name", choices=["builder", "onboard"])
    ap.add_argument("--limit", type=int, default=150)
    ap.add_argument("--tag", default=None, help="Ollama tag to test (default <name>:<version> from config)")
    a = ap.parse_args()
    cfg = load_config(a.name)
    url = os.environ.get("OLLAMA_URL", "http://localhost:11434").rstrip("/")
    tag = a.tag or f"{cfg['name']}:{cfg['version']}"

    tags = [m["name"] for m in requests.get(f"{url}/api/tags", timeout=10).json().get("models", [])]
    if tag not in tags and f"{tag}:latest" not in tags:
        sys.exit(f"{tag} not in Ollama ({tags}). Run ollama create first.")

    cases = eval_cases(read_jsonl(resolve(cfg["val_file"])))
    if a.limit:
        cases = cases[: a.limit]
    schemas = {t: inline_schema(s) for t, s in SCHEMA_FOR_TASK.items()}
    validators = load_schemas()
    scores, lat, fails_ex = [], [], []
    # warm-up so model load time is not counted
    requests.post(f"{url}/api/chat", json={"model": tag, "messages": [{"role": "user", "content": "hi"}], "stream": False,
                                           "think": False, "keep_alive": "30m"}, timeout=600)
    for i, c in enumerate(cases):
        body = {"model": tag, "messages": c["messages"][:-1], "stream": False, "think": False,
                "format": schemas[c["task"]], "keep_alive": "30m",
                "options": {"temperature": 0.1 if a.name == "builder" else 0.6, "num_ctx": 8192}}
        t0 = time.time()
        r = requests.post(f"{url}/api/chat", json=body, timeout=120)
        lat.append(time.time() - t0)
        text = r.json().get("message", {}).get("content", "") if r.ok else ""
        s = score_one(c, text, validators)
        s["id"] = c["id"]
        scores.append(s)
        if not s["schema_valid"] or s.get("kind_match") is False or s.get("trap_not_applied") is False:
            fails_ex.append({"id": c["id"], "category": c.get("category"), "got": text[:600], "expected": c["messages"][-1]["content"][:600]})
        if i % 25 == 0:
            print(i, json.dumps(summarize(scores)))

    summ = summarize(scores)
    ls = sorted(lat)
    p95 = ls[max(0, int(len(ls) * .95) - 1)]
    rep = {"tag": tag, "n": len(cases), "overall": summ, "latency_s": {"p50": round(ls[len(ls) // 2], 2), "p95": round(p95, 2)},
           "failures_sample": fails_ex[:30], "note": "Generator-copy metric. Internal only."}
    fails = []
    hf = RUNS / a.name / "sanity.json"
    if hf.exists():
        h = json.loads(hf.read_text())["overall"]
        for k in ("schema_valid", "kind_match", "module_f1", "lang_match", "done_match"):
            if k in h and k in summ and summ[k] < h[k] - 0.03:
                fails.append(f"served {k} {summ[k]} is >3 pts below the adapter run {h[k]} — template/stop-token mismatch?")
    else:
        fails.append("runs/<name>/sanity.json missing — run 20_sanity.py first")
    if p95 > cfg["gates"]["latency_p95_s"]:
        fails.append(f"latency p95 {p95:.2f}s > {cfg['gates']['latency_p95_s']}s on this GPU")
    rep["verdict"], rep["fails"] = ("PASS" if not fails else "FAIL"), fails
    save_json(RUNS / a.name / "ollama_check.json", rep)
    print(json.dumps({k: v for k, v in rep.items() if k != "failures_sample"}, ensure_ascii=False, indent=2))
    print(f"\nG3b {rep['verdict']}  (report: {RUNS / a.name / 'ollama_check.json'})")
    sys.exit(0 if not fails else 1)


if __name__ == "__main__":
    main()
