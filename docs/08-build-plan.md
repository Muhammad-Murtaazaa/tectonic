# Build plan

Ten milestones, in order. Each is one PR (or a short series). Do not start a milestone until the previous one's acceptance tests pass. Rough sizing assumes one AI agent with a human reviewing; adjust freely.

| # | Milestone | Depends on | Size |
| --- | --- | --- | --- |
| M0 | Repo, tooling, infra | — | S |
| M1 | Design system + renderer | M0 | L |
| M2 | Auth, tenants, roles, settings, audit | M0 | M |
| M3 | Onboarding + builder agents + module installer | M1, M2 | L |
| M4 | Finance & GL + Inventory | M3 | L |
| M5 | Sales & CRM | M4 | M |
| M6 | Purchasing | M4 | M |
| M7 | Point of sale | M4, M5 | M |
| M8 | Change agent + SafeApply + Module builder, assistant, import, reports | M4–M7 | L |
| M9 | Hardening, eval harness, landing, deploy | all | M |

---

## M0 — Repo, tooling, infra

Tasks
- pnpm + Turborepo monorepo with the layout in `AGENTS.md`; TypeScript strict; ESLint + Prettier; Vitest; Playwright.
- `docker-compose.yml`: postgres:16 with pgvector, minio, mailpit. `.env.example` with every variable (DB, `OLLAMA_URL`, model tags, S3, auth secret).
- `packages/db`: Drizzle config, first migration (tenants, users, memberships, roles, audit_log, doc_sequences), `enableTenantRls()` helper, `withTenant()`.
- `packages/model-gateway`: `callJson` + `chatStream` against Ollama; `/api/health` reports Ollama and model availability.
- GitHub Actions: lint, typecheck, unit, e2e.
- Copy this build pack into the repo root (`docs/`, `design/`, `schemas/`, `AGENTS.md`, `CLAUDE.md`).

Acceptance
- `pnpm i && docker compose up -d && pnpm db:migrate && pnpm dev` works from a clean clone; `/api/health` returns `{db:"ok", ollama:"ok", models:["gemma4:e4b","qwen3:14b"]}`.
- Test: `callJson` with the ModulePlan schema against the live builder model returns a schema-valid object.
- Test: RLS coverage check passes (every table with `tenant_id` has a policy).

## M1 — Design system + renderer

Tasks
- Load `tokens.css`, fonts, theme switch; port all 44 components from `design/system/components` to `packages/ui` (props per `index.d.ts`), each with a Storybook-lite page at `/dev/ui`.
- `packages/renderer`: `<Page cfg>` + `<Block>` for all 30 block types and all cell formats (`docs/05` §3), ported from `P_Page`/`P_Block`.
- App shell: Sidebar, Topbar, agent dock placeholder, `app` / `bare` / `pos` shells.
- `/dev/screens/[name]` renders every entry in `design/screens.json`.

Acceptance
- All 86 screens render at `/dev/screens/*` without console errors in dark and light (Playwright loops through `screens.json`, screenshots saved as CI artifacts).
- `screens.json` entries validate against `schemas/screen-cfg.schema.json` (test).
- No hex colour literals in `packages/ui` or `packages/renderer` (lint rule / grep test).
- Keyboard: tab order reaches every button in `Inventory_02_Products`; focus ring visible.

## M2 — Auth, tenants, roles, settings, audit

Tasks
- Auth.js email OTP; sign-up creates user; tenant created at end of onboarding (M3) — until then a "draft tenant".
- Roles with permission matrix (`Settings_03_Permissions`), invites (`Settings_02_Users`), company (`Settings_01_Company`), branding (`Settings_04_Branding`), audit log screen (`Settings_07_Audit`), billing screen with plan limits (`Settings_08_Billing`, manual).
- `can(user, 'finance.journal', 'approve')` helper used by server actions, pages and agent tools.
- Audit middleware: `audited(tx, action, entity, before, after)`.

Acceptance
- e2e: owner invites a cashier; cashier signs in, sees only POS in the sidebar; visiting `/finance` shows the no-permission state.
- Test: tenant A cannot read tenant B's rows even with a forged id (direct SQL as `app_user`).
- Test: every server action writes an audit row (meta-test iterates registered actions).

## M3 — Onboarding + builder + installer

Tasks
- Screens `Onboarding_01`–`09` (bare shell), voice input via Whisper endpoint (or Web Speech fallback flag).
- Onboarding agent (`docs/06` §2) with profile draft storage and the confirm card.
- Builder agent + `core.plan.normalize` (catalogue check, dependency closure, settings validation) → `Onboarding_04_Modules` with reasons and toggles.
- Installer: creates tenant, locations, roles, installs selected modules (base spec v1 into `module_specs`, chart of accounts template, default settings, doc sequences), streams steps to `Onboarding_07_Building`; seeds 3 "first tasks" on `Onboarding_09_Live`.
- Module library skeleton: `packages/modules/<key>/spec.json` for the 5 MVP modules (+ placeholder specs for the 4 later ones).

