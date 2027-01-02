import Link from 'next/link';
import { notFound } from 'next/navigation';
import { fmtPKR } from '@tectonic/core';
import { poApprovalThresholdMinor } from '@tectonic/core/services/purchasing.actions';
import { ActionButton } from '../../client';
import { linesOfPo, loadPurchasing, supplierName } from '../../data';
import { PageHead, Pill, Stages, TableWrap, card, fmtDate, fmtQty, muted, sectionTitle, td, tdR, th, thR } from '../../ui';
import ActivityTimeline from '../../../../../components/ActivityTimeline';
import PrintLinks from '../../../../../components/documents/PrintLinks';

export default async function OrderPage({ params }: { params: Promise<{ tenant: string; id: string }> }) {
  const { tenant: slug, id } = await params;
  const d = await loadPurchasing(slug);
  const po: any = d.purchaseOrders.find((p: any) => p.id === id);
  if (!po) notFound();
  const lines = linesOfPo(d, po.id);
  const threshold = poApprovalThresholdMinor(d.store, d.tenant.id);
  const needsOwner = po.totalMinor > threshold;
  const isOwner = d.ctx.roleKey === 'owner';
  const receipts = d.goodsReceipts.filter((g: any) => (g.purchaseOrderId ?? g.poId) === po.id);
  const bills = d.supplierBills.filter((b: any) => (b.purchaseOrderId ?? b.poId) === po.id);
  const orderedQty = lines.reduce((a: number, l: any) => a + l.qty, 0);
  const receivedQty = lines.reduce((a: number, l: any) => a + (l.receivedQty ?? 0), 0);
  const billedQty = lines.reduce((a: number, l: any) => a + (l.billedQty ?? 0), 0);
  const paidMinor = bills.reduce((a: number, b: any) => a + (b.paidMinor ?? 0), 0);

  const stage = (done: boolean, current: boolean) => (done ? 'done' : current ? 'current' : 'todo') as 'done' | 'current' | 'todo';
  const steps = [
    { label: 'Draft', state: stage(po.status !== 'draft', po.status === 'draft') },
    { label: needsOwner ? 'Owner approval' : 'Approved', state: stage(!['draft', 'pending_approval', 'rejected'].includes(po.status), po.status === 'pending_approval'), caption: po.approvedByName ?? undefined },
    { label: 'Receiving', state: stage(receivedQty >= orderedQty && orderedQty > 0, receivedQty > 0 && receivedQty < orderedQty), caption: `${fmtQty(receivedQty)} of ${fmtQty(orderedQty)}` },
    { label: 'Billed', state: stage(billedQty >= orderedQty && orderedQty > 0, billedQty > 0 && billedQty < orderedQty) },
    { label: 'Paid', state: stage(bills.length > 0 && paidMinor >= bills.reduce((a: number, b: any) => a + b.totalMinor, 0), paidMinor > 0), caption: paidMinor ? fmtPKR(paidMinor) : undefined },
  ];

  return (
    <>
      <p style={{ margin: '0 0 8px' }}><Link href={`/${slug}/purchasing/orders`} className="pur-link"><span aria-hidden="true">← </span>Purchase orders</Link></p>
      <PageHead title={`${po.number} · ${supplierName(d, po.supplierId)}`}
        sub={`Ordered ${fmtDate(po.orderDate)}${po.expectedDate ? ` · expected ${fmtDate(po.expectedDate)}` : ''}${po.approvedByName ? ` · approved by ${po.approvedByName}` : ''}`}>
        {po.status === 'draft' && d.perms.create ? (
          <ActionButton action="purchasing.submitPo" payload={{ id: po.id }} primary>
            {needsOwner ? 'Send to owner for approval' : 'Submit order'}
          </ActionButton>
        ) : null}
        {po.status === 'pending_approval' ? (
          isOwner ? (
            <>
              <ActionButton action="purchasing.approvePo" payload={{ id: po.id }} primary>Approve order</ActionButton>
              <ActionButton action="purchasing.approvePo" payload={{ id: po.id, decision: 'reject' }}
                ariaLabel={`Reject ${po.number}`}
                confirmText={`Reject ${po.number}?`}>Reject</ActionButton>
            </>
          ) : (
            <span style={{ display: 'inline-flex', alignItems: 'center', minHeight: 'var(--control-md)', padding: '8px 16px', borderRadius: 'var(--radius-full)', background: 'var(--caution-fill)', color: 'var(--caution-text)', fontSize: 13, fontWeight: 600 }}>
              Waiting for the owner — this order is above {fmtPKR(threshold)}
            </span>
          )
        ) : null}
        {['approved', 'part_received', 'billed'].includes(po.status) && receivedQty < orderedQty && d.perms.receipt ? (
          <Link href={`/${slug}/purchasing/receipts/${po.id}`} aria-label={`Receive goods for ${po.number}`}
            className="pur-btn pur-btn--primary">
            Receive goods
          </Link>
        ) : null}
        <PrintLinks slug={slug} type="purchaseOrder" id={po.id} />
      </PageHead>

      <div style={{ ...card, marginBottom: 16 }}>
        <Stages steps={steps} />
        <p style={{ ...muted, margin: '12px 0 0' }}>
          Status <Pill status={po.status} /> · total {fmtPKR(po.totalMinor)}
          {needsOwner ? ` · above the ${fmtPKR(threshold)} approval threshold` : ` · within the ${fmtPKR(threshold)} approval threshold`}
          {po.rejectionReason ? ` · rejected: ${po.rejectionReason}` : ''}
        </p>
      </div>

      <h2 style={sectionTitle}>Items</h2>
      <TableWrap label="Order items" minWidth={760}>
        <thead>
          <tr><th scope="col" style={th}>Item</th><th scope="col" style={thR}>Ordered</th><th scope="col" style={thR}>Received</th><th scope="col" style={thR}>Billed</th><th scope="col" style={thR}>Rate</th><th scope="col" style={thR}>Amount</th></tr>
        </thead>
        <tbody>
          {lines.map((l: any) => (
            <tr key={l.id}>
              <td style={td}>{l.description}{l.sku ? <div style={muted} className="mono">{l.sku}</div> : null}</td>
              <td style={tdR}>{fmtQty(l.qty)}{l.uom ? ` ${l.uom}` : ''}</td>
              <td style={tdR}>{fmtQty(l.receivedQty ?? 0)}</td>
              <td style={tdR}>{fmtQty(l.billedQty ?? 0)}</td>
              <td style={tdR}>{fmtPKR(l.unitPriceMinor)}</td>
              <td style={tdR}>{fmtPKR(l.amountMinor)}</td>
            </tr>
          ))}
          <tr>
            <th scope="row" style={{ ...td, fontWeight: 700, textAlign: 'left' }} colSpan={5}>Total{po.taxMinor ? ` (incl. tax ${fmtPKR(po.taxMinor)})` : ''}</th>
            <td style={{ ...tdR, fontWeight: 700 }}>{fmtPKR(po.totalMinor)}</td>
          </tr>
        </tbody>
      </TableWrap>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 16, marginTop: 16 }}>
        <div style={card}>
          <h3 style={sectionTitle}>Goods receipts</h3>
          {receipts.length === 0 ? <p style={muted}>Nothing received yet.</p> : receipts.map((g: any) => (
            <p key={g.id} style={{ margin: '6px 0' }}>
              <Link href={`/${slug}/purchasing/receipts/${g.id}`} className="pur-link mono">{g.number}</Link>
              {' · '}{fmtDate(g.receivedDate)} · {fmtPKR(g.totalMinor)}
            </p>
          ))}
        </div>
        <div style={card}>
          <h3 style={sectionTitle}>Supplier bills</h3>
          {bills.length === 0 ? (
            <p style={muted}>No bill yet. <Link href={`/${slug}/purchasing/bills`} className="pur-link">Create one from this PO</Link> once goods arrive.</p>
          ) : bills.map((b: any) => (
            <p key={b.id} style={{ margin: '6px 0' }}>
              <Link href={`/${slug}/purchasing/bills`} className="pur-link mono">{b.number}</Link>
              {' · '}{fmtPKR(b.totalMinor)} · <Pill status={b.status} />
            </p>
          ))}
        </div>
      </div>
      <div style={{ ...card, marginTop: 16 }}><ActivityTimeline id={po.id} entity="purchaseOrder" label={po.number} /></div>
    </>
  );
}
