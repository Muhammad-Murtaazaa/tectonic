import { audit } from '../audit';
import { err } from '../errors';
import { fmtMoney } from '../money';
import { requireCan } from '../permissions';
import type { Store } from '../store';
import type { Ctx } from '../types';
import { isoDate, optString, reqString, todayIso } from '../validate';

/**
 * Reports (FR11, docs/01 §8.6). Every number is computed live from the
 * tenant's own records: P&L / balance sheet / trial balance from POSTED
 * journal lines only (status posted|reversed, matching posting.ts
 * trialBalance), ageing from open invoices / supplier bills, stock
 * valuation from stock levels (moving-average cost), sales breakdowns
 * from invoice (+ POS) lines. Money stays integer minor units end to end.
 */

export interface ReportColumn { key: string; label: string; align?: 'left' | 'right' | 'center'; format?: 'money' | 'qty' | 'number' | 'text' | 'date' }
export interface ReportRow { [k: string]: any; _group?: string; _strong?: boolean }
export interface Report {
  key: string; title: string; subtitle: string; generatedAt: string; currency: string;
  params: Record<string, any>; columns: ReportColumn[]; rows: ReportRow[];
  totals: Record<string, number>; summary: { label: string; valueMinor?: number; value?: string; tone?: string }[];
  notes: string[]; check?: { label: string; ok: boolean; differenceMinor: number };
}

export const REPORT_CATALOGUE = [
  { key: 'pnl', title: 'Profit and loss', module: 'Finance', description: 'Income less expenses by account, from posted journal lines for the period.', cadence: 'Any period' },
  { key: 'balance-sheet', title: 'Balance sheet', module: 'Finance', description: 'Assets, liabilities and equity (incl. retained earnings) as of a date, with the accounting-equation check.', cadence: 'As of date' },
  { key: 'trial-balance', title: 'Trial balance', module: 'Finance', description: 'Debit and credit totals per account from posted lines.', cadence: 'As of date' },
  { key: 'ar-ageing', title: 'Aged receivables', module: 'Sales', description: 'Open customer invoices bucketed by days overdue.', cadence: 'As of date' },
  { key: 'ap-ageing', title: 'Aged payables', module: 'Purchasing', description: 'Open supplier bills bucketed by days overdue.', cadence: 'As of date' },
  { key: 'stock-valuation', title: 'Stock valuation', module: 'Inventory', description: 'On-hand quantity x moving-average cost, by product and warehouse.', cadence: 'Live' },
  { key: 'sales-by-product', title: 'Sales by product', module: 'Sales', description: 'Quantity and revenue per product from invoice and POS lines.', cadence: 'Any period' },
  { key: 'sales-by-customer', title: 'Sales by customer', module: 'Sales', description: 'Invoiced, paid and outstanding per customer.', cadence: 'Any period' },
] as const;
export type ReportKey = (typeof REPORT_CATALOGUE)[number]['key'] | 'custom' | 'dashboard';

const COUNTED = new Set(['posted', 'reversed']);
const num = (v: any) => (Number.isFinite(Number(v)) ? Math.round(Number(v)) : 0);
const qtyOf = (v: any) => (Number.isFinite(Number(v)) ? Math.round(Number(v) * 10000) / 10000 : 0);
const day = (v: any) => String(v ?? '').slice(0, 10);
const tenantOf = (store: Store, tenantId: string) => store.data.tenants.find((t: any) => t.id === tenantId);
const currencyOf = (store: Store, tenantId: string) => tenantOf(store, tenantId)?.currency || 'PKR';

function accountType(a: any): string {
  const t = String(a?.type || '').toLowerCase();
  if (['asset', 'assets'].includes(t)) return 'asset';
  if (['liability', 'liabilities'].includes(t)) return 'liability';
  if (t === 'equity') return 'equity';
  if (['income', 'revenue'].includes(t)) return 'income';
  if (['expense', 'expenses', 'cogs', 'cost'].includes(t)) return 'expense';
  const first = String(a?.code || '')[0];
  return ({ '1': 'asset', '2': 'liability', '3': 'equity', '4': 'income', '5': 'expense', '6': 'expense' } as any)[first] || 'other';
}

/** Posted journal lines joined to entry + account, optionally date-windowed. */
function postedLines(store: Store, tenantId: string, from?: string, to?: string) {
  const entries = new Map<string, any>();
  for (const e of store.all('journalEntries', tenantId)) {
    if (!COUNTED.has(e.status)) continue;
    const d = day(e.date);
    if (from && d < from) continue;
    if (to && d > to) continue;
    entries.set(e.id, e);
  }
  const accounts = new Map(store.all('accounts', tenantId).map((a: any) => [a.id, a]));
  return store.all('journalLines', tenantId)
    .filter((l: any) => entries.has(l.entryId))
    .map((l: any) => ({ line: l, entry: entries.get(l.entryId), account: accounts.get(l.accountId) }))
    .filter((x: any) => x.account);
}

/** Per-account debit/credit/balance from posted lines in the window. */
function accountBalances(store: Store, tenantId: string, from?: string, to?: string) {
  const map = new Map<string, { account: any; debitMinor: number; creditMinor: number; balanceMinor: number }>();
  for (const { line, account } of postedLines(store, tenantId, from, to)) {
    const r = map.get(account.id) ?? { account, debitMinor: 0, creditMinor: 0, balanceMinor: 0 };
    r.debitMinor += num(line.debitMinor); r.creditMinor += num(line.creditMinor);
    r.balanceMinor = r.debitMinor - r.creditMinor;
    map.set(account.id, r);
  }
  return [...map.values()].sort((a, b) => String(a.account.code).localeCompare(String(b.account.code)));
}

function base(store: Store, ctx: Ctx, key: string, title: string, subtitle: string, params: any): Report {
  return { key, title, subtitle, generatedAt: new Date().toISOString(), currency: currencyOf(store, ctx.tenantId),
    params, columns: [], rows: [], totals: {}, summary: [], notes: [] };
}
function windowParams(input: any) {
  const to = input?.to || input?.asOf ? isoDate(input.to || input.asOf, 'to', 'To date') : todayIso();
  const from = input?.from ? isoDate(input.from, 'from', 'From date') : `${to.slice(0, 4)}-01-01`;
  if (from > to) throw err('VALIDATION', 'From date must be on or before the to date', { from: 'From date is after the to date' });
  return { from, to };
}

