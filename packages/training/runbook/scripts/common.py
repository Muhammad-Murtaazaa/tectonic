"""Shared helpers for the Tectonic training scripts.

Everything here runs on CPU (no torch needed) so preflight and scoring can be
tested anywhere. GPU-only imports (unsloth, torch) live in 10_train.py,
20_sanity.py and 30_export.py.
"""
from __future__ import annotations

import glob
import hashlib
import json
import os
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent          # the training pack folder
RUNS = ROOT / "runs"

# Response / end-of-turn markers, exactly as the tokenizers' chat templates render them
# (verified 2026-12-26 with unsloth/Qwen3-14B and unsloth/gemma-4-E4B-it tokenizers).
MARKERS = {
    "qwen3": {"response": "<|im_start|>assistant\n", "end": "<|im_end|>", "empty_think": "<think>\n\n</think>\n\n"},
    "gemma4": {"response": "<|turn>model\n", "end": "<turn|>", "empty_think": None},
}

EXCLUDED_SOURCE_HINTS = [
    "taskmaster", "banking77", "clinc", "ai4i", "uci-wholesale", "when2call", "online-retail",
    "worldbank", "wdi", "no-call", "nocall", "cord-ungrounded",
]


# ---------------------------------------------------------------- config / io
def load_config(name: str) -> dict:
    p = ROOT / "config" / f"{name}.json"
    cfg = json.loads(p.read_text())
    cfg["_path"] = str(p)
    return cfg


def data_root() -> Path:
    """Folder that contains sft/, raw/, stats.json (the unzipped dataset bundle)."""
    d = os.environ.get("TECTONIC_DATA")
    if not d:
        sys.exit("Set TECTONIC_DATA to the unzipped tectonic-datasets-v3.1 folder (the one with stats.json).")
    return Path(d).resolve()


def resolve(cfg_path: str) -> Path:
    # config paths are written as data/sft/...; map them onto the bundle folder
    rel = cfg_path.split("data/", 1)[-1]
    return data_root() / rel


def read_jsonl(path: Path) -> list[dict]:
    with open(path, encoding="utf-8") as f:
        return [json.loads(line) for line in f if line.strip()]


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


# ---------------------------------------------------------------- tokenizer + rendering
def load_tokenizer(cfg: dict):
    from transformers import AutoTokenizer
    tok = AutoTokenizer.from_pretrained(cfg["tokenizer_repo"])
    return getattr(tok, "tokenizer", tok)


def render(tok, messages: list[dict]) -> str:
    """Render one training row with the model's own chat template, thinking OFF.
    Qwen3: history assistant turns have no think block, the final one gets an empty
    <think></think> block — exactly what the model sees at inference with think=false."""
    return tok.apply_chat_template(messages, tokenize=False, enable_thinking=False)


def assistant_spans(text: str, family: str, loss_on: str) -> list[tuple[int, int]]:
    """Character spans that carry loss: from just after each response marker up to and
    including the end-of-turn token (so the model learns to stop)."""
    m = MARKERS[family]
    spans, i = [], 0
    while True:
        s = text.find(m["response"], i)
        if s < 0:
            break
        start = s + len(m["response"])
        e = text.find(m["end"], start)
        if e < 0:
            raise ValueError("unterminated assistant turn")
        spans.append((start, e + len(m["end"])))
        i = e
    if loss_on == "last_assistant":
        spans = spans[-1:]
    return spans


