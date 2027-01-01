import Link from 'next/link';
import { fmtDate, fmtMoney, fmtQty, inv } from './_data';

export default async function InventoryDashboard({ params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params;
  const d = await inv(tenant);
  const active = d.productRows.filter((p:any) => p.status === 'active');
  const totalValue = d.levelRows.reduce((a:any,r:any) => a + r.valueMinor, 0);
  const low = active.filter((p:any) => p.low).sort((a:any,b:any) => a.onHand - b.onHand);
  const out = active.filter((p:any) => p.onHand <= 0);
  const since90 = Date.now() - 90 * 86400000;
  const movedIds = new Set(d.moves.filter((m: any) => new Date(m.date ?? m.createdAt).getTime() >= since90).map((m: any) => m.productId));
  const dead = active.filter((p:any) => p.onHand > 0 && !movedIds.has(p.id)
    && (!p.createdAt || new Date(p.createdAt).getTime() < since90));
  const deadValue = dead.reduce((a, p) => a + p.valueMinor, 0);
  // Stock in/out, last 8 weeks.
  const weeks = Array.from({ length: 8 }, (_, i) => {
    const end = Date.now() - (7 - i) * 7 * 86400000; const start = end - 7 * 86400000;
    const inWeek = d.moves.filter((m: any) => { const t = new Date(m.date ?? m.createdAt).getTime(); return t >= start && t < end; });
    return {
      label: new Date(start).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }),
      inn: inWeek.filter((m: any) => (m.qty ?? 0) > 0 && m.type !== 'transfer').reduce((a: number, m: any) => a + m.qty, 0),
      out: inWeek.filter((m: any) => (m.qty ?? 0) < 0).reduce((a: number, m: any) => a - m.qty, 0),
    };
  });
  const maxWeek = Math.max(1, ...weeks.flatMap((w) => [w.inn, w.out]));
  const byCat = new Map<string, number>();
  for (const r of d.levelRows) byCat.set(r.category || 'Uncategorised', (byCat.get(r.category || 'Uncategorised') ?? 0) + r.valueMinor);
  const cats = [...byCat.entries()].sort((a:any,b:any) => b[1] - a[1]);
  const chartVars = ['var(--chart-1)', 'var(--chart-2)', 'var(--chart-3)', 'var(--chart-4)', 'var(--chart-5)', 'var(--chart-6)'];
  const worst = low[0];
  return (<>
    <div className="inv-head">
      <div><h1>Inventory overview</h1>
        <div className="inv-sub">{d.warehouses.length} warehouse{d.warehouses.length === 1 ? '' : 's'} · {active.length} active items · valued at average cost</div></div>
      <div className="inv-actions">
        <Link className="inv-btn" href={`/${tenant}/inventory/counts`}>Stock count</Link>
        <Link className={worst ? 'inv-btn' : 'inv-btn primary'} href={`/${tenant}/inventory/transfers/new`}>New transfer</Link>
      </div>
    </div>
    <section className="inv-agent">
      <div className="who">Tectonic agent · stock briefing</div>
      {worst ? (<>
        <h2>{worst.name} is at {fmtQty(worst.onHand)} {worst.baseUom}, at or below its reorder point of {fmtQty(worst.reorderPoint)}</h2>
        <p>I found {low.length} item{low.length === 1 ? '' : 's'} below reorder point{out.length ? ` and ${out.length} out of stock` : ''}. I can draft the purchase order from the reorder list for your approval.</p>
        <Link className="inv-btn primary" href={`/${tenant}/inventory/reorder`}>Open reorder list</Link>
      </>) : (<>
        <h2>Nothing is below its reorder point</h2>
        <p>I checked {active.length} active items across {d.warehouses.length} warehouses. Stock on hand is worth {fmtMoney(totalValue)} at average cost{dead.length ? `, and ${dead.length} items worth ${fmtMoney(deadValue)} have not moved in 90 days` : ''}.</p>
        <Link className="inv-btn" href={`/${tenant}/inventory/stock`}>See stock levels</Link>
      </>)}
    </section>
    <section className="inv-kpis">
      <div className="inv-kpi"><div className="l">Stock value</div><div className="v">{fmtMoney(totalValue)}</div><div className="c">at moving average cost</div></div>
      <div className="inv-kpi"><div className="l">Below reorder point</div><div className="v">{low.length}</div><div className="c">items need reordering</div></div>
      <div className="inv-kpi"><div className="l">Out of stock</div><div className="v">{out.length}</div><div className="c">active items at zero</div></div>
      <div className="inv-kpi"><div className="l">No movement 90 days</div><div className="v">{fmtMoney(deadValue)}</div><div className="c">{dead.length} items</div></div>
    </section>
    <section className="inv-grid2">
      <div className="inv-panel"><h2>Stock in and out</h2><div className="psub">Units per week · last 8 weeks</div>
        <div className="inv-bars" role="img" aria-label={`Units per week, last 8 weeks. ${weeks.map((w) => `Week of ${w.label}: received ${fmtQty(w.inn)}, issued ${fmtQty(w.out)}`).join('. ')}`}>
          {weeks.map((w) => (
          <div className="inv-barcol" key={w.label} aria-hidden="true"><div className="inv-bargrp">
            <div className="inv-bar in" style={{ height: `${Math.max(2, (w.inn / maxWeek) * 100)}%` }} title={`In ${fmtQty(w.inn)}`} />
            <div className="inv-bar out" style={{ height: `${Math.max(2, (w.out / maxWeek) * 100)}%` }} title={`Out ${fmtQty(w.out)}`} />
          </div><span className="inv-small">{w.label}</span></div>))}
        </div>
        <div className="inv-legend"><span><span className="inv-swatch" style={{ background: 'var(--chart-1)' }} aria-hidden="true" />Received {fmtQty(weeks.reduce((a, w) => a + w.inn, 0))}</span><span><span className="inv-swatch" style={{ background: 'var(--chart-2)' }} aria-hidden="true" />Issued {fmtQty(weeks.reduce((a, w) => a + w.out, 0))}</span></div>
      </div>
      <div className="inv-panel"><h2>Value by category</h2><div className="psub">{fmtMoney(totalValue)} total</div>
        {cats.length ? (<>
          <div className="inv-break" role="img" aria-label={`Stock value by category: ${cats.map(([c, v]) => `${c} ${fmtMoney(v)}`).join(', ')}`}>
            {cats.map(([c, v], i) => (
            <div key={c} aria-hidden="true" style={{ width: `${totalValue > 0 && v > 0 ? (v / totalValue) * 100 : 0}%`, background: chartVars[i % chartVars.length] }} title={`${c} ${fmtMoney(v)}`} />))}
          </div>
          {cats.map(([c, v], i) => <div key={c} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '4px 0' }}>
            <span><span className="inv-swatch" style={{ background: chartVars[i % chartVars.length] }} aria-hidden="true" />{c}</span><strong>{fmtMoney(v)}</strong></div>)}
        </>) : <div className="inv-empty">No stock value yet. Receive stock from Movements.</div>}
      </div>
    </section>
    <section className="inv-grid11">
      <div className="inv-panel"><h2>Running low</h2><div className="psub"><Link href={`/${tenant}/inventory/reorder`}>Open reorder list</Link></div>
        {low.length ? low.slice(0, 6).map((p:any) => (
          <div key={p.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '8px 0', borderBottom: '1px solid var(--line)' }}>
            <span><Link href={`/${tenant}/inventory/products/${p.id}`} className="inv-rowlink">{p.name}</Link>
              <div className="inv-small">reorder at {fmtQty(p.reorderPoint)} {p.baseUom}</div></span>
            <span style={{ textAlign: 'right' }}>{fmtQty(p.onHand)} {p.baseUom}<div><span className="inv-pill danger">Reorder now</span></div></span>
          </div>)) : <div className="inv-empty">Everything is above its reorder point.</div>}
      </div>
      <div className="inv-panel"><h2>Recent movements</h2><div className="psub"><Link href={`/${tenant}/inventory/movements`}>All movements</Link></div>
        {d.moves.length ? d.moves.slice(0, 6).map((m: any) => (
          <div key={m.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '8px 0', borderBottom: '1px solid var(--line)' }}>
            <span><strong>{d.prodById.get(m.productId)?.name ?? 'Product'}</strong>
              <div className="inv-small">{m.number} · {m.type} · {fmtDate(m.date ?? m.createdAt)}</div></span>
            <span>{(m.qty ?? 0) > 0 ? '+' : ''}{fmtQty(m.qty ?? 0)}</span>
          </div>)) : <div className="inv-empty">No movements yet.</div>}
      </div>
    </section>
  </>);
}
