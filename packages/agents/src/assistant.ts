/**
 * Assistant agent (docs/06 §5): permission-checked read tools over the store,
 * first-person answers with real counts and cited records, and writes only
 * as approvable ActionCards (propose_action never executes).
 */
import { can } from '../../core/src/permissions';
import { audit } from '../../core/src/audit';
import { fmtPKR } from '../../core/src/money';
import { err } from '../../core/src/errors';
import type { Ctx } from '../../core/src/types';

export interface Citation { entity: string; id: string; label: string; number?: string }
export interface AssistantReply {
  reply: string; text: string; answer: string;
  citations: Citation[]; cited: Citation[];
  actionCards: any[]; toolsUsed: string[]; steps: string[];
}

const ENTITY_MAP: Record<string, { collection: string; module: string; label: (r: any) => string }> = {
  product: { collection: 'products', module: 'inventory', label: (r) => r.name || r.sku || r.id },
  products: { collection: 'products', module: 'inventory', label: (r) => r.name || r.sku || r.id },
  customer: { collection: 'customers', module: 'sales', label: (r) => r.name || r.code || r.id },
  customers: { collection: 'customers', module: 'sales', label: (r) => r.name || r.code || r.id },
  supplier: { collection: 'suppliers', module: 'purchasing', label: (r) => r.name || r.code || r.id },
  suppliers: { collection: 'suppliers', module: 'purchasing', label: (r) => r.name || r.code || r.id },
  invoice: { collection: 'invoices', module: 'sales', label: (r) => r.number || r.id },
  invoices: { collection: 'invoices', module: 'sales', label: (r) => r.number || r.id },
  deal: { collection: 'deals', module: 'sales', label: (r) => r.title || r.name || r.id },
  deals: { collection: 'deals', module: 'sales', label: (r) => r.title || r.name || r.id },
  purchase_order: { collection: 'purchaseOrders', module: 'purchasing', label: (r) => r.number || r.id },
  purchase_orders: { collection: 'purchaseOrders', module: 'purchasing', label: (r) => r.number || r.id },
  po: { collection: 'purchaseOrders', module: 'purchasing', label: (r) => r.number || r.id },
  account: { collection: 'accounts', module: 'finance', label: (r) => `${r.code || ''} ${r.name || ''}`.trim() || r.id },
  accounts: { collection: 'accounts', module: 'finance', label: (r) => `${r.code || ''} ${r.name || ''}`.trim() || r.id },
  journal: { collection: 'journalEntries', module: 'finance', label: (r) => r.number || r.memo || r.id },
  pos_order: { collection: 'posOrders', module: 'pos', label: (r) => r.number || r.id },
  warehouse: { collection: 'warehouses', module: 'inventory', label: (r) => r.name || r.id },
};
const cite = (entity: string, r: any): Citation => ({
  entity, id: r.id, label: ENTITY_MAP[entity]?.label(r) || r.name || r.number || r.id,
  ...(r.number ? { number: r.number } : {}),
});
const rows = (store: any, collection: string, tenantId: string): any[] =>
  (store?.data?.[collection] || []).filter((r: any) => r.tenantId === tenantId);
const today = () => new Date().toISOString().slice(0, 10);
const balanceOf = (inv: any) => Math.max(0, (inv.totalMinor || 0) - (inv.paidMinor || 0) - (inv.creditedMinor || 0)); // credits settle like payments (reports ageing)
const isOpenInvoice = (inv: any) => !['paid', 'cancelled', 'canceled', 'draft', 'void'].includes(String(inv.status || '').toLowerCase()) && balanceOf(inv) > 0;
const isOverdue = (inv: any) => isOpenInvoice(inv) && inv.dueDate && inv.dueDate < today();
const daysOverdue = (inv: any) => Math.max(0, Math.round((Date.parse(today()) - Date.parse(inv.dueDate)) / 86400000));

const has = (ctx: Ctx, module: string, action = 'view') =>
  can(ctx, module, action) || can(ctx, `${module}.view`, action);
function requireModule(ctx: Ctx, module: string, action = 'view') {
  if (!has(ctx, module, action))
    throw err('FORBIDDEN', `You don't have access to ${module[0].toUpperCase() + module.slice(1)}. Ask the owner for access.`);
}
/** Cost/margin data: finance readers and inventory writers, never view-only roles (e.g. cashier). */
const canSeeCost = (ctx: Ctx) => has(ctx, 'finance') || has(ctx, 'inventory', 'create') || has(ctx, 'inventory', 'edit');
const SECRET_KEY = /password|passwd|token|secret|otp|api[_-]?key|credential|private[_-]?key|hash/i;
/** Deep-copy a record/payload with secret fields removed at any depth. */
function sanitize(value: any, stripKeys: string[] = []): any {
  if (Array.isArray(value)) return value.map((v) => sanitize(v, stripKeys));
  if (!value || typeof value !== 'object') return value;
  const out: any = {};
  for (const [k, v] of Object.entries(value))
    if (!SECRET_KEY.test(k) && !stripKeys.includes(k)) out[k] = sanitize(v, stripKeys);
  return out;
}
const dedupeCites = (cites: Citation[]): Citation[] =>
  [...new Map(cites.filter(Boolean).map((c) => [`${c.entity}:${c.id}`, c])).values()];
const citeSample = (entity: string, recs: any[], n = 5): Citation[] => recs.slice(0, n).map((r) => cite(entity, r));
export const permissionMessage = (module: string) =>
  `I checked your access first: you don't have access to ${module[0].toUpperCase() + module.slice(1)}, so I cannot show that. Ask the owner to grant it in Settings → Users & roles.`;

/* ---------------- tools ---------------- */

