# Architecture

## 1. Five layers

```
┌──────────────────────────────────────────────────────────────────────┐
│ 1. Experience     Next.js app: onboarding, module screens, agent dock │
│                   packages/ui + packages/renderer (spec → screens)    │
├──────────────────────────────────────────────────────────────────────┤
│ 2. Agents         packages/agents: onboarding · builder · change ·    │
│                   assistant · import   (no DB writes of their own)    │
├──────────────────────────────────────────────────────────────────────┤
│ 3. Model gateway  packages/model-gateway → Ollama (gemma4, qwen3)     │
│                   JSON-schema "format", retries, timing, call log     │
├──────────────────────────────────────────────────────────────────────┤
│ 4. Deterministic  packages/core: schema validate · rule guard ·       │
│    core           dependency closure · migration planner · dry run ·  │
│                   spec registry (versions) · posting engine · audit   │
├──────────────────────────────────────────────────────────────────────┤
│ 5. Data           PostgreSQL 16 (RLS per tenant, pgvector) · MinIO/S3 │
│                   pg-boss queue                                       │
└──────────────────────────────────────────────────────────────────────┘
```

Data flows **down only through layer 4**. Agents call core functions; they never get a DB handle.

## 2. Request paths

**Human action (e.g. post a journal):** React form → server action `postJournal(input)` → Zod parse → `withTenant(ctx, tx => journals.post(tx, input))` → permission check → posting engine → audit → revalidate path.

**Agent change (e.g. "add a lot field"):**
```
composer → POST /api/agent/change (stream)
  → changeAgent.propose(spec, request)            # model-gateway, format=ModulePatch schema
  → core.safeApply.check(patch)                   # schema → rules → dry run (no commit)
       fail → feedback to model, retry ≤ 2 → else ask owner a question
  → UI shows diff + checks + sample preview
owner presses Publish → POST /api/specs/:module/versions {patchId}
  → core.safeApply.commit(patchId)                # re-runs checks, applies migration in tx, new spec version, audit
```

**Agent question (assistant):** composer → `/api/agent/chat` (SSE) → assistant loop with read tools (each tool = a core query run under the user's permissions) → answer + cited record ids → optional action card → user approves → same server action a human uses.

## 3. Multi-tenancy

- One database, shared schema, `tenant_id uuid not null` on every business table, RLS policy `tenant_id = current_setting('app.tenant_id')::uuid`.
- App connects as role `app_user` (no `BYPASSRLS`). Migrations run as `app_owner`.
- `withTenant(ctx, fn)` opens a transaction and runs `select set_config('app.tenant_id', $1, true)` and `set_config('app.user_id', $2, true)` first.
- Enterprise plan: same code, dedicated database (connection string per tenant in `tenants.db_url`).

## 4. Spec-driven modules

- The **module library** (`packages/modules/<name>`) ships for each module: base `ModuleSpec` JSON (entities, fields, screens, workflows, permissions, postings), SQL migrations for its base tables, services (TypeScript business logic), and tests.
- A tenant's **effective spec** = base spec + the tenant's accepted patches, stored as versions in `module_specs`.
- **Custom fields** added by patches live in a `custom jsonb` column on each entity table (validated against the spec) — no runtime DDL for MVP. Promoted to real columns by an offline migration if needed. A new **custom entity** (e.g. "Dye house lots") is stored in the generic `custom_records` table keyed by `(tenant_id, entity_key)`.
- The renderer reads the effective spec + `ScreenCfg` and renders pages; services read the spec to validate custom fields.

## 5. App routes (Next.js App Router)

```
app/
  (marketing)/page.tsx                    landing  → design/screens-extra/landing/Main
  (marketing)/waitlist/page.tsx           waitlist
  (auth)/sign-in, sign-up, verify
  onboarding/[step]/page.tsx              steps 01–10 → Onboarding_01…10
  [tenant]/                               app shell (App_Sidebar + App_Topbar)
    page.tsx                              workspace home (module grid + agent briefing)
    sales/ (dashboard, pipeline, customers, customers/[id], quotes, quotes/[id], invoices, invoices/[id])
    pos/   (register, register/payment, orders, shifts, shifts/[id]/close)
    inventory/ (dashboard, products, products/[id], stock, movements, transfers/new, counts, counts/[id], reorder)
    purchasing/ (dashboard, requisitions, rfqs, rfqs/[id]/compare, orders, orders/[id], receipts/[id], bills, suppliers)
    finance/ (dashboard, accounts, journals, journals/[id], trial-balance, close)
    reports/ (catalogue, ask, builder, scheduled, [reportId])
    settings/ (company, users, roles, branding, modules, modules/[key]/builder, integrations, audit, billing)
    people/ manufacturing/ projects/ service/   (later; screens exist)
  api/
    agent/onboard  agent/plan  agent/change  agent/chat  agent/import   (streaming)
    specs/[module]/versions   specs/[module]/restore
    import/upload  files/[id]
    cron/scheduled-reports
```

Exact screen → route mapping: `docs/05-screens-and-ui.md` §4.

## 6. Model gateway

```ts
interface ModelCall<T> {
  model: 'onboarding' | 'builder' | 'teacher';       // resolved to an Ollama tag via env
  system: string; messages: ChatMsg[];
  schema?: JSONSchema;                                 // → Ollama `format`
  temperature?: number;                                // builder 0.1, onboarding 0.6
  timeoutMs?: number;                                  // builder 15000
}
callJson<T>(c: ModelCall<T>, zod: ZodType<T>): Promise<{ data: T; ms: number; tokens: number }>
```
- Calls `POST {OLLAMA_URL}/api/chat` with `format: schema`, `stream: false` (or `true` for chat text), `options: { temperature, num_ctx: 8192 }`, `keep_alive: '30m'`.
- Parses with Zod; on parse failure (should not happen with `format`) retries once.
- Logs every call to `ai_calls` (tenant, agent, model tag, ms, tokens, outcome; prompt/response kept 30 days).
- Env: `OLLAMA_URL`, `MODEL_ONBOARDING=gemma4:e4b`, `MODEL_BUILDER=qwen3:14b`, `MODEL_TEACHER=qwen3:32b`. After fine-tuning, swap to `tectonic-onboard:v1`, `tectonic-builder:v1` (GGUF + Modelfile).
- Qwen3: add `/no_think` to the system prompt for builder JSON calls (or `think: false`), to keep latency low.

## 7. Deployment

- Local: `docker compose up` (postgres:16 + pgvector, minio, mailpit) + Ollama on the host.
- Prod: AWS me-central-1 (UAE) — EC2 g5/g6 (24 GB GPU) for Ollama, ECS/EC2 for Next.js, RDS PostgreSQL, S3, KMS, CloudWatch. Nightly snapshots, PITR 7 days.
- CI: GitHub Actions — lint, typecheck, unit, e2e (Playwright against docker compose), and `eval --suite smoke` (30 cases) on PRs touching `packages/agents` or `model-gateway`.

## 8. Security

Auth.js sessions (httpOnly, SameSite=Lax), CSRF protection by server actions, rate limits on auth and agent routes, Argon2id for passwords if used, file uploads virus-scanned (clamav) and size-limited (20 MB), signed S3 URLs, secrets via env/KMS, CSP headers. Agent tools are allow-listed; the model never sees other tenants' data; prompt injection in imported documents is neutralised by the rule that agent output is data (a patch or a proposed action) that a human approves.
