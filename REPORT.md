# Tectonic build report

Built 2026-12-25 from `tectonic-build-pack.zip` in full parallel mode:
25 initial build streams, then a 50-agent Phase B/C QA swarm (waves
16 + 12 + 22) plus one fix-wave agent. Every QA agent reported defects
found/fixed/remaining; roughly 600 grouped defects were fixed across the
waves. Coordinator integrated shared files and serialized installs,
builds and gates.

## Live preview

- Landing: https://tectonic.omnysync.com/
- Demo software: https://tectonic.omnysync.com/sign-in
  (demo login is documented in `README.md` only; change it before any
  shared or production use)
- Deployed on the OmnySync VPS under PM2 (`tectonic`, port 3120)
  behind Caddy, data file at `/var/www/tectonic-data/tectonic.json`.
  Rollback: remove the `tectonic.omnysync.com` Caddy block, reload
  Caddy, `pm2 delete tectonic`.
- Landing primary CTAs ("Start building") go into the real onboarding
  flow at `/onboarding`; waitlist and sign-in remain available.
- Live verification 2026-12-25: landing, sign-in, waitlist and
  onboarding welcome 200; a throwaway sign-up completed onboarding
  (Roman Urdu turn, plan finance/inventory/sales/pos, apply) creating
  the clearly labelled test tenant "QA Onboarding Test"
  (`/qa-onboarding`) whose workspace, sales, finance, inventory and
  POS register all load 200. Seeded demo login reaches workspace,
  finance, sales, inventory, purchasing, POS register, reports, Ask,
  import, settings roles/audit/company/modules and the module builder
  (all 200). JS chunk, CSS and brand images 200 with correct types;
  `/api/health` reports degraded honestly (no Ollama). Neighbours
  erp/fitscan/rewind-pos/boilers-demo unchanged before and after.

## What was built (M0-M9)

- Landing + waitlist + confirmed page; auth sign-in/up/verify with
  email + OTP + credentials, httpOnly hashed sessions, roles and a
  permission matrix, invites, location scoping.
- Onboarding 01-10 functional flow (EN / Urdu script / Roman Urdu
  detection, slot filling, module plan with reasons and dependency
  closure, building stream, branding, live workspace with first tasks)
  and module builder chat with SafeApply: schema, rule-guard allow-list,
  dry run, human approval, versioned commit, restore keeping history
  and custom data.
- Workspace home with agent briefing, app shell (installed + permitted
  modules only), agent dock (Cmd/Ctrl+J) with cited answers and action
  cards, Cmd/Ctrl+K palette with record search.
- Finance: dashboard, accounts tree, journals with JE drawer and
  unbalanced guard, trial balance + ledger drill-down, period close
  and lock, reversal-only corrections.
- Inventory: products, stock, movements, transfers, counts with
  variance posting, reorder to draft PO, UoM conversion (bale = 170 kg),
  moving-average costing, custom fields.
- Sales: pipeline, deals, customers, quotes, orders, partial delivery,
  invoices, part payments, ageing, credit-limit enforcement.
- Purchasing: requisitions, RFQ compare, PO approval over PKR 500,000,
  partial GRN, 3-way match with GRNI variance split, bills, payments.
- POS: register grid, split payment, customer, orders, shift
  open/close with counted-cash variance, day-end posting, offline queue
  with clientUuid idempotency, 80mm receipt print CSS, keyboard flow.
- Reports: catalogue, P&L and balance sheet from posted lines, trial
  balance, AR/AP ageing, stock valuation, sales by product/customer,
  Ask, builder, scheduled, dashboards, CSV export (the .xls export is
  labelled CSV content), print view. CSV import proven at 500 rows:
  497 created, 3 reported.
- Settings: company, users/invites, permissions matrix, branding,
  modules + versions, integrations, audit log with filter + CSV export,
  billing plans with server-side limits.
- Renderer: all 30 block types, cell formats and field kinds;
  `/dev/screens` renders all 86 design screens, `/dev/ui` is the
  component gallery. UI package ports the 44 design components with
  token-only styling (no hex literals, lint-enforced), dark default +
  light theme, Urdu RTL toggle.
- Module library: 9 module specs (67 entities, 506 fields) validating
  against the module-spec schema; installer creates tenant, locations,
  roles, PK SME chart of accounts, sequences, settings, first tasks.
- Seed: Rehman Textile Mills (Faisalabad, PKR, FY July, owner Ayesha
  Raza, Mill + Lahore shop, 40 products, 25 customers, 12 suppliers,
  6 months of transactions, one open + one locked period) and Al-Noor
  Pharmacy as a second tenant for isolation proof.
