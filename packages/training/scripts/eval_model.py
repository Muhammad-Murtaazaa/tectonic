"""Run the frozen Tectonic eval suite against candidate Ollama models.

Sets MODEL_BUILDER / MODEL_ONBOARDING / OLLAMA_URL from args and runs
`npm run eval -- --suite all` in the repo root, propagating its exit code.

PROMOTION RULE (docs/09-testing.md, docs/06 section 8): a fine-tuned model
(e.g. tectonic-builder:v1) is promoted ONLY if it beats the current model on
EVERY metric in the suite -- module F1, schema validity, trap rejection,
latency. Winning on average is not enough; one regressed metric blocks
promotion. Run the suite once against the current models for the baseline,
then once against the candidates, and compare metric by metric.

Examples:
  # baseline (current serving models)
  python eval_model.py --builder qwen3:14b --onboard gemma4:e4b
  # candidate
  python eval_model.py --builder tectonic-builder:v1 --onboard tectonic-onboard:v1
  # extra args after -- are forwarded to the eval CLI
  python eval_model.py --builder tectonic-builder:v1 -- --suite builder
"""

from __future__ import annotations

import argparse
import os
import shutil
import subprocess
import sys
from pathlib import Path


def main() -> int:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--builder", default=None,
                   help="Ollama tag for MODEL_BUILDER, e.g. tectonic-builder:v1")
    p.add_argument("--onboard", default=None,
                   help="Ollama tag for MODEL_ONBOARDING, e.g. tectonic-onboard:v1")
    p.add_argument("--ollama-url", default="http://localhost:11434",
                   help="OLLAMA_URL (default: %(default)s)")
    p.add_argument("--suite", default="all", help="eval suite (default: all)")
    p.add_argument("--repo-root", default=None,
                   help="repo root containing package.json "
                        "(default: three levels above this script)")
    p.add_argument("extra", nargs=argparse.REMAINDER,
                   help="args after -- forwarded to the eval CLI")
    args = p.parse_args()

    # scripts/ -> training/ -> packages/ -> repo root
    repo_root = Path(args.repo_root) if args.repo_root else \
        Path(__file__).resolve().parents[3]
    if not (repo_root / "package.json").exists():
        raise SystemExit(f"no package.json in {repo_root} -- pass --repo-root")

    env = dict(os.environ)
    if args.builder:
        env["MODEL_BUILDER"] = args.builder
    if args.onboard:
        env["MODEL_ONBOARDING"] = args.onboard
    if args.ollama_url:
        env["OLLAMA_URL"] = args.ollama_url

    extra = args.extra[1:] if args.extra[:1] == ["--"] else args.extra
    npm = shutil.which("npm.cmd") or shutil.which("npm") or "npm"
    cmd = [npm, "run", "eval", "--", "--suite", args.suite, *extra]
    print(f"MODEL_BUILDER={env.get('MODEL_BUILDER', '(unset)')}")
    print(f"MODEL_ONBOARDING={env.get('MODEL_ONBOARDING', '(unset)')}")
    print(f"OLLAMA_URL={env.get('OLLAMA_URL', '(unset)')}")
    print(f"$ {' '.join(cmd)}   (cwd={repo_root})")
    print("Promotion only if the candidate beats the current model on EVERY "
          "metric (docs/09-testing.md).")
    return subprocess.run(cmd, cwd=repo_root, env=env).returncode


if __name__ == "__main__":
    sys.exit(main())
