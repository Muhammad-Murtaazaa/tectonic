import { notFound, redirect } from 'next/navigation';
import { requireSession } from '../../../../../../lib/session';
import CloseClient from './CloseClient';

export const dynamic = 'force-dynamic';

export default async function PosShiftClosePage({ params }: { params: Promise<{ tenant: string; id: string }> }) {
  const { tenant, id } = await params;
  const s = await requireSession(tenant);
  if (!s) redirect('/sign-in');
  const { store, ctx } = s;
  const shift = store.get('shifts', id, ctx.tenantId);
  if (!shift) notFound();
  const payments = store.find('posPayments', ctx.tenantId, (p: any) => p.shiftId === shift.id);
  const cashSalesMinor = payments.filter((p: any) => p.method === 'cash' && p.kind !== 'refund')
    .reduce((a: number, p: any) => a + (p.amountMinor || 0), 0);
  const cashRefundsMinor = payments.filter((p: any) => p.method === 'cash' && p.kind === 'refund')
    .reduce((a: number, p: any) => a + (p.amountMinor || 0), 0);
  const orderCount = store.find('posOrders', ctx.tenantId, (o: any) => o.shiftId === shift.id).length;
  const register = shift.registerId ? store.get('registers', shift.registerId, ctx.tenantId) : null;
  const opener = store.all('users').find((u: any) => u.id === shift.openedBy);
  return (
    <CloseClient
      tenantSlug={tenant}
      currency={s.tenant.currency || 'PKR'}
      shift={{ ...shift, orderCount, registerName: shift.registerName ?? register?.name ?? 'Register', openedByName: shift.openedByName ?? opener?.name ?? '' }}
      cashSalesMinor={cashSalesMinor}
      cashRefundsMinor={cashRefundsMinor}
    />
  );
}