function pnl(store: Store, ctx: Ctx, input: any): Report {
  const { from, to } = windowParams(input);
  const r = base(store, ctx, 'pnl', 'Profit and loss', `${from} to ${to} · accrual · posted journal lines only`, { from, to });
  r.columns = [
    { key: 'code', label: 'Code' }, { key: 'account', label: 'Account' },
    { key: 'debitMinor', label: 'Debit', align: 'right', format: 'money' },
    { key: 'creditMinor', label: 'Credit', align: 'right', format: 'money' },
    { key: 'amountMinor', label: 'Amount', align: 'right', format: 'money' },
  ];
  let income = 0, expense = 0;
  const balances = accountBalances(store, ctx.tenantId, from, to);
  const rows: ReportRow[] = [];
  for (const type of ['income', 'expense'] as const) {
    const group = type === 'income' ? 'Income' : 'Expenses';
    let subtotal = 0;
    for (const b of balances) {
      if (accountType(b.account) !== type) continue;
      const amountMinor = type === 'income' ? b.creditMinor - b.debitMinor : b.debitMinor - b.creditMinor;
      if (amountMinor === 0 && b.debitMinor === 0 && b.creditMinor === 0) continue;
      subtotal += amountMinor;
      rows.push({ _group: group, code: b.account.code, account: b.account.name, debitMinor: b.debitMinor, creditMinor: b.creditMinor, amountMinor });
    }
    if (type === 'income') income = subtotal; else expense = subtotal;
    rows.push({ _group: group, _strong: true, code: '', account: type === 'income' ? 'Total income' : 'Total expenses', debitMinor: null, creditMinor: null, amountMinor: subtotal });
  }
  const net = income - expense;
  rows.push({ _strong: true, code: '', account: net >= 0 ? 'Net profit' : 'Net loss', debitMinor: null, creditMinor: null, amountMinor: net });
  r.rows = rows; r.totals = { incomeMinor: income, expenseMinor: expense, netMinor: net };
  r.summary = [
    { label: 'Total income', valueMinor: income }, { label: 'Total expenses', valueMinor: expense },
    { label: net >= 0 ? 'Net profit' : 'Net loss', valueMinor: net, tone: net >= 0 ? 'positive' : 'danger' },
  ];
  r.notes = ['P&L equals the sum of posted journal lines for the period (FR11 AC). Draft and pending entries are excluded; a reversed entry and its reversal net to zero.'];
  return r;
}

function balanceSheet(store: Store, ctx: Ctx, input: any): Report {
  const asOf = input?.asOf || input?.to ? isoDate(input.asOf || input.to, 'asOf', 'As of date') : todayIso();
  const r = base(store, ctx, 'balance-sheet', 'Balance sheet', `As of ${asOf} · posted journal lines only`, { asOf });
  r.columns = [
    { key: 'code', label: 'Code' }, { key: 'account', label: 'Account' },
    { key: 'amountMinor', label: 'Amount', align: 'right', format: 'money' },
  ];
  const balances = accountBalances(store, ctx.tenantId, undefined, asOf);
  const sum = (type: string, sign: 1 | -1) => balances.filter((b) => accountType(b.account) === type)
    .reduce((a, b) => a + sign * b.balanceMinor, 0);
  const assets = sum('asset', 1), liabilities = sum('liability', -1), equity = sum('equity', -1);
  const retained = sum('income', -1) - sum('expense', 1); // income - expenses, all time to asOf
  const rows: ReportRow[] = [];
  const section = (group: string, type: string, sign: 1 | -1, total: number, totalLabel: string, extra?: ReportRow) => {
    for (const b of balances) {
      if (accountType(b.account) !== type) continue;
      const amountMinor = sign * b.balanceMinor;
      if (amountMinor === 0) continue;
      rows.push({ _group: group, code: b.account.code, account: b.account.name, amountMinor });
    }
    if (extra) rows.push({ _group: group, ...extra });
    rows.push({ _group: group, _strong: true, code: '', account: totalLabel, amountMinor: total });
  };
  section('Assets', 'asset', 1, assets, 'Total assets');
  section('Liabilities', 'liability', -1, liabilities, 'Total liabilities');
  section('Equity', 'equity', -1, equity + retained, 'Total equity',
    { code: '', account: 'Retained earnings (income less expenses to date)', amountMinor: retained });
  const liabEquity = liabilities + equity + retained;
  rows.push({ _strong: true, code: '', account: 'Total liabilities and equity', amountMinor: liabEquity });
  const diff = assets - liabEquity;
  r.rows = rows;
  r.totals = { assetsMinor: assets, liabilitiesMinor: liabilities, equityMinor: equity + retained, retainedMinor: retained, differenceMinor: diff };
  r.check = { label: 'Assets = Liabilities + Equity', ok: diff === 0, differenceMinor: diff };
  r.summary = [
    { label: 'Total assets', valueMinor: assets }, { label: 'Total liabilities', valueMinor: liabilities },
    { label: 'Total equity (incl. retained)', valueMinor: equity + retained },
    { label: diff === 0 ? 'Balanced' : 'Out of balance by', valueMinor: diff, tone: diff === 0 ? 'positive' : 'danger' },
  ];
  r.notes = [diff === 0
    ? 'Check passes: assets equal liabilities plus equity, so the posted ledger balances as of this date.'
    : `Check fails by ${fmtMoney(Math.abs(diff), r.currency)}: some posted lines hit accounts whose type is not asset/liability/equity/income/expense, or opening balances were posted one-sided.`];
  return r;
}

function trialBalanceReport(store: Store, ctx: Ctx, input: any): Report {
  const asOf = input?.asOf || input?.to ? isoDate(input.asOf || input.to, 'asOf', 'As of date') : todayIso();
  const r = base(store, ctx, 'trial-balance', 'Trial balance', `As of ${asOf} · posted journal lines only`, { asOf });
  r.columns = [
    { key: 'code', label: 'Code' }, { key: 'account', label: 'Account' }, { key: 'type', label: 'Type' },
    { key: 'debitMinor', label: 'Debit', align: 'right', format: 'money' },
    { key: 'creditMinor', label: 'Credit', align: 'right', format: 'money' },
    { key: 'balanceMinor', label: 'Balance (Dr - Cr)', align: 'right', format: 'money' },
  ];
  const accounts = [...store.all('accounts', ctx.tenantId)].sort((a: any, b: any) => String(a.code).localeCompare(String(b.code)));
  const byId = new Map(accountBalances(store, ctx.tenantId, undefined, asOf).map((b) => [b.account.id, b]));
  let td = 0, tc = 0;
  r.rows = accounts.map((a: any) => {
    const b = byId.get(a.id) ?? { debitMinor: 0, creditMinor: 0, balanceMinor: 0 };
    td += b.debitMinor; tc += b.creditMinor;
    return { code: a.code, account: a.name, type: accountType(a), debitMinor: b.debitMinor, creditMinor: b.creditMinor, balanceMinor: b.balanceMinor };
  });
  r.rows.push({ _strong: true, code: '', account: 'Totals', type: '', debitMinor: td, creditMinor: tc, balanceMinor: td - tc });
  r.totals = { debitMinor: td, creditMinor: tc, differenceMinor: td - tc };
  r.check = { label: 'Debits = Credits', ok: td === tc, differenceMinor: td - tc };
  r.summary = [{ label: 'Total debits', valueMinor: td }, { label: 'Total credits', valueMinor: tc },
    { label: td === tc ? 'Balanced' : 'Out of balance by', valueMinor: td - tc, tone: td === tc ? 'positive' : 'danger' }];
  return r;
}

