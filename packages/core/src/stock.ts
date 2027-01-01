import { audit } from './audit';
import { err } from './errors';
import { qty as roundQty } from './money';
import { nextNumber } from './numbering';
import type { Store } from './store';
import type { Ctx } from './types';
import { assertValid, isoDate, nonZeroQty, optMinor, optString, positiveQty, reqQty, reqString } from './validate';

/**
 * Stock engine (CONTRACTS.md cross-module API). stockMoves is the ledger
 * of stock and is immutable once done; stockLevels is the maintained
 * balance per product + warehouse (+ lot). Cost method is moving average:
 * each level carries qty, valueMinor and avgCostMinor, and the product's
 * costMinor mirrors the tenant-wide average. Negative stock is blocked
 * unless tenant.settings.allowNegative (also accepts
 * settings.inventory.allowNegative / allow_negative per docs/03 §4).
 */

export interface ReceiveInput {
  productId: string;
  warehouseId?: string;
  qty: number;
  unitCostMinor?: number;
  lotCode?: string;
  sourceType?: string;
  sourceId?: string;
  date?: string;
}
export interface IssueInput {
  productId: string;
  warehouseId?: string;
  qty: number;
  lotCode?: string;
  sourceType?: string;
  sourceId?: string;
  date?: string;
}
export interface TransferInput {
  productId: string;
  fromWarehouseId?: string;
  toWarehouseId?: string;
  /** Aliases accepted for convenience. */
  warehouseId?: string;
  from?: string;
  to?: string;
  qty: number;
  lotCode?: string;
  sourceType?: string;
  sourceId?: string;
  date?: string;
}
export interface AdjustInput {
  productId: string;
  warehouseId?: string;
  deltaQty: number;
  unitCostMinor?: number;
  lotCode?: string;
  sourceType?: string;
  sourceId?: string;
  date?: string;
  reason?: string;
}

const EPS = 1e-9;

function specSettings(store: Store, tenantId: string): Record<string, any> {
  const recs = store.all('moduleSpecs', tenantId)
    .filter((r: any) => (r.module ?? r.moduleKey ?? r.key ?? r.spec?.key) === 'inventory')
    .sort((a: any, b: any) => Number(a.version ?? a.spec?.version ?? 0) - Number(b.version ?? b.spec?.version ?? 0));
  const rec = recs[recs.length - 1];
  return rec?.spec?.settings ?? rec?.settings ?? {};
}

export function allowNegative(store: Store, tenantId: string): boolean {
  // The approved module spec is the live config surface (builder patches
  // /settings/allow_negative there); tenant.settings is the seed mirror.
  // Spec wins when it carries the key, then the canonical nested tenant
  // setting (docs/03: settings.inventory.allow_negative), then top-level.
  const spec = specSettings(store, tenantId);
  if (spec.allow_negative !== undefined) return Boolean(spec.allow_negative);
  if (spec.allowNegative !== undefined) return Boolean(spec.allowNegative);
  const tenant = store.get('tenants', tenantId) ?? store.all('tenants').find((t: any) => t.id === tenantId);
  const s = tenant?.settings ?? {};
  return Boolean(s.inventory?.allow_negative ?? s.inventory?.allowNegative ?? s.allowNegative ?? s.allow_negative);
}

/** Validate the fields every move carries, before any stock is touched. */
function moveMeta(input: { sourceType?: string; sourceId?: string; date?: string; reason?: string }) {
  return {
    sourceType: optString(input.sourceType, 'sourceType') ?? null,
    sourceId: optString(input.sourceId, 'sourceId') ?? null,
    date: input.date === undefined || input.date === null || input.date === '' ? undefined : isoDate(input.date),
    reason: optString(input.reason, 'reason') ?? null,
  };
}

function mustProduct(store: Store, tenantId: string, productId: string): any {
  const id = reqString(productId, 'productId', 'Product');
  return store.must('products', id, tenantId, 'Product');
}

function checkWarehouse(store: Store, tenantId: string, warehouseId?: string): string | null {
  if (!warehouseId) return null;
  store.must('warehouses', warehouseId, tenantId, 'Warehouse');
  return warehouseId;
}

