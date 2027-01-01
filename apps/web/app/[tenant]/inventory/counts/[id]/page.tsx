import Link from 'next/link';
import { notFound } from 'next/navigation';
import { fmtDate, fmtMoney, inv } from '../../_data';
import { CountEditor } from '../../_client';

export default async function CountPage({ params }: { params: Promise<{ tenant: string; id: string }> }) {
  const { tenant, id } = await params;
  const d = await inv(tenant);
  const count = d.counts.find((c: any) => c.id === id);
  if (!count) notFound();
  const lines = d.countLines(id);
  const liveGain = lines.reduce((a:number, l:any) => l.countedQty === null || l.countedQty === undefined || l.countedQty <= l.expectedQty ? a
    : a + Math.round((l.countedQty - l.expectedQty) * (l.unitCostMinor ?? 0)), 0);
  const liveLoss = lines.reduce((a:number, l:any) => l.countedQty === null || l.countedQty === undefined || l.countedQty >= l.expectedQty ? a
    : a + Math.round((l.expectedQty - l.countedQty) * (l.unitCostMinor ?? 0)), 0);
  const varianceLines = lines.filter((l: any) => l.countedQty !== null && l.countedQty !== undefined && l.countedQty !== l.expectedQty).length;
  return (<>
    <div className="inv-head"><div>
      <div className="inv-small"><Link href={`/${tenant}/inventory/counts`}>← Stock counts</Link></div>
      <h1>Count · {d.whName(count.warehouseId)}</h1>
      <div className="inv-sub mono">{count.number} · started {fmtDate(count.startedAt ?? count.createdAt)} by {d.userName(count.startedBy ?? count.createdBy)} · {count.status}</div></div>
      {count.status === 'posted' && <span className="inv-pill positive">Posted{count.journalNumber ? ` · journal ${count.journalNumber}` : ''}</span>}
    </div>
    <section className="inv-kpis">
      <div className="inv-kpi"><div className="l">Lines</div><div className="v">{lines.length}</div><div className="c">items on this count</div></div>
      <div className="inv-kpi"><div className="l">Variance lines</div><div className="v">{varianceLines}</div><div className="c">counted differs from system</div></div>
      <div className="inv-kpi"><div className="l">Surplus value</div><div className="v">{fmtMoney(count.status === 'posted' ? count.gainMinor ?? 0 : liveGain)}</div><div className="c">Dr Inventory · Cr Adjustment</div></div>
      <div className="inv-kpi"><div className="l">Shortage value</div><div className="v">{fmtMoney(count.status === 'posted' ? count.lossMinor ?? 0 : liveLoss)}</div><div className="c">Dr Adjustment · Cr Inventory</div></div>
    </section>
    <CountEditor tenant={tenant} count={{ id: count.id, number: count.number, status: count.status }} lines={lines} />
  </>);
}