const BUCKETS = [
  { key: 'currentMinor', label: 'Current' }, { key: 'd1_30Minor', label: '1-30 days' },
  { key: 'd31_60Minor', label: '31-60 days' }, { key: 'd61_90Minor', label: '61-90 days' },
  { key: 'd90PlusMinor', label: 'Over 90 days' },
] as const;
function bucketKey(due: string, asOf: string): string {
  const days = Math.floor((Date.parse(asOf) - Date.parse(due || asOf)) / 86400000);
  if (!Number.isFinite(days) || days <= 0) return 'currentMinor';
  if (days <= 30) return 'd1_30Minor';
  if (days <= 60) return 'd31_60Minor';
  if (days <= 90) return 'd61_90Minor';
  return 'd90PlusMinor';
}

function ageing(store: Store, ctx: Ctx, input: any, kind: 'ar' | 'ap'): Report {
  const asOf = input?.asOf || input?.to ? isoDate(input.asOf || input.to, 'asOf', 'As of date') : todayIso();
  const isAr = kind === 'ar';
  const r = base(store, ctx, isAr ? 'ar-ageing' : 'ap-ageing', isAr ? 'Aged receivables' : 'Aged payables',
    `Open ${isAr ? 'customer invoices' : 'supplier bills'} as of ${asOf}, by due date`, { asOf });
  r.columns = [
    { key: 'partner', label: isAr ? 'Customer' : 'Supplier' }, { key: 'documents', label: 'Documents', align: 'right', format: 'number' },
    ...BUCKETS.map((b) => ({ key: b.key, label: b.label, align: 'right' as const, format: 'money' as const })),
    { key: 'totalMinor', label: 'Total outstanding', align: 'right', format: 'money' },
  ];
  const partners = new Map(store.all(isAr ? 'customers' : 'suppliers', ctx.tenantId).map((p: any) => [p.id, p.name]));
  const docs = store.all(isAr ? 'invoices' : 'supplierBills', ctx.tenantId)
    .filter((d: any) => !['draft', 'cancelled', 'canceled', 'void', 'paid', 'rejected'].includes(String(d.status || '').toLowerCase()))
    // As-of means as-of: a document issued after the date did not exist yet.
    .filter((d: any) => { const issued = day(d.issueDate || d.billDate); return !issued || issued <= asOf; });
  const byPartner = new Map<string, ReportRow>();
  for (const d of docs) {
    const outstanding = num(d.totalMinor) - num(d.paidMinor) - num(d.creditedMinor);
    if (outstanding <= 0) continue;
    const pid = isAr ? d.customerId : d.supplierId;
    const row = byPartner.get(pid) ?? { partner: partners.get(pid) || d.partnerName || 'Unknown', documents: 0,
      currentMinor: 0, d1_30Minor: 0, d31_60Minor: 0, d61_90Minor: 0, d90PlusMinor: 0, totalMinor: 0 };
    row.documents += 1;
    row[bucketKey(day(d.dueDate || d.issueDate || d.billDate), asOf)] += outstanding;
    row.totalMinor += outstanding;
    byPartner.set(pid, row);
  }
  r.rows = [...byPartner.values()].sort((a, b) => b.totalMinor - a.totalMinor);
  const totals: Record<string, number> = { documents: 0, totalMinor: 0 };
  for (const b of BUCKETS) totals[b.key] = 0;
  for (const row of r.rows) { totals.documents += row.documents; totals.totalMinor += row.totalMinor; for (const b of BUCKETS) totals[b.key] += row[b.key]; }
  r.rows.push({ _strong: true, partner: 'Total', ...totals });
  r.totals = totals;
  const overdue = totals.totalMinor - totals.currentMinor;
  r.summary = [
    { label: 'Total outstanding', valueMinor: totals.totalMinor },
    { label: 'Overdue', valueMinor: overdue, tone: overdue > 0 ? 'warning' : 'positive' },
    { label: 'Over 90 days', valueMinor: totals.d90PlusMinor, tone: totals.d90PlusMinor > 0 ? 'danger' : 'positive' },
    { label: 'Open documents', value: String(totals.documents) },
  ];
  r.notes = ['Outstanding is document total less payments and credit notes recorded against it. Draft, cancelled, void and fully paid documents, and documents issued after the as-of date, are excluded.'];
  return r;
}

