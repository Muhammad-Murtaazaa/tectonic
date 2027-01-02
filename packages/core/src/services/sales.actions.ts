import { audit } from '../audit';
import { enforceRequired } from './customize.actions';
import { err } from '../errors';
import { fmtPKR, qty as roundQty } from '../money';
import { nextNumber } from '../numbering';
import { can } from '../permissions';
import { accountByCode, postEntry, requireOpenPeriod } from '../posting';
import { allowNegative, issueStock, onHand } from '../stock';
import type { Store } from '../store';
import type { Ctx } from '../types';
import { assertValid, isoDate, optMinor, optString, positiveQty, reqArray, reqString, todayIso } from '../validate';

/**
 * Sales & CRM (PRD §8.2). Lifecycle: Quotation → Sales order → Delivery →
 * Invoice → Paid. Postings go through the posting engine, stock through the
 * stock engine — never reimplemented here:
 *   delivery  Dr 5110 COGS / Cr 1140 Inventory     (at moving-average cost)
 *   invoice   Dr 1130 AR   / Cr 4110 Sales (+ Cr 2130 Sales tax payable)
 *   payment   Dr 1120 Bank (or 1110 Cash) / Cr 1130 AR
 *   credit    Dr 4110 Sales (+ Dr 2130 tax) / Cr 1130 AR
 * Money is integer minor units. taxRate convention: >1 means percent
 * (18 = 18%), <=1 means a fraction (0.18 = 18%).
 */

export const DEAL_STAGES = ['qualified', 'proposal', 'negotiation', 'verbal_yes', 'won', 'lost'] as const;
export type DealStage = (typeof DEAL_STAGES)[number];
export const STAGE_LABELS: Record<string, string> = {
  qualified: 'Qualified', proposal: 'Proposal', negotiation: 'Negotiation',
  verbal_yes: 'Verbal yes', won: 'Won', lost: 'Lost',
};
export const STAGE_PROBABILITY: Record<string, number> = {
  qualified: 20, proposal: 40, negotiation: 60, verbal_yes: 85, won: 100, lost: 0,
};
export const QUOTE_STATUSES = ['draft', 'sent', 'accepted', 'rejected', 'expired', 'converted'] as const;
export const ORDER_STATUSES = ['draft', 'confirmed', 'partially_delivered', 'delivered', 'invoiced', 'cancelled'] as const;
export const INVOICE_STATUSES = ['draft', 'issued', 'partially_paid', 'paid', 'void'] as const;
/** Document lifecycle for StageTracker: Quotation → Order → Delivery → Invoice → Paid. */
export const LIFECYCLE = ['Quotation', 'Sales order', 'Delivery', 'Invoice', 'Paid'] as const;

// ---------------------------------------------------------------- helpers
function requireSales(ctx: Ctx, entity: string, action: string, alsoFinance = false) {
  if (can(ctx, `sales.${entity}`, action)) return;
  if (alsoFinance && can(ctx, 'finance', action === 'view' ? 'view' : 'create')) return;
  throw err('FORBIDDEN', `You don't have access to sales ${entity}. Ask the owner for access.`);
}
const pick = (o: any, keys: string[]) => Object.fromEntries(keys.filter((k) => o?.[k] !== undefined).map((k) => [k, o[k]]));
export const taxFraction = (r: any) => { const n = Number(r) || 0; return n > 1 ? n / 100 : n; };

export interface NormLine {
  productId: string | null; description: string; qty: number; uom: string | null;
  unitPriceMinor: number; discountPct: number; taxRate: number;
  amountMinor: number; taxMinor: number; totalMinor: number;
}
function normLines(store: Store, ctx: Ctx, raw: any, field = 'lines'): NormLine[] {
  const rows = reqArray<any>(raw, field, 'Lines', 1);
  return rows.map((l, i) => {
    assertValid(l && typeof l === 'object', `Line ${i + 1} is invalid`, { [field]: `Line ${i + 1} is invalid` });
    const product = l.productId ? store.must('products', String(l.productId), ctx.tenantId, 'Product') : null;
    assertValid(!product || !['inactive', 'archived'].includes(product.status),
      `${product?.name} is ${product?.status} and cannot be sold`, { lines: `${product?.name} is ${product?.status}` });
    const q = positiveQty(l.qty ?? 1, 'qty', `Line ${i + 1} quantity`);
    const unitPriceMinor = optMinor(
      l.unitPriceMinor ?? l.priceMinor ?? l.rateMinor ?? product?.salePriceMinor ?? 0,
      'unitPriceMinor', `Line ${i + 1} rate`);
    const discountPct = l.discountPct === undefined ? 0 : Number(l.discountPct);
    assertValid(Number.isFinite(discountPct) && discountPct >= 0 && discountPct <= 100,
      `Line ${i + 1} discount must be between 0 and 100%`, { lines: `Line ${i + 1} discount is out of range` });
    const taxRate = l.taxRate !== undefined ? Number(l.taxRate) : Number(product?.taxRate) || 0;
    assertValid(Number.isFinite(taxRate) && taxRate >= 0 && taxRate <= 100,
      `Line ${i + 1} tax rate must be between 0 and 100%`, { lines: `Line ${i + 1} tax rate is out of range` });
    const amountMinor = Math.round(q * unitPriceMinor * (1 - discountPct / 100));
    const taxMinor = Math.round(amountMinor * taxFraction(taxRate));
    return {
      productId: product?.id ?? null,
      description: optString(l.description ?? l.name, 'description') ?? product?.name ?? `Line ${i + 1}`,
      qty: q, uom: optString(l.uom, 'uom') ?? product?.baseUom ?? null,
      unitPriceMinor, discountPct, taxRate, amountMinor, taxMinor, totalMinor: amountMinor + taxMinor,
    };
  });
}
const totalsOf = (lines: NormLine[]) => ({
  subtotalMinor: lines.reduce((a, l) => a + l.amountMinor, 0),
  taxMinor: lines.reduce((a, l) => a + l.taxMinor, 0),
  totalMinor: lines.reduce((a, l) => a + l.totalMinor, 0),
});
function insertLines(store: Store, ctx: Ctx, coll: any, parentKey: string, parentId: string, lines: NormLine[]) {
  return lines.map((l, i) => store.insert(coll, { tenantId: ctx.tenantId, [parentKey]: parentId, lineNo: i + 1, ...l, createdBy: ctx.userId }));
}
function replaceLines(store: Store, ctx: Ctx, coll: any, parentKey: string, parentId: string, lines: NormLine[]) {
  for (const old of store.find(coll, ctx.tenantId, (l: any) => l[parentKey] === parentId)) store.remove(coll, old.id, ctx.tenantId);
  return insertLines(store, ctx, coll, parentKey, parentId, lines);
}
const linesOf = (store: Store, ctx: Ctx, coll: any, parentKey: string, parentId: string) =>
  store.find(coll, ctx.tenantId, (l: any) => l[parentKey] === parentId).sort((a: any, b: any) => (a.lineNo || 0) - (b.lineNo || 0));
const withLines = (store: Store, ctx: Ctx, coll: any, parentKey: string, doc: any) =>
  ({ ...doc, lines: linesOf(store, ctx, coll, parentKey, doc.id) });

/** Open balance of one invoice: total − paid − credited. Draft/void owe nothing. */
export function invoiceBalance(inv: any): number {
  if (!inv || inv.status === 'draft' || inv.status === 'void') return 0;
  return Math.max(0, (inv.totalMinor || 0) - (inv.paidMinor || 0) - (inv.creditedMinor || 0));
}
export const isOverdue = (inv: any, today = todayIso()) =>
  invoiceBalance(inv) > 0 && !!inv.dueDate && String(inv.dueDate).slice(0, 10) < today;
/** Display status: stored status, with overdue derived (never stored stale). */
export const invoiceDisplayStatus = (inv: any, today = todayIso()) =>
  isOverdue(inv, today) ? 'overdue' : inv.status;
