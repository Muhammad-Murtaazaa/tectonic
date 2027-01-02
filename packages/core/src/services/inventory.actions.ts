import { audit } from '../audit';
import { err } from '../errors';
import { qty as roundQty, toMinor } from '../money';
import { nextNumber } from '../numbering';
import { requireCan } from '../permissions';
import { accountByCode, periodForDate, postEntry } from '../posting';
import { adjustStock, allowNegative, convertQty, issueStock, onHand, receiveStock, transferStock } from '../stock';
import type { Store } from '../store';
import type { Ctx } from '../types';
import { enforceRequired } from './customize.actions';

/**
 * Inventory actions (stream 15). All stock quantity changes go through the
 * stock engine (../stock); count variances also post Dr/Cr 1140 Inventory
 * vs 5120 Inventory adjustment through the posting engine. Money is
 * integer minor units; quantities are base-UOM numbers at 4dp.
 */

type Input = Record<string, any>;

const SYSTEM_PRODUCT_KEYS = new Set([
  'sku', 'name', 'category', 'base_uom', 'baseUom', 'barcode', 'sale_price', 'salePrice',
  'cost', 'reorder_point', 'reorderPoint', 'reorder_qty', 'reorderQty', 'track_lots',
  'trackLots', 'tax_rate', 'taxRate', 'status', 'kind',
]);

/** Custom product fields declared by the tenant's latest inventory module spec. */
export function customProductFields(store: Store, tenantId: string): any[] {
  const specs = store
    .all('moduleSpecs', tenantId)
    .filter((s: any) => (s.module ?? s.moduleKey ?? s.key ?? s.spec?.key) === 'inventory')
    .sort((a: any, b: any) => Number(b.version ?? b.spec?.version ?? 0) - Number(a.version ?? a.spec?.version ?? 0));
  const spec = specs[0]?.spec ?? specs[0];
  const entity = spec?.entities?.find((e: any) => e.key === 'product' || e.table === 'products');
  const fields: any[] = Array.isArray(entity?.fields) ? entity.fields : [];
  return fields.filter((f: any) => f && (f.custom === true || (f.system !== true && !SYSTEM_PRODUCT_KEYS.has(f.key))));
}

function num(v: any, field: string, label: string, min = 0): number {
  if (v === undefined || v === null || v === '') return min === 0 ? 0 : min;
  const n = typeof v === 'string' ? Number(v) : v;
  if (typeof n !== 'number' || !Number.isFinite(n) || n < min) {
    throw err('VALIDATION', `${label} must be a number of ${min} or more`, { [field]: `${label} must be ${min} or more` });
  }
  return n;
}
function minor(v: any, field: string, label: string): number {
  const n = num(v, field, label);
  if (!Number.isInteger(n)) throw err('VALIDATION', `${label} must be whole paisa`, { [field]: `${label} must be whole paisa` });
  return n;
}
function str(v: any): string {
  return typeof v === 'string' ? v.trim() : v === undefined || v === null ? '' : String(v).trim();
}
function reqStr(v: any, field: string, label: string): string {
  const s = str(v);
  if (!s) throw err('VALIDATION', `${label} is required`, { [field]: `${label} is required` });
  return s;
}
function warehouse(store: Store, ctx: Ctx, id: any, field = 'warehouseId'): any {
  return store.must('warehouses', reqStr(id, field, 'Warehouse'), ctx.tenantId, 'Warehouse');
}
function product(store: Store, ctx: Ctx, id: any): any {
  return store.must('products', reqStr(id, 'productId', 'Product'), ctx.tenantId, 'Product');
}

function coerceCustom(store: Store, ctx: Ctx, raw: any, existing: Record<string, any> = {}): Record<string, any> {
  const out: Record<string, any> = { ...existing };
  const defs = new Map(customProductFields(store, ctx.tenantId).map((f: any) => [f.key, f]));
  if (raw !== undefined && raw !== null) {
    if (typeof raw !== 'object' || Array.isArray(raw)) {
      throw err('VALIDATION', 'Custom fields must be an object', { custom: 'Must be an object' });
    }
    for (const [key, value] of Object.entries(raw)) {
      const def = defs.get(key);
      // Once the tenant has declared custom fields, undeclared keys are
      // rejected instead of silently landing on the product record.
      if (!def && defs.size) {
        throw err('VALIDATION', `Unknown custom field ${key}`, { [key]: 'Unknown custom field' });
      }
      if (value === '' || value === null || value === undefined) { delete out[key]; continue; }
      const label = def?.label ?? key;
      if (def && ['number', 'qty', 'money', 'percent'].includes(def.type)) {
        if (typeof value === 'boolean') throw err('VALIDATION', `${label} must be a number`, { [key]: 'Must be a number' });
        const n = Number(value);
        if (!Number.isFinite(n)) throw err('VALIDATION', `${label} must be a number`, { [key]: 'Must be a number' });
        if (def.min !== undefined && n < def.min) throw err('VALIDATION', `${label} must be ${def.min} or more`, { [key]: `Must be ${def.min} or more` });
        if (def.max !== undefined && n > def.max) throw err('VALIDATION', `${label} must be ${def.max} or less`, { [key]: `Must be ${def.max} or less` });
        out[key] = n;
      } else if (def?.type === 'bool') {
        if (value === true || value === 'true' || value === 'on' || value === 1) out[key] = true;
        else if (value === false || value === 'false' || value === 'off' || value === 0) out[key] = false;
        else throw err('VALIDATION', `${label} must be yes or no`, { [key]: 'Must be yes or no' });
      } else if (def?.type === 'select' && Array.isArray(def.options) && def.options.length) {
        const v = String(value).trim();
        const options = def.options.map((o: any) => String(o?.value ?? o));
        if (!options.includes(v)) {
          throw err('VALIDATION', `${label} must be one of: ${options.join(', ')}`, { [key]: `Pick one of: ${options.join(', ')}` });
        }
        out[key] = v;
      } else if (def?.type === 'date') {
        const v = String(value).trim();
        if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(v))) {
          throw err('VALIDATION', `${label} must be a date (YYYY-MM-DD)`, { [key]: 'Must be YYYY-MM-DD' });
        }
        out[key] = v;
      } else {
        if (typeof value === 'object') throw err('VALIDATION', `${label} must be text`, { [key]: 'Must be text' });
        out[key] = typeof value === 'string' ? value.trim() : value;
      }
    }
  }
  for (const def of defs.values()) {
    if (def.required && (out[def.key] === undefined || out[def.key] === '' || out[def.key] === null)) {
      throw err('VALIDATION', `${def.label ?? def.key} is required`, { [def.key]: `${def.label ?? def.key} is required` });
    }
  }
  return out;
}

