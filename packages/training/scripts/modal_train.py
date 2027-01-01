"""Train a Tectonic model on Modal (A100) using the $30/mo free credits.

BEFORE RUNNING -- budget safety, in this order:
  1. In the Modal dashboard, set a workspace budget cap / spend limit FIRST
     (Settings -> Billing). This script's --budget-usd guard is an estimate,
     not a billing control; the dashboard cap is the real stop.
  2. Keep --budget-usd at or under the remaining credit (default 25, under
     the $30/mo credit). The run aborts before starting if the estimated
     cost (rate x --max-hours, +20% buffer) exceeds it.
  3. --max-hours is required: it is both the cost estimate input and the
     hard function timeout, so a hung run cannot burn the whole credit.

Usage (from packages/training/scripts/, with `pip install modal` locally and
`modal token new` done once):
  modal run modal_train.py --which onboard --max-hours 1
  modal run modal_train.py --which builder --max-hours 4 --budget-usd 25
  modal run modal_train.py --which builder --max-hours 4 --gpu A100-80GB

What it does: uploads the SFT JSONL + train scripts to a Modal Volume, runs
train_builder.py / train_onboard.py with --profile a100 on the GPU, then
downloads the adapter (incl. epoch checkpoints) to --download-dir locally.
Dataset: v3.1 (the tectonic-datasets-v3.1.zip bundle; locally
that is packages/training/data/sft/*.jsonl after regenerating/unpacking
v3 — core + train-ready auxiliary mixes; excluded/reference never train).
Training is completion-only (prompt masked) and rows over --max-seq are
dropped + logged by the trainer, never truncated; the remote log's
kept/dropped line is the record of what actually trained. If more than
25% of rows would drop, the trainer aborts unless --allow-high-drop is
passed here deliberately. Measure the dataset first on your machine:
`npx tsx src/token-report.ts` in packages/training.
Data/checkpoints persist on the Volume (`tectonic-training`) between runs,
so a resumed run can pass --resume with the checkpoint path on the Volume.

Honesty notes: syntax-checked only in the dev VM (no Modal account/GPU run).
Modal SDK APIs (Volume batch_upload/read_file/listdir, Function.with_options)
drift; the download/upload code is defensive but verify on first run with the
small onboard model and --max-hours 1 before committing builder hours.
GPU hourly rates below are estimates -- verify at modal.com/pricing.
"""

from __future__ import annotations

import os
import subprocess
import sys
from pathlib import Path

import modal

APP_NAME = "tectonic-training"
VOLUME_NAME = "tectonic-training"
VOL_MOUNT = "/vol"

# Estimated Modal GPU $/hour (VERIFY at modal.com/pricing before relying on
# the guard). Unknown GPUs fall back to the most expensive known rate so the
# estimate errs on the side of aborting.
GPU_USD_PER_HOUR = {
    "T4": 0.59,
    "L4": 0.80,
    "A10G": 1.10,
    "A100-40GB": 2.10,
    "A100-80GB": 2.50,
    "H100": 3.95,
}
COST_BUFFER = 1.20  # +20% for CPU/RAM/storage/egress overhead

# Pinned to match requirements.txt (keep the two in sync). torch comes from
# the base image's CUDA build; Unsloth's docs are the authority on pairing.
PINNED_DEPS = [
    "unsloth==2026.11.13",
    "trl==1.19.0",
    "transformers==5.24.1",
    "datasets==5.2.0",
    "peft==0.22.0",
    "accelerate==1.12.0",
    "bitsandbytes==0.50.2",
]

image = (
    modal.Image.debian_slim(python_version="3.12")
    .apt_install("git")
    .pip_install(*PINNED_DEPS)
)

app = modal.App(APP_NAME)
volume = modal.Volume.from_name(VOLUME_NAME, create_if_missing=True)


def estimate_cost_usd(gpu: str, max_hours: float) -> float:
    rate = GPU_USD_PER_HOUR.get(gpu, max(GPU_USD_PER_HOUR.values()))
    return rate * max_hours * COST_BUFFER


@app.function(
    image=image,
    gpu="A100-40GB",
    volumes={VOL_MOUNT: volume},
    timeout=4 * 60 * 60,  # hard cap; local entrypoint tightens via with_options
)
def train_remote(which: str, data_rel: str, val_rel: str, out_rel: str,
                 base_model: str, epochs: float, lr: float,
                 profile: str, resume: str, max_seq: int = 2560,
                 allow_high_drop: bool = False) -> str:
    """Run the train script inside the Modal container. Paths are relative
    to the Volume mount."""
    script = f"{VOL_MOUNT}/scripts/train_{which}.py"
    cmd = [
        sys.executable, script,
        "--data", f"{VOL_MOUNT}/{data_rel}",
        "--val-data", f"{VOL_MOUNT}/{val_rel}",
        "--out", f"{VOL_MOUNT}/{out_rel}",
        "--profile", profile,
        "--epochs", str(epochs),
        "--lr", str(lr),
        "--max-seq", str(max_seq),
        "--completion-only",  # prompt masked; explicit, never implicit
    ]
    if allow_high_drop:
        cmd += ["--allow-high-drop"]
    if base_model:
        cmd += ["--base-model", base_model]
    if resume:
        cmd += ["--resume", resume]
    print("$", " ".join(cmd), flush=True)
    # cwd=scripts dir so `from train_common import ...` resolves.
    subprocess.run(cmd, cwd=f"{VOL_MOUNT}/scripts", check=True)
    volume.commit()
    return out_rel


