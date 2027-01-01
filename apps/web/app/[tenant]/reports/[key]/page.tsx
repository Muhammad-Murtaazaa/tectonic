import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { AppError, can } from '@tectonic/core';
import { REPORT_CATALOGUE, getReport } from '@tectonic/core/services/reports.actions';
import { requireSession } from '../../../../lib/session';
import ExportButtons from '../ExportButtons';
import { CheckBanner, ReportTable, ReportsNav, SummaryKpis } from '../_shared';
import '../reports.css';

export const dynamic = 'force-dynamic';

const PERIOD_KEYS = new Set(['pnl', 'sales-by-product', 'sales-by-customer']);
const ASOF_KEYS = new Set(['balance-sheet', 'trial-balance', 'ar-ageing', 'ap-ageing']);

export default async function ReportPage({ params, searchParams }: {
  params: Promise<{ tenant: string; key: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { tenant, key } = await params;
  const sp = await searchParams;
  if (!REPORT_CATALOGUE.some((c) => c.key === key)) notFound();
  const s = await requireSession(tenant);
  if (!s) redirect('/sign-in');
  const first = (v: any) => (Array.isArray(v) ? v[0] : v);
  const from = first(sp.from), to = first(sp.to), asOf = first(sp.asOf);
  let report;
  try {
    report = getReport(s.store, s.ctx, { key, from, to, asOf });
  } catch (e) {
    if (e instanceof AppError && e.code === 'FORBIDDEN') {
      return <main className="rpt"><h1>Reports</h1><p className="sub">{e.message}</p></main>;
    }
    if (e instanceof AppError && e.code === 'VALIDATION') {
      // A bad period in the URL is a form error, not a 500.
      const title = REPORT_CATALOGUE.find((c) => c.key === key)?.title || 'Report';
      return (
        <main className="rpt">
          <p className="note rpt-no-print"><Link href={`/${tenant}/reports`} aria-label="Back to reports"><span aria-hidden="true">← </span>Reports</Link></p>
          <h1>{title}</h1>
          <ReportsNav tenant={tenant} current={key} />
          <div className="alert bad" role="alert">{e.message}</div>
          <form className="toolbar rpt-no-print" method="get" aria-label="Report period">
            {PERIOD_KEYS.has(key) && (<>
              <label className="field">From<input type="date" name="from" defaultValue={from || ''} /></label>
              <label className="field">To<input type="date" name="to" defaultValue={to || ''} /></label>
            </>)}
            {ASOF_KEYS.has(key) && (
              <label className="field">As of<input type="date" name="asOf" defaultValue={asOf || ''} /></label>
            )}
            <button className="btn" type="submit">Apply period</button>
          </form>
        </main>
      );
    }
    throw e;
  }
  const apiQuery = new URLSearchParams(
    Object.entries({ from, to, asOf }).filter(([, v]) => v) as [string, string][],
  ).toString();
  return (
    <main className="rpt">
      <p className="note rpt-no-print"><Link href={`/${tenant}/reports`} aria-label="Back to reports"><span aria-hidden="true">← </span>Reports</Link></p>
      <h1>{report.title}</h1>
      <p className="sub">{s.tenant.name} · {report.subtitle} · {report.currency}</p>
      <ReportsNav tenant={tenant} current={key} />
      <form className="toolbar rpt-no-print" method="get" aria-label="Report period and export">
        {PERIOD_KEYS.has(key) && (<>
          <label className="field">From<input type="date" name="from" defaultValue={String(report.params.from || '')} /></label>
          <label className="field">To<input type="date" name="to" defaultValue={String(report.params.to || '')} /></label>
        </>)}
        {ASOF_KEYS.has(key) && (
          <label className="field">As of<input type="date" name="asOf" defaultValue={String(report.params.asOf || '')} /></label>
        )}
        {(PERIOD_KEYS.has(key) || ASOF_KEYS.has(key)) && <button className="btn" type="submit">Apply period</button>}
        <ExportButtons report={report} apiQuery={apiQuery} />
        {can(s.ctx, 'reports', 'create') && (
          <Link className="btn" href={`/${tenant}/reports/scheduled?reportKey=${key}`}>Schedule</Link>
        )}
      </form>
      <CheckBanner report={report} />
      <SummaryKpis report={report} />
      <ReportTable report={report} />
      {report.notes.map((n) => <p className="note" key={n}>{n}</p>)}
      <p className="note">Generated {new Date(report.generatedAt).toLocaleString('en-PK')} · Print / save PDF uses your browser print dialog with a print stylesheet.</p>
    </main>
  );
}