function parseBool(v: any, fallback: boolean): boolean {
  if (v === undefined || v === null) return fallback;
  if (v === true || v === 'true' || v === 'on' || v === 1) return true;
  if (v === false || v === 'false' || v === 'off' || v === 0) return false;
  throw err('VALIDATION', 'Track lots must be yes or no', { trackLots: 'Must be yes or no' });
}

/** Products that must not move stock through manual inventory actions. */
function assertMovable(p: any): void {
  if (p.kind === 'service') {
    throw err('VALIDATION', `${p.sku} is a service item and does not hold stock`, { productId: 'Service items hold no stock' });
  }
  if (p.status === 'archived' || p.status === 'discontinued') {
    throw err('VALIDATION', `${p.sku} is ${p.status}; reactivate it before moving stock`, { productId: `Product is ${p.status}` });
  }
}

/** Create or update a product. Custom-field values land in product.custom. */
export function upsertProduct(store: Store, ctx: Ctx, input: Input = {}): any {
  const existing = input.id ? store.must('products', input.id, ctx.tenantId, 'Product') : null;
  requireCan(ctx, 'inventory.product', existing ? 'edit' : 'create');
  const sku = reqStr(input.sku ?? existing?.sku, 'sku', 'SKU');
  const name = reqStr(input.name ?? existing?.name, 'name', 'Name');
  const baseUom = reqStr(input.baseUom ?? input.base_uom ?? existing?.baseUom ?? 'pcs', 'baseUom', 'Unit');
  const barcode = str(input.barcode ?? existing?.barcode) || null;
  const dupSku = store.all('products', ctx.tenantId).find(
    (p: any) => p.id !== existing?.id && String(p.sku ?? '').toLowerCase() === sku.toLowerCase(),
  );
  if (dupSku) throw err('CONFLICT', `SKU ${sku} already belongs to ${dupSku.name}`, { sku: 'SKU already in use' });
  if (barcode) {
    const dupBar = store.all('products', ctx.tenantId).find((p: any) => p.id !== existing?.id && String(p.barcode ?? '').toLowerCase() === barcode.toLowerCase());
    if (dupBar) throw err('CONFLICT', `Barcode ${barcode} already belongs to ${dupBar.name}`, { barcode: 'Barcode already in use' });
  }
  const salePriceMinor = input.salePriceMinor !== undefined
    ? minor(input.salePriceMinor, 'salePriceMinor', 'Sale price')
    : input.salePrice !== undefined ? toMinor(num(input.salePrice, 'salePrice', 'Sale price'))
    : existing?.salePriceMinor ?? 0;
  const costMinor = input.costMinor !== undefined
    ? minor(input.costMinor, 'costMinor', 'Cost')
    : input.cost !== undefined ? toMinor(num(input.cost, 'cost', 'Cost'))
    : existing?.costMinor ?? 0;
  const taxRate = num(input.taxRate ?? input.tax_rate ?? existing?.taxRate ?? 0, 'taxRate', 'Tax rate');
  if (taxRate > 100) throw err('VALIDATION', 'Tax rate cannot exceed 100%', { taxRate: 'At most 100' });
  const status = str(input.status ?? existing?.status ?? 'active');
  if (!['active', 'inactive', 'archived', 'discontinued'].includes(status)) {
    throw err('VALIDATION', 'Status must be active, inactive, archived or discontinued', { status: 'Pick a status' });
  }
  const kind = str(input.kind ?? existing?.kind ?? 'stock');
  if (!['stock', 'service', 'consumable'].includes(kind)) {
    throw err('VALIDATION', 'Kind must be stock, service or consumable', { kind: 'Pick a kind' });
  }
  if (existing && baseUom.toLowerCase() !== String(existing.baseUom ?? '').toLowerCase()) {
    const hasStock = store.all('stockLevels', ctx.tenantId).some((l: any) => l.productId === existing.id && (l.qty || 0) !== 0);
    const hasMoves = store.all('stockMoves', ctx.tenantId).some((m: any) => m.productId === existing.id);
    if (hasStock || hasMoves) {
      throw err('VALIDATION', `Base unit cannot change from ${existing.baseUom} to ${baseUom} once stock has moved; quantities would be reinterpreted. Create a new product instead.`, { baseUom: 'Unit is locked after stock moves' });
    }
  }
  if (existing && costMinor !== (existing.costMinor ?? 0) && onHand(store, ctx.tenantId, existing.id) !== 0) {
    throw err('VALIDATION', 'Cost is the moving average of stock on hand and cannot be edited directly. Receive at a new cost or post a count adjustment instead.', { cost: 'Cost follows stock on hand' });
  }
  let uomConversions = input.uomConversions ?? existing?.uomConversions ?? [];
  if (!Array.isArray(uomConversions)) throw err('VALIDATION', 'Unit conversions must be a list', { uomConversions: 'Must be a list' });
  const seenUom = new Map<string, number>();
  uomConversions = uomConversions
    .filter((c: any) => c && str(c.uom ?? c.code))
    .map((c: any) => {
      const uom = str(c.uom ?? c.code);
      const factor = num(c.factor, 'uomConversions', 'Conversion factor');
      if (factor <= 0) throw err('VALIDATION', 'Conversion factor must be greater than zero', { uomConversions: 'Factor must be above zero' });
      if (uom.toLowerCase() === baseUom.toLowerCase() && factor !== 1) {
        throw err('VALIDATION', `1 ${baseUom} must equal 1 ${baseUom}; the ${uom} conversion factor must be 1`, { uomConversions: `Base unit factor must be 1` });
      }
      const prior = seenUom.get(uom.toLowerCase());
      if (prior !== undefined && prior !== factor) {
        throw err('VALIDATION', `Conflicting conversions for ${uom}: ${prior} and ${factor}`, { uomConversions: `Duplicate ${uom} conversion` });
      }
      seenUom.set(uom.toLowerCase(), factor);
      return { uom, factor };
    })
    .filter((c: any, i: number, xs: any[]) => xs.findIndex((x: any) => x.uom.toLowerCase() === c.uom.toLowerCase()) === i);
  const fields = {
    sku, name, baseUom, barcode, salePriceMinor, costMinor, taxRate, status, uomConversions,
    category: str(input.category ?? existing?.category) || 'Uncategorised',
    kind,
    reorderPoint: roundQty(num(input.reorderPoint ?? input.reorder_point ?? existing?.reorderPoint ?? 0, 'reorderPoint', 'Reorder point')),
    reorderQty: roundQty(num(input.reorderQty ?? input.reorder_qty ?? existing?.reorderQty ?? 0, 'reorderQty', 'Reorder quantity')),
    trackLots: parseBool(input.trackLots ?? input.track_lots, Boolean(existing?.trackLots)),
    custom: coerceCustom(store, ctx, input.custom, existing?.custom ?? {}),
  };
  enforceRequired(store, ctx, 'product', { ...fields, salePrice: salePriceMinor || null, cost: costMinor || null });
  if (existing) {
    const before = { ...existing };
    const updated = store.update('products', existing.id, ctx.tenantId, fields);
    audit(store, ctx, 'product.update', 'product', existing.id, before, { ...updated });
    return updated;
  }
  const created = store.insert('products', { tenantId: ctx.tenantId, createdBy: ctx.userId, ...fields });
  audit(store, ctx, 'product.create', 'product', created.id, null, { ...created });
  return created;
}