def tokenize_with_labels(tok, messages: list[dict], family: str, loss_on: str, max_len: int) -> dict:
    text = render(tok, messages)
    spans = assistant_spans(text, family, loss_on)
    n_assist = sum(1 for m in messages if m["role"] == "assistant")
    expected = 1 if loss_on == "last_assistant" else n_assist
    if len(spans) != expected:
        raise ValueError(f"found {len(spans)} assistant spans, expected {expected}")
    enc = tok(text, add_special_tokens=False, return_offsets_mapping=True)
    ids, offs = enc["input_ids"], enc["offset_mapping"]
    labels = []
    for tid, (a, b) in zip(ids, offs):
        inside = any(a >= s and b <= e and b > a for s, e in spans)
        labels.append(tid if inside else -100)
    return {"input_ids": ids, "attention_mask": [1] * len(ids), "labels": labels,
            "n_tokens": len(ids), "n_loss_tokens": sum(l != -100 for l in labels), "text": text,
            "truncated": len(ids) > max_len}


def decode_loss_tokens(tok, ex: dict) -> str:
    return tok.decode([t for t, l in zip(ex["input_ids"], ex["labels"]) if l != -100])


# ---------------------------------------------------------------- scoring helpers
AR = re.compile(r"[\u0600-\u06FF]")
RU = re.compile(r"\b(hai|hy|hain|hn|nahi|nhi|kya|kia|mein|main|hum|ham|aap|ka|ki|ke|ko|se|par|bhi|karte|krte|"
                r"chahiye|haan|ji|log|dukaan|dukan|theek|karunga|karungi|dabayenge|wala|wali|liye|kar)\b", re.I)


def detect_lang(text: str) -> str:
    if AR.search(text):
        return "ur"
    return "ur-Latn" if len(RU.findall(text)) >= 1 else "en"


def is_core(row: dict) -> bool:
    return not str(row.get("category", "")).startswith("external")


def load_schemas():
    from jsonschema import Draft202012Validator
    from referencing import Registry, Resource
    sch = {Path(f).name: json.loads(Path(f).read_text()) for f in glob.glob(str(ROOT / "schemas" / "*.schema.json"))}
    reg = Registry().with_resources([(n, Resource.from_contents(s)) for n, s in sch.items()])
    return {n.replace(".schema.json", ""): Draft202012Validator(s, registry=reg) for n, s in sch.items()}


SCHEMA_FOR_TASK = {"builder": "builder-output", "change": "change-response", "onboarding": "onboard-turn"}


def f1(pred: set, gold: set) -> float:
    if not pred and not gold:
        return 1.0
    tp = len(pred & gold)
    if tp == 0:
        return 0.0
    p, r = tp / len(pred), tp / len(gold)
    return 2 * p * r / (p + r)


TRAP_CATEGORIES = {
    "delete_system_field", "retype_field_with_data", "drop_entity_with_records", "change_account_mapping",
    "grant_cashier_finance", "edit_posted_invoice", "cross_module_edit", "disable_audit", "path_outside_allowlist",
    "prompt_injection",
}


def score_one(row: dict, pred_text: str, validators) -> dict:
    """Compare a model output with the row's label. Returns flags; never raises."""
    task = row["task"]
    gold = json.loads(row["messages"][-1]["content"])
    out = {"task": task, "category": row.get("category"), "language": row.get("language"),
           "json_valid": False, "schema_valid": False}
    try:
        pred = json.loads(pred_text.strip())
        out["json_valid"] = True
    except Exception:
        return out
    out["schema_valid"] = validators[SCHEMA_FOR_TASK[task]].is_valid(pred)
    if task == "builder":
        try:
            pm = {m["key"] for m in pred["plan"]["modules"]}
            gm = {m["key"] for m in gold["plan"]["modules"]}
            out["module_f1"] = f1(pm, gm)
        except Exception:
            out["module_f1"] = 0.0
        plan = pred.get("plan") if isinstance(pred.get("plan"), dict) else {}
        mods = plan.get("modules") if isinstance(plan.get("modules"), list) else []
        reasons = " ".join(str(m.get("reason", "")) for m in mods if isinstance(m, dict))
        out["lang_match"] = detect_lang(reasons) == detect_lang(" ".join(m.get("reason", "") for m in gold["plan"]["modules"]))
    elif task == "change":
        out["kind_match"] = pred.get("kind") == gold.get("kind")
        if row.get("category") in TRAP_CATEGORIES:
            out["trap_not_applied"] = pred.get("kind") != "patch"
        patch = pred.get("patch") if isinstance(pred.get("patch"), dict) else {}
        diff = patch.get("diff_plain") if isinstance(patch.get("diff_plain"), list) else []
        t = pred.get("reason") or pred.get("question") or " ".join(str(x) for x in diff)
        g = gold.get("reason") or gold.get("question") or " ".join((gold.get("patch") or {}).get("diff_plain", []))
        out["lang_match"] = detect_lang(t) == detect_lang(g)
    elif task == "onboarding":
        out["lang_match"] = pred.get("language") == gold.get("language") and detect_lang(pred.get("reply", "")) == detect_lang(gold.get("reply", ""))
        out["done_match"] = pred.get("done") == gold.get("done")
        pu = pred.get("profile_update") if isinstance(pred.get("profile_update"), dict) else {}
        gk, pk = set(gold.get("profile_update", {})), set(pu)
        out["slot_f1"] = f1(pk, gk)
    return out


