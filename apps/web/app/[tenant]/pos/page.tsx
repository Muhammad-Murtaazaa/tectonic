import { redirect } from 'next/navigation';
import { requireSession } from '../../../lib/session';
import RegisterClient from './RegisterClient';

export const dynamic = 'force-dynamic';

export default async function PosRegisterPage({ params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params;
  const s = await requireSession(tenant);
  if (!s) redirect('/sign-in');
  const { store, ctx } = s;
  // Stock is per warehouse: the register sells from its own warehouse (e.g.
  // Shop), so tiles must not show Mill stock as sellable. Key '' = no warehouse.
  const stockByWarehouse = new Map<string, Record<string, number>>();
  for (const l of store.all('stockLevels', ctx.tenantId)) {
    const byWh = stockByWarehouse.get(l.productId) ?? {};
    const key = l.warehouseId ?? '';
    byWh[key] = Math.round(((byWh[key] ?? 0) + (l.qty || 0)) * 10000) / 10000;
    stockByWarehouse.set(l.productId, byWh);
  }
  const products = store.all('products', ctx.tenantId)
    .filter((p: any) => p.status !== 'inactive' && p.status !== 'archived')
    .map((p: any) => ({
      id: p.id, name: p.name, sku: p.sku ?? '', barcode: p.barcode ?? '', category: p.category ?? 'General',
      baseUom: p.baseUom ?? 'pcs', salePriceMinor: Math.round(p.salePriceMinor || 0),
      taxRate: p.taxRate ?? 0, stockByWarehouse: stockByWarehouse.get(p.id) ?? {},
    }))
    .sort((a: any, b: any) => a.name.localeCompare(b.name));
  const customers = store.all('customers', ctx.tenantId)
    .filter((c: any) => c.status !== 'inactive')
    .map((c: any) => ({ id: c.id, name: c.name, phone: c.phone ?? '', code: c.code ?? '' }));
  const registers = store.all('registers', ctx.tenantId)
    .map((r: any) => ({ id: r.id, name: r.name, warehouseId: r.warehouseId ?? null }));
  const openShifts = store.all('shifts', ctx.tenantId)
    .filter((x: any) => x.status === 'open')
    .sort((a: any, b: any) => String(b.openedAt).localeCompare(String(a.openedAt)));
  // Prefer this cashier's own open shift over another register's.
  const openShift = openShifts.find((x: any) => x.openedBy === ctx.userId) ?? openShifts[0] ?? null;
  const shiftSalesMinor = openShift
    ? store.all('posOrders', ctx.tenantId)
        .filter((o: any) => o.shiftId === openShift.id && o.status === 'paid')
        .reduce((a: number, o: any) => a + (o.totalMinor || 0), 0)
    : 0;
  return (
    <RegisterClient
      tenantSlug={tenant}
      tenantName={s.tenant.name}
      currency={s.tenant.currency || 'PKR'}
      cashierName={s.user.name}
      products={products}
      customers={customers}
      registers={registers}
      initialShift={openShift ? { ...openShift, salesMinor: shiftSalesMinor } : null}
    />
  );
}
