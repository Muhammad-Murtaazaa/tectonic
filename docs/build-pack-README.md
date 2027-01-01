# Tectonic — build pack

Everything an AI coding agent (Claude Code, Codex, Cursor, Aider + Qwen…) needs to build Tectonic end to end: product requirements, architecture, data model, JSON schemas, AI agent prompts, the full design system and all 86+ screen designs, and a milestone plan with acceptance tests.

## How to use

1. Copy the contents of this folder into the root of your repo (keep the folder names).
2. Open your coding agent in the repo and give it the kickoff prompt below.
3. Review each milestone's PR against its acceptance tests before saying "next".

## Kickoff prompt (paste to your agent)

```
Read AGENTS.md fully, then docs/01-PRD.md, docs/02-architecture.md and docs/08-build-plan.md.
We are building Tectonic in this repo. Start with milestone M0 only.
First, restate M0's goal and acceptance tests and list the files you will create.
Then implement it, run the acceptance tests, and stop. Do not start M1 until I say so.
Follow the golden rules in AGENTS.md at all times; record any decision in docs/10-decisions.md.
```
For each next milestone: `Continue with milestone M<n>. Same process: restate, list files, implement, run the acceptance tests, stop.`

## Contents

| Path | What |
| --- | --- |
| `AGENTS.md` / `CLAUDE.md` | Rules, stack, repo layout, commands, definition of done |
| `docs/01-PRD.md` | Product requirements: users, journeys, FR1–FR11 with acceptance criteria, modules, NFRs, plans |
| `docs/02-architecture.md` | Layers, request paths, tenancy, routes, model gateway, deployment, security |
| `docs/03-data-model.md` | Every table, ledger and stock rules, RLS, numbering, seed data |
| `docs/04-module-dsl.md` | BusinessProfile, ModulePlan, ModuleSpec, ModulePatch, ScreenCfg — with the change allow-list |
| `docs/05-screens-and-ui.md` | How to port the designs; block catalogue; screen → route index for all screens |
| `docs/06-ai-agents.md` | Onboarding, builder, change, assistant, import agents: prompts, tools, SafeApply algorithm |
| `docs/07-api.md` | Route handlers and server actions |
| `docs/08-build-plan.md` | Milestones M0–M9 with tasks and acceptance tests |
| `docs/09-testing.md` | Metrics, frozen test sets, demo script, unit/e2e strategy |
| `docs/10-decisions.md` | Decision log |
| `schemas/` | JSON Schemas (draft 2020-12) + valid examples |
| `design/` | Design system, 86 module screens + `screens.json`, finance and landing designs, brand |

## Local models

Your Ollama models: the app reads tags from env. Pull what the docs assume:
```
ollama pull qwen3:14b     # builder / change / assistant
ollama pull gemma4:e4b    # onboarding
ollama pull qwen3:32b     # teacher + baseline (you have this)
```
If your coding agent itself runs on a local model (Qwen 32B via Aider/Continue/OpenHands), give it one milestone — or one task inside a milestone — at a time; local models lose the thread on long tasks.