/** Receipt in or issue out through the stock engine. Qty may be entered
 * in a converted unit (input.uom, e.g. 2 bale = 340 kg); unit cost is per
 * entered unit. The stored move is always in base UOM, annotated with the
 * entered quantity/unit. */
export function createMove(store: Store, ctx: Ctx, input: Input = {}): any {
  requireCan(ctx, 'inventory.move', 'create');
  const type = str(input.type ?? input.kind).toLowerCase();
  if (!['receipt', 'receive', 'in', 'issue', 'out'].includes(type)) {
    throw err('VALIDATION', 'Move type must be receipt or issue', { type: 'Pick receipt or issue' });
  }
  const p = product(store, ctx, input.productId);
  assertMovable(p);
  const wh = input.warehouseId ? warehouse(store, ctx, input.warehouseId) : null;
  const enteredQty = roundQty(num(input.qty, 'qty', 'Quantity'));
  if (enteredQty <= 0) throw err('VALIDATION', 'Quantity must be greater than zero', { qty: 'Must be above zero' });
  const uom = str(input.uom ?? input.unit) || p.baseUom;
  const qty = convertQty(store, ctx.tenantId, p.id, enteredQty, uom);
  if (qty <= 0) throw err('VALIDATION', 'Quantity must be greater than zero', { qty: 'Must be above zero' });
  const lotCode = str(input.lotCode) || undefined;
  const isReceipt = type === 'receipt' || type === 'receive' || type === 'in';
  if (isReceipt && p.trackLots && !lotCode) {
    throw err('VALIDATION', `${p.sku} tracks lots; enter a lot code for this receipt`, { lotCode: 'Lot code is required for this product' });
  }
  const common = {
    productId: p.id, warehouseId: wh?.id, qty,
    lotCode,
    sourceType: str(input.sourceType) || 'manual',
    sourceId: str(input.sourceId) || undefined,
    date: str(input.date) || undefined,
  };
  let move: any;
  if (isReceipt) {
    const hasCost = (input.unitCostMinor !== undefined && input.unitCostMinor !== null && input.unitCostMinor !== '')
      || (input.unitCost !== undefined && input.unitCost !== null && input.unitCost !== '');
    // Entered cost is per entered unit; convert the total to a per-base-unit
    // cost so the receipt value matches what was entered.
    const enteredUnitCostMinor = !hasCost ? null
      : input.unitCostMinor !== undefined && input.unitCostMinor !== null && input.unitCostMinor !== ''
        ? minor(input.unitCostMinor, 'unitCostMinor', 'Unit cost')
        : toMinor(num(input.unitCost, 'unitCost', 'Unit cost'));
    const unitCostMinor = enteredUnitCostMinor === null
      ? p.costMinor ?? 0
      : Math.round((enteredQty * enteredUnitCostMinor) / qty);
    move = receiveStock(store, ctx, { ...common, unitCostMinor });
    if (enteredUnitCostMinor !== null) move.enteredUnitCostMinor = enteredUnitCostMinor;
  } else {
    move = issueStock(store, ctx, common);
  }
  if (uom.toLowerCase() !== String(p.baseUom).toLowerCase()) {
    const stored = store.get('stockMoves', move.id, ctx.tenantId);
    if (stored) { stored.uom = uom; stored.qtyEntered = enteredQty; }
    move.uom = uom; move.qtyEntered = enteredQty;
  }
  return move;
}

