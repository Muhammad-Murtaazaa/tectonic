'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Children, cloneElement, isValidElement, useEffect, useId, useMemo, useRef, useState,
  type ReactElement, type ReactNode,
} from 'react';
import { act } from '../../../lib/api';
import { useFormRules } from '../../../lib/form-rules';
import {
  STAGES, blankLine, fmt, fmtDate, fmtShort, invoiceBalance, linePayload, lineTotals, rupees,
  stageLabel, toMinor, today, type LineDraft,
} from './_shared';

type Opt = { id: string; name: string; [k: string]: any };
function useAct() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [ok, setOk] = useState('');
  async function run(action: string, input: any, success: string, after?: (data: any) => void) {
    setBusy(true); setError(''); setOk('');
    try {
      const data = await act(action, input);
      setOk(success); router.refresh(); after?.(data);
      return data;
    } catch (e: any) { setError(e?.message || 'Something went wrong. Try again.'); return null; }
    finally { setBusy(false); }
  }
  return { busy, error, ok, run, setError };
}
const Feedback = ({ error, ok }: { error: string; ok: string }) => (
  <>{error ? <div className="sx-error" role="alert">{error}</div> : null}
    {ok ? <div className="sx-ok" role="status">{ok}</div> : null}</>
);
export function Drawer({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { closeRef.current(); return; }
      if (e.key !== 'Tab' || !ref.current) return;
      const focusable = [...ref.current.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      )].filter((el) => el.getClientRects().length > 0);
      if (!focusable.length) return;
      const first = focusable[0]; const last = focusable[focusable.length - 1];
      if (e.shiftKey && (document.activeElement === first || document.activeElement === ref.current)) {
        e.preventDefault(); last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault(); first.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('keydown', onKey); prev?.focus?.(); };
  }, []);
  return (
    <div className="sx-drawer-wrap" role="presentation" onClick={onClose}>
      <aside ref={ref} tabIndex={-1} className="sx-drawer" role="dialog" aria-modal="true"
        aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="sx-head"><h2>{title}</h2>
          <button className="sx-btn ghost small" onClick={onClose} aria-label="Close">Close</button></div>
        {children}
      </aside>
    </div>
  );
}
export function SalesNav({ links }: { links: [string, string][] }) {
  const pathname = usePathname() || '';
  return (
    <nav className="sx-nav" aria-label="Sales">
      {links.map(([label, href], i) => {
        const current = i === 0 ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);
        return <Link key={href} href={href} aria-current={current ? 'page' : undefined}>{label}</Link>;
      })}
    </nav>
  );
}
const exposureOfOpt = (c?: Opt | null) => c?.exposureMinor ?? c?.outstandingMinor ?? 0;
const overCredit = (c: Opt | null | undefined, addMinor: number) =>
  !!c?.creditLimitMinor && exposureOfOpt(c) + addMinor > c.creditLimitMinor;
/** Approver confirmation shown when a confirm/convert/invoice would pass the credit limit. */
function CreditApproval({ customer, addMinor, approved, setApproved, docLabel }: {
  customer?: Opt | null; addMinor: number; approved: boolean;
  setApproved: (v: boolean) => void; docLabel: string;
}) {
  if (!overCredit(customer, addMinor)) return null;
  const projected = exposureOfOpt(customer) + addMinor;
  return (
    <div className="sx-warn">
      This {docLabel} takes {customer?.name} to {fmt(projected)}, over their {fmt(customer?.creditLimitMinor)} credit
      limit ({fmt(exposureOfOpt(customer))} already committed in unpaid invoices and confirmed orders).
      It stays pending credit approval until an approver confirms.
      <label className="sx-check" style={{ marginTop: 10 }}>
        <input type="checkbox" checked={approved} onChange={(e) => setApproved(e.target.checked)} />
        <span>An approver has confirmed this {docLabel} may go over the credit limit.</span>
      </label>
    </div>);
}
// Associates the visible label with the first form control child (htmlFor/id)
// so clicking the label focuses it and assistive tech names it from the label.
// A non-control child (e.g. a read-only amount) gets a plain styled span.
function Field({ label, children }: { label: string; children: ReactNode }) {
  const id = useId();
  let assigned = false;
  const kids = Children.map(children, (child) => {
    if (!assigned && isValidElement(child)
      && ['input', 'select', 'textarea'].includes(child.type as string)
      && !(child.props as { id?: string }).id) {
      assigned = true;
      return cloneElement(child as ReactElement<{ id?: string }>, { id });
    }
    return child;
  });
  return (
    <div className="sx-field">
      {assigned ? <label htmlFor={id}>{label}</label> : <span className="sx-field-label">{label}</span>}
      {kids}
    </div>
  );
}

