'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { act } from '../../../lib/api';

const q = (n: number) => Number(n ?? 0).toLocaleString('en-PK', { maximumFractionDigits: 4 });
const money = (m: number) => `PKR ${Math.round((m ?? 0) / 100).toLocaleString('en-PK')}`;
const rupees = (m: number) => (m ? String(m / 100) : '');
// Stored taxRate follows the sales convention (<=1 fraction, >1 percent);
// the form always shows and saves percent.
const taxPct = (r: number) => (!r ? 0 : r > 1 ? r : Math.round(r * 10000) / 100);
const unitOptions = (p: any) => {
  if (!p) return [];
  const opts = [p.baseUom, ...(p.uomConversions ?? []).map((c: any) => c.uom)];
  if (String(p.baseUom).toLowerCase() === 'kg') opts.push('bale');
  return [...new Set(opts.filter(Boolean).map((u: string) => String(u)))];
};

// Modal drawer: labelled, Escape/backdrop to close, focus moved in, trapped,
// and returned to the opener; page scroll locked while open.
function Drawer({ title, sub, onClose, children }: any) {
  const sheetRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const sheet = sheetRef.current;
    const focusables = () => Array.from(sheet?.querySelectorAll<HTMLElement>(
      'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])') ?? []);
    (focusables()[0] ?? sheet)?.focus();
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') { e.preventDefault(); onClose(); return; }
      if (e.key !== 'Tab') return;
      const items = focusables();
      if (!items.length) return;
      const first = items[0]; const last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
      opener?.focus?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div className="inv-drawer" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="inv-sheet" ref={sheetRef} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1}>
        <h2 id={titleId}>{title}</h2>
        {sub && <p className="inv-sub">{sub}</p>}
        {children}
      </div>
    </div>);
}

