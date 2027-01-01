import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { can } from '@tectonic/core';
import { fmtMoney } from '@tectonic/core';
import { dashboardMetrics, getReport } from '@tectonic/core/services/reports.actions';
import { requireSession } from '../../../../../lib/session';
import ExportButtons from '../../ExportButtons';
import { ReportsNav } from '../../_shared';
import '../../reports.css';

export const dynamic = 'force-dynamic';

export default async function DashboardPage({ params }: { params: Promise<{ tenant: string; id: string }> }) {
  const { tenant, id } = await params;
  if (id !== 'main') notFound(); // the only dashboard that exists; builder reports are scheduled, not saved as dashboards
  const s = await requireSession(tenant);
  if (!s) redirect('/sign-in');
  if (!can(s.ctx, 'reports', 'view')) return <main className="rpt"><h1>Reports</h1><p className="sub">You don't have access to reports. Ask the owner for access.</p></main>;
  const m = dashboardMetrics(s.store, s.ctx.tenantId);
  const money = (v: number) => fmtMoney(v, m.currency);
  const cards: { label: string; value: string; caption: string; tone?: string; href?: string }[] = [
    { label: 'Revenue · this month', value: money(m.revenueMonthMinor), caption: 'Income accounts, posted lines', href: `/${tenant}/reports/pnl` },
    { label: 'Net profit · this month', value: money(m.netMonthMinor), caption: `Expenses ${money(m.expenseMonthMinor)}`, tone: m.netMonthMinor >= 0 ? 'positive' : 'danger', href: `/${tenant}/reports/pnl` },
    { label: 'Cash and bank', value: money(m.cashBankMinor), caption: 'Cash + bank account balances', href: `/${tenant}/reports/balance-sheet` },
    { label: 'Sales today', value: money(m.salesTodayMinor), caption: 'Invoices + POS orders dated today', href: `/${tenant}/reports/sales-by-customer` },
    { label: 'Receivables outstanding', value: money(m.arOutstandingMinor), caption: `${money(m.arOverdueMinor)} overdue · ${m.overdueInvoices} overdue invoice${m.overdueInvoices === 1 ? '' : 's'}`, tone: m.arOverdueMinor > 0 ? 'warning' : 'positive', href: `/${tenant}/reports/ar-ageing` },
    { label: 'Payables outstanding', value: money(m.apOutstandingMinor), caption: 'Open supplier bills', href: `/${tenant}/reports/ap-ageing` },
    { label: 'Stock value', value: money(m.stockValueMinor), caption: 'On hand x moving-average cost', href: `/${tenant}/reports/stock-valuation` },
    { label: 'Balance sheet', value: m.balanced ? 'Balanced' : 'Out of balance', caption: `Assets ${money(m.assetsMinor)} · Liabilities ${money(m.liabilitiesMinor)}`, tone: m.balanced ? 'positive' : 'danger', href: `/${tenant}/reports/balance-sheet` },
  ];
  const report = getReport(s.store, s.ctx, { key: 'dashboard' });
  const title = 'Management dashboard';
  return (
    <main className="rpt">
      <h1>{title}</h1>
      <p className="sub">{s.tenant.name} · live KPIs as of {m.asOf} · {m.currency}</p>
      <ReportsNav tenant={tenant} current="dashboards/main" />
      <div className="toolbar rpt-no-print">
        <ExportButtons report={report} />
        <Link className="btn" href={`/${tenant}/reports/builder`}>Build a report tile</Link>
        <Link className="btn" href={`/${tenant}/reports/ask`}>Ask a question</Link>
      </div>
      <h2 className="rpt-sr-only">Key figures</h2>
      <div className="rpt-kpis">
        {cards.map((c) => (
          <div className="rpt-kpi" key={c.label}>
            <div className="label">{c.label}</div>
            <div className={`value ${c.tone || ''}`}>{c.value}</div>
            <p className="note" style={{ margin: '6px 0 0' }}>{c.caption}</p>
            {c.href && <p className="note rpt-no-print" style={{ margin: '4px 0 0' }}><Link href={c.href} aria-label={`Open the report behind ${c.label}`}>Open report <span aria-hidden="true">→</span></Link></p>}
          </div>
        ))}
      </div>
      <p className="note">Every card is computed from the same posted journal lines and open documents as the catalogue reports, so the dashboard and the reports always agree. Custom tile layout editing is not in this build; use the builder to create a report and schedule it.</p>
    </main>
  );
}