export function customerOutstanding(store: Store, tenantId: string, customerId: string): number {
  return store.find('invoices', tenantId, (i: any) => i.customerId === customerId)
    .reduce((a: number, i: any) => a + invoiceBalance(i), 0);
}
export function overdueInvoices(store: Store, tenantId: string, today = todayIso()) {
  return store.all('invoices', tenantId).filter((i: any) => isOverdue(i, today))
    .sort((a: any, b: any) => String(a.dueDate).localeCompare(String(b.dueDate)));
}
/** Ageing buckets (current / 1–30 / 31–60 / 61–90 / 90+) in minor units. */
export function ageing(store: Store, tenantId: string, customerId?: string, today = todayIso()) {
  const b = { currentMinor: 0, d1_30Minor: 0, d31_60Minor: 0, d61_90Minor: 0, d90plusMinor: 0, totalMinor: 0 };
  for (const inv of store.all('invoices', tenantId)) {
    if (customerId && inv.customerId !== customerId) continue;
    const bal = invoiceBalance(inv); if (!bal) continue;
    const dueMs = inv.dueDate ? Date.parse(String(inv.dueDate).slice(0, 10)) : NaN;
    const days = Number.isNaN(dueMs) ? 0 : Math.floor((Date.parse(today) - dueMs) / 86400000);
    if (days <= 0) b.currentMinor += bal;
    else if (days <= 30) b.d1_30Minor += bal;
    else if (days <= 60) b.d31_60Minor += bal;
    else if (days <= 90) b.d61_90Minor += bal;
    else b.d90plusMinor += bal;
    b.totalMinor += bal;
  }
  return b;
}
/** Gross invoiced against an order (issued+; drafts only when asked). */
export function orderInvoicedMinor(store: Store, tenantId: string, orderId: string, includeDrafts = false): number {
  return store.find('invoices', tenantId, (i: any) => i.salesOrderId === orderId
    && i.status !== 'void' && (includeDrafts || i.status !== 'draft'))
    .reduce((a: number, i: any) => a + (i.totalMinor || 0), 0);
}
/**
 * Credit exposure: unpaid invoice balances PLUS the uninvoiced part of
 * confirmed orders. Counting only invoices let several orders each under
 * the limit confirm against the same headroom; counting the full order
 * again at invoice time would double-count, so callers pass
 * alreadyCountedMinor for the part of a new invoice already reserved.
 */
export function customerExposure(store: Store, tenantId: string, customerId: string): number {
  let exposure = customerOutstanding(store, tenantId, customerId);
  for (const o of store.find('salesOrders', tenantId, (x: any) => x.customerId === customerId
    && ['confirmed', 'partially_delivered', 'delivered', 'invoiced'].includes(x.status))) {
    exposure += Math.max(0, (o.totalMinor || 0) - orderInvoicedMinor(store, tenantId, o.id));
  }
  return exposure;
}
function assertCreditLimit(store: Store, ctx: Ctx, customer: any, addMinor: number, input: any,
  opts: { docLabel?: string; alreadyCountedMinor?: number } = {}) {
  const limit = customer.creditLimitMinor || 0;
  if (!limit) return;
  const exposure = customerExposure(store, ctx.tenantId, customer.id);
  const projected = exposure - (opts.alreadyCountedMinor || 0) + addMinor;
  if (projected <= limit) return;
  // An override needs a real approver: the creditApproved flag (or an
  // approvedBy name) only counts when the caller holds an approve
  // permission, so a sales rep cannot self-approve past the limit.
  // ctx.approvedBy is set by the assistant approval flow after a human
  // approved, so it counts on its own.
  const flag = input?.creditApproved === true || !!input?.approvedBy;
  const canApprove = can(ctx, 'sales.order', 'approve') || can(ctx, 'sales.invoice', 'approve')
    || can(ctx, 'finance', 'approve');
  if (ctx.approvedBy || (flag && canApprove)) return;
  const doc = opts.docLabel || 'document';
  throw err('CONFLICT',
    `${customer.name} would exceed their credit limit: ${fmtPKR(exposure)} already committed (unpaid invoices + confirmed orders) + ${fmtPKR(addMinor - (opts.alreadyCountedMinor || 0))} new = ${fmtPKR(projected)} against a ${fmtPKR(limit)} limit. This ${doc} is pending credit approval: an approver must confirm (creditApproved) before it can go ahead.`,
    { creditLimitMinor: `Over the ${fmtPKR(limit)} credit limit — approval required` });
}
/** New commitments (quote/order) need an active customer; settling existing ones does not. */
function assertActiveCustomer(customer: any, docLabel: string) {
  if (customer.status === 'inactive')
    throw err('CONFLICT', `${customer.name} is inactive; reactivate the customer before creating a ${docLabel} for them`,
      { customerId: 'Customer is inactive' });
}
/**
 * Fail before any mutation when the journal cannot post (locked/missing
 * period, missing/inactive/heading account). Without this, postEntry
 * threw after the document (and, for deliveries, the stock issue) was
 * already written, leaving a half-posted record a retry would duplicate.
 */
function preflightPosting(store: Store, tenantId: string, date: string, codes: string[]) {
  requireOpenPeriod(store, tenantId, date);
  for (const code of codes) {
    const account = accountByCode(store, tenantId, code);
    if (!account) throw err('NOT_FOUND', `Account ${code} not found for this business`, { lines: `Account ${code} not found` });
    if (account.isActive === false) throw err('VALIDATION', `Account ${account.code} ${account.name} is inactive and cannot be posted to`, { lines: `Account ${account.code} is inactive` });
    if (account.isPostable === false) throw err('VALIDATION', `Account ${account.code} ${account.name} is a heading account; post to one of its child accounts`, { lines: `Account ${account.code} is not postable` });
  }
}
/** Order status from delivery + invoicing progress (never regresses a cancelled order). */
function refreshOrderStatus(store: Store, ctx: Ctx, orderId: string) {
  const order = store.get('salesOrders', orderId, ctx.tenantId);
  if (!order || order.status === 'cancelled' || order.status === 'draft') return order;
  const soLines = linesOf(store, ctx, 'soLines', 'salesOrderId', order.id);
  const fullyDelivered = soLines.length > 0 && soLines.every((l: any) => (l.deliveredQty || 0) >= (l.qty || 0));
  const anyDelivered = soLines.some((l: any) => (l.deliveredQty || 0) > 0);
  const invoiced = orderInvoicedMinor(store, ctx.tenantId, order.id);
  const status = (order.totalMinor || 0) > 0 && invoiced >= (order.totalMinor || 0) ? 'invoiced'
    : fullyDelivered ? 'delivered' : anyDelivered ? 'partially_delivered' : 'confirmed';
  return status === order.status ? order : store.update('salesOrders', order.id, ctx.tenantId, { status });
}
const addDays = (iso: string, days: number) => {
  const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

// ---------------------------------------------------------------- customers
export function upsertCustomer(store: Store, ctx: Ctx, input: any = {}) {
  requireSales(ctx, 'customer', input.id ? 'edit' : 'create');
  const existing = input.id ? store.must('customers', String(input.id), ctx.tenantId, 'Customer') : null;
  const name = input.name !== undefined ? reqString(input.name, 'name', 'Customer name') : existing?.name;
  assertValid(!!name, 'Customer name is required', { name: 'Customer name is required' });
  // On edit, an omitted field keeps its stored value: a partial update
  // used to wipe phone/email and reset creditLimitMinor to 0 (no limit).
  const keep = (key: string, value: any) => (value !== undefined ? value : existing?.[key] ?? null);
  const email = keep('email', input.email !== undefined ? optString(input.email, 'email') ?? null : undefined);
  assertValid(!email || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email), 'Email does not look valid', { email: 'Email does not look valid' });
  let paymentTermsDays = existing?.paymentTermsDays ?? 30;
  if (input.paymentTermsDays !== undefined) {
    const n = Number(input.paymentTermsDays);
    assertValid(Number.isFinite(n) && n >= 0 && n <= 3650, 'Payment terms must be 0-3650 days',
      { paymentTermsDays: 'Payment terms must be 0-3650 days' });
    paymentTermsDays = Math.round(n);
  }
  const fields: any = {
    name,
    phone: keep('phone', input.phone !== undefined ? optString(input.phone, 'phone') ?? null : undefined),
    email,
    ntn: keep('ntn', input.ntn !== undefined ? optString(input.ntn, 'ntn') ?? null : undefined),
    address: keep('address', input.address !== undefined ? optString(input.address, 'address') ?? null : undefined),
    city: keep('city', input.city !== undefined ? optString(input.city, 'city') ?? null : undefined),
    creditLimitMinor: input.creditLimitMinor !== undefined
      ? optMinor(input.creditLimitMinor, 'creditLimitMinor', 'Credit limit') : existing?.creditLimitMinor ?? 0,
    paymentTermsDays,
    status: input.status !== undefined ? (input.status === 'inactive' ? 'inactive' : 'active')
      : existing?.status ?? 'active',
  };
  enforceRequired(store, ctx, 'customer', fields);
  if (input.id) {
    const before = { ...existing };
    const after = store.update('customers', before.id, ctx.tenantId, fields);
    audit(store, ctx, 'sales.customer.update', 'customer', after.id, before, after);
    return { ...after, outstandingMinor: customerOutstanding(store, ctx.tenantId, after.id) };
  }
  const code = optString(input.code, 'code') ?? nextNumber(store, ctx.tenantId, 'CUS');
  if (store.find('customers', ctx.tenantId, (c: any) => c.code === code).length)
    throw err('CONFLICT', `Customer code ${code} is already in use`, { code: 'Already in use' });
  const rec = store.insert('customers', { tenantId: ctx.tenantId, code, ...fields, createdBy: ctx.userId });
  audit(store, ctx, 'sales.customer.create', 'customer', rec.id, null, rec);
  return { ...rec, outstandingMinor: 0 };
}