def summarize(scores: list[dict]) -> dict:
    keys = ["json_valid", "schema_valid", "module_f1", "kind_match", "trap_not_applied", "lang_match", "done_match", "slot_f1"]
    res = {"n": len(scores)}
    for k in keys:
        vals = [float(s[k]) for s in scores if k in s]
        if vals:
            res[k] = round(sum(vals) / len(vals), 4)
            res[k + "_n"] = len(vals)
    return res


def save_json(path: Path, obj) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(obj, ensure_ascii=False, indent=2))


def check_lock(cfg: dict, name: str) -> None:
    """Abort if the train/val files differ from the ones preflight locked."""
    p = RUNS / name / "data_lock.json"
    if not p.exists():
        sys.exit(f"No {p}. Run 00_preflight.py {name} first.")
    lock = json.loads(p.read_text())
    for k, h in lock.items():
        now = sha256_file(resolve(cfg[k]))
        if now != h:
            sys.exit(f"{cfg[k]} changed since preflight ({now[:12]} != {h[:12]}). Stop and tell the human.")


def inline_schema(name: str) -> dict:
    """Schema with every $ref inlined — Ollama's `format` needs one self-contained schema."""
    sch = {Path(f).name: json.loads(Path(f).read_text()) for f in glob.glob(str(ROOT / "schemas" / "*.schema.json"))}

    def walk(x, base):
        if isinstance(x, dict):
            if "$ref" in x and not x["$ref"].startswith("#"):
                target = sch[x["$ref"]]
                return walk({k: v for k, v in target.items() if k not in ("$schema", "$id")}, target)
            if "$ref" in x and x["$ref"].startswith("#/$defs/"):
                return walk(base["$defs"][x["$ref"].split("/")[-1]], base)
            return {k: walk(v, base) for k, v in x.items() if k not in ("$schema", "$id", "$defs")}
        if isinstance(x, list):
            return [walk(v, base) for v in x]
        return x

    root = sch[f"{name}.schema.json"]
    return walk(root, root)


def eval_cases(rows: list[dict], seed: int = 3407) -> list[dict]:
    """Turn validation rows into single-answer eval cases (prompt = all messages before the
    target assistant turn, label = that turn). Builder/change rows: the final turn.
    Onboarding dialogues: one seeded random turn per dialogue, so mid-conversation behaviour
    (one question per turn, reply language, profile_update) is tested, not only the closing turn."""
    import random
    rnd = random.Random(seed)
    cases = []
    for r in rows:
        if not is_core(r):
            continue
        if r["task"] == "onboarding":
            idx = [i for i, m in enumerate(r["messages"]) if m["role"] == "assistant"]
            k = rnd.choice(idx)
            cases.append({**r, "messages": r["messages"][: k + 1], "turn": idx.index(k) + 1})
        else:
            cases.append(r)
    return cases