- Later modules (People, Manufacturing, Projects, Service): 30 designed
  preview routes with sample data, preview pills and banners, gated by
  module toggle. Not fake-functional, per PRD scope.

## Proof

- Routes: 102 `page.tsx` files; API audit confirms all 91 docs/05 page
  routes served, 119 registered actions, 20 API handlers.
- Tests: 275/275 passed (10 files), including journeys J1-J7 (14/14),
  tenant isolation with forged ids, cashier permission refusal, import
  497/3, posting/stock property checks, numbering concurrency, RLS
  coverage parse (94/94 tenant tables, 121 composite FKs).
- Eval (deterministic agents, see limitations): overall PASS.
  Builder 120/120 (module F1 1.0, settings accuracy 1.0), change
  180/180 (valid 120/120, traps 60/60 rejected), onboard 100/100
  (slot accuracy 1.0, language match 1.0, median 6 turns), smoke 30/30.
  Reports: `eval-report.json`, `eval-report.html`.
- Gates: lint green (no hex in ui/renderer), TypeScript strict
  typecheck 0 errors, production build green (Next.js 15.5.31, shared
  First Load JS 103 kB).
- HTTP smoke against the built app: 96 passed, 0 failed, 1 warning,
  10 skipped (later-module record links not discovered), 107 total.
- Screenshots: 57 labelled PNGs in `screenshots/` with
  `screenshots/INDEX.md` (landing, onboarding, workspace, every core
  module, POS register grid with open shift, settings, dev screens,
  light theme and Urdu RTL samples). Method: real server-rendered HTML
  plus hydration captured headlessly; the VM browser hard-blocks
  loopback, so this is not live-browser navigation and the open
  assistant dock / POS payment interaction states were not captured.
  `npm run screenshots` does the live-browser pass on a stock Chromium.

## How to run locally

```bash
npm install
npm run db:seed
npm run build
npm run start        # http://localhost:3000
npm test             # 275 tests
npm run eval         # deterministic-agent eval
```

Demo login: see `README.md` (kept out of this report on purpose).

## Honest limitations

- Runtime persistence is an embedded JSON store (atomic write, mutex,
  audit on every mutation). Postgres/Drizzle schema, SQL migrations,
  RLS policies and docker-compose ship in `packages/db`, but the SQL
  has not been executed against a live Postgres and RLS is not yet
  wired to roles/grants/`app.tenant_id`. Tenant isolation is proven at
  service level by tests, not by the database.
- Agents run deterministic fallbacks. The Ollama model gateway is real
  code (JSON-schema calls, streaming, health, timeouts, ai_calls log)
  but no Ollama/GPU exists in this environment, so the model path is
  untested and `/api/health` reports degraded honestly.
- Eval datasets are generated in code, not hand-written human-reviewed
  frozen sets; headline metrics are upper bounds (see
  `docs/eval-audit.md`). They are not qwen/gemma model metrics.
- Urdu: dictionary parity 128/128 keys but only a few keys are wired
  into the UI; the toggle mirrors layout RTL while most copy stays
  English, and there is no Nastaliq font yet (see `docs/rtl-audit.md`).
- Customer/supplier CSV import is not implemented (explicit error);
  product import is implemented and journey-proven.
- Email delivery is not wired (dev OTP mechanism documented in README);
  billing is manual/free self-upgrade; scheduled reports are in-app
  only; branding palette/logo are device-local.
- CI workflow exists but has never run on GitHub. Performance audit is
  static only (`docs/perf-audit.md`); no runtime route timings beyond
  build/smoke. Accessibility sweeps were static plus snapshot
  spot-checks; no full manual keyboard/screen-reader pass.
- Known product gaps named by QA: finance self-approval, recurring
  journals, FX, period unlock; sales cancel/void, idempotency keys,
  refund-owed payable, cheque clearing; POS tenant-timezone dates,
  partial refunds, FBR invoice number, cashier price override via API.

## Decisions

ADRs 9-14 in `docs/10-decisions.md` record the pragmatic calls:
npm workspaces for this build (pnpm files kept), embedded JSON runtime
with Postgres schema shipped, deterministic agents plus real Ollama
gateway, custom auth instead of Auth.js beta, system font fallback,
integer minor-unit money.

## Next decisions for Muhammad

1. Keep the preview at tectonic.omnysync.com or move it; change the
   demo password before sharing the link widely.
2. Ollama GPU host if live model agents are wanted; otherwise the
   deterministic agents stay.
3. Postgres + Auth.js wiring for production persistence.
4. Email delivery (SMTP) for OTP/invites, and a real billing provider.
5. Functional build of later modules (People/Manufacturing/Projects/
   Service) and full Urdu localisation wiring.

