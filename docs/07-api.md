# API and server actions

Conventions: server actions for form mutations from the app (`'use server'`, Zod-parsed input, return `{ ok: true, data } | { ok: false, error: { code, message, fields? } }`); route handlers under `app/api` for streaming, uploads, webhooks and anything an agent or external client calls. All run inside `withTenant(ctx)`; all mutations audited. Errors use codes: `UNAUTHENTICATED, FORBIDDEN, NOT_FOUND, VALIDATION, CONFLICT, PERIOD_LOCKED, UNBALANCED, INSUFFICIENT_STOCK, LIMIT_REACHED, MODEL_TIMEOUT`.

## 1. Agent routes (streaming = SSE)

| Method & path | Body | Response |
| --- | --- | --- |
| POST `/api/agent/onboard` | `{ conversationId?, message, audioFileId? }` | SSE: `reply` tokens, then `{ profile, missing_slots, done }` |
| POST `/api/agent/plan` | `{ profileVersion }` | `ModulePlan` (normalized) |
| POST `/api/agent/apply-plan` | `{ plan, toggles }` | SSE build steps `{ step, label, status }` → `{ tenantSlug }` |
| POST `/api/agent/change` | `{ module, request }` | SSE status (`thinking`, `checking: schema|rules|dry_run`) → `{ changeRequestId, kind, patch?, diff_plain?, checks?, question?, reason? }` |
| POST `/api/agent/chat` | `{ conversationId?, message, pageContext }` | SSE tokens, `tool` events (name + short summary), `cited` records, `action_card` |
| POST `/api/agent/actions/:id/approve` | `{ edits? }` | result of the underlying server action |
| POST `/api/agent/import` | `{ fileId, entity }` | `ImportMapping` + preview rows |
| POST `/api/agent/transcribe` | audio (webm/opus) | `{ text, language }` |

## 2. Specs

| Method & path | Purpose |
| --- | --- |
| GET `/api/specs/:module` | Effective spec + version |
| GET `/api/specs/:module/versions` | History (version, author, approver, note, diff_plain) |
| POST `/api/specs/:module/versions` | `{ changeRequestId }` → commit (owner/approver only) |
| POST `/api/specs/:module/restore` | `{ version }` → new version restoring that spec |

## 3. Module server actions (signatures)

**Finance:** `createAccount, updateAccount, archiveAccount, saveJournalDraft, submitJournal, approveJournal, postJournal, reverseJournal(id, date, memo), getTrialBalance(periodId, opts), getLedger(accountId, range), closeTaskUpdate, lockPeriod(periodId)`.

**Sales:** `upsertCustomer, createDeal, moveDeal(id, stage), createQuote, sendQuote, convertQuoteToOrder, confirmOrder, createDelivery(orderId, lines), createInvoice(fromOrderId | lines), issueInvoice, recordPayment(invoiceIds, amount, method), createCreditNote`.

**Inventory:** `upsertProduct, createMove, createTransfer, startCount, saveCountLines, postCount, setReorderPoint, getStockLevels(filters), getReorderSuggestions()`.

**Purchasing:** `createRequisition, approveRequisition, createRfq, recordRfqQuote, awardRfq → PO, createPo, submitPo, approvePo, receiveGoods(poId, lines), createBill(fromPoId), matchBill, payBills`.

**POS:** `openShift(registerId, float)`, `createPosOrder(clientUuid, lines, payments, customerId?)` (idempotent on `clientUuid`), `refundPosOrder`, `closeShift(id, countedCash)`, `postDayEnd(shiftId)`.

**Settings:** `updateCompany, inviteUser, updateMembership, upsertRole, updateBranding, toggleModule, connectIntegration, exportAudit`.

## 4. Other routes

`POST /api/import/upload` (multipart, ≤ 20 MB) → `{ fileId }` · `GET /api/files/:id` (signed redirect) · `GET /api/reports/:key?params` (JSON, `?format=pdf|xlsx`) · `POST /api/cron/scheduled-reports` (internal, secret header) · `GET /api/health` (db, ollama, storage).

## 5. Reading data in pages

Server components call `packages/modules/<m>/queries.ts` functions (`listProducts(tx, filters, page)` etc.) directly — no internal HTTP. Lists use cursor pagination (25 per page, as in the designs), sort and filter params in the URL (`?status=posted&sort=-date`).
