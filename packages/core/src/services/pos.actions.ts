// POS (docs/01 §8.5, POS_01..POS_07): register orders, shifts, refunds,
// day-end posting. Money is integer minor units; tax on products is a
// percent (18) or fraction (0.18) included in the sale price, recorded on
// the order as taxMinor. Stock moves through stock.ts, journals through
// posting.ts — neither is reimplemented here.
import { audit } from '../audit';
import { err } from '../errors';
import { qty as roundQty } from '../money';
import { nextNumber } from '../numbering';
import { requireCan } from '../permissions';
import { postEntry } from '../posting';
import { issueStock, receiveStock } from '../stock';
import { uid, type Store } from '../store';
import type { Ctx } from '../types';
import { assertValid, isoDate, oneOf, optMinor, optString, positiveQty, reqArray, todayIso } from '../validate';

export const POS_METHODS = ['cash', 'card', 'bank', 'wallet'] as const;
export type PosMethod = (typeof POS_METHODS)[number];

const linesOf = (store: Store, tenantId: string, orderId: string) =>
  store.find('posOrderLines', tenantId, (l: any) => l.posOrderId === orderId);
const paymentsOf = (store: Store, tenantId: string, orderId: string) =>
  store.find('posPayments', tenantId, (p: any) => p.posOrderId === orderId);
const withDetail = (store: Store, tenantId: string, order: any) => ({
  ...order,
  lines: linesOf(store, tenantId, order.id),
  payments: paymentsOf(store, tenantId, order.id),
});

/** Net cash that should be in a shift's drawer: float + cash sales - cash refunds. */
export function expectedCashMinor(store: Store, tenantId: string, shift: any): number {
  let cash = Math.round(shift.openingFloatMinor || 0);
  for (const p of store.all('posPayments', tenantId)) {
    if (p.shiftId !== shift.id || p.method !== 'cash') continue;
    cash += p.kind === 'refund' ? -Math.round(p.amountMinor || 0) : Math.round(p.amountMinor || 0);
  }
  return cash;
}

/** Tenant default warehouse (isDefault, active first) — never just row [0]. */
function defaultWarehouse(store: Store, tenantId: string): any | null {
  const rows = store.all('warehouses', tenantId).filter((w: any) => w.status !== 'inactive' && w.status !== 'archived');
  return rows.find((w: any) => w.isDefault) ?? rows[0] ?? null;
}

/**
 * The register owns the selling warehouse (seeded: Lahore shop register ->
 * Shop warehouse, while warehouses[0] is the Mill). Caller-supplied
 * warehouseId never diverts a shift/sale/refund away from it; the shift's
 * stamped warehouse and the tenant default are only fallbacks for registers
 * with no warehouse of their own.
 */
function registerWarehouseId(store: Store, tenantId: string, register: any, shift?: any): string | undefined {
  return register?.warehouseId ?? shift?.warehouseId ?? defaultWarehouse(store, tenantId)?.id ?? undefined;
}

function resolveRegister(store: Store, ctx: Ctx, registerId?: string): any {
  if (registerId) return store.must('registers', registerId, ctx.tenantId, 'Register');
  const existing = store
    .all('registers', ctx.tenantId)
    .find((r: any) => r.status !== 'inactive' && r.status !== 'archived');
  if (existing) return existing;
  const register = store.insert('registers', {
    tenantId: ctx.tenantId,
    name: 'Register 1',
    locationId: ctx.locationIds?.[0] ?? null,
    warehouseId: defaultWarehouse(store, ctx.tenantId)?.id ?? null,
    status: 'active',
    createdBy: ctx.userId,
  });
  audit(store, ctx, 'pos.register.create', 'register', register.id, null, { ...register });
  return register;
}