/** Transfer one or more lines between warehouses. Availability is
 * simulated line-by-line (lot-aware, FIFO) before anything moves, so a
 * short line cannot half-post the transfer. Line qty may carry a uom. */
export function createTransfer(store: Store, ctx: Ctx, input: Input = {}): any {
  requireCan(ctx, 'inventory.transfer', 'create');
  const from = warehouse(store, ctx, input.fromWarehouseId ?? input.from, 'fromWarehouseId');
  const to = warehouse(store, ctx, input.toWarehouseId ?? input.to, 'toWarehouseId');
  if (from.id === to.id) throw err('VALIDATION', 'From and to warehouses must be different', { toWarehouseId: 'Choose a different warehouse' });
  const date = str(input.date) || undefined;
  if (date && (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date)))) {
    throw err('VALIDATION', 'Date must be YYYY-MM-DD', { date: 'Must be YYYY-MM-DD' });
  }
  const rawLines: any[] = Array.isArray(input.lines) && input.lines.length
    ? input.lines
    : input.productId ? [{ productId: input.productId, qty: input.qty, lotCode: input.lotCode, uom: input.uom }] : [];
  if (!rawLines.length) throw err('VALIDATION', 'Add at least one line to transfer', { lines: 'Add a line' });
  const lines = rawLines.map((l: any, i: number) => {
    const p = product(store, ctx, l.productId);
    assertMovable(p);
    const enteredQty = roundQty(num(l.qty, 'qty', `Line ${i + 1} quantity`));
    if (enteredQty <= 0) throw err('VALIDATION', `Line ${i + 1} quantity must be greater than zero`, { lines: `Line ${i + 1} quantity must be above zero` });
    const uom = str(l.uom ?? l.unit) || p.baseUom;
    const qty = convertQty(store, ctx.tenantId, p.id, enteredQty, uom);
    return { product: p, productId: p.id, sku: p.sku, name: p.name, qty, qtyEntered: enteredQty, uom, baseUom: p.baseUom, lotCode: str(l.lotCode) || undefined };
  });
  if (!allowNegative(store, ctx.tenantId)) {
    // Simulate the engine's FIFO deduction per level, in line order.
    const remaining = new Map<string, number>();
    for (const l of lines) {
      const levels = store.all('stockLevels', ctx.tenantId)
        .filter((lv: any) => lv.productId === l.productId && lv.warehouseId === from.id
          && (l.lotCode === undefined || (lv.lotCode ?? null) === l.lotCode))
        .sort((a: any, b: any) => String(a.createdAt).localeCompare(String(b.createdAt)));
      let need = l.qty;
      for (const lv of levels) {
        if (need <= 0) break;
        const have = remaining.get(lv.id) ?? (lv.qty || 0);
        const take = Math.min(Math.max(have, 0), need);
        remaining.set(lv.id, roundQty(have - take));
        need = roundQty(need - take);
      }
      if (need > 0) {
        const have = roundQty(l.qty - need);
        throw err('INSUFFICIENT_STOCK',
          `Not enough stock of ${l.sku}${l.lotCode ? ` in lot ${l.lotCode}` : ''} at ${from.name}: need ${l.qty} ${l.baseUom}, have ${have}`,
          { lines: `Only ${have} of ${l.sku}${l.lotCode ? ` (lot ${l.lotCode})` : ''} at ${from.name}` });
      }
    }
  }
  const transfer = store.insert('transfers', {
    tenantId: ctx.tenantId, number: nextNumber(store, ctx.tenantId, 'TR'),
    fromWarehouseId: from.id, toWarehouseId: to.id, status: 'done',
    date: date || new Date().toISOString().slice(0, 10),
    note: str(input.note) || null, createdBy: ctx.userId,
    lines: lines.map(({ productId, sku, name, qty, qtyEntered, uom, lotCode }) => ({ productId, sku, name, qty, qtyEntered, uom, lotCode: lotCode ?? null })),
  });
  const moves = lines.map((l) => {
    const move = transferStock(store, ctx, {
      productId: l.productId, fromWarehouseId: from.id, toWarehouseId: to.id, qty: l.qty,
      lotCode: l.lotCode, sourceType: 'transfer', sourceId: transfer.id, date,
    });
    if (l.uom.toLowerCase() !== String(l.baseUom).toLowerCase()) {
      const stored = store.get('stockMoves', move.id, ctx.tenantId);
      if (stored) { stored.uom = l.uom; stored.qtyEntered = l.qtyEntered; }
      move.uom = l.uom; move.qtyEntered = l.qtyEntered;
    }
    return move;
  });
  audit(store, ctx, 'transfer.create', 'transfer', transfer.id, null, { ...transfer });
  return { ...transfer, moves };
}

function countLinesOf(store: Store, ctx: Ctx, countId: string): any[] {
  const products = new Map(store.all('products', ctx.tenantId).map((p: any) => [p.id, p]));
  return store.all('countLines', ctx.tenantId)
    .filter((l: any) => (l.countId ?? l.stockCountId) === countId)
    .map((l: any) => {
      // Normalise legacy/seed line shapes (expected/counted, no snapshot
      // name/sku/unit cost) so counting and posting never see NaN.
      const p = products.get(l.productId);
      if (l.expectedQty === undefined) l.expectedQty = l.expected ?? l.systemQty ?? 0;
      if (l.countedQty === undefined) l.countedQty = l.counted ?? null;
      if (l.sku === undefined) l.sku = p?.sku ?? '';
      if (l.name === undefined) l.name = p?.name ?? 'Unknown product';
      if (l.baseUom === undefined) l.baseUom = p?.baseUom ?? '';
      if (l.unitCostMinor === undefined) l.unitCostMinor = p?.costMinor ?? 0;
      return l;
    });
}

