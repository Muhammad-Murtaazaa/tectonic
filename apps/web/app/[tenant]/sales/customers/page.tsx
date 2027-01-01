import Link from 'next/link';
import { CustomerDrawer } from '../_client';
import { exposureOf, outstandingOf, salesCtx } from '../_server';
import { fmt, fmtShort, invoiceBalance, isOverdue } from '../_shared';
import { Head, Kpi, Pill, SignInNotice } from '../_ui';

export const dynamic = 'force-dynamic';

export default async function CustomersPage({ params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params;
  const d = await salesCtx(tenant);
  if (!d) return <SignInNotice />;
  const base = `/${d.slug}/sales`;
  const rows = d.customers.map((c) => {
    const invs = d.invoices.filter((i) => i.customerId === c.id);
    return { c, outstanding: outstandingOf(d, c.id),
      overdue: invs.filter(isOverdue).reduce((a, i) => a + invoiceBalance(i), 0),
      orders: d.orders.filter((o) => o.customerId === c.id).length };
  }).sort((a, b) => b.outstanding - a.outstanding || String(a.c.name).localeCompare(String(b.c.name)));
  const receivable = rows.reduce((a, r) => a + r.outstanding, 0);
  const overLimit = rows.filter((r) => r.c.creditLimitMinor && exposureOf(d, r.c.id) > r.c.creditLimitMinor).length;
  return (
    <main className="sx">
      <Head title="Customers"
        sub={`${d.customers.length} customers · ${fmtShort(receivable)} receivable`}>
        <CustomerDrawer primary />
      </Head>
      <section className="sx-kpis">
        <Kpi label="Receivable" value={fmtShort(receivable)} caption="Issued invoices not yet settled" />
        <Kpi label="Customers" value={String(d.customers.length)}
          caption={`${d.customers.filter((c) => c.status !== 'inactive').length} active`} />
        <Kpi label="Over credit limit" value={String(overLimit)}
          caption={overLimit ? 'Confirming orders or invoices for them needs an approver' : 'Nobody is over their limit'} />
      </section>
      <section className="sx-card">
        {rows.length ? <div className="sx-scroll"><table className="sx-table">
          <thead><tr><th scope="col">Customer</th><th scope="col">Contact</th><th scope="col" className="r">Credit limit</th>
            <th scope="col" className="r">Outstanding</th><th scope="col" className="r">Overdue</th><th scope="col">Terms</th><th scope="col">Status</th><th scope="col"><span className="sx-sr-only">Actions</span></th></tr></thead>
          <tbody>{rows.map(({ c, outstanding, overdue, orders }) => (
            <tr key={c.id}>
              <td><Link href={`${base}/customers/${c.id}`}>{c.name}</Link>
                <div className="sx-muted sx-small">{c.code || ''}{c.city ? ` · ${c.city}` : ''} · {orders} orders</div></td>
              <td>{c.phone || '—'}{c.email ? <div className="sx-muted sx-small">{c.email}</div> : null}</td>
              <td className="r">{c.creditLimitMinor ? fmt(c.creditLimitMinor) : 'No limit'}</td>
              <td className="r">{fmt(outstanding)}</td>
              <td className="r">{overdue ? fmt(overdue) : '—'}</td>
              <td>{c.paymentTermsDays ?? 30} days</td>
              <td><Pill status={c.status || 'active'} /></td>
              <td><CustomerDrawer customer={JSON.parse(JSON.stringify(c))} triggerLabel="Edit" /></td>
            </tr>))}</tbody></table></div>
          : <div className="sx-empty">No customers yet. Add the first one, with their credit limit and payment terms.</div>}
      </section>
    </main>
  );
}
