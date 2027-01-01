import Link from 'next/link';
import { fmtDate, fmtMoney, fmtQty, inv } from '../_data';
import { MoveForm } from '../_client';

export default async function MovementsPage({ params, searchParams }: {
  params: Promise<{ tenant: string }>; searchParams: Promise<{ q?: string; type?: string }>;
}) {
  const { tenant } = await params; const sp = await searchParams;
  const d = await inv(tenant);
  const q = (sp.q ?? '').toLowerCase();
  const rows = d.moves.filter((m: any) => {
    const p = d.prodById.get(m.productId);
    return (!sp.type || m.type === sp.type) &&
      (!q || `${p?.name ?? ''} ${p?.sku ?? ''} ${m.number ?? ''}`.toLowerCase().includes(q));
  });
  return (<>
    <div className="inv-head"><div><h1>Stock movements</h1>
      <div className="inv-sub">Every quantity change, newest first · {d.moves.length} recorded. Moves are never edited; corrections are new moves.</div></div>
      <div className="inv-actions"><Link className="inv-btn" href={`/${tenant}/inventory/transfers/new`}>New transfer</Link></div></div>
    <MoveForm products={d.productRows} warehouses={d.warehouses} />
    <form className="inv-toolbar" method="get">
      <input className="inv-input" type="search" autoComplete="off" name="q" defaultValue={sp.q ?? ''} placeholder="Search item, SKU or reference" aria-label="Search movements" />
      <select className="inv-select" name="type" defaultValue={sp.type ?? ''} aria-label="Filter by movement type">
        <option value="">All types</option><option value="receive">Receipts</option><option value="issue">Issues</option>
        <option value="transfer">Transfers</option><option value="adjust">Adjustments</option>
      </select>
      <button className="inv-btn" type="submit">Filter</button>
    </form>
    <div className="inv-tablewrap" tabIndex={0} role="region" aria-label="Stock movements table, scrollable"><table className="inv-table">
      <thead><tr><th scope="col">When</th><th scope="col">Reference</th><th scope="col">Type</th><th scope="col">Item</th><th scope="col">From → to</th>
        <th scope="col" className="num">Qty</th><th scope="col" className="num">Unit cost</th><th scope="col" className="num">Value</th><th scope="col">Source</th><th scope="col">By</th></tr></thead>
      <tbody>{rows.slice(0, 200).map((m: any) => { const p = d.prodById.get(m.productId); return (
        <tr key={m.id}><td>{fmtDate(m.date ?? m.createdAt)}</td><td className="mono">{m.number}</td>
          <td><span className={`inv-pill ${m.type === 'receive' ? 'positive' : m.type === 'issue' ? 'warning' : ''}`}>{m.type}</span></td>
          <td>{p ? <Link href={`/${tenant}/inventory/products/${p.id}`} className="inv-rowlink">{p.name}</Link> : 'Product'}
            <div className="inv-small mono">{p?.sku ?? ''}{m.lotCode ? ` · lot ${m.lotCode}` : ''}</div></td>
          <td>{m.type === 'transfer' ? `${d.whName(m.fromWarehouseId)} → ${d.whName(m.toWarehouseId)}`
            : m.type === 'receive' ? `→ ${d.whName(m.warehouseId)}` : `${d.whName(m.warehouseId)} →`}</td>
          <td className="num">{(m.qty ?? 0) > 0 ? '+' : ''}{fmtQty(m.qty ?? 0)} {p?.baseUom ?? ''}
            {m.qtyEntered !== undefined && m.uom ? <div className="inv-small">entered {fmtQty(m.qtyEntered)} {m.uom}</div> : null}</td>
          <td className="num">{fmtMoney(m.unitCostMinor ?? m.avgCostMinor ?? 0)}</td>
          <td className="num">{fmtMoney(m.valueMinor ?? m.costMinor ?? 0)}</td>
          <td className="inv-mut">{m.sourceType ?? 'manual'}{m.reason ? ` · ${m.reason}` : ''}</td>
          <td>{d.userName(m.createdBy)}</td></tr>); })}
        {!rows.length && <tr><td colSpan={10}><div className="inv-empty">No movements match.</div></td></tr>}
      </tbody></table></div>
  </>);
}