export function openShift(store: Store, ctx: Ctx, input: any = {}): any {
  requireCan(ctx, 'pos', 'create');
  const register = resolveRegister(store, ctx, optString(input.registerId, 'registerId'));
  assertValid(register.status !== 'inactive' && register.status !== 'archived', `${register.name} is inactive`, {
    registerId: 'Register is inactive',
  });
  const openingFloatMinor = optMinor(
    input.openingFloatMinor ?? input.floatMinor ?? input.openingFloat,
    'openingFloatMinor',
    'Opening float',
  );
  const already = store
    .all('shifts', ctx.tenantId)
    .find((s: any) => s.registerId === register.id && s.status === 'open');
  // One open shift per register: hand the existing shift back, but say so —
  // the requested float was NOT added to the drawer.
  if (already) {
    return {
      ...already,
      register,
      alreadyOpen: true,
      floatIgnoredMinor: openingFloatMinor !== (already.openingFloatMinor || 0) ? openingFloatMinor : 0,
    };
  }
  const shift = store.insert('shifts', {
    tenantId: ctx.tenantId,
    registerId: register.id,
    registerName: register.name,
    locationId: register.locationId ?? optString(input.locationId, 'locationId') ?? null,
    warehouseId: registerWarehouseId(store, ctx.tenantId, register) ?? null,
    openedBy: ctx.userId,
    openedByName: ctx.userName ?? '',
    openedAt: new Date().toISOString(),
    date: todayIso(),
    openingFloatMinor,
    status: 'open',
    closedAt: null,
    countedCashMinor: null,
    expectedCashMinor: null,
    varianceMinor: null,
    createdBy: ctx.userId,
  });
  audit(store, ctx, 'pos.shift.open', 'shift', shift.id, null, { ...shift });
  return { ...shift, register };
}

function taxRateOf(product: any): number {
  const r = Number(product.taxRate ?? 0);
  if (!Number.isFinite(r) || r <= 0) return 0;
  return r > 1 ? r / 100 : r;
}

