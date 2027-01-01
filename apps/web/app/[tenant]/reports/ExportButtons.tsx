'use client';
import type { Report } from '@tectonic/core/services/reports.actions';

/** Client-side CSV identical in shape to the API export (money as major units). */
function toCsv(report: Report): string {
  const cell = (v: any) => {
    if (v === null || v === undefined) return '';
    let s = String(v);
    if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`; // spreadsheet formula injection
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [report.columns.map((c) => cell(c.label)).join(',')];
  let lastGroup = '';
  for (const row of report.rows) {
    if (row._group && row._group !== lastGroup) { lastGroup = row._group; lines.push(cell(row._group)); }
    lines.push(report.columns.map((c) => {
      const v = row[c.key];
      if (c.format === 'money' && v !== null && v !== undefined) return (Number(v) / 100).toFixed(2);
      return cell(v);
    }).join(','));
  }
  return lines.join('\n') + '\n';
}

function download(name: string, content: string, mime: string) {
  const url = URL.createObjectURL(new Blob([content], { type: mime }));
  const a = document.createElement('a');
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 4000); // immediate revoke can cancel the download in some browsers
}

export default function ExportButtons({ report, apiQuery }: { report: Report; apiQuery?: string }) {
  const stamp = new Date().toISOString().slice(0, 10);
  return (
    <span className="rpt-no-print export-btns" role="group" aria-label={`Export ${report.title}`}>
      <button type="button" className="btn" aria-label={`Download ${report.title} as CSV`} onClick={() => download(`${report.key}-${stamp}.csv`, toCsv(report), 'text/csv')}>
        Download CSV
      </button>
      <button type="button" className="btn" aria-label={`Download ${report.title} as Excel file with CSV content`}
        title="Excel-compatible file: CSV content with an .xls name and Excel mime type"
        onClick={() => download(`${report.key}-${stamp}.xls`, toCsv(report), 'application/vnd.ms-excel')}>
        Download Excel (.xls, CSV content)
      </button>
      <button type="button" className="btn" aria-label={`Print or save ${report.title} as PDF`} onClick={() => window.print()}>Print / save PDF</button>
      {apiQuery !== undefined && (
        <a className="btn" aria-label={`Download ${report.title} as CSV via the API`} href={`/api/reports/${report.key}?format=csv${apiQuery ? `&${apiQuery}` : ''}`}>
          CSV via API
        </a>
      )}
    </span>
  );
}
