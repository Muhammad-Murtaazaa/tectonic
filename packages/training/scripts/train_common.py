"""Shared Unsloth 4-bit QLoRA SFT training for Tectonic models (docs/06 section 8).

Used by train_builder.py (Qwen3-14B, builder+change) and train_onboard.py
(Gemma 4 E4B-class, onboarding). Data is SFT JSONL, one row per line:
    {"id": ..., "task": ..., "language": ..., "category": ...,
     "messages": [{"role": "system"|"user"|"assistant", "content": "..."}]}
Dataset v3.1 (tectonic-datasets-v3.1.zip); runbook/ pack is the reference: core rows plus
train-ready auxiliary rows (source/licence in an extra "meta" field,
ignored here). Core assistant content is a JSON string matching the task
schema; auxiliary assistant content is task-shaped (tool-call/bill/intent
JSON, or Urdu prose for Aya rows).

Recipe (fixed by the build pack, do not drift silently):
  QLoRA 4-bit, LoRA rank 16 / alpha 16 / dropout 0, 2 epochs, lr 2e-4 cosine,
  warmup ratio 0.05, max_seq_length 2560, packing OFF, completion-only loss,
  checkpoint + val-loss eval every epoch, seed 3407 everywhere.

Completion-only loss (FIX-E, 2026-12-25) -- read before changing:
  In dataset v0 the answer is only ~2.3% of a change row (the rest is the
  system prompt + full module spec). Full-sequence loss would mostly teach
  spec repetition, so prompt tokens MUST be masked (label -100) and loss
  taken on assistant turns only. This module does that itself instead of
  delegating to Unsloth's train_on_responses_only / TRL's text pipeline:
    * rows are rendered with the tokenizer's own chat template, tokenized
      here, and labels are built by masking everything outside assistant
      spans (see mask_completion_labels). The masked dataset is handed to
      the plain HF Trainer with a padding collator, so no downstream code
      re-tokenizes, packs, or truncates behind our back.
    * assistant spans are found via the family's response/instruction
      marker token sequences (FAMILY_MARKERS). The marker set is PROBED
      against the rendered text of the actual tokenizer -- Gemma 4 changed
      its turn tokens (<|turn>model) vs Gemma 3 (<start_of_turn>model), and
      the old hardcoded Gemma-3 markers would have masked wrongly. If no
      known marker set matches the rendered sample we ABORT; we never fall
      back to training on prompt tokens silently.
    * per row, the number of response markers must equal the number of
      assistant messages, and at least one token must carry loss; rows
      that fail are dropped and counted, and a run aborts if too many do.
    * Qwen3's template inserts an empty <think>\\n\\n</think> scaffold
      before the final assistant turn; those tokens are inside the
      assistant span and DO carry loss (the model must emit the scaffold
      then the JSON). That is deliberate.
  `--no-completion-only` exists for deliberate experiments only; it prints
  a loud warning. There is no silent path to full-sequence loss.

Overlength rows (FIX-E): rows longer than --max-seq are DROPPED and logged
(count, %, per-task breakdown, example ids), never truncated -- truncating
from the end would cut off the answer and train on a prompt with no (or a
partial) completion. In v0, 20.9% of change-train rows exceed 4096 Qwen
tokens (max 5191; see src/token-report.ts), so expect real drops until the
dataset shrinks its prompts. If the dropped fraction exceeds
--max-drop-fraction (default 0.25) the run aborts: e.g. --max-seq 2048 on
the builder data would drop ~60% of rows, which must be a conscious
--allow-high-drop decision, not an OOM workaround that quietly halves the
dataset. Measure first: `npx tsx src/token-report.ts` in packages/training.

IMPORTANT / honesty notes:
  * This module is syntax-checked and unit-tested (`--self-test`, pure
    masking logic) in the dev VM, which has no GPU and no
    unsloth/transformers installed. It has NOT been run end-to-end; first
    run on Kaggle/Colab/Modal is the real test. `--dry-run-data` tokenizes
    and masks with the real tokenizer and reports drop/share numbers
    without loading the model -- run it first on the training platform.
  * Unsloth/HF APIs drift. Imports are lazy (inside functions) so `--help`
    and `--self-test` work anywhere, and TrainingArguments kwargs are
    filtered against the installed signature so renamed options degrade
    with a printed warning instead of crashing. Read those warnings.
  * TRL is no longer used by the trainer (pre-masked labels + HF Trainer);
    it stays in requirements.txt for now to avoid churn on the platforms.
"""