/** Start a stock count: snapshot expected quantities for a warehouse. */
export function startCount(store: Store, ctx: Ctx, input: Input = {}): any {
  requireCan(ctx, 'inventory.count', 'create');
  const wh = warehouse(store, ctx, input.warehouseId);
  const open = store.all('stockCounts', ctx.tenantId).find(
    (c: any) => c.warehouseId === wh.id && ['draft', 'counting', 'review'].includes(c.status),
  );
  if (open) {
    throw err('CONFLICT', `Count ${open.number} is already open at ${wh.name}. Finish and post it before starting another count there.`, { warehouseId: `Count ${open.number} is already open here` });
  }
  let products = store.all('products', ctx.tenantId)
    .filter((p: any) => !['archived', 'discontinued'].includes(p.status) && p.kind !== 'service');
  if (Array.isArray(input.productIds) && input.productIds.length) {
    const ids = new Set(input.productIds.map((id: any) => product(store, ctx, id).id));
    products = products.filter((p: any) => ids.has(p.id));
  }
  if (input.category) products = products.filter((p: any) => p.category === input.category);
  if (!products.length) throw err('VALIDATION', 'No products to count. Add a product first.', { warehouseId: 'No products to count' });
  const count = store.insert('stockCounts', {
    tenantId: ctx.tenantId, number: nextNumber(store, ctx.tenantId, 'CNT'),
    warehouseId: wh.id, warehouseName: wh.name, status: 'counting',
    startedAt: new Date().toISOString(), startedBy: ctx.userId,
    note: str(input.note) || null, createdBy: ctx.userId,
  });
  const lines = products
    .map((p: any) => {
      const expectedQty = onHand(store, ctx.tenantId, p.id, wh.id);
      const levels = store.all('stockLevels', ctx.tenantId).filter((l: any) => l.productId === p.id && l.warehouseId === wh.id);
      const value = levels.reduce((a: number, l: any) => a + Math.round(l.valueMinor ?? (l.qty || 0) * (l.avgCostMinor ?? p.costMinor ?? 0)), 0);
      const unitCostMinor = expectedQty > 0 ? Math.round(value / expectedQty) : p.costMinor ?? 0;
      return { p, expectedQty, unitCostMinor };
    })
    .filter(({ expectedQty }) => input.includeZero === true || expectedQty !== 0)
    .map(({ p, expectedQty, unitCostMinor }) => store.insert('countLines', {
      tenantId: ctx.tenantId, countId: count.id, stockCountId: count.id,
      productId: p.id, sku: p.sku, name: p.name, baseUom: p.baseUom,
      expectedQty, systemQty: expectedQty, countedQty: null, varianceQty: null,
      unitCostMinor, status: 'pending', createdBy: ctx.userId,
    }));
  if (!lines.length) {
    store.remove('stockCounts', count.id, ctx.tenantId);
    throw err('VALIDATION', `Nothing on hand at ${wh.name} to count. Receive stock first, or include zero lines.`, { warehouseId: 'Nothing on hand here' });
  }
  audit(store, ctx, 'stockCount.start', 'stockCount', count.id, null, { ...count, lineCount: lines.length });
  return { ...count, lines };
}

/** Save counted quantities (partial saves allowed while counting).
 * Every line is validated before any line is mutated. */
export function saveCountLines(store: Store, ctx: Ctx, input: Input = {}): any {
  requireCan(ctx, 'inventory.count', 'edit');
  const count = store.must('stockCounts', reqStr(input.countId ?? input.id, 'countId', 'Count'), ctx.tenantId, 'Stock count');
  if (count.status === 'posted') throw err('CONFLICT', `Count ${count.number} is already posted and cannot be changed`);
  if (!['draft', 'counting', 'review'].includes(count.status)) {
    throw err('CONFLICT', `Count ${count.number} is ${count.status} and cannot be edited`);
  }
  const lines = countLinesOf(store, ctx, count.id);
  const byId = new Map(lines.map((l: any) => [l.id, l]));
  const byProduct = new Map(lines.map((l: any) => [l.productId, l]));
  const raw: any[] = Array.isArray(input.lines) ? input.lines : [];
  if (!raw.length) throw err('VALIDATION', 'Enter at least one counted quantity', { lines: 'Nothing to save' });
  const seen = new Set<string>();
  const planned = raw.map((r: any) => {
    const line = byId.get(r.lineId ?? r.id) ?? byProduct.get(r.productId);
    if (!line) throw err('NOT_FOUND', 'Count line not found on this count', { lines: 'Unknown count line' });
    if (seen.has(line.id)) throw err('VALIDATION', `Count line for ${line.sku} appears twice`, { lines: `Duplicate line for ${line.sku}` });
    seen.add(line.id);
    if (r.countedQty === null || r.countedQty === '' || r.countedQty === undefined) {
      return { line, counted: null as number | null };
    }
    return { line, counted: roundQty(num(r.countedQty, 'countedQty', `Counted quantity for ${line.sku}`)) as number | null };
  });
  for (const { line, counted } of planned) {
    if (counted === null) {
      line.countedQty = null; line.varianceQty = null; line.status = 'pending';
    } else {
      line.countedQty = counted;
      line.varianceQty = roundQty(counted - line.expectedQty);
      line.status = line.varianceQty === 0 ? 'matched' : 'variance';
    }
    line.updatedAt = new Date().toISOString();
  }
  const done = lines.filter((l: any) => l.countedQty !== null && l.countedQty !== undefined).length;
  count.status = done === lines.length ? 'review' : 'counting';
  count.updatedAt = new Date().toISOString();
  audit(store, ctx, 'stockCount.saveLines', 'stockCount', count.id, null, { number: count.number, counted: done, total: lines.length });
  return { ...count, lines };
}

