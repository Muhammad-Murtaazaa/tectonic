import Link from 'next/link';
import { InvoiceActions, RecordPayment } from '../../_client';
import { exposureOf, outstandingOf, salesCtx } from '../../_server';
import { displayStatus, fmt, fmtDate, fmtIso, invoiceBalance, lifecycleStep } from '../../_shared';
import { Head, LinesTable, NotFound, Pill, SignInNotice, StageTracker, Totals } from '../../_ui';
import ActivityTimeline from '../../../../../components/ActivityTimeline';
import PrintLinks from '../../../../../components/documents/PrintLinks';

export const dynamic = 'force-dynamic';

export default async function InvoicePage({ params }: { params: Promise<{ tenant: string; id: string }> }) {
  const { tenant, id } = await params;
  const d = await salesCtx(tenant);
  if (!d) return <SignInNotice />;
  const base = `/${d.slug}/sales`;
  const inv = d.get('invoices', id);
  if (!inv) return <NotFound what="Invoice" backHref={`${base}/invoices`} backLabel="invoices" />;
  const customer = d.customerById.get(inv.customerId);
  const lines = d.lines('invoiceLines', 'invoiceId', inv.id);
  const order = inv.salesOrderId ? d.get('salesOrders', inv.salesOrderId) : null;
  const payments = d.payments.filter((p) =>
    (p.allocations || []).some((a: any) => a.invoiceId === inv.id));
  const creditNotes = d.creditNotes.filter((cn) => cn.invoiceId === inv.id);
  const plain = { id: inv.id, number: inv.number, customerId: inv.customerId, status: inv.status,
    salesOrderId: inv.salesOrderId || null,
    totalMinor: inv.totalMinor, paidMinor: inv.paidMinor || 0, creditedMinor: inv.creditedMinor || 0,
    dueDate: inv.dueDate };
  return (
    <main className="sx">
      <Head crumb={<><Link href={`${base}/invoices`}>Invoices</Link> · {inv.number}</>}
        title={`Invoice ${inv.number}`}
        sub={`${customer?.name || 'Customer'} · issued ${fmtDate(inv.issueDate)} · due ${fmtDate(inv.dueDate)}`}>
        <Pill status={displayStatus(inv)} />
        <PrintLinks slug={d.slug} type="invoice" id={inv.id} />
        <RecordPayment invoice={plain} />
      </Head>
      <StageTracker step={lifecycleStep('invoice', inv.status)} />
      <div className="sx-grid2">
        <section className="sx-card">
          <h2>Lines</h2>
          <div className="hint">{order ? `From sales order ${order.number} · ` : ''}
            {inv.journalEntryId ? 'Posted to the ledger (Dr receivables / Cr sales + tax)' : 'Draft — not posted yet'}</div>
          <LinesTable lines={lines} />
          <Totals doc={inv} paidLabel />
          {inv.notes ? <p className="sx-muted">{inv.notes}</p> : null}
          <div style={{ marginTop: 16 }}><InvoiceActions invoice={plain} customer={customer ? {
            id: customer.id, name: customer.name, creditLimitMinor: customer.creditLimitMinor || 0,
            outstandingMinor: outstandingOf(d, customer.id), exposureMinor: exposureOf(d, customer.id),
          } : null} /></div>
        </section>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <section className="sx-card">
            <h2>Customer</h2>
            <div className="hint">{customer?.code || ''}</div>
            <p>{customer ? <Link href={`${base}/customers/${customer.id}`}>{customer.name}</Link> : '—'}</p>
            <div className="sx-muted sx-small">
              {customer?.phone || ''}{customer?.email ? ` · ${customer.email}` : ''}
              {customer?.ntn ? <><br />NTN {customer.ntn}</> : null}
              {customer?.address ? <><br />{customer.address}</> : null}
            </div>
            <p><strong>{fmt(invoiceBalance(inv))}</strong> <span className="sx-muted">still due on this invoice</span></p>
          </section>
          <section className="sx-card">
            <h2>Payments</h2><div className="hint">Each one posted Dr bank/cash / Cr receivables</div>
            {payments.length ? <div className="sx-scroll"><table className="sx-table">
              <thead><tr><th scope="col">Receipt</th><th scope="col">Date</th><th scope="col" className="r">Allocated</th></tr></thead>
              <tbody>{payments.map((p) => (
                <tr key={p.id}><td>{p.number}
                  <div className="sx-muted sx-small">{p.method}{p.reference ? ` · ${p.reference}` : ''}</div></td>
                  <td className="sx-date">{fmtIso(p.date)}</td>
                  <td className="r">{fmt((p.allocations || [])
                    .filter((a: any) => a.invoiceId === inv.id)
                    .reduce((a: number, x: any) => a + (x.amountMinor || 0), 0))}</td></tr>))}
              </tbody></table></div>
              : <div className="sx-empty">No payments recorded yet.</div>}
            {creditNotes.length ? <>
              <h2 style={{ marginTop: 16 }}>Credit notes</h2>
              {creditNotes.map((cn) => (
                <div key={cn.id}>{cn.number} · {fmt(cn.totalMinor)} · {fmtDate(cn.date)}
                  {cn.reason ? <span className="sx-muted"> · {cn.reason}</span> : null}</div>))}
            </> : null}
          </section>
        </div>
      </div>
      <div className="sx-card"><ActivityTimeline id={inv.id} entity="invoice" label={inv.number} /></div>
    </main>
  );
}
