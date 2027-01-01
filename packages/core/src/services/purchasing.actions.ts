// Purchasing module (docs/01-PRD.md §8.4, journey J4):
// requisition -> RFQ -> compare -> PO (owner approval above threshold)
// -> goods receipt (partial) -> supplier bill (3-way match) -> payment.
// Postings: GRN Dr Inventory / Cr GRNI; bill Dr GRNI / Cr AP;
// payment Dr AP / Cr Bank (or Cash). Money is integer minor units.
import { audit } from '../audit';
import { err } from '../errors';
import { qty as roundQty, toMinor } from '../money';
import { nextNumber } from '../numbering';
import { can, requireCan } from '../permissions';
import { postEntry } from '../posting';
import { receiveStock } from '../stock';
import type { Store } from '../store';
import type { Ctx } from '../types';
import { assertValid, isoDate, optMinor, optString, positiveQty, reqArray, reqString, todayIso } from '../validate';

export const DEFAULT_PO_APPROVAL_THRESHOLD_MINOR = toMinor(500_000);

/**
 * PO approval threshold in minor units. Resolution order: tenant settings
 * (minor or rupee spellings), purchasing module spec/install settings
 * (`approval_threshold`, rupees, per docs/04), spec rule `po_approval`,
 * else PKR 500,000.
 */
export function poApprovalThresholdMinor(store: Store, tenantId: string): number {
  const tenant: any = store.all('tenants').find((t: any) => t.id === tenantId);
  const s: any = tenant?.settings ?? {};
  const minorKeys = ['poApprovalThresholdMinor', 'purchasingApprovalThresholdMinor', 'approvalThresholdMinor'];
  for (const k of minorKeys) if (Number.isFinite(s[k]) && s[k] > 0) return Math.round(s[k]);
  const rupeeKeys = ['poApprovalThreshold', 'approval_threshold', 'approvalThreshold'];
  for (const k of rupeeKeys) if (Number.isFinite(s[k]) && s[k] > 0) return toMinor(s[k]);
  const nested = s.purchasing ?? {};
  if (Number.isFinite(nested.approval_threshold) && nested.approval_threshold > 0) return toMinor(nested.approval_threshold);
  if (Number.isFinite(nested.approvalThresholdMinor) && nested.approvalThresholdMinor > 0) return Math.round(nested.approvalThresholdMinor);

  const specs = [
    ...store.all('moduleSpecs', tenantId),
    ...store.all('moduleInstalls', tenantId),
  ].filter((m: any) => ['purchasing'].includes(m.moduleKey ?? m.key ?? m.spec?.key));
  for (const m of specs) {
    const settings = m.settings ?? m.spec?.settings ?? {};
    if (Number.isFinite(settings.approval_threshold) && settings.approval_threshold > 0) return toMinor(settings.approval_threshold);
    if (Number.isFinite(settings.approvalThresholdMinor) && settings.approvalThresholdMinor > 0) return Math.round(settings.approvalThresholdMinor);
    const rules = m.rules ?? m.spec?.rules ?? [];
    for (const r of rules) {
      if ((r.key === 'po_approval' || r.entity === 'purchase_order') && Number.isFinite(r.when?.value) && r.when.value > 0) {
        return toMinor(r.when.value);
      }
    }
  }
  return DEFAULT_PO_APPROVAL_THRESHOLD_MINOR;
}