function stockValuation(store: Store, ctx: Ctx, input: any): Report {
  const r = base(store, ctx, 'stock-valuation', 'Stock valuation', 'On hand x moving-average cost, live from stock levels', {});
  r.columns = [
    { key: 'sku', label: 'SKU' }, { key: 'product', label: 'Product' }, { key: 'warehouse', label: 'Warehouse' },
    { key: 'qty', label: 'On hand', align: 'right', format: 'qty' }, { key: 'uom', label: 'Unit' },
    { key: 'avgCostMinor', label: 'Avg cost', align: 'right', format: 'money' },
    { key: 'valueMinor', label: 'Value', align: 'right', format: 'money' },
  ];
  const products = new Map(store.all('products', ctx.tenantId).map((p: any) => [p.id, p]));
  const warehouses = new Map(store.all('warehouses', ctx.tenantId).map((w: any) => [w.id, w.name || w.code]));
  const levels = store.all('stockLevels', ctx.tenantId);
  const rows: ReportRow[] = [];
  // One row per product + warehouse: lots/bins of the same product aggregate,
  // with a value-weighted average cost.
  const agg = new Map<string, ReportRow & { _value: number }>();
  const addRow = (productId: string, warehouseId: string, q: number, valueMinor: number, avgHint?: number) => {
    const p = products.get(productId);
    const key = `${productId}|${warehouseId || ''}`;
    const row = agg.get(key) ?? { sku: p?.sku || '', product: p?.name || 'Unknown product',
      warehouse: warehouses.get(warehouseId) || '—', qty: 0, uom: p?.baseUom || '',
      avgCostMinor: avgHint ?? p?.costMinor ?? 0, valueMinor: 0, _value: 0 };
    row.qty = qtyOf(row.qty + q); row._value += valueMinor; row.valueMinor = row._value;
    if (row.qty !== 0) row.avgCostMinor = Math.round(row._value / row.qty);
    else if (avgHint != null) row.avgCostMinor = avgHint;
    agg.set(key, row);
  };
  if (levels.length) {
    for (const l of levels) {
      const p = products.get(l.productId);
      const q = qtyOf(l.qtyOnHand ?? l.onHand ?? l.qty ?? l.quantity);
      const avg = num(l.avgCostMinor ?? l.unitCostMinor ?? l.costMinor ?? p?.costMinor);
      const valueMinor = l.valueMinor != null ? num(l.valueMinor) : Math.round(q * avg);
      if (q === 0 && valueMinor === 0) continue;
      addRow(l.productId, l.warehouseId, q, valueMinor, avg);
    }
  } else {
    // No levels yet: derive on-hand from stock moves so the report is still
    // real. Move qty is SIGNED in both writers (seed + stock engine: issue
    // and adjust-out are negative), except a stock-engine transfer, which is
    // one positive-qty record carrying from/to warehouses.
    for (const m of store.all('stockMoves', ctx.tenantId)) {
      const q = qtyOf(m.qty ?? m.quantity);
      const unit = num(m.unitCostMinor ?? m.avgCostMinor);
      const signedValue = (signedQty: number) => m.valueMinor != null && signedQty === q
        ? num(m.valueMinor)
        : Math.sign(signedQty) * num(m.totalCostMinor ?? Math.abs(signedQty) * unit);
      const isTransfer = ['transfer'].includes(String(m.type || m.direction || '').toLowerCase());
      if (isTransfer && m.fromWarehouseId && m.toWarehouseId && m.fromWarehouseId !== m.toWarehouseId) {
        const moved = Math.abs(q);
        const value = Math.abs(num(m.valueMinor ?? m.totalCostMinor ?? moved * unit));
        addRow(m.productId, m.fromWarehouseId, -moved, -value, unit || undefined);
        addRow(m.productId, m.toWarehouseId, moved, value, unit || undefined);
      } else if (q !== 0) {
        addRow(m.productId, m.warehouseId || m.toWarehouseId || m.fromWarehouseId || '', q, signedValue(q), unit || undefined);
      }
    }
    if (agg.size) r.notes.push('Stock levels were empty, so on-hand was derived from stock moves.');
  }
  for (const row of agg.values()) {
    if (row.qty === 0 && row.valueMinor === 0) continue;
    const { _value, ...clean } = row;
    rows.push(clean);
  }
  rows.sort((a, b) => b.valueMinor - a.valueMinor);
  const total = rows.reduce((a, x) => a + x.valueMinor, 0);
  // No total quantity: summing kg + metres + pieces would be a fake number.
  rows.push({ _strong: true, sku: '', product: 'Total stock value', warehouse: '', qty: null, uom: '', avgCostMinor: null, valueMinor: total });
  r.rows = rows; r.totals = { valueMinor: total, lines: rows.length - 1 };
  r.summary = [{ label: 'Total stock value', valueMinor: total },
    { label: 'Product / warehouse lines', value: String(Math.max(0, rows.length - 1)) }];
  if (rows.length <= 1) r.notes.push('No stock on hand yet. Receive stock through purchasing or inventory and this report fills in.');
  return r;
}

function salesByProduct(store: Store, ctx: Ctx, input: any): Report {
  const { from, to } = windowParams(input);
  const r = base(store, ctx, 'sales-by-product', 'Sales by product', `${from} to ${to} · invoice and POS lines`, { from, to });
  r.columns = [
    { key: 'sku', label: 'SKU' }, { key: 'product', label: 'Product' }, { key: 'category', label: 'Category' },
    { key: 'qty', label: 'Qty sold', align: 'right', format: 'qty' },
    { key: 'lines', label: 'Lines', align: 'right', format: 'number' },
    { key: 'revenueMinor', label: 'Revenue', align: 'right', format: 'money' },
  ];
  const products = new Map(store.all('products', ctx.tenantId).map((p: any) => [p.id, p]));
  const liveDoc = (d: any) => d && !['draft', 'cancelled', 'canceled', 'void', 'refunded', 'rejected'].includes(String(d.status || '').toLowerCase())
    && day(d.issueDate || d.date || d.createdAt) >= from && day(d.issueDate || d.date || d.createdAt) <= to;
  const invoices = new Map(store.all('invoices', ctx.tenantId).filter(liveDoc).map((d: any) => [d.id, d]));
  const posOrders = new Map(store.all('posOrders', ctx.tenantId).filter(liveDoc).map((d: any) => [d.id, d]));
  const agg = new Map<string, ReportRow>();
  // Revenue is ex-tax on both sources: invoice lines carry amountMinor
  // (ex-tax) beside totalMinor (incl. tax); POS line totals include the
  // tax, which is broken out in taxMinor.
  const add = (l: any, kind: 'invoice' | 'pos') => {
    const p = products.get(l.productId);
    const key = l.productId || l.description || l.name || 'unknown';
    const row = agg.get(key) ?? { sku: p?.sku || l.sku || '', product: p?.name || l.description || l.name || 'Unknown product',
      category: p?.category || '', qty: 0, lines: 0, revenueMinor: 0 };
    const q = qtyOf(l.qty ?? l.quantity);
    row.qty = qtyOf(row.qty + q); row.lines += 1;
    const exTax = kind === 'invoice'
      ? (l.amountMinor ?? (l.totalMinor != null ? num(l.totalMinor) - num(l.taxMinor) : undefined))
      : (l.totalMinor != null ? num(l.totalMinor) - num(l.taxMinor) : l.amountMinor);
    row.revenueMinor += num(exTax ?? l.lineTotalMinor ?? Math.round(q * num(l.unitPriceMinor ?? l.priceMinor)));
    agg.set(key, row);
  };
  for (const l of store.all('invoiceLines', ctx.tenantId)) if (invoices.has(l.invoiceId)) add(l, 'invoice');
  for (const l of store.all('posOrderLines', ctx.tenantId)) if (posOrders.has(l.posOrderId || l.orderId)) add(l, 'pos');
  r.rows = [...agg.values()].sort((a, b) => b.revenueMinor - a.revenueMinor);
  const revenue = r.rows.reduce((a, x) => a + x.revenueMinor, 0);
  r.rows.push({ _strong: true, sku: '', product: 'Total', category: '', qty: qtyOf(r.rows.reduce((a, x) => a + x.qty, 0)),
    lines: r.rows.reduce((a, x) => a + x.lines, 0), revenueMinor: revenue });
  r.totals = { revenueMinor: revenue };
  r.summary = [{ label: 'Revenue (lines)', valueMinor: revenue }, { label: 'Products sold', value: String(Math.max(0, r.rows.length - 1)) }];
  r.notes = ['Revenue is ex-tax line value (invoice amount, POS total less included tax), gross of credit notes. Draft, cancelled, void and refunded documents are excluded.'];
  return r;
}

