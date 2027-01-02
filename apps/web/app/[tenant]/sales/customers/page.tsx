import DataGrid from '../../../../components/DataGrid';
import { CustomerDrawer } from '../_client';
import { exposureOf, outstandingOf, salesCtx } from '../_server';
import { fmtShort, invoiceBalance, isOverdue } from '../_shared';
import { Head, Kpi, SignInNotice } from '../_ui';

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
        <DataGrid list="sales.customers" caption="Customers" exportName="customers"
          columns={[
            { key: 'name', label: 'Customer', href: `${base}/customers/{id}`, sub: 'meta', edit: { action: 'sales.upsertCustomer', field: 'name', kind: 'text', label: 'Name' } },
            { key: 'phone', label: 'Phone', edit: { action: 'sales.upsertCustomer', field: 'phone', kind: 'text' } },
            { key: 'email', label: 'Email', hidden: true, edit: { action: 'sales.upsertCustomer', field: 'email', kind: 'text' } },
            { key: 'city', label: 'City', hidden: true, edit: { action: 'sales.upsertCustomer', field: 'city', kind: 'text' } },
            { key: 'creditLimitMinor', label: 'Credit limit', type: 'money', align: 'right', empty: 'No limit', edit: { action: 'sales.upsertCustomer', field: 'creditLimitMinor', kind: 'money' } },
            { key: 'outstandingMinor', label: 'Outstanding', type: 'money', align: 'right' },
            { key: 'overdueMinor', label: 'Overdue', type: 'money', align: 'right' },
            { key: 'paymentTermsDays', label: 'Terms (days)', type: 'number', align: 'right', edit: { action: 'sales.upsertCustomer', field: 'paymentTermsDays', kind: 'number', label: 'Payment terms' } },
            { key: 'status', label: 'Status', type: 'status' },
          ]}
          filters={[{ key: 'status', label: 'Status' }, { key: 'city', label: 'City' }, { key: 'risk', label: 'Risk', options: [
            { value: 'overdue', label: 'Has overdue' }, { value: 'over_limit', label: 'Over credit limit' }, { value: 'clear', label: 'All clear' }] }]}
          defaultSort={{ key: 'outstandingMinor', dir: 'desc' }}
          rowActions={[
            { label: 'New invoice', icon: 'edit', href: `${base}/invoices/new?customer={id}` },
            { label: 'Email', icon: 'mail', href: 'mailto:{email}' },
            { label: 'Call', icon: 'phone', href: 'tel:{phone}' },
          ]}
          empty="No customers yet. Add the first one, with their credit limit and payment terms."
          rows={rows.map(({ c, outstanding, overdue, orders }) => ({
            id: c.id, name: c.name, meta: [c.code, c.city, `${orders} order${orders === 1 ? '' : 's'}`].filter(Boolean).join(' · '),
            phone: c.phone || null, email: c.email || null, city: c.city || null,
            creditLimitMinor: c.creditLimitMinor || null, outstandingMinor: outstanding, overdueMinor: overdue || null,
            paymentTermsDays: c.paymentTermsDays ?? 30, status: c.status || 'active',
            risk: c.creditLimitMinor && exposureOf(d, c.id) > c.creditLimitMinor ? 'over_limit' : overdue ? 'overdue' : 'clear',
          }))} />
      </section>
    </main>
  );
}