const lineTotal = (q: number, unitMinor: number) => Math.round(roundQty(q) * unitMinor);
const dateOrToday = (v: any, field: string, label: string) => (v ? isoDate(v, field, label) : todayIso());
const addDays = (iso: string, days: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

function productName(store: Store, tenantId: string, productId?: string): string | undefined {
  if (!productId) return undefined;
  return store.get('products', productId, tenantId)?.name;
}

/** Normalise an input line into stored poLine/billLine shape. */
function normLine(store: Store, ctx: Ctx, raw: any, i: number) {
  assertValid(raw && typeof raw === 'object', `Line ${i + 1} is invalid`, { lines: `Line ${i + 1} is invalid` });
  const productId = optString(raw.productId, 'productId', 'Product');
  if (productId) store.must('products', productId, ctx.tenantId, 'Product');
  const description = optString(raw.description ?? raw.name, 'description', 'Description') ?? productName(store, ctx.tenantId, productId);
  assertValid(!!description, `Line ${i + 1} needs a product or a description`, { lines: `Line ${i + 1} needs a product or a description` });
  const q = positiveQty(raw.qty ?? raw.quantity, 'qty', 'Quantity');
  const unitPriceMinor = optMinor(raw.unitPriceMinor ?? raw.rateMinor ?? raw.priceMinor, 'unitPriceMinor', 'Unit price');
  const taxRate = raw.taxRate === undefined || raw.taxRate === null ? 0 : raw.taxRate;
  assertValid(Number.isFinite(taxRate) && taxRate >= 0 && taxRate <= 100,
    `Line ${i + 1} tax rate must be between 0 and 100`, { lines: `Line ${i + 1} tax rate is invalid` });
  const amountMinor = lineTotal(q, unitPriceMinor);
  const taxMinor = Math.round((amountMinor * taxRate) / 100);
  return {
    productId: productId ?? null,
    description,
    sku: optString(raw.sku, 'sku') ?? (productId ? store.get('products', productId, ctx.tenantId)?.sku ?? null : null),
    uom: optString(raw.uom, 'uom') ?? (productId ? store.get('products', productId, ctx.tenantId)?.baseUom ?? null : null),
    qty: q,
    unitPriceMinor,
    taxRate,
    taxMinor,
    amountMinor,
    totalMinor: amountMinor + taxMinor,
  };
}

/**
 * Permission check with alternates. ROLE_PERMISSIONS grants coarse module
 * keys only (manager purchasing:['*'], storekeeper purchasing
 * view/create/edit, accountant purchasing:['view'] + finance:['*']), so a
 * plain requireCan(ctx,'purchasing.bill','create') locks the accountant —
 * the natural bill/payment actor — out of J4. Bill/match therefore also
 * accept a finance grant, and paying suppliers requires purchasing
 * 'approve' (manager/owner) or a finance grant, never the storekeeper's
 * purchasing create/edit (segregation: receiver does not pay).
 */
function requireAny(ctx: Ctx, checks: Array<[string, string]>, label: string, exactOnly: Array<[string, string]> = []) {
  const exact = [...checks, ...exactOnly].some(([resource, action]) => {
    const granted = (ctx.permissions ?? {})[resource];
    return Array.isArray(granted) && (granted.includes('*') || granted.includes(action));
  });
  if (exact || checks.some(([resource, action]) => can(ctx, resource, action))) return;
  throw err('FORBIDDEN', `You don't have access to ${label}. Ask the owner for access.`);
}
const requireBill = (ctx: Ctx, action: 'create' | 'edit') =>
  requireAny(ctx, [['purchasing.bill', action], ['finance.journal', action]], 'purchasing bills');
const requirePay = (ctx: Ctx) =>
  // Exact-only arm: a custom role explicitly granted
  // purchasing.payment:create may pay, while coarse purchasing
  // create/edit (storekeeper) does not reach 'approve' and cannot.
  requireAny(ctx, [['purchasing.payment', 'approve'], ['finance.journal', 'create']],
    'supplier payments', [['purchasing.payment', 'create']]);

/** Roll the whole store back if a multi-step action fails part-way
 *  (e.g. PERIOD_LOCKED on the posting after stock/bill rows were written),
 *  so a retry cannot double-receive, double-bill or double-pay. */
function atomic<T>(store: Store, fn: () => T): T {
  const snapshot = JSON.parse(JSON.stringify(store.data));
  try { return fn(); } catch (e) {
    for (const k of Object.keys(store.data)) (store.data as any)[k] = snapshot[k];
    throw e;
  }
}

const poLinesOf = (store: Store, tenantId: string, poId: string) =>
  store.find('poLines', tenantId, (l: any) => l.purchaseOrderId === poId || l.poId === poId);
const billLinesOf = (store: Store, tenantId: string, billId: string) =>
  store.find('billLines', tenantId, (l: any) => l.supplierBillId === billId || l.billId === billId);

/** Recompute received/billed/paid rollups and lifecycle status on a PO. */
function refreshPo(store: Store, ctx: Ctx, po: any) {
  const lines = poLinesOf(store, ctx.tenantId, po.id);
  const receivedMinor = lines.reduce((a: number, l: any) => a + lineTotal(Math.min(l.receivedQty ?? 0, l.qty), l.unitPriceMinor), 0);
  const billedMinor = lines.reduce((a: number, l: any) => a + lineTotal(Math.min(l.billedQty ?? 0, l.qty), l.unitPriceMinor), 0);
  const bills = store.find('supplierBills', ctx.tenantId, (b: any) => b.purchaseOrderId === po.id || b.poId === po.id);
  const paidMinor = bills.reduce((a: number, b: any) => a + (b.paidMinor ?? 0), 0);
  const fullyReceived = lines.length > 0 && lines.every((l: any) => (l.receivedQty ?? 0) >= l.qty - 1e-9);
  const anyReceived = lines.some((l: any) => (l.receivedQty ?? 0) > 0);
  const fullyBilled = lines.length > 0 && lines.every((l: any) => (l.billedQty ?? 0) >= l.qty - 1e-9);
  let status = po.status;
  if (!['draft', 'pending_approval', 'cancelled', 'rejected'].includes(status)) {
    // Receiving state wins until fully received: a PO billed in full
    // before the goods arrive must stay receivable, not stick at 'billed'.
    if (fullyReceived && fullyBilled && bills.length > 0 && bills.every((b: any) => (b.paidMinor ?? 0) >= b.totalMinor)) status = 'paid';
    else if (fullyReceived && fullyBilled) status = 'billed';
    else if (fullyReceived) status = 'received';
    else if (anyReceived) status = 'part_received';
    else status = 'approved';
  }
  return store.update('purchaseOrders', po.id, ctx.tenantId, { receivedMinor, billedMinor, paidMinor, status });
}

// ---------------------------------------------------------------- suppliers
export function upsertSupplier(store: Store, ctx: Ctx, input: any = {}) {
  const editing = !!input.id;
  requireCan(ctx, 'purchasing.supplier', editing ? 'edit' : 'create');
  const existing: any = editing ? store.must('suppliers', input.id, ctx.tenantId, 'Supplier') : null;
  const name = input.name === undefined && existing ? existing.name : reqString(input.name, 'name', 'Supplier name');
  const code = optString(input.code, 'code', 'Supplier code');
  if (code) {
    const clash = store.find('suppliers', ctx.tenantId, (x: any) => x.code === code && x.id !== input.id)[0];
    assertValid(!clash, `Supplier code ${code} is already in use`, { code: `Supplier code ${code} is already in use` });
  }
  const status = optString(input.status, 'status') ?? existing?.status ?? 'active';
  assertValid(['active', 'preferred', 'watch', 'blocked', 'inactive'].includes(status),
    'Supplier status is invalid', { status: 'Supplier status is invalid' });
  if (input.paymentTermsDays !== undefined) {
    assertValid(Number.isFinite(input.paymentTermsDays) && input.paymentTermsDays >= 0,
      'Payment terms must be zero or more days', { paymentTermsDays: 'Payment terms are invalid' });
  }
  // On edit, only provided fields change — a partial update must not wipe
  // phone/terms/etc. back to null/defaults.
  const pick = (key: string) => (input[key] === undefined ? (existing?.[key] ?? null) : optString(input[key], key) ?? null);
  const fields: any = {
    name,
    phone: pick('phone'), email: pick('email'), ntn: pick('ntn'),
    address: pick('address'), city: pick('city'), category: pick('category'),
    paymentTermsDays: input.paymentTermsDays === undefined
      ? (existing?.paymentTermsDays ?? 30) : Math.round(input.paymentTermsDays),
    status,
  };
  if (editing) {
    const before = { ...existing };
    const after = store.update('suppliers', input.id, ctx.tenantId, { ...fields, ...(code ? { code } : {}) });
    audit(store, ctx, 'purchasing.upsertSupplier', 'supplier', after.id, before, after);
    return after;
  }
  const supplier = store.insert('suppliers', {
    tenantId: ctx.tenantId,
    createdBy: ctx.userId,
    code: code ?? nextNumber(store, ctx.tenantId, 'SUP'),
    ...fields,
  });
  audit(store, ctx, 'purchasing.upsertSupplier', 'supplier', supplier.id, null, supplier);
  return supplier;
}

// ------------------------------------------------------------- requisitions
export function createRequisition(store: Store, ctx: Ctx, input: any = {}) {
  requireCan(ctx, 'purchasing.requisition', 'create');
  const rawLines: any[] = Array.isArray(input.lines) && input.lines.length ? input.lines : [
    {
      productId: input.productId,
      description: input.title ?? input.item ?? input.description,
      qty: input.qty ?? 1,
      unitPriceMinor: input.unitPriceMinor ?? (input.estimateMinor && input.qty ? Math.round(input.estimateMinor / input.qty) : 0),
      uom: input.uom,
    },
  ];
  const lines = rawLines.map((l, i) => normLine(store, ctx, l, i));
  const estimateMinor = input.estimateMinor === undefined || input.estimateMinor === null
    ? lines.reduce((a, l) => a + l.totalMinor, 0)
    : optMinor(input.estimateMinor, 'estimateMinor', 'Estimate');
  const req = store.insert('requisitions', {
    tenantId: ctx.tenantId,
    createdBy: ctx.userId,
    number: nextNumber(store, ctx.tenantId, 'PR'),
    title: optString(input.title ?? input.item, 'title') ?? lines[0].description,
    department: optString(input.department, 'department') ?? null,
    requestedBy: optString(input.requestedBy, 'requestedBy') ?? ctx.userName ?? null,
    requestedById: ctx.userId,
    neededBy: input.neededBy ? isoDate(input.neededBy, 'neededBy', 'Needed by') : null,
    priority: optString(input.priority, 'priority') ?? 'normal',
    notes: optString(input.notes, 'notes') ?? null,
    lines,
    estimateMinor,
    totalMinor: estimateMinor,
    status: 'pending_approval',
  });
  audit(store, ctx, 'purchasing.createRequisition', 'requisition', req.id, null, req);
  return req;
}

export function approveRequisition(store: Store, ctx: Ctx, input: any = {}) {
  requireCan(ctx, 'purchasing.requisition', 'approve');
  const id = input.id ?? input.requisitionId;
  assertValid(!!id, 'Requisition is required', { id: 'Requisition is required' });
  const req: any = store.must('requisitions', id, ctx.tenantId, 'Requisition');
  assertValid(req.status === 'pending_approval', `Requisition ${req.number} is already ${req.status}`, { status: `Already ${req.status}` });
  const reject = input.decision === 'reject' || input.reject === true;
  const before = { ...req };
  const after = store.update('requisitions', req.id, ctx.tenantId, {
    status: reject ? 'rejected' : 'approved',
    approvedBy: reject ? null : ctx.userId,
    approvedByName: reject ? null : ctx.userName ?? null,
    approvedAt: reject ? null : new Date().toISOString(),
    rejectionReason: reject ? optString(input.reason, 'reason') ?? null : null,
  });
  audit(store, ctx, reject ? 'purchasing.rejectRequisition' : 'purchasing.approveRequisition', 'requisition', req.id, before, after);
  return after;
}

// --------------------------------------------------------------------- RFQs
export function createRfq(store: Store, ctx: Ctx, input: any = {}) {
  requireCan(ctx, 'purchasing.rfq', 'create');
  const productId = optString(input.productId, 'productId');
  if (productId) store.must('products', productId, ctx.tenantId, 'Product');
  const requisitionId = optString(input.requisitionId, 'requisitionId');
  if (requisitionId) {
    const req: any = store.must('requisitions', requisitionId, ctx.tenantId, 'Requisition');
    assertValid(!['rejected', 'cancelled'].includes(req.status),
      `Requisition ${req.number} is ${req.status} and cannot go to RFQ`, { requisitionId: `Requisition is ${req.status}` });
  }
  const supplierIds: string[] = Array.isArray(input.supplierIds) ? input.supplierIds : [];
  for (const sid of supplierIds) store.must('suppliers', sid, ctx.tenantId, 'Supplier');
  const title = optString(input.title, 'title') ?? productName(store, ctx.tenantId, productId);
  assertValid(!!title, 'RFQ title is required', { title: 'RFQ title is required' });
  const rfq = store.insert('rfqs', {
    tenantId: ctx.tenantId,
    createdBy: ctx.userId,
    number: nextNumber(store, ctx.tenantId, 'RFQ'),
    title,
    productId: productId ?? null,
    description: optString(input.description, 'description') ?? title,
    qty: input.qty ? positiveQty(input.qty) : 1,
    uom: optString(input.uom, 'uom') ?? null,
    requisitionId: requisitionId ?? null,
    supplierIds,
    sentDate: dateOrToday(input.sentDate, 'sentDate', 'Sent date'),
    closesAt: input.closesAt ? isoDate(input.closesAt, 'closesAt', 'Closes') : null,
    status: 'open',
    awardedSupplierId: null,
    awardedQuoteId: null,
  });
  audit(store, ctx, 'purchasing.createRfq', 'rfq', rfq.id, null, rfq);
  return rfq;
}

export function recordRfqQuote(store: Store, ctx: Ctx, input: any = {}) {
  requireCan(ctx, 'purchasing.rfq', 'edit');
  const rfqId = input.rfqId ?? input.id;
  assertValid(!!rfqId, 'RFQ is required', { rfqId: 'RFQ is required' });
  const rfq: any = store.must('rfqs', rfqId, ctx.tenantId, 'RFQ');
  assertValid(rfq.status === 'open', `RFQ ${rfq.number} is ${rfq.status} and no longer takes quotes`, { status: `RFQ is ${rfq.status}` });
  const supplierId = reqString(input.supplierId, 'supplierId', 'Supplier');
  const quoteSupplier: any = store.must('suppliers', supplierId, ctx.tenantId, 'Supplier');
  assertValid(!['blocked', 'inactive'].includes(quoteSupplier.status),
    `${quoteSupplier.name} is ${quoteSupplier.status} and cannot quote`, { supplierId: `Supplier is ${quoteSupplier.status}` });
  if (input.leadDays !== undefined) assertValid(Number.isFinite(input.leadDays) && input.leadDays >= 0,
    'Lead time must be zero or more days', { leadDays: 'Lead time is invalid' });
  if (input.paymentTermsDays !== undefined) assertValid(Number.isFinite(input.paymentTermsDays) && input.paymentTermsDays >= 0,
    'Payment terms must be zero or more days', { paymentTermsDays: 'Payment terms are invalid' });
  const unitPriceMinor = optMinor(input.unitPriceMinor ?? input.rateMinor, 'unitPriceMinor', 'Unit price');
  assertValid(unitPriceMinor > 0, 'Unit price must be more than zero', { unitPriceMinor: 'Unit price must be more than zero' });
  const freightPerUnitMinor = optMinor(input.freightPerUnitMinor ?? input.freightMinor, 'freightPerUnitMinor', 'Freight per unit');
  const landedUnitMinor = unitPriceMinor + freightPerUnitMinor;
  const fields: any = {
    rfqId: rfq.id,
    supplierId,
    unitPriceMinor,
    freightPerUnitMinor,
    landedUnitMinor,
    totalMinor: lineTotal(rfq.qty ?? 1, landedUnitMinor),
    leadDays: Number.isFinite(input.leadDays) ? Math.round(input.leadDays) : null,
    validUntil: input.validUntil ? isoDate(input.validUntil, 'validUntil', 'Valid until') : null,
    paymentTermsDays: Number.isFinite(input.paymentTermsDays) ? Math.round(input.paymentTermsDays) : null,
    notes: optString(input.notes, 'notes') ?? null,
    status: 'received',
  };
  const existing = store.find('rfqQuotes', ctx.tenantId, (q: any) => q.rfqId === rfq.id && q.supplierId === supplierId)[0];
  const quote = existing
    ? store.update('rfqQuotes', existing.id, ctx.tenantId, fields)
    : store.insert('rfqQuotes', { tenantId: ctx.tenantId, createdBy: ctx.userId, ...fields });
  if (!rfq.supplierIds?.includes(supplierId)) {
    store.update('rfqs', rfq.id, ctx.tenantId, { supplierIds: [...(rfq.supplierIds ?? []), supplierId] });
  }
  audit(store, ctx, 'purchasing.recordRfqQuote', 'rfqQuote', quote.id, existing ?? null, quote);
  return quote;
}

function awardRfqImpl(store: Store, ctx: Ctx, input: any = {}) {
  requireCan(ctx, 'purchasing.rfq', 'approve');
  const rfqId = input.rfqId ?? input.id;
  assertValid(!!rfqId, 'RFQ is required', { rfqId: 'RFQ is required' });
  const rfq: any = store.must('rfqs', rfqId, ctx.tenantId, 'RFQ');
  assertValid(rfq.status === 'open', `RFQ ${rfq.number} is already ${rfq.status}`, { status: `Already ${rfq.status}` });
  const quotes = store.find('rfqQuotes', ctx.tenantId, (q: any) => q.rfqId === rfq.id);
  assertValid(quotes.length > 0, 'Record at least one quote before awarding', { quotes: 'No quotes recorded' });
  let quote: any;
  if (input.quoteId) quote = quotes.find((q: any) => q.id === input.quoteId);
  else if (input.supplierId) quote = quotes.find((q: any) => q.supplierId === input.supplierId);
  else quote = [...quotes].sort((a, b) => a.landedUnitMinor - b.landedUnitMinor)[0];
  assertValid(!!quote, 'That quote is not on this RFQ', { quoteId: 'Quote not found on this RFQ' });
  assertValid(!quote.validUntil || quote.validUntil >= todayIso(),
    `That quote expired on ${quote.validUntil}; record a fresh quote before awarding`, { quoteId: 'Quote has expired' });

  const before = { ...rfq };
  const after = store.update('rfqs', rfq.id, ctx.tenantId, {
    status: 'awarded',
    awardedSupplierId: quote.supplierId,
    awardedQuoteId: quote.id,
    awardedAt: new Date().toISOString(),
    awardedBy: ctx.userId,
  });
  store.update('rfqQuotes', quote.id, ctx.tenantId, { status: 'awarded' });
  audit(store, ctx, 'purchasing.awardRfq', 'rfq', rfq.id, before, after);

  let purchaseOrder: any = null;
  if (input.createPo !== false) {
    purchaseOrder = createPoImpl(store, ctx, {
      supplierId: quote.supplierId,
      rfqId: rfq.id,
      requisitionId: rfq.requisitionId ?? undefined,
      expectedDate: quote.leadDays != null ? addDays(todayIso(), quote.leadDays) : undefined,
      lines: [{
        productId: rfq.productId ?? undefined,
        description: rfq.description ?? rfq.title,
        qty: rfq.qty ?? 1,
        uom: rfq.uom ?? undefined,
        unitPriceMinor: quote.landedUnitMinor,
      }],
    });
  }
  return { ...after, quote, purchaseOrder };
}

// ----------------------------------------------------------- purchase orders
function createPoImpl(store: Store, ctx: Ctx, input: any = {}) {
  requireCan(ctx, 'purchasing.purchase_order', 'create');
  const supplierId = reqString(input.supplierId, 'supplierId', 'Supplier');
  const supplier: any = store.must('suppliers', supplierId, ctx.tenantId, 'Supplier');
  assertValid(!['blocked', 'inactive'].includes(supplier.status),
    `${supplier.name} is ${supplier.status} and cannot take new orders`, { supplierId: `Supplier is ${supplier.status}` });
  const requisitionId = optString(input.requisitionId, 'requisitionId');
  if (requisitionId) {
    const req: any = store.must('requisitions', requisitionId, ctx.tenantId, 'Requisition');
    assertValid(!['rejected', 'cancelled'].includes(req.status),
      `Requisition ${req.number} is ${req.status} and cannot be ordered`, { requisitionId: `Requisition is ${req.status}` });
  }
  const rfqId = optString(input.rfqId, 'rfqId');
  if (rfqId) store.must('rfqs', rfqId, ctx.tenantId, 'RFQ');
  const warehouseId = optString(input.warehouseId, 'warehouseId');
  if (warehouseId) store.must('warehouses', warehouseId, ctx.tenantId, 'Warehouse');

  const lines = reqArray(input.lines, 'lines', 'Order lines').map((l: any, i: number) => normLine(store, ctx, l, i));
  const subtotalMinor = lines.reduce((a, l) => a + l.amountMinor, 0);
  const taxMinor = lines.reduce((a, l) => a + l.taxMinor, 0);
  const thresholdMinor = poApprovalThresholdMinor(store, ctx.tenantId);
  const po = store.insert('purchaseOrders', {
    tenantId: ctx.tenantId,
    createdBy: ctx.userId,
    number: nextNumber(store, ctx.tenantId, 'PO'),
    supplierId,
    requisitionId: requisitionId ?? null,
    rfqId: rfqId ?? null,
    warehouseId: warehouseId ?? null,
    status: 'draft',
    orderDate: dateOrToday(input.orderDate, 'orderDate', 'Order date'),
    expectedDate: input.expectedDate ? isoDate(input.expectedDate, 'expectedDate', 'Expected date') : null,
    subtotalMinor,
    taxMinor,
    totalMinor: subtotalMinor + taxMinor,
    receivedMinor: 0,
    billedMinor: 0,
    paidMinor: 0,
    approvalThresholdMinor: thresholdMinor,
    requiresOwnerApproval: subtotalMinor + taxMinor > thresholdMinor,
    notes: optString(input.notes, 'notes') ?? null,
  });
  const storedLines = lines.map((l) => store.insert('poLines', {
    tenantId: ctx.tenantId, createdBy: ctx.userId,
    purchaseOrderId: po.id, poId: po.id, ...l, receivedQty: 0, billedQty: 0,
  }));
  if (requisitionId) {
    const req: any = store.get('requisitions', requisitionId, ctx.tenantId);
    if (req && req.status !== 'ordered') {
      store.update('requisitions', requisitionId, ctx.tenantId, { status: 'ordered', purchaseOrderId: po.id });
    }
  }
  audit(store, ctx, 'purchasing.createPo', 'purchaseOrder', po.id, null, po);
  return { ...po, lines: storedLines };
}

export function submitPo(store: Store, ctx: Ctx, input: any = {}) {
  requireCan(ctx, 'purchasing.purchase_order', 'edit');
  const id = input.id ?? input.poId ?? input.purchaseOrderId;
  assertValid(!!id, 'Purchase order is required', { id: 'Purchase order is required' });
  const po: any = store.must('purchaseOrders', id, ctx.tenantId, 'Purchase order');
  assertValid(po.status === 'draft', `PO ${po.number} is ${po.status} and cannot be submitted`, { status: `PO is ${po.status}` });
  const thresholdMinor = poApprovalThresholdMinor(store, ctx.tenantId);
  const needsOwner = po.totalMinor > thresholdMinor;
  const before = { ...po };
  const after = store.update('purchaseOrders', po.id, ctx.tenantId, {
    status: needsOwner ? 'pending_approval' : 'approved',
    approvalThresholdMinor: thresholdMinor,
    requiresOwnerApproval: needsOwner,
    submittedBy: ctx.userId,
    submittedAt: new Date().toISOString(),
    ...(needsOwner ? {} : { approvedBy: ctx.userId, approvedByName: ctx.userName ?? null, approvedAt: new Date().toISOString() }),
  });
  audit(store, ctx, 'purchasing.submitPo', 'purchaseOrder', po.id, before, after);
  return { ...after, lines: poLinesOf(store, ctx.tenantId, po.id) };
}

export function approvePo(store: Store, ctx: Ctx, input: any = {}) {
  requireCan(ctx, 'purchasing.purchase_order', 'approve');
  const id = input.id ?? input.poId ?? input.purchaseOrderId;
  assertValid(!!id, 'Purchase order is required', { id: 'Purchase order is required' });
  const po: any = store.must('purchaseOrders', id, ctx.tenantId, 'Purchase order');
  const thresholdMinor = poApprovalThresholdMinor(store, ctx.tenantId);
  // Above the threshold only the owner approves — a manager's purchasing
  // grant does not override the approval rule (docs/04 po_approval).
  if (po.totalMinor > thresholdMinor && ctx.roleKey !== 'owner' && ctx.actorType !== 'system') {
    throw err('FORBIDDEN', `PO ${po.number} is above the approval threshold and needs the owner's approval.`);
  }
  assertValid(['draft', 'pending_approval'].includes(po.status), `PO ${po.number} is already ${po.status}`, { status: `PO is ${po.status}` });
  const reject = input.decision === 'reject' || input.reject === true;
  const before = { ...po };
  const after = store.update('purchaseOrders', po.id, ctx.tenantId, {
    status: reject ? 'rejected' : 'approved',
    approvalThresholdMinor: thresholdMinor,
    requiresOwnerApproval: po.totalMinor > thresholdMinor,
    approvedBy: reject ? null : ctx.userId,
    approvedByName: reject ? null : ctx.userName ?? null,
    approvedAt: reject ? null : new Date().toISOString(),
    rejectionReason: reject ? optString(input.reason, 'reason') ?? null : null,
  });
  audit(store, ctx, reject ? 'purchasing.rejectPo' : 'purchasing.approvePo', 'purchaseOrder', po.id, before, after);
  return { ...after, lines: poLinesOf(store, ctx.tenantId, po.id) };
}

// ------------------------------------------------------------ goods receipt
function receiveGoodsImpl(store: Store, ctx: Ctx, input: any = {}) {
  requireCan(ctx, 'purchasing.receipt', 'create');
  const poId = input.poId ?? input.purchaseOrderId ?? input.id;
  assertValid(!!poId, 'Purchase order is required', { poId: 'Purchase order is required' });
  const po: any = store.must('purchaseOrders', poId, ctx.tenantId, 'Purchase order');
  assertValid(
    ['approved', 'part_received', 'received', 'billed'].includes(po.status),
    po.status === 'pending_approval'
      ? `PO ${po.number} is waiting for the owner's approval and cannot be received yet`
      : `PO ${po.number} is ${po.status} and cannot be received`,
    { status: `PO is ${po.status}` },
  );
  const lines = poLinesOf(store, ctx.tenantId, po.id);
  assertValid(lines.length > 0, `PO ${po.number} has no lines`, { lines: 'PO has no lines' });

  const warehouseId = optString(input.warehouseId, 'warehouseId') ?? po.warehouseId
    ?? store.all('warehouses', ctx.tenantId)[0]?.id ?? null;
  if (warehouseId) store.must('warehouses', warehouseId, ctx.tenantId, 'Warehouse');

  const raw: any[] = Array.isArray(input.lines) && input.lines.length
    ? input.lines
    : lines.map((l: any) => ({ poLineId: l.id, qty: roundQty(l.qty - (l.receivedQty ?? 0)) })).filter((l: any) => l.qty > 0);
  assertValid(raw.length > 0, 'Nothing left to receive on this PO', { lines: 'Nothing left to receive' });

  // Validate the whole receipt before touching stock or the ledger.
  // Duplicate lines for one PO line are validated cumulatively, so
  // 60 + 60 against 100 outstanding cannot slip through as two 60s.
  const plannedQty = new Map<string, number>();
  const planned = raw.map((r: any, i: number) => {
    const line = r.poLineId
      ? lines.find((l: any) => l.id === r.poLineId)
      : lines.find((l: any) => l.productId && l.productId === r.productId);
    assertValid(!!line, `Receipt line ${i + 1} is not on PO ${po.number}`, { lines: `Line ${i + 1} is not on this PO` });
    const q = positiveQty(r.qty ?? r.quantity, 'qty', 'Received quantity');
    const cumulative = roundQty((plannedQty.get(line.id) ?? 0) + q);
    plannedQty.set(line.id, cumulative);
    const remaining = roundQty(line.qty - (line.receivedQty ?? 0));
    assertValid(cumulative <= remaining + 1e-9, `Receiving ${cumulative} of ${line.description} is more than the ${remaining} still outstanding`, {
      lines: `More than outstanding for ${line.description}`,
    });
    return { line, qty: q, lotCode: optString(r.lotCode, 'lotCode') };
  });

  const receivedDate = dateOrToday(input.date ?? input.receivedDate, 'date', 'Receipt date');
  const totalMinor = planned.reduce((a, p) => a + lineTotal(p.qty, p.line.unitPriceMinor), 0);
  const grn = store.insert('goodsReceipts', {
    tenantId: ctx.tenantId,
    createdBy: ctx.userId,
    number: nextNumber(store, ctx.tenantId, 'GRN'),
    purchaseOrderId: po.id,
    poId: po.id,
    supplierId: po.supplierId,
    warehouseId,
    receivedDate,
    deliveryNote: optString(input.deliveryNote, 'deliveryNote') ?? null,
    status: 'received',
    totalMinor,
  });
  const grnLines = planned.map((p) => {
    if (p.line.productId && warehouseId) {
      receiveStock(store, ctx, {
        productId: p.line.productId,
        warehouseId,
        qty: p.qty,
        unitCostMinor: p.line.unitPriceMinor,
        lotCode: p.lotCode,
        sourceType: 'goodsReceipt',
        sourceId: grn.id,
      });
    }
    store.update('poLines', p.line.id, ctx.tenantId, { receivedQty: roundQty((p.line.receivedQty ?? 0) + p.qty) });
    return store.insert('grnLines', {
      tenantId: ctx.tenantId, createdBy: ctx.userId,
      goodsReceiptId: grn.id, grnId: grn.id, poLineId: p.line.id,
      productId: p.line.productId, description: p.line.description, uom: p.line.uom,
      qty: p.qty, unitPriceMinor: p.line.unitPriceMinor,
      amountMinor: lineTotal(p.qty, p.line.unitPriceMinor),
    });
  });
  if (totalMinor > 0) {
    postEntry(store, ctx, {
      date: receivedDate,
      memo: `Goods received ${grn.number} against ${po.number}`,
      journal: 'purchase',
      sourceType: 'goodsReceipt',
      sourceId: grn.id,
      lines: [
        { accountCode: '1140', debitMinor: totalMinor, partnerType: 'supplier', partnerId: po.supplierId, description: `Inventory received ${grn.number}` },
        { accountCode: '2120', creditMinor: totalMinor, partnerType: 'supplier', partnerId: po.supplierId, description: `GRNI ${grn.number}` },
      ],
    });
  }
  // A bill recorded before these goods arrived may now match: re-run the
  // 3-way match so GRNI clears against this receipt without waiting for
  // someone to press re-match.
  rematchPoBills(store, ctx, po, receivedDate);
  const updatedPo = refreshPo(store, ctx, po);
  audit(store, ctx, 'purchasing.receiveGoods', 'goodsReceipt', grn.id, null, grn);
  return { ...grn, lines: grnLines, purchaseOrder: updatedPo };
}

// ------------------------------------------------------------ supplier bills
/**
 * GRNI this bill should have cleared by now: per PO line, the billed
 * quantity capped at what has actually been received (cumulative across
 * bills on the PO, in creation order), valued at the PO rate. Anything
 * billed beyond that — over-received quantity or a price difference —
 * is a variance, not a GRNI clearing, so GRNI can never go debit on an
 * over-bill (J4: bill 400 vs 390 received clears exactly 390k).
 */
function grniTargetMinor(store: Store, tenantId: string, bill: any): number {
  const po: any = store.get('purchaseOrders', bill.purchaseOrderId ?? bill.poId, tenantId);
  if (!po) return 0;
  const poLines = poLinesOf(store, tenantId, po.id);
  const bills = store.find('supplierBills', tenantId, (b: any) => (b.purchaseOrderId ?? b.poId) === po.id);
  const billedBefore = new Map<string, number>();
  for (const b of bills) {
    if (b.id === bill.id) break;
    for (const l of billLinesOf(store, tenantId, b.id)) {
      if (l.poLineId) billedBefore.set(l.poLineId, roundQty((billedBefore.get(l.poLineId) ?? 0) + l.qty));
    }
  }
  let target = 0;
  const thisQty = new Map<string, number>();
  for (const bl of billLinesOf(store, tenantId, bill.id)) {
    const pl = poLines.find((l: any) => l.id === bl.poLineId)
      ?? poLines.find((l: any) => l.productId && l.productId === bl.productId);
    if (!pl) continue;
    thisQty.set(pl.id, roundQty((thisQty.get(pl.id) ?? 0) + bl.qty));
  }
  for (const [poLineId, qty] of thisQty) {
    const pl = poLines.find((l: any) => l.id === poLineId);
    const before = billedBefore.get(poLineId) ?? 0;
    const received = pl.receivedQty ?? 0;
    const clearQty = roundQty(Math.min(before + qty, received) - Math.min(before, received));
    if (clearQty > 0) target += lineTotal(clearQty, pl.unitPriceMinor);
  }
  return target;
}

/** Post the GRNI-clearing delta for a bill whose match position moved. */
function postGrniDelta(store: Store, ctx: Ctx, bill: any, date: string): number {
  const target = grniTargetMinor(store, ctx.tenantId, bill);
  // Bills created before grniClearedMinor existed cleared their full
  // subtotal into GRNI; treat that as already cleared.
  const cleared = bill.grniClearedMinor ?? bill.subtotalMinor ?? 0;
  const delta = target - cleared;
  if (delta !== 0) {
    const amount = Math.abs(delta);
    postEntry(store, ctx, {
      date,
      memo: `3-way match GRNI clearing for bill ${bill.number}`,
      journal: 'purchase',
      sourceType: 'supplierBill',
      sourceId: bill.id,
      lines: delta > 0
        ? [
            { accountCode: '2120', debitMinor: amount, partnerType: 'supplier', partnerId: bill.supplierId, description: `Clear GRNI for ${bill.number}` },
            { accountCode: '5120', creditMinor: amount, partnerType: 'supplier', partnerId: bill.supplierId, description: `Reverse bill variance ${bill.number}` },
          ]
        : [
            { accountCode: '5120', debitMinor: amount, partnerType: 'supplier', partnerId: bill.supplierId, description: `Bill variance ${bill.number}` },
            { accountCode: '2120', creditMinor: amount, partnerType: 'supplier', partnerId: bill.supplierId, description: `Restore GRNI for ${bill.number}` },
          ],
    });
  }
  return target;
}

/** Re-match every bill on a PO (after a receipt lands). */
function rematchPoBills(store: Store, ctx: Ctx, po: any, date: string) {
  const bills = store.find('supplierBills', ctx.tenantId, (b: any) => (b.purchaseOrderId ?? b.poId) === po.id);
  for (const bill of bills) {
    const target = postGrniDelta(store, ctx, bill, date);
    const reasons = matchReasons(store, ctx.tenantId, bill);
    const matched = reasons.length === 0;
    const keepStatus = ['paid', 'part_paid'].includes(bill.status);
    store.update('supplierBills', bill.id, ctx.tenantId, {
      grniClearedMinor: target,
      varianceMinor: (bill.subtotalMinor ?? 0) - target,
      matchStatus: matched ? 'matched' : 'variance',
      varianceReasons: reasons,
      ...(keepStatus ? {} : { status: matched ? 'matched' : 'variance' }),
    });
  }
}

/** 3-way match of one bill against its PO lines and receipts so far. */
function matchReasons(store: Store, tenantId: string, bill: any): string[] {
  const reasons: string[] = [];
  const po: any = store.get('purchaseOrders', bill.purchaseOrderId ?? bill.poId, tenantId);
  if (!po) return ['No purchase order on this bill'];
  const poLines = poLinesOf(store, tenantId, po.id);
  // Cumulative billed per PO line across every bill on the PO, oldest first,
  // so a later bill cannot hide behind an earlier one's received quantity.
  // Creation (insertion) order: createdAt ties within one millisecond
  // must not reorder cumulative billed quantities.
  const bills = store.find('supplierBills', tenantId, (b: any) => (b.purchaseOrderId ?? b.poId) === po.id);
  const billedBefore = new Map<string, number>();
  for (const b of bills) {
    if (b.id === bill.id) break;
    for (const l of billLinesOf(store, tenantId, b.id)) {
      if (l.poLineId) billedBefore.set(l.poLineId, roundQty((billedBefore.get(l.poLineId) ?? 0) + l.qty));
    }
  }
  for (const bl of billLinesOf(store, tenantId, bill.id)) {
    const pl = poLines.find((l: any) => l.id === bl.poLineId)
      ?? poLines.find((l: any) => l.productId && l.productId === bl.productId);
    if (!pl) { reasons.push(`${bl.description} is not on ${po.number}`); continue; }
    const cumulative = roundQty((billedBefore.get(pl.id) ?? 0) + bl.qty);
    if (cumulative > (pl.receivedQty ?? 0) + 1e-9) {
      reasons.push(`Billed ${cumulative} of ${pl.description} but only ${pl.receivedQty ?? 0} received`);
    }
    if (bl.unitPriceMinor !== pl.unitPriceMinor) {
      reasons.push(`Unit price for ${pl.description} differs from ${po.number}`);
    }
    if (bl.taxRate != null && (bl.taxRate ?? 0) !== (pl.taxRate ?? 0)) {
      reasons.push(`Tax rate for ${pl.description} differs from ${po.number}`);
    }
  }
  return reasons;
}

function createBillImpl(store: Store, ctx: Ctx, input: any = {}) {
  requireBill(ctx, 'create');
  const poId = input.poId ?? input.purchaseOrderId;
  assertValid(!!poId, 'Purchase order is required', { poId: 'Purchase order is required' });
  const po: any = store.must('purchaseOrders', poId, ctx.tenantId, 'Purchase order');
  assertValid(!['draft', 'pending_approval', 'cancelled', 'rejected'].includes(po.status),
    `PO ${po.number} is ${po.status} and cannot be billed`, { status: `PO is ${po.status}` });
  const supplier: any = store.must('suppliers', po.supplierId, ctx.tenantId, 'Supplier');
  if (input.supplierId && input.supplierId !== po.supplierId) {
    assertValid(false, `Bill supplier does not match ${po.number}`, { supplierId: 'Supplier does not match the PO' });
  }
  const poLines = poLinesOf(store, ctx.tenantId, po.id);

  const raw: any[] = Array.isArray(input.lines) && input.lines.length
    ? input.lines
    : poLines
        .map((l: any) => ({ poLineId: l.id, productId: l.productId, description: l.description, qty: roundQty((l.receivedQty ?? 0) - (l.billedQty ?? 0)), unitPriceMinor: l.unitPriceMinor, taxRate: l.taxRate ?? 0 }))
        .filter((l: any) => l.qty > 0);
  assertValid(raw.length > 0, 'Nothing received and unbilled on this PO yet', { lines: 'Nothing received and unbilled yet' });

  const planned = raw.map((r: any, i: number) => {
    const pl = r.poLineId
      ? poLines.find((l: any) => l.id === r.poLineId)
      : poLines.find((l: any) => l.productId && l.productId === r.productId);
    const norm = normLine(store, ctx, {
      productId: r.productId ?? pl?.productId ?? undefined,
      description: r.description ?? pl?.description,
      qty: r.qty ?? r.quantity,
      unitPriceMinor: r.unitPriceMinor ?? r.rateMinor ?? pl?.unitPriceMinor ?? 0,
      taxRate: r.taxRate ?? pl?.taxRate ?? 0,
      uom: r.uom ?? pl?.uom,
    }, i);
    return { pl, ...norm };
  });
  const subtotalMinor = planned.reduce((a, l) => a + l.amountMinor, 0);
  const taxMinor = planned.reduce((a, l) => a + l.taxMinor, 0);
  const totalMinor = subtotalMinor + taxMinor;
  const billDate = dateOrToday(input.date ?? input.billDate, 'date', 'Bill date');
  const dueDate = input.dueDate
    ? isoDate(input.dueDate, 'dueDate', 'Due date')
    : addDays(billDate, supplier.paymentTermsDays ?? 30);

  const bill = store.insert('supplierBills', {
    tenantId: ctx.tenantId,
    createdBy: ctx.userId,
    number: nextNumber(store, ctx.tenantId, 'BILL'),
    supplierInvoiceNo: optString(input.supplierInvoiceNo ?? input.invoiceNo, 'supplierInvoiceNo') ?? null,
    purchaseOrderId: po.id,
    poId: po.id,
    supplierId: po.supplierId,
    billDate,
    dueDate,
    subtotalMinor,
    taxMinor,
    totalMinor,
    grniClearedMinor: 0,
    varianceMinor: 0,
    paidMinor: 0,
    status: 'matched',
    matchStatus: 'matched',
    varianceReasons: [],
  });
  const storedLines = planned.map((p) => {
    if (p.pl) store.update('poLines', p.pl.id, ctx.tenantId, { billedQty: roundQty((p.pl.billedQty ?? 0) + p.qty) });
    return store.insert('billLines', {
      tenantId: ctx.tenantId, createdBy: ctx.userId,
      supplierBillId: bill.id, billId: bill.id, poLineId: p.pl?.id ?? null,
      productId: p.productId, description: p.description, uom: p.uom,
      qty: p.qty, unitPriceMinor: p.unitPriceMinor, taxRate: p.taxRate, taxMinor: p.taxMinor,
      amountMinor: p.amountMinor, totalMinor: p.totalMinor,
    });
  });

  const reasons = matchReasons(store, ctx.tenantId, bill);
  const matched = reasons.length === 0;
  // GRNI clears only for goods actually received at PO rates; the rest
  // of the bill (over-billed qty / price difference) is a variance in
  // 5120, input tax goes to 1150, AP carries the full bill total.
  const grniClearedMinor = grniTargetMinor(store, ctx.tenantId, bill);
  const varianceMinor = subtotalMinor - grniClearedMinor;
  const updated = store.update('supplierBills', bill.id, ctx.tenantId, {
    status: matched ? 'matched' : 'variance',
    matchStatus: matched ? 'matched' : 'variance',
    varianceReasons: reasons,
    grniClearedMinor,
    varianceMinor,
  });
  const entryLines: any[] = [];
  if (grniClearedMinor > 0) entryLines.push({ accountCode: '2120', debitMinor: grniClearedMinor, partnerType: 'supplier', partnerId: po.supplierId, description: `Clear GRNI for ${updated.number}` });
  if (varianceMinor > 0) entryLines.push({ accountCode: '5120', debitMinor: varianceMinor, partnerType: 'supplier', partnerId: po.supplierId, description: `Bill variance ${updated.number}` });
  if (varianceMinor < 0) entryLines.push({ accountCode: '5120', creditMinor: -varianceMinor, partnerType: 'supplier', partnerId: po.supplierId, description: `Bill variance ${updated.number}` });
  if (taxMinor > 0) entryLines.push({ accountCode: '1150', debitMinor: taxMinor, partnerType: 'supplier', partnerId: po.supplierId, description: `Input tax ${updated.number}` });
  if (totalMinor > 0) entryLines.push({ accountCode: '2110', creditMinor: totalMinor, partnerType: 'supplier', partnerId: po.supplierId, description: `Payable ${supplier.name} ${updated.number}` });
  if (entryLines.length >= 2) {
    postEntry(store, ctx, {
      date: billDate,
      memo: `Supplier bill ${updated.number} against ${po.number}`,
      journal: 'purchase',
      sourceType: 'supplierBill',
      sourceId: bill.id,
      lines: entryLines,
    });
  }
  refreshPo(store, ctx, po);
  audit(store, ctx, 'purchasing.createBill', 'supplierBill', bill.id, null, updated);
  return { ...updated, lines: storedLines };
}

function matchBillImpl(store: Store, ctx: Ctx, input: any = {}) {
  requireBill(ctx, 'edit');
  const id = input.id ?? input.billId;
  assertValid(!!id, 'Bill is required', { id: 'Bill is required' });
  const bill: any = store.must('supplierBills', id, ctx.tenantId, 'Supplier bill');
  const before = { ...bill };
  // Re-matching after more goods arrived must move the money too:
  // clear (or restore) GRNI to the bill's current match position.
  const grniClearedMinor = postGrniDelta(store, ctx, bill, dateOrToday(input.date, 'date', 'Match date'));
  const reasons = matchReasons(store, ctx.tenantId, bill);
  const matched = reasons.length === 0;
  const keepStatus = ['paid', 'part_paid'].includes(bill.status);
  const after = store.update('supplierBills', bill.id, ctx.tenantId, {
    matchStatus: matched ? 'matched' : 'variance',
    varianceReasons: reasons,
    grniClearedMinor,
    varianceMinor: (bill.subtotalMinor ?? 0) - grniClearedMinor,
    ...(keepStatus ? {} : { status: matched ? 'matched' : 'variance' }),
  });
  audit(store, ctx, 'purchasing.matchBill', 'supplierBill', bill.id, before, after);
  return { ...after, lines: billLinesOf(store, ctx.tenantId, bill.id) };
}

function payBillsImpl(store: Store, ctx: Ctx, input: any = {}) {
  requirePay(ctx);
  const ids: string[] = Array.isArray(input.billIds) && input.billIds.length
    ? input.billIds
    : input.billId ? [input.billId] : input.id ? [input.id] : [];
  assertValid(ids.length > 0, 'Pick at least one bill to pay', { billIds: 'Pick at least one bill to pay' });
  assertValid(new Set(ids).size === ids.length, 'The same bill is listed twice', { billIds: 'Duplicate bill in payment' });
  const method = optString(input.method, 'method') ?? 'bank';
  assertValid(['bank', 'cash'].includes(method), 'Pay from bank or cash', { method: 'Pay from bank or cash' });
  const payDate = dateOrToday(input.date, 'date', 'Payment date');
  const force = input.force === true && ctx.roleKey === 'owner';

  // Validate every bill before posting anything.
  const planned = ids.map((id) => {
    const bill: any = store.must('supplierBills', id, ctx.tenantId, 'Supplier bill');
    const outstanding = bill.totalMinor - (bill.paidMinor ?? 0);
    assertValid(outstanding > 0, `Bill ${bill.number} is already paid`, { billIds: `Bill ${bill.number} is already paid` });
    if (bill.matchStatus === 'variance' && !force) {
      throw err('CONFLICT', `Bill ${bill.number} has a 3-way match variance (${(bill.varianceReasons ?? []).join('; ')}). Resolve it before paying.`);
    }
    const amountMinor = ids.length === 1 && Number.isFinite(input.amountMinor)
      ? Math.round(input.amountMinor) : outstanding;
    assertValid(amountMinor > 0 && amountMinor <= outstanding, `Payment for ${bill.number} must be between 1 and the outstanding amount`, {
      amountMinor: 'Amount is more than outstanding',
    });
    return { bill, amountMinor };
  });

  const creditCode = method === 'cash' ? '1110' : '1120';
  const payments: any[] = [];
  const bills: any[] = [];
  for (const { bill, amountMinor } of planned) {
    const payment = store.insert('paymentsOut', {
      tenantId: ctx.tenantId,
      createdBy: ctx.userId,
      number: nextNumber(store, ctx.tenantId, 'PAY'),
      supplierId: bill.supplierId,
      supplierBillId: bill.id,
      billId: bill.id,
      purchaseOrderId: bill.purchaseOrderId ?? bill.poId,
      date: payDate,
      method,
      amountMinor,
      status: 'paid',
      reference: optString(input.reference, 'reference') ?? null,
    });
    postEntry(store, ctx, {
      date: payDate,
      memo: `Payment ${payment.number} for bill ${bill.number}`,
      journal: 'bank',
      sourceType: 'paymentOut',
      sourceId: payment.id,
      lines: [
        { accountCode: '2110', debitMinor: amountMinor, partnerType: 'supplier', partnerId: bill.supplierId, description: `Settle ${bill.number}` },
        { accountCode: creditCode, creditMinor: amountMinor, partnerType: 'supplier', partnerId: bill.supplierId, description: `Paid ${bill.number}` },
      ],
    });
    const paidMinor = (bill.paidMinor ?? 0) + amountMinor;
    const updated = store.update('supplierBills', bill.id, ctx.tenantId, {
      paidMinor,
      status: paidMinor >= bill.totalMinor ? 'paid' : 'part_paid',
    });
    const po: any = store.get('purchaseOrders', bill.purchaseOrderId ?? bill.poId, ctx.tenantId);
    if (po) refreshPo(store, ctx, po);
    audit(store, ctx, 'purchasing.payBills', 'paymentOut', payment.id, null, payment);
    payments.push(payment);
    bills.push(updated);
  }
  return { payments, bills, totalMinor: payments.reduce((a, p) => a + p.amountMinor, 0) };
}

export const createPo = (store: Store, ctx: Ctx, input: any = {}) => atomic(store, () => createPoImpl(store, ctx, input));
export const awardRfq = (store: Store, ctx: Ctx, input: any = {}) => atomic(store, () => awardRfqImpl(store, ctx, input));
export const receiveGoods = (store: Store, ctx: Ctx, input: any = {}) => atomic(store, () => receiveGoodsImpl(store, ctx, input));
export const createBill = (store: Store, ctx: Ctx, input: any = {}) => atomic(store, () => createBillImpl(store, ctx, input));
export const matchBill = (store: Store, ctx: Ctx, input: any = {}) => atomic(store, () => matchBillImpl(store, ctx, input));
export const payBills = (store: Store, ctx: Ctx, input: any = {}) => atomic(store, () => payBillsImpl(store, ctx, input));

export const actions: Record<string, (store: Store, ctx: Ctx, input: any) => any> = {
  'purchasing.upsertSupplier': upsertSupplier,
  'purchasing.createRequisition': createRequisition,
  'purchasing.approveRequisition': approveRequisition,
  'purchasing.rejectRequisition': (s, c, i) => approveRequisition(s, c, { ...i, decision: 'reject' }),
  'purchasing.createRfq': createRfq,
  'purchasing.recordRfqQuote': recordRfqQuote,
  'purchasing.awardRfq': awardRfq,
  'purchasing.createPo': createPo,
  'purchasing.submitPo': submitPo,
  'purchasing.approvePo': approvePo,
  'purchasing.rejectPo': (s, c, i) => approvePo(s, c, { ...i, decision: 'reject' }),
  'purchasing.receiveGoods': receiveGoods,
  'purchasing.createBill': createBill,
  'purchasing.matchBill': matchBill,
  'purchasing.payBills': payBills,
};
