'use client';
// Interactive Purchasing controls: every mutation goes through /api/action
// (purchasing.* actions), then the server page is refreshed.
import { useRouter } from 'next/navigation';
import { useEffect, useId, useRef, useState, type CSSProperties, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import { act } from '../../../lib/api';
import { fmtQty } from './ui';

// Buttons are .pur-btn / .pur-btn--primary in purchasing.css (pill,
// control-md, hover states). Fields match the design-system field box:
// radius-md on surface-raised, control-md tall.
const input: CSSProperties = {
  width: '100%', minHeight: 'var(--control-md)', border: '1px solid var(--line-strong)',
  borderRadius: 'var(--radius-md)', padding: '8px 12px', boxSizing: 'border-box',
  background: 'var(--surface-raised)', color: 'var(--ink)', fontSize: 14, fontFamily: 'inherit',
};
const label: CSSProperties = { display: 'block', fontSize: 13, lineHeight: '16px', fontWeight: 500, marginBottom: 6 };
const field: CSSProperties = { marginBottom: 12, minWidth: 0 };
const errBox: CSSProperties = {
  background: 'var(--danger-fill)', color: 'var(--danger-text)', borderRadius: 'var(--radius-lg)',
  padding: '12px 16px', marginBottom: 12, fontSize: 13, lineHeight: '18px', overflowWrap: 'anywhere',
};
const fieldset: CSSProperties = {
  border: '1px solid var(--line)', borderRadius: 'var(--radius-lg)',
  margin: '0 0 12px', padding: '12px 16px 4px', minWidth: 0,
};
const legend: CSSProperties = { fontSize: 13, fontWeight: 600, padding: '0 6px' };
const toMinor = (rupees: string) => Math.round((parseFloat(rupees) || 0) * 100);

function useAction() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async (fn: () => Promise<any>, after?: (data: any) => void) => {
    setBusy(true); setError('');
    try {
      const data = await fn();
      if (after) after(data); else router.refresh();
    } catch (e: any) {
      setError(e?.message || 'Something went wrong');
    } finally { setBusy(false); }
  };
  return { busy, error, setError, run, router };
}

export function ActionButton({ action, payload, children, primary, confirmText, href, ariaLabel }: {
  action: string; payload: any; children: ReactNode; primary?: boolean; confirmText?: string; href?: string;
  ariaLabel?: string;
}) {
  const { busy, error, run, router } = useAction();
  return (
    <span style={{ display: 'inline-flex', flexDirection: 'column', gap: 4 }}>
      <button type="button" disabled={busy} aria-busy={busy || undefined} aria-label={ariaLabel}
        className={primary ? 'pur-btn pur-btn--primary' : 'pur-btn'}
        style={busy ? { opacity: 0.6, cursor: 'wait' } : undefined}
        onClick={() => { if (!confirmText || window.confirm(confirmText)) run(() => act(action, payload), href ? () => router.push(href) : undefined); }}>
        {busy ? 'Working…' : children}
      </button>
      {error ? <span role="alert" style={{ color: 'var(--danger-text)', fontSize: 12, maxWidth: 320 }}>{error}</span> : null}
    </span>
  );
}