export function ProductForm({ tenant, product, customFields, categories, onDone }: any) {
  const router = useRouter();
  const [f, setF] = useState<any>({
    sku: product?.sku ?? '', name: product?.name ?? '', category: product?.category ?? '',
    baseUom: product?.baseUom ?? 'pcs', barcode: product?.barcode ?? '',
    salePrice: rupees(product?.salePriceMinor ?? 0), cost: rupees(product?.costMinor ?? 0),
    reorderPoint: product?.reorderPoint ?? 0, reorderQty: product?.reorderQty ?? 0,
    taxRate: taxPct(product?.taxRate ?? 0), trackLots: !!product?.trackLots, status: product?.status ?? 'active',
    conversions: (product?.uomConversions ?? []).map((c: any) => `${c.uom}=${c.factor}`).join(', '),
    custom: { ...(product?.custom ?? {}) },
  });
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const set = (k: string, v: any) => setF((s: any) => ({ ...s, [k]: v }));
  async function save() {
    setBusy(true); setErr('');
    try {
      const uomConversions = String(f.conversions).split(',').map((s: string) => s.trim()).filter(Boolean).map((s: string) => {
        const [uom, factor] = s.split('=');
        const n = Number(factor);
        if (!uom?.trim() || !Number.isFinite(n) || n <= 0) throw new Error(`Conversion "${s}" must look like bale=170`);
        return { uom: uom.trim(), factor: n };
      });
      for (const cf of customFields ?? []) {
        if (cf.required && cf.type !== 'bool' && (f.custom[cf.key] === '' || f.custom[cf.key] === undefined || f.custom[cf.key] === null)) {
          throw new Error(`${cf.label} is required`);
        }
      }
      const saved = await act('inventory.upsertProduct', {
        id: product?.id, sku: f.sku, name: f.name, category: f.category, baseUom: f.baseUom,
        barcode: f.barcode, salePrice: Number(f.salePrice || 0), cost: Number(f.cost || 0),
        reorderPoint: Number(f.reorderPoint || 0), reorderQty: Number(f.reorderQty || 0),
        taxRate: Number(f.taxRate || 0), trackLots: f.trackLots, status: f.status, uomConversions,
        custom: f.custom,
      });
      router.refresh(); onDone?.(saved);
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  }
  const field = (label: string, k: string, type = 'text', extra: any = {}) => (
    <label className="inv-field">{label}
      <input className="inv-input" type={type} value={f[k]} onChange={(e) => set(k, e.target.value)} {...extra} />
    </label>
  );
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (!busy && f.name && f.sku) save(); }}>
      {err && <div className="inv-err" role="alert">{err}</div>}
      <div className="inv-form">
        {field('Name *', 'name', 'text', { required: true, autoComplete: 'off' })}{field('SKU *', 'sku', 'text', { required: true, autoComplete: 'off' })}
        <label className="inv-field">Category
          <input className="inv-input" list="inv-cats" value={f.category} onChange={(e) => set('category', e.target.value)} />
          <datalist id="inv-cats">{(categories ?? []).map((c: string) => <option key={c} value={c} />)}</datalist>
        </label>
        {field('Base unit *', 'baseUom', 'text', { required: true, autoComplete: 'off' })}{field('Barcode', 'barcode')}
        {field('Sale price (PKR)', 'salePrice', 'number', { min: 0, step: '0.01' })}
        {field(product && product.onHand ? 'Cost (PKR, follows stock on hand)' : 'Cost (PKR)', 'cost', 'number',
          { min: 0, step: '0.01', disabled: !!(product && product.onHand) })}
        {field('Reorder at', 'reorderPoint', 'number', { min: 0, step: 'any' })}
        {field('Reorder quantity', 'reorderQty', 'number', { min: 0, step: 'any' })}
        {field('Tax rate %', 'taxRate', 'number', { min: 0, max: 100, step: 'any' })}
        <label className="inv-field">Status
          <select className="inv-select" value={f.status} onChange={(e) => set('status', e.target.value)}>
            <option value="active">Active</option><option value="inactive">Inactive</option><option value="archived">Archived</option><option value="discontinued">Discontinued</option>
          </select>
        </label>
        <label className="inv-field wide">Unit conversions (e.g. bale=170, box=12)
          <input className="inv-input" value={f.conversions} onChange={(e) => set('conversions', e.target.value)} placeholder="bale=170" />
        </label>
        <label className="inv-field wide" style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <input className="inv-check" type="checkbox" checked={f.trackLots} onChange={(e) => set('trackLots', e.target.checked)} /> Track lots / batches
        </label>
        {(customFields ?? []).length > 0 && <div className="wide inv-mut inv-rowlink">Custom fields</div>}
        {(customFields ?? []).map((cf: any) => (
          <label key={cf.key} className="inv-field">{cf.label}{cf.unit ? ` (${cf.unit})` : ''}{cf.required ? ' *' : ''}
            {cf.type === 'bool'
              ? <input className="inv-check" type="checkbox" checked={!!f.custom[cf.key]}
                  onChange={(e) => set('custom', { ...f.custom, [cf.key]: e.target.checked })} />
              : cf.type === 'select' && cf.options?.length
                ? <select className="inv-select" required={!!cf.required} value={f.custom[cf.key] ?? ''}
                    onChange={(e) => set('custom', { ...f.custom, [cf.key]: e.target.value })}>
                    <option value="">Select</option>{cf.options.map((o: string) => <option key={o} value={o}>{o}</option>)}
                  </select>
                : <input className="inv-input" required={!!cf.required}
                    type={['number', 'qty', 'money', 'percent'].includes(cf.type) ? 'number' : cf.type === 'date' ? 'date' : 'text'}
                    step="any" value={f.custom[cf.key] ?? ''}
                    onChange={(e) => set('custom', { ...f.custom, [cf.key]: e.target.value })} />}
          </label>
        ))}
      </div>
      <div className="inv-actions" style={{ marginTop: 20 }}>
        <button type="submit" className="inv-btn primary" disabled={busy || !f.name || !f.sku} aria-busy={busy}>
          {busy ? 'Saving…' : product ? 'Save product' : 'Create product'}
        </button>
        <button type="button" className="inv-btn" onClick={() => onDone?.(null)}>Cancel</button>
      </div>
    </form>
  );
}