from __future__ import annotations

import argparse
import inspect
import json
import os
import random
import sys
from collections import Counter
from pathlib import Path

SEED = 3407
DATASET_VERSION = "v3.1"  # bundle tectonic-datasets-v3.1.zip; runbook/ pack is reference
IGNORE_INDEX = -100

# Chat-template turn markers per model family, for completion-only masking.
# Each family lists candidate marker sets in probe order; the first set whose
# markers actually appear in text rendered by the loaded tokenizer wins.
#   qwen:   ChatML. Response span = "<|im_start|>assistant\n" .. next
#           "<|im_start|>user|system\n" (or end of sequence).
#   gemma4: "<|turn>model\n" .. next "<|turn>user|system\n". Verified
#           against google/gemma-4-E4B-it chat_template.jinja (2026-12-25);
#           end-of-turn token is "<turn|>", BOS is rendered by the template.
#   gemma3: legacy "<start_of_turn>model\n" .. "<start_of_turn>user\n",
#           kept so a Gemma-3 base still trains correctly if ever used.
FAMILY_MARKERS = {
    "qwen": [
        {
            "name": "qwen-chatml",
            "instruction_parts": ["<|im_start|>user\n", "<|im_start|>system\n"],
            "response_part": "<|im_start|>assistant\n",
        },
    ],
    "gemma": [
        {
            "name": "gemma4-turn",
            "instruction_parts": ["<|turn>user\n", "<|turn>system\n"],
            "response_part": "<|turn>model\n",
        },
        {
            "name": "gemma3-start-of-turn",
            "instruction_parts": ["<start_of_turn>user\n"],
            "response_part": "<start_of_turn>model\n",
        },
    ],
}

# Hardware profiles. Effective batch is 16 sequences in both.
# t4: Kaggle/Colab free tier (T4 16GB). Qwen3-14B in 4-bit at seq 4096 is
#     tight. --max-seq 2048 is NOT a free OOM fallback: overlength rows are
#     dropped (see module docstring), and at 2048 that is ~60% of builder
#     rows, so the run aborts unless you pass --allow-high-drop knowingly.
#     Prefer Modal A100 for the builder. Note Kaggle "GPU T4 x2" gives 2
#     GPUs but this script trains on ONE (Unsloth single-GPU).
# a100: Modal A100-40GB (or Lightning). Batch 4 x accum 4.
PROFILES = {
    "t4": {"batch_size": 1, "grad_accum": 16, "gradient_checkpointing": True},
    "a100": {"batch_size": 4, "grad_accum": 4, "gradient_checkpointing": False},
}

TARGET_MODULES = [
    "q_proj", "k_proj", "v_proj", "o_proj",
    "gate_proj", "up_proj", "down_proj",
]


