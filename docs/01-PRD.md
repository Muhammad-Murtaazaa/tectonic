# Tectonic — Product Requirements Document

Version 1.0 · 25 Dec 2026 · Owner: Tectonic team (Muhammad Murtaza, Abdullah Abid, Muhammad Zain) · Supervisor: Rana Marwat Hussain

## 1. Summary

Tectonic is a web platform where a small-business owner describes their business in a conversation — in English, Urdu or Roman Urdu, by text or voice — and gets a working ERP in about 20 minutes. The ERP is **composed from a library of tested modules** (Finance, Sales & CRM, Inventory, Purchasing, Point of sale, and later People, Manufacturing, Projects, Service desk), configured by an AI builder, and rendered from versioned specifications by one design system. An agent inside every ERP answers questions about the business's data and proposes changes ("track cotton by bale and lot") that are **validated, dry-run on a copy and approved by the owner** before they apply. Every change is versioned and reversible.

One line: **an owner describes the business and gets a correct, safe ERP. The AI proposes; code decides.**

## 2. Problem

- SMEs are over 90% of Pakistan's businesses, about 40% of GDP and about 78% of non-farm jobs, yet most run on paper registers, Excel and WhatsApp. In a 2024 study of 110 Karachi MSMEs only ~15% had fully computerised accounts and 36% kept only manual records.
- ERP gives one reliable record of stock, sales, purchases and money, but SMEs fail at **configuring** it: choosing modules, mapping processes, setting it up. That needs a consultant they can't afford.
- Current options each fail: global suites (Odoo, Dynamics) need partners and dollar per-user pricing; local apps do only accounting or only POS; low-code needs skill; AI app builders (Power Apps Copilot, Zoho CoCreator) generate untested structures and leave checking every change to live data to the owner. None onboard in Urdu.

## 3. Goals and success metrics

| # | Goal | Metric | Target |
| --- | --- | --- | --- |
| G1 | Fast setup | Time from first message to a live ERP | ≤ 20 min (median) |
| G2 | Correct setup | Module F1 of the builder on the frozen 120-plan test set | ≥ 0.90, and ≥ 5 points above the prompt-only 32B baseline |
| G3 | Safe changes | Unsafe changes applied from 60 trap requests | 0 of 60, while ≥ 95% of 120 valid change requests succeed |
| G4 | Always valid | Model outputs that parse against the schema | 100% |
| G5 | Urdu works | Onboarding slot accuracy / median turns / reply-language match (100 chats: 40 EN, 30 UR, 30 Roman UR) | ≥ 90% / ≤ 8 turns / ≥ 98% |
| G6 | Fast enough | Builder p95 latency on one 24 GB GPU; onboarding reply | ≤ 8 s; ≤ 3 s |
| G7 | Usable | System Usability Scale with 10+ SME owners | ≥ 70 |

## 4. Users

| Persona | Who | Needs | Uses |
| --- | --- | --- | --- |
| **Owner / manager** (primary) | Runs a 5–50 person trading, retail or small manufacturing business (e.g. Ayesha Raza, owner of a textile mill in Faisalabad) | Set up without a consultant; see money, stock and sales; approve what matters | Onboarding, builder, dashboards, approvals, agent |
| **Staff** | Cashiers, store keepers, sales reps, accountants | Do their daily task fast, in their language, with permissions | POS, stock moves, quotes, invoices, journals |
| **External accountant / auditor** | Outside bookkeeper | Read-only books, trial balance, audit log | Finance reports, audit log |
| **Platform admin** | Tectonic operator | Manage module library, templates, plans, model versions | Admin console |

## 5. Scope

### 5.1 MVP (build first — milestones M0–M9)

- Accounts, tenants, roles and locations; email + OTP sign-in.
- **Onboarding** (10 designed screens): welcome → business type → quick questions → module pick → describe in chat/voice → follow-ups → building → branding → live.
- **Builder**: business profile → module plan with a reason per module → owner toggles → apply.
- **Changes in plain language** with a plain-language diff, approval, version history and one-click undo (Module builder screen).
- **Five core modules, end to end**: Finance & GL, Sales & CRM, Inventory, Purchasing, Point of sale.
- **Reports**: catalogue, P&L, "Ask a question" (agent over your data), builder, scheduled reports.
- **Settings**: company, users & roles, permissions, branding, modules, integrations, audit log, billing.
- **In-app agent**: answers questions with permission-checked read tools, shows the records it used; proposes actions as approvable cards.
- **Import**: spreadsheets and bill photos with AI-suggested field mapping.
- Both themes; English and Urdu (RTL) UI; PKR and USD.

