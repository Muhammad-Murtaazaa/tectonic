import Link from 'next/link';
import DataGrid from '../../../components/DataGrid';
import { NewInvoiceDrawer, RecordPayment } from './_client';
import { ageingOf, customerOptions, overdueList, productOptions, type SalesCtx } from './_server';
import { displayStatus, fmt, fmtIso, fmtShort, invoiceBalance } from './_shared';
import { Head, Kpi, Pill } from './_ui';

export function InvoicesView({ d, drawerOpen, customerId }: { d: SalesCtx; drawerOpen?: boolean; customerId?: string }) {
  const base = `/${d.slug}/sales`;
  const invoices = [...d.invoices]
    .sort((a, b) => String(b.issueDate || b.createdAt).localeCompare(String(a.issueDate || a.createdAt)));
  const issued = invoices.filter((i) => i.status !== 'draft' && i.status !== 'void');
  const outstanding = issued.reduce((a, i) => a + invoiceBalance(i), 0);
  const overdue = overdueList(d);
  const overdueTotal = overdue.reduce((a, i) => a + invoiceBalance(i), 0);
  const ageing = ageingOf(invoices);
  const paidTotal = issued.reduce((a, i) => a + (i.paidMinor || 0), 0);
  const openOrders = d.orders.filter((o) => ['confirmed', 'partially_delivered', 'delivered'].includes(o.status))
    .map((o) => ({ id: o.id, customerId: o.customerId, totalMinor: o.totalMinor || 0,
      name: `${o.number} · ${d.customerById.get(o.customerId)?.name || ''} · ${fmt(o.totalMinor)}` }));
  const buckets: [string, number][] = [
    ['Current', ageing.current], ['1–30 days', ageing.d30], ['31–60 days', ageing.d60],
    ['61–90 days', ageing.d90], ['90+ days', ageing.d90plus],
  ];
  return (
    <main className="sx">
      <Head title="Invoices"
        sub={`${fmtShort(outstanding)} outstanding · ${fmtShort(overdueTotal)} overdue`}>
        <RecordPayment invoices={issued.filter((i) => invoiceBalance(i) > 0)
          .map((i) => ({ id: i.id, number: i.number, customerId: i.customerId,
            customerName: d.customerById.get(i.customerId)?.name || '', status: i.status,
            totalMinor: i.totalMinor, paidMinor: i.paidMinor || 0, creditedMinor: i.creditedMinor || 0, dueDate: i.dueDate }))}
          triggerLabel="Record payment" />
        <NewInvoiceDrawer customers={customerOptions(d)} products={productOptions(d)}
          orders={openOrders} defaultOpen={drawerOpen} customerId={customerId} />
      </Head>
      <section className="sx-kpis">
        <Kpi label="Outstanding" value={fmtShort(outstanding)}
          caption={`${issued.filter((i) => invoiceBalance(i) > 0).length} open invoices`} />
        <Kpi label="Overdue" value={fmtShort(overdueTotal)} caption={`${overdue.length} invoices past due`} />
        <Kpi label="Collected" value={fmtShort(paidTotal)} caption="Payments recorded against invoices" />
        <Kpi label="Drafts" value={String(invoices.filter((i) => i.status === 'draft').length)}
          caption="Not posted until issued" />
      </section>

      <section className="sx-card">
        <h2>Ageing</h2><div className="hint">Receivables by how long they have been due</div>
        <div className="sx-ageing">
          {buckets.map(([label, v]) => (
            <div className="b" key={label}><div className="l">{label}</div><div className="v">{fmt(v)}</div></div>
          ))}
        </div>
      </section>

      {overdue.length ? (
        <section className="sx-card">
          <h2>Overdue — chase these first</h2><div className="hint">Oldest due date first</div>
          <div className="sx-scroll"><table className="sx-table">
            <thead><tr><th scope="col">Invoice</th><th scope="col">Customer</th><th scope="col">Due</th><th scope="col" className="r">Balance</th><th scope="col"><span className="sx-sr-only">Actions</span></th></tr></thead>
            <tbody>{overdue.map((inv) => (
              <tr key={inv.id}>
                <td><Link href={`${base}/invoices/${inv.id}`}>{inv.number}</Link></td>
                <td><Link href={`${base}/customers/${inv.customerId}`}>{d.customerById.get(inv.customerId)?.name || '—'}</Link></td>
                <td className="sx-date">{fmtIso(inv.dueDate)}</td>
                <td className="r">{fmt(invoiceBalance(inv))}</td>
                <td><RecordPayment invoice={{ id: inv.id, number: inv.number, customerId: inv.customerId,
                  status: inv.status, totalMinor: inv.totalMinor, paidMinor: inv.paidMinor || 0,
                  creditedMinor: inv.creditedMinor || 0, dueDate: inv.dueDate }} /></td>
              </tr>))}</tbody></table></div>
        </section>) : null}

      <section className="sx-card">
        <h2>All invoices</h2>
        <div className="hint">Issuing posts Dr 1130 Accounts receivable / Cr 4110 Sales (+ Cr 2130 Sales tax payable). Select invoices to send payment reminders in one go.</div>
        <DataGrid list="sales.invoices" caption="Invoices" exportName="invoices"
          columns={[
            { key: 'number', label: 'Invoice', href: `${base}/invoices/{id}`, sub: 'order' },
            { key: 'customer', label: 'Customer', href: `${base}/customers/{customerId}` },
            { key: 'issueDate', label: 'Issued', type: 'date' },
            { key: 'dueDate', label: 'Due', type: 'date' },
            { key: 'status', label: 'Status', type: 'status' },
            { key: 'totalMinor', label: 'Total', type: 'money', align: 'right' },
            { key: 'paidMinor', label: 'Paid', type: 'money', align: 'right' },
            { key: 'balanceMinor', label: 'Balance', type: 'money', align: 'right' },
          ]}
          filters={[{ key: 'status', label: 'Status' }, { key: 'customer', label: 'Customer' }]}
          bulk={[{ action: 'sales.queueReminders', label: 'Send reminders', idsKey: 'invoiceIds', only: { key: 'owed', values: ['yes'] },
            confirm: 'Queue a WhatsApp payment reminder for {n} invoice(s)?' }]}
          rowActions={[
            { label: 'Print', icon: 'print', href: `/print/${d.slug}/invoice/{id}`, newTab: true },
            { label: 'Download PDF', icon: 'pdf', href: `/print/${d.slug}/invoice/{id}?auto=1`, newTab: true },
            { label: 'Send payment reminder', icon: 'bell', action: { name: 'sales.queueReminders', input: { invoiceIds: ['{id}'] } }, only: { key: 'owed', values: ['yes'] } },
            { label: 'Open customer', icon: 'open', href: `${base}/customers/{customerId}` },
          ]}
          empty="No invoices yet. Create one, or invoice a confirmed order."
          rows={invoices.map((inv) => ({
            id: inv.id, number: inv.number, order: d.orders.find((o) => o.id === inv.salesOrderId)?.number || null,
            customerId: inv.customerId, customer: d.customerById.get(inv.customerId)?.name || null,
            issueDate: inv.issueDate || null, dueDate: inv.dueDate || null, status: displayStatus(inv),
            totalMinor: inv.totalMinor || 0, paidMinor: inv.paidMinor || null, balanceMinor: invoiceBalance(inv),
            owed: invoiceBalance(inv) > 0 ? 'yes' : 'no',
          }))} />
      </section>

      {d.creditNotes.length ? (
        <section className="sx-card">
          <h2>Credit notes</h2><div className="hint">Each one posted Dr Sales / Cr Accounts receivable</div>
          <div className="sx-scroll"><table className="sx-table">
            <thead><tr><th scope="col">Credit note</th><th scope="col">Customer</th><th scope="col">Against</th><th scope="col">Date</th><th scope="col" className="r">Amount</th></tr></thead>
            <tbody>{[...d.creditNotes].reverse().map((cn) => (
              <tr key={cn.id}><td>{cn.number}</td>
                <td>{d.customerById.get(cn.customerId)?.name || '—'}</td>
                <td>{d.invoices.find((i) => i.id === cn.invoiceId)?.number || '—'}
                  {cn.reason ? <div className="sx-muted sx-small">{cn.reason}</div> : null}</td>
                <td className="sx-date">{fmtIso(cn.date)}</td><td className="r">{fmt(cn.totalMinor)}</td></tr>))}
            </tbody></table></div>
        </section>) : null}
    </main>
  );
}
