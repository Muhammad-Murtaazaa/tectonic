'use client';
import { useEffect, useState } from 'react';
import { act } from '../../../../lib/api';
import ExportButtons from '../ExportButtons';
import { ReportTable, SummaryKpis, fmtCell } from '../_shared';

const ENTITIES: Record<string, { label: string; groupBy: string[]; measures: Record<string, string> }> = {
  invoices: { label: 'Sales invoices', groupBy: ['customer', 'status', 'month'], measures: { totalMinor: 'Invoiced', paidMinor: 'Paid', taxMinor: 'Tax', subtotalMinor: 'Subtotal' } },
  products: { label: 'Products', groupBy: ['category', 'baseUom', 'status'], measures: { salePriceMinor: 'Sale price (sum)', costMinor: 'Cost (sum)' } },
  customers: { label: 'Customers', groupBy: ['status'], measures: { creditLimitMinor: 'Credit limit' } },
  supplierBills: { label: 'Supplier bills', groupBy: ['supplier', 'status', 'month'], measures: { totalMinor: 'Billed', paidMinor: 'Paid' } },
  invoiceLines: { label: 'Invoice lines', groupBy: ['product'], measures: { totalMinor: 'Line total', qty: 'Quantity' } },
  posOrders: { label: 'POS orders', groupBy: ['status', 'month'], measures: { totalMinor: 'Order total' } },
};

