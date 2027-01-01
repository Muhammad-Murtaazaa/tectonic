import Link from 'next/link';
import { fmtPKR } from '@tectonic/core';
import { ActionButton, RequisitionForm } from '../client';
import { loadPurchasing } from '../data';
import { Empty, PageHead, Pill, TableWrap, fmtDate, fmtQty, muted, td, tdR, th, thR } from '../ui';

export default async function RequisitionsPage({ params }: { params: Promise<{ tenant: string }> }) {
  const { tenant: slug } = await params;
  const d = await loadPurchasing(slug);
  const toApprove = d.requisitions.filter((r: any) => r.status === 'pending_approval');

  return (
    <>
      <PageHead title="Requisitions"
        sub={`Requests from departments, before they become purchase orders · ${toApprove.length} to approve`}>
        {d.perms.create ? <RequisitionForm products={d.products} /> : null}
      </PageHead>
      {d.requisitions.length === 0 ? (
        <Empty text="No requisitions yet. Ask for what a department needs and it will wait here for approval." />
      ) : (
        <TableWrap label="Requisitions" minWidth={880}>
          <thead>
            <tr>
              <th scope="col" style={th}>Request</th><th scope="col" style={th}>Item</th><th scope="col" style={th}>Department</th>
              <th scope="col" style={th}>Requested by</th><th scope="col" style={th}>Needed by</th><th scope="col" style={thR}>Estimate</th>
              <th scope="col" style={th}>Status</th><th scope="col" style={th}>Action</th>
            </tr>
          </thead>
          <tbody>
            {d.requisitions.map((r: any) => (
              <tr key={r.id}>
                <td style={td} className="mono">{r.number}</td>
                <td style={td}>
                  {r.title}
                  <div style={muted}>
                    {(r.lines ?? []).map((l: any) => `${fmtQty(l.qty)}${l.uom ? ` ${l.uom}` : ''} · ${l.description}`).join('; ')}
                    {r.notes ? ` — ${r.notes}` : ''}
                  </div>
                </td>
                <td style={td}>{r.department ?? '—'}</td>
                <td style={td}>{r.requestedBy ?? '—'}</td>
                <td style={td}>{fmtDate(r.neededBy)}</td>
                <td style={tdR}>{fmtPKR(r.estimateMinor ?? 0)}</td>
                <td style={td}><Pill status={r.status} /></td>
                <td style={td}>
                  {r.status === 'pending_approval' && d.perms.approve ? (
                    <span style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      <ActionButton action="purchasing.approveRequisition" payload={{ id: r.id }}
                        ariaLabel={`Approve ${r.number}`}>Approve</ActionButton>
                      <ActionButton action="purchasing.approveRequisition" payload={{ id: r.id, decision: 'reject' }}
                        ariaLabel={`Reject ${r.number}`}
                        confirmText={`Reject ${r.number}?`}>Reject</ActionButton>
                    </span>
                  ) : r.purchaseOrderId ? (
                    <Link href={`/${slug}/purchasing/orders/${r.purchaseOrderId}`} className="pur-link"
                      aria-label={`View purchase order for ${r.number}`}>View PO</Link>
                  ) : r.status === 'approved' ? (
                    <Link href={`/${slug}/purchasing/orders`} className="pur-link"
                      aria-label={`Create purchase order for ${r.number}`}>Create PO</Link>
                  ) : <span style={muted}>—</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </TableWrap>
      )}
    </>
  );
}
