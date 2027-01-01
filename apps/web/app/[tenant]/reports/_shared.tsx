import Link from 'next/link';
import { fmtMoney } from '@tectonic/core/money';
import type { Report } from '@tectonic/core/services/reports.actions';

export const NAV = [
  ['Catalogue', ''], ['Profit and loss', 'pnl'], ['Balance sheet', 'balance-sheet'],
  ['Stock valuation', 'stock-valuation'], ['Receivables', 'ar-ageing'], ['Payables', 'ap-ageing'],
  ['Ask a question', 'ask'], ['Builder', 'builder'], ['Scheduled', 'scheduled'],
  ['Dashboard', 'dashboards/main'], ['Import', 'import'],
] as const;

export function ReportsNav({ tenant, current }: { tenant: string; current: string }) {
  return (
    <nav className="rpt-nav rpt-no-print" aria-label="Reports">
      {NAV.map(([label, slug]) => (
        <Link key={slug || 'home'} href={`/${tenant}/reports${slug ? `/${slug}` : ''}`}
          aria-current={current === slug ? 'page' : undefined}>{label}</Link>
      ))}
    </nav>
  );
}

export function fmtCell(v: any, format?: string, currency = 'PKR'): string {
  if (v === null || v === undefined || v === '') return '—';
  if ((format === 'money' || format === 'qty' || format === 'number') && !Number.isFinite(Number(v))) return '—';
  if (format === 'money') return fmtMoney(Number(v), currency);
  if (format === 'qty' || format === 'number') return Number(v).toLocaleString('en-PK', { maximumFractionDigits: 4 });
  return String(v);
}

export function SummaryKpis({ report }: { report: Report }) {
  if (!report.summary.length) return null;
  return (
    <dl className="rpt-kpis" aria-label={`${report.title} summary`}>
      {report.summary.map((s) => (
        <div className="rpt-kpi" key={s.label}>
          <dt className="label">{s.label}</dt>
          <dd className={`value ${s.tone || ''}`}>
            {s.valueMinor !== undefined ? fmtMoney(s.valueMinor, report.currency) : s.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function ReportTable({ report }: { report: Report }) {
  let lastGroup = '';
  return (
    <div className="rpt-table-wrap" role="region" aria-label={`${report.title} table`} tabIndex={0}>
      <table>
        <caption className="rpt-sr-only">{report.title}</caption>
        <thead><tr>{report.columns.map((c) => (
          <th key={c.key} scope="col" className={c.align === 'right' ? 'num' : ''}>{c.label}</th>))}</tr></thead>
        <tbody>
          {report.rows.length === 0 && (
            <tr><td colSpan={report.columns.length}>Nothing to show yet for this period.</td></tr>)}
          {report.rows.map((row, i) => {
            const groupRow = row._group && row._group !== lastGroup
              ? <tr key={`g-${i}`} className="group"><th scope="rowgroup" colSpan={report.columns.length}>{row._group}</th></tr> : null;
            if (row._group) lastGroup = row._group;
            return [groupRow, (
              <tr key={i} className={row._strong ? 'strong' : ''}>
                {report.columns.map((c, ci) => ci === 0 ? (
                  <th key={c.key} scope="row" className={c.align === 'right' ? 'num' : ''}>{fmtCell(row[c.key], c.format, report.currency)}</th>
                ) : (
                  <td key={c.key} className={c.align === 'right' ? 'num' : ''}>{fmtCell(row[c.key], c.format, report.currency)}</td>
                ))}
              </tr>
            )];
          })}
        </tbody>
      </table>
    </div>
  );
}

export function CheckBanner({ report }: { report: Report }) {
  if (!report.check) return null;
  return (
    <div className={`alert ${report.check.ok ? 'ok' : 'bad'}`} role={report.check.ok ? 'status' : 'alert'}>
      {report.check.ok
        ? `Check passes: ${report.check.label}.`
        : `Check fails: ${report.check.label} is out by ${fmtMoney(Math.abs(report.check.differenceMinor), report.currency)}.`}
    </div>
  );
}
