import { can } from '@tectonic/core';
import { trialBalance } from '@tectonic/core/posting';
import '../../finance/finance.css';
import AccountsClient, { type AccountRow } from '../_components/accounts-client';
import { FinanceGate, FinanceHead, StatePanel, canViewFinance, financeSession } from '../_components/server';

export const dynamic = 'force-dynamic';

export default async function AccountsPage({
  params, searchParams,
}: {
  params: Promise<{ tenant: string }>;
  searchParams: Promise<{ state?: string; new?: string }>;
}) {
  const { tenant } = await params;
  const { state, new: isNew } = await searchParams;
  const session = await financeSession(tenant);
  if (!session || !canViewFinance(session)) return <FinanceGate tenant={tenant} session={session} />;

  const { store, ctx } = session;
  const tb = trialBalance(store, ctx.tenantId);
  const balanceById = new Map(tb.rows.map((r) => [r.accountId, r]));
  const accounts: AccountRow[] = [...store.all('accounts', ctx.tenantId)]
    .sort((a: any, b: any) => String(a.code).localeCompare(String(b.code)))
    .map((a: any) => {
      const row = balanceById.get(a.id);
      return {
        id: a.id, code: String(a.code), name: a.name, type: a.type,
        subtype: a.subtype ?? null, parentCode: a.parentCode ?? null,
        currency: a.currency || 'PKR', isPostable: a.isPostable !== false,
        isActive: a.isActive !== false,
        balanceMinor: row?.balanceMinor ?? 0,
        hasPostings: !!row && (row.debitMinor > 0 || row.creditMinor > 0),
      };
    });
  const canCreate = can(ctx, 'finance.account', 'create');
  const canEdit = can(ctx, 'finance.account', 'edit');

  return (
    <main className="fin-page">
      <FinanceHead tenant={tenant} active="/accounts" eyebrow="Finance" title="Chart of accounts"
        sub="Assets, liabilities, equity, income and expenses. Balances are debit-positive from posted entries." />
      {state === 'loading' || state === 'error' || state === 'empty' ? (
        <StatePanel state={state}
          emptyTitle="Start your chart of accounts"
          emptyBody="Create your first accounts — cash, bank, receivables, payables. You can rename, add and archive accounts; once an account has postings its code, type and currency lock."
          retryHref={`/${tenant}/finance/accounts`}
          actions={canCreate ? [{ href: `/${tenant}/finance/accounts?new=1`, label: 'Create first account', primary: true }] : undefined} />
      ) : (
        <AccountsClient accounts={accounts} canCreate={canCreate} canEdit={canEdit} openNew={isNew === '1'} />
      )}
    </main>
  );
}