export function createPosOrder(store: Store, ctx: Ctx, input: any = {}): any {
  requireCan(ctx, 'pos', 'create');
  const clientUuid = optString(input.clientUuid, 'clientUuid');
  // Offline sync is idempotent: a retried queue entry returns the first order.
  if (clientUuid) {
    const existing = store.all('posOrders', ctx.tenantId).find((o: any) => o.clientUuid === clientUuid);
    if (existing) return { ...withDetail(store, ctx.tenantId, existing), idempotent: true };
  }

  const shift = input.shiftId
    ? store.must('shifts', String(input.shiftId), ctx.tenantId, 'Shift')
    : store
        .all('shifts', ctx.tenantId)
        .filter((s: any) => s.status === 'open')
        .sort((a: any, b: any) => String(b.openedAt).localeCompare(String(a.openedAt)))[0];
  assertValid(shift, 'Open a shift before taking payment', { shiftId: 'Open a shift first' });
  // Offline queue: a sale rung up before the shift closed may sync after
  // close, stamped with its original soldAt. Anything timestamped after
  // close (or with no timestamp) is still refused on a closed shift.
  const soldAtRaw = optString(input.soldAt ?? input.queuedAt, 'soldAt', 'Sale time');
  const soldAtMs = soldAtRaw ? Date.parse(soldAtRaw) : NaN;
  assertValid(!soldAtRaw || Number.isFinite(soldAtMs), 'Sale time is invalid', { soldAt: 'Sale time is invalid' });
  assertValid(
    !soldAtRaw || soldAtMs <= Date.now() + 5 * 60_000,
    'Sale time is in the future',
    { soldAt: 'Sale time is in the future' },
  );
  const queuedBeforeClose =
    shift.status === 'closed' &&
    !!clientUuid &&
    !!soldAtRaw &&
    !!shift.closedAt &&
    soldAtMs <= Date.parse(shift.closedAt);
  assertValid(shift.status === 'open' || queuedBeforeClose, `Shift is ${shift.status}; open a new shift to sell`, {
    shiftId: 'Shift is not open',
  });

  const customerId = optString(input.customerId, 'customerId') ?? null;
  const customer = customerId ? store.must('customers', customerId, ctx.tenantId, 'Customer') : null;
  const register = shift.registerId ? store.get('registers', shift.registerId, ctx.tenantId) : null;
  const warehouseId = registerWarehouseId(store, ctx.tenantId, register, shift);

  const rawLines = reqArray<any>(input.lines, 'lines', 'Cart lines');
  const prepared = rawLines.map((raw, i) => {
    assertValid(raw && typeof raw === 'object', `Line ${i + 1} is invalid`, { lines: `Line ${i + 1} is invalid` });
    const product = store.must('products', String(raw.productId ?? ''), ctx.tenantId, 'Product');
    assertValid(product.status !== 'inactive' && product.status !== 'archived', `${product.name} is not for sale`, {
      lines: `${product.name} is not for sale`,
    });
    const qty = positiveQty(raw.qty, 'qty', `Quantity for ${product.name}`);
    const unitPriceMinor = optMinor(
      raw.unitPriceMinor ?? raw.priceMinor,
      'unitPriceMinor',
      `Price for ${product.name}`,
      Math.round(product.salePriceMinor || 0),
    );
    const lineDiscountMinor = Math.min(
      optMinor(raw.discountMinor, 'discountMinor', 'Line discount'),
      Math.round(qty * unitPriceMinor),
    );
    const grossMinor = Math.round(qty * unitPriceMinor);
    const netMinor = grossMinor - lineDiscountMinor;
    const rate = taxRateOf(product);
    // Sale price includes tax (POS_01 "Sales tax 18% (included)").
    const taxMinor = rate > 0 ? Math.round((netMinor * rate) / (1 + rate)) : 0;
    return { product, qty, unitPriceMinor, grossMinor, discountMinor: lineDiscountMinor, netMinor, taxMinor };
  });

  const subtotalMinor = prepared.reduce((a, l) => a + l.grossMinor, 0);
  const lineDiscountMinor = prepared.reduce((a, l) => a + l.discountMinor, 0);
  const orderDiscountMinor = Math.min(
    optMinor(input.discountMinor, 'discountMinor', 'Discount'),
    subtotalMinor - lineDiscountMinor,
  );
  const totalMinor = subtotalMinor - lineDiscountMinor - orderDiscountMinor;
  assertValid(totalMinor >= 0, 'Discount cannot exceed the sale total', { discountMinor: 'Discount too large' });
  const discountRatio = subtotalMinor - lineDiscountMinor > 0 ? totalMinor / (subtotalMinor - lineDiscountMinor) : 0;
  const taxMinor = Math.round(prepared.reduce((a, l) => a + l.taxMinor, 0) * discountRatio);

  // Zero-total (100% discount) sales legitimately carry no payments.
  const rawPayments = reqArray<any>(input.payments ?? [], 'payments', 'Payments', 0);
  const payments = rawPayments.map((raw, i) => {
    assertValid(raw && typeof raw === 'object', `Payment ${i + 1} is invalid`, { payments: 'Invalid payment' });
    return {
      method: oneOf<PosMethod>(raw.method, POS_METHODS, 'method', 'Payment method'),
      tenderedMinor: optMinor(raw.amountMinor, 'amountMinor', 'Payment amount'),
      ref: optString(raw.ref, 'ref') ?? null,
    };
  }).filter((p) => p.tenderedMinor > 0);
  assertValid(payments.length > 0 || totalMinor === 0, 'Add a payment before completing the sale', {
    payments: 'Payment is required',
  });
  const tenderedMinor = payments.reduce((a, p) => a + p.tenderedMinor, 0);
  assertValid(tenderedMinor >= totalMinor, 'Payments do not cover the sale total', {
    payments: 'Payments are less than the total',
  });
  const changeMinor = tenderedMinor - totalMinor;
  // Change comes out of the pooled cash tendered (several small cash rows
  // can fund it together); card/bank/wallet may never exceed the total.
  const nonCashMinor = payments.filter((p) => p.method !== 'cash').reduce((a, p) => a + p.tenderedMinor, 0);
  assertValid(nonCashMinor <= totalMinor, 'Change can only come from a cash payment', {
    payments: 'Card/bank payments cannot exceed the total',
  });
  // Record applied amounts (cash net of change) so drawer/day-end maths is exact.
  let changeLeft = changeMinor;
  const applied = payments.map((p) => {
    let amountMinor = p.tenderedMinor;
    if (p.method === 'cash' && changeLeft > 0) {
      const take = Math.min(changeLeft, amountMinor);
      amountMinor -= take;
      changeLeft -= take;
    }
    return { ...p, amountMinor };
  }).filter((p) => p.amountMinor > 0);

  // Issue stock first; compensate earlier lines if a later line is short.
  const orderId = uid();
  const issued: { line: (typeof prepared)[number]; costMinor: number; avgCostMinor: number }[] = [];
  try {
    for (const line of prepared) {
      const move = issueStock(store, ctx, {
        productId: line.product.id,
        warehouseId,
        qty: line.qty,
        sourceType: 'posOrder',
        sourceId: orderId,
      });
      issued.push({ line, costMinor: Math.round(move.costMinor || 0), avgCostMinor: Math.round(move.avgCostMinor || 0) });
    }
  } catch (e) {
    for (const done of issued.reverse()) {
      try {
        receiveStock(store, ctx, {
          productId: done.line.product.id,
          warehouseId,
          qty: done.line.qty,
          unitCostMinor: done.avgCostMinor,
          sourceType: 'posOrderRollback',
          sourceId: orderId,
        });
      } catch { /* original error wins */ }
    }
    throw e;
  }
  const cogsMinor = issued.reduce((a, x) => a + x.costMinor, 0);
  // A queued offline sale belongs to the day it was rung up, not sync day.
  const date = input.date ? isoDate(input.date) : soldAtRaw ? isoDate(soldAtRaw) : todayIso();

  const order = store.insert('posOrders', {
    id: orderId,
    tenantId: ctx.tenantId,
    number: nextNumber(store, ctx.tenantId, 'POS'),
    shiftId: shift.id,
    registerId: shift.registerId ?? null,
    warehouseId: warehouseId ?? null,
    customerId,
    customerName: customer?.name ?? 'Walk-in customer',
    cashierId: ctx.userId,
    cashierName: ctx.userName ?? '',
    date,
    soldAt: soldAtRaw ? new Date(soldAtMs).toISOString() : null,
    status: 'paid',
    clientUuid: clientUuid ?? null,
    itemCount: roundQty(prepared.reduce((a, l) => a + l.qty, 0)),
    subtotalMinor,
    discountMinor: lineDiscountMinor + orderDiscountMinor,
    taxMinor,
    totalMinor,
    cogsMinor,
    tenderedMinor,
    changeMinor,
    fbrInvoiceNumber: null,
    refundedAt: null,
    createdBy: ctx.userId,
  });
  const savedLines = issued.map(({ line, costMinor, avgCostMinor }) =>
    store.insert('posOrderLines', {
      tenantId: ctx.tenantId,
      posOrderId: order.id,
      productId: line.product.id,
      sku: line.product.sku ?? '',
      name: line.product.name,
      qty: line.qty,
      unitPriceMinor: line.unitPriceMinor,
      discountMinor: line.discountMinor,
      taxMinor: line.taxMinor,
      totalMinor: line.netMinor,
      costMinor,
      avgCostMinor,
      createdBy: ctx.userId,
    }),
  );
  const savedPayments = applied.map((p) =>
    store.insert('posPayments', {
      tenantId: ctx.tenantId,
      posOrderId: order.id,
      shiftId: shift.id,
      date,
      method: p.method,
      kind: 'sale',
      amountMinor: p.amountMinor,
      tenderedMinor: p.tenderedMinor,
      ref: p.ref,
      dayEndPostingId: null,
      createdBy: ctx.userId,
    }),
  );
  audit(store, ctx, 'pos.order.create', 'posOrder', order.id, null, { ...order });
  return { ...order, lines: savedLines, payments: savedPayments };
}