export default function BuilderClient({ canCreate = true }: { canCreate?: boolean }) {
  const [entity, setEntity] = useState('invoices');
  const [groupBy, setGroupBy] = useState('customer');
  const [fields, setFields] = useState<string[]>(['totalMinor', 'paidMinor']);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [report, setReport] = useState<any>(null);
  // Snapshot of the settings the shown report was built with, so changing a
  // control cannot silently re-label/export the old numbers as the new ones.
  const [builtWith, setBuiltWith] = useState<any>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [saveName, setSaveName] = useState('');
  const [frequency, setFrequency] = useState('weekly');
  const [recipients, setRecipients] = useState('');
  const [saved, setSaved] = useState('');

  const meta = ENTITIES[entity];
  const config = { entity, groupBy, fields, ...(from ? { from } : {}), ...(to ? { to } : {}) };

  async function run() {
    setBusy(true); setError('');
    try {
      const built = { ...config, fields: [...fields] };
      setReport(await act('reports.getReport', { key: 'custom', params: built }));
      setBuiltWith(built);
    }
    catch (e: any) { setError(e?.message || 'Could not build that report'); }
    finally { setBusy(false); }
  }
  useEffect(() => { run(); /* initial preview */ }, []); // eslint-disable-line react-hooks/exhaustive-deps

  function pickEntity(next: string) {
    setEntity(next);
    setGroupBy(ENTITIES[next].groupBy[0]);
    setFields(Object.keys(ENTITIES[next].measures).slice(0, 2));
    setReport(null);
  }
  function toggleField(f: string) {
    setFields((cur) => (cur.includes(f) ? cur.filter((x) => x !== f) : [...cur, f]));
  }
  async function saveScheduled() {
    setBusy(true); setError(''); setSaved('');
    try {
      const rec: any = await act('reports.scheduleReport', {
        reportKey: 'custom', config, name: saveName || `${meta.label} by ${groupBy}`,
        frequency, recipients, format: 'csv',
      });
      setSaved(`Saved “${rec.name}” as a ${rec.frequency} scheduled report. Next run ${new Date(rec.nextRunAt).toLocaleString('en-PK')}. Find it under Scheduled.`);
    } catch (e: any) { setError(e?.message || 'Could not save the schedule'); }
    finally { setBusy(false); }
  }

  const stale = report && builtWith && JSON.stringify(builtWith) !== JSON.stringify(config);
  const chartField = (builtWith?.fields || fields)[0];
  const chartRows = report ? report.rows.filter((r: any) => !r._strong).slice(0, 12) : [];
  const chartMax = Math.max(1, ...chartRows.map((r: any) => Math.abs(Number(r[chartField]) || 0)));

  return (
    <>
      <div className="toolbar rpt-no-print">
        <label className="field">Data
          <select value={entity} onChange={(e) => pickEntity(e.target.value)}>
            {Object.entries(ENTITIES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          </select>
        </label>
        <label className="field">Group by
          <select value={groupBy} onChange={(e) => setGroupBy(e.target.value)}>
            {meta.groupBy.map((g) => <option key={g} value={g}>{g === 'baseUom' ? 'Unit' : g[0].toUpperCase() + g.slice(1)}</option>)}
          </select>
        </label>
        <label className="field">From<input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label className="field">To<input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
        <button type="button" className="btn primary" onClick={run} disabled={busy || fields.length === 0}>Build report</button>
        {report && !stale && <ExportButtons report={report} />}
      </div>
      <fieldset className="rpt-no-print" style={{ border: '1px solid var(--line-strong)', borderRadius: 'var(--radius-md)', margin: '0 0 16px', minWidth: 0 }}>
        <legend style={{ fontSize: 12, color: 'var(--ink-muted)', padding: '0 6px' }}>Fields to total</legend>
        <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', padding: '4px 8px 8px' }}>
          {Object.entries(meta.measures).map(([k, label]) => (
            <label key={k} style={{ display: 'flex', gap: 6, alignItems: 'center', minHeight: 32 }}>
              <input type="checkbox" checked={fields.includes(k)} onChange={() => toggleField(k)} /> {label}
            </label>
          ))}
        </div>
        {fields.length === 0 && <p className="note" role="status">Pick at least one field to build the report.</p>}
      </fieldset>
      {error && <div className="alert bad" role="alert">{error}</div>}
      {busy && !report && <p className="note" role="status">Building from your live records…</p>}
      {stale && <div className="alert info" role="status">Settings changed since this preview was built. Choose Build report to refresh it; export is paused until then so the file matches what you see.</div>}
      {report && (<>
        <h2>{report.title}</h2>
        <p className="sub">{report.subtitle}</p>
        <SummaryKpis report={report} />
        {chartRows.length > 0 && (
          <div className="bars" role="img" aria-label={`Bar chart of ${(ENTITIES[builtWith?.entity || entity]?.measures[chartField]) || chartField} by ${builtWith?.groupBy || groupBy}. The same values are in the table below.`}>
            {chartRows.map((r: any) => (
              <div className="bar-row" key={r.group}>
                <span>{r.group}</span>
                <span className="bar-track"><span className="bar-fill"
                  style={{ display: 'block', width: `${Math.max(1, (Math.abs(Number(r[chartField]) || 0) / chartMax) * 100)}%` }} /></span>
                <span className="bar-val">{fmtCell(r[chartField], chartField === 'qty' ? 'qty' : 'money', report.currency)}</span>
              </div>
            ))}
          </div>
        )}
        <ReportTable report={report} />
      </>)}
      {canCreate ? (<>
      <h2 className="rpt-no-print">Save as scheduled report</h2>
      <div className="toolbar rpt-no-print">
        <label className="field">Name<input value={saveName} onChange={(e) => setSaveName(e.target.value)} placeholder={`${meta.label} by ${groupBy}`} /></label>
        <label className="field">Frequency
          <select value={frequency} onChange={(e) => setFrequency(e.target.value)}>
            <option value="daily">Daily</option><option value="weekly">Weekly</option><option value="monthly">Monthly</option>
          </select>
        </label>
        <label className="field">Send to (emails, comma separated)
          <input value={recipients} onChange={(e) => setRecipients(e.target.value)} placeholder="owner@example.com" inputMode="email" autoComplete="off" />
        </label>
        <button type="button" className="btn" onClick={saveScheduled} disabled={busy || fields.length === 0 || !!stale}>Save and schedule</button>
      </div>
      {saved && <div className="alert ok" role="status">{saved}</div>}
      </>) : <p className="note">You can build and export reports, but saving a schedule needs reports create access. Ask the owner for access.</p>}
    </>
  );
}