export function ProductsTable({ tenant, rows, customFields, categories }: any) {
  const [search, setSearch] = useState(''); const [cat, setCat] = useState(''); const [status, setStatus] = useState('');
  const [editing, setEditing] = useState<any>(undefined); // undefined closed, null new, row edit
  const shown = useMemo(() => rows.filter((r: any) =>
    (!search || `${r.name} ${r.sku} ${r.barcode} ${Object.values(r.custom ?? {}).join(' ')}`.toLowerCase().includes(search.toLowerCase())) &&
    (!cat || r.category === cat) && (!status || r.status === status)), [rows, search, cat, status]);
  return (
    <div className="inv-stack">
      <div className="inv-toolbar">
        <input className="inv-input" type="search" autoComplete="off" placeholder="Search name, SKU or barcode" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search products" />
        <select className="inv-select" value={cat} onChange={(e) => setCat(e.target.value)} aria-label="Filter by category">
          <option value="">All categories</option>{categories.map((c: string) => <option key={c}>{c}</option>)}
        </select>
        <select className="inv-select" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Filter by status">
          <option value="">All statuses</option><option value="active">Active</option><option value="inactive">Inactive</option><option value="archived">Archived</option><option value="discontinued">Discontinued</option>
        </select>
        <span className="inv-spacer" />
        <Link className="inv-btn" href={`/${tenant}/reports/import`}>Import products</Link>
        <button type="button" className="inv-btn primary" onClick={() => setEditing(null)}>New product</button>
        <span className="inv-sr-only" role="status">{shown.length} of {rows.length} products shown</span>
      </div>
      <div className="inv-tablewrap" tabIndex={0} role="region" aria-label="Products table, scrollable"><table className="inv-table">
        <thead><tr><th scope="col">Product</th><th scope="col">Category</th>
          {(customFields ?? []).map((cf: any) => <th scope="col" key={cf.key}>{cf.label}</th>)}
          <th scope="col" className="num">On hand</th><th scope="col" className="num">Reserved</th><th scope="col" className="num">Available</th>
          <th scope="col" className="num">Reorder at</th><th scope="col" className="num">Value</th><th scope="col">Status</th><th scope="col"><span className="inv-sr-only">Actions</span></th></tr></thead>
        <tbody>
          {shown.map((r: any) => (
            <tr key={r.id}>
              <td><Link href={`/${tenant}/inventory/products/${r.id}`} className="inv-rowlink">{r.name}</Link>
                <div className="inv-small mono">{r.sku}{r.barcode ? ` · ${r.barcode}` : ''}</div></td>
              <td>{r.category}</td>
              {(customFields ?? []).map((cf: any) => <td key={cf.key}>{r.custom?.[cf.key] === undefined ? '—' : typeof r.custom[cf.key] === 'boolean' ? (r.custom[cf.key] ? 'Yes' : 'No') : String(r.custom[cf.key])}{cf.unit && r.custom?.[cf.key] !== undefined ? ` ${cf.unit}` : ''}</td>)}
              <td className="num">{q(r.onHand)} {r.baseUom}</td><td className="num">{q(r.reservedQty)}</td>
              <td className="num">{q(r.availableQty)}</td><td className="num">{q(r.reorderPoint)}</td>
              <td className="num">{money(r.valueMinor)}</td>
              <td>{r.low ? <span className="inv-pill danger">Reorder now</span>
                : <span className={`inv-pill ${r.status === 'active' ? 'positive' : ''}`}>{r.status}</span>}</td>
              <td><button type="button" className="inv-btn" aria-label={`Edit ${r.name} (${r.sku})`} onClick={() => setEditing(r)}>Edit</button></td>
            </tr>))}
          {!shown.length && <tr><td colSpan={10 + (customFields?.length ?? 0)}><div className="inv-empty">
            {rows.length ? 'No products match that search.' : 'No products yet. Create your first product or import a list.'}
          </div></td></tr>}
        </tbody></table></div>
      {editing !== undefined && (
        <Drawer title={editing ? `Edit ${editing.name}` : 'New product'}
          sub="Prices in PKR. Stock changes go through movements, counts and transfers."
          onClose={() => setEditing(undefined)}>
          <ProductForm tenant={tenant} product={editing} customFields={customFields} categories={categories}
            onDone={() => setEditing(undefined)} />
        </Drawer>)}
    </div>
  );
}

export function EditProductButton({ tenant, product, customFields, categories }: any) {
  const [open, setOpen] = useState(false);
  return (<>
    <button type="button" className="inv-btn" onClick={() => setOpen(true)}>Edit product</button>
    {open && <Drawer title={`Edit ${product.name}`} sub="Custom fields are saved on the product record." onClose={() => setOpen(false)}>
      <ProductForm tenant={tenant} product={product} customFields={customFields} categories={categories} onDone={() => setOpen(false)} />
    </Drawer>}
  </>);
}

