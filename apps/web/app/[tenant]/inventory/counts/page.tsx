import Link from 'next/link';
import { fmtDate, fmtMoney, inv } from '../_data';
import { StartCountForm } from '../_client';

export default async function CountsPage({ params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params;
  const d = await inv(tenant);
  const lineCount = (id: string) => d.countLines(id);
  return (<>
    <div className="inv-head"><div><h1>Stock counts</h1>
      <div className="inv-sub">Count what is really there; posting adjusts stock and writes the inventory adjustment journal</div></div></div>
    <StartCountForm tenant={tenant} warehouses={d.warehouses} />
    <div className="inv-tablewrap" tabIndex={0} role="region" aria-label="Stock counts table, scrollable"><table className="inv-table">
      <thead><tr><th scope="col">Reference</th><th scope="col">Warehouse</th><th scope="col">Started</th><th scope="col">Progress</th><th scope="col">Status</th><th scope="col" className="num">Variance value</th><th scope="col">Journal</th><th scope="col"><span className="inv-sr-only">Actions</span></th></tr></thead>
      <tbody>{d.counts.map((c: any) => { const lines = lineCount(c.id);
        const done = lines.filter((l: any) => l.countedQty !== null && l.countedQty !== undefined).length;
        return (<tr key={c.id}><td className="mono">{c.number}</td><td>{d.whName(c.warehouseId)}</td>
          <td>{fmtDate(c.startedAt ?? c.createdAt)}<div className="inv-small">by {d.userName(c.startedBy ?? c.createdBy)}</div></td>
          <td>{done} of {lines.length} counted</td>
          <td><span className={`inv-pill ${c.status === 'posted' ? 'positive' : c.status === 'review' ? 'caution' : 'warning'}`}>{c.status}</span></td>
          <td className="num">{c.status === 'posted' ? fmtMoney((c.gainMinor ?? 0) - (c.lossMinor ?? 0))
            : fmtMoney(lines.reduce((a:number, l:any) => l.countedQty === null || l.countedQty === undefined ? a
              : a + Math.round((l.countedQty - l.expectedQty) * (l.unitCostMinor ?? 0)), 0))}</td>
          <td className="mono">{c.journalNumber ?? '—'}</td>
          <td><Link className="inv-btn" aria-label={`${c.status === 'posted' ? 'View' : 'Count'} ${c.number} at ${d.whName(c.warehouseId)}`} href={`/${tenant}/inventory/counts/${c.id}`}>{c.status === 'posted' ? 'View' : 'Count'}</Link></td></tr>); })}
        {!d.counts.length && <tr><td colSpan={8}><div className="inv-empty">No counts yet. Start one above.</div></td></tr>}
      </tbody></table></div>
  </>);
}
