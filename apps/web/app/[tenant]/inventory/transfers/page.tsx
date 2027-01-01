import Link from 'next/link';
import { fmtDate, fmtQty, inv } from '../_data';

export default async function TransfersPage({ params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params;
  const d = await inv(tenant);
  return (<>
    <div className="inv-head"><div><h1>Transfers</h1>
      <div className="inv-sub">Stock moved between warehouses at average cost</div></div>
      <div className="inv-actions"><Link className="inv-btn primary" href={`/${tenant}/inventory/transfers/new`}>New transfer</Link></div></div>
    <div className="inv-tablewrap" tabIndex={0} role="region" aria-label="Transfers table, scrollable"><table className="inv-table">
      <thead><tr><th scope="col">Reference</th><th scope="col">When</th><th scope="col">From → to</th><th scope="col">Lines</th><th scope="col">Status</th><th scope="col">By</th></tr></thead>
      <tbody>{d.transfers.map((t: any) => <tr key={t.id}>
        <td className="mono">{t.number}</td><td>{fmtDate(t.date ?? t.createdAt)}</td>
        <td>{d.whName(t.fromWarehouseId)} → {d.whName(t.toWarehouseId)}</td>
        <td>{(t.lines ?? []).map((l: any) => `${l.name ?? l.sku} × ${fmtQty(l.qty)}`).join(', ') || '—'}{t.note ? <div className="inv-small">{t.note}</div> : null}</td>
        <td><span className="inv-pill positive">{t.status}</span></td><td>{d.userName(t.createdBy)}</td></tr>)}
        {!d.transfers.length && <tr><td colSpan={6}><div className="inv-empty">No transfers yet. Move stock between warehouses with New transfer.</div></td></tr>}
      </tbody></table></div>
  </>);
}
