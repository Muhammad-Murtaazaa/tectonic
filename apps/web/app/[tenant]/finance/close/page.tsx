import { can } from '@tectonic/core';
import '../../finance/finance.css';
import CloseClient, { type ClosePeriod, type CloseTaskRow } from '../_components/close-client';
import { FinanceGate, FinanceHead, StatePanel, canViewFinance, financeSession } from '../_components/server';

export const dynamic = 'force-dynamic';

export default async function ClosePage({
  params, searchParams,
}: {
  params: Promise<{ tenant: string }>;
  searchParams: Promise<{ state?: string }>;
}) {
  const { tenant } = await params;
  const { state } = await searchParams;
  const session = await financeSession(tenant);
  if (!session || !canViewFinance(session)) return <FinanceGate tenant={tenant} session={session} />;

  const { store, ctx } = session;
  const periods: ClosePeriod[] = [...store.all('fiscalPeriods', ctx.tenantId)]
    .sort((a: any, b: any) => String(a.startsOn).localeCompare(String(b.startsOn)))
    .map((p: any) => ({
      id: p.id, year: p.year, period: p.period,
      startsOn: String(p.startsOn).slice(0, 10), endsOn: String(p.endsOn).slice(0, 10),
      status: p.status || 'open',
    }));
  const userName = new Map(store.data.users.map((u: any) => [u.id, u.name]));
  const tasks: CloseTaskRow[] = store.all('closeTasks', ctx.tenantId).map((t: any) => ({
    id: t.id,
    periodId: t.periodId,
    title: t.title ?? t.name ?? 'Close task',
    category: t.category ?? t.group ?? '',
    // Seed tasks use status 'open' and dueOn; normalise to the UI vocabulary.
    status: t.done === true || ['completed', 'complete', 'done'].includes(t.status) ? 'done'
      : ['open', 'todo', undefined, null].includes(t.status) ? 'pending' : t.status,
    ownerName: t.ownerName ?? t.assigneeName ?? userName.get(t.ownerId ?? t.assigneeId) ?? '',
    dueDate: (t.dueDate ?? t.dueOn) ? String(t.dueDate ?? t.dueOn).slice(0, 10) : null,
    amountMinor: typeof t.amountMinor === 'number' ? t.amountMinor : null,
    required: t.required !== false,
  }));
  const unpostedByPeriod: Record<string, number> = {};
  for (const p of periods) {
    unpostedByPeriod[p.id] = store.all('journalEntries', ctx.tenantId).filter((e: any) =>
      ['draft', 'pending_approval', 'approved'].includes(e.status) &&
      (e.periodId === p.id || (String(e.date).slice(0, 10) >= p.startsOn && String(e.date).slice(0, 10) <= p.endsOn))).length;
  }

  return (
    <main className="fin-page">
      <FinanceHead tenant={tenant} active="/close" eyebrow="Finance" title="Period close"
        sub="Work the checklist, post or clear every draft, then lock the period. Locked periods refuse new postings." />
      {state === 'loading' || state === 'error' || state === 'empty' ? (
        <StatePanel state={state}
          emptyTitle="No close checklist yet"
          emptyBody="A checklist turns month-end into tasks with owners and due dates. Locking the period stays manual until every required task is done."
          retryHref={`/${tenant}/finance/close`} />
      ) : (
        <CloseClient
          tenant={tenant}
          periods={periods}
          tasks={tasks}
          unpostedByPeriod={unpostedByPeriod}
          canEdit={can(ctx, 'finance.close', 'edit')}
          canLock={can(ctx, 'finance.close', 'approve')}
        />
      )}
    </main>
  );
}
