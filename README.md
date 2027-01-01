# Tectonic

A conversational AI platform that composes modular ERP systems for small and medium
businesses. An owner describes the business in English, Urdu or Roman Urdu; Tectonic
composes an ERP from tested modules (Finance, Sales & CRM, Inventory, Purchasing,
Point of sale, plus People/Manufacturing/Projects/Service previews); an agent inside
the ERP answers questions and proposes changes that are validated, dry-run and approved
before they apply. **The AI proposes; code decides.**

Built from the supplied build pack in this repo: `docs/` (PRD, architecture, data
model, module DSL, screens, AI agents, API, build plan M0–M9, testing, decisions;
original pack README at `docs/build-pack-README.md`), `design/` (design system, 86
screen configs, finance + landing designs, brand), `schemas/` (JSON Schemas +
examples). See `PROGRESS.md` for the build ledger, `CONTRACTS.md` for internal conventions, `docs/runbook.md` for ops.

## Run it

```bash
npm install
npm run db:seed     # demo tenants into data/tectonic.json
npm run dev         # http://localhost:3000
```

Other commands (all defined in root `package.json`): `npm test` (Vitest),
`npm run test:watch`, `npm run typecheck`, `npm run lint` (no-hex token audit
over `packages/ui/src` + `packages/renderer/src` only), `npm run build`,
`npm start`, `npm run eval -- --suite all` (suites: builder, change, onboard,
smoke, all), `npm run db:migrate` (prints a note only — the embedded store
needs no migration; it does not apply the Postgres SQL), `npm run smoke`, `npm run screenshots`, and
`npm run e2e` (an alias for the same CDP smoke harness, **not** Playwright).
`smoke`/`screenshots` need a running app plus `DEMO_EMAIL`/`DEMO_PASSWORD` in
the environment; see `docs/runbook.md` §6 for the Chromium loopback caveat.
As of 2026-12-25 `screenshots/` is empty — no screenshot set has been captured
in the build VM yet, so do not cite one as proof.

Environment variables the code actually reads today: `TECTONIC_DATA_FILE`,
`OLLAMA_URL`, `MODEL_ONBOARDING`/`MODEL_BUILDER`/`MODEL_TEACHER` (model tags,
with defaults), `WHISPER_URL`/`WHISPER_API_KEY`/`WHISPER_MODEL` (voice
transcription), and `NODE_ENV`. `DATABASE_URL`, `AUTH_SECRET`, `S3_*` and
`SMTP_URL` in `.env.example` are target-stack placeholders; no code reads
them yet.

## Demo login (local only)

Tenant **Rehman Textile Mills** (`/rehman`), users per role:
`owner@rehman.example`, `manager@rehman.example`, `accountant@rehman.example`,
`cashier@rehman.example`, `storekeeper@rehman.example`, `viewer@rehman.example`.
Second tenant **Al-Noor Pharmacy** (`/alnoor`): `owner@alnoor.example`,
`manager@alnoor.example`, `cashier@alnoor.example`.
Password for all demo users: `<set locally - see runbook>`
Change or remove these before any shared deployment. Email OTP sign-in also works;
outside production the OTP response includes a `devCode` for local testing.

## Architecture in one paragraph

Next.js 15 App Router (`apps/web`) over workspace packages: `schemas` (Zod),
`core` (deterministic store, posting/stock engines, SafeApply rule guard + dry run,
spec registry, permissions, audit, services), `modules` (9 module specs + PK SME
chart templates), `ui` (44 design-system components), `renderer` (ScreenCfg →
pages, all 30 block types), `model-gateway` (Ollama client), `agents`
(onboarding, builder, change, assistant, import — deterministic fallbacks that work
with no GPU; the Ollama gateway is used only when `OLLAMA_URL` is set and
reachable, with tags from `MODEL_*` defaulting to `qwen3:14b`/`gemma4:e4b`, `db`
(Postgres/Drizzle-style schema, SQL migrations, RLS policies), `eval` (builder/
change/onboard/smoke suites). Money is integer minor units; posted documents are
immutable and corrected by reversal; every mutation is audited and tenant-scoped;
AI changes are RFC 6902 patches through schema → rule guard → dry run → approval →
versioned commit, with restore.

## Honest limitations of this build

- Runtime persistence is an embedded JSON store (`data/tectonic.json`); the Postgres
  schema, migrations and RLS policies ship in `packages/db` and are coverage-tested
  by parsing, but were not applied to a live Postgres in the build VM (no Docker).
- Agents run deterministic fallbacks by default; model metrics require an Ollama
  GPU host. `/api/health` reports the real state.
- People, Manufacturing, Projects and Service are design previews (labelled in
  UI, gated to tenants where the module is installed and the role may view it),
  per PRD later-module scope; their screens render sample design data, not
  tenant records. The five MVP modules are the functional ones.
- Auth is custom email+OTP+credentials (ADR 12); billing is manual-invoice stub;
  scheduled reports deliver in-app notifications; XLSX export is CSV content.
- No deployment was performed. See `docs/runbook.md` for the AWS/Ollama target.