function Drawer({ title, openLabel, openAriaLabel, primary, children }: {
  title: string; openLabel: string; openAriaLabel?: string; primary?: boolean;
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const openerRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const close = () => { setOpen(false); openerRef.current?.focus(); };

  // Modal behaviour: move focus into the dialog on open, keep the page
  // behind it from scrolling, and restore both on close.
  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const dialog = dialogRef.current;
    const firstField = dialog?.querySelector<HTMLElement>('input, select, textarea');
    (firstField ?? dialog?.querySelector<HTMLElement>('button'))?.focus();
    return () => { document.body.style.overflow = prevOverflow; };
  }, [open]);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') { e.stopPropagation(); close(); return; }
    if (e.key !== 'Tab' || !dialogRef.current) return;
    const focusable = [...dialogRef.current.querySelectorAll<HTMLElement>(
      'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
    )].filter((el) => el.offsetParent !== null || el === document.activeElement);
    if (focusable.length === 0) return;
    const first = focusable[0]; const last = focusable[focusable.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  };

  return (
    <>
      <button type="button" ref={openerRef} className={primary ? 'pur-btn pur-btn--primary' : 'pur-btn'}
        aria-haspopup="dialog" aria-expanded={open} aria-label={openAriaLabel}
        onClick={() => (open ? close() : setOpen(true))}>{openLabel}</button>
      {open ? (
        <>
          <div aria-hidden onClick={close} style={{
            position: 'fixed', inset: 0, zIndex: 59,
            background: 'color-mix(in srgb, var(--canvas) 72%, transparent)',
          }} />
          <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby={titleId} onKeyDown={onKeyDown} style={{
            position: 'fixed', top: 0, right: 0, bottom: 0, width: 'min(480px, 100vw)', zIndex: 60,
            background: 'var(--surface)', borderLeft: '1px solid var(--line)', boxShadow: 'var(--shadow-float)',
            padding: 24, overflowY: 'auto', boxSizing: 'border-box',
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 16 }}>
              <h2 id={titleId} style={{ margin: 0, fontSize: 20, lineHeight: '26px', fontWeight: 500, overflowWrap: 'anywhere' }}>{title}</h2>
              <button type="button" className="pur-btn" aria-label={`Close ${title}`} onClick={close}>Close</button>
            </div>
            {children(close)}
          </div>
        </>
      ) : null}
    </>
  );
}

type Opt = { id: string; name: string };
const options = (xs: Opt[]) => xs.map((x) => <option key={x.id} value={x.id}>{x.name}</option>);

// ------------------------------------------------------------- requisition
export function RequisitionForm({ products, primary = true }: { products: Opt[]; primary?: boolean }) {
  const { busy, error, run } = useAction();
  const submit = (e: FormEvent<HTMLFormElement>, close: () => void) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    run(() => act('purchasing.createRequisition', {
      title: f.get('title') || undefined,
      productId: f.get('productId') || undefined,
      department: f.get('department') || undefined,
      neededBy: f.get('neededBy') || undefined,
      qty: parseFloat(String(f.get('qty'))) || 1,
      unitPriceMinor: toMinor(String(f.get('rate') || '0')),
      notes: f.get('notes') || undefined,
    }), () => { close(); window.location.reload(); });
  };
  return (
    <Drawer title="New requisition" openLabel="New requisition" primary={primary}>
      {(close) => (
        <form onSubmit={(e) => submit(e, close)}>
          {error ? <div role="alert" style={errBox}>{error}</div> : null}
          <div style={field}><label style={label} htmlFor="rq-title">What is needed</label>
            <input id="rq-title" name="title" style={input} required placeholder="Ring travellers 2/0" /></div>
          <div style={field}><label style={label} htmlFor="rq-product">Product (optional)</label>
            <select id="rq-product" name="productId" style={input} defaultValue=""><option value="">Not a stocked product</option>{options(products)}</select></div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <div style={field}><label style={label} htmlFor="rq-qty">Quantity</label>
              <input id="rq-qty" name="qty" type="number" min="0" step="any" required style={input} /></div>
            <div style={field}><label style={label} htmlFor="rq-rate">Estimated rate (PKR)</label>
              <input id="rq-rate" name="rate" type="number" min="0" step="any" style={input} /></div>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <div style={field}><label style={label} htmlFor="rq-dept">Department</label>
              <input id="rq-dept" name="department" style={input} placeholder="Spinning" /></div>
            <div style={field}><label style={label} htmlFor="rq-needed">Needed by</label>
              <input id="rq-needed" name="neededBy" type="date" style={input} /></div>
          </div>
          <div style={field}><label style={label} htmlFor="rq-notes">Notes</label>
            <textarea id="rq-notes" name="notes" style={input} rows={3} /></div>
          <button type="submit" disabled={busy} className="pur-btn pur-btn--primary">{busy ? 'Saving…' : 'Send for approval'}</button>
        </form>
      )}
    </Drawer>
  );
}

