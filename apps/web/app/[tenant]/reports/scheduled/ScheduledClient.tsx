'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { act } from '../../../../lib/api';

type Schedule = any;
const REPORTS = [
  ['pnl', 'Profit and loss'], ['balance-sheet', 'Balance sheet'], ['trial-balance', 'Trial balance'],
  ['ar-ageing', 'Aged receivables'], ['ap-ageing', 'Aged payables'], ['stock-valuation', 'Stock valuation'],
  ['sales-by-product', 'Sales by product'], ['sales-by-customer', 'Sales by customer'],
] as const;
const when = (s: Schedule) => {
  const f = String(s.frequency || 'weekly');
  return `${f[0].toUpperCase()}${f.slice(1)} at ${s.time || '07:30'}`;
};

export default function ScheduledClient({ schedules, initialReportKey, canCreate = true }:
  { schedules: Schedule[]; initialReportKey?: string; canCreate?: boolean }) {
  const router = useRouter();
  const [reportKey, setReportKey] = useState(
    REPORTS.some(([k]) => k === initialReportKey) ? initialReportKey! : 'pnl');
  const [name, setName] = useState('');
  const [frequency, setFrequency] = useState('weekly');
  const [time, setTime] = useState('07:30');
  const [format, setFormat] = useState('csv');
  const [recipients, setRecipients] = useState('');
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  async function call(id: string, fn: () => Promise<any>, done: (r: any) => string) {
    setBusy(id); setError(''); setNotice('');
    try { const r = await fn(); setNotice(done(r)); router.refresh(); }
    catch (e: any) { setError(e?.message || 'That did not work'); }
    finally { setBusy(''); }
  }

  return (
    <>
      {error && <div className="alert bad" role="alert">{error}</div>}
      {notice && <div className="alert ok" role="status">{notice}</div>}
      {canCreate ? (<>
      <h2 className="rpt-no-print">New schedule</h2>
      <form className="toolbar rpt-no-print" onSubmit={(e) => {
        e.preventDefault();
        call('create', () => act('reports.scheduleReport', { reportKey, name, frequency, time, format, recipients }),
          (r) => `Scheduled “${r.name}” ${r.frequency} at ${r.time}. Next run ${new Date(r.nextRunAt).toLocaleString('en-PK')}.`);
      }}>
        <label className="field">Report
          <select value={reportKey} onChange={(e) => setReportKey(e.target.value)}>
            {REPORTS.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
          </select>
        </label>
        <label className="field">Name (optional)<input value={name} onChange={(e) => setName(e.target.value)} placeholder="Weekly P&L" /></label>
        <label className="field">Frequency
          <select value={frequency} onChange={(e) => setFrequency(e.target.value)}>
            <option value="daily">Daily</option><option value="weekly">Weekly</option><option value="monthly">Monthly</option>
          </select>
        </label>
        <label className="field">Time<input type="time" value={time} onChange={(e) => setTime(e.target.value)} /></label>
        <label className="field">Format
          <select value={format} onChange={(e) => setFormat(e.target.value)}>
            <option value="csv">CSV</option><option value="xls">Excel (.xls)</option><option value="pdf">PDF (print)</option>
          </select>
        </label>
        <label className="field">Send to (emails, comma separated)
          <input value={recipients} onChange={(e) => setRecipients(e.target.value)} placeholder="owner@example.com" inputMode="email" autoComplete="off" />
        </label>
        <button className="btn primary" type="submit" disabled={busy === 'create'}>Create schedule</button>
      </form>
      <p className="note">Delivery today is an in-app notification with the report summary; email transport is not configured in this build, so nothing is emailed yet. Recipients are stored for when it is.</p>
      </>) : <p className="note">You can view schedules, but creating, running, pausing or deleting one needs reports create access. Ask the owner for access.</p>}
      <h2>Your schedules ({schedules.length})</h2>
      <div className="rpt-table-wrap" role="region" aria-label="Your schedules table" tabIndex={0}>
        <table>
          <caption className="rpt-sr-only">Your scheduled reports</caption>
          <thead><tr><th scope="col">Report</th><th scope="col">When</th><th scope="col">Sent to</th><th scope="col">Format</th><th scope="col">Last run</th><th scope="col">Next run</th><th scope="col">On</th><th scope="col" className="rpt-no-print"><span className="rpt-sr-only">Actions</span></th></tr></thead>
          <tbody>
            {schedules.length === 0 && <tr><td colSpan={8}>No scheduled reports yet. Create the first one above.</td></tr>}
            {schedules.map((s) => (
              <tr key={s.id}>
                <th scope="row" className="wrap"><strong>{s.name}</strong><br /><span style={{ color: 'var(--ink-muted)' }}>{s.reportKey}</span></th>
                <td>{when(s)}</td>
                <td className="wrap">{(s.recipients || []).join(', ') || 'In-app notification'}</td>
                <td>{String(s.format || 'csv').toUpperCase()}</td>
                <td>{s.lastRunAt ? `${new Date(s.lastRunAt).toLocaleString('en-PK')}` : 'Never'}
                  {s.lastStatus && <><br /><span style={{ color: 'var(--ink-muted)' }}>{s.lastStatus}</span></>}</td>
                <td>{s.nextRunAt ? new Date(s.nextRunAt).toLocaleString('en-PK') : '—'}</td>
                <td>{s.isActive ? 'Active' : 'Paused'}</td>
                <td className="rpt-no-print" style={{ whiteSpace: 'nowrap' }}>
                  {canCreate && (<>
                  <button type="button" className="btn" disabled={busy === s.id} aria-label={`Run ${s.name} now`}
                    onClick={() => call(s.id, () => act('reports.runScheduled', { id: s.id }),
                      (r) => `Ran “${s.name}” now: ${r.report.summary.map((x: any) => x.label).join(', ')}. I left you an in-app notification with the summary.`)}>
                    Run now
                  </button>{' '}
                  <button type="button" className="btn" disabled={busy === s.id} aria-label={`${s.isActive ? 'Pause' : 'Resume'} ${s.name}`}
                    onClick={() => call(s.id, () => act('reports.toggleScheduled', { id: s.id }),
                      () => (s.isActive ? `Paused “${s.name}”.` : `Resumed “${s.name}”.`))}>
                    {s.isActive ? 'Pause' : 'Resume'}
                  </button>{' '}
                  <button type="button" className="btn" disabled={busy === s.id} aria-label={`Delete ${s.name}`}
                    onClick={() => call(s.id, () => act('reports.deleteScheduled', { id: s.id }), () => `Deleted “${s.name}”.`)}>
                    Delete
                  </button>
                  </>)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