/**
 * Post a count: adjust every variance through the stock engine and post
 * one journal — gains Dr 1140 / Cr 5120, losses Dr 5120 / Cr 1140.
 * Journal amounts come from the actual adjustment moves, so the GL always
 * matches the stock value change. Accounts, period, products and
 * availability are all validated before any stock moves.
 */
export function postCount(store: Store, ctx: Ctx, input: Input = {}): any {
  requireCan(ctx, 'inventory.count', 'approve');
  const count = store.must('stockCounts', reqStr(input.countId ?? input.id, 'countId', 'Count'), ctx.tenantId, 'Stock count');
  if (count.status === 'posted') throw err('CONFLICT', `Count ${count.number} is already posted`);
  if (!['draft', 'counting', 'review'].includes(count.status)) {
    throw err('CONFLICT', `Count ${count.number} is ${count.status} and cannot be posted`);
  }
  const date = str(input.date) || new Date().toISOString().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))) {
    throw err('VALIDATION', 'Date must be YYYY-MM-DD', { date: 'Must be YYYY-MM-DD' });
  }
  warehouse(store, ctx, count.warehouseId);
  // A count posted for this warehouse after this one started already
  // absorbed the same physical stock; posting this stale snapshot too
  // would double-adjust.
  const startedAt = String(count.startedAt ?? count.createdAt ?? '');
  const laterPosted = store.all('stockCounts', ctx.tenantId).find(
    (c: any) => c.id !== count.id && c.warehouseId === count.warehouseId && c.status === 'posted'
      && String(c.postedAt ?? '') > startedAt && startedAt !== '',
  );
  if (laterPosted) {
    throw err('CONFLICT', `Count ${laterPosted.number} for this warehouse was already posted after ${count.number} started, so this snapshot is stale. Start a fresh count instead.`);
  }
  const lines = countLinesOf(store, ctx, count.id);
  const uncounted = lines.filter((l: any) => l.countedQty === null || l.countedQty === undefined);
  if (uncounted.length) {
    throw err('VALIDATION', `${uncounted.length} line${uncounted.length === 1 ? '' : 's'} still uncounted (${uncounted.slice(0, 3).map((l: any) => l.sku).join(', ')}). Count every line before posting.`, { lines: 'Count every line first' });
  }
  const variances = lines
    .map((l: any) => ({ line: l, delta: roundQty(l.countedQty - l.expectedQty) }))
    .filter(({ delta }) => delta !== 0);
  for (const { line } of variances) product(store, ctx, line.productId);
  if (variances.length) {
    for (const code of ['1140', '5120']) {
      const account = accountByCode(store, ctx.tenantId, code);
      if (!account) {
        throw err('NOT_FOUND', `Account ${code} is missing from the chart of accounts, so the adjustment journal cannot post. Add it in Finance first.`, { date: `Account ${code} missing` });
      }
      if (account.isActive === false || account.isPostable === false) {
        throw err('VALIDATION', `Account ${code} ${account.name ?? ''} is ${account.isActive === false ? 'inactive' : 'a heading account'} and cannot be posted to. Fix it in Finance before posting this count.`, { date: `Account ${code} cannot be posted to` });
      }
    }
    const period = periodForDate(store, ctx.tenantId, date);
    if (!period || period.status !== 'open') {
      throw err('PERIOD_LOCKED', `No open fiscal period covers ${date}. Open a period in Finance before posting this count.`, { date: 'Period not open' });
    }
  }
  if (!allowNegative(store, ctx.tenantId)) {
    for (const { line, delta } of variances) {
      if (delta < 0 && onHand(store, ctx.tenantId, line.productId, count.warehouseId) + delta < 0) {
        throw err('INSUFFICIENT_STOCK', `Stock of ${line.sku} changed since the count started, so posting would take it below zero. Recount that line.`, { lines: `${line.sku} changed since counting` });
      }
    }
  }
  const moves = variances.map(({ line, delta }) => adjustStock(store, ctx, {
    productId: line.productId, warehouseId: count.warehouseId, deltaQty: delta,
    unitCostMinor: line.unitCostMinor ?? undefined,
    sourceType: 'stockCount', sourceId: count.id, date,
    reason: `Stock count ${count.number} variance`,
  }));
  const gainMinor = moves.filter((m: any) => m.qty > 0).reduce((a: number, m: any) => a + Math.round(m.costMinor ?? 0), 0);
  const lossMinor = moves.filter((m: any) => m.qty < 0).reduce((a: number, m: any) => a + Math.round(m.costMinor ?? 0), 0);
  let journalEntry: any = null;
  if (gainMinor + lossMinor > 0) {
    const jl: any[] = [];
    if (gainMinor > 0) {
      jl.push({ accountCode: '1140', debitMinor: gainMinor, description: `Count ${count.number} surplus` });
      jl.push({ accountCode: '5120', creditMinor: gainMinor, description: `Count ${count.number} surplus` });
    }
    if (lossMinor > 0) {
      jl.push({ accountCode: '5120', debitMinor: lossMinor, description: `Count ${count.number} shortage` });
      jl.push({ accountCode: '1140', creditMinor: lossMinor, description: `Count ${count.number} shortage` });
    }
    journalEntry = postEntry(store, ctx, {
      date, journal: 'INV', memo: `Stock count ${count.number} adjustment`,
      sourceType: 'stockCount', sourceId: count.id, lines: jl,
    });
  }
  for (const l of lines) { l.status = 'posted'; l.updatedAt = new Date().toISOString(); }
  count.status = 'posted';
  count.postedAt = new Date().toISOString();
  count.postedBy = ctx.userId;
  count.gainMinor = gainMinor;
  count.lossMinor = lossMinor;
  count.journalEntryId = journalEntry?.id ?? null;
  count.journalNumber = journalEntry?.number ?? null;
  count.updatedAt = count.postedAt;
  audit(store, ctx, 'stockCount.post', 'stockCount', count.id, null, {
    number: count.number, gainMinor, lossMinor, journalNumber: count.journalNumber, varianceLines: variances.length,
  });
  return { ...count, lines, moves, journalEntry };
}

