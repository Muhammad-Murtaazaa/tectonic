import Link from 'next/link';
import { ConvertQuoteButton, NewQuoteDrawer, OrderActions } from '../_client';
import { customerOptions, productOptions, salesCtx, warehouseOptions } from '../_server';
import { fmt, fmtIso, fmtShort, lifecycleStep } from '../_shared';
import { Head, Kpi, Pill, SignInNotice, StageTracker } from '../_ui';

export const dynamic = 'force-dynamic';

export default async function OrdersPage({ params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params;
  const d = await salesCtx(tenant);
  if (!d) return <SignInNotice />;
  const base = `/${d.slug}/sales`;
  const quotes = [...d.quotes].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  const orders = [...d.orders].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  const openQuotes = quotes.filter((q) => ['draft', 'sent', 'accepted'].includes(q.status));
  const openOrders = orders.filter((o) => !['invoiced', 'cancelled'].includes(o.status));
  const warehouses = warehouseOptions(d);
  const custOpts = customerOptions(d);
  const custOpt = (id: string) => custOpts.find((c) => c.id === id) || null;
  const custName = (id: string) => d.customerById.get(id)?.name || '—';
  return (
    <main className="sx">
      <Head title="Quotes & orders"
        sub={`${openQuotes.length} open quotes · ${orders.length} orders · Quotation → Sales order → Delivery → Invoice → Paid`}>
        <NewQuoteDrawer slug={d.slug} customers={custOpts} products={productOptions(d)} />
      </Head>
      <section className="sx-kpis">
        <Kpi label="Open quotes" value={fmtShort(openQuotes.reduce((a, q) => a + (q.totalMinor || 0), 0))}
          caption={`${openQuotes.length} quotes awaiting a decision`} />
        <Kpi label="Open orders" value={fmtShort(openOrders.reduce((a, o) => a + (o.totalMinor || 0), 0))}
          caption={`${openOrders.length} orders to deliver or invoice`} />
        <Kpi label="Deliveries" value={String(d.deliveries.length)}
          caption={d.deliveries.length ? `Latest ${d.deliveries[d.deliveries.length - 1].number}` : 'None recorded yet'} />
      </section>

      <section className="sx-card">
        <h2>Quotes</h2><div className="hint">Open a quote to edit lines, send it, or convert it to an order</div>
        {quotes.length ? <div className="sx-scroll"><table className="sx-table">
          <thead><tr><th scope="col">Quote</th><th scope="col">Customer</th><th scope="col">Valid until</th><th scope="col">Status</th>
            <th scope="col" className="r">Total</th><th scope="col"><span className="sx-sr-only">Actions</span></th></tr></thead>
          <tbody>{quotes.map((q) => (
            <tr key={q.id}>
              <td><Link href={`${base}/quotes/${q.id}`}>{q.number}</Link>
                <div className="sx-muted sx-small">Revision {q.revision || 1} · {fmtIso(q.quoteDate || q.createdAt)}</div></td>
              <td>{custName(q.customerId)}</td>
              <td className="sx-date">{fmtIso(q.validUntil)}</td>
              <td><Pill status={q.status} /></td>
              <td className="r">{fmt(q.totalMinor)}</td>
              <td><ConvertQuoteButton quote={{ id: q.id, status: q.status, totalMinor: q.totalMinor || 0 }}
                customer={custOpt(q.customerId)} /></td>
            </tr>))}</tbody></table></div>
          : <div className="sx-empty">No quotes yet. Create the first quote for a customer.</div>}
      </section>

      <section className="sx-card">
        <h2>Sales orders</h2>
        <div className="hint">Confirm, deliver (issues stock, posts COGS), then invoice — in that order</div>
        {orders.length ? <div className="sx-scroll"><table className="sx-table">
          <thead><tr><th scope="col">Order</th><th scope="col">Customer</th><th scope="col">Lifecycle</th><th scope="col">Status</th>
            <th scope="col" className="r">Total</th><th scope="col">Next step</th></tr></thead>
          <tbody>{orders.map((o) => (
            <tr key={o.id}>
              <td>{o.number}
                <div className="sx-muted sx-small">{fmtIso(o.orderDate)}
                  {o.quoteId ? ` · from ${d.quotes.find((q) => q.id === o.quoteId)?.number || 'quote'}` : ''}</div></td>
              <td>{custName(o.customerId)}</td>
              <td><StageTracker step={lifecycleStep('order', o.status)} cancelled={o.status === 'cancelled'} /></td>
              <td><Pill status={o.status} /></td>
              <td className="r">{fmt(o.totalMinor)}</td>
              <td><OrderActions order={{ id: o.id, number: o.number, status: o.status, totalMinor: o.totalMinor || 0,
                remainingMinor: (o.totalMinor || 0) - d.invoices
                  .filter((i) => i.salesOrderId === o.id && i.status !== 'void')
                  .reduce((a, i) => a + (i.totalMinor || 0), 0) }}
                warehouses={warehouses} customer={custOpt(o.customerId)} /></td>
            </tr>))}</tbody></table></div>
          : <div className="sx-empty">No orders yet. Convert a quote and it lands here.</div>}
      </section>

      {d.deliveries.length ? (
        <section className="sx-card">
          <h2>Deliveries</h2><div className="hint">Each one issued stock and posted Dr COGS / Cr Inventory</div>
          <div className="sx-scroll"><table className="sx-table">
            <thead><tr><th scope="col">Delivery</th><th scope="col">Customer</th><th scope="col">Order</th><th scope="col">Date</th><th scope="col" className="r">Cost posted</th></tr></thead>
            <tbody>{[...d.deliveries].reverse().slice(0, 10).map((dn) => (
              <tr key={dn.id}><td>{dn.number}</td><td>{custName(dn.customerId)}</td>
                <td>{d.orders.find((o) => o.id === dn.salesOrderId)?.number || '—'}</td>
                <td className="sx-date">{fmtIso(dn.deliveryDate)}</td><td className="r">{fmt(dn.costMinor)}</td></tr>))}
            </tbody></table></div>
        </section>) : null}
    </main>
  );
}
