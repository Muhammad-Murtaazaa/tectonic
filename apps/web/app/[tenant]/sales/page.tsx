import Link from 'next/link';
import { NewQuoteDrawer } from './_client';
import { customerOptions, overdueList, productOptions, salesCtx } from './_server';
import { STAGES, fmt, fmtDate, fmtIso, fmtShort, invoiceBalance, stageLabel, today } from './_shared';
import { Head, Kpi, Pill, SignInNotice } from './_ui';

export const dynamic = 'force-dynamic';

export default async function SalesDashboard({ params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params;
  const d = await salesCtx(tenant);
  if (!d) return <SignInNotice />;
  const base = `/${d.slug}/sales`;
  const month = today().slice(0, 7);
  const issued = d.invoices.filter((i) => i.status !== 'draft' && i.status !== 'void');
  const creditedIn = (key: string) => d.creditNotes
    .filter((cn) => String(cn.date).slice(0, 7) === key)
    .reduce((a, cn) => a + (cn.subtotalMinor || 0), 0);
  const revenueMonth = issued.filter((i) => String(i.issueDate).slice(0, 7) === month)
    .reduce((a, i) => a + (i.subtotalMinor || 0), 0) - creditedIn(month);
  const openDeals = d.deals.filter((x) => !['won', 'lost'].includes(x.stage || 'qualified'));
  const pipeline = openDeals.reduce((a, x) => a + (x.valueMinor || 0), 0);
  const weighted = openDeals.reduce((a, x) => a + Math.round((x.valueMinor || 0) * (x.probability ?? 0) / 100), 0);
  const closed = d.deals.filter((x) => ['won', 'lost'].includes(x.stage));
  const winRate = closed.length ? Math.round(closed.filter((x) => x.stage === 'won').length / closed.length * 100) : null;
  const overdue = overdueList(d);
  const overdueTotal = overdue.reduce((a, i) => a + invoiceBalance(i), 0);
  const outstanding = issued.reduce((a, i) => a + invoiceBalance(i), 0);
  const monthLabel = new Date(`${month}-01T00:00:00Z`)
    .toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });

  // Revenue by month, last 6 months (subtotal of issued invoices).
  const months: { key: string; label: string; total: number }[] = [];
  for (let k = 5; k >= 0; k--) {
    const dt = new Date(); dt.setUTCDate(1); dt.setUTCMonth(dt.getUTCMonth() - k);
    const key = dt.toISOString().slice(0, 7);
    months.push({ key, label: dt.toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' }),
      total: issued.filter((i) => String(i.issueDate).slice(0, 7) === key)
        .reduce((a, i) => a + (i.subtotalMinor || 0), 0) - creditedIn(key) });
  }
  const maxMonth = Math.max(1, ...months.map((m) => m.total));
  const stageTotals = STAGES.filter((s) => !['won', 'lost'].includes(s.key)).map((s) => ({
    ...s, total: openDeals.filter((x) => (x.stage || 'qualified') === s.key)
      .reduce((a, x) => a + (x.valueMinor || 0), 0),
    count: openDeals.filter((x) => (x.stage || 'qualified') === s.key).length,
  }));
  const maxStage = Math.max(1, ...stageTotals.map((s) => s.total));
  const topDeals = [...openDeals].sort((a, b) => (b.valueMinor || 0) - (a.valueMinor || 0)).slice(0, 6);
  const recentInvoices = [...d.invoices]
    .sort((a, b) => String(b.issueDate || b.createdAt).localeCompare(String(a.issueDate || a.createdAt))).slice(0, 6);

  return (
    <main className="sx">
      <Head title="Sales overview" sub={`${monthLabel} · ${d.tenant.name} · PKR`}>
        <Link className="sx-btn" href={`${base}/invoices`}>Invoices</Link>
        <NewQuoteDrawer slug={d.slug} customers={customerOptions(d)} products={productOptions(d)} />
      </Head>

      <section className="sx-agent">
        <div className="who">Tectonic agent · briefing</div>
        <h2>{overdue.length
          ? `I found ${fmtShort(overdueTotal)} overdue across ${overdue.length} invoice${overdue.length === 1 ? '' : 's'}`
          : 'I checked receivables: nothing is overdue right now'}</h2>
        <div>{overdue.length
          ? `The oldest is ${overdue[0].number} from ${d.customerById.get(overdue[0].customerId)?.name ?? 'a customer'}, due ${fmtDate(overdue[0].dueDate)}. I can record a payment as soon as it lands.`
          : `${fmtShort(outstanding)} is outstanding in total, and ${openDeals.length} deal${openDeals.length === 1 ? ' is' : 's are'} open in the pipeline at ${fmtShort(pipeline)}.`}</div>
        <div className="sx-actions" style={{ marginTop: 12 }}>
          <Link className="sx-btn" href={`${base}/invoices`}>Review invoices</Link>
          <Link className="sx-btn" href={`${base}/pipeline`}>Open pipeline</Link>
        </div>
      </section>

      <section className="sx-kpis">
        <Kpi label={`Revenue · ${monthLabel}`} value={fmtShort(revenueMonth)} caption="Issued invoices, before tax" />
        <Kpi label="Pipeline" value={fmtShort(pipeline)}
          caption={`${openDeals.length} open deals · weighted ${fmtShort(weighted)}`} />
        <Kpi label="Win rate" value={winRate === null ? '—' : `${winRate}%`}
          caption={closed.length ? `${closed.filter((x) => x.stage === 'won').length} won of ${closed.length} closed` : 'No closed deals yet'} />
        <Kpi label="Overdue" value={fmtShort(overdueTotal)}
          caption={`${overdue.length} invoice${overdue.length === 1 ? '' : 's'} · ${fmtShort(outstanding)} outstanding`} />
      </section>

      <div className="sx-grid2">
        <section className="sx-card">
          <h2>Revenue by month</h2><div className="hint">Issued invoices less credit notes, before sales tax</div>
          <div className="sx-bars">
            {months.map((m, i) => (
              <div className="sx-bar-row" key={m.key}><span>{m.label}</span>
                <div className="sx-bar-track" aria-hidden="true"><div className={`sx-bar-fill${i === months.length - 1 ? '' : ' muted'}`} style={{ width: `${Math.round(m.total / maxMonth * 100)}%` }} /></div>
                <span style={{ textAlign: 'right' }}>{fmtShort(m.total)}</span></div>
            ))}
          </div>
        </section>
        <section className="sx-card">
          <h2>Pipeline by stage</h2><div className="hint">{fmtShort(pipeline)} open · weighted {fmtShort(weighted)}</div>
          <div className="sx-bars">
            {stageTotals.map((s) => (
              <div className="sx-bar-row" key={s.key}><span>{s.label}</span>
                <div className="sx-bar-track" aria-hidden="true"><div className="sx-bar-fill alt" style={{ width: `${Math.round(s.total / maxStage * 100)}%` }} /></div>
                <span style={{ textAlign: 'right' }}>{fmtShort(s.total)} · {s.count}</span></div>
            ))}
          </div>
        </section>
      </div>

      <div className="sx-grid-even">
        <section className="sx-card">
          <h2>Top open deals</h2><div className="hint"><Link href={`${base}/pipeline`}>Open pipeline</Link></div>
          {topDeals.length ? <div className="sx-scroll"><table className="sx-table">
            <thead><tr><th scope="col">Deal</th><th scope="col">Customer</th><th scope="col" className="r">Value</th><th scope="col">Stage</th></tr></thead>
            <tbody>{topDeals.map((deal) => (
              <tr key={deal.id}>
                <td><Link href={`${base}/deals/${deal.id}`}>{deal.title}</Link>
                  {deal.ownerName ? <div className="sx-muted sx-small">Owner {deal.ownerName}</div> : null}</td>
                <td>{deal.customerName || d.customerById.get(deal.customerId)?.name || '—'}</td>
                <td className="r">{fmt(deal.valueMinor)}</td>
                <td><Pill status={deal.stage} /></td>
              </tr>))}</tbody></table></div>
            : <div className="sx-empty">No open deals yet. Create the first one from the pipeline.</div>}
        </section>
        <section className="sx-card">
          <h2>Overdue invoices</h2><div className="hint">Oldest due date first</div>
          {overdue.length ? <div className="sx-scroll"><table className="sx-table">
            <thead><tr><th scope="col">Invoice</th><th scope="col">Customer</th><th scope="col">Due</th><th scope="col" className="r">Balance</th></tr></thead>
            <tbody>{overdue.slice(0, 6).map((inv) => (
              <tr key={inv.id}>
                <td><Link href={`${base}/invoices/${inv.id}`}>{inv.number}</Link></td>
                <td>{d.customerById.get(inv.customerId)?.name || '—'}</td>
                <td className="sx-date">{fmtIso(inv.dueDate)}</td>
                <td className="r">{fmt(invoiceBalance(inv))}</td>
              </tr>))}</tbody></table></div>
            : <div className="sx-empty">Nothing overdue. Recent invoices are on the invoices page.</div>}
          {recentInvoices.length && !overdue.length ? (
            <div className="sx-muted sx-small">Latest: {recentInvoices.map((i) => i.number).join(', ')}</div>) : null}
        </section>
      </div>
      <div className="sx-muted sx-small">Stages: {STAGES.map((s) => stageLabel(s.key)).join(' → ')} ·
        Lifecycle: Quotation → Sales order → Delivery → Invoice → Paid</div>
    </main>
  );
}