export function MoveForm({ products, warehouses }: any) {
  const router = useRouter();
  const movable = (products ?? []).filter((p: any) => p.status === 'active' && p.kind !== 'service');
  const [f, setF] = useState<any>({ type: 'receipt', productId: movable[0]?.id ?? '', warehouseId: warehouses[0]?.id ?? '', qty: '', uom: '', unitCost: '', lotCode: '' });
  const [err, setErr] = useState(''); const [ok, setOk] = useState(''); const [busy, setBusy] = useState(false);
  const set = (k: string, v: any) => setF((s: any) => ({ ...s, [k]: v }));
  const product = movable.find((p: any) => p.id === f.productId) ?? movable[0];
  const units = unitOptions(product);
  const uom = units.includes(f.uom) ? f.uom : product?.baseUom ?? '';
  const lotRequired = f.type === 'receipt' && !!product?.trackLots;
  async function save() {
    setBusy(true); setErr(''); setOk('');
    try {
      const m = await act('inventory.createMove', {
        ...f, productId: product.id, uom, qty: Number(f.qty),
        unitCost: f.unitCost === '' ? undefined : Number(f.unitCost),
      });
      setOk(`${m.number} posted. On hand is now ${q(m.onHand ?? 0)} ${product.baseUom}.`);
      set('qty', ''); set('lotCode', ''); router.refresh();
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  }
  if (!movable.length) return (<div className="inv-panel"><h2>Record a movement</h2>
    <div className="inv-empty">No active stock products yet. Create a product first, then receive stock here.</div></div>);
  return (<form className="inv-panel" onSubmit={(e) => { e.preventDefault(); if (!busy && product && f.qty && !(lotRequired && !f.lotCode.trim())) save(); }}><h2>Record a movement</h2>
    <p className="psub">Receipts add stock at a unit cost; issues take stock out at average cost. Quantities can be entered in a converted unit, for example bales.</p>
    {err && <div className="inv-err" role="alert">{err}</div>}{ok && <div className="inv-ok" role="status">{ok}</div>}
    <div className="inv-form">
      <label className="inv-field">Type<select className="inv-select" value={f.type} onChange={(e) => set('type', e.target.value)}>
        <option value="receipt">Receipt in</option><option value="issue">Issue out</option></select></label>
      <label className="inv-field">Product<select className="inv-select" value={product.id} onChange={(e) => { set('productId', e.target.value); set('uom', ''); }}>
        {movable.map((p: any) => <option key={p.id} value={p.id}>{p.name} ({p.sku}) — {q(p.onHand)} {p.baseUom} on hand</option>)}</select></label>
      <label className="inv-field">Warehouse<select className="inv-select" value={f.warehouseId} onChange={(e) => set('warehouseId', e.target.value)}>
        {!warehouses.length && <option value="">No warehouse</option>}
        {warehouses.map((w: any) => <option key={w.id} value={w.id}>{w.name}</option>)}</select></label>
      <label className="inv-field">Quantity *<input className="inv-input" type="number" inputMode="decimal" required min="0" step="any" value={f.qty} onChange={(e) => set('qty', e.target.value)} /></label>
      <label className="inv-field">Unit<select className="inv-select" value={uom} onChange={(e) => set('uom', e.target.value)} aria-label="Unit">
        {units.map((u: string) => <option key={u} value={u}>{u}{u === product.baseUom ? ' (base)' : ''}</option>)}</select></label>
      {f.type === 'receipt' && <label className="inv-field">Unit cost per {uom} (PKR, blank = current cost)
        <input className="inv-input" type="number" min="0" step="0.01" value={f.unitCost} onChange={(e) => set('unitCost', e.target.value)} /></label>}
      <label className="inv-field">Lot code{lotRequired ? ' *' : ' (optional)'}
        <input className="inv-input" required={lotRequired} autoComplete="off" value={f.lotCode} onChange={(e) => set('lotCode', e.target.value)}
          placeholder={lotRequired ? 'Required for this product' : ''} /></label>
    </div>
    <div style={{ marginTop: 16 }}><button type="submit" className="inv-btn primary" disabled={busy || !product || !f.qty || (lotRequired && !f.lotCode.trim())} aria-busy={busy}>
      {busy ? 'Posting…' : f.type === 'receipt' ? 'Receive stock' : 'Issue stock'}</button></div>
  </form>);
}

export function TransferForm({ tenant, products, warehouses }: any) {
  const router = useRouter();
  const movable = (products ?? []).filter((p: any) => p.status === 'active' && p.kind !== 'service');
  const [from, setFrom] = useState(warehouses[0]?.id ?? ''); const [to, setTo] = useState(warehouses[1]?.id ?? '');
  const [lines, setLines] = useState<any[]>([{ productId: movable[0]?.id ?? '', qty: '', uom: '', lotCode: '' }]);
  const [note, setNote] = useState(''); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const patchLine = (i: number, patch: any) => setLines(lines.map((x, j) => j === i ? { ...x, ...patch } : x));
  async function save() {
    setBusy(true); setErr('');
    try {
      await act('inventory.createTransfer', {
        fromWarehouseId: from, toWarehouseId: to, note,
        lines: lines.map((l) => {
          const p = movable.find((x: any) => x.id === l.productId);
          return { productId: l.productId, qty: Number(l.qty), uom: l.uom || p?.baseUom, lotCode: l.lotCode || undefined };
        }),
      });
      router.push(`/${tenant}/inventory/transfers`); router.refresh();
    } catch (e: any) { setErr(e.message); setBusy(false); }
  }
  if (!movable.length) return (<div className="inv-panel"><h2>New transfer</h2>
    <div className="inv-empty">No active stock products yet. Create a product and receive stock first.</div></div>);
  return (<form className="inv-panel" onSubmit={(e) => { e.preventDefault(); if (!busy && from && to && from !== to) save(); }}><h2>New transfer</h2>
    <p className="psub">Stock moves at the source warehouse average cost. Every line is checked before anything moves.</p>
    {err && <div className="inv-err" role="alert">{err}</div>}
    <div className="inv-form" style={{ marginBottom: 16 }}>
      <label className="inv-field">From warehouse<select className="inv-select" value={from} onChange={(e) => setFrom(e.target.value)}>
        {warehouses.map((w: any) => <option key={w.id} value={w.id}>{w.name}</option>)}</select></label>
      <label className="inv-field">To warehouse<select className="inv-select" value={to} onChange={(e) => setTo(e.target.value)}>
        {warehouses.map((w: any) => <option key={w.id} value={w.id}>{w.name}</option>)}</select></label>
    </div>
    {lines.map((l, i) => {
      const p = movable.find((x: any) => x.id === l.productId) ?? movable[0];
      const units = unitOptions(p);
      return (
      <div className="inv-line inv-line--transfer" key={i}>
        <label className="inv-field">Product<select className="inv-select" aria-label={`Product, line ${i + 1}`} value={p.id}
          onChange={(e) => patchLine(i, { productId: e.target.value, uom: '' })}>
          {movable.map((x: any) => <option key={x.id} value={x.id}>{x.name} ({x.sku})</option>)}</select></label>
        <label className="inv-field">Quantity<input className="inv-input" aria-label={`Quantity, line ${i + 1}`} type="number" inputMode="decimal" min="0" step="any" value={l.qty}
          onChange={(e) => patchLine(i, { qty: e.target.value })} /></label>
        <label className="inv-field">Unit<select className="inv-select" value={units.includes(l.uom) ? l.uom : p.baseUom}
          aria-label={`Unit, line ${i + 1}`} onChange={(e) => patchLine(i, { uom: e.target.value })}>
          {units.map((u: string) => <option key={u} value={u}>{u}</option>)}</select></label>
        <label className="inv-field">Lot code (optional)<input className="inv-input" aria-label={`Lot code, line ${i + 1}`} autoComplete="off" value={l.lotCode}
          onChange={(e) => patchLine(i, { lotCode: e.target.value })} /></label>
        <button type="button" className="inv-btn" aria-label={`Remove line ${i + 1}`} disabled={lines.length === 1} onClick={() => setLines(lines.filter((_, j) => j !== i))}>Remove</button>
      </div>); })}
    <div className="inv-actions" style={{ marginTop: 8 }}>
      <button type="button" className="inv-btn" onClick={() => setLines([...lines, { productId: movable[0]?.id ?? '', qty: '', uom: '', lotCode: '' }])}>Add line</button>
    </div>
    <label className="inv-field" style={{ marginTop: 16 }}>Note (optional)
      <input className="inv-input" value={note} onChange={(e) => setNote(e.target.value)} /></label>
    <div style={{ marginTop: 16 }}><button type="submit" className="inv-btn primary" disabled={busy || !from || !to || from === to} aria-busy={busy}>
      {busy ? 'Transferring…' : 'Transfer stock'}</button>
      {from && from === to && <span className="inv-mut" role="status" style={{ marginLeft: 12 }}>Choose two different warehouses.</span>}</div>
  </form>);
}

export function StartCountForm({ tenant, warehouses }: any) {
  const router = useRouter();
  const [warehouseId, setWarehouseId] = useState(warehouses[0]?.id ?? '');
  const [includeZero, setIncludeZero] = useState(false);
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  async function start() {
    setBusy(true); setErr('');
    try {
      const c = await act('inventory.startCount', { warehouseId, includeZero });
      router.push(`/${tenant}/inventory/counts/${c.id}`); router.refresh();
    } catch (e: any) { setErr(e.message); setBusy(false); }
  }
  return (<form className="inv-panel" onSubmit={(e) => { e.preventDefault(); if (!busy && warehouseId) start(); }}><h2>Start a stock count</h2>
    <p className="psub">I snapshot what the system expects at that warehouse. You enter what is really there.</p>
    {err && <div className="inv-err" role="alert">{err}</div>}
    <div className="inv-toolbar">
      <select className="inv-select" value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)} aria-label="Warehouse to count">
        {warehouses.map((w: any) => <option key={w.id} value={w.id}>{w.name}</option>)}</select>
      <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <input className="inv-check" type="checkbox" checked={includeZero} onChange={(e) => setIncludeZero(e.target.checked)} />
        Include items with zero on hand</label>
      <button type="submit" className="inv-btn primary" disabled={busy || !warehouseId} aria-busy={busy}>{busy ? 'Starting…' : 'Start count'}</button>
    </div></form>);
}