export function searchRecords(store: any, ctx: Ctx, entity: string, query = '', limit = 20) {
  const meta = ENTITY_MAP[String(entity).toLowerCase()];
  if (!meta) throw err('VALIDATION', `I cannot search "${entity}" yet. Try products, customers, suppliers or invoices.`);
  requireModule(ctx, meta.module);
  const q = String(query || '').toLowerCase().trim().slice(0, 200);
  const all = rows(store, meta.collection, ctx.tenantId);
  const searchable = (r: any) => [meta.label(r), r.name, r.sku, r.code, r.number, r.phone, r.email, r.category, r.status]
    .filter(Boolean).join(' ').toLowerCase();
  const lim = Math.max(1, Math.min(Number(limit) || 20, 20));
  const hits = all.filter((r) => !q || searchable(r).includes(q)).slice(0, lim);
  return {
    entity, query, count: hits.length, checked: all.length,
    rows: hits.map((r) => ({ id: r.id, label: meta.label(r), number: r.number, status: r.status, totalMinor: r.totalMinor, sku: r.sku, phone: r.phone })),
    // Numeric answers always cite records: hits, else a sample of what was checked.
    citations: hits.length ? hits.map((r) => cite(entity, r)) : citeSample(entity, all),
  };
}

export function getRecord(store: any, ctx: Ctx, entity: string, id: string) {
  const meta = ENTITY_MAP[String(entity).toLowerCase()];
  if (!meta) throw err('VALIDATION', `I cannot open "${entity}" yet.`);
  requireModule(ctx, meta.module);
  const rec = rows(store, meta.collection, ctx.tenantId).find((r) => r.id === id || r.number === id);
  if (!rec) throw err('NOT_FOUND', `I could not find that ${entity}.`);
  const related: any = {};
  if (meta.collection === 'customers') {
    const invs = rows(store, 'invoices', ctx.tenantId).filter((i) => i.customerId === rec.id);
    related.invoices = invs.length;
    related.outstandingMinor = invs.filter(isOpenInvoice).reduce((s, i) => s + balanceOf(i), 0);
    related.overdueMinor = invs.filter(isOverdue).reduce((s, i) => s + balanceOf(i), 0);
  }
  if (meta.collection === 'products') related.onHand = onHand(store, ctx.tenantId, rec.id);
  const strip = [
    ...(meta.collection === 'products' && !canSeeCost(ctx) ? ['costMinor'] : []),
    ...(meta.collection === 'customers' && !has(ctx, 'finance') && !has(ctx, 'sales', 'create') && !has(ctx, 'sales', 'edit') ? ['creditLimitMinor'] : []),
  ];
  return { entity, record: sanitize(rec, strip), related, citations: [cite(entity, rec)] };
}

export function onHand(store: any, tenantId: string, productId: string): number {
  const levels = rows(store, 'stockLevels', tenantId).filter((l) => l.productId === productId);
  if (levels.length) return levels.reduce((s, l) => s + Number(l.qty ?? l.quantity ?? l.onHand ?? l.qtyOnHand ?? l.balance ?? 0), 0);
  const p = rows(store, 'products', tenantId).find((x) => x.id === productId);
  return Number(p?.onHand ?? p?.stockQty ?? p?.qtyOnHand ?? 0);
}

export function lowStock(store: any, ctx: Ctx) {
  requireModule(ctx, 'inventory');
  const products = rows(store, 'products', ctx.tenantId).filter((p) => p.status !== 'archived');
  const strip = canSeeCost(ctx) ? [] : ['costMinor'];
  const low = products
    .map((p) => ({ product: sanitize(p, strip), onHand: onHand(store, ctx.tenantId, p.id), reorderPoint: Number(p.reorderPoint ?? 0) }))
    .filter((x) => x.reorderPoint > 0 && x.onHand <= x.reorderPoint)
    .sort((a, b) => a.onHand - b.onHand);
  return { checked: products.length, count: low.length, rows: low, citations: low.length ? low.map((x) => cite('product', x.product)) : citeSample('product', products) };
}

function periodRange(period?: string): { from: string; to: string; label: string } {
  const now = new Date(); const y = now.getFullYear(); const mo = now.getMonth();
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  switch ((period || '').toLowerCase()) {
    case 'today': return { from: today(), to: today(), label: 'today' };
    case 'last_month': return { from: iso(new Date(Date.UTC(y, mo - 1, 1))), to: iso(new Date(Date.UTC(y, mo, 0))), label: 'last month' };
    case 'this_year': case 'year': return { from: `${y}-01-01`, to: today(), label: 'this year' };
    case 'all': return { from: '0000-01-01', to: '9999-12-31', label: 'all time' };
    default: return { from: iso(new Date(Date.UTC(y, mo, 1))), to: today(), label: 'this month' };
  }
}
const inPeriod = (date: string | undefined, p: { from: string; to: string }) => !!date && date.slice(0, 10) >= p.from && date.slice(0, 10) <= p.to;