export function setReorderPoint(store: Store, ctx: Ctx, input: Input = {}): any {
  requireCan(ctx, 'inventory.product', 'edit');
  const p = product(store, ctx, input.productId ?? input.id);
  if (input.reorderPoint === undefined || input.reorderPoint === null || input.reorderPoint === '') {
    throw err('VALIDATION', 'Reorder point is required', { reorderPoint: 'Reorder point is required' });
  }
  const before = { reorderPoint: p.reorderPoint, reorderQty: p.reorderQty };
  p.reorderPoint = roundQty(num(input.reorderPoint, 'reorderPoint', 'Reorder point'));
  if (input.reorderQty !== undefined) p.reorderQty = roundQty(num(input.reorderQty, 'reorderQty', 'Reorder quantity'));
  p.updatedAt = new Date().toISOString();
  audit(store, ctx, 'product.setReorderPoint', 'product', p.id, before, { reorderPoint: p.reorderPoint, reorderQty: p.reorderQty });
  return p;
}

/** Enriched stock levels, optionally filtered. */
export function getStockLevels(store: Store, ctx: Ctx, input: Input = {}): any {
  requireCan(ctx, 'inventory.stock', 'view');
  const products = new Map(store.all('products', ctx.tenantId).map((p: any) => [p.id, p]));
  const warehouses = new Map(store.all('warehouses', ctx.tenantId).map((w: any) => [w.id, w]));
  const search = str(input.search).toLowerCase();
  let rows = store.all('stockLevels', ctx.tenantId).map((l: any) => {
    const p = products.get(l.productId);
    const qty = roundQty(l.qty || 0);
    const avgCostMinor = l.avgCostMinor ?? l.costMinor ?? p?.costMinor ?? 0;
    return {
      id: l.id, productId: l.productId, sku: p?.sku ?? '', name: p?.name ?? 'Unknown product',
      category: p?.category ?? '', baseUom: p?.baseUom ?? '', custom: p?.custom ?? {},
      warehouseId: l.warehouseId ?? null,
      warehouseName: l.warehouseId ? warehouses.get(l.warehouseId)?.name ?? 'Warehouse' : 'No warehouse',
      lotCode: l.lotCode ?? null, qty, reservedQty: roundQty(l.reservedQty || 0),
      availableQty: roundQty(qty - (l.reservedQty || 0)),
      avgCostMinor, valueMinor: Math.round(l.valueMinor ?? qty * avgCostMinor),
      reorderPoint: p?.reorderPoint ?? 0,
    };
  });
  if (input.warehouseId) rows = rows.filter((r) => r.warehouseId === input.warehouseId);
  if (input.productId) rows = rows.filter((r) => r.productId === input.productId);
  if (input.category) rows = rows.filter((r) => r.category === input.category);
  if (search) rows = rows.filter((r) => `${r.sku} ${r.name} ${r.category}`.toLowerCase().includes(search));
  if (input.lowOnly) {
    // Reorder point is tenant-wide, so totals ignore warehouse/search filters.
    const totals = new Map<string, number>();
    for (const l of store.all('stockLevels', ctx.tenantId)) {
      totals.set(l.productId, roundQty((totals.get(l.productId) ?? 0) + (l.qty || 0)));
    }
    rows = rows.filter((r) => r.reorderPoint > 0 && (totals.get(r.productId) ?? 0) <= r.reorderPoint);
    if (!input.warehouseId) {
      const shown = new Set(rows.map((r) => r.productId));
      for (const p of products.values()) {
        if (shown.has(p.id) || !(p.reorderPoint > 0) || (totals.get(p.id) ?? 0) > p.reorderPoint) continue;
        if (input.productId && p.id !== input.productId) continue;
        if (input.category && p.category !== input.category) continue;
        if (search && !`${p.sku} ${p.name} ${p.category}`.toLowerCase().includes(search)) continue;
        rows.push({
          id: `zero-${p.id}`, productId: p.id, sku: p.sku ?? '', name: p.name ?? 'Unknown product',
          category: p.category ?? '', baseUom: p.baseUom ?? '', custom: p.custom ?? {},
          warehouseId: null, warehouseName: 'No warehouse', lotCode: null,
          qty: totals.get(p.id) ?? 0, reservedQty: 0, availableQty: totals.get(p.id) ?? 0,
          avgCostMinor: p.costMinor ?? 0, valueMinor: 0, reorderPoint: p.reorderPoint ?? 0,
        });
      }
    }
  }
  rows.sort((a, b) => a.name.localeCompare(b.name) || a.warehouseName.localeCompare(b.warehouseName));
  return { rows, totalValueMinor: rows.reduce((a, r) => a + r.valueMinor, 0) };
}

