import { can } from '@tectonic/core';
import '../../finance/finance.css';
import JournalsClient, { type AccountOption, type JournalRow } from '../_components/journals-client';
import { FinanceGate, FinanceHead, StatePanel, canViewFinance, financeSession } from '../_components/server';

export const dynamic = 'force-dynamic';

export default async function JournalsPage({
  params, searchParams,
}: {
  params: Promise<{ tenant: string }>;
  searchParams: Promise<{ state?: string; new?: string; entry?: string }>;
}) {
  const { tenant } = await params;
  const { state, new: isNew, entry: entryId } = await searchParams;
  const session = await financeSession(tenant);
  if (!session || !canViewFinance(session)) return <FinanceGate tenant={tenant} session={session} />;

  const { store, ctx } = session;
  const userName = new Map(store.data.users.map((u: any) => [u.id, u.name]));
  const linesByEntry = new Map<string, any[]>();
  for (const l of store.all('journalLines', ctx.tenantId)) {
    const arr = linesByEntry.get(l.entryId) ?? [];
    arr.push(l);
    linesByEntry.set(l.entryId, arr);
  }
  const entries: JournalRow[] = [...store.all('journalEntries', ctx.tenantId)]
    .sort((a: any, b: any) => String(b.date).localeCompare(String(a.date)) || String(b.createdAt).localeCompare(String(a.createdAt)))
    .map((e: any) => ({
      id: e.id, number: e.number, date: String(e.date).slice(0, 10), journal: e.journal || 'GJ',
      memo: e.memo || '', reference: e.reference || '', status: e.status,
      totalMinor: e.totalMinor ?? e.totalDebitMinor ?? e.debitMinor ??
        (linesByEntry.get(e.id) ?? []).reduce((a: number, l: any) => a + (l.debitMinor || 0), 0),
      sourceType: e.sourceType ?? null,
      createdByName: userName.get(e.createdBy) ?? '',
      lines: (linesByEntry.get(e.id) ?? [])
        .sort((a: any, b: any) => (a.lineNo || 0) - (b.lineNo || 0))
        .map((l: any) => ({
          id: l.id, accountId: l.accountId, accountCode: String(l.accountCode ?? ''),
          debitMinor: l.debitMinor || 0, creditMinor: l.creditMinor || 0, description: l.description || '',
        })),
    }));
  const accounts: AccountOption[] = store.all('accounts', ctx.tenantId)
    .sort((a: any, b: any) => String(a.code).localeCompare(String(b.code)))
    .map((a: any) => ({
      id: a.id, code: String(a.code), name: a.name, type: a.type,
      isActive: a.isActive !== false, isPostable: a.isPostable !== false,
    }));

  return (
    <main className="fin-page">
      <FinanceHead tenant={tenant} active="/journals" eyebrow="Finance" title="Journal entries"
        sub="Draft, submit for approval, approve, then post. Posted entries are immutable — corrections are reversing entries." />
      {state === 'loading' || state === 'error' || state === 'empty' ? (
        <StatePanel state={state}
          emptyTitle="No journal entries yet"
          emptyBody="Your first entry — opening balances, rent, a sale — will appear here once you draft or post it."
          retryHref={`/${tenant}/finance/journals`}
          actions={can(ctx, 'finance.journal', 'create') || can(ctx, 'finance.journal', 'edit')
            ? [{ href: `/${tenant}/finance/journals?new=1`, label: 'New journal entry', primary: true }] : undefined} />
      ) : (
        <JournalsClient
          tenant={tenant}
          entries={entries}
          accounts={accounts}
          canCreate={can(ctx, 'finance.journal', 'create')}
          canEdit={can(ctx, 'finance.journal', 'edit')}
          canApprove={can(ctx, 'finance.journal', 'approve')}
          openNew={isNew === '1'}
          openEntryId={entryId}
        />
      )}
    </main>
  );
}
