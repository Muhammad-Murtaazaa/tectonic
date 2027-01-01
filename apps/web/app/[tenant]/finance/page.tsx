import Link from 'next/link';
import { ArrowDownCircle, ArrowUpCircle, Landmark, Plus, Sparkles, TrendingUp, Wallet } from 'lucide-react';
import { can, fmtPKR } from '@tectonic/core';
import { trialBalance } from '@tectonic/core/posting';
import '../finance/finance.css';
import { Chip, FinanceGate, FinanceHead, StatePanel, canViewFinance, financeSession } from './_components/server';
import { fmtDate } from './_components/format';

export const dynamic = 'force-dynamic';

export default async function FinanceDashboard({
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
  const tid = ctx.tenantId;
  const tb = trialBalance(store, tid);
  const bySubtype = (subs: string[]) =>
    tb.rows.filter((r) => subs.includes(r.subtype ?? '')).reduce((a, r) => a + r.balanceMinor, 0);
  const cashMinor = bySubtype(['cash', 'bank']);
  const arMinor = bySubtype(['ar']);
  const apMinor = -bySubtype(['ap']);
  const revenueMinor = -tb.rows.filter((r) => r.type === 'income').reduce((a, r) => a + r.balanceMinor, 0);
  const expenseMinor = tb.rows.filter((r) => r.type === 'expense').reduce((a, r) => a + r.balanceMinor, 0);
  const netMinor = revenueMinor - expenseMinor;

  const entryTotal = (e: any) => e.totalMinor ?? e.totalDebitMinor ?? e.debitMinor ?? 0;
  const entries = [...store.all('journalEntries', tid)].sort((a: any, b: any) =>
    String(b.date).localeCompare(String(a.date)) || String(b.createdAt).localeCompare(String(a.createdAt)));
  const drafts = entries.filter((e: any) => e.status === 'draft');
  const pending = entries.filter((e: any) => e.status === 'pending_approval');
  const posted = entries.filter((e: any) => e.status === 'posted' || e.status === 'reversed');
  const today = new Date().toISOString().slice(0, 10);
  const overdue = store.all('invoices', tid).filter((i: any) =>
    !['paid', 'void', 'cancelled'].includes(i.status) && i.dueDate && String(i.dueDate).slice(0, 10) < today &&
    (i.totalMinor || 0) > (i.paidMinor || 0));
  const overdueMinor = overdue.reduce((a: number, i: any) => a + ((i.totalMinor || 0) - (i.paidMinor || 0)), 0);
  const period = store.all('fiscalPeriods', tid).find((p: any) =>
    String(p.startsOn).slice(0, 10) <= today && today <= String(p.endsOn).slice(0, 10));
  const closeTasks = period ? store.find('closeTasks', tid, (t: any) => t.periodId === period.id) : [];
  const closeDone = closeTasks.filter((t: any) => t.status === 'done' || t.done === true).length;

  // P&L trend: last 6 calendar months from posted lines.
  const accountType = new Map(store.all('accounts', tid).map((a: any) => [a.id, a.type]));
  const entryById = new Map(entries.map((e: any) => [e.id, e]));
  const months: { key: string; label: string; revenue: number; expense: number }[] = [];
  const now = new Date();
  for (let i = 5; i >= 0; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    months.push({
      key: d.toISOString().slice(0, 7),
      label: d.toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' }),
      revenue: 0, expense: 0,
    });
  }
  for (const line of store.all('journalLines', tid)) {
    const e = entryById.get(line.entryId);
    if (!e || !['posted', 'reversed'].includes(e.status)) continue;
    const m = months.find((x) => x.key === String(e.date).slice(0, 7));
    if (!m) continue;
    const type = accountType.get(line.accountId);
    if (type === 'income') m.revenue += (line.creditMinor || 0) - (line.debitMinor || 0);
    if (type === 'expense') m.expense += (line.debitMinor || 0) - (line.creditMinor || 0);
  }
  const chartMax = Math.max(1, ...months.flatMap((m) => [Math.abs(m.revenue), Math.abs(m.expense)]));
  const W = 640, H = 190, base = 160, groupW = W / months.length, barW = 26;

  const briefingParts: string[] = [];
  briefingParts.push(`I checked your ledger: cash and bank stand at ${fmtPKR(cashMinor)}, customers owe you ${fmtPKR(arMinor)}, and you owe suppliers ${fmtPKR(apMinor)}.`);
  if (pending.length) briefingParts.push(`${pending.length} journal ${pending.length === 1 ? 'entry is' : 'entries are'} waiting for approval (${fmtPKR(pending.reduce((a: number, e: any) => a + entryTotal(e), 0))} in total).`);
  if (drafts.length) briefingParts.push(`${drafts.length} draft ${drafts.length === 1 ? 'entry is' : 'entries are'} still unposted.`);
  if (overdue.length) briefingParts.push(`${overdue.length} invoice${overdue.length === 1 ? ' is' : 's are'} overdue, worth ${fmtPKR(overdueMinor)}.`);
  if (period && closeTasks.length) briefingParts.push(`Period close is ${closeDone} of ${closeTasks.length} tasks done.`);
  if (!pending.length && !drafts.length && !overdue.length) briefingParts.push('Nothing needs your attention right now.');

  return (
    <main className="fin-page">
      <FinanceHead tenant={tenant} active="" eyebrow="Finance" title="Finance overview"
        sub={`${session.tenant.name} · cash, receivables, payables and profit from your posted ledger.`}>
        {can(ctx, 'finance.journal', 'create') || can(ctx, 'finance.journal', 'edit') ? (
          <Link className="fin-btn fin-btn-primary" href={`/${tenant}/finance/journals?new=1`}>
            <Plus size={16} strokeWidth={1.5} aria-hidden /> New journal entry
          </Link>
        ) : null}
      </FinanceHead>

      {state === 'loading' || state === 'error' ? (
        <StatePanel state={state} emptyTitle="" emptyBody="" retryHref={`/${tenant}/finance`} />
      ) : state === 'empty' || entries.length === 0 ? (
        <StatePanel state="empty"
          emptyTitle="Your ledger has no entries yet"
          emptyBody="Figures and charts fill in as soon as the first entries post. Start with the chart of accounts, then post your opening entry."
          retryHref={`/${tenant}/finance`}
          actions={[
            { href: `/${tenant}/finance/accounts`, label: 'Open chart of accounts', primary: true },
            ...(can(ctx, 'finance.journal', 'create') || can(ctx, 'finance.journal', 'edit')
              ? [{ href: `/${tenant}/finance/journals?new=1`, label: 'New journal entry' }] : []),
          ]} />
      ) : (
        <>
          <section className="fin-grid" aria-label="Key figures">
            <div className="fin-card">
              <p className="fin-kpi-label"><Wallet size={14} strokeWidth={1.5} aria-hidden /> Cash &amp; bank</p>
              <p className="fin-kpi">{fmtPKR(cashMinor)}</p>
              <p className="fin-kpi-note">Cash in hand plus bank balances</p>
            </div>
            <div className="fin-card">
              <p className="fin-kpi-label"><ArrowDownCircle size={14} strokeWidth={1.5} aria-hidden /> Receivables</p>
              <p className="fin-kpi">{fmtPKR(arMinor)}</p>
              <p className="fin-kpi-note">{overdue.length ? `${overdue.length} overdue · ${fmtPKR(overdueMinor)}` : 'Nothing overdue'}</p>
            </div>
            <div className="fin-card">
              <p className="fin-kpi-label"><ArrowUpCircle size={14} strokeWidth={1.5} aria-hidden /> Payables</p>
              <p className="fin-kpi">{fmtPKR(apMinor)}</p>
              <p className="fin-kpi-note">Owed to suppliers</p>
            </div>
            <div className="fin-card">
              <p className="fin-kpi-label"><TrendingUp size={14} strokeWidth={1.5} aria-hidden /> Net profit (all time)</p>
              <p className={`fin-kpi ${netMinor >= 0 ? 'fin-pos' : 'fin-neg'}`}>{fmtPKR(netMinor)}</p>
              <p className="fin-kpi-note">Revenue {fmtPKR(revenueMinor)} · expenses {fmtPKR(expenseMinor)}</p>
            </div>
          </section>

          <section className="fin-grid2">
            <div className="fin-card">
              <h2>Profit &amp; loss trend</h2>
              <p className="fin-hint">Revenue vs expenses, last 6 months, posted entries only.</p>
              <svg className="fin-chart" viewBox={`0 0 ${W} ${H}`} role="img"
                aria-label={months.map((m) => `${m.label}: revenue ${fmtPKR(m.revenue)}, expenses ${fmtPKR(m.expense)}`).join('; ')}>
                <line x1="0" y1={base} x2={W} y2={base} style={{ stroke: 'var(--chart-axis)' }} strokeWidth="1" />
                {months.map((m, i) => {
                  const x = i * groupW + groupW / 2;
                  const rh = Math.max(2, (Math.abs(m.revenue) / chartMax) * 130);
                  const eh = Math.max(2, (Math.abs(m.expense) / chartMax) * 130);
                  return (
                    <g key={m.key}>
                      <rect x={x - barW - 3} y={base - rh} width={barW} height={rh} rx="4" style={{ fill: 'var(--chart-1)' }} />
                      <rect x={x + 3} y={base - eh} width={barW} height={eh} rx="4" style={{ fill: 'var(--chart-2)' }} />
                      <text x={x} y={base + 20} textAnchor="middle" fontSize="12" style={{ fill: 'var(--ink-muted)' }}>{m.label}</text>
                    </g>
                  );
                })}
              </svg>
              <div className="fin-legend">
                <span><i aria-hidden style={{ background: 'var(--chart-1)' }} />Revenue</span>
                <span><i aria-hidden style={{ background: 'var(--chart-2)' }} />Expenses</span>
              </div>
              <table className="fin-sr-only">
                <caption>Profit and loss by month, last 6 months</caption>
                <thead><tr><th scope="col">Month</th><th scope="col">Revenue</th><th scope="col">Expenses</th></tr></thead>
                <tbody>
                  {months.map((m) => (
                    <tr key={m.key}><th scope="row">{m.label}</th><td>{fmtPKR(m.revenue)}</td><td>{fmtPKR(m.expense)}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="fin-card">
              <div className="fin-brief">
                <span className="fin-ic"><Sparkles size={20} strokeWidth={1.5} aria-hidden /></span>
                <div>
                  <h2>Agent briefing</h2>
                  <p className="fin-hint">{briefingParts.join(' ')}</p>
                </div>
              </div>
              <ul className="fin-attn">
                <li><Link href={`/${tenant}/finance/journals`} aria-label={`Pending approval, ${pending.length} entries`}>Pending approval</Link><strong aria-hidden>{pending.length}</strong></li>
                <li><Link href={`/${tenant}/finance/journals`} aria-label={`Draft entries, ${drafts.length}`}>Draft entries</Link><strong aria-hidden>{drafts.length}</strong></li>
                <li><span>Overdue invoices</span><strong>{overdue.length}</strong></li>
                {period ? (
                  <li><Link href={`/${tenant}/finance/close`} aria-label={`Close, ${fmtDate(period.startsOn)} period, ${closeTasks.length ? `${closeDone} of ${closeTasks.length} tasks done` : period.status}`}>Close · {fmtDate(period.startsOn)} period</Link>
                    <strong aria-hidden>{closeTasks.length ? `${closeDone}/${closeTasks.length} done` : period.status}</strong></li>
                ) : null}
              </ul>
            </div>
          </section>

          <section>
            <div className="fin-head" style={{ marginBottom: 12 }}>
              <h2 style={{ margin: 0, fontSize: 16 }}>Recent journal entries</h2>
              <Link className="fin-btn fin-btn-sm" href={`/${tenant}/finance/journals`}>
                <Landmark size={14} strokeWidth={1.5} aria-hidden /> View all
              </Link>
            </div>
            <div className="fin-tablewrap" tabIndex={0} role="region" aria-label="Recent journal entries table">
              <table className="fin-table">
                <thead><tr><th scope="col">Entry</th><th scope="col">Date</th><th scope="col">Memo</th><th scope="col" className="fin-num">Amount</th><th scope="col">Status</th></tr></thead>
                <tbody>
                  {entries.slice(0, 8).map((e: any) => (
                    <tr key={e.id}>
                      <td className="fin-mono"><Link aria-label={`Open journal entry ${e.number}`} href={`/${tenant}/finance/journals?entry=${e.id}`}>{e.number}</Link></td>
                      <td>{fmtDate(e.date)}</td>
                      <td>{e.memo || <span className="fin-muted">—</span>}</td>
                      <td className="fin-num">{fmtPKR(entryTotal(e))}</td>
                      <td><Chip status={e.status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </main>
  );
}
