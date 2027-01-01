'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Check } from 'lucide-react';
import { act } from '../../../../../../lib/api';
import { fmt, toMinorInput } from '../../../_format';

const NOTES = [5000, 1000, 500, 100, 50];

export default function CloseClient({ tenantSlug, currency, shift, cashSalesMinor, cashRefundsMinor }: {
  tenantSlug: string; currency: string; shift: any; cashSalesMinor: number; cashRefundsMinor: number;
}) {
  const router = useRouter();
  const [counts, setCounts] = useState<Record<number, string>>({});
  const [other, setOther] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [closed, setClosed] = useState<any | null>(shift.status === 'closed' ? shift : null);
  const expectedMinor = (shift.openingFloatMinor || 0) + cashSalesMinor - cashRefundsMinor;
  const countOf = (n: number) => Math.max(0, parseInt(counts[n] || '0', 10) || 0);
  const countedMinor = NOTES.reduce((a, n) => a + n * 100 * countOf(n), 0) + toMinorInput(other);
  const varianceMinor = countedMinor - expectedMinor;

  async function close() {
    setBusy(true); setError('');
    try {
      const result = await act('pos.closeShift', {
        shiftId: shift.id,
        countedCashMinor: countedMinor,
        reason,
        denominations: [
          ...NOTES.map((n) => ({ note: n, count: countOf(n) })),
          { note: 'other', amountMinor: toMinorInput(other) },
        ],
      });
      setClosed(result);
      router.refresh();
    } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  }

  if (closed) {
    return (
      <section className="pos-card" style={{ maxWidth: 640, margin: '24px auto', width: '100%' }}>
        <span className="pos-chip positive">Shift closed</span>
        <h2 style={{ margin: '12px 0 6px' }}>{shift.registerName || 'Register'} · {shift.openedByName || ''}</h2>
        <div className="pos-totals">
          <div className="row"><span>Expected in drawer</span><span>{fmt(closed.expectedCashMinor ?? expectedMinor, currency)}</span></div>
          <div className="row"><span>Counted</span><span>{fmt(closed.countedCashMinor ?? countedMinor, currency)}</span></div>
          <div className="grand" role="status"><span>Variance</span><span>{fmt(closed.varianceMinor ?? varianceMinor, currency)}</span></div>
        </div>
        <div style={{ display: 'flex', gap: 10, marginTop: 18, flexWrap: 'wrap' }}>
          <Link className="pos-btn primary lg" href={`/${tenantSlug}/pos/day-end`}>Go to day end</Link>
          <Link className="pos-btn lg" href={`/${tenantSlug}/pos/register`}>Open register</Link>
        </div>
      </section>
    );
  }

  return (
    <div className="pos-cols">
      <section className="pos-card">
        <h2 style={{ marginTop: 0 }}>Close shift · {shift.registerName || 'Register'}</h2>
        <p className="pos-sub">
          {shift.openedByName} · opened {shift.openedAt ? new Date(shift.openedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''} · {shift.orderCount} sale{shift.orderCount === 1 ? '' : 's'}
        </p>
        {error && <p className="pos-error" role="alert">{error}</p>}
        <h3>Count the cash drawer</h3>
        <table className="pos-table" aria-label="Cash drawer count by note">
          <thead><tr><th scope="col">Note</th><th scope="col" className="num">Count</th><th scope="col" className="num">Amount</th></tr></thead>
          <tbody>
            {NOTES.map((n) => (
              <tr key={n}>
                <td>{fmt(n * 100, currency)}</td>
                <td className="num">
                  <input className="pos-input" style={{ maxWidth: 110, marginInlineStart: 'auto' }} inputMode="numeric"
                    aria-label={`Count of ${fmt(n * 100, currency)} notes`} value={counts[n] ?? ''}
                    onChange={(e) => setCounts((c) => ({ ...c, [n]: e.target.value }))} />
                </td>
                <td className="num">{fmt(n * 100 * countOf(n), currency)}</td>
              </tr>
            ))}
            <tr>
              <td>Small notes and coins ({currency})</td>
              <td className="num">
                <input className="pos-input" style={{ maxWidth: 110, marginInlineStart: 'auto' }} inputMode="decimal"
                  aria-label={`Small notes and coins amount (${currency})`} value={other} onChange={(e) => setOther(e.target.value)} />
              </td>
              <td className="num">{fmt(toMinorInput(other), currency)}</td>
            </tr>
          </tbody>
        </table>
        <div className="pos-totals" style={{ marginTop: 12 }}>
          <div className="grand" aria-live="polite" aria-atomic="true"><span>Counted</span><span>{fmt(countedMinor, currency)}</span></div>
        </div>
      </section>

      <section className="pos-card">
        <h3 style={{ marginTop: 0 }}>Expected in drawer</h3>
        <div className="pos-totals">
          <div className="row"><span>Opening float</span><span>{fmt(shift.openingFloatMinor || 0, currency)}</span></div>
          <div className="row"><span>Cash sales</span><span>{fmt(cashSalesMinor, currency)}</span></div>
          <div className="row"><span>Cash refunds</span><span>({fmt(cashRefundsMinor, currency)})</span></div>
          <div className="grand"><span>Expected</span><span>{fmt(expectedMinor, currency)}</span></div>
        </div>
        {varianceMinor !== 0 && (
          <p className="pos-note" id="close-variance-note" role="status" style={{ marginTop: 14 }}>
            {varianceMinor < 0 ? `Short by ${fmt(-varianceMinor, currency)}.` : `Over by ${fmt(varianceMinor, currency)}.`}
            {' '}Add a reason before closing. Differences over {fmt(50000, currency)} are flagged for the outlet manager.
          </p>
        )}
        <div style={{ marginTop: 14 }}>
          <label className="pos-label" htmlFor="close-reason">Reason{varianceMinor === 0 ? ' (optional)' : ' (required)'}</label>
          <textarea id="close-reason" className="pos-textarea" rows={3} value={reason} onChange={(e) => setReason(e.target.value)}
            aria-required={varianceMinor !== 0} aria-describedby={varianceMinor !== 0 ? 'close-variance-note' : undefined}
            placeholder="Change given wrongly, customer will return…" />
        </div>
        <p className="pos-sub">Card and bank totals match the bank at day end.</p>
        <button className="pos-btn primary lg block" disabled={busy || (varianceMinor !== 0 && !reason.trim())} aria-busy={busy} aria-describedby={varianceMinor !== 0 && !reason.trim() ? 'close-variance-note' : undefined} onClick={close}>
          <Check size={17} aria-hidden="true" /> {busy ? 'Closing…' : 'Close shift'}
        </button>
      </section>
    </div>
  );
}