function levelsFor(store: Store, tenantId: string, productId: string, warehouseId?: string | null, lotCode?: string): any[] {
  return store
    .all('stockLevels', tenantId)
    .filter(
      (l: any) =>
        l.productId === productId &&
        (warehouseId === undefined || (l.warehouseId ?? null) === (warehouseId ?? null)) &&
        (lotCode === undefined || (l.lotCode ?? null) === lotCode),
    )
    .sort((a: any, b: any) => String(a.createdAt).localeCompare(String(b.createdAt)));
}

/** On-hand quantity (base UOM, 4dp) for a product, optionally per warehouse. */
export function onHand(store: Store, tenantId: string, productId: string, warehouseId?: string): number {
  return roundQty(levelsFor(store, tenantId, productId, warehouseId).reduce((a, l) => a + (l.qty || 0), 0));
}

/** Like onHand but warehouseId null means only the no-warehouse level. */
function onHandAt(store: Store, tenantId: string, productId: string, warehouseId: string | null): number {
  return roundQty(levelsFor(store, tenantId, productId, warehouseId).reduce((a, l) => a + (l.qty || 0), 0));
}

/** Stock moves are immutable once done; corrections are new moves. */
export function assertMoveMutable(move: any): void {
  if (move && move.status === 'done') {
    throw err('CONFLICT', `Stock move ${move.number ?? move.id} is done and cannot be changed. Post a correcting move instead.`);
  }
}
export const assertStockMoveMutable = assertMoveMutable;

function levelValue(level: any): number {
  if (typeof level.valueMinor === 'number') return Math.round(level.valueMinor);
  const avg = level.avgCostMinor ?? level.costMinor ?? 0;
  return Math.round((level.qty || 0) * avg);
}

function syncLevel(level: any): void {
  level.qty = roundQty(level.qty || 0);
  level.valueMinor = Math.round(level.valueMinor ?? levelValue(level));
  if (level.qty > EPS) level.avgCostMinor = Math.round(level.valueMinor / level.qty);
  // At zero/negative qty keep the last average so the next issue/receipt
  // still has a sensible cost basis.
  level.costMinor = level.avgCostMinor ?? 0;
  level.updatedAt = new Date().toISOString();
}

/** Product costMinor = tenant-wide moving average across all its levels. */
function syncProductCost(store: Store, tenantId: string, product: any): void {
  const levels = levelsFor(store, tenantId, product.id);
  const totalQty = levels.reduce((a, l) => a + (l.qty || 0), 0);
  const totalValue = levels.reduce((a, l) => a + levelValue(l), 0);
  if (totalQty > EPS) product.costMinor = Math.round(totalValue / totalQty);
  product.updatedAt = new Date().toISOString();
}

function ensureLot(store: Store, ctx: Ctx, product: any, warehouseId: string | null, lotCode?: string): any | null {
  if (!lotCode) return null;
  let lot = store
    .all('lots', ctx.tenantId)
    .find((l: any) => l.productId === product.id && l.code === lotCode);
  if (!lot) {
    lot = store.insert('lots', {
      tenantId: ctx.tenantId,
      productId: product.id,
      code: lotCode,
      warehouseId,
      status: 'active',
      createdBy: ctx.userId,
    });
  }
  return lot;
}

function getOrCreateLevel(
  store: Store,
  ctx: Ctx,
  product: any,
  warehouseId: string | null,
  lot: any | null,
  lotCode?: string,
): any {
  const existing = levelsFor(store, ctx.tenantId, product.id, warehouseId, lotCode ?? undefined).find(
    (l: any) => (l.lotCode ?? null) === (lotCode ?? null),
  );
  if (existing) {
    if (typeof existing.valueMinor !== 'number') existing.valueMinor = levelValue(existing);
    if (typeof existing.avgCostMinor !== 'number') existing.avgCostMinor = existing.costMinor ?? product.costMinor ?? 0;
    return existing;
  }
  return store.insert('stockLevels', {
    tenantId: ctx.tenantId,
    productId: product.id,
    warehouseId,
    lotId: lot?.id ?? null,
    lotCode: lotCode ?? null,
    qty: 0,
    avgCostMinor: product.costMinor ?? 0,
    costMinor: product.costMinor ?? 0,
    valueMinor: 0,
    createdBy: ctx.userId,
  });
}