// ---------------------------------------------------------------- deals
export function createDeal(store: Store, ctx: Ctx, input: any = {}) {
  requireSales(ctx, 'deal', 'create');
  const title = reqString(input.title, 'title', 'Deal title');
  const customer = input.customerId ? store.must('customers', String(input.customerId), ctx.tenantId, 'Customer') : null;
  const stage: string = DEAL_STAGES.includes(input.stage) ? input.stage : 'qualified';
  const rec = store.insert('deals', {
    tenantId: ctx.tenantId, number: nextNumber(store, ctx.tenantId, 'D'), title,
    customerId: customer?.id ?? null, customerName: customer?.name ?? optString(input.customerName, 'customerName') ?? null,
    stage, valueMinor: optMinor(input.valueMinor, 'valueMinor', 'Deal value'),
    probability: input.probability !== undefined ? Math.min(100, Math.max(0, Number(input.probability) || 0)) : STAGE_PROBABILITY[stage],
    ownerId: optString(input.ownerId, 'ownerId') ?? ctx.userId,
    ownerName: optString(input.ownerName, 'ownerName') ?? ctx.userName ?? null,
    expectedCloseDate: input.expectedCloseDate ? isoDate(input.expectedCloseDate, 'expectedCloseDate', 'Expected close') : null,
    notes: optString(input.notes, 'notes') ?? null,
    closedAt: stage === 'won' || stage === 'lost' ? new Date().toISOString() : null, createdBy: ctx.userId,
  });
  audit(store, ctx, 'sales.deal.create', 'deal', rec.id, null, rec);
  return rec;
}
export function moveDeal(store: Store, ctx: Ctx, input: any = {}) {
  requireSales(ctx, 'deal', 'edit');
  const deal = store.must('deals', reqString(input.id ?? input.dealId, 'id', 'Deal'), ctx.tenantId, 'Deal');
  const stage = reqString(input.stage, 'stage', 'Stage');
  assertValid((DEAL_STAGES as readonly string[]).includes(stage),
    `Stage must be one of: ${DEAL_STAGES.join(', ')}`, { stage: 'Unknown stage' });
  const before = { ...deal };
  const patch: any = {
    stage,
    probability: input.probability !== undefined
      ? Math.min(100, Math.max(0, Number(input.probability) || 0)) : STAGE_PROBABILITY[stage],
    closedAt: stage === 'won' || stage === 'lost' ? new Date().toISOString() : null,
    ...pick(input, ['valueMinor', 'expectedCloseDate', 'title', 'notes']),
  };
  if (patch.valueMinor !== undefined) patch.valueMinor = optMinor(patch.valueMinor, 'valueMinor', 'Deal value');
  if (patch.title !== undefined) patch.title = reqString(patch.title, 'title', 'Deal title');
  if (patch.notes !== undefined) patch.notes = optString(patch.notes, 'notes') ?? null;
  if (patch.expectedCloseDate) patch.expectedCloseDate = isoDate(patch.expectedCloseDate, 'expectedCloseDate', 'Expected close');
  const after = store.update('deals', deal.id, ctx.tenantId, patch);
  audit(store, ctx, 'sales.deal.move', 'deal', deal.id, before, after);
  return after;
}

