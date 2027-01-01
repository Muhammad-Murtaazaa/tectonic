import Link from 'next/link';
import type { ReactNode } from 'react';
import { LIFECYCLE, fmt, statusLabel, tone } from './_shared';

export function SignInNotice() {
  return (
    <main className="sx"><div className="sx-card sx-empty">
      <h1>Sign in to see Sales</h1>
      <p>Your session has ended, or this business is not yours to open.</p>
      <p><Link className="sx-btn primary" href="/sign-in">Sign in</Link></p>
    </div></main>
  );
}
export function NotFound({ what, backHref, backLabel }: { what: string; backHref: string; backLabel: string }) {
  return (
    <main className="sx"><div className="sx-card sx-empty">
      <h1>{what} not found</h1>
      <p>It may belong to another business, or it was removed.</p>
      <p><Link className="sx-btn" href={backHref}>Back to {backLabel}</Link></p>
    </div></main>
  );
}
export const Pill = ({ status }: { status?: string }) => (
  <span className={`sx-pill ${tone(status)}`}>{statusLabel(status)}</span>
);
export function Head({ crumb, title, sub, children }: {
  crumb?: ReactNode; title: string; sub?: string; children?: ReactNode;
}) {
  return (
    <div className="sx-head">
      <div>{crumb ? <div className="sx-crumb">{crumb}</div> : null}<h1>{title}</h1>
        {sub ? <div className="sx-sub">{sub}</div> : null}</div>
      {children ? <div className="sx-actions">{children}</div> : null}
    </div>
  );
}
export const Kpi = ({ label, value, caption }: { label: string; value: string; caption?: string }) => (
  <div className="sx-kpi"><div className="l">{label}</div><div className="v">{value}</div>
    {caption ? <div className="c">{caption}</div> : null}</div>
);
/** Quotation → Sales order → Delivery → Invoice → Paid. `step` is the current index. */
export function StageTracker({ step, cancelled }: { step: number; cancelled?: boolean }) {
  return (
    <div className="sx-tracker" role="group" aria-label={`Lifecycle: ${LIFECYCLE[step] ?? ''}${cancelled ? ' (cancelled)' : ''}`}>
      {LIFECYCLE.map((label, i) => (
        <span key={label} className={`sx-step ${i < step ? 'done' : i === step ? 'current' : ''}`}
          aria-current={i === step ? 'step' : undefined}>
          <span className="dot" aria-hidden="true">{i < step ? '✓' : i + 1}</span>{label}
          {i < LIFECYCLE.length - 1 ? <span className="bar" aria-hidden="true" /> : null}
        </span>
      ))}
      {cancelled ? <span className="sx-pill danger" style={{ marginLeft: 10 }}>Cancelled</span> : null}
    </div>
  );
}
export function LinesTable({ lines }: { lines: any[] }) {
  if (!lines.length) return <div className="sx-empty">No lines on this document.</div>;
  return (
    <div className="sx-scroll"><table className="sx-table">
      <thead><tr><th scope="col">Item</th><th scope="col" className="r">Qty</th><th scope="col" className="r">Rate</th>
        <th scope="col" className="r">Discount</th><th scope="col" className="r">Tax</th><th scope="col" className="r">Amount</th></tr></thead>
      <tbody>{lines.map((l) => (
        <tr key={l.id}>
          <td>{l.description}{l.deliveredQty !== undefined && l.deliveredQty > 0
            ? <div className="sx-muted sx-small">{l.deliveredQty} delivered</div> : null}</td>
          <td className="r">{l.qty}{l.uom ? ` ${l.uom}` : ''}</td>
          <td className="r">{fmt(l.unitPriceMinor)}</td>
          <td className="r">{l.discountPct ? `${l.discountPct}%` : '—'}</td>
          <td className="r">{l.taxMinor ? fmt(l.taxMinor) : '—'}</td>
          <td className="r">{fmt(l.totalMinor ?? l.amountMinor)}</td>
        </tr>))}
      </tbody></table></div>
  );
}
export function Totals({ doc, paidLabel }: { doc: any; paidLabel?: boolean }) {
  const bal = Math.max(0, (doc.totalMinor || 0) - (doc.paidMinor || 0) - (doc.creditedMinor || 0));
  return (
    <div className="sx-totals">
      <div className="row"><span>Subtotal</span><span>{fmt(doc.subtotalMinor)}</span></div>
      <div className="row"><span>Sales tax</span><span>{fmt(doc.taxMinor)}</span></div>
      <div className="row grand"><span>Total</span><span>{fmt(doc.totalMinor)}</span></div>
      {paidLabel && (doc.paidMinor || doc.creditedMinor) ? <>
        {doc.paidMinor ? <div className="row"><span>Paid</span><span>{fmt(doc.paidMinor)}</span></div> : null}
        {doc.creditedMinor ? <div className="row"><span>Credited</span><span>{fmt(doc.creditedMinor)}</span></div> : null}
        <div className="row"><span>Balance due</span><span>{fmt(bal)}</span></div>
      </> : null}
    </div>
  );
}
