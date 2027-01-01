# Data model

PostgreSQL 16. All business tables carry `tenant_id uuid not null references tenants(id)`, `id uuid primary key default gen_random_uuid()`, `created_at timestamptz default now()`, `created_by uuid`, `updated_at timestamptz`, and (for spec-extensible entities) `custom jsonb not null default '{}'`. Money `numeric(18,2)`, quantities `numeric(18,4)`, rates `numeric(9,6)`. Currency `char(3)`.

## 1. Platform tables (no RLS on `tenants`; RLS on the rest)

| Table | Key columns |
| --- | --- |
| tenants | id, name, slug (unique), business_type, country, base_currency, fiscal_year_start_month (7), timezone ('Asia/Karachi'), plan, logo_file_id, db_url null |
| users | id, email (unique), name, locale ('en' \| 'ur'), avatar_file_id |
| memberships | tenant_id, user_id, role_id, status (invited/active/removed), location_ids uuid[] |
| roles | tenant_id, key, name, is_system, permissions jsonb (`{ "finance.journal": ["view","create","approve"], … }`) |
| locations | tenant_id, name, kind (store/warehouse/factory/office), address, is_default |
| sessions, verification_tokens | Auth.js |
| plan_limits | plan, max_modules, max_users, agent_actions_month |
| usage_counters | tenant_id, month, agent_actions, storage_bytes |
| business_profiles | tenant_id, version, profile jsonb (BusinessProfile), source_conversation_id |
| module_installs | tenant_id, module_key, status (active/disabled), installed_version |
| module_specs | tenant_id, module_key, version int, spec jsonb, patch jsonb null, parent_version, author_type (system/user/agent), author_id, approved_by, approved_at, checks jsonb, note — unique (tenant_id, module_key, version) |
| change_requests | tenant_id, module_key, request_text, status (drafting/proposed/failed/approved/applied/rejected/question), patch jsonb, checks jsonb, attempts int, question text, diff_summary jsonb |
| conversations / messages | tenant_id, agent (onboarding/builder/assistant), user_id; messages: role, content, tool_calls jsonb, cited jsonb |
| ai_calls | tenant_id, agent, model, ms, tokens_in, tokens_out, outcome, request jsonb, response jsonb (purged after 30 d) |
| audit_log | tenant_id, at, actor_type (user/agent/system), actor_id, approved_by, action, entity, entity_id, before jsonb, after jsonb, request_id — append-only (no UPDATE/DELETE grant) |
| files | tenant_id, key, name, mime, bytes, sha256 |
| doc_sequences | tenant_id, prefix, year, next int — numbering via `UPDATE … RETURNING` in the same tx |
| custom_records | tenant_id, entity_key, data jsonb, status — for agent-created custom entities |
| notifications | tenant_id, user_id, kind, payload, read_at |
| scheduled_reports | tenant_id, report_key, params, cron, recipients text[], last_run_at |

## 2. Finance & GL

| Table | Key columns / rules |
| --- | --- |
| accounts | code (unique per tenant, e.g. `1110`), name, type (asset/liability/equity/income/expense), subtype (bank, cash, ar, ap, inventory, grni, tax_payable, cogs, sales…), parent_id, currency, is_postable, is_active |
| fiscal_periods | year, period (1–12), starts_on, ends_on, status (open/closing/locked) |
| journal_entries | number (`JE-2026-10-0412`), journal (GJ/PAY/AR/AP/BANK/POS/INV), date, period_id, memo, status (draft/pending_approval/posted/reversed), source_type, source_id, reversed_by_id, posted_at, posted_by |
| journal_lines | entry_id, line_no, account_id, debit, credit, currency, fx_rate, amount_base, description, partner_type, partner_id, location_id — check `(debit = 0) <> (credit = 0)` |
| recurring_entries | template jsonb, cron, next_run |
| bank_accounts / bank_statements / bank_lines | statement import + reconciliation (match to journal_lines) |
| close_tasks | period_id, key, title, owner_id, status, due_on |

Rules (enforced in `packages/core/posting` + DB triggers):
- Sum(debit) = Sum(credit) per entry in base currency — deferred constraint trigger.
- Lines of `posted` entries cannot change (trigger raises). Reversal = new entry with swapped lines, `reversed_by_id` set.
- Posting date must fall in an `open` period.
- Every module posts through `post(tx, { journal, date, lines, source })` only.

## 3. Sales & CRM