## Addendum: AI training pipeline + datasets v0 (2026-12-25)

Additive `packages/training/` + docs only; live demo untouched, no deploy/push.

- **Dataset v0 actually generated and validated here** (seed
  `tectonic-train-v0`, hash `5d8342bf…`): builder 2,000 profile→ModulePlan,
  change 3,000 request→ChangeResponse (apply 1,628 / question 463 / reject
  909 incl. all 10 trap categories), onboarding 1,700 dialogues (61.6%
  Urdu/Roman Urdu), plus 150 hand-authored gold builder examples and a
  464-entry business-type seed list. Every example passed the real
  validators (schema, plan closure, SafeApply guard + dry run); 90/10
  stratified split; leakage vs frozen eval sets 0. Honestly labelled
  synthetic-deterministic v0 (no teacher, no human review yet); teacher v1
  path documented. Bundle for Muhammad: `tectonic-datasets-v0.zip` (28MB).
- **Training entry points ready, not run** (no GPU in this VM): Unsloth
  4-bit QLoRA scripts (rank/α 16, 2 epochs, lr 2e-4, seq 4096), GGUF
  export + Modelfiles (`tectonic-builder:v1`, `tectonic-onboard:v1`),
  Kaggle + Colab notebooks, Modal app with budget guard, eval hook.
  Scripts syntax-checked only; HF model ids and pin set need first-run
  confirmation.
- **Licences verified for all 18 public datasets** (`docs/datasets.md`):
  SMEDA = NO without written permission; xLAM = skip (research-only
  conflict); PSIC / Roman-Urdu-Parl / PURE = unclear, do not rely;
  SGD / Urdu-Instruct / Bitext = share-alike, keep segregated; the rest
  commercial-OK with conditions noted.
- **External ingestion ready**: licence-gated converters per dataset job,
  function/JSON mix capped 5–10%, so datasets Muhammad names later can be
  fetched, licence-checked, converted and merged without rework.
- Gates: training tests 6/6, gold-validate PASS, typecheck 0, lint green.
- Next steps are Muhammad's accounts (Kaggle phone verification → Modal
  signup + budget cap before running → Lightning student verification),
  exact order in `docs/ai-training.md`.

## Dataset fix round — v0 DO-NOT-TRAIN, v1-deterministic (2026-12-25 night)
- External review verified claim-by-claim (6 parallel streams, reports
  `packages/training/FIX-A..F-*.md`), all must-fix items implemented.
  Dataset regenerated as **v1-deterministic** (seed `tectonic-train-v1`,
  hash `fb4a4f71…`): builder 2,000 free-text→{profile,plan}, change 3,000
  spec-slice + contrastive pairs, onboarding 1,700 realistic dialogues,
  gold 150 agent-authored pending human review. Bundle:
  `tectonic-datasets-v1.zip` (21MB). v0 marked DO-NOT-TRAIN everywhere.
- Headline before→after: change rows >4,096 Qwen3 tokens 563/2,696 (20.9%,
  max 5,191) → 0 (max 1,851, p95 1,527); answer-token share 2.3% → 8.2%
  with completion-only trainer loss; trap-word apply share 0% → 50–59%;
  Urdu/Roman reply-language match ~15–19% → 100%; unsafe required-field
  applies 98 → 0, currency/costing low-risk applies 16 → 0; onboarding
  repeat-question 93.8% → 0, distinct questions 27 → 156; builder Urdu
  rows with real Urdu 0/407 → 407/407; Gulf PKR limits 91 → 0; wrong-city
  neighbourhoods 315 → 0; payroll-no-people 263 → 0 (+54 documented
  micro-family deferrals); mixed blanket-refuse 218 → 0.
- **Core safety fix (not deployed):** SafeApply dry-run/guard now blocks
  add-required-without-default over existing records and currency/costing
  switches on live modules (question, never low-risk). Ship with next
  regular live-demo deploy; post-deploy checks in FIX-A-core.md.
- Eval provenance corrected: frozen suites are template-generated, not
  hand-written/human-reviewed (docs/09 §2); agent-authored supplement
  60/64/40 opt-in `--supplement` (deterministic validChangeSuccess 0.80 —
  genuinely harder). Exact leakage 0; skeleton overlap builder 6.2% /
  change 7.0% / onboarding 45.8% reported, not hidden.
- Licences: xLAM SKIP, "all allow commercial use" corrected, SMEDA seeds
  retagged authored, paste-ready Datasets-tab correction in
  `docs/datasets.md`.