export function queryMetric(store: any, ctx: Ctx, metric: string, period?: string): any {
  const m = metric.toLowerCase().replace(/\s+/g, '_');
  const p = periodRange(period);
  const invoices = rows(store, 'invoices', ctx.tenantId);
  if (m === 'sales' || m === 'revenue') {
    requireModule(ctx, 'sales');
    const invs = invoices.filter((i) => !['cancelled', 'canceled', 'draft', 'void'].includes(String(i.status || '').toLowerCase()) && inPeriod(i.issueDate || i.createdAt, p));
    // POS totals only for roles that may view POS; sales-view alone must not leak them.
    const allPos = has(ctx, 'pos') ? rows(store, 'posOrders', ctx.tenantId) : [];
    const pos = allPos.filter((o) => !['cancelled', 'canceled', 'void', 'refunded', 'draft'].includes(String(o.status || '').toLowerCase()) && inPeriod(o.orderDate || o.date || o.createdAt, p));
    const totalMinor = invs.reduce((s, i) => s + (i.totalMinor || 0), 0) + pos.reduce((s, o) => s + (o.totalMinor || 0), 0);
    const citations = dedupeCites([...citeSample('invoice', invs, 10), ...citeSample('pos_order', pos, 10)]);
    return { metric: m, period: p.label, totalMinor, count: invs.length + pos.length, checked: invoices.length + allPos.length, citations: citations.length ? citations : citeSample('invoice', invoices) };
  }
  if (m === 'gross_margin' || m === 'profit' || m === 'margin' || m === 'net_profit') {
    requireModule(ctx, 'finance');
    requireModule(ctx, 'sales'); // never escalate ctx to read another module
    const sales: any = queryMetric(store, ctx, 'sales', period);
    const accounts = rows(store, 'accounts', ctx.tenantId);
    const cogsIds = new Set(accounts.filter((a) => a.subtype === 'cogs' || a.code === '5110').map((a) => a.id));
    const lines = rows(store, 'journalLines', ctx.tenantId).filter((l) => (cogsIds.has(l.accountId) || l.accountCode === '5110') && inPeriod(l.date || l.createdAt, p));
    let cogsMinor = lines.reduce((s, l) => s + (l.debitMinor || 0) - (l.creditMinor || 0), 0);
    if (!cogsMinor) { // fall back to invoice lines x product cost
      const products = new Map(rows(store, 'products', ctx.tenantId).map((x) => [x.id, x]));
      const invIds = new Set(invoices.filter((i) => inPeriod(i.issueDate || i.createdAt, p)).map((i) => i.id));
      cogsMinor = rows(store, 'invoiceLines', ctx.tenantId)
        .filter((l) => invIds.has(l.invoiceId))
        .reduce((s, l) => s + Math.round(Number(l.qty || 0) * (l.costMinor ?? products.get(l.productId)?.costMinor ?? 0)), 0);
    }
    const grossMinor: any = sales.totalMinor - cogsMinor;
    const citations = dedupeCites([...sales.citations, ...lines.slice(0, 5).map((l) => ({ entity: 'journal_line', id: l.id, label: l.accountCode || 'COGS' }))]);
    return { metric: m, period: p.label, totalMinor: grossMinor, salesMinor: sales.totalMinor, cogsMinor, count: sales.count, checked: sales.checked, citations: citations.length ? citations : citeSample('invoice', invoices) };
  }
  if (m === 'cash' || m === 'cash_balance' || m === 'bank') {
    requireModule(ctx, 'finance');
    const accounts = rows(store, 'accounts', ctx.tenantId);
    const cashIds = new Set(accounts.filter((a) => ['cash', 'bank'].includes(a.subtype) || ['1110', '1120'].includes(a.code)).map((a) => a.id));
    const lines = rows(store, 'journalLines', ctx.tenantId).filter((l) => cashIds.has(l.accountId) || ['1110', '1120'].includes(l.accountCode));
    let totalMinor = lines.reduce((s, l) => s + (l.debitMinor || 0) - (l.creditMinor || 0), 0);
    let count = lines.length;
    let citations = accounts.filter((a) => cashIds.has(a.id)).slice(0, 5).map((a) => cite('account', a));
    if (!lines.length) {
      const pin = rows(store, 'paymentsIn', ctx.tenantId); const pout = rows(store, 'paymentsOut', ctx.tenantId);
      totalMinor = pin.reduce((s, x) => s + (x.amountMinor || 0), 0) - pout.reduce((s, x) => s + (x.amountMinor || 0), 0);
      count = pin.length + pout.length;
      if (!citations.length) citations = dedupeCites([
        ...pin.slice(0, 5).map((x) => ({ entity: 'payment_in', id: x.id, label: x.number || x.id, ...(x.number ? { number: x.number } : {}) })),
        ...pout.slice(0, 5).map((x) => ({ entity: 'payment_out', id: x.id, label: x.number || x.id, ...(x.number ? { number: x.number } : {}) })),
      ]);
    } else if (!citations.length) {
      citations = lines.slice(0, 5).map((l) => ({ entity: 'journal_line', id: l.id, label: l.accountCode || 'Cash' }));
    }
    return { metric: m, period: 'now', totalMinor, count, checked: count, citations };
  }
  if (m === 'ar_overdue' || m === 'overdue' || m === 'receivables') {
    requireModule(ctx, 'sales');
    const invs = invoices.filter(isOverdue);
    return { metric: m, period: 'now', totalMinor: invs.reduce((s, i) => s + balanceOf(i), 0), count: invs.length, checked: invoices.length, citations: invs.length ? citeSample('invoice', invs, 10) : citeSample('invoice', invoices) };
  }
  if (m === 'stock_value' || m === 'inventory_value') {
    requireModule(ctx, 'inventory');
    // Valued at cost, so this is a finance answer: view-only inventory (cashier) is not enough.
    if (!canSeeCost(ctx)) throw err('FORBIDDEN', `You don't have access to Finance. Ask the owner for access.`);
    const products = rows(store, 'products', ctx.tenantId);
    const totalMinor = products.reduce((s, prod) => s + Math.round(onHand(store, ctx.tenantId, prod.id) * (prod.costMinor || 0)), 0);
    return { metric: m, period: 'now', totalMinor, count: products.length, checked: products.length, citations: products.slice(0, 5).map((x) => cite('product', x)) };
  }
  if (m === 'purchases') {
    requireModule(ctx, 'purchasing');
    const allBills = rows(store, 'supplierBills', ctx.tenantId);
    const bills = allBills.filter((b) => inPeriod(b.issueDate || b.createdAt, p));
    const billCite = (b: any): Citation => ({ entity: 'supplier_bill', id: b.id, label: b.number || b.id, ...(b.number ? { number: b.number } : {}) });
    return { metric: m, period: p.label, totalMinor: bills.reduce((s, b) => s + (b.totalMinor || 0), 0), count: bills.length, checked: allBills.length, citations: (bills.length ? bills : allBills).slice(0, 10).map(billCite) };
  }
  throw err('VALIDATION', `I do not know the metric "${metric}". Try sales, gross margin, cash, overdue receivables or stock value.`);
}