function recordMove(store: Store, ctx: Ctx, fields: Record<string, any>): any {
  const { date, ...rest } = fields;
  const move = store.insert('stockMoves', {
    tenantId: ctx.tenantId,
    number: nextNumber(store, ctx.tenantId, 'MV'),
    status: 'done',
    createdBy: ctx.userId,
    ...rest,
    date: date ?? new Date().toISOString().slice(0, 10),
  });
  audit(store, ctx, `stockMove.${fields.type}`, 'stockMove', move.id, null, { ...move });
  return move;
}

function insufficient(product: any, wanted: number, available: number): never {
  throw err(
    'INSUFFICIENT_STOCK',
    `Not enough stock of ${product.sku ?? product.name}: need ${wanted} ${product.baseUom ?? ''}, have ${roundQty(available)}`.trim(),
    { qty: `Only ${roundQty(available)} on hand` },
  );
}

/**
 * Deduct `qty` from levels (FIFO across lots when no lotCode is given),
 * returning the total cost in minor units. Caller must have already
 * checked availability unless negative stock is allowed; with
 * allowNegative the shortfall is taken from the first/created level at
 * its current average (or the product cost).
 */
function deduct(
  store: Store,
  ctx: Ctx,
  product: any,
  warehouseId: string | null,
  qty: number,
  lotCode?: string,
): { costMinor: number; avgCostMinor: number; chunks: { level: any; qty: number; costMinor: number }[] } {
  let remaining = qty;
  let costMinor = 0;
  const chunks: { level: any; qty: number; costMinor: number }[] = [];
  const levels = levelsFor(store, ctx.tenantId, product.id, warehouseId, lotCode);
  for (const level of levels) {
    if (remaining <= EPS) break;
    const available = level.qty || 0;
    if (available <= EPS) continue;
    const take = Math.min(available, remaining);
    if (typeof level.valueMinor !== 'number') level.valueMinor = levelValue(level);
    // Taking the whole level takes its whole value, leaving no residue.
    const chunkCost = take >= available - EPS ? level.valueMinor : Math.round(take * (level.avgCostMinor ?? level.costMinor ?? 0));
    level.qty = roundQty(available - take);
    level.valueMinor -= chunkCost;
    syncLevel(level);
    costMinor += chunkCost;
    remaining = roundQty(remaining - take);
    chunks.push({ level, qty: take, costMinor: chunkCost });
  }
  if (remaining > EPS) {
    // Only reachable when allowNegative: caller checked otherwise.
    const lot = ensureLot(store, ctx, product, warehouseId, lotCode);
    const level = getOrCreateLevel(store, ctx, product, warehouseId, lot, lotCode);
    const avg = level.avgCostMinor ?? product.costMinor ?? 0;
    const chunkCost = Math.round(remaining * avg);
    level.qty = roundQty((level.qty || 0) - remaining);
    level.valueMinor = (level.valueMinor ?? levelValue(level)) - chunkCost;
    if (!level.avgCostMinor) level.avgCostMinor = avg;
    syncLevel(level);
    costMinor += chunkCost;
    chunks.push({ level, qty: remaining, costMinor: chunkCost });
    remaining = 0;
  }
  return { costMinor, avgCostMinor: qty > 0 ? Math.round(costMinor / qty) : product.costMinor ?? 0, chunks };
}

function addToLevel(level: any, qty: number, valueMinor: number): void {
  if (typeof level.valueMinor !== 'number') level.valueMinor = levelValue(level);
  level.qty = roundQty((level.qty || 0) + qty);
  level.valueMinor += valueMinor;
  syncLevel(level);
}

/** Receive stock in at a unit cost; updates moving-average cost. Returns the move. */
export function receiveStock(store: Store, ctx: Ctx, input: ReceiveInput): any {
  const product = mustProduct(store, ctx.tenantId, input?.productId);
  const warehouseId = checkWarehouse(store, ctx.tenantId, optString(input.warehouseId, 'warehouseId'));
  const qty = positiveQty(input.qty);
  const unitCostMinor = optMinor(input.unitCostMinor, 'unitCostMinor', 'Unit cost', product.costMinor ?? 0);
  const lotCode = optString(input.lotCode, 'lotCode');
  const meta = moveMeta(input);
  const valueMinor = Math.round(qty * unitCostMinor);
  if (!Number.isSafeInteger(valueMinor)) {
    throw err('VALIDATION', 'Receipt value is too large to record exactly', { qty: 'Quantity or unit cost is too large' });
  }
  const lot = ensureLot(store, ctx, product, warehouseId, lotCode);
  const level = getOrCreateLevel(store, ctx, product, warehouseId, lot, lotCode);
  addToLevel(level, qty, valueMinor);
  syncProductCost(store, ctx.tenantId, product);
  const move = recordMove(store, ctx, {
    type: 'receive',
    direction: 'in',
    productId: product.id,
    warehouseId,
    fromWarehouseId: null,
    toWarehouseId: warehouseId,
    lotId: lot?.id ?? null,
    lotCode: lotCode ?? null,
    qty,
    qtyBase: qty,
    unitCostMinor,
    avgCostMinor: level.avgCostMinor,
    costMinor: valueMinor,
    valueMinor,
    balanceAfter: onHandAt(store, ctx.tenantId, product.id, warehouseId),
    sourceType: meta.sourceType,
    sourceId: meta.sourceId,
    date: meta.date,
  });
  return { ...move, onHand: move.balanceAfter, level: { ...level } };
}

