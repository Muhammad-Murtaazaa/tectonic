'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { AlertTriangle, Lock } from 'lucide-react';
import { act } from '../../../../lib/api';
import { STATUS_LABELS, fmtDate, fmtPKR } from './format';

export interface ClosePeriod {
  id: string; year: number; period: number; startsOn: string; endsOn: string; status: string;
}
export interface CloseTaskRow {
  id: string; periodId: string; title: string; category: string; status: string;
  ownerName: string; dueDate: string | null; amountMinor: number | null; required: boolean;
}

const periodLabel = (p: ClosePeriod) =>
  new Date(`${p.startsOn}T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });

export default function CloseClient({ tenant, periods, tasks, unpostedByPeriod, canEdit, canLock }: {
  tenant: string; periods: ClosePeriod[]; tasks: CloseTaskRow[]; unpostedByPeriod: Record<string, number>;
  canEdit: boolean; canLock: boolean;
}) {
  const router = useRouter();
  const today = new Date().toISOString().slice(0, 10);
  const current = periods.find((p) => p.startsOn <= today && today <= p.endsOn)
    ?? periods.find((p) => p.status === 'open') ?? periods[periods.length - 1];
  const [periodId, setPeriodId] = useState(current?.id ?? '');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [confirmLock, setConfirmLock] = useState(false);

  const period = periods.find((p) => p.id === periodId) ?? current;
  const periodTasks = tasks.filter((t) => t.periodId === period?.id);
  const done = periodTasks.filter((t) => t.status === 'done').length;
  const blocked = periodTasks.filter((t) => t.status === 'blocked').length;
  const openRequired = periodTasks.filter((t) => t.required && t.status !== 'done');
  const requiredOpen = openRequired.length;
  const unposted = period ? unpostedByPeriod[period.id] ?? 0 : 0;
  const locked = period?.status === 'locked' || period?.status === 'closed';
  const pct = periodTasks.length ? Math.round((done / periodTasks.length) * 100) : 0;

  async function run(action: string, input: any, msg: string) {
    setBusy(action); setError('');
    try { await act(action, input); setNotice(msg); setConfirmLock(false); router.refresh(); }
    catch (e: any) { setError(e?.message || 'Something went wrong'); }
    finally { setBusy(''); }
  }

  if (!period) {
    return (
      <div className="fin-state">
        <h2>No fiscal periods yet</h2>
        <p>Periods are created with your chart of accounts. Once a period exists, its close checklist and lock live here.</p>
      </div>
    );
  }

  return (
    <>
      <div aria-live="polite">{notice ? <div className="fin-ok-banner">{notice}</div> : null}</div>
      {error ? <div className="fin-error-banner" role="alert"><AlertTriangle size={16} aria-hidden />{error}</div> : null}

      <div className="fin-toolbar">
        <select className="fin-select" style={{ width: 'auto', minWidth: 'min(240px,100%)', maxWidth: '100%' }} value={period.id}
          aria-label="Fiscal period"
          onChange={(e) => { setPeriodId(e.target.value); setConfirmLock(false); setError(''); setNotice(''); }}>
          {periods.map((p) => (
            <option key={p.id} value={p.id}>{periodLabel(p)} · {STATUS_LABELS[p.status] ?? p.status}</option>
          ))}
        </select>
        <span className={`fin-chip fin-chip-${period.status}`}>{STATUS_LABELS[period.status] ?? period.status}</span>
        <span className="fin-muted">{fmtDate(period.startsOn)} – {fmtDate(period.endsOn)}</span>
        <span style={{ flex: 1 }} />
        {!locked && !canLock ? (
          <span className="fin-muted">Locking needs Finance approve access — ask the owner or accountant.</span>
        ) : null}
        {!locked && canLock ? (
          requiredOpen > 0 || unposted > 0 ? (
            <button className="fin-btn fin-btn-primary" disabled aria-describedby="close-blockers"
              title={`Finish ${requiredOpen} required task${requiredOpen === 1 ? '' : 's'}${unposted ? ` and post ${unposted} unposted entr${unposted === 1 ? 'y' : 'ies'}` : ''} before locking`}>
              <Lock size={15} strokeWidth={1.5} aria-hidden /> Close period
            </button>
          ) : confirmLock ? (
            <>
              <span className="fin-muted">Lock {periodLabel(period)}? Posting into it will be refused.</span>
              <button className="fin-btn" autoFocus onClick={() => setConfirmLock(false)}>Keep open</button>
              <button className="fin-btn fin-btn-primary" disabled={!!busy}
                onClick={() => run('finance.lockPeriod', { periodId: period.id }, `${periodLabel(period)} is locked.`)}>
                <Lock size={15} strokeWidth={1.5} aria-hidden /> {busy ? 'Locking…' : 'Lock period'}
              </button>
            </>
          ) : (
            <button className="fin-btn fin-btn-primary" onClick={() => setConfirmLock(true)}>
              <Lock size={15} strokeWidth={1.5} aria-hidden /> Close period
            </button>
          )
        ) : null}
      </div>

      {locked ? (
        <div className="fin-warn-banner" role="status">
          <Lock size={16} aria-hidden /> {periodLabel(period)} is {period.status}. Entries dated in this period can no longer post;
          corrections go in the next open period as reversing entries.
        </div>
      ) : requiredOpen > 0 || unposted > 0 ? (
        <div className="fin-warn-banner" role="status" id="close-blockers">
          <AlertTriangle size={16} aria-hidden />
          <span>
            {requiredOpen > 0 ? (
              <>Complete {requiredOpen} required task{requiredOpen === 1 ? '' : 's'} below before locking
              {blocked ? ` (${blocked} blocked)` : ''}: {openRequired.map((t) => t.title).join(', ')}. </>
            ) : ''}
            {unposted > 0 ? (
              <>{unposted} unposted journal entr{unposted === 1 ? 'y' : 'ies'} in this period must post or be deleted first —{' '}
              <a href={`/${tenant}/finance/journals`}>open journal entries</a>.</>
            ) : ''}
          </span>
        </div>
      ) : (
        <div className="fin-ok-banner" role="status">
          {periodTasks.length > 0 ? 'Checklist complete and no unposted entries' : 'No close checklist and no unposted entries'} — this period is ready to lock.
        </div>
      )}
      {!canEdit && !locked ? (
        <div className="fin-warn-banner" role="status">Read-only: your role cannot update close tasks. Ask the owner for Finance edit access.</div>
      ) : null}

      <section className="fin-card" style={{ marginBottom: 14 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
          <h2>Close {periodLabel(period)}</h2>
          <span className="fin-muted">{done} / {periodTasks.length} tasks done</span>
        </div>
        <div className="fin-progress" style={{ marginTop: 12 }} role="progressbar" aria-label={`Close progress for ${periodLabel(period)}`} aria-valuetext={`${done} of ${periodTasks.length} tasks done`} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
          <div style={{ width: `${pct}%` }} />
        </div>
      </section>

      {periodTasks.length === 0 ? (
        <div className="fin-state">
          <h2>No close checklist for {periodLabel(period)} yet</h2>
          <p>No checklist was created for this period, so there are no required tasks blocking the lock. You can still lock it once every journal entry in the period has posted.</p>
        </div>
      ) : (
        <div className="fin-tablewrap" tabIndex={0} role="region" aria-label="Close checklist table">
          <table className="fin-table">
            <thead><tr><th scope="col">Done</th><th scope="col">Task</th><th scope="col">Owner</th><th scope="col">Due</th><th scope="col" className="fin-num">Amount</th><th scope="col">Status</th></tr></thead>
            <tbody>
              {periodTasks.map((t) => (
                <tr key={t.id} style={{ opacity: t.status === 'done' ? 0.65 : 1 }}>
                  <td>
                    <input type="checkbox" className="fin-check" checked={t.status === 'done'}
                      disabled={!canEdit || locked || !!busy}
                      aria-label={t.status === 'done' ? `Reopen ${t.title}` : `Mark ${t.title} done`}
                      onChange={(e) => run('finance.closeTaskUpdate',
                        { id: t.id, status: e.target.checked ? 'done' : 'pending' },
                        e.target.checked ? `“${t.title}” marked done.` : `“${t.title}” reopened.`)} />
                  </td>
                  <td>
                    <strong style={{ fontWeight: 550, textDecoration: t.status === 'done' ? 'line-through' : 'none' }}>{t.title}</strong>
                    {t.category ? <div className="fin-muted">{t.category}{t.required ? '' : ' · optional'}</div> : null}
                  </td>
                  <td className="fin-muted">{t.ownerName || '—'}</td>
                  <td className="fin-muted">{t.dueDate ? fmtDate(t.dueDate) : '—'}</td>
                  <td className="fin-num">{t.amountMinor != null ? fmtPKR(t.amountMinor) : '—'}</td>
                  <td>
                    {canEdit && !locked ? (
                      <select className="fin-select" style={{ width: 'auto', minHeight: 32, padding: '4px 8px' }}
                        value={t.status} aria-label={`Status for ${t.title}`} disabled={!!busy}
                        onChange={(e) => run('finance.closeTaskUpdate', { id: t.id, status: e.target.value }, `“${t.title}” is now ${STATUS_LABELS[e.target.value]}.`)}>
                        <option value="pending">Pending</option>
                        <option value="in_progress">In progress</option>
                        <option value="done">Done</option>
                        <option value="blocked">Blocked</option>
                      </select>
                    ) : (
                      <span className={`fin-chip fin-chip-${t.status}`}>{STATUS_LABELS[t.status] ?? t.status}</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