def build_arg_parser(description: str, *, default_data: str, default_val: str,
                     default_out: str, default_base_model: str) -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(description=description)
    p.add_argument("--data", default=default_data,
                   help="train SFT JSONL (default: %(default)s)")
    p.add_argument("--val-data", default=default_val,
                   help="validation SFT JSONL, eval loss each epoch (default: %(default)s)")
    p.add_argument("--out", default=default_out,
                   help="output dir: epoch checkpoints + final adapter (default: %(default)s)")
    p.add_argument("--base-model", default=default_base_model,
                   help="HF model id, 4-bit Unsloth build preferred (default: %(default)s)")
    p.add_argument("--profile", choices=sorted(PROFILES), default="t4",
                   help="t4 = batch1 x accum16 + grad checkpointing; "
                        "a100 = batch4 x accum4 (default: t4)")
    p.add_argument("--epochs", type=float, default=2.0, help="default: 2")
    p.add_argument("--lr", type=float, default=2e-4, help="default: 2e-4")
    p.add_argument("--max-seq", type=int, default=2560,
                   help="max_seq_length (default: 2560, runbook config). Rows over the limit "
                        "are DROPPED and logged, never truncated.")
    p.add_argument("--completion-only", action=argparse.BooleanOptionalAction,
                   default=True,
                   help="mask prompt tokens, loss on assistant turns only "
                        "(default: on; --no-completion-only is for deliberate "
                        "experiments and warns loudly)")
    p.add_argument("--overlength-policy", choices=["drop"], default="drop",
                   help="only 'drop' exists: truncating would cut the answer")
    p.add_argument("--max-drop-fraction", type=float, default=0.25,
                   help="abort if more than this fraction of train rows is "
                        "dropped as overlength/unmaskable (default: 0.25)")
    p.add_argument("--allow-high-drop", action="store_true",
                   help="proceed even if the drop fraction exceeds "
                        "--max-drop-fraction (conscious decision only)")
    p.add_argument("--group-by-length", action=argparse.BooleanOptionalAction,
                   default=True,
                   help="batch similar-length rows to cut padding "
                        "(default: on)")
    p.add_argument("--dry-run-data", action="store_true",
                   help="tokenize + mask + report drop/completion-share "
                        "numbers with the real tokenizer, then exit "
                        "without loading the model")
    p.add_argument("--self-test", action="store_true",
                   help="run pure masking-logic unit checks and exit "
                        "(no GPU / tokenizer needed)")
    p.add_argument("--resume", default=None, metavar="CHECKPOINT_DIR",
                   help="resume_from_checkpoint dir, e.g. <out>/checkpoint-123")
    p.add_argument("--seed", type=int, default=SEED,
                   help="fixed seed everywhere (default: 3407; change only deliberately)")
    return p


def set_seeds(seed: int) -> None:
    random.seed(seed)
    os.environ.setdefault("PYTHONHASHSEED", str(seed))
    try:
        import numpy as np
        np.random.seed(seed)
    except ImportError:
        pass
    try:
        import torch
        torch.manual_seed(seed)
        if torch.cuda.is_available():
            torch.cuda.manual_seed_all(seed)
    except ImportError:
        pass


def load_jsonl(path: str) -> list[dict]:
    rows = []
    with open(path, encoding="utf-8") as fh:
        for lineno, line in enumerate(fh, 1):
            line = line.strip()
            if not line:
                continue
            try:
                row = json.loads(line)
            except json.JSONDecodeError as exc:
                raise SystemExit(f"{path}:{lineno}: invalid JSON: {exc}") from exc
            messages = row.get("messages")
            if not isinstance(messages, list) or not messages:
                raise SystemExit(f"{path}:{lineno}: row has no messages[]")
            for msg in messages:
                if msg.get("role") not in ("system", "user", "assistant") \
                        or not isinstance(msg.get("content"), str):
                    raise SystemExit(f"{path}:{lineno}: bad message {msg!r:.200}")
            if messages[-1]["role"] != "assistant":
                raise SystemExit(f"{path}:{lineno}: last message must be assistant")
            rows.append(row)
    if not rows:
        raise SystemExit(f"{path}: no rows")
    return rows


def check_assistant_json(rows: list[dict], path: str) -> None:
    """Assistant content must be JSON (task schema). Warn, don't abort: a few
    bad rows are a data-pipeline bug to report, not a reason to lose a GPU slot."""
    bad = 0
    for row in rows:
        for msg in row["messages"]:
            if msg["role"] == "assistant":
                try:
                    json.loads(msg["content"])
                except json.JSONDecodeError:
                    bad += 1
    if bad:
        print(f"WARNING: {path}: {bad} assistant message(s) are not valid JSON. "
              "Report to the data pipeline; training continues.", file=sys.stderr)


# ---------------------------------------------------------- masking (pure)

def find_subsequence(haystack: list[int], needle: list[int],
                     start: int = 0) -> int:
    """First index >= start where needle occurs in haystack, else -1."""
    if not needle:
        return -1
    first = needle[0]
    for i in range(start, len(haystack) - len(needle) + 1):
        if haystack[i] == first and haystack[i:i + len(needle)] == needle:
            return i
    return -1


