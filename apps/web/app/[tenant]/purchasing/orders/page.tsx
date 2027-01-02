import DataGrid from '../../../../components/DataGrid';
import { fmtPKR } from '@tectonic/core';
import { poApprovalThresholdMinor } from '@tectonic/core/services/purchasing.actions';
import { PoForm } from '../client';
import { linesOfPo, loadPurchasing, supplierName } from '../data';
import { Empty, PageHead, fmtQty } from '../ui';

export default async function OrdersPage({ params }: { params: Promise<{ tenant: string }> }) {
  const { tenant: slug } = await params;
  const d = await loadPurchasing(slug);
  const threshold = poApprovalThresholdMinor(d.store, d.tenant.id);
  const open = d.purchaseOrders.filter((p: any) => ['approved', 'part_received'].includes(p.status));
  const toApprove = d.purchaseOrders.filter((p: any) => p.status === 'pending_approval');
  const today = new Date().toISOString().slice(0, 10);
  const isOwner = d.ctx.roleKey === 'owner';

  return (
    <>
      <PageHead title="Purchase orders"
        sub={`${open.length} open · ${fmtPKR(open.reduce((a: number, p: any) => a + p.totalMinor, 0))} to receive${toApprove.length ? ` · ${toApprove.length} waiting for the owner` : ''}`}>
        {d.perms.create ? <PoForm slug={slug} suppliers={d.suppliers} products={d.products} warehouses={d.warehouses} thresholdLabel={fmtPKR(threshold)} /> : null}
      </PageHead>
      {d.purchaseOrders.length === 0 ? (
        <Empty text="No purchase orders yet. Create one here, or award an RFQ and the draft PO writes itself." />
      ) : (
        <DataGrid list="purchasing.orders" caption="Purchase orders" exportName="purchase-orders"
          columns={[
            { key: 'number', label: 'PO', href: `/${slug}/purchasing/orders/{id}` },
            { key: 'supplier', label: 'Supplier', sub: 'items' },
            { key: 'orderDate', label: 'Ordered', type: 'date' },
            { key: 'expectedDate', label: 'Expected', type: 'date', sub: 'lateNote' },
            { key: 'received', label: 'Received', align: 'right' },
            { key: 'totalMinor', label: 'Amount', type: 'money', align: 'right' },
            { key: 'status', label: 'Status', type: 'status' },
          ]}
          filters={[{ key: 'status', label: 'Status' }, { key: 'supplier', label: 'Supplier' }, { key: 'late', label: 'Delivery', options: [{ value: 'late', label: 'Late' }, { value: 'on_time', label: 'On time' }] }]}
          bulk={isOwner || d.perms.approve ? [
            { action: 'purchasing.approvePo', label: 'Approve', idsKey: 'id', each: true, only: { key: 'status', values: ['pending_approval', 'draft'] }, confirm: 'Approve {n} purchase order(s)?' },
          ] : []}
          rowActions={[
            { label: 'Print', icon: 'print', href: `/print/${slug}/purchaseOrder/{id}`, newTab: true },
            { label: 'Download PDF', icon: 'pdf', href: `/print/${slug}/purchaseOrder/{id}?auto=1`, newTab: true },
            ...(isOwner || d.perms.approve ? [{ label: 'Approve', icon: 'check' as const, action: { name: 'purchasing.approvePo', input: { id: '{id}' } }, only: { key: 'status', values: ['pending_approval'] }, confirm: 'Approve {number}?' }] : []),
          ]}
          rows={d.purchaseOrders.map((p: any) => {
            const lines = linesOfPo(d, p.id);
            const orderedQty = lines.reduce((a: number, l: any) => a + l.qty, 0);
            const receivedQty = lines.reduce((a: number, l: any) => a + (l.receivedQty ?? 0), 0);
            const late = !!p.expectedDate && p.expectedDate < today && ['approved', 'part_received'].includes(p.status);
            return {
              id: p.id, number: p.number, supplier: supplierName(d, p.supplierId), items: lines.map((l: any) => l.description).join(', '),
              orderDate: p.orderDate || null, expectedDate: p.expectedDate || null, lateNote: late ? 'Late' : null,
              late: late ? 'late' : 'on_time', received: `${fmtQty(receivedQty)} of ${fmtQty(orderedQty)}`,
              totalMinor: p.totalMinor, status: p.status,
            };
          })} />
      )}
    </>
  );
}