// ---------------------------------------------------------------- quotes
export function createQuote(store: Store, ctx: Ctx, input: any = {}) {
  requireSales(ctx, 'quote', 'create');
  const customer = store.must('customers', reqString(input.customerId, 'customerId', 'Customer'), ctx.tenantId, 'Customer');
  assertActiveCustomer(customer, 'quote');
  const deal = input.dealId ? store.must('deals', String(input.dealId), ctx.tenantId, 'Deal') : null;
  assertValid(!deal?.customerId || deal.customerId === customer.id,
    'That deal belongs to a different customer', { dealId: 'Deal belongs to a different customer' });
  const lines = normLines(store, ctx, input.lines);
  const quoteDate = input.quoteDate ? isoDate(input.quoteDate, 'quoteDate', 'Quote date') : todayIso();
  const validUntil = input.validUntil ? isoDate(input.validUntil, 'validUntil', 'Valid until') : addDays(quoteDate, 30);
  assertValid(validUntil >= quoteDate, 'Valid until cannot be before the quote date',
    { validUntil: 'Before the quote date' });
  const rec = store.insert('quotes', {
    tenantId: ctx.tenantId, number: nextNumber(store, ctx.tenantId, 'QT'),
    customerId: customer.id, dealId: deal?.id ?? null,
    status: input.send ? 'sent' : 'draft', sentAt: input.send ? new Date().toISOString() : null,
    quoteDate, validUntil,
    revision: 1, convertedOrderId: null, notes: optString(input.notes, 'notes') ?? null,
    ...totalsOf(lines), createdBy: ctx.userId,
  });
  const saved = insertLines(store, ctx, 'quoteLines', 'quoteId', rec.id, lines);
  audit(store, ctx, 'sales.quote.create', 'quote', rec.id, null, { ...rec, lines: saved });
  return { ...rec, lines: saved };
}
export function updateQuote(store: Store, ctx: Ctx, input: any = {}) {
  requireSales(ctx, 'quote', 'edit');
  const quote = store.must('quotes', reqString(input.id ?? input.quoteId, 'id', 'Quote'), ctx.tenantId, 'Quote');
  if (!['draft', 'sent'].includes(quote.status))
    throw err('CONFLICT', `${quote.number} is ${quote.status} and cannot be edited; create a new quote instead`);
  const before = withLines(store, ctx, 'quoteLines', 'quoteId', { ...quote });
  const patch: any = { revision: (quote.revision || 1) + 1 };
  if (input.customerId) {
    const cust = store.must('customers', String(input.customerId), ctx.tenantId, 'Customer');
    assertActiveCustomer(cust, 'quote');
    patch.customerId = cust.id;
  }
  if (input.validUntil) {
    patch.validUntil = isoDate(input.validUntil, 'validUntil', 'Valid until');
    assertValid(patch.validUntil >= String(quote.quoteDate || todayIso()).slice(0, 10),
      'Valid until cannot be before the quote date', { validUntil: 'Before the quote date' });
  }
  if (input.notes !== undefined) patch.notes = optString(input.notes, 'notes') ?? null;
  let saved = before.lines;
  if (input.lines) {
    const lines = normLines(store, ctx, input.lines);
    Object.assign(patch, totalsOf(lines));
    saved = replaceLines(store, ctx, 'quoteLines', 'quoteId', quote.id, lines);
  }
  const after = store.update('quotes', quote.id, ctx.tenantId, patch);
  audit(store, ctx, 'sales.quote.update', 'quote', quote.id, before, { ...after, lines: saved });
  return { ...after, lines: saved };
}
export function sendQuote(store: Store, ctx: Ctx, input: any = {}) {
  requireSales(ctx, 'quote', 'edit');
  const quote = store.must('quotes', reqString(input.id ?? input.quoteId, 'id', 'Quote'), ctx.tenantId, 'Quote');
  if (!['draft', 'sent'].includes(quote.status))
    throw err('CONFLICT', `${quote.number} is ${quote.status} and cannot be sent; create a new quote instead`);
  const before = { ...quote };
  const after = store.update('quotes', quote.id, ctx.tenantId,
    { status: 'sent', sentAt: new Date().toISOString(), sentTo: optString(input.sentTo, 'sentTo') ?? quote.sentTo ?? null });
  audit(store, ctx, 'sales.quote.send', 'quote', quote.id, before, after);
  return withLines(store, ctx, 'quoteLines', 'quoteId', after);
}
export function convertQuoteToOrder(store: Store, ctx: Ctx, input: any = {}) {
  requireSales(ctx, 'order', 'create');
  const quote = store.must('quotes', reqString(input.id ?? input.quoteId, 'id', 'Quote'), ctx.tenantId, 'Quote');
  if (quote.convertedOrderId) {
    const existing = store.get('salesOrders', quote.convertedOrderId, ctx.tenantId);
    if (existing) return { ...withLines(store, ctx, 'soLines', 'salesOrderId', existing), alreadyConverted: true };
  }
  if (!['draft', 'sent', 'accepted'].includes(quote.status))
    throw err('CONFLICT', `${quote.number} is ${quote.status} and cannot be converted to an order; create a new quote instead`);
  // An accepted quote was agreed in time; expiry only blocks draft/sent.
  if (quote.status !== 'accepted' && quote.validUntil && String(quote.validUntil).slice(0, 10) < todayIso())
    throw err('CONFLICT', `${quote.number} expired on ${String(quote.validUntil).slice(0, 10)}; extend its validity or create a new quote before converting`);
  const customer = store.must('customers', quote.customerId, ctx.tenantId, 'Customer');
  const qLines = linesOf(store, ctx, 'quoteLines', 'quoteId', quote.id);
  assertValid(qLines.length > 0, `${quote.number} has no lines to convert`, { lines: 'Quote has no lines' });
  const lines = normLines(store, ctx, qLines);
  const totals = totalsOf(lines);
  // Confirming on convert is a confirmation: same credit gate as
  // confirmOrder, checked before anything is written so a blocked
  // convert leaves the quote untouched and still convertible.
  if (input.confirm) assertCreditLimit(store, ctx, customer, totals.totalMinor, input, { docLabel: 'order' });
  const order = store.insert('salesOrders', {
    tenantId: ctx.tenantId, number: nextNumber(store, ctx.tenantId, 'SO'),
    customerId: quote.customerId, quoteId: quote.id, dealId: quote.dealId ?? null,
    status: input.confirm ? 'confirmed' : 'draft',
    confirmedAt: input.confirm ? new Date().toISOString() : null,
    creditApproved: input.confirm ? (input.creditApproved === true || !!ctx.approvedBy) : false,
    orderDate: input.orderDate ? isoDate(input.orderDate, 'orderDate', 'Order date') : todayIso(),
    deliveryDate: input.deliveryDate ? isoDate(input.deliveryDate, 'deliveryDate', 'Delivery date') : null,
    ...totals, createdBy: ctx.userId,
  });
  const saved = insertLines(store, ctx, 'soLines', 'salesOrderId', order.id, lines);
  const before = { ...quote };
  store.update('quotes', quote.id, ctx.tenantId, { status: 'converted', convertedOrderId: order.id });
  audit(store, ctx, 'sales.quote.convert', 'quote', quote.id, before, { ...quote, convertedOrderId: order.id });
  // A converted quote means the deal was won; keep the pipeline honest.
  if (quote.dealId) {
    const deal = store.get('deals', quote.dealId, ctx.tenantId);
    if (deal && deal.stage !== 'won' && deal.stage !== 'lost') {
      const dealBefore = { ...deal };
      const dealAfter = store.update('deals', deal.id, ctx.tenantId,
        { stage: 'won', probability: 100, closedAt: new Date().toISOString() });
      audit(store, ctx, 'sales.deal.move', 'deal', deal.id, dealBefore, dealAfter);
    }
  }
  audit(store, ctx, 'sales.order.create', 'salesOrder', order.id, null, { ...order, lines: saved });
  return { ...order, lines: saved };
}

// ---------------------------------------------------------------- orders
export function createOrder(store: Store, ctx: Ctx, input: any = {}) {
  requireSales(ctx, 'order', 'create');
  const customer = store.must('customers', reqString(input.customerId, 'customerId', 'Customer'), ctx.tenantId, 'Customer');
  assertActiveCustomer(customer, 'sales order');
  const deal = input.dealId ? store.must('deals', String(input.dealId), ctx.tenantId, 'Deal') : null;
  assertValid(!deal?.customerId || deal.customerId === customer.id,
    'That deal belongs to a different customer', { dealId: 'Deal belongs to a different customer' });
  const lines = normLines(store, ctx, input.lines);
  const totals = totalsOf(lines);
  if (input.confirm) assertCreditLimit(store, ctx, customer, totals.totalMinor, input, { docLabel: 'order' });
  const order = store.insert('salesOrders', {
    tenantId: ctx.tenantId, number: nextNumber(store, ctx.tenantId, 'SO'),
    customerId: customer.id, quoteId: null, dealId: deal?.id ?? null,
    status: input.confirm ? 'confirmed' : 'draft',
    confirmedAt: input.confirm ? new Date().toISOString() : null,
    creditApproved: input.confirm ? (input.creditApproved === true || !!ctx.approvedBy) : false,
    orderDate: input.orderDate ? isoDate(input.orderDate, 'orderDate', 'Order date') : todayIso(),
    deliveryDate: input.deliveryDate ? isoDate(input.deliveryDate, 'deliveryDate', 'Delivery date') : null,
    ...totals, createdBy: ctx.userId,
  });
  const saved = insertLines(store, ctx, 'soLines', 'salesOrderId', order.id, lines);
  audit(store, ctx, 'sales.order.create', 'salesOrder', order.id, null, { ...order, lines: saved });
  return { ...order, lines: saved };
}
export function confirmOrder(store: Store, ctx: Ctx, input: any = {}) {
  requireSales(ctx, 'order', 'edit');
  const order = store.must('salesOrders', reqString(input.id ?? input.salesOrderId, 'id', 'Sales order'), ctx.tenantId, 'Sales order');
  if (order.status === 'cancelled') throw err('CONFLICT', `${order.number} is cancelled and cannot be confirmed`);
  if (order.status !== 'draft') return withLines(store, ctx, 'soLines', 'salesOrderId', order);
  const customer = store.must('customers', order.customerId, ctx.tenantId, 'Customer');
  // J5: confirming commits credit. Over the limit the order stays draft,
  // pending an approver, instead of silently confirming.
  assertCreditLimit(store, ctx, customer, order.totalMinor || 0, input, { docLabel: 'order' });
  const before = { ...order };
  const after = store.update('salesOrders', order.id, ctx.tenantId,
    { status: 'confirmed', confirmedAt: new Date().toISOString(),
      creditApproved: input.creditApproved === true || !!ctx.approvedBy });
  audit(store, ctx, 'sales.order.confirm', 'salesOrder', order.id, before, after);
  return withLines(store, ctx, 'soLines', 'salesOrderId', after);
}

