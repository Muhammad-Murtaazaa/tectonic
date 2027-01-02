import Link from 'next/link';
import DataGrid from '../../../../components/DataGrid';
import { fmtMoney, fmtQty, inv } from '../_data';

export default async function StockPage({ params, searchParams }: {
  params: Promise<{ tenant: string }>; searchParams: Promise<{ q?: string; warehouse?: string; low?: string }>;
}) {
  const { tenant } = await params; const sp = await searchParams;
  const d = await inv(tenant);
  const q = (sp.q ?? '').toLowerCase();
  let rows = d.levelRows.filter((r:any) =>
    (!q || `${r.name} ${r.sku} ${r.category}`.toLowerCase().includes(q)) &&
    (!sp.warehouse || r.warehouseId === sp.warehouse));
  if (sp.low) {
    const totals = new Map<string, number>();
    for (const r of d.levelRows) totals.set(r.productId, (totals.get(r.productId) ?? 0) + r.qty);
    rows = rows.filter((r:any) => r.reorderPoint > 0 && (totals.get(r.productId) ?? 0) <= r.reorderPoint);
  }
  const totalValue = rows.reduce((a:any,r:any) => a + r.valueMinor, 0);
  // Matrix: product x warehouse.
  const hasNoWarehouse = d.levelRows.some((r:any) => !r.warehouseId && r.qty !== 0);
  const matrix = d.productRows.map((p:any) => ({
    p,
    cells: d.warehouses.map((w: any) => d.onHand(p.id, w.id)),
    noWarehouse: d.levelRows.filter((r:any) => r.productId === p.id && !r.warehouseId)
      .reduce((a:number, r:any) => a + r.qty, 0),
  })).filter(({ p }) => (!q || `${p.name} ${p.sku} ${p.category}`.toLowerCase().includes(q)) && (!sp.low || p.low));
  return (<>
    <div className="inv-head"><div><h1>Stock levels</h1>
      <div className="inv-sub">By location · {fmtMoney(totalValue)} shown · valued at average cost</div></div>
      <div className="inv-actions"><Link className="inv-btn primary" href={`/${tenant}/inventory/transfers/new`}>Rebalance stock</Link></div></div>
    <form className="inv-toolbar" method="get">
      <input className="inv-input" type="search" autoComplete="off" name="q" defaultValue={sp.q ?? ''} placeholder="Search item, SKU or category" aria-label="Search stock" />
      <select className="inv-select" name="warehouse" defaultValue={sp.warehouse ?? ''} aria-label="Filter by warehouse">
        <option value="">All warehouses</option>
        {d.warehouses.map((w: any) => <option key={w.id} value={w.id}>{w.name}</option>)}
      </select>
      <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <input className="inv-check" type="checkbox" name="low" value="1" defaultChecked={!!sp.low} /> Below reorder point only</label>
      <button className="inv-btn" type="submit">Filter</button>
      {(sp.q || sp.warehouse || sp.low) && <Link className="inv-btn" href={`/${tenant}/inventory/stock`}>Clear</Link>}
    </form>
    {d.warehouses.length > 0 && <section className="inv-panel"><h2>Quantity by warehouse</h2>
      <div className="psub">On hand per item and location</div>
      <div className="inv-tablewrap inv-tablewrap--flush" tabIndex={0} role="region" aria-label="Quantity by warehouse table, scrollable"><table className="inv-table">
        <thead><tr><th scope="col">Item</th>{d.warehouses.map((w: any) => <th scope="col" key={w.id} className="num">{w.name}</th>)}{hasNoWarehouse && <th scope="col" className="num">No warehouse</th>}<th scope="col" className="num">Total</th></tr></thead>
        <tbody>{matrix.map(({ p, cells, noWarehouse }) => <tr key={p.id}>
          <td><Link href={`/${tenant}/inventory/products/${p.id}`} className="inv-rowlink">{p.name}</Link>
            <div className="inv-small mono">{p.sku}</div></td>
          {cells.map((c, i) => <td key={i} className="num">{fmtQty(c)}</td>)}
          {hasNoWarehouse && <td className="num">{fmtQty(noWarehouse)}</td>}
          <td className="num"><strong>{fmtQty(p.onHand)} {p.baseUom}</strong>{p.low && <> <span className="inv-pill danger">Low</span></>}</td>
        </tr>)}</tbody></table></div>
    </section>}
    <section className="inv-panel"><h2>Stock by location</h2><div className="psub">One row per item, warehouse and lot</div>
      <DataGrid list="inventory.stock" caption="Stock levels" exportName="stock-levels"
        columns={[
          { key: 'name', label: 'Item', href: `/${tenant}/inventory/products/{productId}`, sub: 'code' },
          { key: 'warehouseName', label: 'Warehouse' },
          { key: 'lotCode', label: 'Lot' },
          { key: 'category', label: 'Category', hidden: true },
          { key: 'qty', label: 'On hand', type: 'number', align: 'right', sub: 'baseUom' },
          { key: 'reservedQty', label: 'Reserved', type: 'number', align: 'right' },
          { key: 'availableQty', label: 'Available', type: 'number', align: 'right' },
          { key: 'avgCostMinor', label: 'Avg cost', type: 'money', align: 'right' },
          { key: 'valueMinor', label: 'Value', type: 'money', align: 'right' },
        ]}
        filters={[{ key: 'warehouseName', label: 'Warehouse' }, { key: 'category', label: 'Category' }]}
        defaultSort={{ key: 'valueMinor', dir: 'desc' }}
        empty="No stock levels match. Receive stock from Movements."
        rows={rows.map((r: any) => ({
          id: r.id, productId: r.productId, name: r.name, code: `${r.sku} · ${r.category}`, warehouseName: r.warehouseName || null,
          lotCode: r.lotCode ?? null, category: r.category, qty: r.qty, baseUom: r.baseUom, reservedQty: r.reservedQty,
          availableQty: r.availableQty, avgCostMinor: r.avgCostMinor, valueMinor: r.valueMinor,
        }))} />
    </section>
  </>);
}