export function refundPosOrder(store: Store, ctx: Ctx, input: any = {}): any {
  requireCan(ctx, 'pos', 'edit');
  const orderId = String(input.posOrderId ?? input.orderId ?? input.id ?? '');
  const order = store.must('posOrders', orderId, ctx.tenantId, 'POS order');
  assertValid(order.status !== 'refunded', `${order.number} has already been refunded`, {
    posOrderId: 'Already refunded',
  });
  assertValid(order.status === 'paid', `Only a paid order can be refunded; ${order.number} is ${order.status}`, {
    posOrderId: 'Order is not paid',
  });
  const reason = optString(input.reason, 'reason') ?? '';
  const before = { ...order };
  const date = input.date ? isoDate(input.date) : todayIso();
  const orderLines = linesOf(store, ctx.tenantId, order.id);
  // Validate every line before restocking any: a mid-loop failure would
  // leave the order paid with part of the stock already back, and a retry
  // would receive those lines twice.
  const lineProducts = orderLines.map((line: any) => store.must('products', line.productId, ctx.tenantId, 'Product'));
  const register = order.registerId ? store.get('registers', order.registerId, ctx.tenantId) : null;
  const orderShift = order.shiftId ? store.get('shifts', order.shiftId, ctx.tenantId) : null;
  // Seeded/legacy orders carry no warehouseId: stock returns to the
  // register's warehouse (where it was sold from), not a null warehouse.
  const warehouseId = order.warehouseId ?? registerWarehouseId(store, ctx.tenantId, register, orderShift);

  orderLines.forEach((line: any, i: number) => {
    receiveStock(store, ctx, {
      productId: line.productId,
      warehouseId,
      qty: line.qty,
      unitCostMinor: Math.round(
        line.avgCostMinor || (line.qty && line.costMinor ? line.costMinor / line.qty : 0) || lineProducts[i].costMinor || 0,
      ),
      sourceType: 'posRefund',
      sourceId: order.id,
    });
  });
  // Cash leaves the drawer that is open now. Attributing a refund to an
  // already-closed shift would move its expected cash after variance was
  // recorded; with no open shift on the register the refund is drawer-less
  // (shiftId null) and still nets into day-end by date.
  const drawerShift =
    orderShift?.status === 'open'
      ? orderShift
      : store
          .all('shifts', ctx.tenantId)
          .filter((s: any) => s.status === 'open' && s.registerId === order.registerId)
          .sort((a: any, b: any) => String(b.openedAt).localeCompare(String(a.openedAt)))[0] ?? null;
  // Mirror the original payments as refund payments (dated today, so a
  // refund after day-end nets into the next day-end instead of rewriting it).
  const refundPayments = paymentsOf(store, ctx.tenantId, order.id)
    .filter((p: any) => p.kind !== 'refund')
    .map((p: any) =>
      store.insert('posPayments', {
        tenantId: ctx.tenantId,
        posOrderId: order.id,
        shiftId: drawerShift?.id ?? null,
        originalShiftId: order.shiftId ?? null,
        date,
        method: p.method,
        kind: 'refund',
        amountMinor: Math.round(p.amountMinor || 0),
        tenderedMinor: Math.round(p.amountMinor || 0),
        ref: p.ref ?? null,
        dayEndPostingId: null,
        createdBy: ctx.userId,
      }),
    );
  order.status = 'refunded';
  order.refundedAt = new Date().toISOString();
  order.refundReason = reason;
  order.updatedAt = order.refundedAt;
  audit(store, ctx, 'pos.order.refund', 'posOrder', order.id, before, { ...order });
  return { ...withDetail(store, ctx.tenantId, order), refundPayments };
}

