"""Gates G1 (smoke) and G2 (full run). GPU required.

    python scripts/10_train.py builder --smoke     # G1: ~50 steps on 200 rows, then sample 5 outputs
    python scripts/10_train.py builder             # G2: full run, keeps best checkpoint by eval loss
    python scripts/10_train.py onboard --smoke
    python scripts/10_train.py onboard

Loss is computed only on assistant tokens (builder: the final assistant turn incl. the empty
<think></think> block and <|im_end|>; onboard: every model turn incl. <turn|>), using our own
masking from common.tokenize_with_labels — the same code preflight checked.
"""
import argparse
import shutil
import json
import math
import os
import pathlib
import random
import sys
import time

# unsloth must be imported before transformers/peft
import unsloth  # noqa: F401
import torch
from datasets import Dataset
from transformers import DataCollatorForSeq2Seq, Trainer, TrainerCallback, TrainingArguments

from common import RUNS, check_lock, is_core, load_config, read_jsonl, resolve, save_json, tokenize_with_labels


def load_model(cfg):
    if cfg["family"] == "gemma4":
        from unsloth import FastModel as Loader
    else:
        from unsloth import FastLanguageModel as Loader
    extra = {"full_finetuning": False} if cfg["family"] == "gemma4" else {}
    model, tok = Loader.from_pretrained(model_name=cfg["base_model"], max_seq_length=cfg["max_seq_length"],
                                        load_in_4bit=True, dtype=None, **extra)
    text_tok = getattr(tok, "tokenizer", tok)
    lc = cfg["lora"]
    kw = dict(r=lc["r"], lora_alpha=lc["alpha"], lora_dropout=lc["dropout"], bias="none",
              use_gradient_checkpointing="unsloth", random_state=cfg["train"]["seed"])
    if cfg["family"] == "gemma4":
        model = Loader.get_peft_model(model, finetune_vision_layers=False, finetune_language_layers=True,
                                      finetune_attention_modules=True, finetune_mlp_modules=True, **kw)
    else:
        model = Loader.get_peft_model(model, target_modules=lc["target_modules"], **kw)
    return model, text_tok, Loader


def build_dataset(rows, tok, cfg):
    feats = []
    for r in rows:
        ex = tokenize_with_labels(tok, r["messages"], cfg["family"], cfg["loss_on"], cfg["max_seq_length"])
        if ex["truncated"]:
            sys.exit(f"{r['id']} exceeds max_seq_length — preflight should have caught this. Stop.")
        feats.append({k: ex[k] for k in ("input_ids", "attention_mask", "labels")})
    return Dataset.from_list(feats)


class Guard(TrainerCallback):
    """Stops the run on NaN/inf loss or when eval loss rises 3 evals in a row (overfitting)."""

    def __init__(self, log_path):
        self.evals, self.log_path = [], log_path

    def on_log(self, args, state, control, logs=None, **kw):
        logs = logs or {}
        with open(self.log_path, "a") as f:
            f.write(json.dumps({"step": state.global_step, **logs}) + "\n")
        loss = logs.get("loss")
        if loss is not None and (math.isnan(loss) or math.isinf(loss)):
            print("!! NaN/inf loss — stopping"); control.should_training_stop = True
        if "eval_loss" in logs:
            self.evals.append(logs["eval_loss"])
            if len(self.evals) >= 4 and self.evals[-1] > self.evals[-2] > self.evals[-3] > self.evals[-4]:
                print("!! eval loss rose 3 evals in a row — stopping (best checkpoint is kept)")
                control.should_training_stop = True