// --------------------------------------------------------------------- RFQ
export function RfqForm({ slug, suppliers, products }: { slug: string; suppliers: Opt[]; products: Opt[] }) {
  const { busy, error, run, router } = useAction();
  const [picked, setPicked] = useState<string[]>([]);
  const submit = (e: FormEvent<HTMLFormElement>, close: () => void) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    run(() => act('purchasing.createRfq', {
      title: f.get('title'), productId: f.get('productId') || undefined,
      qty: parseFloat(String(f.get('qty'))) || 1, uom: f.get('uom') || undefined,
      closesAt: f.get('closesAt') || undefined, supplierIds: picked,
    }), (rfq: any) => { close(); router.push(`/${slug}/purchasing/rfqs/${rfq.id}/compare`); });
  };
  return (
    <Drawer title="New RFQ" openLabel="New RFQ" primary>
      {(close) => (
        <form onSubmit={(e) => submit(e, close)}>
          {error ? <div role="alert" style={errBox}>{error}</div> : null}
          <div style={field}><label style={label} htmlFor="rfq-title">What are you buying</label>
            <input id="rfq-title" name="title" style={input} required placeholder="Raw cotton grade 3" /></div>
          <div style={field}><label style={label} htmlFor="rfq-product">Product (optional)</label>
            <select id="rfq-product" name="productId" style={input} defaultValue=""><option value="">Not a stocked product</option>{options(products)}</select></div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: 12 }}>
            <div style={field}><label style={label} htmlFor="rfq-qty">Quantity</label>
              <input id="rfq-qty" name="qty" type="number" min="0" step="any" required style={input} /></div>
            <div style={field}><label style={label} htmlFor="rfq-uom">Unit</label>
              <input id="rfq-uom" name="uom" style={input} placeholder="bale" /></div>
            <div style={field}><label style={label} htmlFor="rfq-closes">Closes</label>
              <input id="rfq-closes" name="closesAt" type="date" style={input} /></div>
          </div>
          <fieldset style={fieldset}>
            <legend style={legend}>Ask these suppliers</legend>
            {suppliers.length === 0 ? <p style={{ margin: 8, color: 'var(--ink-muted)' }}>Add a supplier first.</p> : suppliers.map((s) => (
              <label key={s.id} style={{ display: 'flex', gap: 8, alignItems: 'center', minHeight: 32, padding: '4px 8px', overflowWrap: 'anywhere' }}>
                <input type="checkbox" checked={picked.includes(s.id)}
                  onChange={(e) => setPicked(e.target.checked ? [...picked, s.id] : picked.filter((x) => x !== s.id))} />
                {s.name}
              </label>
            ))}
          </fieldset>
          <button type="submit" disabled={busy} className="pur-btn pur-btn--primary">{busy ? 'Saving…' : 'Create RFQ'}</button>
        </form>
      )}
    </Drawer>
  );
}

export function QuoteForm({ rfqId, suppliers }: { rfqId: string; suppliers: Opt[] }) {
  const { busy, error, run } = useAction();
  const submit = (e: FormEvent<HTMLFormElement>, close: () => void) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    run(() => act('purchasing.recordRfqQuote', {
      rfqId, supplierId: f.get('supplierId'),
      unitPriceMinor: toMinor(String(f.get('rate'))),
      freightPerUnitMinor: toMinor(String(f.get('freight') || '0')),
      leadDays: f.get('leadDays') ? parseInt(String(f.get('leadDays')), 10) : undefined,
      validUntil: f.get('validUntil') || undefined,
      notes: f.get('notes') || undefined,
    }), () => { close(); window.location.reload(); });
  };
  return (
    <Drawer title="Record a quote" openLabel="Record quote">
      {(close) => (
        <form onSubmit={(e) => submit(e, close)}>
          {error ? <div role="alert" style={errBox}>{error}</div> : null}
          <div style={field}><label style={label} htmlFor="q-supplier">Supplier</label>
            <select id="q-supplier" name="supplierId" style={input} required>{options(suppliers)}</select></div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <div style={field}><label style={label} htmlFor="q-rate">Price per unit (PKR)</label>
              <input id="q-rate" name="rate" type="number" min="0" step="any" required style={input} /></div>
            <div style={field}><label style={label} htmlFor="q-freight">Freight per unit (PKR)</label>
              <input id="q-freight" name="freight" type="number" min="0" step="any" style={input} /></div>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <div style={field}><label style={label} htmlFor="q-lead">Lead time (days)</label>
              <input id="q-lead" name="leadDays" type="number" min="0" style={input} /></div>
            <div style={field}><label style={label} htmlFor="q-valid">Valid until</label>
              <input id="q-valid" name="validUntil" type="date" style={input} /></div>
          </div>
          <div style={field}><label style={label} htmlFor="q-notes">Notes</label>
            <textarea id="q-notes" name="notes" style={input} rows={2} /></div>
          <button type="submit" disabled={busy} className="pur-btn pur-btn--primary">{busy ? 'Saving…' : 'Save quote'}</button>
        </form>
      )}
    </Drawer>
  );
}