customers (code, name, phone, email, ntn, address, credit_limit, payment_terms_days, price_list_id) · contacts · deals (title, customer_id, stage, value, probability, owner_id, expected_close) · pipeline_stages · quotes (`QT-`), quote_lines · sales_orders (`SO-`), so_lines (product_id, qty, uom, price, discount_pct, tax_rate) · deliveries (`DN-`), delivery_lines · invoices (`INV-`, status draft/issued/partially_paid/paid/void, due_date, fbr_invoice_no null), invoice_lines · payments_in (`RCPT-`), payment_allocations · credit_notes (`CN-`) · price_lists.

## 4. Inventory

products (sku, name, kind stock/service/consumable, category_id, base_uom, barcode, cost_method 'avg', track_lots bool, reorder_point, reorder_qty, sale_price, tax_rate, image_file_id) · product_variants · uoms + uom_conversions (product_id null = global; e.g. bale = 170 kg) · warehouses (location_id) · bins · lots (product_id, code, expiry) · stock_moves (`MV-`, product_id, from_bin, to_bin, qty_base, unit_cost, source_type/id, status draft/done) — **the ledger of stock; never updated after done** · stock_levels (product_id, bin_id, lot_id, qty, avg_cost) — maintained by moves in the same tx · stock_counts (`CNT-`) + count_lines (expected, counted, variance) · transfers (`TR-`).

Rule: `stock_levels.qty >= 0` unless `tenant.settings.inventory.allow_negative`.

## 5. Purchasing

suppliers (code, name, ntn, phone, payment_terms_days, currency) · requisitions (`PR-`) · rfqs (`RFQ-`) + rfq_quotes (supplier_id, lines jsonb, lead_days) · purchase_orders (`PO-`, status draft/pending_approval/approved/partially_received/received/billed/closed/cancelled, approval_threshold applied) + po_lines · goods_receipts (`GRN-`) + grn_lines (po_line_id, qty, lot) · supplier_bills (`BILL-`, match_status matched/variance/unmatched) + bill_lines · payments_out (`PAY-`).

## 6. Point of sale

registers (location_id, name, warehouse_id) · shifts (register_id, opened_by, opening_float, closed_at, counted_cash, expected_cash, variance) · pos_orders (`POS-`, shift_id, customer_id null, totals, status paid/refunded, client_uuid unique for offline sync) · pos_order_lines · pos_payments (method cash/card/bank/wallet, amount, ref) · day_end_postings (shift_id → journal_entry_id).

## 7. Later modules (create tables when their milestone starts)

People: employees (`EMP-`), departments, attendance, leave_requests, payroll_runs, payslips. Manufacturing: boms (`BOM-`), bom_lines, work_orders (`WO-`), operations, quality_checks, maintenance (`AST-`). Projects: projects, tasks, timesheets, project_invoices. Service: tickets (`TK-`), sla_policies, field_visits, assets (`AST-`), kb_articles.

## 8. RLS template (apply to every tenant table)

```sql
alter table journal_entries enable row level security;
alter table journal_entries force row level security;
create policy tenant_isolation on journal_entries
  using (tenant_id = current_setting('app.tenant_id', true)::uuid)
  with check (tenant_id = current_setting('app.tenant_id', true)::uuid);
```
Write a migration helper `enableTenantRls(table)` and a test that queries `pg_tables`/`pg_policies` and fails if any table with a `tenant_id` column lacks the policy.

## 9. Document numbering

`nextNumber(tx, prefix)` → `UPDATE doc_sequences SET next = next + 1 WHERE tenant_id=$1 AND prefix=$2 AND year=$3 RETURNING next - 1` (insert-if-missing). Format `${prefix}-${year}-${pad(n, 4)}` (journals `JE-${year}-${mm}-${pad(n,4)}`). Prefixes: QT SO DN INV RCPT CN PR RFQ PO GRN BILL PAY POS MV TR CNT JE WO BOM EMP TK AST.

## 10. Seed data (`pnpm db:seed`)

Tenant **Rehman Textile Mills** (Faisalabad, manufacturing/trading, PKR, FY July), owner **Ayesha Raza**, users for each role, 2 locations (Mill — Faisalabad, Shop — Lahore), Pakistan SME chart of accounts (~60 accounts), 40 products (cotton bales, yarn counts 20s/30s/40s, greige fabric, dyed fabric, chemicals), 25 customers, 12 suppliers, 6 months of transactions (so dashboards have trends), one open period, one locked period. Second tenant **Al-Noor Pharmacy** (retail POS) to test isolation.