def count_subsequence(haystack: list[int], needle: list[int]) -> int:
    count, pos = 0, 0
    while True:
        pos = find_subsequence(haystack, needle, pos)
        if pos == -1:
            return count
        count += 1
        pos += len(needle)


def mask_completion_labels(input_ids: list[int],
                           response_marker_ids: list[int],
                           instruction_marker_ids: list[list[int]],
                           *, completion_only: bool = True,
                           last_assistant_only: bool = False) -> list[int]:
    """Labels with loss ONLY on assistant spans.

    A span starts right after a response marker (e.g. "<|im_start|>assistant\\n"
    or "<|turn>model\\n") and ends where the next instruction marker (user /
    system header) starts, or at end of sequence. The end-of-turn token and
    its trailing newline are inside the span, so the model learns to stop.
    Everything else -- system prompt, spec dump, user turns, headers -- is
    IGNORE_INDEX. Multi-turn rows (onboarding) get one span per assistant
    turn. With completion_only=False every token carries loss (experiment
    flag only; caller warns).
    """
    if not completion_only:
        return list(input_ids)
    labels = [IGNORE_INDEX] * len(input_ids)
    spans = []
    pos = 0
    while True:
        marker_at = find_subsequence(input_ids, response_marker_ids, pos)
        if marker_at == -1:
            break
        span_start = marker_at + len(response_marker_ids)
        span_end = len(input_ids)
        for instr in instruction_marker_ids:
            at = find_subsequence(input_ids, instr, span_start)
            if at != -1:
                span_end = min(span_end, at)
        spans.append((span_start, span_end))
        pos = span_end
    if last_assistant_only:
        spans = spans[-1:]
    for span_start, span_end in spans:
        for i in range(span_start, span_end):
            labels[i] = input_ids[i]
    return labels


def build_example(input_ids: list[int], *, assistant_turns: int,
                  response_marker_ids: list[int],
                  instruction_marker_ids: list[list[int]],
                  max_seq: int, completion_only: bool = True,
                  last_assistant_only: bool = False) -> dict | None:
    """One training example, or None if the row must be dropped.

    Raises ValueError for rows that cannot be masked safely (marker count
    mismatch -- e.g. marker text inside content, or a template change);
    returns None for overlength rows. Callers count both kinds of drop and
    log them; nothing is ever truncated.
    """
    if len(input_ids) > max_seq:
        return None
    if completion_only:
        found = count_subsequence(input_ids, response_marker_ids)
        if found != assistant_turns:
            raise ValueError(
                f"response marker occurs {found}x but row has "
                f"{assistant_turns} assistant turn(s); refusing to guess "
                "the mask (template change or marker text inside content?)")
    labels = mask_completion_labels(
        input_ids, response_marker_ids, instruction_marker_ids,
        completion_only=completion_only,
        last_assistant_only=last_assistant_only)
    if not any(label != IGNORE_INDEX for label in labels):
        raise ValueError("no token would carry loss (empty assistant span?)")
    assert len(labels) == len(input_ids)
    return {"input_ids": input_ids, "labels": labels,
            "length": len(input_ids)}


