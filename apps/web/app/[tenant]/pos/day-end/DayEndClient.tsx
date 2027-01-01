'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { BookCheck } from 'lucide-react';
import { act } from '../../../../lib/api';
import { fmt } from '../_format';

const LABEL: Record<string, string> = { cash: 'Cash', card: 'Card', bank: 'Bank transfer', wallet: 'Wallet / Raast', all: 'All methods' };

export default function DayEndClient(props: {
  tenantSlug: string; currency: string; date: string;
  methods: { method: string; totalMinor: number; unpostedMinor: number; count: number }[];
  salesMinor: number; transactions: number; paidTransactions: number; refunds: number; refundMinor: number;
  varianceMinor: number; openShifts: number;
  bestSellers: { name: string; qty: number; totalMinor: number }[];
  postings: any[];
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<any | null>(null);
  const unposted = props.methods.reduce((a, m) => a + m.unpostedMinor, 0);
  const avgMinor = props.paidTransactions ? Math.round(props.salesMinor / props.paidTransactions) : 0;

  async function postDayEnd() {
    setBusy(true); setError('');
    try {
      const r = await act('pos.postDayEnd', { date: props.date });
      setResult(r);
      router.refresh();
    } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  }

  return (
    <>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 28, lineHeight: '34px', fontWeight: 500, letterSpacing: '-.015em' }}>Day-end report</h2>
          <p className="pos-sub">{props.date} · {props.openShifts} shift{props.openShifts === 1 ? '' : 's'} still open</p>
        </div>
        <form method="get" style={{ display: 'flex', gap: 8 }} aria-label="Choose day-end date">
          <input className="pos-input" type="date" name="date" defaultValue={props.date} aria-label="Day-end date" />
          <button className="pos-btn" type="submit">Show day</button>
        </form>
      </div>
      {error && <p className="pos-error" role="alert">{error}</p>}
      {result && (
        <p className="pos-note" role="status">
          {result.alreadyPosted
            ? 'Nothing new to post for this day. Earlier day-end journals already cover these sales.'
            : `Day end posted: ${result.postings.length} journal${result.postings.length === 1 ? '' : 's'} (${result.postings.map((p: any) => p.journalNumber).join(', ')}) for ${fmt(result.totalMinor, props.currency)}.`}
        </p>
      )}

      <div className="pos-kpis">
        <div className="pos-kpi"><div className="label">Sales</div><div className="value">{fmt(props.salesMinor, props.currency)}</div><div className="pos-sub">avg {fmt(avgMinor, props.currency)}</div></div>
        <div className="pos-kpi"><div className="label">Transactions</div><div className="value">{props.transactions}</div></div>
        <div className="pos-kpi"><div className="label">Returns</div><div className="value">{props.refunds}</div><div className="pos-sub">{fmt(props.refundMinor, props.currency)}</div></div>
        <div className="pos-kpi"><div className="label">Cash differences</div><div className="value">{fmt(props.varianceMinor, props.currency)}</div></div>
      </div>

      <div className="pos-cols">
        <section className="pos-card">
          <h3 style={{ marginTop: 0 }}>How customers paid</h3>
          <table className="pos-table" aria-label="Payments by method">
            <thead><tr><th scope="col">Method</th><th scope="col" className="num">Payments</th><th scope="col" className="num">Total</th><th scope="col" className="num">Not yet posted</th></tr></thead>
            <tbody>
              {props.methods.map((m) => (
                <tr key={m.method}>
                  <td>{LABEL[m.method] ?? m.method}</td>
                  <td className="num">{m.count}</td>
                  <td className="num"><strong>{fmt(m.totalMinor, props.currency)}</strong></td>
                  <td className="num">{fmt(m.unpostedMinor, props.currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="pos-sub" id="pos-dayend-post-hint">
            Posting writes one journal per payment method: cash to Cash in hand, card/bank/wallet to Bank,
            credited to Sales, with cost of goods sold against Inventory. Posting again only picks up new sales.
          </p>
          <button className="pos-btn primary lg block" disabled={busy} aria-busy={busy} aria-describedby="pos-dayend-post-hint" onClick={postDayEnd}>
            <BookCheck size={17} aria-hidden="true" /> {busy ? 'Posting…' : unposted === 0 && props.postings.length ? 'Post day end (nothing new)' : `Post day end · ${fmt(unposted, props.currency)}`}
          </button>
        </section>

        <section className="pos-card">
          <h3 style={{ marginTop: 0 }}>Best sellers</h3>
          {props.bestSellers.length === 0 ? <p className="pos-empty">No sales on this day yet.</p> : (
            <table className="pos-table" aria-label="Best sellers">
              <thead><tr><th scope="col">Product</th><th scope="col" className="num">Sold</th><th scope="col" className="num">Sales</th></tr></thead>
              <tbody>
                {props.bestSellers.map((b) => (
                  <tr key={b.name}><td>{b.name}</td><td className="num">{b.qty}</td><td className="num">{fmt(b.totalMinor, props.currency)}</td></tr>
                ))}
              </tbody>
            </table>
          )}
          <h3>Day-end journals</h3>
          {props.postings.length === 0 ? <p className="pos-empty">Not posted yet for this day.</p> : (
            <table className="pos-table" aria-label="Day-end journals">
              <thead><tr><th scope="col">Journal</th><th scope="col">Method</th><th scope="col" className="num">Amount</th><th scope="col" className="num">COGS</th></tr></thead>
              <tbody>
                {props.postings.map((p) => (
                  <tr key={p.id}>
                    <td className="mono">{p.journalNumber}</td>
                    <td>{LABEL[p.method] ?? p.method}</td>
                    <td className="num">{fmt(p.amountMinor, props.currency)}</td>
                    <td className="num">{fmt(p.cogsMinor, props.currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      </div>
    </>
  );
}
