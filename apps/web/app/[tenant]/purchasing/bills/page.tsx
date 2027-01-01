import Link from 'next/link';
import { fmtPKR } from '@tectonic/core';
import { ActionButton, CreateBillForm, PayBillsBar } from '../client';
import { linesOfPo, loadPurchasing, poOf, supplierName } from '../data';
import { Empty, PageHead, Pill, TableWrap, card, fmtDate, muted, sectionTitle, td, tdR, th, thR } from '../ui';

export default async function BillsPage({ params }: { params: Promise<{ tenant: string }> }) {
  const { tenant: slug } = await params;
  const d = await loadPurchasing(slug);
  const variance = d.supplierBills.filter((b: any) => b.matchStatus === 'variance' && b.status !== 'paid');
  const matched = d.supplierBills.filter((b: any) => b.matchStatus === 'matched' && b.status !== 'paid');
  const billablePos = d.purchaseOrders
    .filter((p: any) => linesOfPo(d, p.id).some((l: any) => (l.receivedQty ?? 0) > (l.billedQty ?? 0)))
    .map((p: any) => ({ id: p.id, label: `${p.number} · ${supplierName(d, p.supplierId)} · ${fmtPKR(p.totalMinor)}` }));

  return (
    <>
      <PageHead title="Supplier bills"
        sub={`3-way match: purchase order · goods received · bill · ${variance.length} need a look, ${matched.length} matched`}>
        {d.perms.bill ? <CreateBillForm pos={billablePos} primary={!d.perms.pay} /> : null}
      </PageHead>

{d.perms.pay ? (
      <div style={{ ...card, marginBottom: 16 }}>
        <h2 style={sectionTitle}>Pay matched bills</h2>
        <PayBillsBar bills={d.supplierBills
          .filter((b: any) => b.totalMinor - (b.paidMinor ?? 0) > 0)
          .map((b: any) => ({
            id: b.id,
            label: `${b.number} · ${supplierName(d, b.supplierId)} · due ${fmtDate(b.dueDate)}`,
            outstandingLabel: fmtPKR(b.totalMinor - (b.paidMinor ?? 0)),
            variance: b.matchStatus === 'variance',
          }))} />
        {variance.length ? (
          <p style={{ ...muted, margin: '10px 0 0' }}>
            Bills with a variance cannot be paid until the match is resolved — that is the 3-way match doing its job.
          </p>
        ) : null}
      </div>
      ) : null}

      {d.supplierBills.length === 0 ? (
        <Empty text="No supplier bills yet. Receive goods against a PO, then create the bill from it." />
      ) : (
        <TableWrap label="Supplier bills" minWidth={980}>
          <thead>
            <tr>
              <th scope="col" style={th}>Bill</th><th scope="col" style={th}>Supplier</th><th scope="col" style={th}>PO</th><th scope="col" style={th}>3-way match</th>
              <th scope="col" style={th}>Due</th><th scope="col" style={thR}>Amount</th><th scope="col" style={thR}>Outstanding</th><th scope="col" style={th}>Status</th><th scope="col" style={th}>Action</th>
            </tr>
          </thead>
          <tbody>
            {[...d.supplierBills].sort((a: any, b: any) =>
              (a.matchStatus === 'variance' ? 0 : 1) - (b.matchStatus === 'variance' ? 0 : 1)).map((b: any) => {
              const po = poOf(d, b.purchaseOrderId ?? b.poId);
              const outstanding = b.totalMinor - (b.paidMinor ?? 0);
              return (
                <tr key={b.id}>
                  <td style={td}><span className="mono">{b.number}</span>
                    {b.supplierInvoiceNo ? <div style={muted}>Supplier invoice {b.supplierInvoiceNo}</div> : null}</td>
                  <td style={td}>{supplierName(d, b.supplierId)}</td>
                  <td style={td}>{po ? <Link href={`/${slug}/purchasing/orders/${po.id}`} className="pur-link mono">{po.number}</Link> : '—'}</td>
                  <td style={td}>
                    <Pill status={b.matchStatus ?? 'matched'} />
                    {(b.varianceReasons ?? []).length ? (
                      <div style={{ color: 'var(--danger-text)', fontSize: 13 }}>{b.varianceReasons.join('; ')}</div>
                    ) : null}
                  </td>
                  <td style={td}>{fmtDate(b.dueDate)}</td>
                  <td style={tdR}>{fmtPKR(b.totalMinor)}</td>
                  <td style={tdR}>{fmtPKR(outstanding)}</td>
                  <td style={td}><Pill status={b.status} /></td>
                  <td style={td}>
                    <span style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      {d.perms.bill ? <ActionButton action="purchasing.matchBill" payload={{ id: b.id }}
                        ariaLabel={`Re-run match for ${b.number}`}>Re-run match</ActionButton> : null}
                      {outstanding > 0 && b.matchStatus !== 'variance' && d.perms.pay ? (
                        <ActionButton action="purchasing.payBills" payload={{ billIds: [b.id], method: 'bank' }}
                          ariaLabel={`Pay ${b.number}`}
                          confirmText={`Pay ${fmtPKR(outstanding)} for ${b.number} from bank?`}>Pay</ActionButton>
                      ) : null}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </TableWrap>
      )}
    </>
  );
}