def run_self_test() -> None:
    """Pure-logic checks for the masking/drop rules. No GPU or tokenizer:
    synthetic token ids stand in for markers. Run: train_*.py --self-test"""
    resp = [900, 901]          # e.g. <|im_start|> assistant\n
    instr = [[800, 801], [700, 701]]  # user header, system header

    # Single turn: system+user masked, answer + end token trained.
    ids = [700, 701, 1, 2, 800, 801, 3, 900, 901, 10, 11, 999]
    ex = build_example(ids, assistant_turns=1, response_marker_ids=resp,
                       instruction_marker_ids=instr, max_seq=4096)
    assert ex["labels"] == [-100] * 9 + [10, 11, 999], ex["labels"]

    # Multi-turn (onboarding shape): every assistant span trained, the
    # user turn between them masked again.
    ids = [800, 801, 3, 900, 901, 10, 999, 800, 801, 4, 900, 901, 11, 999]
    ex = build_example(ids, assistant_turns=2, response_marker_ids=resp,
                       instruction_marker_ids=instr, max_seq=4096)
    assert ex["labels"] == [-100] * 5 + [10, 999] + [-100] * 5 + [11, 999], \
        ex["labels"]

    # Overlength: dropped (None), never truncated to fit.
    assert build_example(ids, assistant_turns=2, response_marker_ids=resp,
                         instruction_marker_ids=instr,
                         max_seq=len(ids) - 1) is None

    # Marker inside content / template drift: refuse, don't guess.
    try:
        build_example([800, 801, 900, 901, 900, 901, 10], assistant_turns=1,
                      response_marker_ids=resp,
                      instruction_marker_ids=instr, max_seq=4096)
    except ValueError:
        pass
    else:
        raise AssertionError("marker-count mismatch must raise")

    # No assistant span at all: refuse.
    try:
        build_example([800, 801, 3], assistant_turns=1,
                      response_marker_ids=resp,
                      instruction_marker_ids=instr, max_seq=4096)
    except ValueError:
        pass
    else:
        raise AssertionError("empty completion must raise")

    # Experiment flag: full-sequence labels, explicitly requested only.
    ex = build_example(ids, assistant_turns=2, response_marker_ids=resp,
                       instruction_marker_ids=instr, max_seq=4096,
                       completion_only=False)
    assert ex["labels"] == ids
    ex = build_example(ids, assistant_turns=2, response_marker_ids=resp,
                       instruction_marker_ids=instr, max_seq=4096,
                       last_assistant_only=True)
    assert ex["labels"] == [-100] * 12 + [11, 999], ex["labels"]
    print("self-test OK: completion-only masking (single + multi-turn), "
          "overlength drop, marker-mismatch refusal, full-sequence flag.")


# ------------------------------------------------------- dataset building

def probe_markers(family: str, sample_text: str) -> dict:
    """Pick the marker set that matches text rendered by the real tokenizer.
    Abort if none matches -- a wrong guess here silently corrupts the loss."""
    for candidate in FAMILY_MARKERS[family]:
        if candidate["response_part"] in sample_text and \
                any(p in sample_text for p in candidate["instruction_parts"]):
            return candidate
    raise SystemExit(
        f"No known {family} chat-template markers found in rendered sample; "
        "refusing to train with a guessed mask. Rendered sample starts:\n"
        f"{sample_text[:800]}\n"
        "Add the new template's markers to FAMILY_MARKERS in "
        "train_common.py (and check Modelfile stop tokens).")