export function closeShift(store: Store, ctx: Ctx, input: any = {}): any {
  requireCan(ctx, 'pos', 'edit');
  const shiftId = String(input.shiftId ?? input.id ?? '');
  const shift = store.must('shifts', shiftId, ctx.tenantId, 'Shift');
  if (shift.status === 'closed') return { ...shift, alreadyClosed: true };
  const countedCashMinor = optMinor(
    input.countedCashMinor ?? input.countedMinor,
    'countedCashMinor',
    'Counted cash',
    -1,
  );
  assertValid(countedCashMinor >= 0, 'Count the cash drawer before closing the shift', {
    countedCashMinor: 'Counted cash is required',
  });
  // Denomination counts, when given, must be sane and sum to the counted
  // cash — otherwise the count sheet proves nothing.
  let denominations: any[] | null = null;
  if (input.denominations !== undefined && input.denominations !== null) {
    assertValid(Array.isArray(input.denominations), 'Denominations are invalid', {
      denominations: 'Denominations are invalid',
    });
    denominations = input.denominations;
    let denomTotalMinor = 0;
    for (const d of denominations!) {
      assertValid(d && typeof d === 'object', 'Denomination row is invalid', { denominations: 'Invalid row' });
      if (d.note === 'other') {
        denomTotalMinor += optMinor(d.amountMinor, 'denominations', 'Small notes and coins');
      } else {
        const note = Number(d.note);
        const count = Number(d.count ?? 0);
        assertValid(Number.isFinite(note) && note > 0, 'Denomination note is invalid', {
          denominations: 'Invalid note value',
        });
        assertValid(Number.isInteger(count) && count >= 0, 'Denomination count cannot be negative', {
          denominations: 'Count cannot be negative',
        });
        denomTotalMinor += d.amountMinor !== undefined
          ? optMinor(d.amountMinor, 'denominations', 'Denomination amount')
          : Math.round(note * 100) * count;
      }
    }
    if (denominations!.length > 0) {
      assertValid(denomTotalMinor === countedCashMinor, 'Denomination counts do not add up to the counted cash', {
        denominations: 'Counts do not add up to the counted cash',
      });
    }
  }
  const expected = expectedCashMinor(store, ctx.tenantId, shift);
  const before = { ...shift };
  const orders = store.find('posOrders', ctx.tenantId, (o: any) => o.shiftId === shift.id);
  shift.status = 'closed';
  shift.closedAt = new Date().toISOString();
  shift.closedBy = ctx.userId;
  shift.countedCashMinor = countedCashMinor;
  shift.expectedCashMinor = expected;
  shift.varianceMinor = countedCashMinor - expected;
  // Design POS_06: differences over PKR 500 go to the outlet manager.
  shift.varianceApprovalRequired = Math.abs(shift.varianceMinor) > 500_00;
  shift.closeReason = optString(input.reason ?? input.note, 'reason') ?? '';
  shift.denominations = denominations;
  shift.salesMinor = orders.filter((o: any) => o.status === 'paid').reduce((a: number, o: any) => a + (o.totalMinor || 0), 0);
  shift.orderCount = orders.length;
  shift.updatedAt = shift.closedAt;
  audit(store, ctx, 'pos.shift.close', 'shift', shift.id, before, { ...shift });
  return { ...shift };
}

