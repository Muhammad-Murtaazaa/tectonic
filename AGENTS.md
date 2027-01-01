# AGENTS.md — instructions for the coding agent building Tectonic

You are building **Tectonic**: a conversational AI platform that builds modular ERP systems for small and medium businesses (SMEs) from natural-language requirements. An owner describes the business in English, Urdu or Roman Urdu; Tectonic composes an ERP from tested modules; an agent inside the ERP answers questions and proposes changes that are validated, dry-run and approved before they apply.

Read this file completely before writing code. Then read, in order:

1. `docs/01-PRD.md` — what to build and why, with acceptance criteria.
2. `docs/02-architecture.md` — how the system fits together.
3. `docs/08-build-plan.md` — the milestones. **Work one milestone at a time, in order.**
4. The doc each milestone points to (data model, module DSL, screens, AI agents, API).

## Golden rules (never break these)

1. **The AI proposes; code decides.** No model output ever writes to the database directly. Every AI change is a `ModulePatch` (JSON) that passes the safety pipeline in `docs/06-ai-agents.md` §4 — schema → rule guard → dry run → human approval → versioned commit. Business records the assistant creates go through the same service functions a human's click uses, with a confirmation step.
2. **Compose, don't generate.** Never generate application code at runtime. Modules are data (`ModuleSpec`, see `docs/04-module-dsl.md`) rendered by a fixed, tested renderer.
3. **Tenant isolation is enforced by the database.** Every business table has `tenant_id` and a PostgreSQL row-level-security policy. Every request sets `app.tenant_id` in the transaction. Never rely on application `WHERE` clauses alone.
4. **Money and stock are never edited, only reversed.** Posted journal entries, invoices, stock moves and POS orders are immutable. Corrections are reversing documents. Amounts are `numeric(18,2)` (quantities `numeric(18,4)`), never floats.
5. **Use the design system, never raw styles.** Colours, radii, spacing and type come from `design/system/tokens.css` variables. No hex codes in components. Build screens from the components in `design/system/components` (ported to React + TypeScript) and the block types in `docs/05-screens-and-ui.md`. Both themes (dark default, light) must work.
6. **Everything is audited.** Every mutation (human or agent) writes an `audit_log` row: actor, actor type (`user` | `agent` | `system`), action, entity, before/after diff, request id.
7. **Tests prove each milestone.** A milestone is done only when its acceptance tests in `docs/08-build-plan.md` pass in CI.

## Stack (decided — do not substitute without writing an ADR in `docs/10-decisions.md`)

| Layer | Choice |
| --- | --- |
| App | Next.js 15 (App Router), React 18/19, TypeScript `strict` |
| Styling | CSS variables from `tokens.css` + CSS Modules (or Tailwind configured to read the CSS variables only) |
| Validation | Zod (all schemas in `packages/schemas`, generated from / kept in sync with `schemas/*.json`) |
| Database | PostgreSQL 16 + row-level security, `pgvector` for search |
| ORM / SQL | Drizzle ORM + drizzle-kit migrations (SQL-first, RLS-friendly) |
| Auth | Auth.js (credentials + email OTP), sessions in DB |
| Jobs | pg-boss (Postgres-backed queue) for agent runs, imports, reports |
| AI serving | Ollama (local) behind a `model-gateway` package; JSON-schema `format` for constrained output |
| Models | Builder: `qwen3:14b` (fine-tuned later, LoRA); Onboarding: `gemma4:e4b` (fine-tuned later); Teacher/baseline: `qwen3:32b` |
| Files | S3-compatible storage (MinIO locally) |
| Tests | Vitest (unit), Playwright (e2e), an `eval` CLI for model tests |
| Monorepo | pnpm workspaces + Turborepo |

## Repository layout to create

```
apps/web/                 Next.js app (UI + route handlers + server actions)
packages/schemas/         Zod schemas: BusinessProfile, ModuleSpec, ModulePlan, ModulePatch, ScreenCfg
packages/db/              Drizzle schema, migrations, RLS policies, seed scripts
packages/core/            Deterministic core: validator, rule guard, migration planner, dry run, spec registry, posting engine
packages/modules/         The tested module library: finance, sales, inventory, purchasing, pos (+ later people, manufacturing, projects, service)
packages/ui/              Design-system components ported from design/system/components (React + TS)
packages/renderer/        Renders a ScreenCfg / ModuleSpec into pages using packages/ui blocks
packages/model-gateway/   Ollama client, prompt templates, JSON-schema constrained calls, retries, logging
packages/agents/          Onboarding, builder, change, assistant, import agents (use model-gateway + core)
packages/eval/            Frozen test sets runner + metrics (module F1, schema validity, trap rejection, latency)
docs/ design/ schemas/    This build pack (keep it in the repo; update docs when behaviour changes)
```

## Commands (make these work in M0)

```
pnpm install
pnpm dev                  # web on :3000, needs docker compose up (postgres, minio) and ollama running
pnpm db:migrate           # apply migrations + RLS policies
pnpm db:seed              # demo tenant "Rehman Textile Mills" (docs/09-testing.md)
pnpm test                 # unit tests
pnpm e2e                  # Playwright
pnpm eval --suite builder # model evaluation against frozen test sets
pnpm lint && pnpm typecheck
```

## How to work

- Start each milestone by restating its goal and acceptance tests, then list the files you will touch.
- Small commits, conventional messages (`feat(inventory): stock transfer`). One milestone = one branch / PR.
- When a design file and this pack disagree, the **PRD wins on behaviour**, the **design files win on look**. Write the conflict into `docs/10-decisions.md`.
- When something is ambiguous, choose the simplest option that satisfies the acceptance tests, and record it in `docs/10-decisions.md`.
- Never invent new colours, fonts, radii or icons. Missing icon → take it from Lucide at stroke 1.5.
- Copy is part of the spec: follow the voice rules in `design/system/README.md` ("Content fundamentals"). Buttons are verb-first ("Draft PO"), no "Submit", no emoji, the agent speaks in first person with real counts.
- Currency default PKR, fiscal year July–June, dates `02 Nov 2026` on records, ISO in tables. Urdu UI is right-to-left.

## Definition of done (every milestone)

- Acceptance tests in `docs/08-build-plan.md` pass; `pnpm lint typecheck test` green.
- Screens match their design file in both themes at 1440 px (and are usable at 1024 px).
- Keyboard focus visible on every control; no console errors.
- Every new mutation is audited and tenant-scoped (a test proves a second tenant cannot read it).
- Docs updated if behaviour changed.