// ---------------------------------------------------------------------- PO
type PoLineDraft = { productId: string; description: string; qty: string; rate: string };
export function PoForm({ slug, suppliers, products, warehouses, thresholdLabel }: {
  slug: string; suppliers: Opt[]; products: Opt[]; warehouses: Opt[]; thresholdLabel: string;
}) {
  const { busy, error, run, router } = useAction();
  const [lines, setLines] = useState<PoLineDraft[]>([{ productId: '', description: '', qty: '', rate: '' }]);
  const total = lines.reduce((a, l) => a + (parseFloat(l.qty) || 0) * (parseFloat(l.rate) || 0), 0);
  const submit = (e: FormEvent<HTMLFormElement>, close: () => void) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    run(async () => {
      const po: any = await act('purchasing.createPo', {
        supplierId: f.get('supplierId'),
        warehouseId: f.get('warehouseId') || undefined,
        expectedDate: f.get('expectedDate') || undefined,
        lines: lines.filter((l) => l.qty).map((l) => ({
          productId: l.productId || undefined,
          description: l.description || undefined,
          qty: parseFloat(l.qty),
          unitPriceMinor: toMinor(l.rate),
        })),
      });
      if (f.get('submitNow')) return act('purchasing.submitPo', { id: po.id });
      return po;
    }, (po: any) => { close(); router.push(`/${slug}/purchasing/orders/${po.id}`); });
  };
  const setLine = (i: number, patch: Partial<PoLineDraft>) =>
    setLines(lines.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  return (
    <Drawer title="New purchase order" openLabel="New purchase order" primary>
      {(close) => (
        <form onSubmit={(e) => submit(e, close)}>
          {error ? <div role="alert" style={errBox}>{error}</div> : null}
          <div style={field}><label style={label} htmlFor="po-supplier">Supplier</label>
            <select id="po-supplier" name="supplierId" style={input} required>{options(suppliers)}</select></div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <div style={field}><label style={label} htmlFor="po-wh">Receive into</label>
              <select id="po-wh" name="warehouseId" style={input} defaultValue=""><option value="">Default warehouse</option>{options(warehouses)}</select></div>
            <div style={field}><label style={label} htmlFor="po-exp">Expected</label>
              <input id="po-exp" name="expectedDate" type="date" style={input} /></div>
          </div>
          {lines.map((l, i) => (
            <fieldset key={i} style={fieldset}>
              <legend style={legend}>Line {i + 1}</legend>
              <div style={field}><label style={label} htmlFor={`po-prod-${i}`}>Product</label>
                <select id={`po-prod-${i}`} aria-label={`Line ${i + 1} product`} style={input} value={l.productId} onChange={(e) => setLine(i, { productId: e.target.value })}>
                  <option value="">Not a stocked product</option>{options(products)}
                </select></div>
              <div style={field}><label style={label} htmlFor={`po-desc-${i}`}>Description</label>
                <input id={`po-desc-${i}`} aria-label={`Line ${i + 1} description`} style={input} value={l.description} onChange={(e) => setLine(i, { description: e.target.value })} /></div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <div style={field}><label style={label} htmlFor={`po-qty-${i}`}>Quantity</label>
                  <input id={`po-qty-${i}`} aria-label={`Line ${i + 1} quantity`} type="number" min="0" step="any" required style={input} value={l.qty} onChange={(e) => setLine(i, { qty: e.target.value })} /></div>
                <div style={field}><label style={label} htmlFor={`po-rate-${i}`}>Rate (PKR)</label>
                  <input id={`po-rate-${i}`} aria-label={`Line ${i + 1} rate in PKR`} type="number" min="0" step="any" required style={input} value={l.rate} onChange={(e) => setLine(i, { rate: e.target.value })} /></div>
              </div>
              {lines.length > 1 ? (
                <button type="button" className="pur-btn" aria-label={`Remove line ${i + 1}`}
                  onClick={() => setLines(lines.filter((_, j) => j !== i))}>Remove line</button>
              ) : null}
            </fieldset>
          ))}
          <button type="button" className="pur-btn" style={{ marginBottom: 12 }}
            onClick={() => setLines([...lines, { productId: '', description: '', qty: '', rate: '' }])}>Add line</button>
          <p style={{ margin: '0 0 12px' }} aria-live="polite">
            Total <strong style={{ fontVariantNumeric: 'tabular-nums' }}>PKR {total.toLocaleString('en-PK', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong>.
            Orders above {thresholdLabel} go to the owner for approval when submitted.
          </p>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 12 }}>
            <input type="checkbox" name="submitNow" defaultChecked /> Submit now (draft otherwise)
          </label>
          <button type="submit" disabled={busy} className="pur-btn pur-btn--primary">{busy ? 'Saving…' : 'Create purchase order'}</button>
        </form>
      )}
    </Drawer>
  );
}