/**
 * Issue stock out at moving-average cost. Returns the move plus
 * {costMinor, avgCostMinor, onHand}. Throws INSUFFICIENT_STOCK unless
 * the tenant allows negative stock. Validates before mutating.
 */
export function issueStock(store: Store, ctx: Ctx, input: IssueInput): any {
  const product = mustProduct(store, ctx.tenantId, input?.productId);
  const warehouseId = checkWarehouse(store, ctx.tenantId, optString(input.warehouseId, 'warehouseId'));
  const qty = positiveQty(input.qty);
  const lotCode = optString(input.lotCode, 'lotCode');
  const meta = moveMeta(input);
  const available = roundQty(
    levelsFor(store, ctx.tenantId, product.id, warehouseId, lotCode).reduce((a, l) => a + (l.qty || 0), 0),
  );
  if (qty > available + EPS && !allowNegative(store, ctx.tenantId)) insufficient(product, qty, available);
  const { costMinor, avgCostMinor } = deduct(store, ctx, product, warehouseId, qty, lotCode);
  syncProductCost(store, ctx.tenantId, product);
  const move = recordMove(store, ctx, {
    type: 'issue',
    direction: 'out',
    productId: product.id,
    warehouseId,
    fromWarehouseId: warehouseId,
    toWarehouseId: null,
    lotCode: lotCode ?? null,
    qty: -qty,
    qtyBase: -qty,
    unitCostMinor: avgCostMinor,
    avgCostMinor,
    costMinor,
    valueMinor: -costMinor,
    balanceAfter: onHandAt(store, ctx.tenantId, product.id, warehouseId),
    sourceType: meta.sourceType,
    sourceId: meta.sourceId,
    date: meta.date,
  });
  return { ...move, costMinor, avgCostMinor, onHand: move.balanceAfter };
}

/** Move stock between warehouses at the source average cost. One move record. */
export function transferStock(store: Store, ctx: Ctx, input: TransferInput): any {
  const product = mustProduct(store, ctx.tenantId, input?.productId);
  const fromWarehouseId = checkWarehouse(
    store,
    ctx.tenantId,
    optString(input.fromWarehouseId ?? input.from ?? input.warehouseId, 'fromWarehouseId', 'From warehouse'),
  );
  const toWarehouseId = checkWarehouse(store, ctx.tenantId, optString(input.toWarehouseId ?? input.to, 'toWarehouseId', 'To warehouse'));
  assertValid(fromWarehouseId, 'From warehouse is required', { fromWarehouseId: 'From warehouse is required' });
  assertValid(toWarehouseId, 'To warehouse is required', { toWarehouseId: 'To warehouse is required' });
  if (fromWarehouseId === toWarehouseId) {
    throw err('VALIDATION', 'From and to warehouses must be different', { toWarehouseId: 'Choose a different warehouse' });
  }
  const qty = positiveQty(input.qty);
  const lotCode = optString(input.lotCode, 'lotCode');
  const meta = moveMeta(input);
  const available = roundQty(
    levelsFor(store, ctx.tenantId, product.id, fromWarehouseId, lotCode).reduce((a, l) => a + (l.qty || 0), 0),
  );
  if (qty > available + EPS && !allowNegative(store, ctx.tenantId)) insufficient(product, qty, available);
  const { costMinor, avgCostMinor, chunks } = deduct(store, ctx, product, fromWarehouseId, qty, lotCode);
  // Preserve lot identity/cost chunks at the destination.
  for (const chunk of chunks) {
    const chunkLotCode = chunk.level.lotCode ?? lotCode;
    const lot = ensureLot(store, ctx, product, toWarehouseId, chunkLotCode ?? undefined);
    const dest = getOrCreateLevel(store, ctx, product, toWarehouseId, lot, chunkLotCode ?? undefined);
    addToLevel(dest, chunk.qty, chunk.costMinor);
  }
  syncProductCost(store, ctx.tenantId, product);
  const move = recordMove(store, ctx, {
    type: 'transfer',
    direction: 'transfer',
    productId: product.id,
    warehouseId: toWarehouseId,
    fromWarehouseId,
    toWarehouseId,
    lotCode: lotCode ?? null,
    qty,
    qtyBase: qty,
    unitCostMinor: avgCostMinor,
    avgCostMinor,
    costMinor,
    valueMinor: costMinor,
    balanceAfter: onHand(store, ctx.tenantId, product.id, toWarehouseId ?? undefined),
    sourceType: meta.sourceType,
    sourceId: meta.sourceId,
    date: meta.date,
  });
  return {
    ...move,
    costMinor,
    avgCostMinor,
    onHandFrom: onHandAt(store, ctx.tenantId, product.id, fromWarehouseId),
    onHandTo: move.balanceAfter,
  };
}