function salesByCustomer(store: Store, ctx: Ctx, input: any): Report {
  const { from, to } = windowParams(input);
  const r = base(store, ctx, 'sales-by-customer', 'Sales by customer', `${from} to ${to} · issued invoices`, { from, to });
  r.columns = [
    { key: 'customer', label: 'Customer' }, { key: 'invoices', label: 'Invoices', align: 'right', format: 'number' },
    { key: 'subtotalMinor', label: 'Subtotal', align: 'right', format: 'money' },
    { key: 'taxMinor', label: 'Tax', align: 'right', format: 'money' },
    { key: 'totalMinor', label: 'Invoiced', align: 'right', format: 'money' },
    { key: 'paidMinor', label: 'Paid', align: 'right', format: 'money' },
    { key: 'creditedMinor', label: 'Credited', align: 'right', format: 'money' },
    { key: 'outstandingMinor', label: 'Outstanding', align: 'right', format: 'money' },
  ];
  const customers = new Map(store.all('customers', ctx.tenantId).map((c: any) => [c.id, c.name]));
  const agg = new Map<string, ReportRow>();
  for (const inv of store.all('invoices', ctx.tenantId)) {
    if (['draft', 'cancelled', 'canceled', 'void'].includes(String(inv.status || '').toLowerCase())) continue;
    const d = day(inv.issueDate || inv.createdAt);
    if (d < from || d > to) continue;
    const row = agg.get(inv.customerId) ?? { customer: customers.get(inv.customerId) || 'Unknown customer', invoices: 0,
      subtotalMinor: 0, taxMinor: 0, totalMinor: 0, paidMinor: 0, creditedMinor: 0, outstandingMinor: 0 };
    row.invoices += 1; row.subtotalMinor += num(inv.subtotalMinor); row.taxMinor += num(inv.taxMinor);
    row.totalMinor += num(inv.totalMinor); row.paidMinor += num(inv.paidMinor);
    row.creditedMinor += num(inv.creditedMinor);
    // Per-invoice clamp (matching sales invoiceBalance): a credit note on a
    // fully paid invoice must not eat other invoices' receivables here.
    row.outstandingMinor += Math.max(0, num(inv.totalMinor) - num(inv.paidMinor) - num(inv.creditedMinor));
    agg.set(inv.customerId, row);
  }
  r.rows = [...agg.values()].sort((a, b) => b.totalMinor - a.totalMinor);
  const t = { invoices: 0, subtotalMinor: 0, taxMinor: 0, totalMinor: 0, paidMinor: 0, creditedMinor: 0, outstandingMinor: 0 };
  for (const row of r.rows) for (const k of Object.keys(t) as (keyof typeof t)[]) t[k] += row[k];
  r.rows.push({ _strong: true, customer: 'Total', ...t });
  r.totals = t;
  r.summary = [{ label: 'Invoiced', valueMinor: t.totalMinor }, { label: 'Paid', valueMinor: t.paidMinor },
    { label: 'Outstanding', valueMinor: t.outstandingMinor, tone: t.outstandingMinor > 0 ? 'warning' : 'positive' }];
  return r;
}

/** Builder entities: collection + groupable labels + summable money/qty fields. */
export const BUILDER_ENTITIES: Record<string, { label: string; collection: string; groupBy: Record<string, (store: Store, tid: string, row: any, look?: (collection: string) => Map<string, string>) => string>; measures: Record<string, string>; dateField?: string }> = {
  invoices: { label: 'Sales invoices', collection: 'invoices', dateField: 'issueDate',
    groupBy: { customer: (s, t, r, look) => look?.('customers').get(r.customerId) || 'Unknown',
      status: (_s, _t, r) => String(r.status || '—'), month: (_s, _t, r) => day(r.issueDate || r.createdAt).slice(0, 7) || 'No date' },
    measures: { totalMinor: 'Invoiced', paidMinor: 'Paid', taxMinor: 'Tax', subtotalMinor: 'Subtotal' } },
  products: { label: 'Products', collection: 'products', dateField: 'createdAt',
    groupBy: { category: (_s, _t, r) => String(r.category || 'Uncategorised'), baseUom: (_s, _t, r) => String(r.baseUom || '—'), status: (_s, _t, r) => String(r.status || '—') },
    measures: { salePriceMinor: 'Sale price (sum)', costMinor: 'Cost (sum)' } },
  customers: { label: 'Customers', collection: 'customers', dateField: 'createdAt',
    groupBy: { status: (_s, _t, r) => String(r.status || '—') },
    measures: { creditLimitMinor: 'Credit limit' } },
  supplierBills: { label: 'Supplier bills', collection: 'supplierBills', dateField: 'billDate',
    groupBy: { supplier: (s, t, r, look) => look?.('suppliers').get(r.supplierId) || 'Unknown',
      status: (_s, _t, r) => String(r.status || '—'), month: (_s, _t, r) => day(r.billDate || r.createdAt).slice(0, 7) || 'No date' },
    measures: { totalMinor: 'Billed', paidMinor: 'Paid' } },
  invoiceLines: { label: 'Invoice lines', collection: 'invoiceLines',
    groupBy: { product: (s, t, r, look) => look?.('products').get(r.productId) || r.description || 'Unknown' },
    measures: { totalMinor: 'Line total', qty: 'Quantity' } },
  posOrders: { label: 'POS orders', collection: 'posOrders', dateField: 'date',
    groupBy: { status: (_s, _t, r) => String(r.status || '—'), month: (_s, _t, r) => day(r.date || r.createdAt).slice(0, 7) || 'No date' },
    measures: { totalMinor: 'Order total' } },
};