// ---------------------------------------------------------------- delivery
export function createDelivery(store: Store, ctx: Ctx, input: any = {}) {
  requireSales(ctx, 'delivery', 'create');
  const order = input.salesOrderId
    ? store.must('salesOrders', String(input.salesOrderId), ctx.tenantId, 'Sales order') : null;
  if (order && (order.status === 'draft' || order.status === 'cancelled'))
    throw err('CONFLICT', `${order.number} is ${order.status}; confirm it before delivering`);
  const customerId = order?.customerId ?? reqString(input.customerId, 'customerId', 'Customer');
  const customer = store.must('customers', customerId, ctx.tenantId, 'Customer');
  assertValid(!order || !input.customerId || String(input.customerId) === order.customerId,
    `${order?.number} belongs to a different customer`, { customerId: 'Order belongs to a different customer' });
  const warehouseId = input.warehouseId
    ? store.must('warehouses', String(input.warehouseId), ctx.tenantId, 'Warehouse').id
    : (store.all('warehouses', ctx.tenantId)[0]?.id ?? undefined);
  const date = input.date ? isoDate(input.date, 'date', 'Delivery date') : todayIso();
  const soLines = order ? linesOf(store, ctx, 'soLines', 'salesOrderId', order.id) : [];
  const remainingOf = (l: any) => roundQty((l.qty || 0) - (l.deliveredQty || 0));

  // Resolve deliverable lines: explicit lines, else the order's undelivered qty.
  // Explicit lines against an order are allocated to its lines (by soLineId,
  // else by product/description) and capped at the undelivered quantity:
  // over-delivery and re-delivering the full quantity both issued stock
  // and posted COGS twice before this allocation existed.
  interface DLine { productId: string | null; description: string; qty: number; uom: string | null;
    allocs: { soLineId: string; qty: number }[] }
  let lines: DLine[];
  if (Array.isArray(input.lines) && input.lines.length) {
    const reserved = new Map<string, number>();
    lines = input.lines.map((l: any, i: number) => {
      const product = l.productId ? store.must('products', String(l.productId), ctx.tenantId, 'Product') : null;
      assertValid(!product || !['inactive', 'archived'].includes(product.status),
        `${product?.name} is ${product?.status} and cannot be delivered`, { lines: `${product?.name} is ${product?.status}` });
      const qty = positiveQty(l.qty, 'qty', `Line ${i + 1} quantity`);
      const description = optString(l.description, 'description') ?? product?.name ?? `Line ${i + 1}`;
      const allocs: { soLineId: string; qty: number }[] = [];
      if (order) {
        let candidates: any[];
        if (l.soLineId) {
          const so = soLines.find((x: any) => x.id === String(l.soLineId));
          assertValid(!!so, `Line ${i + 1} does not belong to ${order.number}`, { lines: `Line ${i + 1} is not on ${order.number}` });
          assertValid(!product || so.productId === product.id,
            `Line ${i + 1} product does not match the order line`, { lines: `Line ${i + 1} product mismatch` });
          candidates = [so];
        } else {
          candidates = soLines.filter((x: any) => product ? x.productId === product.id
            : !x.productId && x.description === description);
          assertValid(candidates.length > 0,
            `${description} is not on ${order.number}; deliver it on its own order or as a standalone delivery`,
            { lines: `${description} is not on ${order.number}` });
        }
        let left = qty;
        for (const so of candidates) {
          if (left <= 0) break;
          const avail = roundQty(remainingOf(so) - (reserved.get(so.id) || 0));
          const take = Math.min(Math.max(avail, 0), left);
          if (take > 0) { allocs.push({ soLineId: so.id, qty: take }); reserved.set(so.id, roundQty((reserved.get(so.id) || 0) + take)); left = roundQty(left - take); }
        }
        assertValid(left <= 0,
          `Cannot deliver ${qty} of ${description} against ${order.number}: only ${roundQty(qty - left)} left undelivered`,
          { lines: `Only ${roundQty(qty - left)} of ${description} left to deliver` });
      } else {
        assertValid(!l.soLineId, 'soLineId needs its salesOrderId', { lines: 'soLineId needs its salesOrderId' });
      }
      return { productId: product?.id ?? null, description, qty, uom: optString(l.uom, 'uom') ?? product?.baseUom ?? null, allocs };
    });
  } else if (order) {
    lines = soLines.filter((l: any) => remainingOf(l) > 0).map((l: any) => ({
      productId: l.productId ?? null, description: l.description, qty: remainingOf(l), uom: l.uom ?? null,
      allocs: [{ soLineId: l.id, qty: remainingOf(l) }],
    }));
    assertValid(lines.length > 0, `${order.number} is already fully delivered`, { lines: 'Nothing left to deliver' });
  } else throw err('VALIDATION', 'Delivery lines are required', { lines: 'Delivery lines are required' });

  // Pre-check stock at the actual warehouse the issue will deduct from
  // (issueStock with no warehouse only sees no-warehouse levels), so a
  // short line leaves nothing half-issued.
  const onHandAt = (productId: string) => warehouseId
    ? onHand(store, ctx.tenantId, productId, warehouseId)
    : roundQty(store.all('stockLevels', ctx.tenantId)
        .filter((l: any) => l.productId === productId && (l.warehouseId ?? null) === null)
        .reduce((a: number, l: any) => a + (l.qty || 0), 0));
  if (!allowNegative(store, ctx.tenantId)) {
    const need = new Map<string, number>();
    for (const l of lines) if (l.productId) need.set(l.productId, roundQty((need.get(l.productId) || 0) + l.qty));
    for (const [pid, q] of need) {
      const have = onHandAt(pid);
      if (have < q) {
        const prod = store.get('products', pid, ctx.tenantId);
        throw err('INSUFFICIENT_STOCK',
          `Not enough ${prod?.name ?? 'stock'} to deliver: need ${q}, have ${have}. Receive stock or reduce the delivery.`,
          { lines: `Need ${q} of ${prod?.name ?? pid}, have ${have}` });
      }
    }
  }
  // If this delivery will post COGS, prove the journal can post before
  // issuing any stock (locked period must not strand a half-delivery).
  const mayPostCogs = lines.some((l) => {
    if (!l.productId) return false;
    const prod = store.get('products', l.productId, ctx.tenantId);
    if ((prod?.costMinor || 0) > 0) return true;
    return store.all('stockLevels', ctx.tenantId).some((lv: any) => lv.productId === l.productId
      && (warehouseId ? lv.warehouseId === warehouseId : (lv.warehouseId ?? null) === null)
      && ((lv.valueMinor || 0) > 0 || (lv.avgCostMinor || 0) > 0));
  });
  if (mayPostCogs) preflightPosting(store, ctx.tenantId, date, ['5110', '1140']);

  const delivery = store.insert('deliveries', {
    tenantId: ctx.tenantId, number: nextNumber(store, ctx.tenantId, 'DN'),
    salesOrderId: order?.id ?? null, customerId: customer.id, warehouseId: warehouseId ?? null,
    status: 'delivered', deliveryDate: date, costMinor: 0, journalEntryId: null, createdBy: ctx.userId,
  });
  let costMinor = 0;
  const saved = lines.map((l, i) => {
    let lineCost = 0;
    if (l.productId) {
      const issued = issueStock(store, ctx, {
        productId: l.productId, warehouseId, qty: l.qty, date,
        sourceType: 'delivery', sourceId: delivery.id,
      });
      lineCost = Math.round(issued?.costMinor || 0);
      costMinor += lineCost;
    }
    for (const alloc of l.allocs) {
      const so = store.get('soLines', alloc.soLineId, ctx.tenantId);
      if (so) store.update('soLines', so.id, ctx.tenantId,
        { deliveredQty: roundQty((so.deliveredQty || 0) + alloc.qty) });
    }
    return store.insert('deliveryLines', {
      tenantId: ctx.tenantId, deliveryId: delivery.id, lineNo: i + 1,
      productId: l.productId, soLineId: l.allocs[0]?.soLineId ?? null,
      description: l.description, qty: l.qty, uom: l.uom, costMinor: lineCost, createdBy: ctx.userId,
    });
  });
  let journalEntryId: string | null = null;
  if (costMinor > 0) {
    const entry = postEntry(store, ctx, {
      date, journal: 'SJ', sourceType: 'delivery', sourceId: delivery.id,
      memo: `Delivery ${delivery.number} to ${customer.name}${order ? ` against ${order.number}` : ''}`,
      lines: [
        { accountCode: '5110', debitMinor: costMinor, partnerType: 'customer', partnerId: customer.id, description: 'Cost of goods sold' },
        { accountCode: '1140', creditMinor: costMinor, partnerType: 'customer', partnerId: customer.id, description: 'Inventory issued' },
      ],
    });
    journalEntryId = entry.id;
  }
  store.update('deliveries', delivery.id, ctx.tenantId, { costMinor, journalEntryId });
  if (order) refreshOrderStatus(store, ctx, order.id);
  const after = store.get('deliveries', delivery.id, ctx.tenantId);
  audit(store, ctx, 'sales.delivery.create', 'delivery', delivery.id, null, { ...after, lines: saved });
  return { ...after, lines: saved };
}

