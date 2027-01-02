import Link from 'next/link';
import { notFound } from 'next/navigation';
import { fmtDate, fmtMoney, fmtQty, inv } from '../../_data';
import { EditProductButton } from '../../_client';
import ActivityTimeline from '../../../../../components/ActivityTimeline';

export default async function ProductPage({ params }: { params: Promise<{ tenant: string; id: string }> }) {
  const { tenant, id } = await params;
  const d = await inv(tenant);
  const p = d.productRows.find((x:any) => x.id === id);
  if (!p) notFound();
  const levels = d.levelRows.filter((r:any) => r.productId === id);
  const moves = d.moves.filter((m: any) => m.productId === id);
  const lots = d.store.all('lots', d.tenant.id).filter((l: any) => l.productId === id);
  return (<>
    <div className="inv-head">
      <div><div className="inv-small"><Link href={`/${tenant}/inventory/products`}>← Products</Link></div>
        <h1>{p.name}</h1>
        <div className="inv-sub mono">{p.sku} · {p.category} · stocked in {p.baseUom}{p.barcode ? ` · ${p.barcode}` : ''}</div></div>
      <div className="inv-actions">
        <EditProductButton tenant={tenant} product={p} customFields={d.customFields} categories={d.categories} />
        <Link className="inv-btn" href={`/${tenant}/inventory/movements`}>Adjust stock</Link>
        <Link className="inv-btn primary" href={`/${tenant}/inventory/transfers/new`}>Transfer</Link>
      </div>
    </div>
    <section className="inv-kpis">
      <div className="inv-kpi"><div className="l">On hand</div><div className="v">{fmtQty(p.onHand)} {p.baseUom}</div><div className="c">across {new Set(levels.map((r:any) => r.warehouseId ?? 'none')).size} location{new Set(levels.map((r:any) => r.warehouseId ?? 'none')).size === 1 ? '' : 's'}</div></div>
      <div className="inv-kpi"><div className="l">Reserved</div><div className="v">{fmtQty(p.reservedQty)}</div><div className="c">promised to orders</div></div>
      <div className="inv-kpi"><div className="l">Available</div><div className="v">{fmtQty(p.availableQty)}</div><div className="c">{p.low ? `below reorder point ${fmtQty(p.reorderPoint)}` : `reorder at ${fmtQty(p.reorderPoint)}`}</div></div>
      <div className="inv-kpi"><div className="l">Average cost</div><div className="v">{fmtMoney(p.costMinor)}</div><div className="c">per {p.baseUom} · value {fmtMoney(p.valueMinor)}</div></div>
    </section>
    <section className="inv-grid2">
      <div className="inv-panel"><h2>Stock by warehouse</h2><div className="psub">Moving average cost per location</div>
        {levels.length ? <div className="inv-tablewrap inv-tablewrap--flush" tabIndex={0} role="region" aria-label="Stock by warehouse table, scrollable"><table className="inv-table">
          <thead><tr><th scope="col">Warehouse</th><th scope="col">Lot</th><th scope="col" className="num">On hand</th><th scope="col" className="num">Available</th><th scope="col" className="num">Avg cost</th><th scope="col" className="num">Value</th></tr></thead>
          <tbody>{levels.map((r:any) => <tr key={r.id}><td>{r.warehouseName}</td><td>{r.lotCode ?? '—'}</td>
            <td className="num">{fmtQty(r.qty)}</td><td className="num">{fmtQty(r.availableQty)}</td>
            <td className="num">{fmtMoney(r.avgCostMinor)}</td><td className="num">{fmtMoney(r.valueMinor)}</td></tr>)}</tbody>
        </table></div> : <div className="inv-empty">No stock anywhere yet. Receive it from Movements.</div>}
        {lots.length > 0 && <p className="inv-mut">Lots: {lots.map((l: any) => l.code).join(', ')}</p>}
      </div>
      <div className="inv-panel"><h2>Details</h2><div className="psub">Price, cost and custom fields</div>
        <dl className="inv-kv">
          <dt>Sale price</dt><dd>{fmtMoney(p.salePriceMinor)} / {p.baseUom}</dd>
          <dt>Average cost</dt><dd>{fmtMoney(p.costMinor)} / {p.baseUom}</dd>
          <dt>Margin</dt><dd>{p.salePriceMinor ? `${Math.round(((p.salePriceMinor - p.costMinor) / p.salePriceMinor) * 100)}%` : '—'}</dd>
          <dt>Tax rate</dt><dd>{p.taxRate > 1 ? p.taxRate : Math.round(p.taxRate * 10000) / 100}%</dd>
          <dt>Reorder</dt><dd>at {fmtQty(p.reorderPoint)}, order {fmtQty(p.reorderQty || 0)}</dd>
          <dt>Track lots</dt><dd>{p.trackLots ? 'Yes' : 'No'}</dd>
          <dt>Status</dt><dd>{p.status}</dd>
          {(p.uomConversions ?? []).map((c: any) => <div key={c.uom} style={{ display: 'contents' }}>
            <dt>1 {c.uom}</dt><dd>= {fmtQty(c.factor)} {p.baseUom}</dd></div>)}
          {d.customFields.map((cf) => <div key={cf.key} style={{ display: 'contents' }}>
            <dt>{cf.label}</dt><dd>{p.custom?.[cf.key] === undefined ? '—' : typeof p.custom[cf.key] === 'boolean' ? (p.custom[cf.key] ? 'Yes' : 'No') : `${p.custom[cf.key]}${cf.unit ? ` ${cf.unit}` : ''}`}</dd></div>)}
        </dl>
      </div>
    </section>
    <section className="inv-panel"><h2>Movements</h2><div className="psub">Every quantity change for this product, newest first</div>
      {moves.length ? <div className="inv-tablewrap inv-tablewrap--flush" tabIndex={0} role="region" aria-label="Product movements table, scrollable"><table className="inv-table">
        <thead><tr><th scope="col">When</th><th scope="col">Reference</th><th scope="col">Type</th><th scope="col">Warehouse</th><th scope="col" className="num">Qty</th><th scope="col" className="num">Unit cost</th><th scope="col" className="num">Balance</th><th scope="col">By</th></tr></thead>
        <tbody>{moves.slice(0, 50).map((m: any) => <tr key={m.id}>
          <td>{fmtDate(m.date ?? m.createdAt)}</td><td className="mono">{m.number}</td><td>{m.type}</td>
          <td>{m.type === 'transfer' ? `${d.whName(m.fromWarehouseId)} → ${d.whName(m.toWarehouseId)}` : d.whName(m.warehouseId)}</td>
          <td className="num">{(m.qty ?? 0) > 0 ? '+' : ''}{fmtQty(m.qty ?? 0)}</td>
          <td className="num">{fmtMoney(m.unitCostMinor ?? m.avgCostMinor ?? 0)}</td>
          <td className="num">{m.balanceAfter === undefined ? '—' : fmtQty(m.balanceAfter)}</td>
          <td>{d.userName(m.createdBy)}</td></tr>)}</tbody></table></div>
      : <div className="inv-empty">No movements yet for this product.</div>}
    </section>
    <section className="inv-panel"><ActivityTimeline id={p.id} entity="product" label={p.name} /></section>
  </>);
}
