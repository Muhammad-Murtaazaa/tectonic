import { can } from '@tectonic/core';
import { readDocuments } from '@tectonic/core/services/customize.actions';
import { notFound, redirect } from 'next/navigation';
import DocumentView, { type DocData, type DocLine } from '../../../../../components/documents/DocumentView';
import { requireSession } from '../../../../../lib/session';
import PrintBar from './PrintBar';

export const dynamic = 'force-dynamic';

const KIND: Record<string, { coll: any; lines: any; fk: string; module: string; back: string }> = {
  invoice: { coll: 'invoices', lines: 'invoiceLines', fk: 'invoiceId', module: 'sales', back: 'sales/invoices' },
  quote: { coll: 'quotes', lines: 'quoteLines', fk: 'quoteId', module: 'sales', back: 'sales/quotes' },
  purchaseOrder: { coll: 'purchaseOrders', lines: 'poLines', fk: 'purchaseOrderId', module: 'purchasing', back: 'purchasing/orders' },
};

/** Standalone, chrome-free page for printing or saving a document as PDF. */
export default async function PrintPage({ params, searchParams }: {
  params: Promise<{ tenant: string; type: string; id: string }>; searchParams: Promise<{ auto?: string }>;
}) {
  const { tenant: slug, type, id } = await params;
  const { auto } = await searchParams;
  const session = await requireSession(slug);
  if (!session) redirect('/sign-in');
  const k = KIND[type];
  if (!k) notFound();
  const { store, tenant, ctx } = session;
  if (!can(ctx, k.module, 'view')) notFound();
  const rec: any = store.all(k.coll, tenant.id).find((r: any) => r.id === id);
  if (!rec) notFound();
  const product = (pid: string) => store.all('products', tenant.id).find((p: any) => p.id === pid);
  const lines: DocLine[] = store.all(k.lines, tenant.id).filter((l: any) => l[k.fk] === id)
    .sort((a: any, b: any) => (a.lineNo ?? 0) - (b.lineNo ?? 0) || String(a.createdAt).localeCompare(String(b.createdAt)))
    .map((l: any) => ({
      sku: product(l.productId)?.sku, description: l.description || product(l.productId)?.name || 'Item', qty: Number(l.qty) || 0, uom: l.uom,
      rateMinor: l.priceMinor ?? 0, discountPct: l.discountPct || 0, taxRate: l.taxRate > 0 && l.taxRate <= 1 ? Math.round(l.taxRate * 1000) / 10 : l.taxRate || 0, amountMinor: l.lineTotalMinor ?? 0,
    }));
  const partyRec: any = type === 'purchaseOrder'
    ? store.all('suppliers', tenant.id).find((x: any) => x.id === rec.supplierId)
    : store.all('customers', tenant.id).find((x: any) => x.id === rec.customerId);
  const doc: DocData = {
    type: type as DocData['type'], number: rec.number, status: rec.status, currency: rec.currency || tenant.currency || 'PKR',
    date: rec.issueDate ?? rec.orderDate ?? rec.createdAt,
    dueDate: rec.dueDate ?? rec.validUntil ?? rec.expectedDate,
    dueLabel: type === 'quote' ? 'Valid until' : type === 'purchaseOrder' ? 'Expected' : 'Due',
    reference: rec.fbrInvoiceNo ? `FBR ${rec.fbrInvoiceNo}` : undefined,
    party: { label: type === 'purchaseOrder' ? 'Supplier' : type === 'quote' ? 'Prepared for' : 'Bill to', name: partyRec?.name || '—',
      address: partyRec?.address, city: partyRec?.city && !String(partyRec?.address || '').includes(partyRec.city) ? partyRec.city : undefined, phone: partyRec?.phone, email: partyRec?.email, ntn: partyRec?.ntn },
    lines, subtotalMinor: rec.subtotalMinor ?? 0, taxMinor: rec.taxMinor ?? 0, totalMinor: rec.totalMinor ?? 0,
    paidMinor: (rec.paidMinor ?? 0) + (rec.creditedMinor ?? 0),
  };
  const b = tenant.settings?.branding || {};
  const company = { name: b.displayName || tenant.name, logoUrl: b.logoUrl || '', ...(tenant.settings?.company || {}) };
  return (
    <div className="print-root">
      <PrintBar back={`/${slug}/${k.back}${type === 'invoice' || type === 'purchaseOrder' ? `/${id}` : ''}`} title={`${doc.number}`} auto={auto === '1'} designHref={`/${slug}/settings/documents`} />
      <div className="print-stage"><DocumentView s={readDocuments(tenant)} company={company} doc={doc} /></div>
    </div>
  );
}