// ---------------------------------------------------------------- invoices
function postInvoice(store: Store, ctx: Ctx, inv: any, customer: any) {
  const lines: any[] = [
    { accountCode: '1130', debitMinor: inv.totalMinor, partnerType: 'customer', partnerId: customer.id, description: `Receivable ${inv.number}` },
    { accountCode: '4110', creditMinor: inv.subtotalMinor, partnerType: 'customer', partnerId: customer.id, description: 'Sales revenue' },
  ];
  if (inv.taxMinor > 0) lines.push({ accountCode: '2130', creditMinor: inv.taxMinor, partnerType: 'customer', partnerId: customer.id, description: 'Sales tax payable' });
  // A zero-subtotal (fully discounted) invoice still posts AR vs tax only if balanced;
  // postEntry rejects zero lines, so drop any zero line and skip a zero invoice.
  const usable = lines.filter((l) => (l.debitMinor || l.creditMinor) > 0);
  if (usable.length < 2 || inv.totalMinor === 0) return null;
  return postEntry(store, ctx, {
    date: inv.issueDate, journal: 'SJ', sourceType: 'invoice', sourceId: inv.id,
    memo: `Invoice ${inv.number} to ${customer.name}`, lines: usable,
  });
}
export function createInvoice(store: Store, ctx: Ctx, input: any = {}) {
  requireSales(ctx, 'invoice', 'create', true);
  const order = input.salesOrderId
    ? store.must('salesOrders', String(input.salesOrderId), ctx.tenantId, 'Sales order') : null;
  if (order && (order.status === 'draft' || order.status === 'cancelled'))
    throw err('CONFLICT', `${order.number} is ${order.status}; confirm it before invoicing`);
  const customer = store.must('customers',
    String(input.customerId ?? order?.customerId ?? ''), ctx.tenantId, 'Customer');
  assertValid(!order || customer.id === order.customerId,
    `${order?.number} belongs to a different customer`, { customerId: 'Order belongs to a different customer' });
  const draft = input.draft === true || input.status === 'draft';
  const issueDate = input.issueDate ? isoDate(input.issueDate, 'issueDate', 'Invoice date') : todayIso();
  const dueDate = input.dueDate ? isoDate(input.dueDate, 'dueDate', 'Due date')
    : addDays(issueDate, customer.paymentTermsDays ?? 30);
  assertValid(dueDate >= issueDate, 'Due date cannot be before the invoice date',
    { dueDate: 'Before the invoice date' });

  // Invoicing an order is capped at the order: cumulative invoices
  // (drafts reserve their share) may not exceed its total, and explicit
  // lines are allocated to order lines by quantity. Re-invoicing the
  // full order used to double receivables and revenue.
  const soLines = order ? linesOf(store, ctx, 'soLines', 'salesOrderId', order.id) : [];
  const alreadyInvoiced = order ? orderInvoicedMinor(store, ctx.tenantId, order.id, true) : 0;
  const remainingMinor = order ? (order.totalMinor || 0) - alreadyInvoiced : 0;
  if (order && remainingMinor <= 0)
    throw err('CONFLICT', `${order.number} is already fully invoiced (${fmtPKR(order.totalMinor || 0)})`,
      { salesOrderId: `${order.number} is already fully invoiced` });
  const legacyOrder = !!order && alreadyInvoiced > 0 && soLines.every((l: any) => !(l.invoicedQty > 0));
  let lines: NormLine[];
  let allocs: { soLineId: string; qty: number }[] = [];
  if (Array.isArray(input.lines) && input.lines.length) {
    lines = normLines(store, ctx, input.lines);
    if (order && !legacyOrder) {
      const reserved = new Map<string, number>();
      allocs = lines.flatMap((l, i) => {
        const candidates = soLines.filter((x: any) => l.productId ? x.productId === l.productId
          : !x.productId && x.description === l.description);
        assertValid(candidates.length > 0,
          `${l.description} is not on ${order.number}; invoice it without the order link if it is separate`,
          { lines: `${l.description} is not on ${order.number}` });
        const out: { soLineId: string; qty: number }[] = [];
        let left = l.qty;
        for (const so of candidates) {
          if (left <= 0) break;
          const avail = roundQty((so.qty || 0) - (so.invoicedQty || 0) - (reserved.get(so.id) || 0));
          const take = Math.min(Math.max(avail, 0), left);
          if (take > 0) { out.push({ soLineId: so.id, qty: take }); reserved.set(so.id, roundQty((reserved.get(so.id) || 0) + take)); left = roundQty(left - take); }
        }
        assertValid(left <= 0,
          `Cannot invoice ${l.qty} of ${l.description} against ${order.number}: only ${roundQty(l.qty - left)} left uninvoiced (line ${i + 1})`,
          { lines: `Only ${roundQty(l.qty - left)} of ${l.description} left to invoice` });
        return out;
      });
    }
  } else if (order) {
    if (legacyOrder) {
      // Order invoiced before per-line tracking: bill the exact balance,
      // splitting tax in the order's own proportion.
      const subtotalMinor = (order.totalMinor || 0) > 0
        ? Math.round(remainingMinor * (order.subtotalMinor || 0) / order.totalMinor) : remainingMinor;
      lines = [{ productId: null, description: `Balance of ${order.number}`, qty: 1, uom: null,
        unitPriceMinor: subtotalMinor, discountPct: 0, taxRate: 0,
        amountMinor: subtotalMinor, taxMinor: remainingMinor - subtotalMinor, totalMinor: remainingMinor }];
    } else {
      const raw = soLines
        .map((l: any) => ({ ...l, qty: roundQty((l.qty || 0) - (l.invoicedQty || 0)) }))
        .filter((l: any) => l.qty > 0);
      assertValid(raw.length > 0, `${order.number} has nothing left to invoice`,
        { salesOrderId: 'Nothing left to invoice' });
      lines = normLines(store, ctx, raw);
      allocs = raw.map((l: any) => ({ soLineId: l.id, qty: l.qty }));
    }
  } else {
    throw err('VALIDATION', 'Invoice lines are required', { lines: 'Add at least one line' });
  }
  const totals = totalsOf(lines);
  assertValid(totals.totalMinor > 0, 'Invoice total must be greater than zero', { lines: 'Invoice total is zero' });
  if (order) assertValid(totals.totalMinor <= remainingMinor,
    `${fmtPKR(totals.totalMinor)} is more than the ${fmtPKR(remainingMinor)} left uninvoiced on ${order.number}`,
    { lines: `Only ${fmtPKR(remainingMinor)} left on ${order.number}` });
  if (!draft) {
    // The uninvoiced part of this order is already in the customer's
    // exposure; only any excess over it is new credit.
    const counted = order
      ? Math.min(totals.totalMinor, Math.max(0, (order.totalMinor || 0)
          - orderInvoicedMinor(store, ctx.tenantId, order.id))) : 0;
    assertCreditLimit(store, ctx, customer, totals.totalMinor, input,
      { docLabel: 'invoice', alreadyCountedMinor: counted });
    preflightPosting(store, ctx.tenantId, issueDate,
      totals.taxMinor > 0 ? ['1130', '4110', '2130'] : ['1130', '4110']);
  }
  const inv = store.insert('invoices', {
    tenantId: ctx.tenantId, number: nextNumber(store, ctx.tenantId, 'INV'),
    customerId: customer.id, salesOrderId: order?.id ?? null,
    status: draft ? 'draft' : 'issued', issueDate, dueDate,
    ...totals, paidMinor: 0, creditedMinor: 0, journalEntryId: null,
    creditApproved: input.creditApproved === true || !!ctx.approvedBy,
    notes: optString(input.notes, 'notes') ?? null, createdBy: ctx.userId,
  });
  const saved = insertLines(store, ctx, 'invoiceLines', 'invoiceId', inv.id, lines);
  for (const alloc of allocs) {
    const so = store.get('soLines', alloc.soLineId, ctx.tenantId);
    if (so) store.update('soLines', so.id, ctx.tenantId,
      { invoicedQty: roundQty((so.invoicedQty || 0) + alloc.qty) });
  }
  if (!draft) {
    const entry = postInvoice(store, ctx, inv, customer);
    if (entry) store.update('invoices', inv.id, ctx.tenantId, { journalEntryId: entry.id });
    if (order) refreshOrderStatus(store, ctx, order.id);
  }
  const after = store.get('invoices', inv.id, ctx.tenantId);
  audit(store, ctx, draft ? 'sales.invoice.create' : 'sales.invoice.issue', 'invoice', inv.id, null, { ...after, lines: saved });
  return { ...after, lines: saved, balanceMinor: invoiceBalance(after) };
}
export function issueInvoice(store: Store, ctx: Ctx, input: any = {}) {
  requireSales(ctx, 'invoice', 'edit', true);
  const inv = store.must('invoices', reqString(input.id ?? input.invoiceId, 'id', 'Invoice'), ctx.tenantId, 'Invoice');
  if (inv.status !== 'draft') throw err('CONFLICT', `${inv.number} is ${inv.status}; only a draft can be issued`);
  const customer = store.must('customers', inv.customerId, ctx.tenantId, 'Customer');
  const order = inv.salesOrderId ? store.get('salesOrders', inv.salesOrderId, ctx.tenantId) : null;
  if (order?.status === 'cancelled')
    throw err('CONFLICT', `${order.number} is cancelled; ${inv.number} cannot be issued against it`);
  const issueDate = input.issueDate ? isoDate(input.issueDate, 'issueDate', 'Invoice date') : inv.issueDate || todayIso();
  const dueDate = input.dueDate ? isoDate(input.dueDate, 'dueDate', 'Due date') : inv.dueDate;
  assertValid(!dueDate || dueDate >= issueDate, 'Due date cannot be before the invoice date',
    { dueDate: 'Before the invoice date' });
  const counted = order
    ? Math.min(inv.totalMinor || 0, Math.max(0, (order.totalMinor || 0)
        - orderInvoicedMinor(store, ctx.tenantId, order.id))) : 0;
  assertCreditLimit(store, ctx, customer, inv.totalMinor || 0, input,
    { docLabel: 'invoice', alreadyCountedMinor: counted });
  preflightPosting(store, ctx.tenantId, issueDate,
    (inv.taxMinor || 0) > 0 ? ['1130', '4110', '2130'] : ['1130', '4110']);
  const before = { ...inv };
  const patch: any = { status: 'issued', issueDate };
  if (input.dueDate) patch.dueDate = dueDate;
  const updated = store.update('invoices', inv.id, ctx.tenantId, patch);
  const entry = postInvoice(store, ctx, updated, customer);
  if (entry) store.update('invoices', inv.id, ctx.tenantId, { journalEntryId: entry.id });
  if (order) refreshOrderStatus(store, ctx, order.id);
  const after = store.get('invoices', inv.id, ctx.tenantId);
  audit(store, ctx, 'sales.invoice.issue', 'invoice', inv.id, before, after);
  return { ...withLines(store, ctx, 'invoiceLines', 'invoiceId', after), balanceMinor: invoiceBalance(after) };
}

