import { redirect } from 'next/navigation';
import { requireSession } from '../../../../lib/session';
import DayEndClient from './DayEndClient';

export const dynamic = 'force-dynamic';

export default async function PosDayEndPage({ params, searchParams }: {
  params: Promise<{ tenant: string }>;
  searchParams: Promise<{ date?: string }>;
}) {
  const { tenant } = await params;
  const { date: dateParam } = await searchParams;
  const s = await requireSession(tenant);
  if (!s) redirect('/sign-in');
  const { store, ctx } = s;
  const date = /^\d{4}-\d{2}-\d{2}$/.test(dateParam ?? '') ? dateParam! : new Date().toISOString().slice(0, 10);

  const payments = store.all('posPayments', ctx.tenantId)
    .filter((p: any) => String(p.date ?? p.createdAt).slice(0, 10) === date);
  const orders = store.all('posOrders', ctx.tenantId)
    .filter((o: any) => String(o.date ?? o.createdAt).slice(0, 10) === date);
  const methods = ['cash', 'card', 'bank', 'wallet'].map((method) => {
    const rows = payments.filter((p: any) => p.method === method);
    const net = (list: any[]) => list.reduce((a, p) => a + (p.kind === 'refund' ? -1 : 1) * (p.amountMinor || 0), 0);
    return {
      method,
      totalMinor: net(rows),
      // Legacy seeded payments (no shift/kind/date) were journalled by the
      // seed and are never posted again; keep "not yet posted" honest.
      unpostedMinor: net(rows.filter((p: any) => !p.dayEndPostingId && !(!p.shiftId && !p.kind && !p.date))),
      count: rows.length,
    };
  });
  const lines = store.all('posOrderLines', ctx.tenantId)
    .filter((l: any) => orders.some((o: any) => o.id === l.posOrderId && o.status === 'paid'));
  const best = new Map<string, { name: string; qty: number; totalMinor: number }>();
  for (const l of lines) {
    const b = best.get(l.productId) ?? { name: l.name ?? l.description ?? 'Item', qty: 0, totalMinor: 0 };
    b.qty += l.qty || 0; b.totalMinor += l.totalMinor ?? l.lineTotalMinor ?? 0;
    best.set(l.productId, b);
  }
  const shifts = store.all('shifts', ctx.tenantId)
    .filter((sh: any) => String(sh.date ?? sh.openedAt).slice(0, 10) === date);
  const journalNumberOf = new Map(store.all('journalEntries', ctx.tenantId).map((j: any) => [j.id, j.number]));
  const postings = store.all('dayEndPostings', ctx.tenantId)
    .filter((p: any) => (p.date ?? p.postingDate) === date)
    .sort((a: any, b: any) => String(a.createdAt).localeCompare(String(b.createdAt)))
    .map((p: any) => ({
      ...p,
      journalNumber: p.journalNumber ?? journalNumberOf.get(p.journalEntryId) ?? '—',
      method: p.method ?? 'all',
      amountMinor: p.amountMinor ?? p.totalMinor ?? 0,
      cogsMinor: p.cogsMinor ?? 0,
    }));

  return (
    <DayEndClient
      tenantSlug={tenant}
      currency={s.tenant.currency || 'PKR'}
      date={date}
      methods={methods}
      salesMinor={orders.filter((o: any) => o.status === 'paid').reduce((a: number, o: any) => a + (o.totalMinor || 0), 0)}
      transactions={orders.length}
      paidTransactions={orders.filter((o: any) => o.status === 'paid').length}
      refunds={orders.filter((o: any) => o.status === 'refunded').length}
      refundMinor={orders.filter((o: any) => o.status === 'refunded').reduce((a: number, o: any) => a + (o.totalMinor || 0), 0)}
      varianceMinor={shifts.reduce((a: number, sh: any) => a + (sh.varianceMinor || 0), 0)}
      openShifts={store.all('shifts', ctx.tenantId).filter((sh: any) => sh.status === 'open').length}
      bestSellers={[...best.values()].sort((a, b) => b.totalMinor - a.totalMinor).slice(0, 6)}
      postings={postings}
    />
  );
}
