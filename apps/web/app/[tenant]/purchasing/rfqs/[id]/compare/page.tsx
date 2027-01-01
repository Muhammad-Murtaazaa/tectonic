import Link from 'next/link';
import { notFound } from 'next/navigation';
import { fmtPKR } from '@tectonic/core';
import { ActionButton, QuoteForm } from '../../../client';
import { loadPurchasing, supplierName } from '../../../data';
import { Empty, PageHead, Pill, TableWrap, card, fmtDate, fmtQty, muted, srOnly, td, tdR, th, thR } from '../../../ui';

export default async function RfqComparePage({ params }: { params: Promise<{ tenant: string; id: string }> }) {
  const { tenant: slug, id } = await params;
  const d = await loadPurchasing(slug);
  const rfq: any = d.rfqs.find((r: any) => r.id === id);
  if (!rfq) notFound();
  const quotes = d.rfqQuotes.filter((q: any) => q.rfqId === rfq.id)
    .sort((a: any, b: any) => a.landedUnitMinor - b.landedUnitMinor);
  const best = quotes[0];
  const awaiting = (rfq.supplierIds ?? []).filter((sid: string) => !quotes.some((q: any) => q.supplierId === sid));
  const awardedPo = d.purchaseOrders.find((p: any) => p.rfqId === rfq.id);

  return (
    <>
      <p style={{ margin: '0 0 8px' }}><Link href={`/${slug}/purchasing/rfqs`} className="pur-link"><span aria-hidden="true">← </span>RFQs</Link></p>
      <PageHead
        title={`Compare quotes · ${rfq.title}, ${fmtQty(rfq.qty)}${rfq.uom ? ` ${rfq.uom}` : ''}`}
        sub={`${rfq.number} · sent to ${(rfq.supplierIds ?? []).length} suppliers on ${fmtDate(rfq.sentDate)} · ${quotes.length} replied${rfq.closesAt ? ` · closes ${fmtDate(rfq.closesAt)}` : ''}`}>
        {rfq.status === 'open' && d.perms.rfqEdit ? <QuoteForm rfqId={rfq.id} suppliers={d.suppliers} /> : null}
        {rfq.status === 'open' && best && d.perms.approve ? (
          <ActionButton action="purchasing.awardRfq" payload={{ rfqId: rfq.id, quoteId: best.id }} primary
            confirmText={`Award to ${supplierName(d, best.supplierId)} and draft the purchase order?`}>
            Award to {supplierName(d, best.supplierId)}
          </ActionButton>
        ) : null}
      </PageHead>

      {rfq.status === 'awarded' ? (
        <div style={{ ...card, marginBottom: 16, background: 'var(--lime-tint)', borderColor: 'var(--lime)' }}>
          Awarded to <strong>{supplierName(d, rfq.awardedSupplierId)}</strong>
          {awardedPo ? <> · draft <Link href={`/${slug}/purchasing/orders/${awardedPo.id}`} className="pur-link mono">{awardedPo.number}</Link> is ready to submit</> : null}
        </div>
      ) : best ? (
        <div style={{ ...card, marginBottom: 16, background: 'var(--lime-tint)', borderColor: 'var(--lime)' }}>
          <strong>Recommended: {supplierName(d, best.supplierId)}</strong> — lowest landed cost at{' '}
          {fmtPKR(best.landedUnitMinor)} per {rfq.uom ?? 'unit'} ({fmtPKR(best.totalMinor)} for {fmtQty(rfq.qty)}),
          freight included{best.leadDays != null ? `, ${best.leadDays} days lead time` : ''}.
        </div>
      ) : null}

      {quotes.length === 0 ? (
        <Empty text="No quotes recorded yet. Record each supplier's price and freight as replies come in." />
      ) : (
        <TableWrap label="Quote comparison" minWidth={980}>
          <thead>
            <tr>
              <th scope="col" style={th}>Supplier</th><th scope="col" style={thR}>Price / unit</th><th scope="col" style={thR}>Freight / unit</th>
              <th scope="col" style={thR}>Landed / unit</th><th scope="col" style={thR}>Total</th><th scope="col" style={th}>Lead time</th>
              <th scope="col" style={th}>Valid until</th><th scope="col" style={th}>Status</th><th scope="col" style={th}>Action</th>
            </tr>
          </thead>
          <tbody>
            {quotes.map((q: any) => (
              <tr key={q.id}>
                <td style={td}><strong>{supplierName(d, q.supplierId)}</strong>
                  {best && q.id === best.id ? <span style={srOnly}> (lowest landed cost)</span> : null}
                  {q.notes ? <div style={muted}>{q.notes}</div> : null}</td>
                <td style={tdR}>{fmtPKR(q.unitPriceMinor)}</td>
                <td style={tdR}>{fmtPKR(q.freightPerUnitMinor ?? 0)}</td>
                <td style={{ ...tdR, fontWeight: 700 }}>{fmtPKR(q.landedUnitMinor)}</td>
                <td style={tdR}>{fmtPKR(q.totalMinor)}</td>
                <td style={td}>{q.leadDays != null ? `${q.leadDays} days` : '—'}</td>
                <td style={td}>{fmtDate(q.validUntil)}</td>
                <td style={td}><Pill status={q.status === 'awarded' ? 'awarded' : 'open'} /></td>
                <td style={td}>
                  {rfq.status === 'open' && d.perms.approve ? (
                    <ActionButton action="purchasing.awardRfq" payload={{ rfqId: rfq.id, quoteId: q.id }}
                      ariaLabel={`Award to ${supplierName(d, q.supplierId)}`}
                      confirmText={`Award to ${supplierName(d, q.supplierId)} and draft the purchase order?`}>
                      Award
                    </ActionButton>
                  ) : <span style={muted}>—</span>}
                </td>
              </tr>
            ))}
            {awaiting.map((sid: string) => (
              <tr key={sid}>
                <td style={td}>{supplierName(d, sid)}</td>
                <td style={{ ...tdR, color: 'var(--ink-muted)' }}>No reply</td><td style={tdR}>—</td><td style={tdR}>—</td><td style={tdR}>—</td>
                <td style={td}>—</td><td style={td}>—</td>
                <td style={td}><Pill status="draft" /></td><td style={td}><span style={muted}>Waiting</span></td>
              </tr>
            ))}
          </tbody>
        </TableWrap>
      )}
    </>
  );
}