// ---------------------------------------------------------------- payments
export function recordPayment(store: Store, ctx: Ctx, input: any = {}) {
  requireSales(ctx, 'payment', 'create', true);
  const rawAllocs: { invoiceId: string; amountMinor: number }[] = Array.isArray(input.allocations) && input.allocations.length
    ? input.allocations.map((a: any) => ({
        invoiceId: reqString(a.invoiceId, 'invoiceId', 'Invoice'),
        amountMinor: optMinor(a.amountMinor, 'amountMinor', 'Allocated amount'),
      }))
    : [{ invoiceId: reqString(input.invoiceId, 'invoiceId', 'Invoice'),
         amountMinor: optMinor(input.amountMinor, 'amountMinor', 'Payment amount') }];
  // Aggregate per invoice first: two allocations to the same invoice
  // were each checked against the full balance, so together they could
  // overpay it and over-credit receivables.
  const allocMap = new Map<string, number>();
  for (const a of rawAllocs) allocMap.set(a.invoiceId, (allocMap.get(a.invoiceId) || 0) + a.amountMinor);
  const allocs = [...allocMap.entries()].map(([invoiceId, amountMinor]) => ({ invoiceId, amountMinor }));
  const invoices = allocs.map((a) => {
    const inv = store.must('invoices', a.invoiceId, ctx.tenantId, 'Invoice');
    assertValid(a.amountMinor > 0, `Allocated amount for ${inv.number} must be greater than zero`,
      { amountMinor: 'Must be greater than zero' });
    const bal = invoiceBalance(inv);
    assertValid(bal > 0, `${inv.number} has nothing outstanding (status ${inv.status})`,
      { invoiceId: `${inv.number} is not payable` });
    assertValid(a.amountMinor <= bal,
      `${fmtPKR(a.amountMinor)} is more than the ${fmtPKR(bal)} outstanding on ${inv.number}`,
      { amountMinor: `Only ${fmtPKR(bal)} outstanding on ${inv.number}` });
    return { inv, amountMinor: a.amountMinor };
  });
  const customerId = input.customerId ? String(input.customerId) : invoices[0].inv.customerId;
  const customer = store.must('customers', customerId, ctx.tenantId, 'Customer');
  for (const { inv } of invoices)
    assertValid(inv.customerId === customer.id, `${inv.number} belongs to a different customer`,
      { customerId: 'Invoices must all belong to the paying customer' });
  const totalMinor = invoices.reduce((a, x) => a + x.amountMinor, 0);
  const date = input.date ? isoDate(input.date, 'date', 'Payment date') : todayIso();
  const method = ['bank', 'cash', 'cheque', 'online'].includes(input.method) ? input.method : 'bank';
  const debitCode = input.accountCode ? String(input.accountCode) : method === 'cash' ? '1110' : '1120';
  const debitAccount = accountByCode(store, ctx.tenantId, debitCode);
  assertValid(!!debitAccount && ['cash', 'bank'].includes(debitAccount.subtype),
    `Payments must be received into a cash or bank account, not ${debitCode}`,
    { accountCode: 'Choose a cash or bank account' });
  preflightPosting(store, ctx.tenantId, date, [debitCode, '1130']);
  const payment = store.insert('paymentsIn', {
    tenantId: ctx.tenantId, number: nextNumber(store, ctx.tenantId, 'RCPT'),
    customerId: customer.id, date, method, amountMinor: totalMinor,
    reference: optString(input.reference, 'reference') ?? null,
    allocations: invoices.map(({ inv, amountMinor }) => ({ invoiceId: inv.id, invoiceNumber: inv.number, amountMinor })),
    journalEntryId: null, createdBy: ctx.userId,
  });
  const entry = postEntry(store, ctx, {
    date, journal: 'BR', sourceType: 'paymentIn', sourceId: payment.id,
    memo: `Payment ${payment.number} from ${customer.name}`,
    lines: [
      { accountCode: debitCode, debitMinor: totalMinor, partnerType: 'customer', partnerId: customer.id, description: `Received by ${method}` },
      { accountCode: '1130', creditMinor: totalMinor, partnerType: 'customer', partnerId: customer.id, description: 'Receivable settled' },
    ],
  });
  store.update('paymentsIn', payment.id, ctx.tenantId, { journalEntryId: entry.id });
  const updatedInvoices = invoices.map(({ inv, amountMinor }) => {
    const paidMinor = (inv.paidMinor || 0) + amountMinor;
    const settled = paidMinor + (inv.creditedMinor || 0) >= (inv.totalMinor || 0);
    return store.update('invoices', inv.id, ctx.tenantId,
      { paidMinor, status: settled ? 'paid' : 'partially_paid' });
  });
  const after = store.get('paymentsIn', payment.id, ctx.tenantId);
  audit(store, ctx, 'sales.payment.record', 'paymentIn', payment.id, null, after);
  return { ...after, invoices: updatedInvoices.map((i: any) => ({ ...i, balanceMinor: invoiceBalance(i) })) };
}

