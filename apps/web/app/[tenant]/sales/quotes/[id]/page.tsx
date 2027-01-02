import Link from 'next/link';
import { QuoteEditor } from '../../_client';
import { customerOptions, productOptions, salesCtx } from '../../_server';
import { fmt, fmtDate, lifecycleStep } from '../../_shared';
import { Head, NotFound, Pill, SignInNotice, StageTracker } from '../../_ui';
import PrintLinks from '../../../../../components/documents/PrintLinks';

export const dynamic = 'force-dynamic';

export default async function QuotePage({ params }: { params: Promise<{ tenant: string; id: string }> }) {
  const { tenant, id } = await params;
  const d = await salesCtx(tenant);
  if (!d) return <SignInNotice />;
  const base = `/${d.slug}/sales`;
  const quote = d.get('quotes', id);
  if (!quote) return <NotFound what="Quote" backHref={`${base}/orders`} backLabel="quotes & orders" />;
  const customer = d.customerById.get(quote.customerId);
  const lines = d.lines('quoteLines', 'quoteId', quote.id);
  const order = quote.convertedOrderId ? d.get('salesOrders', quote.convertedOrderId) : null;
  return (
    <main className="sx">
      <Head crumb={<><Link href={`${base}/orders`}>Quotes & orders</Link> · {quote.number}</>}
        title={`Quote ${quote.number}`}
        sub={`${customer?.name || 'Customer'} · revision ${quote.revision || 1} · valid until ${fmtDate(quote.validUntil)}`}>
        <Pill status={quote.status} />
        <PrintLinks slug={d.slug} type="quote" id={quote.id} />
      </Head>
      <StageTracker step={lifecycleStep('quote', quote.status)} />
      {order ? <div className="sx-ok">Converted to sales order {order.number} ({fmt(order.totalMinor)}).
        Confirm, deliver and invoice it from <Link href={`${base}/orders`}>Quotes & orders</Link>.</div> : null}
      {quote.sentAt ? <div className="sx-muted sx-small">Sent {fmtDate(quote.sentAt)}
        {quote.sentTo ? ` to ${quote.sentTo}` : ''}</div> : null}
      <section className="sx-card">
        <h2>Quote lines</h2>
        <div className="hint">Rates in PKR. Saving creates a new revision; sending marks it sent; converting creates a confirmed order, credit-checked against the customer limit.</div>
        <QuoteEditor
          quote={JSON.parse(JSON.stringify({ ...quote, lines }))}
          customers={customerOptions(d)} products={productOptions(d)} />
      </section>
    </main>
  );
}