/** Products at or below reorder point, with suggested order quantity. */
export function getReorderSuggestions(store: Store, ctx: Ctx, _input: Input = {}): any {
  requireCan(ctx, 'inventory.stock', 'view');
  const since = Date.now() - 30 * 86400000;
  const issued30 = new Map<string, number>();
  for (const m of store.all('stockMoves', ctx.tenantId)) {
    const t = new Date(m.date ?? m.createdAt).getTime();
    const isOut = m.type === 'issue' || m.direction === 'out'
      || ((m.type === 'adjust' || m.direction === 'adjustment') && (m.qty ?? 0) < 0);
    if (t >= since && t <= Date.now() && isOut) {
      issued30.set(m.productId, (issued30.get(m.productId) ?? 0) + Math.abs(m.qty ?? 0));
    }
  }
  const suppliers = new Map(store.all('suppliers', ctx.tenantId).map((s: any) => [s.id, s]));
  const lastSupplier = new Map<string, any>();
  const poById = new Map(store.all('purchaseOrders', ctx.tenantId).map((po: any) => [po.id, po]));
  for (const l of [...store.all('poLines', ctx.tenantId)].sort((a: any, b: any) => String(a.createdAt).localeCompare(String(b.createdAt)))) {
    const po = poById.get(l.purchaseOrderId ?? l.poId);
    if (po?.supplierId && suppliers.has(po.supplierId)
      && !['cancelled', 'rejected'].includes(po.status)
      && suppliers.get(po.supplierId).status !== 'blocked') {
      lastSupplier.set(l.productId, { supplierId: po.supplierId, supplierName: suppliers.get(po.supplierId).name, unitCostMinor: l.unitCostMinor ?? l.costMinor ?? null });
    }
  }
  const rows = store.all('products', ctx.tenantId)
    .filter((p: any) => (p.status === 'active' || !p.status) && p.kind !== 'service')
    .map((p: any) => {
      const have = onHand(store, ctx.tenantId, p.id);
      const reorderPoint = p.reorderPoint ?? 0;
      const dailyUse = (issued30.get(p.id) ?? 0) / 30;
      const suggestedQty = roundQty(Math.max(
        p.reorderQty ?? 0,
        reorderPoint > 0 ? reorderPoint * 2 - have : 0,
        dailyUse > 0 ? dailyUse * 30 - have : 0,
        reorderPoint - have,
        0,
      ));
      const last = lastSupplier.get(p.id) ?? { supplierId: null, supplierName: null, unitCostMinor: null };
      const unitCostMinor = last.unitCostMinor ?? p.costMinor ?? 0;
      return {
        productId: p.id, sku: p.sku, name: p.name, category: p.category, baseUom: p.baseUom,
        custom: p.custom ?? {}, onHand: have, reorderPoint, reorderQty: p.reorderQty ?? 0,
        suggestedQty, costMinor: p.costMinor ?? 0, unitCostMinor,
        estCostMinor: Math.round(suggestedQty * unitCostMinor),
        daysCover: dailyUse > 0 ? Math.max(0, Math.floor(have / dailyUse)) : null,
        supplierId: last.supplierId, supplierName: last.supplierName,
      };
    })
    .filter((r) => (r.reorderPoint > 0 && r.onHand <= r.reorderPoint) || r.onHand < 0)
    .sort((a, b) => (a.daysCover ?? 9999) - (b.daysCover ?? 9999) || a.onHand - b.onHand);
  return { rows, totalEstCostMinor: rows.reduce((a, r) => a + r.estCostMinor, 0) };
}

/** Fallback when purchasing.createPo is unavailable: a draft requisition. */
export function createRequisition(store: Store, ctx: Ctx, input: Input = {}): any {
  requireCan(ctx, 'purchasing.requisition', 'create');
  const raw: any[] = Array.isArray(input.lines) ? input.lines : [];
  if (!raw.length) throw err('VALIDATION', 'Select at least one item to reorder', { lines: 'Select an item' });
  const lines = raw.map((l: any) => {
    const p = product(store, ctx, l.productId);
    const qty = roundQty(num(l.qty ?? l.suggestedQty, 'qty', `Quantity for ${p.sku}`));
    if (qty <= 0) throw err('VALIDATION', `Quantity for ${p.sku} must be greater than zero`, { lines: `Quantity for ${p.sku} must be above zero` });
    return {
      productId: p.id, sku: p.sku, name: p.name, baseUom: p.baseUom, qty,
      unitCostMinor: l.unitCostMinor !== undefined && l.unitCostMinor !== null && l.unitCostMinor !== ''
        ? minor(l.unitCostMinor, 'unitCostMinor', 'Unit cost') : p.costMinor ?? 0,
    };
  });
  let supplierId: string | null = null;
  if (str(input.supplierId)) {
    const supplier = store.must('suppliers', str(input.supplierId), ctx.tenantId, 'Supplier');
    if (supplier.status === 'blocked') {
      throw err('VALIDATION', `${supplier.name} is blocked and cannot take new orders`, { supplierId: 'Supplier is blocked' });
    }
    supplierId = supplier.id;
  }
  const requisition = store.insert('requisitions', {
    tenantId: ctx.tenantId, number: nextNumber(store, ctx.tenantId, 'PR'),
    status: 'draft', source: str(input.source) || 'reorder',
    supplierId,
    note: str(input.note) || 'Created from reorder suggestions',
    totalMinor: lines.reduce((a, l) => a + Math.round(l.qty * l.unitCostMinor), 0),
    lines, createdBy: ctx.userId,
  });
  audit(store, ctx, 'requisition.create', 'requisition', requisition.id, null, { ...requisition });
  return requisition;
}

export const actions: Record<string, (store: Store, ctx: Ctx, input: any) => any> = {
  'inventory.upsertProduct': upsertProduct,
  'inventory.createMove': createMove,
  'inventory.createTransfer': createTransfer,
  'inventory.startCount': startCount,
  'inventory.saveCountLines': saveCountLines,
  'inventory.postCount': postCount,
  'inventory.setReorderPoint': setReorderPoint,
  'inventory.getStockLevels': getStockLevels,
  'inventory.getReorderSuggestions': getReorderSuggestions,
  'inventory.createRequisition': createRequisition,
};
export default actions;