// ---------------------------------------------------------------- credit notes
export function createCreditNote(store: Store, ctx: Ctx, input: any = {}) {
  requireSales(ctx, 'creditNote', 'create', true);
  const inv = input.invoiceId ? store.must('invoices', String(input.invoiceId), ctx.tenantId, 'Invoice') : null;
  const customer = store.must('customers', String(input.customerId ?? inv?.customerId ?? ''), ctx.tenantId, 'Customer');
  assertValid(!inv || inv.customerId === customer.id, `${inv?.number} belongs to a different customer`,
    { customerId: 'Invoice belongs to a different customer' });
  if (inv && (inv.status === 'draft' || inv.status === 'void'))
    throw err('CONFLICT', `${inv.number} is ${inv.status}; a credit note needs an issued invoice`);
  let subtotalMinor: number, taxMinor: number, lines: NormLine[] = [];
  if (Array.isArray(input.lines) && input.lines.length) {
    lines = normLines(store, ctx, input.lines);
    ({ subtotalMinor, taxMinor } = totalsOf(lines));
  } else {
    const amount = optMinor(input.amountMinor, 'amountMinor', 'Credit amount');
    assertValid(amount > 0, 'Credit amount must be greater than zero',
      { amountMinor: 'Must be greater than zero' });
    if (input.taxMinor !== undefined) {
      taxMinor = optMinor(input.taxMinor, 'taxMinor', 'Tax amount');
    } else if (inv && (inv.totalMinor || 0) > 0 && (inv.taxMinor || 0) > 0) {
      // Amount is tax-inclusive (as the UI collects it): split in the
      // invoice's own proportion so sales tax payable is reversed too,
      // instead of debiting the whole credit to sales revenue.
      taxMinor = Math.round(amount * (inv.taxMinor || 0) / inv.totalMinor);
    } else taxMinor = 0;
    subtotalMinor = amount - taxMinor;
    assertValid(subtotalMinor >= 0, 'Credit tax part cannot exceed the credit amount',
      { taxMinor: 'More than the credit amount' });
  }
  const totalMinor = subtotalMinor + taxMinor;
  assertValid(totalMinor > 0, 'Credit amount must be greater than zero', { amountMinor: 'Must be greater than zero' });
  if (inv) {
    // Cap at what is left creditable: total minus credits already given.
    // The old cap (balance + paid) never shrank, so a paid invoice could
    // be credited over and over.
    const creditable = (inv.totalMinor || 0) - (inv.creditedMinor || 0);
    assertValid(totalMinor <= creditable,
      `Credit of ${fmtPKR(totalMinor)} is more than the ${fmtPKR(Math.max(creditable, 0))} left creditable on ${inv.number}`,
      { amountMinor: `Only ${fmtPKR(Math.max(creditable, 0))} left creditable on ${inv.number}` });
  } else {
    const outstanding = customerOutstanding(store, ctx.tenantId, customer.id);
    assertValid(totalMinor <= outstanding,
      `Credit of ${fmtPKR(totalMinor)} is more than ${customer.name}'s ${fmtPKR(outstanding)} outstanding; credit it against a specific invoice instead`,
      { amountMinor: `More than the ${fmtPKR(outstanding)} outstanding` });
  }
  const date = input.date ? isoDate(input.date, 'date', 'Credit note date') : todayIso();
  preflightPosting(store, ctx.tenantId, date,
    [...(subtotalMinor > 0 ? ['4110'] : []), ...(taxMinor > 0 ? ['2130'] : []), '1130']);
  const note = store.insert('creditNotes', {
    tenantId: ctx.tenantId, number: nextNumber(store, ctx.tenantId, 'CN'),
    customerId: customer.id, invoiceId: inv?.id ?? null, status: 'issued', date,
    subtotalMinor, taxMinor, totalMinor, lines,
    reason: optString(input.reason, 'reason') ?? null, journalEntryId: null, createdBy: ctx.userId,
  });
  const entryLines: any[] = [];
  if (subtotalMinor > 0) entryLines.push({ accountCode: '4110', debitMinor: subtotalMinor, partnerType: 'customer', partnerId: customer.id, description: 'Sales reversal' });
  if (taxMinor > 0) entryLines.push({ accountCode: '2130', debitMinor: taxMinor, partnerType: 'customer', partnerId: customer.id, description: 'Sales tax reversal' });
  entryLines.push({ accountCode: '1130', creditMinor: totalMinor, partnerType: 'customer', partnerId: customer.id, description: `Credit note ${note.number}` });
  const entry = postEntry(store, ctx, {
    date, journal: 'SJ', sourceType: 'creditNote', sourceId: note.id,
    memo: `Credit note ${note.number} to ${customer.name}${inv ? ` against ${inv.number}` : ''}`, lines: entryLines,
  });
  store.update('creditNotes', note.id, ctx.tenantId, { journalEntryId: entry.id });
  let updatedInvoice = null;
  if (inv) {
    const creditedMinor = (inv.creditedMinor || 0) + totalMinor;
    const settled = (inv.paidMinor || 0) + creditedMinor >= (inv.totalMinor || 0);
    updatedInvoice = store.update('invoices', inv.id, ctx.tenantId,
      { creditedMinor, status: settled ? 'paid' : inv.status });
  }
  const after = store.get('creditNotes', note.id, ctx.tenantId);
  audit(store, ctx, 'sales.creditNote.create', 'creditNote', note.id, null, after);
  return { ...after, lines, invoice: updatedInvoice };
}

export const actions: Record<string, (store: Store, ctx: Ctx, input: any) => any> = {
  'sales.upsertCustomer': upsertCustomer,
  'sales.createDeal': createDeal,
  'sales.moveDeal': moveDeal,
  'sales.createQuote': createQuote,
  'sales.updateQuote': updateQuote,
  'sales.sendQuote': sendQuote,
  'sales.convertQuoteToOrder': convertQuoteToOrder,
  'sales.createOrder': createOrder,
  'sales.confirmOrder': confirmOrder,
  'sales.createDelivery': createDelivery,
  'sales.createInvoice': createInvoice,
  'sales.issueInvoice': issueInvoice,
  'sales.recordPayment': recordPayment,
  'sales.createCreditNote': createCreditNote,
};
export default actions;