// ----------------------------------------------------------------- receive
export function ReceiveForm({ slug, poId, warehouses, lines }: {
  slug: string; poId: string; warehouses: Opt[];
  lines: { id: string; description: string; uom?: string | null; ordered: number; received: number }[];
}) {
  const { busy, error, run, router } = useAction();
  const [qtys, setQtys] = useState<Record<string, string>>(
    Object.fromEntries(lines.map((l) => [l.id, String(Math.max(0, l.ordered - l.received))])),
  );
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    run(() => act('purchasing.receiveGoods', {
      poId,
      warehouseId: f.get('warehouseId') || undefined,
      deliveryNote: f.get('deliveryNote') || undefined,
      lines: lines
        .map((l) => ({ poLineId: l.id, qty: parseFloat(qtys[l.id]) || 0 }))
        .filter((l) => l.qty > 0),
    }), (grn: any) => router.push(`/${slug}/purchasing/receipts/${grn.id}`));
  };
  return (
    <form onSubmit={submit}>
      {error ? <div role="alert" style={errBox}>{error}</div> : null}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
        <div style={field}><label style={label} htmlFor="rc-wh">Received into</label>
          <select id="rc-wh" name="warehouseId" style={input} defaultValue=""><option value="">Default warehouse</option>{options(warehouses)}</select></div>
        <div style={field}><label style={label} htmlFor="rc-dn">Delivery note</label>
          <input id="rc-dn" name="deliveryNote" style={input} placeholder="DN 44871" /></div>
      </div>
      {lines.map((l) => (
        <div key={l.id} style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 12, alignItems: 'end', marginBottom: 12 }}>
          <div>
            <strong>{l.description}</strong>
            <div id={`rc-desc-${l.id}`} style={{ color: 'var(--ink-muted)', fontSize: 13 }}>
              Ordered {fmtQty(l.ordered)}{l.uom ? ` ${l.uom}` : ''} · received {fmtQty(l.received)} · outstanding {fmtQty(Math.max(0, l.ordered - l.received))}
            </div>
          </div>
          <div>
            <label style={label} htmlFor={`rc-qty-${l.id}`}>Receiving now</label>
            <input id={`rc-qty-${l.id}`} aria-label={`Receiving now for ${l.description}`}
              aria-describedby={`rc-desc-${l.id}`} type="number" min="0" step="any" style={input}
              value={qtys[l.id] ?? ''} onChange={(e) => setQtys({ ...qtys, [l.id]: e.target.value })} />
          </div>
        </div>
      ))}
      <p style={{ color: 'var(--ink-muted)', fontSize: 13 }}>
        Partial receipts are fine — receive what arrived and the rest stays outstanding.
        Stock and the Dr Inventory / Cr GRNI posting happen on save.
      </p>
      <button type="submit" disabled={busy} className="pur-btn pur-btn--primary">{busy ? 'Receiving…' : 'Receive goods'}</button>
    </form>
  );
}