// ------------------------------------------------------------- line editor
export function LineEditor({ lines, setLines, products }: {
  lines: LineDraft[]; setLines: (l: LineDraft[]) => void; products: Opt[];
}) {
  const totals = lineTotals(lines);
  const set = (i: number, patch: Partial<LineDraft>) =>
    setLines(lines.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  return (
    <div className="sx-lines">
      {lines.map((l, i) => (
        <div className="sx-line" key={i}>
          <Field label="Item">
            <select className="sx-select" value={l.productId} aria-label={`Line ${i + 1} product`}
              onChange={(e) => {
                const p = products.find((x) => x.id === e.target.value);
                set(i, p ? { productId: p.id, description: p.name, rate: rupees(p.salePriceMinor), taxRate: String(p.taxRate || 0) }
                         : { productId: '' });
              }}>
              <option value="">Custom item…</option>
              {products.map((p) => <option key={p.id} value={p.id}>{p.name}{p.sku ? ` · ${p.sku}` : ''}</option>)}
            </select>
            <input className="sx-input" style={{ marginTop: 6 }} placeholder="Description" aria-label={`Line ${i + 1} description`} value={l.description}
              onChange={(e) => set(i, { description: e.target.value })} />
          </Field>
          <Field label="Qty"><input className="sx-input" inputMode="decimal" aria-label={`Line ${i + 1} quantity`} value={l.qty}
            onChange={(e) => set(i, { qty: e.target.value })} /></Field>
          <Field label="Rate (PKR)"><input className="sx-input" inputMode="decimal" aria-label={`Line ${i + 1} rate in PKR`} value={l.rate}
            onChange={(e) => set(i, { rate: e.target.value })} /></Field>
          <Field label="Disc %"><input className="sx-input" inputMode="decimal" aria-label={`Line ${i + 1} discount percent`} value={l.discountPct}
            onChange={(e) => set(i, { discountPct: e.target.value })} /></Field>
          <Field label="Tax %"><input className="sx-input" inputMode="decimal" aria-label={`Line ${i + 1} tax percent`} value={l.taxRate}
            onChange={(e) => set(i, { taxRate: e.target.value })} /></Field>
          <Field label="Amount"><div style={{ padding: '9px 0', textAlign: 'right' }}>
            {fmt(lineTotals([l]).totalMinor)}</div></Field>
          <button className="sx-btn ghost small" aria-label={`Remove line ${i + 1}`} disabled={lines.length === 1}
            onClick={() => setLines(lines.filter((_, j) => j !== i))}><span aria-hidden="true">×</span></button>
        </div>
      ))}
      <div><button className="sx-btn small" onClick={() => setLines([...lines, blankLine()])}>Add line</button></div>
      <div className="sx-totals">
        <div className="row"><span>Subtotal</span><span>{fmt(totals.subtotalMinor)}</span></div>
        <div className="row"><span>Sales tax</span><span>{fmt(totals.taxMinor)}</span></div>
        <div className="row grand"><span>Total</span><span>{fmt(totals.totalMinor)}</span></div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------- customers
export function CustomerDrawer({ customer, triggerLabel = 'New customer', primary }: {
  customer?: any; triggerLabel?: string; primary?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const { busy, error, ok, run } = useAct();
  const [f, setF] = useState<any>(null);
  const r = useFormRules('customer');
  const start = () => {
    setF({ name: customer?.name || '', phone: customer?.phone || '', email: customer?.email || '',
      ntn: customer?.ntn || '', city: customer?.city || '', address: customer?.address || '',
      creditLimit: rupees(customer?.creditLimitMinor), paymentTermsDays: String(customer?.paymentTermsDays ?? 30),
      status: customer?.status || 'active' });
    setOpen(true);
  };
  if (!open) return <button className={`sx-btn${primary ? ' primary' : ''}`} onClick={start}>{triggerLabel}</button>;
  return (
    <Drawer title={customer ? `Edit ${customer.name}` : 'New customer'} onClose={() => setOpen(false)}>
      <form className="sx-form" onSubmit={async (e) => {
        e.preventDefault();
        const data = await run('sales.upsertCustomer', {
          id: customer?.id, name: f.name,
          ...(r.show('phone') ? { phone: f.phone } : {}), ...(r.show('email') ? { email: f.email } : {}),
          ...(r.show('ntn') ? { ntn: f.ntn } : {}), ...(r.show('city') ? { city: f.city } : {}),
          ...(r.show('address') ? { address: f.address } : {}),
          ...(r.show('creditLimitMinor') ? { creditLimitMinor: toMinor(f.creditLimit) } : {}),
          ...(r.show('paymentTermsDays') ? { paymentTermsDays: Number(f.paymentTermsDays) || 0 } : {}),
          ...(r.show('status') ? { status: f.status } : {}),
        }, customer ? 'Customer saved.' : 'Customer created.');
        if (data) setTimeout(() => setOpen(false), 600);
      }}>
        <Feedback error={error} ok={ok} />
        <Field label={r.label('name', 'Customer name')}><input className="sx-input" required aria-label="Customer name" autoComplete="name" value={f.name}
          onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <div className="sx-form-row">
          {r.show('phone') && <Field label={r.label('phone', 'Phone')}><input className="sx-input" aria-label="Phone" type="tel" autoComplete="tel" required={r.required('phone')} value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>}
          {r.show('email') && <Field label={r.label('email', 'Email')}><input className="sx-input" type="email" aria-label="Email" autoComplete="email" required={r.required('email')} value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>}
        </div>
        <div className="sx-form-row">
          {r.show('ntn') && <Field label={r.label('ntn', 'NTN')}><input className="sx-input" aria-label="NTN" required={r.required('ntn')} value={f.ntn} onChange={(e) => setF({ ...f, ntn: e.target.value })} /></Field>}
          {r.show('city') && <Field label={r.label('city', 'City')}><input className="sx-input" aria-label="City" autoComplete="address-level2" required={r.required('city')} value={f.city} onChange={(e) => setF({ ...f, city: e.target.value })} /></Field>}
        </div>
        {r.show('address') && <Field label={r.label('address', 'Address')}><textarea className="sx-textarea" rows={2} aria-label="Address" autoComplete="street-address" required={r.required('address')} value={f.address}
          onChange={(e) => setF({ ...f, address: e.target.value })} /></Field>}
        <div className="sx-form-row">
          {r.show('creditLimitMinor') && <Field label={r.label('creditLimitMinor', 'Credit limit (PKR, 0 = no limit)')}><input className="sx-input" inputMode="decimal" aria-label="Credit limit in PKR, 0 means no limit" value={f.creditLimit}
            onChange={(e) => setF({ ...f, creditLimit: e.target.value })} /></Field>}
          {r.show('paymentTermsDays') && <Field label={r.label('paymentTermsDays', 'Payment terms (days)')}><input className="sx-input" inputMode="numeric" aria-label="Payment terms in days" value={f.paymentTermsDays}
            onChange={(e) => setF({ ...f, paymentTermsDays: e.target.value })} /></Field>}
        </div>
        {r.show('status') && <Field label={r.label('status', 'Status')}><select className="sx-select" aria-label="Status" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}>
          <option value="active">Active</option><option value="inactive">Inactive</option></select></Field>}
        <div className="sx-actions">
          <button className="sx-btn primary" disabled={busy}>{customer ? 'Save customer' : 'Create customer'}</button>
          <button type="button" className="sx-btn" onClick={() => setOpen(false)}>Cancel</button>
        </div>
        <a className="tx-customize-form" href={`/${(typeof window !== 'undefined' ? window.location.pathname : '/').split('/')[1]}/settings/forms?form=customer`}>Customize this form</a>
      </form>
    </Drawer>
  );
}

// ------------------------------------------------------------- deals / pipeline
export function DealDrawer({ customers, customerId, primary = true }:
  { customers: Opt[]; customerId?: string; primary?: boolean }) {
  const [open, setOpen] = useState(false);
  const { busy, error, ok, run } = useAct();
  const [f, setF] = useState({ title: '', customerId: customerId || '', value: '', stage: 'qualified', expectedCloseDate: '', notes: '' });
  if (!open) return <button className={`sx-btn${primary ? ' primary' : ''}`} onClick={() => setOpen(true)}>New deal</button>;
  return (
    <Drawer title="New deal" onClose={() => setOpen(false)}>
      <form className="sx-form" onSubmit={async (e) => {
        e.preventDefault();
        const data = await run('sales.createDeal', {
          title: f.title, customerId: f.customerId || undefined, valueMinor: toMinor(f.value),
          stage: f.stage, expectedCloseDate: f.expectedCloseDate || undefined, notes: f.notes || undefined,
        }, 'Deal created.');
        if (data) setTimeout(() => setOpen(false), 600);
      }}>
        <Feedback error={error} ok={ok} />
        <Field label="Deal title"><input className="sx-input" required aria-label="Deal title" value={f.title}
          onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
        <Field label="Customer"><select className="sx-select" aria-label="Customer" value={f.customerId}
          onChange={(e) => setF({ ...f, customerId: e.target.value })}>
          <option value="">No customer yet</option>
          {customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
        <div className="sx-form-row">
          <Field label="Value (PKR)"><input className="sx-input" inputMode="decimal" aria-label="Value in PKR" value={f.value}
            onChange={(e) => setF({ ...f, value: e.target.value })} /></Field>
          <Field label="Stage"><select className="sx-select" aria-label="Stage" value={f.stage}
            onChange={(e) => setF({ ...f, stage: e.target.value })}>
            {STAGES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}</select></Field>
        </div>
        <Field label="Expected close"><input className="sx-input" type="date" aria-label="Expected close date" value={f.expectedCloseDate}
          onChange={(e) => setF({ ...f, expectedCloseDate: e.target.value })} /></Field>
        <Field label="Notes"><textarea className="sx-textarea" rows={3} aria-label="Notes" value={f.notes}
          onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
        <div className="sx-actions"><button className="sx-btn primary" disabled={busy}>Create deal</button>
          <button type="button" className="sx-btn" onClick={() => setOpen(false)}>Cancel</button></div>
      </form>
    </Drawer>
  );
}

export function PipelineBoard({ slug, deals }: { slug: string; deals: any[] }) {
  const { busy, error, ok, run } = useAct();
  const [over, setOver] = useState('');
  const move = (deal: any, stage: string) => {
    if (deal.stage === stage) return;
    run('sales.moveDeal', { id: deal.id, stage }, `${deal.title} moved to ${stageLabel(stage)}.`);
  };
  return (
    <div>
      <Feedback error={error} ok={ok} />
      <div className="sx-board">
        {STAGES.map((s) => {
          const col = deals.filter((d) => (d.stage || 'qualified') === s.key);
          const total = col.reduce((a, d) => a + (d.valueMinor || 0), 0);
          const idx = STAGES.findIndex((x) => x.key === s.key);
          return (
            <section key={s.key} aria-label={`${s.label} deals`} className={`sx-col${over === s.key ? ' over' : ''}`}
              onDragOver={(e) => { e.preventDefault(); setOver(s.key); }}
              onDragLeave={() => setOver('')}
              onDrop={(e) => {
                e.preventDefault(); setOver('');
                const deal = deals.find((d) => d.id === e.dataTransfer.getData('text/plain'));
                if (deal) move(deal, s.key);
              }}>
              <h2 aria-label={`${s.label}, ${col.length} deals`}>{s.label}<span className="sx-muted" aria-hidden="true">{col.length}</span></h2>
              <div className="col-total">{fmtShort(total)} · {s.probability}%</div>
              {col.map((d) => (
                <article key={d.id} className="sx-deal" draggable aria-label={d.title}
                  onDragStart={(e) => e.dataTransfer.setData('text/plain', d.id)}>
                  <div className="t"><Link href={`/${slug}/sales/deals/${d.id}`}>{d.title}</Link></div>
                  <div className="meta">{d.customerName || 'No customer'}{d.ownerName ? ` · ${d.ownerName}` : ''}
                    {d.expectedCloseDate ? ` · closes ${fmtDate(d.expectedCloseDate)}` : ''}</div>
                  <div className="val">{fmtShort(d.valueMinor)}</div>
                  <div className="sx-move">
                    {idx > 0 ? <button className="sx-btn small" disabled={busy}
                      aria-label={`Move ${d.title} back to ${STAGES[idx - 1].label}`}
                      onClick={() => move(d, STAGES[idx - 1].key)}>
                      <span aria-hidden="true">←</span> {STAGES[idx - 1].label}</button> : null}
                    {idx < STAGES.length - 1 ? <button className="sx-btn small" disabled={busy}
                      aria-label={`Move ${d.title} to ${STAGES[idx + 1].label}`}
                      onClick={() => move(d, STAGES[idx + 1].key)}>
                      {STAGES[idx + 1].label} <span aria-hidden="true">→</span></button> : null}
                  </div>
                </article>
              ))}
              {!col.length ? <div className="sx-empty sx-small">Drop deals here</div> : null}
            </section>
          );
        })}
      </div>
    </div>
  );
}

export function MoveDealSelect({ deal }: { deal: any }) {
  const { busy, error, ok, run } = useAct();
  const [stage, setStage] = useState(deal.stage || 'qualified');
  return (
    <div className="sx-form">
      <Feedback error={error} ok={ok} />
      <Field label="Stage">
        <select className="sx-select" aria-label="Stage" value={stage} disabled={busy}
          onChange={async (e) => {
            const next = e.target.value; setStage(next);
            const data = await run('sales.moveDeal', { id: deal.id, stage: next },
              `Moved to ${stageLabel(next)}.`);
            if (!data) setStage(deal.stage || 'qualified');
          }}>
          {STAGES.map((s) => <option key={s.key} value={s.key}>{s.label} · {s.probability}%</option>)}
        </select>
      </Field>
    </div>
  );
}

// ------------------------------------------------------------- quotes / orders
export function NewQuoteDrawer({ slug, customers, products, dealId, customerId, primary = true }: {
  slug: string; customers: Opt[]; products: Opt[]; dealId?: string; customerId?: string; primary?: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const { busy, error, ok, run } = useAct();
  const [customer, setCustomer] = useState(customerId || '');
  const [validUntil, setValidUntil] = useState('');
  const [lines, setLines] = useState<LineDraft[]>([blankLine()]);
  if (!open) return <button className={`sx-btn${primary ? ' primary' : ''}`} onClick={() => setOpen(true)}>New quote</button>;
  return (
    <Drawer title="New quote" onClose={() => setOpen(false)}>
      <form className="sx-form" onSubmit={async (e) => {
        e.preventDefault();
        const data = await run('sales.createQuote', {
          customerId: customer, dealId, lines: linePayload(lines),
          validUntil: validUntil || undefined,
        }, 'Quote created.');
        if (data?.id) router.push(`/${slug}/sales/quotes/${data.id}`);
      }}>
        <Feedback error={error} ok={ok} />
        <div className="sx-form-row">
          <Field label="Customer"><select className="sx-select" required aria-label="Customer" value={customer}
            onChange={(e) => setCustomer(e.target.value)}>
            <option value="">Choose customer…</option>
            {customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
          <Field label="Valid until"><input className="sx-input" type="date" aria-label="Valid until" value={validUntil}
            onChange={(e) => setValidUntil(e.target.value)} /></Field>
        </div>
        <LineEditor lines={lines} setLines={setLines} products={products} />
        <div className="sx-actions"><button className="sx-btn primary" disabled={busy}>Create quote</button>
          <button type="button" className="sx-btn" onClick={() => setOpen(false)}>Cancel</button></div>
      </form>
    </Drawer>
  );
}

export function QuoteEditor({ quote, customers, products }: { quote: any; customers: Opt[]; products: Opt[] }) {
  const { busy, error, ok, run } = useAct();
  const [customer, setCustomer] = useState(quote.customerId || '');
  const [validUntil, setValidUntil] = useState(String(quote.validUntil || '').slice(0, 10));
  const [notes, setNotes] = useState(quote.notes || '');
  const [approved, setApproved] = useState(false);
  const [lines, setLines] = useState<LineDraft[]>((quote.lines?.length ? quote.lines : [{}]).map((l: any) => ({
    productId: l.productId || '', description: l.description || '', qty: String(l.qty ?? 1),
    rate: rupees(l.unitPriceMinor), discountPct: String(l.discountPct ?? 0), taxRate: String(l.taxRate ?? 0),
  })));
  const editable = ['draft', 'sent'].includes(quote.status);
  const convertible = ['draft', 'sent', 'accepted'].includes(quote.status);
  const cust = customers.find((c) => c.id === customer);
  const totals = lineTotals(lines);
  const needsApproval = convertible && overCredit(cust, totals.totalMinor);
  const save = (msg: string) => run('sales.updateQuote',
    { id: quote.id, customerId: customer, validUntil: validUntil || undefined, notes, lines: linePayload(lines) }, msg);
  return (
    <div className="sx-form">
      <Feedback error={error} ok={ok} />
      {!editable && quote.status !== 'converted' ? (
        <div className="sx-warn">This quote is {quote.status} and can no longer be edited, sent or converted.
          Create a new quote instead.</div>) : null}
      <fieldset disabled={!editable} style={{ border: 0, padding: 0, margin: 0, display: 'contents' }}>
        <div className="sx-form-row">
          <Field label="Customer"><select className="sx-select" aria-label="Customer" value={customer}
            onChange={(e) => { setCustomer(e.target.value); setApproved(false); }}>
            {customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
          <Field label="Valid until"><input className="sx-input" type="date" aria-label="Valid until" value={validUntil}
            onChange={(e) => setValidUntil(e.target.value)} /></Field>
        </div>
        <LineEditor lines={lines} setLines={setLines} products={products} />
        <Field label="Notes"><textarea className="sx-textarea" rows={2} aria-label="Notes" value={notes}
          onChange={(e) => setNotes(e.target.value)} /></Field>
      </fieldset>
      {convertible ? <CreditApproval customer={cust} addMinor={totals.totalMinor}
        approved={approved} setApproved={setApproved} docLabel="order" /> : null}
      <div className="sx-actions">
        {editable ? <button className="sx-btn" disabled={busy} onClick={() =>
          save('Quote saved as a new revision.')}>Save quote</button> : null}
        {editable ? <button className="sx-btn" disabled={busy} onClick={async () => {
          const saved = await save('Quote saved.');
          if (saved) run('sales.sendQuote', { id: quote.id }, 'Quote sent to the customer.');
        }}>Send quote</button> : null}
        {convertible ? <button className="sx-btn primary" disabled={busy || (needsApproval && !approved)}
          onClick={async () => {
            // Convert what is on screen, not the last saved revision.
            if (editable && !(await save('Quote saved.'))) return;
            run('sales.convertQuoteToOrder',
              { id: quote.id, confirm: true, creditApproved: approved || undefined },
              'Converted to a confirmed sales order.');
          }}>Convert to order</button> : null}
        {quote.status === 'converted'
          ? <span className="sx-muted sx-small">Converted to order</span> : null}
      </div>
    </div>
  );
}

export function OrderActions({ order, warehouses, customer }: {
  order: any; warehouses: Opt[]; customer?: Opt | null;
}) {
  const { busy, error, ok, run } = useAct();
  const [warehouseId, setWarehouseId] = useState(warehouses[0]?.id || '');
  const [approved, setApproved] = useState(false);
  const deliverable = ['confirmed', 'partially_delivered'].includes(order.status);
  const invoiceable = ['confirmed', 'partially_delivered', 'delivered'].includes(order.status)
    && (order.remainingMinor === undefined || order.remainingMinor > 0);
  // Draft: confirming adds the order total to exposure. Confirmed: the
  // order is already counted, invoicing it adds nothing new.
  const addMinor = order.status === 'draft' ? (order.totalMinor || 0) : 0;
  const needsApproval = (order.status === 'draft' || invoiceable) && overCredit(customer, addMinor);
  return (
    <div className="sx-form">
      <Feedback error={error} ok={ok} />
      {needsApproval ? <CreditApproval customer={customer} addMinor={addMinor}
        approved={approved} setApproved={setApproved}
        docLabel={order.status === 'draft' ? 'order' : 'invoice'} /> : null}
      <div className="sx-actions">
        {order.status === 'draft' ? <button className="sx-btn" disabled={busy || (needsApproval && !approved)}
          onClick={() => run('sales.confirmOrder',
            { id: order.id, creditApproved: approved || undefined }, `${order.number} confirmed.`)}>Confirm order</button> : null}
        {deliverable && warehouses.length > 1 ? (
          <select className="sx-select" style={{ width: 'min(200px,100%)' }} value={warehouseId} aria-label="Warehouse"
            onChange={(e) => setWarehouseId(e.target.value)}>
            {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
          </select>) : null}
        {deliverable ? <button className="sx-btn" disabled={busy}
          onClick={() => run('sales.createDelivery', { salesOrderId: order.id, warehouseId: warehouseId || undefined },
            'Delivery recorded; stock issued and COGS posted.')}>Deliver remaining</button> : null}
        {invoiceable ? <button className="sx-btn" disabled={busy || (needsApproval && !approved)}
          onClick={() => run('sales.createInvoice',
            { salesOrderId: order.id, creditApproved: approved || undefined },
            'Invoice issued for the uninvoiced balance and posted to receivables.')}>Invoice this order</button> : null}
      </div>
    </div>
  );
}
export function ConvertQuoteButton({ quote, customer }: { quote: any; customer?: Opt | null }) {
  const { busy, error, ok, run } = useAct();
  const [approved, setApproved] = useState(false);
  if (!['draft', 'sent', 'accepted'].includes(quote.status))
    return <span className="sx-muted sx-small">{quote.status === 'converted' ? 'Converted' : quote.status}</span>;
  const needsApproval = overCredit(customer, quote.totalMinor || 0);
  return (
    <span>
      <button className="sx-btn small" disabled={busy || (needsApproval && !approved)}
        onClick={() => run('sales.convertQuoteToOrder',
          { id: quote.id, confirm: true, creditApproved: approved || undefined },
          'Converted to a confirmed order.')}>
        Convert to order</button>
      {needsApproval ? (
        <label className="sx-check sx-small" style={{ marginTop: 6 }}>
          <input type="checkbox" checked={approved} onChange={(e) => setApproved(e.target.checked)} />
          <span>Over {fmt(customer?.creditLimitMinor)} credit limit — approver confirmed</span>
        </label>) : null}
      {error ? <div className="sx-error sx-small" role="alert">{error}</div> : null}
      {ok ? <div className="sx-ok sx-small" role="status">{ok}</div> : null}
    </span>
  );
}

// ------------------------------------------------------------- invoices
export function NewInvoiceDrawer({ customers, products, defaultOpen, customerId, orders }: {
  customers: Opt[]; products: Opt[]; defaultOpen?: boolean; customerId?: string; orders?: Opt[];
}) {
  const [open, setOpen] = useState(!!defaultOpen);
  const { busy, error, ok, run } = useAct();
  const [customer, setCustomer] = useState(customerId || '');
  const [orderId, setOrderId] = useState('');
  const [issueDate, setIssueDate] = useState(today());
  const [dueDate, setDueDate] = useState('');
  const [lines, setLines] = useState<LineDraft[]>([blankLine()]);
  const [approved, setApproved] = useState(false);
  const cust = customers.find((c) => c.id === customer);
  const totals = lineTotals(lines);
  const overLimit = useMemo(() => {
    if (!cust?.creditLimitMinor) return 0;
    // From an order, its uninvoiced part is already in exposure; typing
    // lines adds the new total on top of exposure.
    const projected = exposureOfOpt(cust) + (orderId ? 0 : totals.totalMinor);
    return projected > cust.creditLimitMinor ? projected - cust.creditLimitMinor : 0;
  }, [cust, totals.totalMinor, orderId]);
  if (!open) return <button className="sx-btn primary" onClick={() => setOpen(true)}>New invoice</button>;
  const submit = (draft: boolean) => run('sales.createInvoice', {
    customerId: customer || undefined, salesOrderId: orderId || undefined,
    lines: orderId ? undefined : linePayload(lines),
    issueDate, dueDate: dueDate || undefined, draft,
    creditApproved: approved || undefined,
  }, draft ? 'Draft invoice saved. Nothing posted yet.' : 'Invoice issued and posted: Dr receivables, Cr sales and tax.',
  (data) => { if (data) setTimeout(() => setOpen(false), 700); });
  return (
    <Drawer title="New invoice" onClose={() => setOpen(false)}>
      <form className="sx-form" onSubmit={(e) => { e.preventDefault(); submit(false); }}>
        <Feedback error={error} ok={ok} />
        <Field label="Customer"><select className="sx-select" required={!orderId} aria-label="Customer" value={customer}
          disabled={!!orderId}
          onChange={(e) => { setCustomer(e.target.value); setApproved(false); }}>
          <option value="">Choose customer…</option>
          {customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
        {cust ? <div className="sx-muted sx-small">
          Outstanding {fmt(cust.outstandingMinor)} · committed incl. confirmed orders {fmt(exposureOfOpt(cust))} · terms {cust.paymentTermsDays} days
          {cust.creditLimitMinor ? ` · credit limit ${fmt(cust.creditLimitMinor)}` : ' · no credit limit set'}</div> : null}
        {orders?.length ? <Field label="From sales order (optional)">
          <select className="sx-select" aria-label="From sales order (optional)" value={orderId} onChange={(e) => {
              setOrderId(e.target.value); setApproved(false);
              const ord = orders.find((o) => o.id === e.target.value);
              if (ord?.customerId) setCustomer(ord.customerId);
            }}>
            <option value="">Type lines myself</option>
            {orders.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </select></Field> : null}
        <div className="sx-form-row">
          <Field label="Invoice date"><input className="sx-input" type="date" aria-label="Invoice date" value={issueDate}
            onChange={(e) => setIssueDate(e.target.value)} /></Field>
          <Field label="Due date (blank = customer terms)"><input className="sx-input" type="date" aria-label="Due date, blank uses customer terms" value={dueDate}
            onChange={(e) => setDueDate(e.target.value)} /></Field>
        </div>
        {!orderId ? <LineEditor lines={lines} setLines={setLines} products={products} /> : null}
        {overLimit > 0 ? (
          <div className="sx-warn">
            This invoice takes {cust?.name} {fmt(overLimit)} over their {fmt(cust?.creditLimitMinor)} credit limit,
            counting unpaid invoices and confirmed orders. It needs an approver before it can be issued
            (a draft can still be saved).
            <label className="sx-check" style={{ marginTop: 10 }}>
              <input type="checkbox" checked={approved} onChange={(e) => setApproved(e.target.checked)} />
              <span>An approver has confirmed this invoice may go over the credit limit.</span>
            </label>
          </div>) : null}
        <div className="sx-actions">
          <button className="sx-btn primary" disabled={busy || (overLimit > 0 && !approved)}>Send invoice</button>
          <button type="button" className="sx-btn" disabled={busy} onClick={() => submit(true)}>Save draft</button>
          <button type="button" className="sx-btn" onClick={() => setOpen(false)}>Cancel</button>
        </div>
        <div className="sx-muted sx-small">Sending posts Dr 1130 Accounts receivable / Cr 4110 Sales (+ Cr 2130 Sales tax payable).</div>
      </form>
    </Drawer>
  );
}

export function RecordPayment({ invoices, invoice, triggerLabel = 'Record payment' }: {
  invoices?: any[]; invoice?: any; triggerLabel?: string;
}) {
  const [open, setOpen] = useState(false);
  const { busy, error, ok, run } = useAct();
  const allOpen = (invoices || (invoice ? [invoice] : [])).filter((i) => invoiceBalance(i) > 0);
  const payCustomers = [...new Map(allOpen.map((i) => [i.customerId, i.customerName || 'Customer'])).entries()];
  const [payCustomer, setPayCustomer] = useState(invoice?.customerId || '');
  const activeCustomer = payCustomers.some(([id]) => id === payCustomer)
    ? payCustomer : payCustomers[0]?.[0] || '';
  const openInvoices = allOpen.filter((i) => i.customerId === activeCustomer);
  const [selected, setSelected] = useState<Record<string, string>>({});
  const [method, setMethod] = useState('bank');
  const [date, setDate] = useState(today());
  const [reference, setReference] = useState('');
  if (!openInvoices.length) return null;
  if (!open) return <button className="sx-btn" onClick={() => {
    setSelected(Object.fromEntries(openInvoices.map((i) => [i.id, invoice && i.id === invoice.id ? rupees(invoiceBalance(i)) : ''])));
    setOpen(true);
  }}>{triggerLabel}</button>;
  const allocations = openInvoices
    .filter((i) => toMinor(selected[i.id] || '') > 0)
    .map((i) => ({ invoiceId: i.id, amountMinor: toMinor(selected[i.id]) }));
  const total = allocations.reduce((a, x) => a + x.amountMinor, 0);
  return (
    <Drawer title="Record payment" onClose={() => setOpen(false)}>
      <form className="sx-form" onSubmit={async (e) => {
        e.preventDefault();
        const data = await run('sales.recordPayment', {
          customerId: activeCustomer, allocations, method, date,
          reference: reference || undefined,
        }, `Payment of ${fmt(total)} recorded: Dr ${method === 'cash' ? 'cash' : 'bank'}, Cr receivables.`);
        if (data) setTimeout(() => setOpen(false), 700);
      }}>
        <Feedback error={error} ok={ok} />
        <div className="sx-muted sx-small">Allocate the payment across open invoices. Leave an invoice blank to skip it.</div>
        {payCustomers.length > 1 ? (
          <Field label="Customer"><select className="sx-select" aria-label="Customer" value={activeCustomer}
            onChange={(e) => { setPayCustomer(e.target.value); setSelected({}); }}>
            {payCustomers.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select></Field>) : null}
        {openInvoices.map((inv) => (
          <div className="sx-form-row" key={inv.id} style={{ alignItems: 'end' }}>
            <div><strong>{inv.number}</strong><div className="sx-muted sx-small">
              {fmt(invoiceBalance(inv))} outstanding · due {fmtDate(inv.dueDate)}</div></div>
            <Field label="Pay (PKR)"><input className="sx-input" inputMode="decimal" aria-label={`Pay in PKR for invoice ${inv.number}`} value={selected[inv.id] || ''}
              onChange={(e) => setSelected({ ...selected, [inv.id]: e.target.value })} /></Field>
          </div>
        ))}
        <div className="sx-form-row">
          <Field label="Received by"><select className="sx-select" aria-label="Received by" value={method} onChange={(e) => setMethod(e.target.value)}>
            <option value="bank">Bank transfer</option><option value="cash">Cash</option>
            <option value="cheque">Cheque</option><option value="online">Online</option></select></Field>
          <Field label="Date"><input className="sx-input" type="date" aria-label="Date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
        </div>
        <Field label="Reference"><input className="sx-input" aria-label="Reference" value={reference}
          onChange={(e) => setReference(e.target.value)} placeholder="Bank reference, cheque no…" /></Field>
        <div className="sx-totals"><div className="row grand"><span>Total received</span><span>{fmt(total)}</span></div></div>
        <div className="sx-actions">
          <button className="sx-btn primary" disabled={busy || total <= 0}>Record payment</button>
          <button type="button" className="sx-btn" onClick={() => setOpen(false)}>Cancel</button>
        </div>
      </form>
    </Drawer>
  );
}

export function InvoiceActions({ invoice, customer }: { invoice: any; customer?: Opt | null }) {
  const { busy, error, ok, run } = useAct();
  const [creditOpen, setCreditOpen] = useState(false);
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [approved, setApproved] = useState(false);
  const maxCreditMinor = Math.max(0, (invoice.totalMinor || 0) - (invoice.creditedMinor || 0));
  const creditMinor = toMinor(amount);
  const issueAddMinor = invoice.salesOrderId ? 0 : (invoice.totalMinor || 0);
  const needsApproval = invoice.status === 'draft' && overCredit(customer, issueAddMinor);
  return (
    <div className="sx-form">
      <Feedback error={error} ok={ok} />
      {needsApproval ? <CreditApproval customer={customer} addMinor={issueAddMinor}
        approved={approved} setApproved={setApproved} docLabel="invoice" /> : null}
      <div className="sx-actions">
        {invoice.status === 'draft' ? <button className="sx-btn primary" disabled={busy || (needsApproval && !approved)}
          onClick={() => run('sales.issueInvoice',
            { id: invoice.id, creditApproved: approved || undefined },
            'Invoice issued and posted to receivables.')}>
          Issue invoice</button> : null}
        {invoice.status !== 'draft' && invoice.status !== 'void' && maxCreditMinor > 0
          ? <button className="sx-btn" onClick={() => setCreditOpen(true)}>Create credit note</button> : null}
      </div>
      {creditOpen ? (
        <Drawer title={`Credit note against ${invoice.number}`} onClose={() => setCreditOpen(false)}>
          <form className="sx-form" onSubmit={async (e) => {
            e.preventDefault();
            const data = await run('sales.createCreditNote', {
              invoiceId: invoice.id, amountMinor: toMinor(amount), reason: reason || undefined,
            }, 'Credit note issued: Dr sales, Cr receivables.');
            if (data) setTimeout(() => setCreditOpen(false), 700);
          }}>
            <Feedback error={error} ok={ok} />
            <div className="sx-muted sx-small">{fmt(invoiceBalance(invoice))} still outstanding on {invoice.number}.
              You can credit up to {fmt(maxCreditMinor)} (invoice total less credits already given).</div>
            <Field label="Credit amount (PKR, incl. tax)"><input className="sx-input" required inputMode="decimal"
              aria-label="Credit amount in PKR, including tax" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
            <Field label="Reason"><input className="sx-input" aria-label="Reason" value={reason}
              onChange={(e) => setReason(e.target.value)} placeholder="Returned goods, price correction…" /></Field>
            <div className="sx-actions">
              <button className="sx-btn primary" disabled={busy || creditMinor <= 0 || creditMinor > maxCreditMinor}>Issue credit note</button>
              <button type="button" className="sx-btn" onClick={() => setCreditOpen(false)}>Cancel</button>
            </div>
          </form>
        </Drawer>) : null}
    </div>
  );
}
