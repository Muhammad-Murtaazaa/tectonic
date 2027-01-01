import { redirect } from 'next/navigation';
import { requireSession } from '../../../../lib/session';
import OrdersClient from './OrdersClient';

export const dynamic = 'force-dynamic';

export default async function PosOrdersPage({ params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params;
  const s = await requireSession(tenant);
  if (!s) redirect('/sign-in');
  const { store, ctx } = s;
  const orders = store.all('posOrders', ctx.tenantId)
    .sort((a: any, b: any) => String(b.createdAt).localeCompare(String(a.createdAt)))
    .slice(0, 300)
    .map((o: any) => {
      const lines = store.find('posOrderLines', ctx.tenantId, (l: any) => l.posOrderId === o.id)
        .map((l: any) => ({
          ...l,
          // Seeded lines use description/priceMinor/lineTotalMinor.
          name: l.name ?? l.description ?? 'Item',
          unitPriceMinor: l.unitPriceMinor ?? l.priceMinor ?? null,
          totalMinor: l.totalMinor ?? l.lineTotalMinor ?? 0,
        }));
      return {
        ...o,
        customerName: o.customerName ?? 'Walk-in customer',
        itemCount: o.itemCount ?? lines.reduce((a: number, l: any) => a + (l.qty || 0), 0),
        lines,
        payments: store.find('posPayments', ctx.tenantId, (p: any) => p.posOrderId === o.id && p.kind !== 'refund'),
      };
    });
  return <OrdersClient tenantSlug={tenant} tenantName={s.tenant.name} currency={s.tenant.currency || 'PKR'} orders={orders} />;
}
