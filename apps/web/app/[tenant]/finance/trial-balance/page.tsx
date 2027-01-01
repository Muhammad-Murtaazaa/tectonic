import { can } from '@tectonic/core';
import { trialBalance } from '@tectonic/core/posting';
import '../../finance/finance.css';
import TrialBalanceClient, { type TbRow } from '../_components/trial-balance-client';
import { FinanceGate, FinanceHead, StatePanel, canViewFinance, financeSession } from '../_components/server';

export const dynamic = 'force-dynamic';

export default async function TrialBalancePage({
  params, searchParams,
}: {
  params: Promise<{ tenant: string }>;
  searchParams: Promise<{ state?: string }>;
}) {
  const { tenant } = await params;
  const { state } = await searchParams;
  const session = await financeSession(tenant);
  if (!session || !canViewFinance(session)) return <FinanceGate tenant={tenant} session={session} />;

  const tb = trialBalance(session.store, session.ctx.tenantId);
  const rows: TbRow[] = tb.rows.map((r) => ({
    accountId: r.accountId, code: String(r.code), name: r.name, type: r.type,
    debitMinor: r.debitMinor, creditMinor: r.creditMinor, balanceMinor: r.balanceMinor,
  }));
  const hasPostings = tb.totalDebitMinor > 0 || tb.totalCreditMinor > 0;

  return (
    <main className="fin-page">
      <FinanceHead tenant={tenant} active="/trial-balance" eyebrow="Finance" title="Trial balance"
        sub="Every account's debits and credits from posted entries. Debits must equal credits; select a row to drill into its ledger." />
      {state === 'loading' || state === 'error' || state === 'empty' || !hasPostings ? (
        <StatePanel state={state === 'loading' || state === 'error' ? state : 'empty'}
          emptyTitle="Nothing posted yet"
          emptyBody="The trial balance appears once the first journal entry posts. Drafts and pending entries do not count."
          retryHref={`/${tenant}/finance/trial-balance`}
          actions={[
            ...(can(session.ctx, 'finance.journal', 'create') || can(session.ctx, 'finance.journal', 'edit')
              ? [{ href: `/${tenant}/finance/journals?new=1`, label: 'New journal entry', primary: true }] : []),
            { href: `/${tenant}/finance/journals`, label: 'View journal entries' }]} />
      ) : (
        <TrialBalanceClient tenant={tenant} rows={rows} totalDebitMinor={tb.totalDebitMinor} totalCreditMinor={tb.totalCreditMinor} />
      )}
    </main>
  );
}