// ------------------------------------------------------------------- bills
export function CreateBillForm({ pos, primary = true }: { pos: { id: string; label: string }[]; primary?: boolean }) {
  const { busy, error, run } = useAction();
  const submit = (e: FormEvent<HTMLFormElement>, close: () => void) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    run(() => act('purchasing.createBill', {
      poId: f.get('poId'),
      supplierInvoiceNo: f.get('supplierInvoiceNo') || undefined,
      date: f.get('date') || undefined,
      dueDate: f.get('dueDate') || undefined,
    }), () => { close(); window.location.reload(); });
  };
  return (
    <Drawer title="Create bill from PO" openLabel="Create bill from PO" primary={primary}>
      {(close) => (
        <form onSubmit={(e) => submit(e, close)}>
          {error ? <div role="alert" style={errBox}>{error}</div> : null}
          <p style={{ color: 'var(--ink-muted)', marginTop: 0 }}>
            Lines come from what was received and not yet billed, at PO rates, then the 3-way match runs.
          </p>
          <div style={field}><label style={label} htmlFor="bill-po">Purchase order</label>
            <select id="bill-po" name="poId" style={input} required>
              {pos.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
            </select></div>
          <div style={field}><label style={label} htmlFor="bill-no">Supplier invoice no.</label>
            <input id="bill-no" name="supplierInvoiceNo" style={input} placeholder="FB-7741" /></div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <div style={field}><label style={label} htmlFor="bill-date">Bill date</label>
              <input id="bill-date" name="date" type="date" style={input} /></div>
            <div style={field}><label style={label} htmlFor="bill-due">Due date</label>
              <input id="bill-due" name="dueDate" type="date" style={input} /></div>
          </div>
          <button type="submit" disabled={busy || pos.length === 0} aria-busy={busy || undefined}
            className="pur-btn pur-btn--primary">{busy ? 'Saving…' : 'Create bill'}</button>
          {pos.length === 0 ? <p style={{ color: 'var(--ink-muted)' }}>No PO has received, unbilled goods yet.</p> : null}
        </form>
      )}
    </Drawer>
  );
}