def _upload(local_files: list[tuple[Path, str]]) -> None:
    """Upload (local_path, volume_relative_path) pairs to the Volume."""
    with volume.batch_upload(force=True) as batch:
        for local, remote_rel in local_files:
            print(f"upload {local} -> {VOLUME_NAME}:{remote_rel}")
            batch.put_file(str(local), remote_rel)


def _download_tree(remote_rel: str, local_dir: Path) -> int:
    """Recursively download a Volume dir. Returns file count."""
    count = 0
    for entry in volume.listdir(remote_rel):
        # FileEntry shape drifted across SDK versions; read defensively.
        path = getattr(entry, "path", None) or str(entry)
        entry_type = str(getattr(entry, "type", "")).lower()
        name = Path(path).name
        if "dir" in entry_type:
            count += _download_tree(path, local_dir / name)
        else:
            local_dir.mkdir(parents=True, exist_ok=True)
            dest = local_dir / name
            print(f"download {VOLUME_NAME}:{path} -> {dest}")
            with open(dest, "wb") as fh:
                for chunk in volume.read_file(path):
                    fh.write(chunk)
            count += 1
    return count


@app.local_entrypoint()
def main(
    which: str = "onboard",
    data: str = "",
    val_data: str = "",
    base_model: str = "",
    epochs: float = 2.0,
    lr: float = 2e-4,
    gpu: str = "A100-40GB",
    max_hours: float = 0.0,
    budget_usd: float = 25.0,
    download_dir: str = "",
    resume: str = "",
    max_seq: int = 2560,
    allow_high_drop: bool = False,
) -> None:
    """modal run modal_train.py --which onboard|builder --max-hours N

    --max-hours is required (cost estimate + hard timeout). Train onboard
    first to prove the pipeline cheaply, then builder.
    """
    if which not in ("builder", "onboard"):
        raise SystemExit("--which must be builder or onboard")
    if max_hours <= 0:
        raise SystemExit(
            "--max-hours is required: it caps both the cost estimate and the "
            "hard timeout. E.g. --max-hours 1 (onboard) / --max-hours 4 (builder). "
            "Set a budget cap in the Modal dashboard BEFORE running.")
    estimate = estimate_cost_usd(gpu, max_hours)
    print(f"GPU={gpu} max_hours={max_hours} estimated cost "
          f"${estimate:.2f} (incl. {int((COST_BUFFER - 1) * 100)}% buffer) "
          f"vs budget ${budget_usd:.2f}")
    if estimate > budget_usd:
        raise SystemExit(
            f"ABORT: estimated ${estimate:.2f} exceeds --budget-usd "
            f"${budget_usd:.2f}. Lower --max-hours, pick a cheaper --gpu, or "
            "raise the budget deliberately (and check the dashboard cap).")

    scripts_dir = Path(__file__).resolve().parent
    data_dir = scripts_dir.parent / "data" / "sft"
    stem = "builder-model" if which == "builder" else "onboard-model"
    data_path = Path(data) if data else data_dir / f"{stem}-train.jsonl"
    val_path = Path(val_data) if val_data else data_dir / f"{stem}-val.jsonl"
    for path in (data_path, val_path):
        if not path.exists():
            raise SystemExit(f"missing {path} -- generate the SFT data first "
                             "or pass --data/--val-data")

    data_rel = f"data/{data_path.name}"
    val_rel = f"data/{val_path.name}"
    out_rel = f"runs/{which}-v1"
    _upload([
        (data_path, data_rel),
        (val_path, val_rel),
        (scripts_dir / "train_common.py", "scripts/train_common.py"),
        (scripts_dir / f"train_{which}.py", f"scripts/train_{which}.py"),
    ])

    profile = "t4" if gpu.upper().startswith("T4") else "a100"
    fn = train_remote
    try:
        # Tighten GPU + hard timeout to this run's budget. Older SDKs may not
        # support with_options; then the decorator defaults (A100-40GB, 4h)
        # apply -- the estimate above already assumed the requested GPU, so
        # only proceed if they match.
        fn = train_remote.with_options(
            gpu=gpu, timeout=int(max_hours * 3600))
    except Exception as exc:  # noqa: BLE001 - deliberate SDK-drift guard
        if gpu != "A100-40GB" or max_hours > 4:
            raise SystemExit(
                f"with_options unavailable ({exc}) and requested gpu/timeout "
                "differ from decorator defaults (A100-40GB, 4h). Update the "
                "modal SDK or edit the decorator -- refusing to run with a "
                "different cost profile than estimated.") from exc
        print(f"WARNING: with_options unavailable ({exc}); using decorator "
              "defaults A100-40GB / 4h timeout.", file=sys.stderr)

    print(f"dataset=v3.1 (tectonic-datasets-v3) which={which} "
          f"max_seq={max_seq} completion_only=True "
          f"allow_high_drop={allow_high_drop}")
    result = fn.remote(which, data_rel, val_rel, out_rel, base_model,
                       epochs, lr, profile, resume, max_seq,
                       allow_high_drop)
    print(f"Training finished: {VOLUME_NAME}:{result}")

    local_out = Path(download_dir) if download_dir else \
        scripts_dir / "outputs" / f"{which}-modal"
    volume.reload()
    n = _download_tree(result, local_out)
    print(f"Downloaded {n} file(s) to {local_out}")
    print("Next: export_gguf.py --which", which, "--adapter", local_out,
          "--out exports/" + which + "-v1, then eval_model.py. Promotion "
          "only if it beats the current model on EVERY metric (docs/09).")


if __name__ == "__main__":
    print(__doc__)
    print("Run via: modal run modal_train.py --which onboard --max-hours 1")
    if os.environ.get("TECTONIC_MODAL_GPU"):
        print("(TECTONIC_MODAL_GPU is ignored; use --gpu.)")