class DriveBackup(TrainerCallback):
    """Copy each saved checkpoint to TECTONIC_BACKUP_DIR (e.g. mounted Drive) so a
    runtime disconnect loses at most save_steps of progress."""
    def on_save(self, args, state, control, **kw):
        dest_root = os.environ.get("TECTONIC_BACKUP_DIR")
        if not dest_root:
            return
        src = pathlib.Path(args.output_dir) / f"checkpoint-{state.global_step}"
        if not src.exists():
            return
        dest = pathlib.Path(dest_root) / src.name
        try:
            if dest.exists(): shutil.rmtree(dest)
            shutil.copytree(src, dest)
            print(f"!! checkpoint-{state.global_step} backed up to {dest}", flush=True)
        except Exception as e:
            print(f"!! checkpoint backup failed: {e}", flush=True)


def sample_outputs(model, tok, Loader, rows, cfg, n=5):
    Loader.for_inference(model)
    out = []
    for r in rows[:n]:
        msgs = r["messages"][:-1]
        prompt = tok.apply_chat_template(msgs, tokenize=False, add_generation_prompt=True, enable_thinking=False)
        ids = tok(prompt, return_tensors="pt", add_special_tokens=False).to(model.device)
        with torch.no_grad():
            g = model.generate(**ids, max_new_tokens=900, do_sample=False, temperature=None, top_p=None)
        text = tok.decode(g[0][ids["input_ids"].shape[1]:], skip_special_tokens=True)
        text = text.replace("<think>", "").replace("</think>", "").strip()
        try:
            json.loads(text); ok = True
        except Exception:
            ok = False
        out.append({"id": r["id"], "task": r["task"], "json_valid": ok, "output": text[:1500]})
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("name", choices=["builder", "onboard"])
    ap.add_argument("--smoke", action="store_true")
    ap.add_argument("--resume", action="store_true", help="resume from latest checkpoint in run dir")
    a = ap.parse_args()
    cfg = load_config(a.name)
    check_lock(cfg, a.name)
    t = cfg["train"]
    random.seed(t["seed"])
    run_dir = RUNS / a.name / ("smoke" if a.smoke else "full")
    run_dir.mkdir(parents=True, exist_ok=True)

    train_rows, val_rows = read_jsonl(resolve(cfg["train_file"])), read_jsonl(resolve(cfg["val_file"]))
    if a.smoke:
        random.shuffle(train_rows)
        train_rows = train_rows[: cfg["smoke"]["rows"]]
        val_rows = [r for r in val_rows if is_core(r)][:60]

    model, tok, Loader = load_model(cfg)
    ds_train, ds_val = build_dataset(train_rows, tok, cfg), build_dataset(val_rows, tok, cfg)

    total_steps = cfg["smoke"]["steps"] if a.smoke else math.ceil(len(train_rows) * t["epochs"] / (t["per_device_batch"] * t["grad_accum"]))
    warmup_steps = max(1, int(total_steps * t["warmup_ratio"]))  # transformers>=5 removed warmup_ratio; same 5% warmup
    bf16 = torch.cuda.is_available() and torch.cuda.is_bf16_supported()
    args = TrainingArguments(
        output_dir=str(run_dir / "checkpoints"),
        per_device_train_batch_size=t["per_device_batch"], per_device_eval_batch_size=t["per_device_batch"],
        gradient_accumulation_steps=t["grad_accum"],
        num_train_epochs=t["epochs"], max_steps=cfg["smoke"]["steps"] if a.smoke else -1,
        learning_rate=t["lr"], warmup_steps=warmup_steps, lr_scheduler_type=t["scheduler"],
        weight_decay=t["weight_decay"], optim=t["optim"], max_grad_norm=t["max_grad_norm"],
        logging_steps=t["logging_steps"],
        eval_strategy="steps", eval_steps=10 if a.smoke else t["eval_steps"],
        save_strategy="steps", save_steps=10 if a.smoke else t["save_steps"], save_total_limit=3,
        load_best_model_at_end=True, metric_for_best_model="eval_loss", greater_is_better=False,
        bf16=bf16, fp16=not bf16, seed=t["seed"], data_seed=t["seed"], report_to="none",
        remove_unused_columns=False,
    )
    trainer = Trainer(model=model, args=args, train_dataset=ds_train, eval_dataset=ds_val,
                      data_collator=DataCollatorForSeq2Seq(tok, padding=True, label_pad_token_id=-100),
                      callbacks=[Guard(run_dir / "log.jsonl"), DriveBackup()])

    t0 = time.time()
    first_eval = trainer.evaluate()["eval_loss"]
    resume_ckpt = None
    if a.resume:
        ckpts = sorted((run_dir / "checkpoints").glob("checkpoint-*"), key=lambda x: int(x.name.split("-")[-1]))
        resume_ckpt = str(ckpts[-1]) if ckpts else None
        print(f"!! resume from {resume_ckpt}", flush=True)
    res = trainer.train(resume_from_checkpoint=resume_ckpt)
    final_eval = trainer.evaluate()["eval_loss"]
    hist = [h for h in trainer.state.log_history if "loss" in h]
    first_train = sum(h["loss"] for h in hist[:2]) / max(1, len(hist[:2]))
    last_train = sum(h["loss"] for h in hist[-2:]) / max(1, len(hist[-2:]))

    report = {
        "model": a.name, "mode": "smoke" if a.smoke else "full", "base_model": cfg["base_model"],
        "rows": {"train": len(ds_train), "val": len(ds_val)}, "steps": res.global_step,
        "minutes": round((time.time() - t0) / 60, 1), "gpu": torch.cuda.get_device_name(0),
        "peak_vram_gb": round(torch.cuda.max_memory_reserved() / 1e9, 1), "precision": "bf16" if bf16 else "fp16",
        "train_loss_first": round(first_train, 4), "train_loss_last": round(last_train, 4),
        "eval_loss_before": round(first_eval, 4), "eval_loss_after": round(final_eval, 4),
        "best_checkpoint": trainer.state.best_model_checkpoint,
    }
    # Gates use RELATIVE drops: Gemma 4 E4B reports large absolute losses (Unsloth notes ~13-15 is normal
    # for the small multimodal Gemma 4 models), so never judge it by the absolute number.
    drop_train = 1 - last_train / first_train if first_train else 0
    drop_eval = 1 - final_eval / first_eval if first_eval else 0
    report["train_loss_drop"], report["eval_loss_drop"] = round(drop_train, 3), round(drop_eval, 3)

    adapter_dir = run_dir / "adapter"
    model.save_pretrained(str(adapter_dir)); tok.save_pretrained(str(adapter_dir))
    report["adapter_dir"] = str(adapter_dir)

    report["samples"] = sample_outputs(model, tok, Loader, [r for r in val_rows if is_core(r)], cfg)
    ok_json = sum(s["json_valid"] for s in report["samples"])
    fails = []
    if a.smoke:
        if drop_train < 0.30: fails.append(f"train loss dropped only {drop_train:.0%} (need >= 30%)")
        if final_eval >= first_eval: fails.append("eval loss did not go down")
        if ok_json < 4: fails.append(f"only {ok_json}/5 sample outputs are valid JSON")
    else:
        if drop_eval < 0.30: fails.append(f"eval loss dropped only {drop_eval:.0%} (need >= 30%)")
        if ok_json < 5: fails.append(f"only {ok_json}/5 sample outputs are valid JSON")
    report["verdict"] = "PASS" if not fails else "FAIL"
    report["fails"] = fails
    save_json(run_dir / "report.json", report)
    print(json.dumps({k: v for k, v in report.items() if k != "samples"}, indent=2))
    for s in report["samples"]:
        print(f"\n[{s['id']}] json_valid={s['json_valid']}\n{s['output'][:600]}")
    print(f"\n{'G1' if a.smoke else 'G2'} {report['verdict']}  (report: {run_dir / 'report.json'})")
    sys.exit(0 if not fails else 1)


if __name__ == "__main__":
    os.environ.setdefault("TOKENIZERS_PARALLELISM", "false")
    main()