const DEAD_STATUSES = new Set(['draft', 'cancelled', 'canceled', 'void', 'refunded', 'rejected']);
const isDead = (r: any) => DEAD_STATUSES.has(String(r?.status || '').toLowerCase());

function customReport(store: Store, ctx: Ctx, input: any): Report {
  const entityKey = String(input?.entity || 'invoices');
  const entity = BUILDER_ENTITIES[entityKey];
  if (!entity) throw err('VALIDATION', `Unknown builder entity ${entityKey}`, { entity: 'Choose a data source' });
  const groupKey = String(input?.groupBy || Object.keys(entity.groupBy)[0]);
  const groupFn = entity.groupBy[groupKey];
  if (!groupFn) throw err('VALIDATION', `Cannot group ${entity.label} by ${groupKey}`, { groupBy: 'Choose a grouping' });
  const fields: string[] = Array.isArray(input?.fields) && input.fields.length
    ? [...new Set(input.fields.filter((f: any) => typeof f === 'string' && f in entity.measures))] as string[] : Object.keys(entity.measures);
  if (!fields.length) throw err('VALIDATION', 'Pick at least one measure field', { fields: 'Pick at least one field' });
  const { from, to } = input?.from || input?.to ? windowParams(input) : { from: undefined as any, to: undefined as any };
  const r = base(store, ctx, 'custom', optString(input?.title, 'title') || `${entity.label} by ${groupKey}`,
    `${entity.label} grouped by ${groupKey}${from ? ` · ${from} to ${to}` : ''}`, { entity: entityKey, groupBy: groupKey, fields, from, to });
  r.columns = [{ key: 'group', label: groupKey[0].toUpperCase() + groupKey.slice(1) },
    { key: 'count', label: 'Records', align: 'right', format: 'number' },
    ...fields.map((f) => ({ key: f, label: entity.measures[f], align: 'right' as const, format: (f === 'qty' ? 'qty' : 'money') as 'qty' | 'money' }))];
  const agg = new Map<string, ReportRow>();
  const nameMaps = new Map<string, Map<string, string>>();
  const look = (collection: string) => {
    if (!nameMaps.has(collection))
      nameMaps.set(collection, new Map(store.all(collection as any, ctx.tenantId).map((x: any) => [x.id, x.name])));
    return nameMaps.get(collection)!;
  };
  // Invoice lines inherit their parent invoice's life and date: lines of a
  // draft/void invoice are not sales, however the builder is grouped.
  const parentInvoices = entityKey === 'invoiceLines'
    ? new Map(store.all('invoices', ctx.tenantId).map((i: any) => [i.id, i])) : null;
  for (const row of store.all(entity.collection as any, ctx.tenantId)) {
    if (isDead(row)) continue;
    const parent = parentInvoices?.get(row.invoiceId);
    if (parentInvoices && (!parent || isDead(parent))) continue;
    if (from) {
      const d = day(parent ? (parent.issueDate || parent.createdAt)
        : entity.dateField ? (row[entity.dateField] || row.createdAt) : row.createdAt);
      if (d && (d < from || d > to)) continue;
      if (!d) continue;
    }
    const g = groupFn(store, ctx.tenantId, row, look);
    const out = agg.get(g) ?? { group: g, count: 0, ...Object.fromEntries(fields.map((f) => [f, 0])) };
    out.count += 1;
    for (const f of fields) out[f] = f === 'qty' ? qtyOf(out[f] + qtyOf(row[f])) : out[f] + num(row[f]);
    agg.set(g, out);
  }
  r.rows = [...agg.values()].sort((a, b) => (b[fields[0]] || 0) - (a[fields[0]] || 0));
  const totals: Record<string, number> = { count: r.rows.reduce((a, x) => a + x.count, 0) };
  for (const f of fields) totals[f] = r.rows.reduce((a, x) => a + x[f], 0);
  r.rows.push({ _strong: true, group: 'Total', ...totals });
  r.totals = totals;
  r.notes = ['Draft, cancelled, void and refunded records are excluded, matching the catalogue reports.'];
  r.summary = fields.slice(0, 3).map((f) => f === 'qty'
    ? { label: entity.measures[f], value: String(totals[f]) } : { label: entity.measures[f], valueMinor: totals[f] });
  return r;
}

/** KPI metrics for dashboards/[id]; all live from posted lines + open docs. */
export function dashboardMetrics(store: Store, tenantId: string) {
  const today = todayIso();
  const monthFrom = `${today.slice(0, 7)}-01`;
  const ctxLike = { tenantId } as Ctx;
  const monthPnl = pnl(store, ctxLike, { from: monthFrom, to: today });
  const bs = balanceSheet(store, ctxLike, { asOf: today });
  const ar = ageing(store, ctxLike, { asOf: today }, 'ar');
  const ap = ageing(store, ctxLike, { asOf: today }, 'ap');
  const stock = stockValuation(store, ctxLike, {});
  const balances = accountBalances(store, tenantId, undefined, today);
  const cashBank = balances.filter((b) => ['cash', 'bank'].includes(String(b.account.subtype || '').toLowerCase()))
    .reduce((a, b) => a + b.balanceMinor, 0);
  const overdueInvoices = store.all('invoices', tenantId).filter((i: any) =>
    !['draft', 'cancelled', 'void', 'paid'].includes(String(i.status || '').toLowerCase())
    && num(i.totalMinor) - num(i.paidMinor) - num(i.creditedMinor) > 0 && day(i.dueDate) && day(i.dueDate) < today).length;
  const salesToday = store.all('invoices', tenantId)
    .filter((i: any) => day(i.issueDate) === today && !['draft', 'cancelled', 'void'].includes(String(i.status || '').toLowerCase()))
    .reduce((a: number, i: any) => a + num(i.totalMinor), 0)
    + store.all('posOrders', tenantId).filter((o: any) => day(o.date || o.createdAt) === today
        && !['draft', 'cancelled', 'canceled', 'void', 'refunded'].includes(String(o.status || '').toLowerCase()))
      .reduce((a: number, o: any) => a + num(o.totalMinor), 0);
  return {
    asOf: today, currency: currencyOf(store, tenantId),
    revenueMonthMinor: monthPnl.totals.incomeMinor, expenseMonthMinor: monthPnl.totals.expenseMinor,
    netMonthMinor: monthPnl.totals.netMinor, cashBankMinor: cashBank,
    assetsMinor: bs.totals.assetsMinor, liabilitiesMinor: bs.totals.liabilitiesMinor,
    arOutstandingMinor: ar.totals.totalMinor, arOverdueMinor: ar.totals.totalMinor - ar.totals.currentMinor,
    apOutstandingMinor: ap.totals.totalMinor, stockValueMinor: stock.totals.valueMinor,
    overdueInvoices, salesTodayMinor: salesToday, balanced: bs.check?.ok ?? false,
  };
}

