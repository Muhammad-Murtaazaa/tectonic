import Link from 'next/link';
import { notFound } from 'next/navigation';
import { fmtPKR } from '@tectonic/core';
import { ReceiveForm } from '../../client';
import { linesOfPo, loadPurchasing, poOf, supplierName } from '../../data';
import { PageHead, Pill, TableWrap, card, fmtDate, fmtQty, muted, td, tdR, th, thR } from '../../ui';

// One route, two jobs: a GRN id shows the receipt; a PO id is the
// receive-goods screen (partial quantities per line) linked from the PO.
export default async function ReceiptPage({ params }: { params: Promise<{ tenant: string; id: string }> }) {
  const { tenant: slug, id } = await params;
  const d = await loadPurchasing(slug);
  const grn: any = d.goodsReceipts.find((g: any) => g.id === id);
  const po: any = grn ? poOf(d, grn.purchaseOrderId ?? grn.poId) : d.purchaseOrders.find((p: any) => p.id === id);
  if (!grn && !po) notFound();

  if (!grn) {
    const lines = linesOfPo(d, po.id);
    return (
      <>
        <p style={{ margin: '0 0 8px' }}><Link href={`/${slug}/purchasing/receipts`} className="pur-link"><span aria-hidden="true">← </span>Receipts</Link></p>
        <PageHead title={`Receive goods · ${po.number}`}
          sub={`${supplierName(d, po.supplierId)} · ordered ${fmtDate(po.orderDate)}${po.expectedDate ? ` · expected ${fmtDate(po.expectedDate)}` : ''}`} />
        {['approved', 'part_received', 'billed'].includes(po.status) && d.perms.receipt ? (
          <div style={card}>
            <ReceiveForm slug={slug} poId={po.id} warehouses={d.warehouses}
              lines={lines.map((l: any) => ({
                id: l.id, description: l.description, uom: l.uom,
                ordered: l.qty, received: l.receivedQty ?? 0,
              }))} />
          </div>
        ) : (
          <div style={card}>
            <p style={{ margin: 0 }}>
              This order is <Pill status={po.status} /> and cannot be received
              {po.status === 'pending_approval' ? ' until the owner approves it' : ''}.{' '}
              <Link href={`/${slug}/purchasing/orders/${po.id}`} className="pur-link">Open <span className="mono">{po.number}</span></Link>
            </p>
          </div>
        )}
      </>
    );
  }

  const lines = d.grnLines.filter((l: any) => (l.goodsReceiptId ?? l.grnId) === grn.id);
  const warehouse = d.warehouses.find((w: any) => w.id === grn.warehouseId);
  return (
    <>
      <p style={{ margin: '0 0 8px' }}><Link href={`/${slug}/purchasing/receipts`} className="pur-link"><span aria-hidden="true">← </span>Receipts</Link></p>
      <PageHead title={`${grn.number} · ${supplierName(d, grn.supplierId)}`}
        sub={`Received ${fmtDate(grn.receivedDate)}${warehouse ? ` into ${warehouse.name}` : ''}${grn.deliveryNote ? ` · delivery note ${grn.deliveryNote}` : ''}`} />
      <TableWrap label="Receipt items" minWidth={640}>
        <thead><tr><th scope="col" style={th}>Item</th><th scope="col" style={thR}>Received</th><th scope="col" style={thR}>Rate</th><th scope="col" style={thR}>Value</th></tr></thead>
        <tbody>
          {lines.map((l: any) => (
            <tr key={l.id}>
              <td style={td}>{l.description}</td>
              <td style={tdR}>{fmtQty(l.qty)}{l.uom ? ` ${l.uom}` : ''}</td>
              <td style={tdR}>{fmtPKR(l.unitPriceMinor)}</td>
              <td style={tdR}>{fmtPKR(l.amountMinor)}</td>
            </tr>
          ))}
          <tr>
            <th scope="row" style={{ ...td, fontWeight: 700, textAlign: 'left' }} colSpan={3}>Total received</th>
            <td style={{ ...tdR, fontWeight: 700 }}>{fmtPKR(grn.totalMinor)}</td>
          </tr>
        </tbody>
      </TableWrap>
      <p style={{ ...muted, marginTop: 12 }}>
        Posted Dr Inventory / Cr GRNI {fmtPKR(grn.totalMinor)}.
        {po ? <> Against <Link href={`/${slug}/purchasing/orders/${po.id}`} className="pur-link mono">{po.number}</Link> — now <Pill status={po.status} />.</> : null}
      </p>
    </>
  );
}