export function CountEditor({ tenant, count, lines }: any) {
  const router = useRouter();
  const [vals, setVals] = useState<Record<string, string>>(() =>
    Object.fromEntries(lines.map((l: any) => [l.id, l.countedQty === null || l.countedQty === undefined ? '' : String(l.countedQty)])));
  const [err, setErr] = useState(''); const [ok, setOk] = useState(''); const [busy, setBusy] = useState('');
  const posted = count.status === 'posted';
  const counted = lines.filter((l: any) => vals[l.id] !== '' && vals[l.id] !== undefined).length;
  const varianceValue = lines.reduce((a: number, l: any) =>
    vals[l.id] === '' || vals[l.id] === undefined ? a : a + Math.round((Number(vals[l.id]) - l.expectedQty) * (l.unitCostMinor ?? 0)), 0);
  async function save(post: boolean) {
    setBusy(post ? 'post' : 'save'); setErr(''); setOk('');
    try {
      await act('inventory.saveCountLines', { countId: count.id, lines: lines.map((l: any) => ({ lineId: l.id, countedQty: vals[l.id] === '' ? null : Number(vals[l.id]) })) });
      if (post) {
        const done = await act('inventory.postCount', { countId: count.id });
        setOk(`Posted. Stock adjusted${done.journalNumber ? ` and journal ${done.journalNumber} written (Dr/Cr inventory adjustment)` : ' with no value variance to journal'}.`);
      } else setOk(`Saved ${counted} of ${lines.length} lines.`);
      router.refresh();
    } catch (e: any) { setErr(e.message); } finally { setBusy(''); }
  }
  return (<div className="inv-stack">
    {err && <div className="inv-err" role="alert">{err}</div>}{ok && <div className="inv-ok" role="status">{ok}</div>}
    <div className="inv-toolbar"><span className="inv-mut" role="status">{counted} of {lines.length} counted · variance value so far <strong>{money(varianceValue)}</strong></span>
      <span className="inv-spacer" />
      {!posted && <><button type="button" className="inv-btn" disabled={!!busy} aria-busy={busy === 'save'} onClick={() => save(false)}>{busy === 'save' ? 'Saving…' : 'Save counted quantities'}</button>
      <button type="button" className="inv-btn primary" disabled={!!busy || counted !== lines.length} aria-busy={busy === 'post'} onClick={() => save(true)}>
        {busy === 'post' ? 'Posting…' : 'Post adjustments'}</button>
      {counted !== lines.length && <span className="inv-mut">Count every line to post.</span>}</>}
    </div>
    <div className="inv-tablewrap" tabIndex={0} role="region" aria-label="Stock count lines table, scrollable"><table className="inv-table">
      <thead><tr><th scope="col">Item</th><th scope="col" className="num">System</th><th scope="col" className="num">Counted</th><th scope="col" className="num">Variance</th><th scope="col" className="num">Value</th><th scope="col">Status</th></tr></thead>
      <tbody>{lines.map((l: any) => {
        const v = vals[l.id]; const has = v !== '' && v !== undefined;
        const variance = has ? Number(v) - l.expectedQty : null;
        return (<tr key={l.id}>
          <td><strong>{l.name}</strong><div className="inv-small mono">{l.sku}</div></td>
          <td className="num">{q(l.expectedQty)} {l.baseUom}</td>
          <td className="num"><input className="inv-input inv-num-input" style={{ minWidth: 110 }} type="number" inputMode="decimal" min="0" step="any"
            disabled={posted} value={v ?? ''} aria-label={`Counted quantity for ${l.name} (${l.sku}), in ${l.baseUom}`}
            onChange={(e) => setVals({ ...vals, [l.id]: e.target.value })} /></td>
          <td className="num">{variance === null ? '—' : `${variance > 0 ? '+' : ''}${q(variance)}`}</td>
          <td className="num">{variance === null ? '—' : money(Math.round(variance * (l.unitCostMinor ?? 0)))}</td>
          <td>{posted ? <span className="inv-pill positive">posted</span>
            : !has ? <span className="inv-pill">pending</span>
            : variance === 0 ? <span className="inv-pill positive">matched</span>
            : <span className="inv-pill warning">variance</span>}</td>
        </tr>); })}
      </tbody></table></div>
  </div>);
}

