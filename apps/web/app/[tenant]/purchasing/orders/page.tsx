import Link from 'next/link';
import { fmtPKR } from '@tectonic/core';
import { poApprovalThresholdMinor } from '@tectonic/core/services/purchasing.actions';
import { PoForm } from '../client';
import { linesOfPo, loadPurchasing, supplierName } from '../data';
import { Empty, PageHead, Pill, Progress, TableWrap, fmtDate, fmtQty, muted, td, tdR, th, thR } from '../ui';

export default async function OrdersPage({ params }: { params: Promise<{ tenant: string }> }) {
  const { tenant: slug } = await params;
  const d = await loadPurchasing(slug);
  const threshold = poApprovalThresholdMinor(d.store, d.tenant.id);
  const open = d.purchaseOrders.filter((p: any) => ['approved', 'part_received'].includes(p.status));
  const toApprove = d.purchaseOrders.filter((p: any) => p.status === 'pending_approval');
  const today = new Date().toISOString().slice(0, 10);

  return (
    <>
      <PageHead title="Purchase orders"
        sub={`${open.length} open · ${fmtPKR(open.reduce((a: number, p: any) => a + p.totalMinor, 0))} to receive${toApprove.length ? ` · ${toApprove.length} waiting for the owner` : ''}`}>
        {d.perms.create ? <PoForm slug={slug} suppliers={d.suppliers} products={d.products} warehouses={d.warehouses} thresholdLabel={fmtPKR(threshold)} /> : null}
      </PageHead>
      {d.purchaseOrders.length === 0 ? (
        <Empty text="No purchase orders yet. Create one here, or award an RFQ and the draft PO writes itself." />
      ) : (
        <TableWrap label="Purchase orders" minWidth={820}>
          <thead>
            <tr><th scope="col" style={th}>PO</th><th scope="col" style={th}>Supplier</th><th scope="col" style={th}>Ordered</th><th scope="col" style={th}>Expected</th><th scope="col" style={th}>Received</th><th scope="col" style={thR}>Amount</th><th scope="col" style={th}>Status</th></tr>
          </thead>
          <tbody>
            {d.purchaseOrders.map((p: any) => {
              const lines = linesOfPo(d, p.id);
              const orderedQty = lines.reduce((a: number, l: any) => a + l.qty, 0);
              const receivedQty = lines.reduce((a: number, l: any) => a + (l.receivedQty ?? 0), 0);
              const late = p.expectedDate && p.expectedDate < today && ['approved', 'part_received'].includes(p.status);
              return (
                <tr key={p.id}>
                  <td style={td}><Link href={`/${slug}/purchasing/orders/${p.id}`} className="pur-link mono">{p.number}</Link></td>
                  <td style={td}>{supplierName(d, p.supplierId)}
                    <div style={muted}>{lines.map((l: any) => l.description).join(', ')}</div></td>
                  <td style={td}>{fmtDate(p.orderDate)}</td>
                  <td style={{ ...td, ...(late ? { color: 'var(--danger-text)', fontWeight: 600 } : {}) }}>
                    {fmtDate(p.expectedDate)}{late ? ' · late' : ''}
                  </td>
                  <td style={td}>
                    <Progress pct={orderedQty ? (receivedQty / orderedQty) * 100 : 0}
                      label={`${fmtQty(receivedQty)} of ${fmtQty(orderedQty)}`} />
                  </td>
                  <td style={tdR}>{fmtPKR(p.totalMinor)}</td>
                  <td style={td}><Pill status={p.status} /></td>
                </tr>
              );
            })}
          </tbody>
        </TableWrap>
      )}
    </>
  );
}
