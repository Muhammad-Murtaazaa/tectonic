import Link from 'next/link';
import { CustomerDrawer, DealDrawer, NewInvoiceDrawer, NewQuoteDrawer, RecordPayment } from '../../_client';
import { ageingOf, customerOptions, exposureOf, outstandingOf, productOptions, salesCtx } from '../../_server';
import { displayStatus, fmt, fmtIso, fmtShort, invoiceBalance } from '../../_shared';
import { Head, Kpi, NotFound, Pill, SignInNotice } from '../../_ui';
import ActivityTimeline from '../../../../../components/ActivityTimeline';

export const dynamic = 'force-dynamic';

export default async function CustomerPage({ params }: { params: Promise<{ tenant: string; id: string }> }) {
  const { tenant, id } = await params;
  const d = await salesCtx(tenant);
  if (!d) return <SignInNotice />;
  const base = `/${d.slug}/sales`;
  const c = d.get('customers', id);
  if (!c) return <NotFound what="Customer" backHref={`${base}/customers`} backLabel="customers" />;
  const invoices = d.invoices.filter((i) => i.customerId === c.id)
    .sort((a, b) => String(b.issueDate || '').localeCompare(String(a.issueDate || '')));
  const orders = d.orders.filter((o) => o.customerId === c.id);
  const deals = d.deals.filter((x) => x.customerId === c.id);
  const payments = d.payments.filter((p) => p.customerId === c.id)
    .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  const contacts = d.contacts.filter((x) => x.customerId === c.id);
  const balance = outstandingOf(d, c.id);
  const ageing = ageingOf(invoices);
  const exposure = exposureOf(d, c.id);
  const headroom = c.creditLimitMinor ? c.creditLimitMinor - exposure : null;
  const openInvoices = invoices.filter((i) => invoiceBalance(i) > 0)
    .map((i) => ({ id: i.id, number: i.number, customerId: i.customerId, status: i.status,
      totalMinor: i.totalMinor, paidMinor: i.paidMinor || 0, creditedMinor: i.creditedMinor || 0, dueDate: i.dueDate }));
  const buckets: [string, number][] = [
    ['Current', ageing.current], ['1–30 days', ageing.d30], ['31–60 days', ageing.d60],
    ['61–90 days', ageing.d90], ['90+ days', ageing.d90plus],
  ];
  return (
    <main className="sx">
      <Head crumb={<><Link href={`${base}/customers`}>Customers</Link> · {c.code || ''}</>}
        title={c.name}
        sub={[c.city, c.phone, c.email, c.ntn ? `NTN ${c.ntn}` : ''].filter(Boolean).join(' · ') || 'Customer record'}>
        <CustomerDrawer customer={JSON.parse(JSON.stringify(c))} triggerLabel="Edit customer" />
        <RecordPayment invoices={openInvoices} />
        <NewInvoiceDrawer customers={customerOptions(d)} products={productOptions(d)} customerId={c.id} />
      </Head>
      <section className="sx-kpis">
        <Kpi label="Balance due" value={fmtShort(balance)} caption={`${openInvoices.length} open invoices`} />
        <Kpi label="Credit limit" value={c.creditLimitMinor ? fmtShort(c.creditLimitMinor) : 'No limit'}
          caption={headroom === null ? 'Orders and invoices are not credit-checked'
            : headroom >= 0 ? `${fmt(headroom)} headroom left after confirmed orders`
            : `${fmt(-headroom)} over the limit incl. confirmed orders`} />
        <Kpi label="Payment terms" value={`${c.paymentTermsDays ?? 30} days`} caption="Due date on new invoices" />
        <Kpi label="Lifetime invoiced" value={fmtShort(invoices.filter((i) => i.status !== 'draft' && i.status !== 'void')
          .reduce((a, i) => a + (i.totalMinor || 0), 0))} caption={`${invoices.length} invoices · ${orders.length} orders`} />
      </section>

      <section className="sx-card">
        <h2>Ageing</h2><div className="hint">How long the {fmt(balance)} balance has been due</div>
        <div className="sx-ageing">
          {buckets.map(([label, v]) => (
            <div className="b" key={label}><div className="l">{label}</div><div className="v">{fmt(v)}</div></div>
          ))}
        </div>
      </section>

      <div className="sx-grid-even">
        <section className="sx-card">
          <h2>Invoices</h2><div className="hint">{invoices.length} invoices for {c.name}</div>
          {invoices.length ? <div className="sx-scroll"><table className="sx-table">
            <thead><tr><th scope="col">Invoice</th><th scope="col">Due</th><th scope="col">Status</th><th scope="col" className="r">Total</th><th scope="col" className="r">Balance</th></tr></thead>
            <tbody>{invoices.map((inv) => (
              <tr key={inv.id}>
                <td><Link href={`${base}/invoices/${inv.id}`}>{inv.number}</Link>
                  <div className="sx-muted sx-small">{fmtIso(inv.issueDate)}</div></td>
                <td className="sx-date">{fmtIso(inv.dueDate)}</td>
                <td><Pill status={displayStatus(inv)} /></td>
                <td className="r">{fmt(inv.totalMinor)}</td>
                <td className="r">{fmt(invoiceBalance(inv))}</td>
              </tr>))}</tbody></table></div>
            : <div className="sx-empty">No invoices yet for this customer.</div>}
        </section>
        <section className="sx-card">
          <h2>Orders, deals and payments</h2>
          <div className="hint">{orders.length} orders · {deals.length} deals · {payments.length} payments</div>
          {orders.length ? <div className="sx-scroll"><table className="sx-table">
            <thead><tr><th scope="col">Order</th><th scope="col">Status</th><th scope="col" className="r">Total</th></tr></thead>
            <tbody>{orders.map((o) => (
              <tr key={o.id}><td><Link href={`${base}/orders`}>{o.number}</Link></td>
                <td><Pill status={o.status} /></td><td className="r">{fmt(o.totalMinor)}</td></tr>))}
            </tbody></table></div> : null}
          {deals.length ? <div className="sx-scroll"><table className="sx-table">
            <thead><tr><th scope="col">Deal</th><th scope="col">Stage</th><th scope="col" className="r">Value</th></tr></thead>
            <tbody>{deals.map((x) => (
              <tr key={x.id}><td><Link href={`${base}/deals/${x.id}`}>{x.title}</Link></td>
                <td><Pill status={x.stage} /></td><td className="r">{fmt(x.valueMinor)}</td></tr>))}
            </tbody></table></div> : null}
          {payments.length ? <div className="sx-scroll"><table className="sx-table">
            <thead><tr><th scope="col">Payment</th><th scope="col">Date</th><th scope="col" className="r">Amount</th></tr></thead>
            <tbody>{payments.slice(0, 8).map((p) => (
              <tr key={p.id}><td>{p.number}<div className="sx-muted sx-small">{p.method}{p.reference ? ` · ${p.reference}` : ''}</div></td>
                <td className="sx-date">{fmtIso(p.date)}</td><td className="r">{fmt(p.amountMinor)}</td></tr>))}
            </tbody></table></div> : null}
          {!orders.length && !deals.length && !payments.length
            ? <div className="sx-empty">Nothing yet. Start with a deal or a quote.</div> : null}
          <div className="sx-actions" style={{ marginTop: 14 }}>
            <DealDrawer customers={customerOptions(d)} customerId={c.id} primary={false} />
            <NewQuoteDrawer slug={d.slug} customers={customerOptions(d)} products={productOptions(d)} customerId={c.id} primary={false} />
          </div>
          {contacts.length ? <><h2 style={{ marginTop: 18 }}>Contacts</h2>
            {contacts.map((x) => <div key={x.id}>{x.name}{x.phone ? ` · ${x.phone}` : ''}{x.email ? ` · ${x.email}` : ''}</div>)}</> : null}
          {c.address ? <p className="sx-muted">{c.address}</p> : null}
        </section>
      </div>
      <div className="sx-card"><ActivityTimeline id={c.id} entity="customer" label={c.name} /></div>
    </main>
  );
}
