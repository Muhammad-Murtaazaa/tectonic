// Server-side data access for Purchasing pages (tenant-scoped reads).
import { redirect } from 'next/navigation';
import { can } from '@tectonic/core';
import { requireSession } from '../../../lib/session';

export async function loadPurchasing(tenantSlug: string) {
  const session = await requireSession(tenantSlug);
  if (!session) redirect('/sign-in');
  const { store, tenant, ctx, user } = session;
  const tid = tenant.id;
  const byNewest = (a: any, b: any) => String(b.createdAt).localeCompare(String(a.createdAt));
  // Mirror the server permission rules so buttons a role cannot use are
  // not offered (server still enforces; accountant bills/pays via finance).
  const perms = {
    create: can(ctx, 'purchasing.requisition', 'create'),
    approve: can(ctx, 'purchasing.requisition', 'approve'),
    supplier: can(ctx, 'purchasing.supplier', 'create') || can(ctx, 'purchasing.supplier', 'edit'),
    rfqEdit: can(ctx, 'purchasing.rfq', 'edit'),
    receipt: can(ctx, 'purchasing.receipt', 'create'),
    bill: can(ctx, 'purchasing.bill', 'create') || can(ctx, 'finance.journal', 'create'),
    pay: can(ctx, 'purchasing.payment', 'approve') || can(ctx, 'finance.journal', 'create'),
  };
  return {
    store, tenant, ctx, user, slug: tenantSlug, perms,
    suppliers: store.all('suppliers', tid).sort((a: any, b: any) => String(a.name).localeCompare(String(b.name))),
    products: store.all('products', tid).filter((p: any) => p.status !== 'archived'),
    warehouses: store.all('warehouses', tid),
    requisitions: store.all('requisitions', tid).sort(byNewest),
    rfqs: store.all('rfqs', tid).sort(byNewest),
    rfqQuotes: store.all('rfqQuotes', tid),
    purchaseOrders: store.all('purchaseOrders', tid).sort(byNewest),
    poLines: store.all('poLines', tid),
    goodsReceipts: store.all('goodsReceipts', tid).sort(byNewest),
    grnLines: store.all('grnLines', tid),
    supplierBills: store.all('supplierBills', tid).sort(byNewest),
    billLines: store.all('billLines', tid),
    paymentsOut: store.all('paymentsOut', tid).sort(byNewest),
  };
}

export type PurchasingData = Awaited<ReturnType<typeof loadPurchasing>>;
export const supplierName = (d: PurchasingData, id?: string | null) =>
  d.suppliers.find((s: any) => s.id === id)?.name ?? '—';
export const poOf = (d: PurchasingData, id?: string | null) =>
  d.purchaseOrders.find((p: any) => p.id === id);
export const linesOfPo = (d: PurchasingData, poId: string) =>
  d.poLines.filter((l: any) => (l.purchaseOrderId ?? l.poId) === poId);