export function ReorderTable({ tenant, rows }: any) {
  const router = useRouter();
  const [sel, setSel] = useState<Record<string, boolean>>(() => Object.fromEntries(rows.map((r: any) => [r.productId, true])));
  const [qtys, setQtys] = useState<Record<string, string>>(() => Object.fromEntries(rows.map((r: any) => [r.productId, String(r.suggestedQty || '')])));
  const [points, setPoints] = useState<Record<string, string>>(() => Object.fromEntries(rows.map((r: any) => [r.productId, String(r.reorderPoint ?? 0)])));
  const [err, setErr] = useState(''); const [ok, setOk] = useState(''); const [busy, setBusy] = useState(false);
  // Pick up rows that appear after a refresh without clobbering edits.
  useEffect(() => {
    setSel((prev: any) => {
      const next = { ...prev };
      for (const r of rows) if (!(r.productId in next)) next[r.productId] = true;
      return next;
    });
    setQtys((prev: any) => {
      const next = { ...prev };
      for (const r of rows) if (!(r.productId in next)) next[r.productId] = String(r.suggestedQty || '');
      return next;
    });
    setPoints((prev: any) => {
      const next = { ...prev };
      for (const r of rows) if (!(r.productId in next)) next[r.productId] = String(r.reorderPoint ?? 0);
      return next;
    });
  }, [rows]);
  const chosen = rows.filter((r: any) => sel[r.productId]);
  async function draft() {
    const bad = chosen.filter((r: any) => !(Number(qtys[r.productId]) > 0));
    if (bad.length) {
      setErr(`Enter an order quantity above zero for ${bad.map((r: any) => r.sku).join(', ')}, or untick ${bad.length === 1 ? 'it' : 'them'}.`);
      return;
    }
    setBusy(true); setErr(''); setOk('');
    const toLines = (rs: any[]) => rs.map((r: any) => ({ productId: r.productId, qty: Number(qtys[r.productId] || 0), unitCostMinor: r.unitCostMinor ?? r.costMinor }));
    const made: string[] = [];
    const draftedIds: string[] = [];
    try {
      // One draft PO per known supplier (purchasing.createPo); items with no
      // purchase history go on a draft requisition for Purchasing to price.
      const bySupplier = new Map<string, any[]>();
      for (const r of chosen) {
        const key = r.supplierId ?? '';
        bySupplier.set(key, [...(bySupplier.get(key) ?? []), r]);
      }
      for (const [supplierId, rs] of bySupplier) {
        if (supplierId) {
          try {
            const po = await act('purchasing.createPo', { supplierId, lines: toLines(rs), notes: 'Drafted from reorder suggestions' });
            made.push(`draft purchase order ${po.number ?? ''}`.trim());
            draftedIds.push(...rs.map((r: any) => r.productId));
            continue;
          } catch { /* fall through to requisition */ }
        }
        const req = await act('inventory.createRequisition', { supplierId: supplierId || undefined, source: 'reorder', lines: toLines(rs) });
        made.push(`draft requisition ${req.number ?? ''}`.trim());
        draftedIds.push(...rs.map((r: any) => r.productId));
      }
      setOk(`Created ${made.join(' and ')} for ${chosen.length} item${chosen.length === 1 ? '' : 's'}. Review in Purchasing before sending.`);
      router.refresh();
    } catch (e: any) {
      // Report partial success plainly so a retry does not duplicate drafts.
      setErr(made.length
        ? `Created ${made.join(' and ')}, then hit an error: ${e.message} Drafted items are unticked; retry only the rest.`
        : e.message);
    } finally {
      if (draftedIds.length) {
        setSel((prev: any) => ({ ...prev, ...Object.fromEntries(draftedIds.map((id) => [id, false])) }));
      }
      setBusy(false);
    }
  }
  async function savePoint(r: any) {
    setErr(''); setOk('');
    try {
      await act('inventory.setReorderPoint', { productId: r.productId, reorderPoint: Number(points[r.productId] || 0) });
      setOk(`Reorder point for ${r.sku} saved.`); router.refresh();
    } catch (e: any) { setErr(e.message); }
  }
  if (!rows.length) return <div className="inv-panel"><div className="inv-empty">
    Nothing is below its reorder point. I will list items here the moment stock runs low.</div></div>;
  return (<div className="inv-stack">
    {err && <div className="inv-err" role="alert">{err}</div>}{ok && <div className="inv-ok" role="status">{ok}</div>}
    <div className="inv-toolbar"><span className="inv-mut" role="status">{chosen.length} of {rows.length} selected</span><span className="inv-spacer" />
      <button type="button" className="inv-btn primary" disabled={busy || !chosen.length} aria-busy={busy} onClick={draft}>{busy ? 'Drafting…' : 'Draft purchase order'}</button></div>
    <div className="inv-tablewrap" tabIndex={0} role="region" aria-label="Reorder suggestions table, scrollable"><table className="inv-table">
      <thead><tr><th scope="col"><span className="inv-sr-only">Select</span></th><th scope="col">Item</th><th scope="col" className="num">On hand</th><th scope="col" className="num">Cover</th>
        <th scope="col" className="num">Reorder at</th><th scope="col" className="num">Order qty</th><th scope="col">Last supplier</th><th scope="col" className="num">Est. cost</th></tr></thead>
      <tbody>{rows.map((r: any) => (
        <tr key={r.productId}>
          <td><input className="inv-check" type="checkbox" checked={!!sel[r.productId]} aria-label={`Select ${r.name} (${r.sku}) for reorder`}
            onChange={(e) => setSel({ ...sel, [r.productId]: e.target.checked })} /></td>
          <td><Link href={`/${tenant}/inventory/products/${r.productId}`} className="inv-rowlink">{r.name}</Link>
            <div className="inv-small mono">{r.sku} · {r.category}</div></td>
          <td className="num">{q(r.onHand)} {r.baseUom}</td>
          <td className="num">{r.daysCover === null ? '—' : `${r.daysCover} days`}</td>
          <td className="num"><span style={{ display: 'inline-flex', gap: 6 }}>
            <input className="inv-input inv-num-input" style={{ minWidth: 80 }} type="number" inputMode="decimal" min="0" step="any"
              value={points[r.productId]} aria-label={`Reorder point for ${r.name} (${r.sku})`}
              onChange={(e) => setPoints({ ...points, [r.productId]: e.target.value })} />
            <button type="button" className="inv-btn" aria-label={`Save reorder point for ${r.name} (${r.sku})`} onClick={() => savePoint(r)}>Save</button></span></td>
          <td className="num"><input className="inv-input inv-num-input" style={{ minWidth: 100 }} type="number" inputMode="decimal" min="0" step="any"
            value={qtys[r.productId]} aria-label={`Order quantity for ${r.name} (${r.sku})`}
            onChange={(e) => setQtys({ ...qtys, [r.productId]: e.target.value })} /></td>
          <td>{r.supplierName ?? <span className="inv-mut">No purchase history</span>}</td>
          <td className="num">{money(Math.round(Number(qtys[r.productId] || 0) * (r.unitCostMinor ?? r.costMinor)))}</td>
        </tr>))}</tbody></table></div>
  </div>);
}
