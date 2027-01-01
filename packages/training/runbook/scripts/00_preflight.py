"""Gate G0 — preflight. CPU only. Must print PASS before any GPU time is spent.

    TECTONIC_DATA=/path/to/tectonic-datasets-v3.1 python scripts/00_preflight.py builder
    TECTONIC_DATA=/path/to/tectonic-datasets-v3.1 python scripts/00_preflight.py onboard

Checks: dataset hash, row counts, no excluded sources, train/val disjoint, every row renders
with the real chat template, every assistant turn gets loss, nothing over max_seq_length,
every core label is valid JSON that passes its schema.
"""
import collections
import json
import sys

from common import (EXCLUDED_SOURCE_HINTS, RUNS, SCHEMA_FOR_TASK, data_root, sha256_file, decode_loss_tokens,
                    is_core, load_config, load_schemas, load_tokenizer, read_jsonl, resolve, save_json,
                    tokenize_with_labels)


def main(name: str) -> int:
    cfg = load_config(name)
    fails, report = [], {"model": name}
    root = data_root()

    # 1. dataset identity
    stats = json.loads((root / "stats.json").read_text())
    report["stats_hash"] = stats.get("dataset_hash")
    if stats.get("dataset_hash") != cfg["expected_dataset_hash"]:
        fails.append(f"stats.json dataset_hash {stats.get('dataset_hash')} != expected {cfg['expected_dataset_hash']}")
    # The bundle hash cannot be recomputed from the zip alone (it is computed in-repo by the
    # pipeline), so lock the exact files we train on instead. Later scripts refuse to run if
    # these sha256s change.
    lock = {k: sha256_file(resolve(cfg[k])) for k in ("train_file", "val_file")}
    report["data_lock"] = lock
    save_json(RUNS / name / "data_lock.json", lock)

    train, val = read_jsonl(resolve(cfg["train_file"])), read_jsonl(resolve(cfg["val_file"]))
    report["rows"] = {"train": len(train), "val": len(val)}
    if len(train) != cfg["expected_rows"]["train"] or len(val) != cfg["expected_rows"]["val"]:
        fails.append(f"row counts {len(train)}/{len(val)} != expected {cfg['expected_rows']}")

    # 2. excluded sources and leakage
    for split, rows in (("train", train), ("val", val)):
        bad = [r["id"] for r in rows if any(h in json.dumps(r.get("meta", {})).lower() + str(r.get("category", "")).lower()
                                             for h in EXCLUDED_SOURCE_HINTS)]
        if bad:
            fails.append(f"{split}: {len(bad)} rows from excluded sources, e.g. {bad[:3]}")
    tr_ids = {r["id"] for r in train}
    if tr_ids & {r["id"] for r in val}:
        fails.append("train/val share ids")
    tr_msgs = {json.dumps(r["messages"][1:], ensure_ascii=False) for r in train}
    dup = sum(json.dumps(r["messages"][1:], ensure_ascii=False) in tr_msgs for r in val)
    if dup:
        fails.append(f"{dup} val rows duplicate train rows")

    # 3. render + mask + length with the real tokenizer
    tok = load_tokenizer(cfg)
    lengths, loss_tok, errors = [], [], []
    for r in train + val:
        try:
            ex = tokenize_with_labels(tok, r["messages"], cfg["family"], cfg["loss_on"], cfg["max_seq_length"])
            lengths.append(ex["n_tokens"])
            loss_tok.append(ex["n_loss_tokens"])
            if ex["truncated"]:
                errors.append(f"{r['id']}: {ex['n_tokens']} tokens > {cfg['max_seq_length']}")
            if ex["n_loss_tokens"] == 0:
                errors.append(f"{r['id']}: no loss tokens")
        except Exception as e:  # noqa: BLE001
            errors.append(f"{r['id']}: {e}")
    if errors:
        fails.append(f"{len(errors)} rows failed render/mask/length, e.g. {errors[:3]}")
    report["tokens"] = {"max": max(lengths), "p95": sorted(lengths)[int(len(lengths) * .95)],
                        "loss_share": round(sum(loss_tok) / sum(lengths), 4)}

    # Show one fully rendered row and exactly what carries loss — the human/agent must eyeball this.
    sample = next(r for r in train if is_core(r))
    ex = tokenize_with_labels(tok, sample["messages"], cfg["family"], cfg["loss_on"], cfg["max_seq_length"])
    report["sample_render_tail"] = ex["text"][-600:]
    report["sample_loss_text"] = decode_loss_tokens(tok, ex)[:600]
    if cfg["family"] == "qwen3" and not report["sample_loss_text"].startswith("<think>\n\n</think>\n\n"):
        fails.append("qwen3: loss text does not start with the empty think block — template/thinking mismatch")

    # 4. labels are valid JSON + schema (core rows)
    val_ = load_schemas()
    bad = collections.Counter()
    for r in train + val:
        if not is_core(r):
            continue
        for m in [m for m in r["messages"] if m["role"] == "assistant"]:
            try:
                o = json.loads(m["content"])
            except Exception:
                bad["json"] += 1
                continue
            if r["task"] == "change" and m is not r["messages"][-1]:
                continue  # earlier turns of a multi-turn change are questions; checked as the final turn elsewhere
            if not val_[SCHEMA_FOR_TASK[r["task"]]].is_valid(o):
                bad[r["task"]] += 1
    report["label_failures"] = dict(bad)
    if sum(bad.values()):
        fails.append(f"labels failing JSON/schema: {dict(bad)}")

    report["mix"] = dict(collections.Counter(f'{r["task"]}:{"core" if is_core(r) else "external"}' for r in train))
    report["verdict"] = "PASS" if not fails else "FAIL"
    report["fails"] = fails
    out = RUNS / name / "00_preflight.json"
    save_json(out, report)
    print(json.dumps({k: v for k, v in report.items() if not k.startswith("sample")}, ensure_ascii=False, indent=2))
    print("\n--- rendered sample (tail) ---\n" + report["sample_render_tail"])
    print("\n--- tokens that carry loss ---\n" + report["sample_loss_text"])
    print(f"\nG0 {report['verdict']}  (report: {out})")
    return 0 if not fails else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1] if len(sys.argv) > 1 else "builder"))