/**
 * Adjust on-hand by a signed delta (stock count variance etc.).
 * Positive delta is valued at unitCostMinor (default current average);
 * negative delta is costed at the current average and respects the
 * negative-stock rule. Returns the move plus {costMinor, avgCostMinor, onHand}.
 */
export function adjustStock(store: Store, ctx: Ctx, input: AdjustInput): any {
  const product = mustProduct(store, ctx.tenantId, input?.productId);
  const warehouseId = checkWarehouse(store, ctx.tenantId, optString(input.warehouseId, 'warehouseId'));
  const deltaQty = nonZeroQty(input.deltaQty, 'deltaQty', 'Adjustment quantity');
  const lotCode = optString(input.lotCode, 'lotCode');
  const meta = moveMeta(input);
  // Validate an explicit unit cost before creating any lot/level rows.
  const explicitUnitCost = input.unitCostMinor === undefined || input.unitCostMinor === null || (input.unitCostMinor as any) === ''
    ? undefined
    : optMinor(input.unitCostMinor, 'unitCostMinor', 'Unit cost');
  let costMinor: number;
  let avgCostMinor: number;
  if (deltaQty > 0) {
    const lot = ensureLot(store, ctx, product, warehouseId, lotCode);
    const level = getOrCreateLevel(store, ctx, product, warehouseId, lot, lotCode);
    const unitCostMinor = explicitUnitCost ?? (level.avgCostMinor || product.costMinor || 0);
    costMinor = Math.round(deltaQty * unitCostMinor);
    if (!Number.isSafeInteger(costMinor)) {
      throw err('VALIDATION', 'Adjustment value is too large to record exactly', { deltaQty: 'Quantity or unit cost is too large' });
    }
    addToLevel(level, deltaQty, costMinor);
    avgCostMinor = level.avgCostMinor;
  } else {
    const qty = -deltaQty;
    const available = roundQty(
      levelsFor(store, ctx.tenantId, product.id, warehouseId, lotCode).reduce((a, l) => a + (l.qty || 0), 0),
    );
    if (qty > available + EPS && !allowNegative(store, ctx.tenantId)) insufficient(product, qty, available);
    ({ costMinor, avgCostMinor } = deduct(store, ctx, product, warehouseId, qty, lotCode));
  }
  syncProductCost(store, ctx.tenantId, product);
  const move = recordMove(store, ctx, {
    type: 'adjust',
    direction: deltaQty > 0 ? 'in' : 'out',
    productId: product.id,
    warehouseId,
    fromWarehouseId: deltaQty > 0 ? null : warehouseId,
    toWarehouseId: deltaQty > 0 ? warehouseId : null,
    lotCode: lotCode ?? null,
    qty: deltaQty,
    qtyBase: deltaQty,
    unitCostMinor: avgCostMinor,
    avgCostMinor,
    costMinor,
    valueMinor: deltaQty > 0 ? costMinor : -costMinor,
    reason: meta.reason,
    balanceAfter: onHandAt(store, ctx.tenantId, product.id, warehouseId),
    sourceType: meta.sourceType,
    sourceId: meta.sourceId,
    date: meta.date,
  });
  return { ...move, costMinor, avgCostMinor, onHand: move.balanceAfter };
}