export function PayBillsBar({ bills }: { bills: { id: string; label: string; outstandingLabel: string; variance: boolean }[] }) {
  const { busy, error, run } = useAction();
  const [picked, setPicked] = useState<string[]>([]);
  const payable = bills.filter((b) => !b.variance);
  return (
    <div role="group" aria-label="Matched bills to pay">
      {error ? <div role="alert" style={errBox}>{error}</div> : null}
      {payable.length === 0 ? (
        <p style={{ color: 'var(--ink-muted)', margin: 0 }}>No matched, unpaid bills to pay.</p>
      ) : (
        <>
          {payable.map((b) => (
            <label key={b.id} style={{ display: 'flex', gap: 8, alignItems: 'center', minHeight: 32, padding: '4px 0', overflowWrap: 'anywhere' }}>
              <input type="checkbox" checked={picked.includes(b.id)}
                onChange={(e) => setPicked(e.target.checked ? [...picked, b.id] : picked.filter((x) => x !== b.id))} />
              {b.label} · {b.outstandingLabel}
            </label>
          ))}
          <p aria-live="polite" style={{ margin: '8px 0 0', color: 'var(--ink-muted)', fontSize: 13 }}>
            {picked.length === 0 ? 'No bills selected.' : `${picked.length} bill${picked.length === 1 ? '' : 's'} selected.`}
          </p>
          <button type="button" disabled={busy || picked.length === 0} aria-busy={busy || undefined}
            className="pur-btn pur-btn--primary" style={{ marginTop: 10 }}
            onClick={() => run(() => act('purchasing.payBills', { billIds: picked, method: 'bank' }),
              () => window.location.reload())}>
            {busy ? 'Paying…' : picked.length ? `Pay ${picked.length} selected from bank` : 'Pay selected from bank'}
          </button>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- suppliers
export function SupplierForm({ supplier }: {
  supplier?: { id: string; name: string; phone?: string; email?: string; ntn?: string; city?: string; category?: string; paymentTermsDays?: number; status?: string };
}) {
  const { busy, error, run } = useAction();
  const submit = (e: FormEvent<HTMLFormElement>, close: () => void) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    run(() => act('purchasing.upsertSupplier', {
      id: supplier?.id,
      name: f.get('name'), phone: f.get('phone') || undefined, email: f.get('email') || undefined,
      ntn: f.get('ntn') || undefined, city: f.get('city') || undefined, category: f.get('category') || undefined,
      address: f.get('address') || undefined,
      paymentTermsDays: f.get('paymentTermsDays') ? parseInt(String(f.get('paymentTermsDays')), 10) : undefined,
      status: f.get('status') || undefined,
    }), () => { close(); window.location.reload(); });
  };
  return (
    <Drawer title={supplier ? `Edit ${supplier.name}` : 'New supplier'} openLabel={supplier ? 'Edit' : 'New supplier'}
      openAriaLabel={supplier ? `Edit ${supplier.name}` : undefined} primary={!supplier}>
      {(close) => (
        <form onSubmit={(e) => submit(e, close)}>
          {error ? <div role="alert" style={errBox}>{error}</div> : null}
          <div style={field}><label style={label} htmlFor={`sup-name-${supplier?.id ?? 'new'}`}>Name</label>
            <input id={`sup-name-${supplier?.id ?? 'new'}`} name="name" style={input} required defaultValue={supplier?.name} /></div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <div style={field}><label style={label} htmlFor={`sup-phone-${supplier?.id ?? 'new'}`}>Phone</label><input id={`sup-phone-${supplier?.id ?? 'new'}`} name="phone" type="tel" autoComplete="tel" style={input} defaultValue={supplier?.phone ?? ''} /></div>
            <div style={field}><label style={label} htmlFor={`sup-email-${supplier?.id ?? 'new'}`}>Email</label><input id={`sup-email-${supplier?.id ?? 'new'}`} name="email" type="email" autoComplete="email" style={input} defaultValue={supplier?.email ?? ''} /></div>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <div style={field}><label style={label} htmlFor={`sup-ntn-${supplier?.id ?? 'new'}`}>NTN</label><input id={`sup-ntn-${supplier?.id ?? 'new'}`} name="ntn" style={input} defaultValue={supplier?.ntn ?? ''} /></div>
            <div style={field}><label style={label} htmlFor={`sup-city-${supplier?.id ?? 'new'}`}>City</label><input id={`sup-city-${supplier?.id ?? 'new'}`} name="city" autoComplete="address-level2" style={input} defaultValue={supplier?.city ?? ''} /></div>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <div style={field}><label style={label} htmlFor={`sup-category-${supplier?.id ?? 'new'}`}>Category</label><input id={`sup-category-${supplier?.id ?? 'new'}`} name="category" style={input} defaultValue={supplier?.category ?? ''} placeholder="Raw material" /></div>
            <div style={field}><label style={label} htmlFor={`sup-terms-${supplier?.id ?? 'new'}`}>Payment terms (days)</label>
              <input id={`sup-terms-${supplier?.id ?? 'new'}`} name="paymentTermsDays" type="number" min="0" style={input} defaultValue={supplier?.paymentTermsDays ?? 30} /></div>
          </div>
          <div style={field}><label style={label} htmlFor={`sup-address-${supplier?.id ?? 'new'}`}>Address</label>
            <textarea id={`sup-address-${supplier?.id ?? 'new'}`} name="address" autoComplete="street-address" style={input} rows={2} /></div>
          <div style={field}><label style={label} htmlFor={`sup-status-${supplier?.id ?? 'new'}`}>Status</label>
            <select id={`sup-status-${supplier?.id ?? 'new'}`} name="status" style={input} defaultValue={supplier?.status ?? 'active'}>
              <option value="active">Active</option><option value="preferred">Preferred</option>
              <option value="watch">Watch</option><option value="blocked">Blocked</option>
            </select></div>
          <button type="submit" disabled={busy} className="pur-btn pur-btn--primary">{busy ? 'Saving…' : supplier ? 'Save supplier' : 'Add supplier'}</button>
        </form>
      )}
    </Drawer>
  );
}
