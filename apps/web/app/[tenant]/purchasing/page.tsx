import Link from 'next/link';
import { fmtPKR } from '@tectonic/core';
import { poApprovalThresholdMinor } from '@tectonic/core/services/purchasing.actions';
import { PoForm, RequisitionForm } from './client';
import { linesOfPo, loadPurchasing, supplierName } from './data';
import { Empty, Kpi, PageHead, Pill, TableWrap, fmtDate, muted, sectionTitle, td, tdR, th, thR } from './ui';

export default async function PurchasingDashboard({ params }: { params: Promise<{ tenant: string }> }) {
  const { tenant: slug } = await params;
  const d = await loadPurchasing(slug);
  const threshold = poApprovalThresholdMinor(d.store, d.tenant.id);
  const open = d.purchaseOrders.filter((p: any) => ['approved', 'part_received', 'billed'].includes(p.status) && linesOfPo(d, p.id).some((l: any) => (l.receivedQty ?? 0) < l.qty));
  const toApprove = d.purchaseOrders.filter((p: any) => p.status === 'pending_approval');
  const reqToApprove = d.requisitions.filter((r: any) => r.status === 'pending_approval');
  const variance = d.supplierBills.filter((b: any) => b.matchStatus === 'variance' && b.status !== 'paid');
  const payable = d.supplierBills.reduce((a: number, b: any) => a + Math.max(0, b.totalMinor - (b.paidMinor ?? 0)), 0);
  const monthSpend = d.supplierBills
    .filter((b: any) => String(b.billDate).slice(0, 7) === new Date().toISOString().slice(0, 7))
    .reduce((a: number, b: any) => a + b.totalMinor, 0);
  const base = `/${slug}/purchasing`;

  return (
    <>
      <PageHead title="Purchasing overview"
        sub={`${d.suppliers.filter((s: any) => s.status !== 'blocked').length} suppliers active · orders above ${fmtPKR(threshold)} need the owner's approval`}>
        {d.perms.create ? <RequisitionForm products={d.products} primary={false} /> : null}
        {d.perms.create ? <PoForm slug={slug} suppliers={d.suppliers} products={d.products} warehouses={d.warehouses} thresholdLabel={fmtPKR(threshold)} /> : null}
      </PageHead>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(220px, 100%), 1fr))', gap: 12, marginBottom: 24 }}>
        <Kpi label="Billed this month" value={fmtPKR(monthSpend)} caption={`${d.supplierBills.length} bills on record`} />
        <Kpi label="Open purchase orders" value={fmtPKR(open.reduce((a: number, p: any) => a + p.totalMinor, 0))} caption={`${open.length} orders to receive`} />
        <Kpi label="Waiting for approval" value={String(toApprove.length + reqToApprove.length)}
          caption={`${toApprove.length} POs · ${reqToApprove.length} requisitions`} />
        <Kpi label="Payable to suppliers" value={fmtPKR(payable)} caption={variance.length ? `${variance.length} bills with a match variance` : 'No match variances'} />
      </div>

      <h2 style={sectionTitle}>Needs attention</h2>
      {toApprove.length + reqToApprove.length + variance.length === 0 ? (
        <Empty text="Nothing is waiting on you. Requisitions, PO approvals and bill variances will land here." />
      ) : (
        <TableWrap label="Needs attention" minWidth={720}>
          <thead><tr><th scope="col" style={th}>Item</th><th scope="col" style={th}>Detail</th><th scope="col" style={thR}>Amount</th><th scope="col" style={th}>Status</th></tr></thead>
          <tbody>
            {toApprove.map((p: any) => (
              <tr key={p.id}>
                <td style={td}><Link href={`${base}/orders/${p.id}`} className="pur-link mono">{p.number}</Link></td>
                <td style={td}>{supplierName(d, p.supplierId)}<div style={muted}>Above {fmtPKR(threshold)} — owner approval</div></td>
                <td style={tdR}>{fmtPKR(p.totalMinor)}</td>
                <td style={td}><Pill status={p.status} /></td>
              </tr>
            ))}
            {reqToApprove.map((r: any) => (
              <tr key={r.id}>
                <td style={td}><Link href={`${base}/requisitions`} className="pur-link mono">{r.number}</Link></td>
                <td style={td}>{r.title}<div style={muted}>{r.department ?? 'No department'} · needed {fmtDate(r.neededBy)}</div></td>
                <td style={tdR}>{fmtPKR(r.estimateMinor ?? 0)}</td>
                <td style={td}><Pill status={r.status} /></td>
              </tr>
            ))}
            {variance.map((b: any) => (
              <tr key={b.id}>
                <td style={td}><Link href={`${base}/bills`} className="pur-link mono">{b.number}</Link></td>
                <td style={td}>{supplierName(d, b.supplierId)}<div style={muted}>{(b.varianceReasons ?? []).join('; ')}</div></td>
                <td style={tdR}>{fmtPKR(b.totalMinor)}</td>
                <td style={td}><Pill status="variance" /></td>
              </tr>
            ))}
          </tbody>
        </TableWrap>
      )}

      <h2 style={{ ...sectionTitle, marginTop: 24 }}>Recent purchase orders</h2>
      {d.purchaseOrders.length === 0 ? (
        <Empty text="No purchase orders yet. Create one, or start from a requisition or an RFQ." />
      ) : (
        <TableWrap label="Recent purchase orders" minWidth={720}>
          <thead><tr><th scope="col" style={th}>PO</th><th scope="col" style={th}>Supplier</th><th scope="col" style={th}>Ordered</th><th scope="col" style={thR}>Amount</th><th scope="col" style={th}>Status</th></tr></thead>
          <tbody>
            {d.purchaseOrders.slice(0, 8).map((p: any) => (
              <tr key={p.id}>
                <td style={td}><Link href={`${base}/orders/${p.id}`} className="pur-link mono">{p.number}</Link></td>
                <td style={td}>{supplierName(d, p.supplierId)}</td>
                <td style={td}>{fmtDate(p.orderDate)}</td>
                <td style={tdR}>{fmtPKR(p.totalMinor)}</td>
                <td style={td}><Pill status={p.status} /></td>
              </tr>
            ))}
          </tbody>
        </TableWrap>
      )}
    </>
  );
}
