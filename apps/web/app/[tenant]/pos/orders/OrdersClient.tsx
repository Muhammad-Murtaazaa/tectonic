'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Printer, RotateCcw } from 'lucide-react';
import { act } from '../../../../lib/api';
import { fmt } from '../_format';

export default function OrdersClient({ tenantSlug, tenantName, currency, orders }: { tenantSlug: string; tenantName: string; currency: string; orders: any[] }) {
  const router = useRouter();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');
  const [busyId, setBusyId] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [receipt, setReceipt] = useState<any | null>(null);
  useEffect(() => {
    if (!receipt) return;
    const t = setTimeout(() => window.print(), 50);
    return () => clearTimeout(t);
  }, [receipt]);
  const today = new Date().toISOString().slice(0, 10);
  const todays = orders.filter((o) => String(o.date ?? o.createdAt).slice(0, 10) === today);
  const visible = orders.filter((o) =>
    (filter === 'all' || o.status === filter) &&
    (!search || `${o.number} ${o.customerName ?? ''}`.toLowerCase().includes(search.toLowerCase())));

  async function refund(o: any) {
    const reason = window.prompt(`Refund ${o.number} (${fmt(o.totalMinor, currency)})? Stock goes back and the payment is reversed. Reason:`);
    if (reason === null) return;
    setBusyId(o.id); setError(''); setNotice('');
    try {
      await act('pos.refundPosOrder', { posOrderId: o.id, reason });
      setNotice(`${o.number} refunded. Stock is back on the shelf.`);
      router.refresh();
    } catch (e: any) { setError(e.message); } finally { setBusyId(''); }
  }

  return (
    <>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 28, lineHeight: '34px', fontWeight: 500, letterSpacing: '-.015em' }}>Orders</h2>
          <p className="pos-sub">Today {todays.length} sale{todays.length === 1 ? '' : 's'} · {fmt(todays.filter((o) => o.status === 'paid').reduce((a, o) => a + o.totalMinor, 0), currency)}</p>
        </div>
        <Link className="pos-btn primary" href={`/${tenantSlug}/pos/register`}>Open register</Link>
      </div>
      {error && <p className="pos-error" role="alert">{error}</p>}
      {notice && <p className="pos-note" role="status">{notice}</p>}
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
        <input className="pos-input" style={{ maxWidth: 360 }} placeholder="Receipt, customer…" aria-label="Search orders"
          value={search} onChange={(e) => setSearch(e.target.value)} />
        <div className="pos-tabs" style={{ margin: 0 }} role="group" aria-label="Filter orders by status">
          {[['all', 'All'], ['paid', 'Paid'], ['refunded', 'Refunded']].map(([k, label]) => (
            <button key={k} aria-pressed={filter === k} onClick={() => setFilter(k)}>{label}</button>
          ))}
        </div>
      </div>
      <p className="pos-sr-only" role="status">{visible.length} order{visible.length === 1 ? '' : 's'} shown</p>
      <section className="pos-card pos-scroll" style={{ padding: 0, overflowX: 'auto' }} tabIndex={0} role="region" aria-label="Orders table, scrollable">
        {visible.length === 0 ? <p className="pos-empty">No orders here yet. Your first sale on the register will show up here.</p> : (
          <table className="pos-table" aria-label="Point of sale orders">
            <thead><tr><th scope="col">Receipt</th><th scope="col">Time</th><th scope="col">Customer</th><th scope="col" className="num">Items</th><th scope="col">Payment</th><th scope="col" className="num">Total</th><th scope="col">Status</th><th scope="col"><span className="pos-sr-only">Actions</span></th></tr></thead>
            <tbody>
              {visible.map((o) => (
                <tr key={o.id}>
                  <td className="mono">{o.number}</td>
                  <td>{new Date(o.createdAt).toLocaleString([], { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</td>
                  <td>{o.customerName || 'Walk-in customer'}</td>
                  <td className="num">{o.itemCount ?? o.lines?.length ?? 0}</td>
                  <td style={{ textTransform: 'capitalize' }}>{(o.payments || []).map((p: any) => p.method).join(' + ') || '—'}</td>
                  <td className="num"><strong>{o.status === 'refunded' ? `(${fmt(o.totalMinor, currency)})` : fmt(o.totalMinor, currency)}</strong></td>
                  <td><span className={`pos-chip ${o.status === 'paid' ? 'positive' : 'warning'}`}>{o.status === 'paid' ? 'Paid' : 'Refunded'}</span></td>
                  <td className="num">
                    <button className="pos-btn" aria-label={`Print receipt ${o.number}`} onClick={() => setReceipt(o)}>
                      <Printer size={15} aria-hidden="true" /> Receipt
                    </button>{' '}
                    {o.status === 'paid' && (
                      <button className="pos-btn" disabled={busyId === o.id} aria-busy={busyId === o.id} aria-label={`Refund ${o.number}, ${fmt(o.totalMinor, currency)}`} onClick={() => refund(o)}>
                        <RotateCcw size={15} aria-hidden="true" /> {busyId === o.id ? 'Refunding…' : 'Refund'}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      {receipt && (
        <div className="pos-receipt" role="region" aria-label={`Receipt ${receipt.number}`} style={{ marginTop: 16 }}>
          <div style={{ textAlign: 'center', fontWeight: 700 }}>{tenantName}</div>
          <div style={{ textAlign: 'center' }}>{receipt.number} · {new Date(receipt.createdAt).toLocaleString()}</div>
          <div style={{ textAlign: 'center' }}>{receipt.customerName || 'Walk-in customer'}{receipt.cashierName ? ` · ${receipt.cashierName}` : ''}</div>
          {receipt.status === 'refunded' && <div style={{ textAlign: 'center', fontWeight: 700 }}>REFUNDED</div>}
          <hr />
          {(receipt.lines || []).map((l: any, i: number) => (
            <div className="row" key={i}><span>{l.name} × {l.qty}{l.unitPriceMinor != null ? ` @ ${fmt(l.unitPriceMinor, currency)}` : ''}</span><span>{fmt(l.totalMinor ?? 0, currency)}</span></div>
          ))}
          <hr />
          <div className="row"><span>Subtotal</span><span>{fmt(receipt.subtotalMinor ?? receipt.totalMinor, currency)}</span></div>
          {!!receipt.discountMinor && <div className="row"><span>Discount</span><span>-{fmt(receipt.discountMinor, currency)}</span></div>}
          {!!receipt.taxMinor && <div className="row"><span>Sales tax (included)</span><span>{fmt(receipt.taxMinor, currency)}</span></div>}
          <div className="row" style={{ fontWeight: 700 }}><span>Total</span><span>{fmt(receipt.totalMinor, currency)}</span></div>
          {(receipt.payments || []).map((pay: any, i: number) => (
            <div className="row" key={i}><span style={{ textTransform: 'capitalize' }}>{pay.method}</span><span>{fmt(pay.amountMinor, currency)}</span></div>
          ))}
          {!!receipt.changeMinor && <div className="row"><span>Change</span><span>{fmt(receipt.changeMinor, currency)}</span></div>}
          <div style={{ textAlign: 'center', marginTop: 8 }}>Thank you</div>
        </div>
      )}
    </>
  );
}