/**
 * Day-end (docs/01 §8.5): one journal per payment method over payments not
 * yet posted for the date (or shift) — Dr Cash (1110) / Bank (1120, also
 * card+wallet) Cr Sales (4110), plus Dr COGS (5110) Cr Inventory (1140)
 * for the COGS share of those payments. Refund payments net negative and
 * flip the lines. Re-running is idempotent: posted payments are skipped.
 */
export function postDayEnd(store: Store, ctx: Ctx, input: any = {}): any {
  requireCan(ctx, 'pos', 'edit');
  const shiftId = optString(input.shiftId, 'shiftId') ?? null;
  const shift = shiftId ? store.must('shifts', shiftId, ctx.tenantId, 'Shift') : null;
  // Posting a shift journals on the shift's day, not whenever it is run.
  const date = input.date
    ? isoDate(input.date)
    : shift
      ? String(shift.date ?? shift.openedAt ?? todayIso()).slice(0, 10)
      : todayIso();

  // Legacy seeded payments (no shift, kind or date) were already journalled
  // by the seed; never post them again. Real payments always carry kind+date.
  const isLegacy = (p: any) => !p.shiftId && !p.kind && !p.date;
  const pending = store
    .all('posPayments', ctx.tenantId)
    .filter((p: any) => !p.dayEndPostingId && !isLegacy(p) && (shiftId ? p.shiftId === shiftId : String(p.date ?? p.createdAt).slice(0, 10) === date));

  // COGS allocation: split each order's COGS across ALL its payments of the
  // same kind by amount share with largest-remainder rounding, so the parts
  // always sum to the order COGS exactly (a 1-paisa COGS split 50/50 posts
  // 1 paisa, not 2), whichever subset a given day-end run picks up.
  const cogsShareOf = new Map<string, number>();
  const ordersSeen = new Map<string, any>();
  for (const p of pending) {
    const order = store.get('posOrders', p.posOrderId, ctx.tenantId);
    if (order) ordersSeen.set(order.id, order);
  }
  for (const order of ordersSeen.values()) {
    const cogs = Math.round(order.cogsMinor || 0);
    if (!cogs) continue;
    for (const kind of ['sale', 'refund'] as const) {
      const rows = paymentsOf(store, ctx.tenantId, order.id)
        .filter((p: any) => (p.kind === 'refund') === (kind === 'refund'))
        .sort((a: any, b: any) => String(a.createdAt).localeCompare(String(b.createdAt)) || String(a.id).localeCompare(String(b.id)));
      const total = rows.reduce((a: number, p: any) => a + Math.round(p.amountMinor || 0), 0);
      if (!rows.length || total <= 0) continue;
      const exact = rows.map((p: any) => (cogs * Math.round(p.amountMinor || 0)) / total);
      const alloc = exact.map((x) => Math.floor(x));
      let remainder = cogs - alloc.reduce((a, x) => a + x, 0);
      const byFraction = exact
        .map((x, i) => ({ i, frac: x - Math.floor(x) }))
        .sort((a, b) => b.frac - a.frac || a.i - b.i);
      for (const { i } of byFraction) {
        if (remainder <= 0) break;
        alloc[i] += 1;
        remainder -= 1;
      }
      rows.forEach((p: any, i: number) => cogsShareOf.set(p.id, alloc[i]));
    }
  }

  const byMethod = new Map<PosMethod, { amountMinor: number; cogsMinor: number; payments: any[]; cogsOrders: any[] }>();
  const bucketFor = (method: PosMethod) => {
    const bucket = byMethod.get(method) ?? { amountMinor: 0, cogsMinor: 0, payments: [], cogsOrders: [] };
    byMethod.set(method, bucket);
    return bucket;
  };
  for (const p of pending) {
    const method = (POS_METHODS as readonly string[]).includes(p.method) ? (p.method as PosMethod) : 'cash';
    const sign = p.kind === 'refund' ? -1 : 1;
    const bucket = bucketFor(method);
    bucket.amountMinor += sign * Math.round(p.amountMinor || 0);
    bucket.cogsMinor += sign * (cogsShareOf.get(p.id) ?? 0);
    bucket.payments.push(p);
  }

  // Zero-total sales (100% discount) have no payments to carry their COGS;
  // post it COGS-only, marked on the order so re-runs stay idempotent. A
  // refund of such an order reverses it the same way.
  const zeroOrders = store
    .all('posOrders', ctx.tenantId)
    .filter((o: any) => Math.round(o.cogsMinor || 0) !== 0 && !(o.totalMinor > 0));
  for (const order of zeroOrders) {
    const inScope = (d: string) => (shiftId ? order.shiftId === shiftId : d === date);
    const salePending = !order.dayEndCogsPostingId && inScope(String(order.date ?? order.createdAt).slice(0, 10));
    const refundPending =
      order.status === 'refunded' &&
      !order.dayEndCogsRefundPostingId &&
      inScope(String(order.refundedAt ?? order.date ?? order.createdAt).slice(0, 10));
    if (salePending && refundPending) {
      order.dayEndCogsPostingId = 'zero-net';
      order.dayEndCogsRefundPostingId = 'zero-net';
      continue;
    }
    if (salePending) {
      const bucket = bucketFor('cash');
      bucket.cogsMinor += Math.round(order.cogsMinor || 0);
      bucket.cogsOrders.push({ order, field: 'dayEndCogsPostingId' });
    }
    if (refundPending) {
      const bucket = bucketFor('cash');
      bucket.cogsMinor -= Math.round(order.cogsMinor || 0);
      bucket.cogsOrders.push({ order, field: 'dayEndCogsRefundPostingId' });
    }
  }

  const postings: any[] = [];
  for (const method of POS_METHODS) {
    const bucket = byMethod.get(method);
    if (!bucket || (bucket.amountMinor === 0 && bucket.cogsMinor === 0)) {
      // Still mark zero-net payments/orders posted so they are not rescanned forever.
      if (bucket) {
        for (const p of bucket.payments) p.dayEndPostingId = 'zero-net';
        for (const { order, field } of bucket.cogsOrders) order[field] = 'zero-net';
      }
      continue;
    }
    const assetCode = method === 'cash' ? '1110' : '1120';
    const lines: any[] = [];
    const push = (accountCode: string, signedDebit: number, description: string) => {
      if (signedDebit === 0) return;
      lines.push({
        accountCode,
        debitMinor: signedDebit > 0 ? signedDebit : 0,
        creditMinor: signedDebit < 0 ? -signedDebit : 0,
        description,
      });
    };
    push(assetCode, bucket.amountMinor, `POS ${method} receipts ${date}`);
    push('4110', -bucket.amountMinor, `POS sales (${method}) ${date}`);
    push('5110', bucket.cogsMinor, `POS cost of goods sold (${method}) ${date}`);
    push('1140', -bucket.cogsMinor, `POS inventory issued (${method}) ${date}`);
    const entry = postEntry(store, ctx, {
      date,
      journal: 'POS',
      memo: `POS day end ${date} · ${method}`,
      sourceType: 'posDayEnd',
      sourceId: shiftId ?? date,
      lines,
    });
    const posting = store.insert('dayEndPostings', {
      tenantId: ctx.tenantId,
      date,
      shiftId,
      method,
      journalEntryId: entry.id,
      journalNumber: entry.number,
      amountMinor: bucket.amountMinor,
      cogsMinor: bucket.cogsMinor,
      paymentCount: bucket.payments.length,
      status: 'posted',
      createdBy: ctx.userId,
    });
    for (const p of bucket.payments) {
      p.dayEndPostingId = posting.id;
      p.updatedAt = new Date().toISOString();
    }
    for (const { order, field } of bucket.cogsOrders) {
      order[field] = posting.id;
      order.updatedAt = new Date().toISOString();
    }
    postings.push(posting);
  }

  const totals = POS_METHODS.map((method) => ({
    method,
    amountMinor: byMethod.get(method)?.amountMinor ?? 0,
    cogsMinor: byMethod.get(method)?.cogsMinor ?? 0,
  }));
  audit(store, ctx, 'pos.dayEnd.post', 'dayEndPosting', shiftId ?? date, null, {
    date, shiftId, postingIds: postings.map((p) => p.id), totals,
  });
  return {
    date,
    shiftId,
    postings,
    totals,
    totalMinor: totals.reduce((a, t) => a + t.amountMinor, 0),
    cogsMinor: totals.reduce((a, t) => a + t.cogsMinor, 0),
    alreadyPosted: postings.length === 0,
  };
}

export const actions = {
  'pos.openShift': openShift,
  'pos.createPosOrder': createPosOrder,
  'pos.refundPosOrder': refundPosOrder,
  'pos.closeShift': closeShift,
  'pos.postDayEnd': postDayEnd,
};