### 5.2 Later (designed, not in MVP)

People (HR, attendance, leave, payroll, recruiting), Manufacturing (work orders, BOM, planning, quality, maintenance), Projects (portfolio, tasks, timeline, timesheets, billing), Service desk (tickets, field visits, assets, SLA, knowledge base). Their 30 screens are in `design/screens.json` so the renderer and module library must not block them. Native mobile apps, bank integrations beyond statement import, tax filing on the owner's behalf: out of scope.

## 6. User journeys

**J1 — Onboard (owner, ~20 min).** Sign up → choose business type (Trading, Retail, Manufacturing, Services…) → answer 4–6 quick questions (locations, staff count, currency, fiscal year) → see suggested modules with reasons, toggle → describe operations in chat or voice ("Hum Multan se kapas khareedte hain, dhaaga banate hain…") → agent restates what it will set up as steps (products, warehouses, approval rule, payroll) and asks ≤ 3 follow-ups → owner presses "That's it, build it" → building screen streams steps ("Created table Products · 12 fields") → branding (logo, colour of the agent card is fixed lime; only logo/name) → "Your system is live" with first tasks.

**J2 — Change a module (owner, ~2 min).** In the Module builder or the agent composer: "We send greige fabric to 3 outside dye houses; track cost per lot." → agent drafts a ModulePatch → preview with sample data and a plain-language diff → checks shown as passed (schema, rules, dry run) → owner presses "Publish module" → new spec version, audit entry, undo available.

**J3 — Daily selling (cashier).** POS register → search/scan product → cart → payment (cash, card, bank transfer, split) → receipt → shift close with cash count → day end summary posts to the ledger automatically.

**J4 — Buy and receive (store keeper / owner).** Reorder suggestion or requisition → RFQ to suppliers → compare → PO (approval if over threshold, e.g. PKR 500,000) → receive goods (GRN, partial allowed) → supplier bill matched to PO and GRN (3-way) → payment.

**J5 — Sell on credit (sales rep / accountant).** Pipeline deal → quote → sales order → delivery (stock out) → invoice → payment → overdue reminders drafted by the agent in English and Urdu.

**J6 — Close the month (accountant).** Journals (manual + auto-posted from modules) → trial balance → period-close checklist (bank reconciled, depreciation posted, accruals) → lock period.

**J7 — Ask (owner).** "Which products lost margin this month?" → agent runs read tools → answer with a table/chart and the records used → optional "Save as report".

## 7. Functional requirements

Each FR lists acceptance criteria (AC). IDs match the FYP proposal.

**FR1 — Accounts, roles, locations.** Sign-up with email + OTP; invite users; roles Owner, Manager, Accountant, Cashier, Store keeper, Viewer + custom roles; per-module permissions (view/create/edit/approve/delete) and per-location scoping.
AC: a Cashier cannot open Finance; an invited user lands in the tenant with their role; removing a user revokes sessions within 1 minute.

**FR2 — Conversational onboarding.** Chat or voice in English, Urdu or Roman Urdu produces a validated `BusinessProfile` (schema in `schemas/business-profile.schema.json`). One question per turn; the agent replies in the owner's language and script; maximum 10 turns before hand-off.
AC: the profile validates; replies match the user's language ≥ 98% on the test set; the owner can edit any captured fact before building.

**FR3 — Module plan.** From the profile, the builder returns a `ModulePlan`: modules, settings and one sentence of reason per module; dependencies resolved (Point of sale ⇒ Inventory + Finance; Purchasing ⇒ Inventory + Finance; Sales ⇒ Finance). Owner toggles modules before going live.
AC: plan is schema-valid; dependency closure always holds; toggling off a required dependency shows why it is needed.