export function listOverdue(store: any, ctx: Ctx, kind = 'invoices') {
  if (kind === 'bills') {
    requireModule(ctx, 'purchasing');
    const allBills = rows(store, 'supplierBills', ctx.tenantId);
    const bills = allBills
      .filter((b) => !['paid', 'cancelled', 'canceled', 'draft', 'void'].includes(String(b.status || '').toLowerCase()) && balanceOf(b) > 0 && b.dueDate && b.dueDate < today());
    const billCite = (b: any): Citation => ({ entity: 'supplier_bill', id: b.id, label: b.number || b.id, number: b.number });
    return { kind, count: bills.length, checked: allBills.length, totalMinor: bills.reduce((s, b) => s + balanceOf(b), 0), rows: bills.map((b) => sanitize(b)), citations: (bills.length ? bills : allBills).slice(0, 10).map(billCite) };
  }
  if (kind === 'tasks') {
    requireModule(ctx, 'finance');
    const allTasks = rows(store, 'closeTasks', ctx.tenantId);
    const tasks = allTasks.filter((t) => t.status !== 'done' && t.dueDate && t.dueDate < today());
    return { kind, count: tasks.length, checked: allTasks.length, totalMinor: 0, rows: tasks.map((t) => sanitize(t)), citations: (tasks.length ? tasks : allTasks).slice(0, 10).map((t) => ({ entity: 'task', id: t.id, label: t.title || t.id })) };
  }
  requireModule(ctx, 'sales');
  const invoices = rows(store, 'invoices', ctx.tenantId);
  const overdue = invoices.filter(isOverdue).sort((a, b) => String(a.dueDate).localeCompare(String(b.dueDate)));
  return { kind: 'invoices', count: overdue.length, checked: invoices.length, totalMinor: overdue.reduce((s, i) => s + balanceOf(i), 0), rows: overdue.map((i) => sanitize(i)), citations: overdue.length ? overdue.map((i) => cite('invoice', i)) : citeSample('invoice', invoices) };
}

/**
 * Slowest-paying customers ranked by average days late across BOTH settled
 * history (paid date vs due date, from invoice.paidAt or the last payment)
 * and currently-overdue invoices (days overdue so far). On-time payments
 * count as 0, so a customer with one invoice paid ~90 days late outranks
 * seed customers whose many on-time payments dilute a few overdue ones.
 */
export function slowestPayingCustomers(store: any, ctx: Ctx, limit = 5) {
  requireModule(ctx, 'sales');
  const invoices = rows(store, 'invoices', ctx.tenantId);
  const customers = new Map(rows(store, 'customers', ctx.tenantId).map((c) => [c.id, c]));
  const payments = rows(store, 'paymentsIn', ctx.tenantId);
  const lastPaymentDate = (inv: any): string | null => {
    if (inv.paidAt) return String(inv.paidAt).slice(0, 10);
    const dates = payments
      .filter((pay: any) => pay.invoiceId === inv.id || (Array.isArray(pay.invoiceIds) && pay.invoiceIds.includes(inv.id))
        || (Array.isArray(pay.allocations) && pay.allocations.some((a: any) => a.invoiceId === inv.id)))
      .map((pay: any) => String(pay.date || pay.receivedAt || pay.paidAt || pay.createdAt || '').slice(0, 10))
      .filter(Boolean).sort();
    return dates.length ? dates[dates.length - 1] : null;
  };
  const daysBetween = (a: string, b: string) => Math.round((Date.parse(a) - Date.parse(b)) / 86400000);
  type Sample = { invoice: any; daysLate: number; kind: 'paid' | 'overdue' };
  const byCustomer = new Map<string, { customer: any; samples: Sample[]; overdueMinor: number }>();
  for (const inv of invoices) {
    const status = String(inv.status || '').toLowerCase();
    if (['draft', 'cancelled', 'canceled', 'void'].includes(status) || !inv.dueDate || !inv.customerId) continue;
    let sample: Sample | null = null;
    if (isOverdue(inv)) sample = { invoice: inv, daysLate: daysOverdue(inv), kind: 'overdue' };
    else if (status === 'paid' || balanceOf(inv) === 0) {
      const paidDate = lastPaymentDate(inv);
      if (paidDate) sample = { invoice: inv, daysLate: Math.max(0, daysBetween(paidDate, inv.dueDate)), kind: 'paid' };
    }
    if (!sample) continue;
    const cur = byCustomer.get(inv.customerId) || { customer: customers.get(inv.customerId), samples: [], overdueMinor: 0 };
    cur.samples.push(sample);
    if (sample.kind === 'overdue') cur.overdueMinor += balanceOf(inv);
    byCustomer.set(inv.customerId, cur);
  }
  const ranked = [...byCustomer.values()]
    .map((x) => {
      const custStrip = !has(ctx, 'finance') && !has(ctx, 'sales', 'create') && !has(ctx, 'sales', 'edit') ? ['creditLimitMinor'] : [];
      const sorted = [...x.samples].sort((a, b) => b.daysLate - a.daysLate)
        .map((sm) => ({ ...sm, invoice: sanitize(sm.invoice) }));
      const avgDaysLate = Math.round(x.samples.reduce((sum, sm) => sum + sm.daysLate, 0) / x.samples.length);
      const overdueInvoices = sorted.filter((sm) => sm.kind === 'overdue').map((sm) => sm.invoice);
      const paidInvoices = sorted.filter((sm) => sm.kind === 'paid').map((sm) => sm.invoice);
      return {
        customer: x.customer ? sanitize(x.customer, custStrip) : x.customer, samples: sorted,
        invoices: sorted.map((sm) => sm.invoice), overdueInvoices, paidInvoices,
        overdueMinor: x.overdueMinor, avgDaysLate, avgDaysOverdue: avgDaysLate,
        maxDaysLate: sorted[0]?.daysLate ?? 0,
        paidLateCount: sorted.filter((sm) => sm.kind === 'paid' && sm.daysLate > 0).length,
        checkedInvoices: x.samples.length,
      };
    })
    .filter((x) => x.avgDaysLate > 0)
    .sort((a, b) => b.avgDaysLate - a.avgDaysLate || b.maxDaysLate - a.maxDaysLate || b.overdueMinor - a.overdueMinor)
    .slice(0, Math.max(1, Math.min(Number(limit) || 5, 20)));
  const citations = ranked.flatMap((x) => x.samples.slice(0, 5).map((sm) => cite('invoice', sm.invoice)));
  return {
    checked: invoices.length, count: ranked.length, rows: ranked,
    citations: citations.length ? citations : citeSample('invoice', invoices),
  };
}

