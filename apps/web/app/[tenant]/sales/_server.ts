import { requireSession } from '../../../lib/session';
import { invoiceBalance, isOverdue, today } from './_shared';

/** Session + tenant-scoped sales data for server pages. Null session => sign-in notice. */
export async function salesCtx(tenantSlug: string) {
  const s = await requireSession(tenantSlug);
  if (!s) return null;
  const { store, tenant, ctx, user } = s as any;
  const tid = tenant.id;
  const all = (c: string) => store.all(c, tid) as any[];
  const byId = (rows: any[]) => new Map(rows.map((r) => [r.id, r]));
  const customers = all('customers'), products = all('products'), warehouses = all('warehouses');
  return {
    store, tenant, ctx, user, tid, slug: tenant.slug as string,
    customers, products, warehouses,
    customerById: byId(customers), productById: byId(products),
    deals: all('deals'), quotes: all('quotes'), orders: all('salesOrders'),
    deliveries: all('deliveries'), invoices: all('invoices'),
    payments: all('paymentsIn'), creditNotes: all('creditNotes'), contacts: all('contacts'),
    lines: (coll: string, key: string, id: string) =>
      all(coll).filter((l) => l[key] === id).sort((a, b) => (a.lineNo || 0) - (b.lineNo || 0)),
    get: (coll: string, id: string) => store.get(coll, id, tid) as any | undefined,
  };
}
export type SalesCtx = NonNullable<Awaited<ReturnType<typeof salesCtx>>>;

export const outstandingOf = (d: SalesCtx, customerId: string) =>
  d.invoices.filter((i) => i.customerId === customerId).reduce((a, i) => a + invoiceBalance(i), 0);
/** Credit exposure: unpaid balances + uninvoiced part of confirmed orders (mirrors core customerExposure). */
export function exposureOf(d: SalesCtx, customerId: string): number {
  let exposure = outstandingOf(d, customerId);
  for (const o of d.orders.filter((x) => x.customerId === customerId
    && ['confirmed', 'partially_delivered', 'delivered', 'invoiced'].includes(x.status))) {
    const invoiced = d.invoices
      .filter((i) => i.salesOrderId === o.id && i.status !== 'draft' && i.status !== 'void')
      .reduce((a, i) => a + (i.totalMinor || 0), 0);
    exposure += Math.max(0, (o.totalMinor || 0) - invoiced);
  }
  return exposure;
}
export const overdueList = (d: SalesCtx) =>
  d.invoices.filter(isOverdue).sort((a, b) => String(a.dueDate).localeCompare(String(b.dueDate)));
export function ageingOf(invoices: any[]) {
  const b = { current: 0, d30: 0, d60: 0, d90: 0, d90plus: 0, total: 0 };
  for (const inv of invoices) {
    const bal = invoiceBalance(inv); if (!bal) continue;
    const dueMs = inv.dueDate ? Date.parse(String(inv.dueDate).slice(0, 10)) : NaN;
    const days = Number.isNaN(dueMs) ? 0 : Math.floor((Date.parse(today()) - dueMs) / 86400000);
    if (days <= 0) b.current += bal; else if (days <= 30) b.d30 += bal;
    else if (days <= 60) b.d60 += bal; else if (days <= 90) b.d90 += bal; else b.d90plus += bal;
    b.total += bal;
  }
  return b;
}
/** Plain serialisable option lists for client components. */
export const customerOptions = (d: SalesCtx) => d.customers
  .filter((c) => c.status !== 'inactive')
  .map((c) => ({ id: c.id, name: c.name, code: c.code, creditLimitMinor: c.creditLimitMinor || 0,
    paymentTermsDays: c.paymentTermsDays ?? 30, outstandingMinor: outstandingOf(d, c.id),
    exposureMinor: exposureOf(d, c.id) }));
export const productOptions = (d: SalesCtx) => d.products
  .filter((p) => p.status !== 'inactive' && p.status !== 'archived')
  .map((p) => ({ id: p.id, name: p.name, sku: p.sku || '', salePriceMinor: p.salePriceMinor || 0, taxRate: p.taxRate || 0 }));
export const warehouseOptions = (d: SalesCtx) => d.warehouses.map((w) => ({ id: w.id, name: w.name || w.code || 'Warehouse' }));