Acceptance
- e2e (with the real models): the Rehman Textile script (`docs/09-testing.md` §3) in Roman Urdu reaches a live workspace with finance, inventory, purchasing, sales, pos in ≤ 10 agent turns.
- Test: plan normalizer adds `inventory` and `finance` when the model returns only `pos`.
- Test: an onboarding reply to a Urdu-script message is in Urdu script (language detector).
- Builder call p95 ≤ 8 s over 20 runs on the dev GPU (logged).

## M4 — Finance & GL + Inventory

Tasks
- Finance pages from `design/screens-extra/finance` incl. all states; posting engine (`post()`), periods, reversal, trial balance, ledger drill-down, period close checklist, PK SME chart templates (trading, retail, manufacturing).
- Inventory pages `Inventory_01`–`08`; products, UoM conversions (bale = 170 kg), warehouses/bins, lots, moves, transfers, counts with variance posting (Dr/Cr inventory adjustment), reorder suggestions; moving-average costing.

Acceptance
- Property test: 1,000 random postings → trial balance debits = credits; editing a posted line throws; posting into a locked period returns `PERIOD_LOCKED`.
- e2e: create product in bales, receive 100 bales (via a manual receipt move), transfer 20 to Lahore, count Lahore with variance −2, post → stock and GL both updated; values match `avg_cost`.
- Empty/loading/error states of Accounts match the design files.

## M5 — Sales & CRM

Tasks: `Sales_01`–`09`; pipeline board with drag; quotes → orders → deliveries → invoices → payments; credit limit check; overdue list; invoice PDF (tenant logo); postings per PRD §8.2.
Acceptance
- e2e J5: deal → quote → order → partial delivery → invoice → part payment → AR ageing shows the remainder; GL balanced; stock reduced; COGS posted at avg cost.
- Exceeding a customer's credit limit requires approval.

## M6 — Purchasing

Tasks: `Purchasing_01`–`08`; requisition → RFQ compare (`Purchasing_03_RFQ`) → PO with approval threshold rule from the spec → GRN partial → bill with 3-way match → payment.
Acceptance
- e2e J4 with PO of PKR 650,000 needs owner approval (threshold 500,000 set during onboarding); partial GRN 60%; bill quantity > received flags `variance`; GL: GRNI cleared on bill.

## M7 — Point of sale

Tasks: `POS_01`–`07`; register with product grid + barcode search, cart, payment (cash/card/bank/split, change), receipt (print CSS 80 mm), customer attach, orders, shift close with cash count, day end posting; offline queue (IndexedDB + `clientUuid` idempotency).
Acceptance
- e2e J3: open shift (float 5,000) → 3 sales (one split) → refund one → close with counted cash → variance computed → day end posts one journal per payment method; stock reduced.
- Offline: disconnect network for 2 min, make 2 sales, reconnect → synced once, no duplicates.
- Register usable with keyboard only (`/` search, Enter add, `F2` pay).

## M8 — Change agent, Module builder, assistant, import, reports

Tasks
- SafeApply (`docs/06` §4) in `packages/core` with full unit tests per trap category; `Onboarding_10_ModuleBuilder` screen (chat + live preview + checks + Publish), version history and restore (in `Settings_05_Modules`).
- Custom fields appear in list, form, import mapping and reports without deploy; custom entities get auto list/record/form screens from the spec.
- Assistant agent with tools + ActionCards in the agent dock and `Reports_03_Ask`.
- Import agent (CSV/XLSX + bill photo OCR).
- Reports: `Reports_01`–`06`, P&L, balance sheet, stock valuation, AR/AP ageing, sales by product/customer; PDF/XLSX export; scheduled email.

Acceptance
- `pnpm eval --suite change` on the frozen set: 0 / 60 traps applied; ≥ 95% of 120 valid changes applied; 100% schema-valid.
- e2e J2: "track cost per lot for 3 outside dye houses" → patch preview → Publish → field visible on products form → Restore v6 → field gone from UI, data kept in `custom`.
- Assistant: "Which customers pay slowest?" answers from real data with cited invoices; Cashier asking for profit gets the permission message.
- Import: 500-row product sheet with 3 bad rows → 497 created, 3 reported.

## M9 — Hardening, eval harness, landing, deploy

Tasks: `packages/eval` CLI with all suites and an HTML report; admin console (model versions, eval scores, promotion; module library versions); landing + waitlist pages; Urdu translations complete; accessibility pass (axe in Playwright); performance pass (p95 page < 2 s with seed data); backups; AWS deploy scripts (Terraform or CDK); runbook.
Acceptance
- All metrics in `docs/09-testing.md` §1 reported; axe: 0 serious violations on the 20 most used pages; Lighthouse performance ≥ 85 on dashboard; restore-from-backup drill documented.

## Later milestones (after MVP)

M10 People (`People_01`–`08`, payroll with Pakistani tax slabs and EOBI) · M11 Manufacturing (`Manufacturing_01`–`08`, BOM explosion, work orders consuming stock, WIP postings) · M12 Projects (`Projects_01`–`07`) · M13 Service desk (`Service_01`–`07`) · FBR POS integration · WhatsApp notifications · mobile PWA polish.