export function runReport(store: any, ctx: Ctx, reportKey: string, params: any = {}) {
  const key = reportKey.toLowerCase().replace(/[\s-]+/g, '_');
  if (/profit|pnl|p_l|margin/.test(key)) {
    const metric = queryMetric(store, ctx, 'gross_margin', params.period);
    return { report_key: key, summary: `Sales ${fmtPKR(metric.salesMinor)} minus cost of goods ${fmtPKR(metric.cogsMinor)} gives gross margin ${fmtPKR(metric.totalMinor)} for ${metric.period}.`, rows: [{ label: 'Sales', totalMinor: metric.salesMinor }, { label: 'Cost of goods sold', totalMinor: metric.cogsMinor }, { label: 'Gross margin', totalMinor: metric.totalMinor }], totals: { totalMinor: metric.totalMinor }, citations: metric.citations };
  }
  if (/overdue|ageing|aging|receivable|ar_/.test(key)) {
    const o = listOverdue(store, ctx, 'invoices');
    const customers = new Map(rows(store, 'customers', ctx.tenantId).map((c) => [c.id, c.name]));
    return { report_key: key, summary: `${o.count} invoices are overdue, totalling ${fmtPKR(o.totalMinor)}.`, rows: o.rows.map((i: any) => ({ invoice: i.number, customer: customers.get(i.customerId) || '', dueDate: i.dueDate, balanceMinor: balanceOf(i), daysOverdue: daysOverdue(i) })), totals: { totalMinor: o.totalMinor, count: o.count }, citations: o.citations };
  }
  if (/stock|inventory|reorder|low/.test(key)) {
    const low = lowStock(store, ctx);
    const lowRows = low.rows.map((x) => ({ product: x.product.name, sku: x.product.sku, onHand: x.onHand, reorderPoint: x.reorderPoint }));
    if (!canSeeCost(ctx)) // low-stock counts yes, cost valuation no
      return { report_key: key, summary: `${low.count} of ${low.checked} products are at or below their reorder point.`, rows: lowRows, totals: { lowCount: low.count }, citations: low.citations };
    const value = queryMetric(store, ctx, 'stock_value');
    return { report_key: key, summary: `Stock is worth ${fmtPKR(value.totalMinor)} across ${value.count} products; ${low.count} are at or below their reorder point.`, rows: lowRows, totals: { totalMinor: value.totalMinor, lowCount: low.count }, citations: dedupeCites([...value.citations, ...low.citations]) };
  }
  if (/cash|bank/.test(key)) {
    const metric = queryMetric(store, ctx, 'cash');
    return { report_key: key, summary: `Cash and bank together are ${fmtPKR(metric.totalMinor)}.`, rows: [{ label: 'Cash + bank', totalMinor: metric.totalMinor }], totals: { totalMinor: metric.totalMinor }, citations: metric.citations };
  }
  // Default: sales summary.
  const metric = queryMetric(store, ctx, 'sales', params.period);
  return { report_key: key || 'sales_summary', summary: `Sales for ${metric.period} are ${fmtPKR(metric.totalMinor)} from ${metric.count} documents.`, rows: [{ label: 'Sales', totalMinor: metric.totalMinor, count: metric.count }], totals: { totalMinor: metric.totalMinor, count: metric.count }, citations: metric.citations };
}

const ACTION_MODULE: Record<string, string> = {
  draft_po: 'purchasing', draft_invoice_reminder: 'sales', reminder: 'sales',
  create_task: 'sales', draft_journal: 'finance', adjust_reorder_point: 'inventory',
};
export const ACTION_CARD_MODULE = ACTION_MODULE;
const ACTION_PERMISSION: Record<string, string> = { adjust_reorder_point: 'edit' };

/** Creates a pending ActionCard. Never executes the underlying write. */
export function proposeAction(store: any, ctx: Ctx, action: string, payload: any = {}) {
  const kind = action.toLowerCase().replace(/[\s-]+/g, '_');
  const module = ACTION_MODULE[kind];
  if (!module) throw err('VALIDATION', `I cannot propose "${action}". I can draft a PO, a reminder, a task, a journal or a reorder-point change.`);
  requireModule(ctx, module, ACTION_PERMISSION[kind] || 'create');
  if (!payload || typeof payload !== 'object' || Array.isArray(payload))
    throw err('VALIDATION', 'That draft needs its details as an object.');
  payload = sanitize(payload); // never persist/return secret fields on a card
  const exists = (collection: string, id: any) => rows(store, collection, ctx.tenantId).some((r) => r.id === id);
  const lines = Array.isArray(payload.lines) ? payload.lines : [];
  if (lines.length > 100) throw err('VALIDATION', 'That draft has too many lines (100 max).');
  if (kind === 'draft_po') {
    if (payload.supplierId && !exists('suppliers', payload.supplierId)) throw err('NOT_FOUND', 'That supplier was not found.');
    for (const l of lines) {
      if (!Number.isFinite(Number(l.qty)) || Number(l.qty) <= 0) throw err('VALIDATION', 'Draft lines need a quantity above zero.');
      if (l.unitCostMinor !== undefined && (!Number.isFinite(Number(l.unitCostMinor)) || Number(l.unitCostMinor) < 0))
        throw err('VALIDATION', 'Draft line cost cannot be negative.');
      if (l.productId && !exists('products', l.productId)) throw err('NOT_FOUND', 'A product on that draft was not found.');
    }
  }
  if (kind === 'draft_invoice_reminder' || kind === 'reminder') {
    if (payload.customerId && !exists('customers', payload.customerId)) throw err('NOT_FOUND', 'That customer was not found.');
    if (payload.invoiceId) {
      const inv = rows(store, 'invoices', ctx.tenantId).find((i) => i.id === payload.invoiceId);
      if (!inv) throw err('NOT_FOUND', 'That invoice was not found.');
      if (payload.customerId && inv.customerId !== payload.customerId)
        throw err('VALIDATION', 'That invoice belongs to a different customer.');
    }
  }
  if (kind === 'create_task' && payload.assigneeId) {
    const members = rows(store, 'memberships', ctx.tenantId);
    if (members.length && !members.some((mm: any) => mm.userId === payload.assigneeId))
      throw err('NOT_FOUND', 'That assignee was not found in this workspace.');
  }
  if (kind === 'draft_journal') {
    let debit = 0; let credit = 0;
    for (const l of lines) {
      for (const f of ['debitMinor', 'creditMinor'])
        if (l[f] !== undefined && (!Number.isFinite(Number(l[f])) || Number(l[f]) < 0))
          throw err('VALIDATION', 'Journal amounts cannot be negative.');
      if (l.accountId && !exists('accounts', l.accountId)) throw err('NOT_FOUND', 'An account on that draft was not found.');
      debit += Number(l.debitMinor || 0); credit += Number(l.creditMinor || 0);
    }
    if (lines.length && (debit !== credit || debit <= 0)) throw err('VALIDATION', 'That draft journal does not balance.');
  }
  if (kind === 'adjust_reorder_point') {
    if (!payload.productId) throw err('VALIDATION', 'That draft needs a product.');
    if (!exists('products', payload.productId)) throw err('NOT_FOUND', 'That product was not found.');
    if (payload.reorderPoint === undefined || !Number.isFinite(Number(payload.reorderPoint)) || Number(payload.reorderPoint) < 0)
      throw err('VALIDATION', 'Reorder point cannot be negative.');
  }
  if (typeof payload.title === 'string' && payload.title.length > 200) payload = { ...payload, title: payload.title.slice(0, 200) };
  if (typeof payload.summary === 'string' && payload.summary.length > 500) payload = { ...payload, summary: payload.summary.slice(0, 500) };
  const titles: Record<string, string> = {
    draft_po: payload.title || `Draft PO${payload.supplierName ? ` for ${payload.supplierName}` : ''}`,
    draft_invoice_reminder: payload.title || `Remind ${payload.customerName || 'customer'} about ${payload.invoiceNumber || 'overdue invoice'}`,
    reminder: payload.title || 'Send a payment reminder',
    create_task: payload.title || 'Create task',
    draft_journal: payload.title || 'Draft journal entry',
    adjust_reorder_point: payload.title || 'Adjust reorder point',
  };
  const card = store.insert('actionCards', {
    tenantId: ctx.tenantId, kind, action: kind, title: titles[kind],
    summary: payload.summary || titles[kind], payload, status: 'pending',
    requiresConfirmation: true, confirmationRequired: true,
    createdBy: ctx.userId, actorType: 'agent',
  });
  audit(store, { ...ctx, actorType: 'agent' }, 'agent.propose_action', 'actionCard', card.id, null, { kind, title: card.title });
  return card;
}

