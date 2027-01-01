import Link from 'next/link';
import { fmtPKR } from '@tectonic/core';
import { RfqForm } from '../client';
import { loadPurchasing, supplierName } from '../data';
import { Empty, PageHead, Pill, TableWrap, fmtDate, fmtQty, muted, td, tdR, th, thR } from '../ui';

export default async function RfqsPage({ params }: { params: Promise<{ tenant: string }> }) {
  const { tenant: slug } = await params;
  const d = await loadPurchasing(slug);
  return (
    <>
      <PageHead title="RFQs" sub="Ask suppliers to quote, compare landed cost, then award">
        {d.perms.create ? <RfqForm slug={slug} suppliers={d.suppliers} products={d.products} /> : null}
      </PageHead>
      {d.rfqs.length === 0 ? (
        <Empty text="No RFQs yet. Create one and record the quotes suppliers send back." />
      ) : (
        <TableWrap label="RFQs" minWidth={820}>
          <thead>
            <tr><th scope="col" style={th}>RFQ</th><th scope="col" style={th}>Item</th><th scope="col" style={th}>Suppliers</th><th scope="col" style={th}>Quotes</th><th scope="col" style={th}>Closes</th><th scope="col" style={thR}>Best landed</th><th scope="col" style={th}>Status</th></tr>
          </thead>
          <tbody>
            {d.rfqs.map((r: any) => {
              const quotes = d.rfqQuotes.filter((q: any) => q.rfqId === r.id);
              const best = quotes.length ? Math.min(...quotes.map((q: any) => q.landedUnitMinor)) : null;
              return (
                <tr key={r.id}>
                  <td style={td}><Link href={`/${slug}/purchasing/rfqs/${r.id}/compare`} className="pur-link mono">{r.number}</Link></td>
                  <td style={td}>{r.title}<div style={muted}>{fmtQty(r.qty)}{r.uom ? ` ${r.uom}` : ''}</div></td>
                  <td style={td}>{(r.supplierIds ?? []).map((id: string) => supplierName(d, id)).join(', ') || '—'}</td>
                  <td style={td}>{quotes.length} of {(r.supplierIds ?? []).length}</td>
                  <td style={td}>{fmtDate(r.closesAt)}</td>
                  <td style={tdR}>{best != null ? fmtPKR(best) : '—'}</td>
                  <td style={td}><Pill status={r.status} /></td>
                </tr>
              );
            })}
          </tbody>
        </TableWrap>
      )}
    </>
  );
}
