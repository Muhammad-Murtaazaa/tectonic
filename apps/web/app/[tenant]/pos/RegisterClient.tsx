'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { Banknote, CreditCard, Landmark, Minus, Plus, Printer, ScanBarcode, Search, Trash2, UserPlus, Wallet, WifiOff, X } from 'lucide-react';
import { act } from '../../../lib/api';
import { fmt, toMinorInput } from './_format';

type Product = { id: string; name: string; sku: string; barcode: string; category: string; baseUom: string; salePriceMinor: number; taxRate: number; stockByWarehouse: Record<string, number> };
type Customer = { id: string; name: string; phone: string; code: string };
type Method = 'cash' | 'card' | 'bank' | 'wallet';
type PayRow = { method: Method; amount: string; ref: string };
const METHODS: { key: Method; label: string; Icon: any }[] = [
  { key: 'cash', label: 'Cash', Icon: Banknote },
  { key: 'card', label: 'Card', Icon: CreditCard },
  { key: 'bank', label: 'Bank transfer', Icon: Landmark },
  { key: 'wallet', label: 'Wallet / Raast', Icon: Wallet },
];

export default function RegisterClient(props: {
  tenantSlug: string; tenantName: string; currency: string; cashierName: string;
  products: Product[]; customers: Customer[];
  registers: { id: string; name: string; warehouseId: string | null }[];
  initialShift: any | null;
}) {
  const { currency } = props;
  const [shift, setShift] = useState<any | null>(props.initialShift);
  const [registerId, setRegisterId] = useState(props.initialShift?.registerId ?? props.registers[0]?.id ?? '');
  const [floatAmt, setFloatAmt] = useState('10000');
  const [cart, setCart] = useState<Record<string, number>>({});
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('All');
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [sheet, setSheet] = useState(false);
  const [custSearch, setCustSearch] = useState('');
  const [step, setStep] = useState<'sale' | 'payment' | 'complete'>('sale');
  const [discountPct, setDiscountPct] = useState('0');
  const [payRows, setPayRows] = useState<PayRow[]>([{ method: 'cash', amount: '', ref: '' }]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [done, setDone] = useState<any | null>(null);
  const [online, setOnline] = useState(true);
  const [queued, setQueued] = useState<any[]>([]);
  const searchRef = useRef<HTMLInputElement>(null);
  const customerBtnRef = useRef<HTMLButtonElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const completeHeadingRef = useRef<HTMLHeadingElement>(null);
  const payBtnRef = useRef<HTMLButtonElement>(null);
  const prevStepRef = useRef(step);
  const closeSheet = useCallback(() => {
    setSheet(false);
    // Return focus to the trigger; the sheet unmounts on close.
    requestAnimationFrame(() => customerBtnRef.current?.focus());
  }, []);
  const completeSaleRef = useRef<() => Promise<void>>(async () => {});
  const queueKey = `tectonic-pos-queue-${props.tenantSlug}`;

  const syncingRef = useRef(false);
  const readQueue = useCallback((): any[] => {
    try {
      const parsed = JSON.parse(localStorage.getItem(queueKey) || '[]');
      return Array.isArray(parsed) ? parsed.filter((q) => q && q.payload) : [];
    } catch { return []; }
  }, [queueKey]);

  const loadQueue = useCallback(() => { setQueued(readQueue()); }, [readQueue]);

  const syncQueue = useCallback(async () => {
    // Mount, the online event and Sync now can race; one run at a time so
    // the stored queue is never rewritten from a stale copy. (Server-side
    // clientUuid idempotency already prevents duplicate orders.)
    if (syncingRef.current) return;
    syncingRef.current = true;
    try {
      const items = readQueue();
      if (!items.length) { setQueued([]); return; }
      const left: any[] = [];
      for (const item of items) {
        try { await act('pos.createPosOrder', item.payload); }
        catch (e: any) { left.push({ ...item, error: e?.message || 'Sync failed' }); }
      }
      localStorage.setItem(queueKey, JSON.stringify(left));
      setQueued(left);
      if (left.length < items.length) setError('');
    } finally { syncingRef.current = false; }
  }, [queueKey, readQueue]);

  const discardQueued = (clientUuid: string) => {
    if (!window.confirm('Discard this queued sale? It will never sync and no order will be recorded.')) return;
    const left = readQueue().filter((q) => q.clientUuid !== clientUuid);
    localStorage.setItem(queueKey, JSON.stringify(left));
    setQueued(left);
  };

  useEffect(() => {
    setOnline(navigator.onLine);
    loadQueue();
    const on = () => { setOnline(true); void syncQueue(); };
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    if (navigator.onLine) void syncQueue();
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, [loadQueue, syncQueue]);

  const categories = useMemo(() => ['All', ...Array.from(new Set(props.products.map((p) => p.category)))], [props.products]);
  const visible = props.products.filter((p) =>
    (category === 'All' || p.category === category) &&
    (!search || `${p.name} ${p.sku} ${p.barcode}`.toLowerCase().includes(search.toLowerCase())));
  const cartLines = Object.entries(cart)
    .map(([id, qty]) => ({ product: props.products.find((p) => p.id === id)!, qty }))
    .filter((l) => l.product && l.qty > 0);
  const subtotalMinor = cartLines.reduce((a, l) => a + Math.round(l.qty * l.product.salePriceMinor), 0);
  const discountMinor = Math.round(subtotalMinor * Math.min(100, Math.max(0, parseFloat(discountPct) || 0)) / 100);
  const totalMinor = subtotalMinor - discountMinor;
  const taxMinor = Math.round(cartLines.reduce((a, l) => {
    const r = l.product.taxRate > 1 ? l.product.taxRate / 100 : l.product.taxRate;
    const net = Math.round(l.qty * l.product.salePriceMinor);
    return a + (r > 0 ? (net * r) / (1 + r) : 0);
  }, 0) * (subtotalMinor ? totalMinor / subtotalMinor : 0));
  const itemCount = cartLines.reduce((a, l) => a + l.qty, 0);
  const tenderedMinor = payRows.reduce((a, r) => a + toMinorInput(r.amount), 0);
  const changeMinor = tenderedMinor - totalMinor;
  const nonCashMinor = payRows.filter((r) => r.method !== 'cash').reduce((a, r) => a + toMinorInput(r.amount), 0);
  // Sellable stock = the shift/register warehouse only, matching the server.
  const activeWarehouseId: string | null =
    shift?.warehouseId ?? props.registers.find((r) => r.id === registerId)?.warehouseId ?? null;
  const onHandOf = (p: Product) =>
    activeWarehouseId ? (p.stockByWarehouse[activeWarehouseId] ?? 0) : (p.stockByWarehouse[''] ?? 0);

  const add = (p: Product) => setCart((c) => ({ ...c, [p.id]: Math.round(((c[p.id] ?? 0) + 1) * 10000) / 10000 }));
  const setQty = (id: string, qty: number) =>
    setCart((c) => { const n = { ...c }; if (!(qty > 0)) delete n[id]; else n[id] = Math.round(qty * 10000) / 10000; return n; });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      const typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT');
      if (e.key === '/' && !typing) { e.preventDefault(); searchRef.current?.focus(); searchRef.current?.select(); }
      if (e.key === 'F2') {
        e.preventDefault();
        if (step === 'sale' && cartLines.length && shift) { setStep('payment'); setPayRows([{ method: 'cash', amount: String(totalMinor / 100), ref: '' }]); }
        else if (step === 'payment' && changeMinor >= 0 && nonCashMinor <= totalMinor) void completeSaleRef.current();
      }
      if (e.key === 'Escape') { if (sheet) closeSheet(); if (step === 'payment') setStep('sale'); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [step, sheet, closeSheet, cartLines.length, shift, totalMinor, changeMinor, nonCashMinor]);

  const onSearchEnter = () => {
    const q = search.trim().toLowerCase();
    if (!q) return;
    const exact = props.products.find((p) => p.barcode.toLowerCase() === q || p.sku.toLowerCase() === q);
    // A scanned code that matches nothing must not add the first search hit;
    // Enter quick-adds only an exact code or a single remaining match.
    const target = exact ?? (visible.length === 1 ? visible[0] : undefined);
    if (target) { add(target); setSearch(''); }
    else setNotice(visible.length ? 'Several products match. Tap the right one, or scan the exact barcode.' : 'No product matches that code.');
  };

  async function openShift() {
    setBusy(true); setError('');
    try {
      const s = await act('pos.openShift', { registerId: registerId || undefined, openingFloatMinor: toMinorInput(floatAmt) });
      setShift({ ...s, salesMinor: s.salesMinor || 0 });
      if (s.alreadyOpen) {
        setNotice(`A shift is already open on ${s.registerName || 'this register'}${s.openedByName ? ` (${s.openedByName})` : ''} with float ${fmt(s.openingFloatMinor || 0, currency)}. Your float was not added.`);
      }
    } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  }

  const completingRef = useRef(false);
  const attemptRef = useRef<{ fingerprint: string; clientUuid: string; soldAt: string } | null>(null);

  async function completeSale() {
    if (completingRef.current) return;
    if (!shift) { setError('Open a shift before taking payment'); return; }
    if (changeMinor < 0) { setError('Payments do not cover the sale total'); return; }
    if (nonCashMinor > totalMinor) { setError('Card/bank payments cannot exceed the total. Change can only come from cash.'); return; }
    const body = {
      shiftId: shift.id,
      customerId: customer?.id,
      discountMinor,
      lines: cartLines.map((l) => ({ productId: l.product.id, qty: l.qty, unitPriceMinor: l.product.salePriceMinor })),
      payments: payRows.filter((r) => toMinorInput(r.amount) > 0)
        .map((r) => ({ method: r.method, amountMinor: toMinorInput(r.amount), ref: r.ref || undefined })),
    };
    // Same cart + payments retried (lost response, double tap) reuses the
    // clientUuid and soldAt, so the server returns the first order instead
    // of recording the sale twice.
    const fingerprint = JSON.stringify(body);
    if (attemptRef.current?.fingerprint !== fingerprint) {
      attemptRef.current = { fingerprint, clientUuid: crypto.randomUUID(), soldAt: new Date().toISOString() };
    }
    const payload = { clientUuid: attemptRef.current.clientUuid, soldAt: attemptRef.current.soldAt, ...body };
    let changeLeft = changeMinor;
    const appliedPayments = body.payments.map((pay) => {
      let amountMinor = pay.amountMinor;
      if (pay.method === 'cash' && changeLeft > 0) {
        const take = Math.min(changeLeft, amountMinor);
        amountMinor -= take;
        changeLeft -= take;
      }
      return { method: pay.method, amountMinor };
    }).filter((pay) => pay.amountMinor > 0);
    const snapshot = {
      number: 'Queued offline', totalMinor, subtotalMinor, discountMinor, taxMinor, changeMinor, tenderedMinor,
      createdAt: payload.soldAt,
      customerName: customer?.name ?? 'Walk-in customer',
      lines: cartLines.map((l) => ({ name: l.product.name, qty: l.qty, unitPriceMinor: l.product.salePriceMinor, totalMinor: Math.round(l.qty * l.product.salePriceMinor) })),
      payments: appliedPayments,
      queued: true,
    };
    completingRef.current = true;
    setBusy(true); setError(''); setNotice('');
    try {
      if (!navigator.onLine) throw new Error('__offline__');
      const order = await act('pos.createPosOrder', payload);
      attemptRef.current = null;
      setDone(order);
      setShift((sh: any) => (sh ? { ...sh, salesMinor: (sh.salesMinor || 0) + order.totalMinor } : sh));
      setStep('complete');
    } catch (e: any) {
      const network = e?.message === '__offline__' || /failed to fetch|load failed|network|fetch|timeout|offline/i.test(e?.message || '');
      if (network) {
        const items = readQueue();
        if (!items.some((q) => q.clientUuid === payload.clientUuid)) {
          items.push({ clientUuid: payload.clientUuid, queuedAt: payload.soldAt, payload });
          localStorage.setItem(queueKey, JSON.stringify(items));
        }
        setQueued(items);
        attemptRef.current = null;
        setDone(snapshot);
        setShift((sh: any) => (sh ? { ...sh, salesMinor: (sh.salesMinor || 0) + totalMinor } : sh));
        setStep('complete');
      } else setError(e.message);
    } finally { completingRef.current = false; setBusy(false); }
  }
  completeSaleRef.current = completeSale;
  useEffect(() => { if (step === 'complete' && done) completeHeadingRef.current?.focus(); }, [step, done]);
  // Returning from payment (Back button or Escape) unmounts the payment
  // controls; put focus back on Pay instead of dropping it to <body>.
  useEffect(() => {
    if (prevStepRef.current === 'payment' && step === 'sale') payBtnRef.current?.focus();
    prevStepRef.current = step;
  }, [step]);

  function newSale() {
    attemptRef.current = null;
    setCart({}); setCustomer(null); setDiscountPct('0'); setDone(null); setStep('sale'); setNotice('');
    setPayRows([{ method: 'cash', amount: '', ref: '' }]); setSearch('');
    searchRef.current?.focus();
  }

  if (!shift) {
    return (
      <section className="pos-card" style={{ maxWidth: 560, margin: '24px auto', width: '100%' }}>
        <h2 style={{ marginTop: 0 }}>Open shift</h2>
        <p className="pos-sub">Count the opening float, then start selling. {props.cashierName} is on this register.</p>
        {error && <p className="pos-error" role="alert">{error}</p>}
        <label className="pos-label" htmlFor="pos-register">Register</label>
        <select id="pos-register" className="pos-select" value={registerId} onChange={(e) => setRegisterId(e.target.value)}>
          {props.registers.length === 0 && <option value="">Register 1 (created for you)</option>}
          {props.registers.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
        </select>
        <div style={{ height: 14 }} />
        <label className="pos-label" htmlFor="pos-float">Opening float ({currency})</label>
        <input id="pos-float" className="pos-input lg" inputMode="decimal" value={floatAmt} onChange={(e) => setFloatAmt(e.target.value)} />
        <div style={{ height: 16 }} />
        <button className="pos-btn primary lg block" disabled={busy} aria-busy={busy} onClick={openShift}>{busy ? 'Opening…' : 'Open shift'}</button>
      </section>
    );
  }

  return (
    <>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }} className="no-print">
        <span className={`pos-chip ${online ? 'positive' : 'warning'}`} role="status">{online ? 'Online' : <><WifiOff size={13} aria-hidden="true" /> Offline — sales queue on this device</>}</span>
        <span className="pos-chip">Shift {fmt(shift.salesMinor || 0, currency)}</span>
        <span className="pos-chip">{shift.registerName || 'Register'} · opened {shift.openedAt ? new Date(shift.openedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''}</span>
        {queued.length > 0 && (
          <span className="pos-chip caution" role="status">{queued.length} queued sale{queued.length === 1 ? '' : 's'}
            <button className="pos-btn" style={{ minHeight: 36, padding: '0 12px' }} onClick={() => void syncQueue()}>Sync now</button>
          </span>
        )}
        <span style={{ marginInlineStart: 'auto' }}>
          <Link className="pos-btn" href={`/${props.tenantSlug}/pos/shifts/${shift.id}/close`}>Close shift</Link>
        </span>
      </div>
      {queued.filter((q) => q.error).map((q) => (
        <p key={q.clientUuid} className="pos-note" role="alert">
          A queued sale could not sync: {q.error}. It stays queued with its client reference, so syncing again cannot duplicate it.{' '}
          <button className="pos-btn" style={{ minHeight: 36, padding: '0 12px' }} onClick={() => void syncQueue()}>Sync again</button>{' '}
          <button className="pos-btn" style={{ minHeight: 36, padding: '0 12px' }} aria-label="Discard this queued sale" onClick={() => discardQueued(q.clientUuid)}>Discard queued sale</button>
        </p>
      ))}
      {notice && <p className="pos-note" role="status">{notice}</p>}
      {error && <p className="pos-error" role="alert">{error}</p>}

      {step === 'complete' && done ? (
        <section className="pos-card" style={{ maxWidth: 720, margin: '0 auto', width: '100%' }}>
          <p className="pos-chip positive">Sale complete{done.queued ? ' · queued to sync' : ''}</p>
          <h2 ref={completeHeadingRef} tabIndex={-1} className="pos-complete-heading" style={{ fontSize: 36, lineHeight: '40px', fontWeight: 500, letterSpacing: '-.02em', margin: '10px 0 4px' }}>Paid {fmt(done.totalMinor, currency)}</h2>
          <p className="pos-sub">{done.queued ? 'You are offline. This sale is saved on this device and will sync when the connection returns.' : `Receipt ${done.number} · change ${fmt(done.changeMinor || 0, currency)}`}</p>
          <div className="pos-receipt" role="region" aria-label="Receipt">
            <div style={{ textAlign: 'center', fontWeight: 700 }}>{props.tenantName}</div>
            <div style={{ textAlign: 'center' }}>{done.number} · {new Date(done.createdAt || done.soldAt || Date.now()).toLocaleString()}</div>
            <div style={{ textAlign: 'center' }}>{done.customerName || 'Walk-in customer'} · {props.cashierName}</div>
            <hr />
            {(done.lines || []).map((l: any, i: number) => (
              <div className="row" key={i}><span>{l.name} × {l.qty}{l.unitPriceMinor != null ? ` @ ${fmt(l.unitPriceMinor, currency)}` : ''}</span><span>{fmt(l.totalMinor ?? l.lineTotalMinor ?? 0, currency)}</span></div>
            ))}
            <hr />
            <div className="row"><span>Subtotal</span><span>{fmt(done.subtotalMinor ?? done.totalMinor, currency)}</span></div>
            {!!done.discountMinor && <div className="row"><span>Discount</span><span>-{fmt(done.discountMinor, currency)}</span></div>}
            {!!done.taxMinor && <div className="row"><span>Sales tax (included)</span><span>{fmt(done.taxMinor, currency)}</span></div>}
            <div className="row" style={{ fontWeight: 700 }}><span>Total</span><span>{fmt(done.totalMinor, currency)}</span></div>
            {(done.payments || []).map((p: any, i: number) => (
              <div className="row" key={i}><span style={{ textTransform: 'capitalize' }}>{p.method}</span><span>{fmt(p.amountMinor, currency)}</span></div>
            ))}
            {!!done.tenderedMinor && !!done.changeMinor && <div className="row"><span>Tendered</span><span>{fmt(done.tenderedMinor, currency)}</span></div>}
            {!!done.changeMinor && <div className="row"><span>Change</span><span>{fmt(done.changeMinor, currency)}</span></div>}
            <div style={{ textAlign: 'center', marginTop: 8 }}>Thank you</div>
          </div>
          <div style={{ display: 'flex', gap: 10, marginTop: 18, flexWrap: 'wrap' }} className="no-print">
            <button className="pos-btn lg" onClick={() => window.print()}><Printer size={17} aria-hidden="true" /> Print receipt</button>
            <button className="pos-btn primary lg" onClick={newSale}><Plus size={17} aria-hidden="true" /> New sale</button>
          </div>
        </section>
      ) : (
        <div className="pos-register">
          <section>
            <div style={{ position: 'relative' }}>
              <Search size={18} aria-hidden="true" style={{ position: 'absolute', insetInlineStart: 14, top: 15, color: 'var(--ink-muted)' }} />
              <input ref={searchRef} className="pos-input lg" style={{ paddingInlineStart: 42, paddingInlineEnd: 42 }} autoFocus
                placeholder="Search or scan a barcode…   /" aria-label="Search or scan a barcode" aria-keyshortcuts="/" aria-describedby="pos-search-hint"
                value={search} onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); onSearchEnter(); } }} />
              <ScanBarcode size={18} aria-hidden="true" style={{ position: 'absolute', insetInlineEnd: 14, top: 15, color: 'var(--ink-muted)' }} />
            </div>
            <span id="pos-search-hint" className="pos-sr-only">Press slash to jump here. Press Enter to add an exact barcode or SKU match.</span>
            <p className="pos-sr-only" role="status">{visible.length} product{visible.length === 1 ? '' : 's'} shown{category !== 'All' ? ` in ${category}` : ''}</p>
            <h2 className="pos-sr-only">Products</h2>
            <div className="pos-tabs" role="group" aria-label="Categories">
              {categories.map((c) => (
                <button key={c} aria-pressed={category === c} onClick={() => setCategory(c)}>{c}</button>
              ))}
            </div>
            {visible.length === 0 ? (
              <div className="pos-card pos-empty">{props.products.length === 0
                ? 'No products yet. Add products in Inventory, then they will appear here.'
                : 'Nothing matches that search. Scan again or clear the search.'}</div>
            ) : (
              <div className="pos-grid">
                {visible.map((p) => (
                  <button key={p.id} className="pos-tile" onClick={() => add(p)} aria-label={`Add ${p.name}, ${fmt(p.salePriceMinor, currency)}, ${onHandOf(p)} ${p.baseUom} in stock${onHandOf(p) <= 0 ? ', out of stock' : ''}`}>
                    <span className="name">{p.name}</span>
                    <span className="meta">{p.sku || p.barcode} · {onHandOf(p)} {p.baseUom} in stock</span>
                    {onHandOf(p) <= 0 && <span className="pos-chip warning">Out of stock</span>}
                    <span className="price">{fmt(p.salePriceMinor, currency)}</span>
                  </button>
                ))}
              </div>
            )}
          </section>

          <aside className="pos-card pos-cart" aria-label="Current sale">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'start', gap: 10 }}>
              <div>
                <h2 style={{ fontSize: 17, margin: 0 }}>Current sale</h2>
                <div className="pos-sub">{customer ? customer.name : 'Walk-in customer'} · <span role="status">{itemCount} item{itemCount === 1 ? '' : 's'}</span></div>
              </div>
              <button ref={customerBtnRef} className="pos-btn" aria-haspopup="dialog" onClick={() => setSheet(true)}><UserPlus size={16} aria-hidden="true" /> {customer ? 'Change customer' : 'Add customer'}</button>
            </div>

            {cartLines.length === 0 ? (
              <p className="pos-empty">Tap a product, scan a barcode, or press / to search.</p>
            ) : cartLines.map(({ product: p, qty }) => (
              <div className="pos-line" key={p.id}>
                <div className="grow">
                  <div style={{ fontWeight: 600 }}>{p.name}</div>
                  <div className="pos-sub">{fmt(p.salePriceMinor, currency)} / {p.baseUom}</div>
                  {qty > onHandOf(p) && <span className="pos-chip warning">Only {onHandOf(p)} in stock here</span>}
                </div>
                <span className="pos-stepper">
                  <button aria-label={`One less ${p.name}`} onClick={() => setQty(p.id, qty - 1)}><Minus size={15} aria-hidden="true" /></button>
                  <input key={`${p.id}-${qty}`} aria-label={`Quantity of ${p.name}`} inputMode="decimal" defaultValue={qty}
                    onBlur={(e) => setQty(p.id, parseFloat(e.target.value) || 0)}
                    onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
                  <button aria-label={`One more ${p.name}`} onClick={() => setQty(p.id, qty + 1)}><Plus size={15} aria-hidden="true" /></button>
                </span>
                <strong style={{ minWidth: 86, textAlign: 'end' }}>{fmt(Math.round(qty * p.salePriceMinor), currency)}</strong>
                <button className="pos-btn" style={{ padding: '0 8px', minWidth: 40 }} aria-label={`Remove ${p.name} from sale`} onClick={() => setQty(p.id, 0)}><Trash2 size={15} aria-hidden="true" /></button>
              </div>
            ))}

            <div style={{ display: 'flex', gap: 10, alignItems: 'end' }}>
              <div style={{ flex: 1 }}>
                <label className="pos-label" htmlFor="pos-discount">Discount %</label>
                <input id="pos-discount" className="pos-input" inputMode="decimal" aria-describedby="pos-discount-hint" value={discountPct} onChange={(e) => setDiscountPct(e.target.value)} />
                <span id="pos-discount-hint" className="pos-sr-only">Percent off the subtotal, from 0 to 100.</span>
              </div>
              <button className="pos-btn" disabled={!cartLines.length} onClick={() => { setCart({}); setDiscountPct('0'); }}>Clear sale</button>
            </div>

            <div className="pos-totals">
              <div className="row"><span>Subtotal</span><span>{fmt(subtotalMinor, currency)}</span></div>
              {discountMinor > 0 && <div className="row"><span>Discount</span><span>({fmt(discountMinor, currency)})</span></div>}
              {taxMinor > 0 && <div className="row"><span>Sales tax (included)</span><span>{fmt(taxMinor, currency)}</span></div>}
              <div className="grand" aria-live="polite" aria-atomic="true"><span>Total</span><span>{fmt(totalMinor, currency)}</span></div>
            </div>

            {step === 'sale' ? (
              <button ref={payBtnRef} className="pos-btn primary lg block" disabled={!cartLines.length} aria-keyshortcuts="F2"
                onClick={() => { setStep('payment'); setPayRows([{ method: 'cash', amount: String(totalMinor / 100), ref: '' }]); }}>
                Pay {fmt(totalMinor, currency)} · F2
              </button>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <h3 style={{ margin: 0, fontSize: 16 }}>Take payment · {fmt(totalMinor, currency)}</h3>
                <span className="pos-sub">Split between cash, card and bank if you need to.</span>
                {payRows.map((row, i) => (
                  <div key={i} style={{ display: 'flex', flexDirection: 'column', gap: 8, border: '1px solid var(--line)', borderRadius: 'var(--radius-md)', padding: 12 }}>
                    <div className="pos-methods" role="group" aria-label={`Payment ${i + 1} method`}>
                      {METHODS.map(({ key, label, Icon }) => (
                        <button key={key} className="pos-method" aria-pressed={row.method === key} aria-label={`Payment ${i + 1}: ${label}`}
                          onClick={() => setPayRows((rs) => rs.map((r, j) => (j === i ? { ...r, method: key } : r)))}>
                          <Icon size={17} aria-hidden="true" /> {label}
                        </button>
                      ))}
                    </div>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <input className="pos-input lg" inputMode="decimal" aria-label={`Payment ${i + 1} amount (${currency})`}
                        autoFocus={i === 0}
                        value={row.amount} placeholder={`Amount (${currency})`}
                        onKeyDown={(e) => { if (e.key === 'Enter' && changeMinor >= 0 && nonCashMinor <= totalMinor) { e.preventDefault(); void completeSale(); } }}
                        onChange={(e) => setPayRows((rs) => rs.map((r, j) => (j === i ? { ...r, amount: e.target.value } : r)))} />
                      {row.method !== 'cash' && (
                        <input className="pos-input" aria-label={`Payment ${i + 1} reference`} placeholder="Reference"
                          value={row.ref} onChange={(e) => setPayRows((rs) => rs.map((r, j) => (j === i ? { ...r, ref: e.target.value } : r)))} />
                      )}
                      {payRows.length > 1 && (
                        <button className="pos-btn" style={{ minWidth: 40 }} aria-label={`Remove payment ${i + 1}`} onClick={() => setPayRows((rs) => rs.filter((_, j) => j !== i))}><X size={16} aria-hidden="true" /></button>
                      )}
                    </div>
                    {row.method === 'cash' && (
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        {[500, 1000, 5000, 10000].map((n) => (
                          <button key={n} className="pos-chip" style={{ border: 0, cursor: 'pointer' }} aria-label={`Set payment ${i + 1} amount to ${fmt(n * 100, currency)}`}
                            onClick={() => setPayRows((rs) => rs.map((r, j) => (j === i ? { ...r, amount: String(n) } : r)))}>
                            {fmt(n * 100, currency)}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
                <button className="pos-btn" onClick={() => setPayRows((rs) => [...rs, { method: 'card', amount: String(Math.max(0, -changeMinor) / 100 || ''), ref: '' }])}>
                  <Plus size={16} aria-hidden="true" /> Split payment
                </button>
                <div className="pos-totals">
                  <div className="row"><span>Tendered</span><span>{fmt(tenderedMinor, currency)}</span></div>
                  <div className="grand" aria-live="polite" aria-atomic="true"><span>{changeMinor >= 0 ? 'Change due' : 'Still to pay'}</span><span>{fmt(Math.abs(changeMinor), currency)}</span></div>
                </div>
                {nonCashMinor > totalMinor && <p className="pos-note" role="status">Card/bank payments are more than the total. Change can only come from cash, so reduce the card/bank amount.</p>}
                <button className="pos-btn primary lg block" disabled={busy || changeMinor < 0 || nonCashMinor > totalMinor} aria-busy={busy} aria-keyshortcuts="F2" onClick={completeSale}>
                  {busy ? 'Completing…' : `Complete sale · ${fmt(totalMinor, currency)} · F2`}
                </button>
                <button className="pos-btn block" onClick={() => setStep('sale')}>Back to sale</button>
              </div>
            )}
          </aside>
        </div>
      )}

      {sheet && (
        <div className="pos-overlay" role="dialog" aria-modal="true" aria-labelledby="pos-sheet-title" onClick={closeSheet}
          onKeyDown={(e) => {
            if (e.key !== 'Tab' || !sheetRef.current) return;
            const focusables = Array.from(sheetRef.current.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), [href], [tabIndex]:not([tabIndex="-1"])'));
            if (!focusables.length) return;
            const first = focusables[0]; const last = focusables[focusables.length - 1];
            if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
            else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
          }}>
          <div ref={sheetRef} className="pos-sheet" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'start' }}>
              <div><h2 id="pos-sheet-title" style={{ margin: 0 }}>Add customer</h2><p className="pos-sub">Search by phone, name or code.</p></div>
              <button className="pos-btn" style={{ minWidth: 40 }} aria-label="Close add customer" onClick={closeSheet}><X size={17} aria-hidden="true" /></button>
            </div>
            <label className="pos-sr-only" htmlFor="pos-cust-search">Search customers by phone, name or code</label>
            <input id="pos-cust-search" className="pos-input lg" autoFocus placeholder="Phone, name or code…" value={custSearch} onChange={(e) => setCustSearch(e.target.value)} />
            <button className="pos-btn block" aria-pressed={!customer} onClick={() => { setCustomer(null); closeSheet(); }}>Walk-in customer{!customer ? ' (current)' : ''}</button>
            {props.customers
              .filter((c) => !custSearch || `${c.name} ${c.phone} ${c.code}`.toLowerCase().includes(custSearch.toLowerCase()))
              .slice(0, 30)
              .map((c) => (
                <button key={c.id} className="pos-btn block" style={{ justifyContent: 'space-between' }} aria-pressed={customer?.id === c.id}
                  onClick={() => { setCustomer(c); closeSheet(); }}>
                  <span>{c.name}{customer?.id === c.id ? ' (current)' : ''}</span><span className="pos-sub">{c.phone || c.code}</span>
                </button>
              ))}
            {props.customers.length === 0
              ? <p className="pos-empty">No customers yet. Walk-in sales still work.</p>
              : props.customers.filter((c) => !custSearch || `${c.name} ${c.phone} ${c.code}`.toLowerCase().includes(custSearch.toLowerCase())).length === 0
                && <p className="pos-empty" role="status">No customer matches that search.</p>}
          </div>
        </div>
      )}
    </>
  );
}
