/**
 * A printable business document (invoice, quote, purchase order) laid out by
 * the workspace's letterhead settings. Pure render: used by the live preview
 * in Settings → Documents and by the print page.
 */
export interface DocSettings {
  layout: 'classic' | 'modern' | 'bold' | 'minimal'; accent: string; font: string; paper: 'A4' | 'Letter' | 'A5';
  margins: 'narrow' | 'normal' | 'wide'; logoPosition: 'left' | 'center' | 'right'; showLogo: boolean;
  headerFields: string[]; columns: string[]; titles: Record<string, string>; footer: string; terms: string; bank: string;
  showSignature: boolean; signatureLabel: string; watermark: boolean; showBalance: boolean;
}
export interface DocCompany { name: string; logoUrl?: string; address?: string; phone?: string; email?: string; website?: string; ntn?: string; strn?: string; legalName?: string }
export interface DocLine { sku?: string; description: string; qty: number; uom?: string; rateMinor: number; discountPct?: number; taxRate?: number; amountMinor: number }
export interface DocData {
  type: 'invoice' | 'quote' | 'purchaseOrder'; number: string; date?: string; dueDate?: string; dueLabel?: string; status?: string;
  party: { label: string; name: string; address?: string; city?: string; phone?: string; email?: string; ntn?: string };
  lines: DocLine[]; subtotalMinor: number; taxMinor: number; totalMinor: number; paidMinor?: number; currency?: string; reference?: string;
}

const money = (m: number, cur = 'PKR') => `${cur} ${(m / 100).toLocaleString('en-PK', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const date = (d?: string) => (d ? new Date(`${String(d).slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '—');
const FIELD_LABEL: Record<string, string> = { ntn: 'NTN', strn: 'STRN' };
const COL: Record<string, { label: string; right?: boolean }> = {
  sku: { label: 'SKU' }, qty: { label: 'Qty', right: true }, rate: { label: 'Rate', right: true },
  discount: { label: 'Disc.', right: true }, tax: { label: 'Tax', right: true }, amount: { label: 'Amount', right: true },
};

