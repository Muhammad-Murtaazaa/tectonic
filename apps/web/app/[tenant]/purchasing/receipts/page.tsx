import Link from 'next/link';
import { fmtPKR } from '@tectonic/core';
import { linesOfPo, loadPurchasing, poOf, supplierName } from '../data';
import { Empty, PageHead, Pill, TableWrap, fmtDate, fmtQty, muted, sectionTitle, td, tdR, th, thR } from '../ui';

export default async function ReceiptsPage({ params }: { params: Promise<{ tenant: string }> }) {
  const { tenant: slug } = await params;
  const d = await loadPurchasing(slug);
  const awaiting = d.purchaseOrders.filter((p: any) => ['approved', 'part_received', 'billed'].includes(p.status) && linesOfPo(d, p.id).some((l: any) => (l.receivedQty ?? 0) < l.qty));

  return (
    <>
      <PageHead title="Receipts" sub="Goods arriving against purchase orders — partial receipts welcome" />

      <h2 style={sectionTitle}>Awaiting receipt</h2>
      {awaiting.length === 0 ? (
        <Empty text="No approved orders are waiting for goods." />
      ) : (
        <TableWrap label="Awaiting receipt" minWidth={720}>
          <thead><tr><th scope="col" style={th}>PO</th><th scope="col" style={th}>Supplier</th><th scope="col" style={th}>Expected</th><th scope="col" style={th}>Outstanding</th><th scope="col" style={th}>Action</th></tr></thead>
          <tbody>
            {awaiting.map((p: any) => {
              const lines = linesOfPo(d, p.id);
              const outstanding = lines.map((l: any) => `${fmtQty(l.qty - (l.receivedQty ?? 0))}${l.uom ? ` ${l.uom}` : ''} ${l.description}`).join(', ');
              return (
                <tr key={p.id}>
                  <td style={td}><Link href={`/${slug}/purchasing/orders/${p.id}`} className="pur-link mono">{p.number}</Link></td>
                  <td style={td}>{supplierName(d, p.supplierId)}</td>
                  <td style={td}>{fmtDate(p.expectedDate)}</td>
                  <td style={td}>{outstanding}</td>
                  <td style={td}><Link href={`/${slug}/purchasing/receipts/${p.id}`} className="pur-link"
                    aria-label={`Receive goods for ${p.number}`}>Receive goods</Link></td>
                </tr>
              );
            })}
          </tbody>
        </TableWrap>
      )}

      <h2 style={{ ...sectionTitle, marginTop: 24 }}>Received</h2>
      {d.goodsReceipts.length === 0 ? (
        <Empty text="No goods receipts yet. Each receipt posts Dr Inventory / Cr GRNI and puts stock on the shelf." />
      ) : (
        <TableWrap label="Received goods" minWidth={820}>
          <thead><tr><th scope="col" style={th}>GRN</th><th scope="col" style={th}>PO</th><th scope="col" style={th}>Supplier</th><th scope="col" style={th}>Received</th><th scope="col" style={th}>Delivery note</th><th scope="col" style={thR}>Value</th><th scope="col" style={th}>Status</th></tr></thead>
          <tbody>
            {d.goodsReceipts.map((g: any) => (
              <tr key={g.id}>
                <td style={td}><Link href={`/${slug}/purchasing/receipts/${g.id}`} className="pur-link mono">{g.number}</Link></td>
                <td style={td} className="mono">{poOf(d, g.purchaseOrderId ?? g.poId)?.number ?? '—'}</td>
                <td style={td}>{supplierName(d, g.supplierId)}</td>
                <td style={td}>{fmtDate(g.receivedDate)}</td>
                <td style={td}>{g.deliveryNote ?? <span style={muted}>—</span>}</td>
                <td style={tdR}>{fmtPKR(g.totalMinor)}</td>
                <td style={td}><Pill status={g.status} /></td>
              </tr>
            ))}
          </tbody>
        </TableWrap>
      )}
    </>
  );
}