def encode_rows(rows: list[dict], tokenizer, *, family: str, max_seq: int,
                completion_only: bool, label: str) -> tuple[list[dict], dict]:
    """Render + tokenize + mask every row. Returns (examples, stats).
    Overlength and unmaskable rows are dropped and counted in stats."""
    texts = [
        tokenizer.apply_chat_template(
            row["messages"], tokenize=False, add_generation_prompt=False,
            enable_thinking=False)
        for row in rows
    ]
    markers = probe_markers(family, texts[0])
    print(f"{label}: chat-template markers = {markers['name']} "
          f"(response {markers['response_part']!r})")

    def encode(text: str) -> list[int]:
        # add_special_tokens=False: the chat template already renders BOS /
        # turn tokens; adding specials again would double them.
        return tokenizer(text, add_special_tokens=False)["input_ids"]

    response_ids = encode(markers["response_part"])
    instruction_ids = [encode(p) for p in markers["instruction_parts"]]
    assert response_ids and all(instruction_ids), "marker tokenized to empty"

    examples: list[dict] = []
    stats = {
        "rows": len(rows), "kept": 0, "dropped_overlength": 0,
        "dropped_unmaskable": 0, "max_len_seen": 0,
        "dropped_by_task": Counter(), "kept_by_task": Counter(),
        "example_dropped_ids": [], "total_tokens": 0,
        "completion_tokens": 0,
    }
    for row, text in zip(rows, texts):
        input_ids = encode(text)
        stats["max_len_seen"] = max(stats["max_len_seen"], len(input_ids))
        task = row.get("task", "unknown")
        try:
            example = build_example(
                input_ids,
                assistant_turns=sum(1 for m in row["messages"]
                                    if m["role"] == "assistant"),
                response_marker_ids=response_ids,
                instruction_marker_ids=instruction_ids,
                max_seq=max_seq,
                completion_only=completion_only,
                # Runbook: builder (qwen) loss_on=last_assistant (incl. empty
                # think block); onboard (gemma) loss_on=all_assistant.
                last_assistant_only=(family == "qwen"),
            )
        except ValueError as exc:
            stats["dropped_unmaskable"] += 1
            stats["dropped_by_task"][task] += 1
            if len(stats["example_dropped_ids"]) < 10:
                stats["example_dropped_ids"].append(
                    f"{row.get('id', '?')} (unmaskable: {exc})")
            continue
        if example is None:  # overlength: drop, never truncate
            stats["dropped_overlength"] += 1
            stats["dropped_by_task"][task] += 1
            if len(stats["example_dropped_ids"]) < 10:
                stats["example_dropped_ids"].append(
                    f"{row.get('id', '?')} ({len(input_ids)} tokens)")
            continue
        assert len(example["input_ids"]) <= max_seq
        examples.append(example)
        stats["kept"] += 1
        stats["kept_by_task"][task] += 1
        stats["total_tokens"] += len(input_ids)
        stats["completion_tokens"] += sum(
            1 for label_ in example["labels"] if label_ != IGNORE_INDEX)
    return examples, stats


def report_stats(label: str, stats: dict, *, max_seq: int,
                 completion_only: bool) -> float:
    """Print drop/share numbers; return dropped fraction."""
    rows = stats["rows"]
    dropped = stats["dropped_overlength"] + stats["dropped_unmaskable"]
    frac = dropped / rows if rows else 0.0
    share = (100.0 * stats["completion_tokens"] / stats["total_tokens"]
             if stats["total_tokens"] else 0.0)
    print(f"{label}: rows={rows} kept={stats['kept']} "
          f"dropped_overlength={stats['dropped_overlength']} "
          f"dropped_unmaskable={stats['dropped_unmaskable']} "
          f"({100 * frac:.1f}% dropped at max_seq={max_seq}, "
          f"max row seen={stats['max_len_seen']} tokens)")
    print(f"{label}: kept by task {dict(stats['kept_by_task'])}; "
          f"dropped by task {dict(stats['dropped_by_task'])}")
    print(f"{label}: loss tokens = {stats['completion_tokens']} of "
          f"{stats['total_tokens']} kept tokens ({share:.1f}% "
          f"{'completion-only' if completion_only else 'FULL-SEQUENCE'})")
    if stats["example_dropped_ids"]:
        print(f"{label}: example dropped rows: "
              + "; ".join(stats["example_dropped_ids"]))
    return frac


def filtered_kwargs(cls, kwargs: dict, label: str) -> dict:
    """Drop kwargs the installed version doesn't accept, loudly. HF renames
    options between releases (evaluation_strategy -> eval_strategy);
    callers pass both spellings."""
    params = inspect.signature(cls.__init__).parameters
    if any(p.kind == inspect.Parameter.VAR_KEYWORD for p in params.values()):
        return kwargs
    kept = {k: v for k, v in kwargs.items() if k in params}
    dropped = sorted(set(kwargs) - set(kept))
    if dropped:
        print(f"WARNING: {label} does not accept {dropped} in this version; "
              "dropped. Check the equivalent option name before a long run.",
              file=sys.stderr)
    return kept


class PadCollator:
    """Right-pad pre-tokenized, pre-masked examples. Labels pad to -100 so
    padding never carries loss. (Defined without torch import at module
    level; torch is imported lazily on first call.)"""

    def __init__(self, pad_token_id: int):
        self.pad_token_id = pad_token_id

    def __call__(self, features: list[dict]) -> dict:
        import torch
        width = max(len(f["input_ids"]) for f in features)
        input_ids, labels, attention = [], [], []
        for f in features:
            ids, lab = f["input_ids"], f["labels"]
            pad = width - len(ids)
            input_ids.append(ids + [self.pad_token_id] * pad)
            labels.append(lab + [IGNORE_INDEX] * pad)
            attention.append([1] * len(ids) + [0] * pad)
        return {
            "input_ids": torch.tensor(input_ids, dtype=torch.long),
            "labels": torch.tensor(labels, dtype=torch.long),
            "attention_mask": torch.tensor(attention, dtype=torch.long),
        }


