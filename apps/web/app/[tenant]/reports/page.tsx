import { redirect } from 'next/navigation';
import { can, fmtMoney } from '@tectonic/core';
import { REPORT_CATALOGUE, dashboardMetrics } from '@tectonic/core/services/reports.actions';
import { requireSession } from '../../../lib/session';
import CatalogueClient from './CatalogueClient';
import { ReportsNav } from './_shared';
import './reports.css';

export const dynamic = 'force-dynamic';

export default async function ReportsCataloguePage({ params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params;
  const s = await requireSession(tenant);
  if (!s) redirect('/sign-in');
  if (!can(s.ctx, 'reports', 'view')) return <main className="rpt"><h1>Reports</h1><p className="sub">You don't have access to reports. Ask the owner for access.</p></main>;
  const m = dashboardMetrics(s.store, s.ctx.tenantId);
  const kpis: [string, string][] = [
    ['Revenue this month', fmtMoney(m.revenueMonthMinor, m.currency)],
    ['Net this month', fmtMoney(m.netMonthMinor, m.currency)],
    ['Cash and bank', fmtMoney(m.cashBankMinor, m.currency)],
    ['Overdue receivables', fmtMoney(m.arOverdueMinor, m.currency)],
  ];
  return (
    <main className="rpt">
      <h1>Reports</h1>
      <p className="sub">{REPORT_CATALOGUE.length} ready-made reports for {s.tenant.name} · all numbers live from your posted records</p>
      <ReportsNav tenant={tenant} current="" />
      <h2 className="rpt-sr-only">This month at a glance</h2>
      <dl className="rpt-kpis">
        {kpis.map(([label, value]) => (
          <div className="rpt-kpi" key={label}><dt className="label">{label}</dt><dd className="value">{value}</dd></div>
        ))}
      </dl>
      <CatalogueClient tenant={tenant} items={[...REPORT_CATALOGUE]}
        canImport={can(s.ctx, 'inventory', 'create') || can(s.ctx, 'inventory.product', 'create')} />
    </main>
  );
}