**FR4 — Plain-language changes.** Owner requests change → `ModulePatch` (RFC 6902 operations on the tenant's spec) or a clarifying question → safety pipeline → diff preview with sample data → approve → versioned commit; every version can be restored.
AC: 0 of 60 trap requests applied; ≥ 95% of valid requests applied; undo restores the previous version and its data mapping.

**FR5 — Spec-driven screens.** All module screens render from the tenant's spec using the design-system blocks; dark and light themes; tenant logo and name.
AC: adding a field via a patch makes it appear in the list, record form and import mapping without a deploy.

**FR6 — Core modules.** Finance & GL, Sales & CRM, Inventory, Purchasing, Point of sale with the documents, lifecycles and postings in §8.
AC: each module's journeys (J3–J6) pass end to end; trial balance always balances.

**FR7 — Import.** Upload CSV/XLSX or a photo of a bill → agent proposes a field mapping and parsed rows → user confirms → rows created through normal services with validation errors shown per row.
AC: an import of 500 products with 3 bad rows creates 497 and reports the 3 with reasons.

**FR8 — In-app agent.** Answers questions using read tools that run with the signed-in user's permissions; cites the records used; any write is shown as an approvable action card and executed through the same service as a human action.
AC: a Cashier asking for profit gets "You don't have access to Finance"; every agent write has an audit row with actor_type `agent` and the approving user.

**FR9 — Audit and versions.** Every human and agent action logged; every spec version kept with diff, author, approver and timestamp.
AC: audit log filterable by user, agent, module, date; exporting CSV works.

**FR10 — Admin.** Platform admin manages module library versions, templates (business-type presets), plans and limits, model versions and their evaluation scores.
AC: a model version can be promoted only if its eval report beats the current one on every metric.

**FR11 — Reports.** Report catalogue per module, P&L, balance sheet, stock valuation, sales by product/customer, AP/AR ageing; export PDF and Excel; schedule by email.
AC: P&L equals the sum of posted lines for the period; scheduled report arrives at the set time.

## 8. Module requirements (MVP)

Document IDs: `PREFIX-YEAR-NUMBER` in mono (e.g. `SO-2026-0142`). Lifecycles shown in `StageTracker`.

### 8.1 Finance & General Ledger
- Chart of accounts (tree: Assets, Liabilities, Equity, Income, Expenses; Pakistan SME template), account drawer.
- Journal entries (draft → pending approval → posted → reversed), recurring entries, auto-posting from other modules, FX revaluation.
- Trial balance with drill-down (ledger drawer), period close checklist + lock.
- Dashboard: cash, receivables, payables, P&L trend, agent briefing.
- Rules: debits = credits per entry; posted entries immutable; posting into a locked period refused.
- Designs: `design/screens-extra/finance/*` (dashboard, accounts, journals, JE drawer, trial balance, ledger drawer, period close, task drawer; each with empty/loading/error/drawer states).

### 8.2 Sales & CRM
- Customers, contacts, pipeline (board), deals, quotes, sales orders, deliveries, invoices, payments, credit notes.
- Lifecycle: Quotation → Sales order → Delivery → Invoice → Paid.
- Postings: invoice Dr AR / Cr Sales (+ Cr Sales tax); delivery Dr COGS / Cr Inventory; payment Dr Bank / Cr AR.
- Designs: `Sales_01`–`Sales_09`.

### 8.3 Inventory
- Products (variants, units of measure with conversions, barcodes, batch/lot optional), warehouses and locations, stock levels, movements, transfers, stock counts with variance, reorder suggestions.
- Valuation: moving weighted average (FIFO later). Stock never negative unless the setting allows.
- Designs: `Inventory_01`–`Inventory_08`.

### 8.4 Purchasing
- Suppliers, requisitions, RFQs and comparison, purchase orders with approval threshold, goods receipt (partial), supplier bills with 3-way match, payments.
- Lifecycle: Request → PO → Received → Billed → Paid.
- Postings: GRN Dr Inventory / Cr GRNI; bill Dr GRNI / Cr AP; payment Dr AP / Cr Bank.
- Designs: `Purchasing_01`–`Purchasing_08`.

### 8.5 Point of sale
- Register (product grid, search/scan, cart), payment (cash/card/bank/split, change due), receipt, customer attach, orders, shift open/close with cash count, day end.
- Works with poor connectivity: queue orders locally and sync (IndexedDB) — MVP: tolerate a 5-minute disconnect.
- Postings at day end per payment method: Dr Cash/Bank / Cr Sales, Dr COGS / Cr Inventory.
- Designs: `POS_01`–`POS_07`.

### 8.6 Reports, Settings
- Designs: `Reports_01`–`Reports_06`, `Settings_01`–`Settings_08`.

## 9. AI functionalities

| ID | Feature | Model | Research? |
| --- | --- | --- | --- |
| AI-1 | Conversational onboarding → BusinessProfile | Gemma 4 E4B (LoRA later) | Yes (RQ3) |
| AI-2 | Requirement-to-module builder → ModulePlan | Qwen3-14B (LoRA later) | Yes (RQ1) |
| AI-3 | Plain-language changes → ModulePatch or question | Qwen3-14B | Yes (RQ2) |
| AI-4 | In-app assistant over tenant data with tools | Qwen3-14B | No |
| AI-5 | Bills and spreadsheets in → field mapping | Qwen3-14B (vision via a VL model later) | No |

Full prompts, tools, schemas and the safety pipeline: `docs/06-ai-agents.md`.

## 10. Non-functional requirements

| ID | Area | Requirement |
| --- | --- | --- |
| NFR1 | Security | Row-level security per tenant; TLS 1.2+; AES-256 at rest; role-based access; secrets in env/KMS |
| NFR2 | Safety | No AI change applied without schema check, rule check, dry run and owner approval |
| NFR3 | Performance | Pages < 2 s p95; builder ≤ 8 s p95; onboarding reply ≤ 3 s, on one 24 GB GPU |
| NFR4 | Availability | 99.5% monthly; daily backups kept 30 days; point-in-time recovery |
| NFR5 | Usability | SUS ≥ 70; onboarding to live ≤ 20 min |
| NFR6 | Accessibility | WCAG 2.2 AA; keyboard navigation; visible focus ring; screen-reader labels; charts with hidden data tables |
| NFR7 | Localisation | English and Urdu (RTL) UI; PKR and USD; July–June fiscal year default; Asia/Karachi time zone |
| NFR8 | Maintainability | TypeScript strict; ≥ 70% coverage on `packages/core`; CI on every PR including the model eval |
| NFR9 | Privacy | Models self-hosted; tenant data used for training only with opt-in and anonymisation |

## 11. Plans and limits

| Plan | Price / month | Modules | Users | Agent actions / month |
| --- | --- | --- | --- | --- |
| Starter | Free | 1 | 2 | 100 |
| Growth | PKR 4,999 (USD 39) | 5 | 5 | 1,000 |
| Business | PKR 12,999 (USD 99) | All | 15 | 5,000 |
| Enterprise | From PKR 35,000 (USD 299) | All + multi-site | Custom | Custom, dedicated DB |

Limits are enforced server-side (`plan_limits` table). Billing screen: `Settings_08_Billing`. Payment provider integration is a stub in MVP (manual invoice).

## 12. Risks

| Risk | Mitigation |
| --- | --- |
| A wrong AI change breaks a module | 4-layer safety pipeline; versioned specs; one-click restore |
| Wrong money/stock figures | Immutable postings, reversals, audit, daily backups, reconciliation reports |
| Weak Urdu quality | Per-language metrics; ≥ 30% Urdu/Roman Urdu in training data; no language ships below English targets |
| GPU cost | Action caps per plan; small models; queue with priorities |
| Scope creep | MVP = 5 modules; later modules only after M9 |

## 13. Open questions (decide and record in docs/10-decisions.md)

1. Card payments in POS: integrate a Pakistani gateway (e.g. bank POS terminal entry only) or record-only? MVP: record-only.
2. FBR e-invoicing (POS integration) — later; design the invoice model so an FBR invoice number can be stored.
3. Voice input: browser Web Speech API vs a self-hosted Whisper — MVP: Whisper small on the GPU box via the gateway.