export function createAssistantTools(store: any, ctx: Ctx) {
  return {
    search_records: (a: any) => searchRecords(store, ctx, a.entity, a.query || '', a.limit || 20),
    get_record: (a: any) => getRecord(store, ctx, a.entity, a.id),
    run_report: (a: any) => runReport(store, ctx, a.report_key || a.reportKey || 'sales_summary', a.params || a),
    query_metric: (a: any) => queryMetric(store, ctx, a.metric, a.period),
    list_overdue: (a: any = {}) => listOverdue(store, ctx, a.kind || 'invoices'),
    propose_action: (a: any) => proposeAction(store, ctx, a.action, a.payload || {}),
  };
}
export const ASSISTANT_TOOLS = ['search_records', 'get_record', 'run_report', 'query_metric', 'list_overdue', 'propose_action'];

/* ---------------- chat (deterministic intent routing over the tools) ---------------- */

function reply(text: string, citations: Citation[] = [], actionCards: any[] = [], toolsUsed: string[] = []): AssistantReply {
  return { reply: text, text, answer: text, citations, cited: citations, actionCards, toolsUsed, steps: toolsUsed.map((t) => `I used ${t}.`) };
}
const periodOf = (r: string) => /today|aaj/.test(r) ? 'today' : /last month|pichle mahine/.test(r) ? 'last_month' : /this year|is saal/.test(r) ? 'this_year' : /all time|total|ab tak/.test(r) ? 'all' : 'this_month';