export function getReport(store: Store, ctx: Ctx, input: any): Report {
  requireCan(ctx, 'reports', 'view');
  const key = String(input?.key || input?.reportKey || '');
  const plain = (v: any) => v && typeof v === 'object' && !Array.isArray(v);
  const params = plain(input?.params) ? { ...input.params, ...(plain(input) ? input : {}) } : (plain(input) ? input : {});
  switch (key) {
    case 'pnl': return pnl(store, ctx, params);
    case 'balance-sheet': case 'balanceSheet': return balanceSheet(store, ctx, params);
    case 'trial-balance': case 'trialBalance': return trialBalanceReport(store, ctx, params);
    case 'ar-ageing': case 'arAgeing': return ageing(store, ctx, params, 'ar');
    case 'ap-ageing': case 'apAgeing': return ageing(store, ctx, params, 'ap');
    case 'stock-valuation': case 'stockValuation': return stockValuation(store, ctx, params);
    case 'sales-by-product': case 'salesByProduct': return salesByProduct(store, ctx, params);
    case 'sales-by-customer': case 'salesByCustomer': return salesByCustomer(store, ctx, params);
    case 'custom': case 'builder': return customReport(store, ctx, params);
    case 'dashboard': {
      const m = dashboardMetrics(store, ctx.tenantId);
      const r = base(store, ctx, 'dashboard', 'Dashboard metrics', `As of ${m.asOf}`, {});
      r.columns = [{ key: 'metric', label: 'Metric' }, { key: 'valueMinor', label: 'Value', align: 'right', format: 'money' }];
      r.rows = Object.entries(m).filter(([k]) => k.endsWith('Minor')).map(([k, v]) => ({ metric: k.replace(/Minor$/, ''), valueMinor: v as number }));
      r.totals = {}; r.summary = [{ label: 'Revenue this month', valueMinor: m.revenueMonthMinor }, { label: 'Cash and bank', valueMinor: m.cashBankMinor }];
      return r;
    }
    case 'catalogue': {
      const r = base(store, ctx, 'catalogue', 'Report catalogue', 'Ready-made reports, all numbers live', {});
      r.columns = [{ key: 'title', label: 'Report' }, { key: 'module', label: 'Module' }, { key: 'description', label: 'What it shows' }, { key: 'cadence', label: 'Period' }];
      r.rows = REPORT_CATALOGUE.map((c) => ({ ...c }));
      return r;
    }
    default: throw err('NOT_FOUND', `Report ${key || '(none)'} not found`);
  }
}

const csvCell = (v: any) => {
  if (v === null || v === undefined) return '';
  let s = String(v);
  // Spreadsheet formula injection: a customer/product name starting with
  // = + - @ (or tab/CR) must stay text when the CSV is opened in Excel.
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
/** CSV with money as plain major-unit numbers (1234.50) so spreadsheets sum them. */
export function reportToCsv(report: Report): string {
  const lines = [report.columns.map((c) => csvCell(c.label)).join(',')];
  let lastGroup = '';
  for (const row of report.rows) {
    if (row._group && row._group !== lastGroup) { lastGroup = row._group; lines.push(csvCell(row._group)); }
    lines.push(report.columns.map((c) => {
      const v = row[c.key];
      if (c.format === 'money' && v !== null && v !== undefined) return (num(v) / 100).toFixed(2);
      return csvCell(v);
    }).join(','));
  }
  return lines.join('\n') + '\n';
}

/* ---------------- scheduled reports ---------------- */

function addPeriod(d: Date, frequency: string): Date {
  const out = new Date(d);
  if (frequency === 'weekly') out.setDate(out.getDate() + 7);
  else if (frequency === 'monthly') {
    // Clamp to the target month's last day (31 Jan -> 28 Feb, not 3 Mar).
    const dayOfMonth = out.getDate();
    out.setDate(1); out.setMonth(out.getMonth() + 1);
    const lastDay = new Date(out.getFullYear(), out.getMonth() + 1, 0).getDate();
    out.setDate(Math.min(dayOfMonth, lastDay));
  } else out.setDate(out.getDate() + 1);
  return out;
}
function nextRun(frequency: string, time: string, from = new Date()): string {
  const [h, m] = String(time || '07:30').split(':').map((x) => Number(x) || 0);
  const d = new Date(from); d.setHours(h, m, 0, 0);
  return (d <= from ? addPeriod(d, frequency) : d).toISOString();
}
/** Advance a stored nextRunAt by whole periods until it is in the future. */
function advanceRun(previousIso: string | null, frequency: string, time: string): string {
  const prev = previousIso ? new Date(previousIso) : null;
  if (!prev || Number.isNaN(prev.getTime())) return nextRun(frequency, time);
  let d = prev; const now = new Date();
  while (d <= now) d = addPeriod(d, frequency);
  return d.toISOString();
}

export function listScheduled(store: Store, ctx: Ctx) {
  requireCan(ctx, 'reports', 'view');
  return store.all('scheduledReports', ctx.tenantId)
    .sort((a: any, b: any) => String(a.nextRunAt || '').localeCompare(String(b.nextRunAt || '')));
}

export function scheduleReport(store: Store, ctx: Ctx, input: any) {
  requireCan(ctx, 'reports', 'create');
  const reportKey = reqString(input?.reportKey || input?.key, 'reportKey', 'Report');
  if (reportKey !== 'custom' && !REPORT_CATALOGUE.some((c) => c.key === reportKey))
    throw err('VALIDATION', `Unknown report ${reportKey}`, { reportKey: 'Choose a report from the catalogue' });
  // Reject bad input instead of silently scheduling something else.
  if (input?.frequency !== undefined && !['daily', 'weekly', 'monthly'].includes(input.frequency))
    throw err('VALIDATION', 'Frequency must be daily, weekly or monthly', { frequency: 'Choose daily, weekly or monthly' });
  if (input?.format !== undefined && !['csv', 'xls', 'pdf'].includes(input.format))
    throw err('VALIDATION', 'Format must be csv, xls or pdf', { format: 'Choose csv, xls or pdf' });
  const frequency = input?.frequency || 'weekly';
  const format = input?.format || 'csv';
  if (input?.time !== undefined && input.time !== '' && !/^([01]\d|2[0-3]):[0-5]\d$/.test(String(input.time)))
    throw err('VALIDATION', 'Time must be HH:MM (24-hour)', { time: 'Use HH:MM, for example 07:30' });
  const time = input?.time ? String(input.time) : '07:30';
  const recipients = [...new Set((Array.isArray(input?.recipients) ? input.recipients.map(String)
    : String(input?.recipients || '').split(/[,;]/)).map((x: string) => x.trim().toLowerCase()).filter(Boolean))];
  const badRecipient = (recipients as string[]).find((x) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x));
  if (badRecipient)
    throw err('VALIDATION', `“${badRecipient}” is not an email address`, { recipients: 'Check the email addresses' });
  // Dry-run the report now so a broken config/period fails at save time,
  // not silently at 07:30 on the first run.
  getReport(store, ctx, { key: reportKey,
    params: { ...(input?.params && typeof input.params === 'object' ? input.params : {}),
      ...(input?.config && typeof input.config === 'object' ? input.config : {}) } });
  const rec = store.insert('scheduledReports', {
    tenantId: ctx.tenantId, createdBy: ctx.userId,
    name: optString(input?.name, 'name') || REPORT_CATALOGUE.find((c) => c.key === reportKey)?.title || 'Custom report',
    reportKey, params: input?.params && typeof input.params === 'object' ? input.params : {},
    config: input?.config && typeof input.config === 'object' ? input.config : null,
    frequency, time, format, recipients, channel: optString(input?.channel, 'channel') || 'email',
    isActive: input?.isActive !== false, lastRunAt: null, lastStatus: null, nextRunAt: nextRun(frequency, time),
  });
  audit(store, ctx, 'scheduledReport.create', 'scheduledReport', rec.id, null, rec);
  return rec;
}