export default function DocumentView({ s, company, doc, scale = 1 }: { s: DocSettings; company: DocCompany; doc: DocData; scale?: number }) {
  const cur = doc.currency || 'PKR';
  const cols = ['sku', 'qty', 'rate', 'discount', 'tax', 'amount'].filter((c) => s.columns.includes(c));
  const balance = Math.max(0, doc.totalMinor - (doc.paidMinor || 0));
  const stamp = !s.watermark ? null : doc.status === 'draft' ? 'DRAFT' : doc.type === 'invoice' && balance === 0 && doc.totalMinor > 0 ? 'PAID' : doc.status === 'void' ? 'VOID' : null;
  const lines = s.headerFields.map((f) => {
    const v = (company as any)[f];
    return v ? `${FIELD_LABEL[f] ? `${FIELD_LABEL[f]} ` : ''}${v}` : null;
  }).filter(Boolean) as string[];
  return (
    <article className="doc" data-layout={s.layout} data-paper={s.paper} data-margins={s.margins} data-logo={s.logoPosition}
      style={{ ['--doc-accent' as string]: s.accent, fontFamily: `'${s.font}', system-ui, sans-serif`, ...(scale !== 1 ? { zoom: scale } : {}) }}>
      {stamp && <div className="doc-stamp" aria-hidden>{stamp}</div>}
      <header className="doc-head">
        <div className="doc-brand">
          {s.showLogo && (company.logoUrl
            // eslint-disable-next-line @next/next/no-img-element
            ? <img src={company.logoUrl} alt="" className="doc-logo" />
            : <div className="doc-monogram" aria-hidden>{company.name.slice(0, 1)}</div>)}
          <div>
            <div className="doc-company">{company.legalName || company.name}</div>
            {lines.map((l) => <div key={l} className="doc-muted">{l}</div>)}
          </div>
        </div>
        <div className="doc-title-block">
          <h1 className="doc-title">{s.titles[doc.type] || doc.type}</h1>
          <dl className="doc-meta">
            <div><dt>Number</dt><dd>{doc.number}</dd></div>
            <div><dt>Date</dt><dd>{date(doc.date)}</dd></div>
            {doc.dueDate && <div><dt>{doc.dueLabel || 'Due'}</dt><dd>{date(doc.dueDate)}</dd></div>}
            {doc.reference && <div><dt>Reference</dt><dd>{doc.reference}</dd></div>}
          </dl>
        </div>
      </header>

      <section className="doc-party">
        <div>
          <div className="doc-label">{doc.party.label}</div>
          <div className="doc-party-name">{doc.party.name}</div>
          {doc.party.address && <div className="doc-muted">{doc.party.address}</div>}
          {doc.party.city && <div className="doc-muted">{doc.party.city}</div>}
          {(doc.party.phone || doc.party.email) && <div className="doc-muted">{[doc.party.phone, doc.party.email].filter(Boolean).join(' · ')}</div>}
          {doc.party.ntn && <div className="doc-muted">NTN {doc.party.ntn}</div>}
        </div>
        {doc.type === 'invoice' && s.showBalance && (
          <div className="doc-due">
            <div className="doc-label">Balance due</div>
            <div className="doc-due-amount">{money(balance, cur)}</div>
          </div>
        )}
      </section>

      <table className="doc-lines">
        <thead><tr><th>#</th><th>Description</th>{cols.map((c) => <th key={c} className={COL[c]!.right ? 'r' : ''}>{COL[c]!.label}</th>)}</tr></thead>
        <tbody>
          {doc.lines.map((l, i) => (
            <tr key={i}>
              <td className="doc-muted">{i + 1}</td>
              <td>{l.description}</td>
              {cols.map((c) => (
                <td key={c} className={COL[c]!.right ? 'r' : ''}>
                  {c === 'sku' ? l.sku || '—' : c === 'qty' ? `${l.qty.toLocaleString('en-PK')}${l.uom ? ` ${l.uom}` : ''}`
                    : c === 'rate' ? money(l.rateMinor, cur) : c === 'discount' ? (l.discountPct ? `${l.discountPct}%` : '—')
                    : c === 'tax' ? (l.taxRate ? `${l.taxRate}%` : '—') : money(l.amountMinor, cur)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>

      <section className="doc-bottom">
        <div className="doc-notes">
          {s.terms && <><div className="doc-label">Terms</div><p>{s.terms}</p></>}
          {s.bank && <><div className="doc-label">Bank details</div><p>{s.bank}</p></>}
        </div>
        <dl className="doc-totals">
          <div><dt>Subtotal</dt><dd>{money(doc.subtotalMinor, cur)}</dd></div>
          <div><dt>Sales tax</dt><dd>{money(doc.taxMinor, cur)}</dd></div>
          <div className="doc-grand"><dt>Total</dt><dd>{money(doc.totalMinor, cur)}</dd></div>
          {doc.type === 'invoice' && (doc.paidMinor || 0) > 0 && <div><dt>Paid</dt><dd>− {money(doc.paidMinor || 0, cur)}</dd></div>}
          {doc.type === 'invoice' && s.showBalance && <div className="doc-balance"><dt>Balance</dt><dd>{money(balance, cur)}</dd></div>}
        </dl>
      </section>

      {s.showSignature && (
        <section className="doc-sign"><div className="doc-sign-line" /><div className="doc-muted">{s.signatureLabel}</div></section>
      )}
      <footer className="doc-foot">{s.footer}{company.website ? <span> · {company.website}</span> : null}</footer>
    </article>
  );
}

export const SAMPLE_DOC: Record<DocData['type'], DocData> = {
  invoice: {
    type: 'invoice', number: 'INV-2027-0042', date: '2027-01-02', dueDate: '2027-02-01', status: 'issued',
    party: { label: 'Bill to', name: 'Mehran Cloth House', address: 'Plot 14, Hussain Agahi Road', city: 'Multan', phone: '0337-1002329', ntn: '4412345-6' },
    lines: [
      { sku: 'DYD-POP-NVY', description: 'Dyed poplin, navy', qty: 1200, uom: 'm', rateMinor: 31920, taxRate: 18, amountMinor: 38304000 },
      { sku: 'DYD-TWL-KHK', description: 'Dyed twill, khaki', qty: 800, uom: 'm', rateMinor: 36064, discountPct: 5, taxRate: 18, amountMinor: 27408640 },
      { sku: 'PKG-CTN', description: 'Export cartons', qty: 40, uom: 'pcs', rateMinor: 30000, taxRate: 18, amountMinor: 1200000 },
    ],
    subtotalMinor: 66912640, taxMinor: 12044275, totalMinor: 78956915, paidMinor: 20000000,
  },
  quote: {
    type: 'quote', number: 'QT-2027-0018', date: '2027-01-02', dueDate: '2027-01-16', dueLabel: 'Valid until', status: 'sent',
    party: { label: 'Prepared for', name: 'Sialkot Stitch Co', city: 'Sialkot', phone: '0324-1000548' },
    lines: [{ sku: 'GRG-SHT-7668', description: 'Greige sheeting 76×68', qty: 5000, uom: 'm', rateMinor: 18500, taxRate: 18, amountMinor: 92500000 }],
    subtotalMinor: 92500000, taxMinor: 16650000, totalMinor: 109150000,
  },
  purchaseOrder: {
    type: 'purchaseOrder', number: 'PO-2027-0007', date: '2027-01-02', dueDate: '2027-01-12', dueLabel: 'Expected', status: 'approved',
    party: { label: 'Supplier', name: 'Multan Cotton Ginners', city: 'Multan', phone: '061-4512345', ntn: '3312456-1' },
    lines: [{ sku: 'RAW-CTN-BALE', description: 'Sindh cotton bale', qty: 60, uom: 'bale', rateMinor: 5780000, taxRate: 0, amountMinor: 346800000 }],
    subtotalMinor: 346800000, taxMinor: 0, totalMinor: 346800000,
  },
};