export function assistantChat(store: any, ctx: Ctx, messageRaw: string, _opts: any = {}): AssistantReply {
  const message = (messageRaw || '').trim();
  const r = message.toLowerCase();
  if (!message) return reply('I am here. Ask me about sales, overdue invoices, low stock or cash, and I will check the records first.');
  try {
    // Writes first: propose, never execute.
    if (/\b(draft|create|make|banao)\b[^.]{0,40}\b(po|purchase order)\b/.test(r) || /\breorder\b/.test(r) && /\b(draft|order|po)\b/.test(r)) {
      const low = lowStock(store, ctx);
      const lines = low.rows.slice(0, 10).map((x) => ({
        productId: x.product.id, name: x.product.name, sku: x.product.sku,
        qty: Math.max(1, Number(x.product.reorderQty || x.reorderPoint * 2 - x.onHand || 1)),
        unitCostMinor: x.product.costMinor || 0,
      }));
      if (!lines.length)
        return reply(`I checked ${low.checked} products and none are at or below reorder point, so there is nothing to order right now.`,
          low.citations, [], ['low_stock']);
      const supplier = rows(store, 'suppliers', ctx.tenantId)[0];
      const card = proposeAction(store, ctx, 'draft_po', {
        supplierId: supplier?.id, supplierName: supplier?.name, lines,
        summary: lines.length ? `Draft PO for ${lines.length} low-stock products${supplier ? ` from ${supplier.name}` : ''}.` : 'Draft PO (no low-stock lines found).',
      });
      return reply(`I checked ${low.checked} products and found ${low.count} at or below reorder point. I drafted a purchase order for ${lines.length} of them — it is only a draft card, nothing is ordered until you approve it.`,
        low.citations, [card], ['low_stock', 'propose_action']);
    }
    if (/\b(remind|reminder|yaad dilao)\b/.test(r)) {
      const slow = slowestPayingCustomers(store, ctx, 50);
      // A customer named in the message wins ("remind Sialkot Stitch…"); otherwise the most overdue one.
      const words = (n: string) => n.toLowerCase().replace(/[^a-z0-9\u0600-\u06ff ]/g, ' ').split(/\s+/).filter((w) => w.length > 2 && !['and', 'the', 'co', 'ltd', 'pvt', 'traders', 'company'].includes(w));
      const named = slow.rows.filter((x: any) => x.overdueInvoices.length && x.customer?.name)
        .map((x: any) => ({ x, hits: words(x.customer.name).filter((w: string) => r.includes(w)).length }))
        .filter((m: any) => m.hits > 0).sort((a: any, b: any) => b.hits - a.hits)[0]?.x;
      const top = named || slow.rows.find((x: any) => x.overdueInvoices.length);
      const inv = top?.overdueInvoices[0];
      const card = inv ? proposeAction(store, ctx, 'draft_invoice_reminder', {
        customerId: top?.customer?.id, customerName: top?.customer?.name,
        invoiceId: inv.id, invoiceNumber: inv.number,
        summary: `Remind ${top.customer?.name || 'the customer'} about ${inv.number} (${fmtPKR(balanceOf(inv))}, ${daysOverdue(inv)} days overdue).`,
      }) : null;
      return reply(inv
        ? named
          ? `I checked ${slow.checked} invoices. ${top.customer?.name} has ${inv.number} open at ${fmtPKR(balanceOf(inv))}, ${daysOverdue(inv)} days overdue. I drafted a reminder card — approve it and I will queue it, I have not sent anything yet.`
          : `I checked ${slow.checked} invoices. The most overdue is ${inv.number} for ${top.customer?.name || 'a customer'} at ${fmtPKR(balanceOf(inv))}. I drafted a reminder card — approve it and I will queue it, I have not sent anything yet.`
        : `I checked ${slow.checked} invoices and found none overdue, so there is nobody to remind right now.`,
        (inv ? [{ entity: 'invoice', id: inv.id, label: inv.number || inv.id, number: inv.number }] : slow.citations), inv ? [card] : [], inv ? ['list_overdue', 'propose_action'] : ['list_overdue']);
    }
    if (/\b(create|add|make|banao)\b[^.]{0,30}\btask\b/.test(r) || /^task[:\s]/.test(r)) {
      const title = message.replace(/.*\btask\b[:\s]*/i, '').trim() || 'Follow up';
      const card = proposeAction(store, ctx, 'create_task', { title: title[0].toUpperCase() + title.slice(1), summary: `Create task: ${title}` });
      return reply(`I drafted a task card: "${card.title}". Approve it and I will create the task — I have not created it yet.`, [], [card], ['propose_action']);
    }
    // Reads.
    if (/\b(profit|margin|munafa|p&l|pnl)\b/.test(r) && /\bcompare|vs|versus|last month\b/.test(r)) {
      const now = queryMetric(store, ctx, 'gross_margin', 'this_month');
      const prev = queryMetric(store, ctx, 'gross_margin', 'last_month');
      const diff = now.totalMinor - prev.totalMinor;
      return reply(`I checked ${now.checked} invoices. Gross margin this month is ${fmtPKR(now.totalMinor)} (sales ${fmtPKR(now.salesMinor)}), against ${fmtPKR(prev.totalMinor)} last month (sales ${fmtPKR(prev.salesMinor)}) — ${diff >= 0 ? 'up' : 'down'} ${fmtPKR(Math.abs(diff))}.`,
        dedupeCites([...now.citations, ...prev.citations]), [], ['query_metric']);
    }
    if (/\b(profit|margin|munafa|p&l|pnl)\b/.test(r)) {
      const metric = queryMetric(store, ctx, 'gross_margin', periodOf(r));
      return reply(`I checked ${metric.checked} invoices. For ${metric.period}, sales are ${fmtPKR(metric.salesMinor)} and cost of goods is ${fmtPKR(metric.cogsMinor)}, so gross margin is ${fmtPKR(metric.totalMinor)}.`,
        metric.citations, [], ['query_metric']);
    }
    if (/\b(sold best|best.?sell|top products?)\b/.test(r)) {
      requireModule(ctx, 'sales');
      const lines = rows(store, 'invoiceLines', ctx.tenantId);
      const products = new Map(rows(store, 'products', ctx.tenantId).map((x) => [x.id, x]));
      const byProduct = new Map<string, { qty: number; totalMinor: number }>();
      for (const l of lines) {
        const cur = byProduct.get(l.productId) || { qty: 0, totalMinor: 0 };
        cur.qty += Number(l.qty || 0);
        cur.totalMinor += l.lineTotalMinor ?? Math.round(Number(l.qty || 0) * (l.unitPriceMinor || 0));
        byProduct.set(l.productId, cur);
      }
      const ranked = [...byProduct.entries()].sort((a, b) => b[1].totalMinor - a[1].totalMinor).slice(0, 5);
      if (!ranked.length) return reply(`I checked ${lines.length} invoice lines and found no product sales yet.`, [], [], ['run_report']);
      const text = ranked.map(([id, v], i) => `${i + 1}. ${products.get(id)?.name || id} — ${v.qty} sold, ${fmtPKR(v.totalMinor)}.`).join('\n');
      return reply(`I checked ${lines.length} invoice lines. Your best sellers are:\n${text}`,
        ranked.map(([id]) => cite('product', products.get(id) || { id })), [], ['run_report']);
    }
    if (/\bowe(s|d)? (us )?the most\b|\bbiggest (debtor|balance)\b/.test(r)) {
      const slow = slowestPayingCustomers(store, ctx, 5);
      const ranked = slow.rows.filter((x: any) => x.overdueMinor > 0).sort((a, b) => b.overdueMinor - a.overdueMinor);
      if (!ranked.length) return reply(`I checked ${slow.checked} invoices and nobody owes you overdue money right now.`, slow.citations, [], ['list_overdue']);
      const text = ranked.map((x, i) => `${i + 1}. ${x.customer?.name || 'Unknown'} — ${fmtPKR(x.overdueMinor)} across ${x.overdueInvoices.length} overdue invoice${x.overdueInvoices.length > 1 ? 's' : ''} (${x.overdueInvoices.map((inv: any) => inv.number || inv.id).join(', ')}).`).join('\n');
      return reply(`I checked ${slow.checked} invoices. Who owes you the most:\n${text}`, slow.citations, [], ['list_overdue']);
    }
    if (/\bslowest\b/.test(r) || /\b(late|der se|slow)\b[^.]{0,30}\b(pay|payer|customers?|gahak)\b/.test(r) || /\bpay(s|ing)? (slowest|late|slowly)\b/.test(r)) {
      const slow = slowestPayingCustomers(store, ctx);
      if (!slow.rows.length) return reply(`I checked ${slow.checked} invoices and found no late payments or overdue invoices — nobody is paying late right now.`, slow.citations, [], ['list_overdue']);
      const lines = slow.rows.map((x: any, i: number) => {
        const worst = x.samples[0];
        const detail = x.samples.slice(0, 3).map((sm: any) =>
          `${sm.invoice.number || sm.invoice.id} ${sm.kind === 'paid' ? `paid ${sm.daysLate} days late` : `${sm.daysLate} days overdue`}`).join(', ');
        return `${i + 1}. ${x.customer?.name || 'Unknown customer'} — averages ${x.avgDaysLate} days late across ${x.checkedInvoices} invoice${x.checkedInvoices > 1 ? 's' : ''} (${detail})${x.overdueMinor ? `, ${fmtPKR(x.overdueMinor)} still overdue` : ''}.`;
      });
      return reply(`I checked ${slow.checked} invoices. Your slowest-paying customers are:\n${lines.join('\n')}`,
        slow.citations, [], ['list_overdue']);
    }
    if (/\boverdue\b|\bwho owes\b|\bbaqaya\b|\budhaar\b/.test(r)) {
      const o = listOverdue(store, ctx, /bill|supplier/.test(r) ? 'bills' : 'invoices');
      if (!o.count) return reply(`I checked ${o.checked ?? 0} ${o.kind} and found none overdue right now.`, o.citations, [], ['list_overdue']);
      const customers = new Map(rows(store, 'customers', ctx.tenantId).map((c) => [c.id, c.name]));
      const lines = o.rows.slice(0, 8).map((i: any) => `${i.number || i.id}${customers.get(i.customerId) ? ` (${customers.get(i.customerId)})` : ''}: ${fmtPKR(balanceOf(i))}, due ${i.dueDate}.`);
      return reply(`I checked ${o.checked ?? o.count} ${o.kind}: ${o.count} are overdue, totalling ${fmtPKR(o.totalMinor)}.\n${lines.join('\n')}`,
        o.citations.slice(0, 8), [], ['list_overdue']);
    }
    if (/\blow (on )?stock\b|\bstock (is )?low\b|\brunning low\b|\breorder\b|\bstock kam\b|\bkhatam honay\b/.test(r)) {
      const low = lowStock(store, ctx);
      if (!low.count) return reply(`I checked ${low.checked} products and none are at or below their reorder point.`, low.citations, [], ['low_stock']);
      const lines = low.rows.slice(0, 8).map((x) => `${x.product.name}${x.product.sku ? ` (${x.product.sku})` : ''}: ${x.onHand} on hand, reorder at ${x.reorderPoint}.`);
      return reply(`I checked ${low.checked} products: ${low.count} are at or below reorder point.\n${lines.join('\n')}\nSay "draft a PO" and I will prepare a draft order card for your approval.`,
        low.citations.slice(0, 8), [], ['low_stock']);
    }
    if (/\bstock value\b|\binventory value\b|\bstock ki qeemat\b/.test(r)) {
      const metric = queryMetric(store, ctx, 'stock_value');
      return reply(`I checked ${metric.checked} products. Your stock is worth ${fmtPKR(metric.totalMinor)} at cost.`, metric.citations, [], ['query_metric']);
    }
    if (/\bcash\b|\bbank balance\b|\bpaisa kitna\b/.test(r)) {
      const metric = queryMetric(store, ctx, 'cash');
      return reply(`I checked ${metric.count} cash and bank movements. Cash and bank together are ${fmtPKR(metric.totalMinor)}.`, metric.citations, [], ['query_metric']);
    }
    if (/\bsales\b|\bbikri\b|\brevenue\b|\bkitni sale\b/.test(r)) {
      const metric = queryMetric(store, ctx, 'sales', periodOf(r));
      return reply(`I checked ${metric.checked} invoices. Sales for ${metric.period} are ${fmtPKR(metric.totalMinor)} from ${metric.count} documents.`, metric.citations, [], ['query_metric']);
    }
    if (/\breport\b/.test(r)) {
      const report = runReport(store, ctx, r, { period: periodOf(r) });
      return reply(`I ran that report for you. ${report.summary}`, report.citations, [], ['run_report']);
    }
    const search = message.match(/\b(?:find|search|show|dhundo|dikhao)\s+(?:me\s+)?(?:the\s+)?(products?|customers?|suppliers?|invoices?)?\s*(.+)?$/i);
    if (search && (search[1] || search[2])) {
      const entity = (search[1] || 'customer').replace(/s$/, '');
      const found = searchRecords(store, ctx, entity, (search[2] || '').trim());
      if (!found.count) return reply(`I checked ${found.checked} ${entity}s and found none matching "${search[2] || ''}".`, found.citations, [], ['search_records']);
      return reply(`I checked ${found.checked} ${entity}s and found ${found.count}: ${found.rows.map((x: any) => x.label).join(', ')}.`,
        found.citations, [], ['search_records']);
    }
    const visible: [string, string, string][] = [['products', 'inventory', 'product'], ['customers', 'sales', 'customer'], ['invoices', 'sales', 'invoice']];
    const seen = visible.filter(([, mod]) => has(ctx, mod));
    const counts = seen.map(([c]) => `${rows(store, c, ctx.tenantId).length} ${c}`).join(', ');
    const citations = dedupeCites(seen.flatMap(([c, , entity]) => citeSample(entity, rows(store, c, ctx.tenantId), 2)));
    return reply(`I can check real records for you${counts ? ` — right now I can see ${counts}` : ''}. Ask me about sales, profit, overdue invoices, slowest-paying customers, low stock or cash, or say "draft a PO" and I will prepare a card for your approval.`,
      citations, [], []);
  } catch (e: any) {
    if (e?.code === 'FORBIDDEN') {
      const module = /Finance/.test(e.message) ? 'finance' : /Inventory/.test(e.message) ? 'inventory'
        : /Purchasing/.test(e.message) ? 'purchasing' : /Pos/.test(e.message) ? 'pos' : 'sales';
      return reply(permissionMessage(module));
    }
    throw e;
  }
}
export const chat = assistantChat;