export function toggleScheduled(store: Store, ctx: Ctx, input: any) {
  requireCan(ctx, 'reports', 'create');
  const rec: any = store.must('scheduledReports', reqString(input?.id, 'id', 'Schedule'), ctx.tenantId, 'Scheduled report');
  const before = { ...rec };
  rec.isActive = input?.isActive !== undefined ? !!input.isActive : !rec.isActive;
  if (rec.isActive) rec.nextRunAt = nextRun(rec.frequency, rec.time);
  rec.updatedAt = new Date().toISOString();
  audit(store, ctx, 'scheduledReport.toggle', 'scheduledReport', rec.id, before, { ...rec });
  return rec;
}

export function deleteScheduled(store: Store, ctx: Ctx, input: any) {
  requireCan(ctx, 'reports', 'create');
  const id = reqString(input?.id, 'id', 'Schedule');
  const rec: any = store.must('scheduledReports', id, ctx.tenantId, 'Scheduled report');
  store.remove('scheduledReports', id, ctx.tenantId);
  audit(store, ctx, 'scheduledReport.delete', 'scheduledReport', id, rec, null);
  return { deleted: id };
}

/**
 * Run a schedule now: compute the report from live data and deliver it as
 * an in-app notification (email/WhatsApp transport is not wired in this
 * build, and the status says so rather than pretending it was emailed).
 */
export function runScheduled(store: Store, ctx: Ctx, input: any) {
  // Running mutates the schedule and sends notifications, so view-only
  // roles must not do it.
  requireCan(ctx, 'reports', 'create');
  const rec: any = store.must('scheduledReports', reqString(input?.id || input?.scheduledReportId, 'id', 'Schedule'),
    ctx.tenantId, 'Scheduled report');
  const report = getReport(store, ctx, { key: rec.reportKey, params: { ...(rec.params || {}), ...(rec.config || {}) } });
  const headline = report.summary.map((s) => `${s.label}: ${s.valueMinor !== undefined ? fmtMoney(s.valueMinor, report.currency) : s.value}`).join(' · ');
  // Notify the runner plus any recipient who is a user of this tenant
  // (matched by email through memberships); other recipients are stored
  // for email transport, which is not configured in this build.
  const memberIds = new Set(store.all('memberships', ctx.tenantId)
    .filter((m: any) => m.status === 'active').map((m: any) => m.userId));
  const recipientUserIds = (store.data.users || [])
    .filter((u: any) => memberIds.has(u.id)
      && (rec.recipients || []).includes(String(u.email || '').toLowerCase()))
    .map((u: any) => u.id);
  const notifyIds = [...new Set([ctx.userId, ...recipientUserIds])];
  const notifications = notifyIds.map((userId) => store.insert('notifications', {
    tenantId: ctx.tenantId, userId, createdBy: ctx.userId,
    type: 'report', kind: 'report', title: `${rec.name} is ready`,
    body: `${report.title} (${report.subtitle}). ${headline}. Open Reports to view or export it as ${String(rec.format || 'csv').toUpperCase()}.`,
    message: headline, reportKey: rec.reportKey, scheduledReportId: rec.id,
    recipients: rec.recipients || [], read: false, status: 'unread',
  }));
  const notification = notifications[0];
  const before = { ...rec };
  rec.lastRunAt = new Date().toISOString();
  rec.lastStatus = 'Delivered as in-app notification (email transport not configured)';
  // A manual run must not shift the rhythm: advance from the stored slot.
  rec.nextRunAt = advanceRun(rec.nextRunAt, rec.frequency, rec.time);
  rec.updatedAt = rec.lastRunAt;
  audit(store, ctx, 'scheduledReport.run', 'scheduledReport', rec.id, before, { ...rec });
  return { scheduled: rec, notification, notifications, report: { key: report.key, title: report.title, subtitle: report.subtitle,
    summary: report.summary, totals: report.totals, rowCount: report.rows.length } };
}

export const actions: Record<string, (store: Store, ctx: Ctx, input: any) => any> = {
  'reports.getReport': getReport,
  'reports.get': getReport,
  'reports.catalogue': (store, ctx) => { requireCan(ctx, 'reports', 'view'); return REPORT_CATALOGUE; },
  'reports.dashboardMetrics': (store, ctx) => { requireCan(ctx, 'reports', 'view'); return dashboardMetrics(store, ctx.tenantId); },
  'reports.listScheduled': listScheduled,
  'reports.scheduleReport': scheduleReport,
  'reports.schedule': scheduleReport,
  'reports.toggleScheduled': toggleScheduled,
  'reports.deleteScheduled': deleteScheduled,
  'reports.runScheduled': runScheduled,
};