def train(args: argparse.Namespace, *, family: str) -> Path | None:
    if getattr(args, "self_test", False):
        run_self_test()
        return None
    if family not in FAMILY_MARKERS:
        raise SystemExit(f"unknown family {family!r}")
    if not args.completion_only:
        print("WARNING: --no-completion-only: loss on EVERY token including "
              "the system prompt / spec dump. In v0 the answer is ~2.3% of "
              "a change row, so this mostly teaches prompt repetition. "
              "Deliberate experiments only.", file=sys.stderr)
    profile = PROFILES[args.profile]
    set_seeds(args.seed)

    train_rows = load_jsonl(args.data)
    val_rows = load_jsonl(args.val_data) if args.val_data else []
    check_assistant_json(train_rows, args.data)
    if val_rows:
        check_assistant_json(val_rows, args.val_data)
    print(f"dataset={DATASET_VERSION} train rows={len(train_rows)} val rows={len(val_rows)} "
          f"profile={args.profile} base={args.base_model} seed={args.seed} "
          f"max_seq={args.max_seq} completion_only={args.completion_only}")

    if args.dry_run_data:
        # Tokenizer only: proves markers, drop rate and loss share on the
        # real tokenizer before any GPU/model load.
        from transformers import AutoTokenizer
        tokenizer = AutoTokenizer.from_pretrained(args.base_model)
        _, stats = encode_rows(
            train_rows, tokenizer, family=family, max_seq=args.max_seq,
            completion_only=args.completion_only, label="train (dry-run)")
        frac = report_stats("train (dry-run)", stats, max_seq=args.max_seq,
                            completion_only=args.completion_only)
        if val_rows:
            _, vstats = encode_rows(
                val_rows, tokenizer, family=family, max_seq=args.max_seq,
                completion_only=args.completion_only, label="val (dry-run)")
            report_stats("val (dry-run)", vstats, max_seq=args.max_seq,
                         completion_only=args.completion_only)
        if frac > args.max_drop_fraction and not args.allow_high_drop:
            print(f"NOTE: drop fraction {100 * frac:.1f}% exceeds "
                  f"--max-drop-fraction {args.max_drop_fraction}; a real run "
                  "would abort without --allow-high-drop.", file=sys.stderr)
        print("dry-run-data: no model loaded, nothing trained.")
        return None

    # Unsloth MUST be imported before transformers/peft so its patches apply.
    from unsloth import FastLanguageModel
    from datasets import Dataset
    from transformers import Trainer, TrainingArguments

    # dtype=None lets Unsloth pick: fp16 on T4 (no bf16), bf16 on A100.
    model, tokenizer = FastLanguageModel.from_pretrained(
        model_name=args.base_model,
        max_seq_length=args.max_seq,
        dtype=None,
        load_in_4bit=True,
    )
    model = FastLanguageModel.get_peft_model(
        model,
        r=16,
        lora_alpha=16,
        lora_dropout=0,
        target_modules=TARGET_MODULES,
        bias="none",
        use_gradient_checkpointing="unsloth" if profile["gradient_checkpointing"] else False,
        random_state=args.seed,
    )

    train_examples, stats = encode_rows(
        train_rows, tokenizer, family=family, max_seq=args.max_seq,
        completion_only=args.completion_only, label="train")
    drop_frac = report_stats("train", stats, max_seq=args.max_seq,
                             completion_only=args.completion_only)
    if not train_examples:
        raise SystemExit("no train rows left after dropping overlength/"
                         "unmaskable rows; raise --max-seq or fix the data "
                         "(measure with src/token-report.ts).")
    if drop_frac > args.max_drop_fraction and not args.allow_high_drop:
        raise SystemExit(
            f"ABORT: {100 * drop_frac:.1f}% of train rows would be dropped "
            f"at max_seq={args.max_seq} (limit "
            f"{100 * args.max_drop_fraction:.0f}%). Overlength rows are "
            "dropped, never truncated, so this run would silently train on "
            "a subset. Raise --max-seq, shrink prompts in the dataset, or "
            "pass --allow-high-drop if the subset is what you intend.")
    if stats["dropped_unmaskable"]:
        print(f"WARNING: {stats['dropped_unmaskable']} train row(s) dropped "
              "as unmaskable; investigate before trusting this run.",
              file=sys.stderr)

    val_examples = []
    if val_rows:
        val_examples, vstats = encode_rows(
            val_rows, tokenizer, family=family, max_seq=args.max_seq,
            completion_only=args.completion_only, label="val")
        report_stats("val", vstats, max_seq=args.max_seq,
                     completion_only=args.completion_only)
        if not val_examples:
            print("WARNING: all val rows dropped; training without eval.",
                  file=sys.stderr)

    train_ds = Dataset.from_list(train_examples)
    val_ds = Dataset.from_list(val_examples) if val_examples else None

    try:
        import torch
        bf16 = bool(torch.cuda.is_available() and torch.cuda.is_bf16_supported())
    except ImportError:
        bf16 = False

    config_kwargs = dict(
        output_dir=args.out,
        per_device_train_batch_size=profile["batch_size"],
        gradient_accumulation_steps=profile["grad_accum"],
        per_device_eval_batch_size=1,
        warmup_ratio=0.05,
        num_train_epochs=args.epochs,
        learning_rate=args.lr,
        lr_scheduler_type="cosine",
        logging_steps=10,
        optim="adamw_8bit",
        weight_decay=0.01,
        seed=args.seed,
        data_seed=args.seed,
        report_to="none",
        save_strategy="epoch",          # checkpoint every epoch
        eval_strategy="epoch",          # val loss every epoch (newer name)
        evaluation_strategy="epoch",    # older name; filtered if unknown
        prediction_loss_only=True,
        bf16=bf16,
        fp16=not bf16,
        gradient_checkpointing=profile["gradient_checkpointing"],
        gradient_checkpointing_kwargs={"use_reentrant": False},
        group_by_length=args.group_by_length,
        length_column_name="length",
        # Our collator consumes input_ids/labels directly; keep the
        # pre-masked columns exactly as built.
        remove_unused_columns=False,
        dataloader_num_workers=2,
    )
    if val_ds is None:
        config_kwargs.pop("eval_strategy")
        config_kwargs.pop("evaluation_strategy")
    training_args = TrainingArguments(
        **filtered_kwargs(TrainingArguments, config_kwargs,
                          "TrainingArguments"))

    pad_id = tokenizer.pad_token_id
    if pad_id is None:
        pad_id = tokenizer.eos_token_id
    assert pad_id is not None, "tokenizer has neither pad nor eos token"

    trainer_kwargs = dict(
        model=model,
        args=training_args,
        train_dataset=train_ds,
        eval_dataset=val_ds,
        data_collator=PadCollator(pad_id),
    )
    trainer_params = inspect.signature(Trainer.__init__).parameters
    if "processing_class" in trainer_params:
        trainer_kwargs["processing_class"] = tokenizer
    elif "tokenizer" in trainer_params:
        trainer_kwargs["tokenizer"] = tokenizer
    trainer = Trainer(**trainer_kwargs)

    trainer.train(resume_from_checkpoint=args.resume)

    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    # Final adapter + tokenizer at <out>/ root; epoch checkpoints stay in
    # <out>/checkpoint-* for --resume. export_gguf.py takes --adapter <out>.
    model.save_pretrained(str(out))
    tokenizer.save_pretrained(str(out))
    print(f"Done. Adapter saved to {out} (checkpoints inside, if any).")
    print("Next: export_gguf.py, then eval_model.py. Promotion only if the new "
          "model beats the current one on EVERY eval metric (docs/09-testing.md).")
    return out