- Human 5% sample prepared (`data/REVIEW_SAMPLE_5PCT.md`, 391 rows) — not
  yet checked. Teacher qwen3:32b pass still needs GPU; prompts/path ready,
  no teacher output faked.
- Gates: full tests 332/332 (incl. 35 new acceptance tests), typecheck 0,
  lint green, eval frozen PASS, gold-validate PASS. No deploy, no push.

## Dataset v2-deterministic + external auxiliary merge (2026-12-25 night)
- External v1 review: builder+change nearly ready, onboarding labels
  invented facts, eval cannot back research claims. 8 parallel streams.
- Onboarding grounding: labels built only from owner turns + grounding
  validator; invented locations 56%->0, English pain points in Urdu
  dialogues 429->0, pain count = stated, industry exact, opener cap <5%.
- Change summaries are proposals (Publish step) 704 past-done -> 0;
  fiscal-year change question/refuse (core guard TRAP_FISCAL_YEAR_CHANGE,
  agents synced, NOT deployed); prompt-injection full refuse; option
  values field-compatible, single-letter 48->0.
- Builder: short/vague mix (avg 10.8 sent/93 words -> 5.8/51.6, 44%
  <=4 sentences), negation fixed, trade names 102 contradictions -> 0,
  plausibility rules, category rebalance (services 30%->11%, textile 87,
  pharmacy 67, auto parts 63), placeholder names -> omitted (schema
  business_name optional, BuilderOutput schema added docs/06+schemas).
- Review sample full labels 372 rows, 0 truncated. Eval human kit
  (docs/eval-human-kit.md): 30/30/20 hand-written templates, supplement
  164 review checklist, freeze, B0/B1/P1/P2 gated; scores labelled
  generator-copy metrics.
- External auxiliary merged (licence-clean only): Hermes 150 + Glaive 130
  + ToolACE 120 (scrubbed) + When2Call 100 = function mix 500 = 10.0% cap;
  MASSIVE ur-PK 800, Taskmaster-2 300, Aya Urdu 500, CORD 300, Online
  Retail II 500; extra research 25 candidates, 8 merged 1,496 rows
  (Banking77/CLINC/Tatoeba/invoices/UCI x2/WDI). Total aux 4,296.
  Share-alike/blocked stay out pending decisions.
- Regen seed tectonic-train-v2 hash 60cec8a9 (twice identical), builder
  2000/change 3000/onboarding 1698/gold 150, leakage 0, skeleton
  builder 3.2/change 7.3/onboarding 45.5, tokens max 1992/2160, 0 >4096.
  Bundle tectonic-datasets-v2.zip; v1 superseded, v0 DO-NOT-TRAIN.
- Gates: tests 369/369, typecheck 0, lint green. No deploy/push.
- Human-only left: eval authoring 80 + supplement review 164, 5% check,
  GPU pilot training run (accounts), teacher pass.

## Dataset v3 addendum (2026-12-25 night)
Train-ready = core + safe auxiliary only (see PROGRESS.md v3 entry and
packages/training/data/DATA_CARD.md). Builder-model 5,846 rows
(5,253 train / 593 val), onboard-model 2,293 (2,062 / 231), function
mix 400 = 8.0%, excluded auxiliary 2,699 rows separated with reasons,
World Bank reference-only. Bundle tectonic-datasets-v3.zip; v2
superseded, v0 DO-NOT-TRAIN. Eval scores remain generator-copy metrics
until hand-written human eval exists. Tests 377/377, typecheck 0, lint
green. No deploy/push.

## Dataset v3.1 addendum (2026-12-26)
Final cleanup after external v3 review: 81 Glaive/ToolACE no-call
question-kind rows dropped (function mix 319 = 6.4%, single number),
22 CORD rows with answer values absent from receipt text excluded
(274 kept in mix, 100% grounded), onboard auxiliary trimmed
600 -> 240 (MASSIVE 80/Aya 100/Tatoeba 60; 215/1,737 = 12.4% of
onboard train, was 26%; ablation note in docs/ai-training.md),
business_name optional verified in build-pack schema + Zod (2,000
profiles validate, 986 nameless). Train-ready mixes: builder-model
5,743 (5,161 train / 582 val), onboard-model 1,933 (1,737 / 196);
excluded 3,162 rows separated; tokens max 1,886 Qwen / 1,998 Gemma,
0 rows >4,096; leakage 0. Bundle tectonic-datasets-v3.1.zip; v3
superseded, v0 DO-NOT-TRAIN. Eval scores remain generator-copy
metrics until hand-written human eval exists. Tests 377/377,
typecheck 0, lint green. No deploy/push.