/**
 * Convert a quantity in `fromUom` to the product's base UOM.
 * Data first: product.uomConversions [{uom, factor}] (1 fromUom = factor
 * base units, e.g. bale = 170 kg), then tenant/global uoms records
 * ({code|uom, factor, productId?}). Falls back to the documented global
 * bale = 170 kg when the base UOM is kg and no conversion is configured.
 */
export function convertQty(store: Store, tenantId: string, productId: string, qty: number, fromUom: string): number {
  const product = mustProduct(store, tenantId, productId);
  const amount = reqQty(qty);
  if (amount < 0) throw err('VALIDATION', 'Quantity must be zero or more', { qty: 'Quantity must be zero or more' });
  const from = reqString(fromUom, 'fromUom', 'Unit').toLowerCase();
  const base = String(product.baseUom ?? '').toLowerCase();
  if (amount === 0) return 0;
  if (!base) {
    throw err('VALIDATION', `${product.sku ?? product.name} has no base unit set`, { fromUom: 'Product has no base unit' });
  }
  // Units are user-entered: "bales"/"kgs" must match bale/kg config.
  const unitEq = (a: string, b: string): boolean => {
    if (a === b) return true;
    const singular = (u: string) => (u.length > 2 && u.endsWith('s') ? u.slice(0, -1) : u);
    return singular(a) === singular(b);
  };
  if (unitEq(from, base)) return amount;
  const factorOf = (c: any): number => {
    const f = typeof c?.factor === 'string' ? Number(c.factor) : c?.factor;
    return typeof f === 'number' && Number.isFinite(f) && f > 0 ? f : 0;
  };

  const conversions: any[] = Array.isArray(product.uomConversions) ? product.uomConversions : [];
  for (const c of conversions) {
    const code = String(c.uom ?? c.code ?? c.fromUom ?? '').toLowerCase();
    const to = c.toUom ? String(c.toUom).toLowerCase() : base;
    if (unitEq(code, from) && unitEq(to, base) && factorOf(c)) return roundQty(amount * factorOf(c));
  }
  // Tenant/global uoms records; product-scoped rows win over global ones.
  const uomRows = store
    .all('uoms')
    .filter((u: any) => !u.tenantId || u.tenantId === tenantId)
    .sort((a: any, b: any) => Number(b.productId === product.id) - Number(a.productId === product.id));
  for (const u of uomRows) {
    const code = String(u.code ?? u.uom ?? u.fromUom ?? u.name ?? '').toLowerCase();
    const to = u.toUom ?? u.baseUom ?? u.base ? String(u.toUom ?? u.baseUom ?? u.base).toLowerCase() : base;
    const scoped = !u.productId || u.productId === product.id;
    if (scoped && unitEq(code, from) && unitEq(to, base) && factorOf(u)) return roundQty(amount * factorOf(u));
  }
  // Module-spec UoMs (settings.uoms [{name, base, factor}], bale_kg) and
  // tenant bale weight, before the documented bale = 170 kg fallback.
  const spec = specSettings(store, tenantId);
  const specUoms: any[] = Array.isArray(spec.uoms) ? spec.uoms : [];
  for (const u of specUoms) {
    const code = String(u.name ?? u.code ?? u.uom ?? '').toLowerCase();
    const to = u.base ?? u.toUom ?? u.baseUom ? String(u.base ?? u.toUom ?? u.baseUom).toLowerCase() : base;
    if (unitEq(code, from) && unitEq(to, base) && factorOf(u)) return roundQty(amount * factorOf(u));
  }
  if (unitEq(from, 'bale') && unitEq(base, 'kg')) {
    const tenant = store.all('tenants').find((t: any) => t.id === tenantId);
    const baleKg = Number(
      tenant?.settings?.inventory?.baleKg ?? tenant?.settings?.inventory?.bale_kg ??
      spec.bale_kg ?? spec.baleKg ?? 170,
    );
    return roundQty(amount * (Number.isFinite(baleKg) && baleKg > 0 ? baleKg : 170));
  }
  throw err('VALIDATION', `No conversion from ${fromUom} to ${product.baseUom} for ${product.sku ?? product.name}`, {
    fromUom: `No conversion from ${fromUom} to ${product.baseUom}`,
  });
}
