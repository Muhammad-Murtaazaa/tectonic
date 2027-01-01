import Link from 'next/link';
import { MoveDealSelect, NewQuoteDrawer } from '../../_client';
import { customerOptions, productOptions, salesCtx } from '../../_server';
import { fmt, fmtDate, stageLabel } from '../../_shared';
import { Head, Kpi, NotFound, Pill, SignInNotice } from '../../_ui';

export const dynamic = 'force-dynamic';

export default async function DealPage({ params }: { params: Promise<{ tenant: string; id: string }> }) {
  const { tenant, id } = await params;
  const d = await salesCtx(tenant);
  if (!d) return <SignInNotice />;
  const base = `/${d.slug}/sales`;
  const deal = d.get('deals', id);
  if (!deal) return <NotFound what="Deal" backHref={`${base}/pipeline`} backLabel="pipeline" />;
  const customer = d.customerById.get(deal.customerId);
  const quotes = d.quotes.filter((q) => q.dealId === deal.id);
  const weighted = Math.round((deal.valueMinor || 0) * (deal.probability ?? 0) / 100);
  return (
    <main className="sx">
      <Head crumb={<><Link href={`${base}/pipeline`}>Pipeline</Link> · {deal.number || 'Deal'}</>}
        title={deal.title}
        sub={`${customer?.name || deal.customerName || 'No customer yet'}${deal.ownerName ? ` · owner ${deal.ownerName}` : ''} · created ${fmtDate(deal.createdAt)}`}>
        <NewQuoteDrawer slug={d.slug} customers={customerOptions(d)} products={productOptions(d)}
          dealId={deal.id} customerId={deal.customerId || undefined} />
      </Head>
      <section className="sx-kpis">
        <Kpi label="Value" value={fmt(deal.valueMinor)} caption={`Weighted ${fmt(weighted)}`} />
        <Kpi label="Stage" value={stageLabel(deal.stage)} caption={`${deal.probability ?? 0}% probability`} />
        <Kpi label="Expected close" value={fmtDate(deal.expectedCloseDate)}
          caption={deal.closedAt ? `Closed ${fmtDate(deal.closedAt)}` : 'Still open'} />
        <Kpi label="Customer" value={customer?.name || deal.customerName || '—'}
          caption={customer?.code || 'Link a customer on the quote'} />
      </section>
      <div className="sx-grid-even">
        <section className="sx-card">
          <h2>Move this deal</h2><div className="hint">Qualified → Proposal → Negotiation → Verbal yes → Won</div>
          <MoveDealSelect deal={{ id: deal.id, stage: deal.stage || 'qualified' }} />
          {deal.notes ? <><h2 style={{ marginTop: 18 }}>Notes</h2><p>{deal.notes}</p></> : null}
          {customer ? <p><Link className="sx-btn" href={`${base}/customers/${customer.id}`}>Open customer record</Link></p> : null}
        </section>
        <section className="sx-card">
          <h2>Quotes for this deal</h2><div className="hint">{quotes.length} quote{quotes.length === 1 ? '' : 's'}</div>
          {quotes.length ? <div className="sx-scroll"><table className="sx-table">
            <thead><tr><th scope="col">Quote</th><th scope="col">Status</th><th scope="col" className="r">Total</th></tr></thead>
            <tbody>{quotes.map((q) => (
              <tr key={q.id}><td><Link href={`${base}/quotes/${q.id}`}>{q.number}</Link></td>
                <td><Pill status={q.status} /></td><td className="r">{fmt(q.totalMinor)}</td></tr>))}
            </tbody></table></div>
            : <div className="sx-empty">No quotes yet. Create one and it stays linked to this deal.</div>}
        </section>
      </div>
    </main>
  );
}
