// Deterministic demo seed (docs/03 section 10, docs/09 section 3).
// Rehman Textile Mills (rehman) + Al-Noor Pharmacy (alnoor, isolation tenant).
// Direct inserts with balanced journal lines; fixed PRNG + fixed ids, so two
// runs produce byte-identical data. Money is integer minor units throughout.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ROLE_LABELS, ROLE_PERMISSIONS } from './permissions';
import { toMinor } from './money';
import { COLLECTIONS } from './types';
import type { Store } from './store';

// Coordinator-set demo password; documented in README only, never reported.
const DEMO_PASSWORD = 'TectonicDemo2026!';
export const demoPasswordHash = () =>
  crypto.createHash('sha256').update(DEMO_PASSWORD).digest('hex');

const MODULE_KEYS = ['finance', 'sales', 'inventory', 'purchasing', 'pos'] as const;
const MODULE_NAMES: Record<string, string> = {
  finance: 'Finance', sales: 'Sales', inventory: 'Inventory',
  purchasing: 'Purchasing', pos: 'Point of Sale',
};

// --- deterministic primitives -------------------------------------------------
let idCounter = 0;
const nextId = () =>
  `00000000-0000-4000-8000-${String(++idCounter).padStart(12, '0')}`;
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const iso = (d: string) => `${d}T09:00:00.000Z`;
const addDays = (d: string, n: number) => {
  const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
};
const monthDate = (y: number, m: number, day: number) =>
  `${y}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
// Six transaction months: Jul..Dec 2026 (FY 2026-27, July start).
const MONTHS = [7, 8, 9, 10, 11, 12].map((m) => ({ y: 2026, m }));

type AnyRec = Record<string, any>;

class SeedTenant {
  tenant: AnyRec;
  owner: AnyRec;
  users: Record<string, AnyRec> = {};
  roles: Record<string, AnyRec> = {};
  locations: AnyRec[] = [];
  warehouses: AnyRec[] = [];
  bins: AnyRec[] = [];
  accounts = new Map<string, AnyRec>();
  periods: AnyRec[] = [];
  products: AnyRec[] = [];
  customers: AnyRec[] = [];
  suppliers: AnyRec[] = [];
  registers: AnyRec[] = [];
  private seqs = new Map<string, number>();
  private levels = new Map<string, AnyRec>();
  rnd: () => number;

  constructor(private store: Store, tenantFields: AnyRec, seed: number) {
    this.rnd = mulberry32(seed);
    this.tenant = { id: nextId() };
    this.tenant = this.ins('tenants', { id: this.tenant.id, ...tenantFields, status: 'active' });
    this.owner = null as any;
  }
  get id() { return this.tenant.id; }
  ins(coll: string, rec: AnyRec): AnyRec {
    const at = rec.createdAt ?? (rec.date ? iso(rec.date) : rec.issueDate ? iso(rec.issueDate) : iso('2026-07-01'));
    const full = {
      id: nextId(), createdAt: at, updatedAt: at, custom: {}, ...rec,
      // Tenant tagging is not caller-controlled: a stray tenantId in rec must
      // never file a record under another tenant.
      tenantId: this.id,
    };
    // uomConversions/paymentAllocations are SQL tables (docs/03) but not
    // embedded-store collections (CONTRACTS); their data rides on the parent
    // record (product.uomConversions, payment.allocations) instead.
    if (!(coll in this.store.data)) return full;
    return this.store.insert(coll as any, full);
  }
  pick<T>(xs: T[]): T { return xs[Math.floor(this.rnd() * xs.length)]; }
  between(lo: number, hi: number) { return lo + this.rnd() * (hi - lo); }
  int(lo: number, hi: number) { return Math.floor(this.between(lo, hi + 1)); }

  numberFor(prefix: string, date: string): string {
    const year = Number(date.slice(0, 4));
    const key = `${prefix}|${year}`;
    const n = (this.seqs.get(key) ?? 0) + 1;
    this.seqs.set(key, n);
    if (prefix === 'JE') return `JE-${year}-${date.slice(5, 7)}-${String(n).padStart(4, '0')}`;
    return `${prefix}-${year}-${String(n).padStart(4, '0')}`;
  }
  flushSequences() {
    for (const [key, n] of [...this.seqs.entries()].sort()) {
      const [prefix, year] = key.split('|');
      this.ins('docSequences', { prefix, year: Number(year), next: n + 1 });
    }
  }
  periodFor(date: string) {
    return this.periods.find((p) => date >= p.startsOn && date <= p.endsOn) ?? null;
  }
  account(code: string): AnyRec {
    const a = this.accounts.get(code);
    if (!a) throw new Error(`seed: missing account ${code}`);
    return a;
  }
  /** Balanced posted journal entry + lines (direct insert, seed-only path). */
  post(date: string, memo: string, journal: string,
       lines: { code: string; debitMinor?: number; creditMinor?: number;
                partnerType?: string; partnerId?: string; description?: string }[],
       sourceType?: string, sourceId?: string): AnyRec {
    const debit = lines.reduce((s, l) => s + Math.round(l.debitMinor ?? 0), 0);
    const credit = lines.reduce((s, l) => s + Math.round(l.creditMinor ?? 0), 0);
    if (debit !== credit || debit <= 0) {
      throw new Error(`seed: unbalanced entry "${memo}" ${debit} <> ${credit}`);
    }
    const entry = this.ins('journalEntries', {
      number: this.numberFor('JE', date), journal, date,
      periodId: this.periodFor(date)?.id ?? null, memo, status: 'posted',
      sourceType: sourceType ?? null, sourceId: sourceId ?? null,
      reversedById: null, postedAt: iso(date), postedBy: this.owner?.id ?? null,
      createdBy: this.owner?.id ?? null, currency: 'PKR',
      totalDebitMinor: debit, totalCreditMinor: credit,
    });
    // Drop zero lines (e.g. input tax on an all zero-rated bill): the SQL
    // check (debit = 0) <> (credit = 0) forbids them.
    lines.filter((l) => Math.round(l.debitMinor ?? 0) + Math.round(l.creditMinor ?? 0) > 0)
      .forEach((l, i) => {
      const a = this.account(l.code);
      const d = Math.round(l.debitMinor ?? 0), c = Math.round(l.creditMinor ?? 0);
      this.ins('journalLines', {
        entryId: entry.id, journalEntryId: entry.id, lineNo: i + 1,
        accountId: a.id, accountCode: a.code, accountName: a.name,
        debitMinor: d, creditMinor: c, currency: 'PKR', fxRate: 1,
        amountBaseMinor: d - c, description: l.description ?? memo,
        partnerType: l.partnerType ?? null, partnerId: l.partnerId ?? null,
        locationId: this.locations[0]?.id ?? null, date, status: 'posted',
      });
    });
    return entry;
  }
  available(product: AnyRec, warehouse: AnyRec): number {
    return this.levels.get(`${product.id}|${warehouse.id}`)?.qty ?? 0;
  }
  avgCostMinor(product: AnyRec, warehouse: AnyRec): number {
    return this.levels.get(`${product.id}|${warehouse.id}`)?.avgCostMinor ?? product.costMinor;
  }
  private level(product: AnyRec, warehouse: AnyRec): AnyRec {
    const key = `${product.id}|${warehouse.id}`;
    let lv = this.levels.get(key);
    if (!lv) {
      const bin = this.bins.find((b) => b.warehouseId === warehouse.id) ?? null;
      lv = this.ins('stockLevels', {
        productId: product.id, warehouseId: warehouse.id, binId: bin?.id ?? null,
        lotId: null, qty: 0, avgCostMinor: product.costMinor, valueMinor: 0,
      });
      this.levels.set(key, lv);
    }
    return lv;
  }
  move(date: string, product: AnyRec, warehouse: AnyRec, deltaQty: number,
       unitCostMinor: number, sourceType: string, sourceId?: string,
       kind: 'in' | 'out' | 'transfer' | 'adjustment' = deltaQty >= 0 ? 'in' : 'out'): AnyRec {
    const lv = this.level(product, warehouse);
    const qty = Math.round(deltaQty * 10000) / 10000;
    if (qty < 0 && lv.qty + qty < 0) throw new Error(`seed: negative stock ${product.sku}`);
    if (qty > 0 && lv.qty + qty > 0) {
      lv.avgCostMinor = Math.round(
        (lv.qty * lv.avgCostMinor + qty * unitCostMinor) / (lv.qty + qty));
    }
    lv.qty = Math.round((lv.qty + qty) * 10000) / 10000;
    lv.valueMinor = Math.round(lv.qty * lv.avgCostMinor);
    lv.updatedAt = iso(date);
    return this.ins('stockMoves', {
      number: this.numberFor('MV', date), productId: product.id,
      warehouseId: warehouse.id, binId: lv.binId, lotId: null,
      qty, qtyBase: qty, direction: kind, unitCostMinor,
      totalCostMinor: Math.round(Math.abs(qty) * unitCostMinor),
      sourceType, sourceId: sourceId ?? null, status: 'done', date,
    });
  }
  /** Issue up to qty (capped at on-hand); returns actual qty + COGS minor. */
  issue(date: string, product: AnyRec, warehouse: AnyRec, qty: number,
        sourceType: string, sourceId?: string): { qty: number; costMinor: number } {
    const lv = this.level(product, warehouse);
    const actual = Math.min(qty, lv.qty);
    if (actual <= 0) return { qty: 0, costMinor: 0 };
    const unit = lv.avgCostMinor;
    this.move(date, product, warehouse, -actual, unit, sourceType, sourceId, 'out');
    return { qty: actual, costMinor: Math.round(actual * unit) };
  }
}

// --- shared builders ----------------------------------------------------------
function buildRolesUsers(t: SeedTenant, people: { role: string; name: string; email: string; locationIds?: string[] }[]) {
  for (const role of Object.keys(ROLE_PERMISSIONS)) {
    t.roles[role] = t.ins('roles', {
      key: role, name: ROLE_LABELS[role] ?? role, isSystem: true,
      permissions: JSON.parse(JSON.stringify(ROLE_PERMISSIONS[role])),
    });
  }
  for (const p of people) {
    const user = t.ins('users', {
      email: p.email, name: p.name, locale: 'en', status: 'active',
      passwordHash: demoPasswordHash(), roleKey: p.role,
    });
    t.users[p.role] = user;
    if (p.role === 'owner') { t.owner = user; t.tenant.ownerId = user.id; }
    t.ins('memberships', {
      userId: user.id, roleId: t.roles[p.role].id, roleKey: p.role,
      status: 'active',
      locationIds: p.locationIds ?? t.locations.map((l) => l.id),
    });
  }
}

const CHART: [string, string, string, string | null, string | null, boolean][] = [
  ['1000', 'Assets', 'asset', null, null, false],
  ['1100', 'Current assets', 'asset', null, '1000', false],
  ['1110', 'Cash in hand', 'asset', 'cash', '1100', true],
  ['1115', 'Petty cash', 'asset', 'cash', '1100', true],
  ['1120', 'Bank', 'asset', 'bank', '1100', true],
  ['1125', 'Bank - savings', 'asset', 'bank', '1100', true],
  ['1130', 'Accounts receivable', 'asset', 'ar', '1100', true],
  ['1135', 'Advances to suppliers', 'asset', 'advance', '1100', true],
  ['1140', 'Inventory', 'asset', 'inventory', '1100', true],
  ['1150', 'Input sales tax', 'asset', 'input_tax', '1100', true],
  ['1160', 'Prepaid expenses', 'asset', 'prepaid', '1100', true],
  ['1170', 'Other receivables', 'asset', 'other_receivable', '1100', true],
  ['1200', 'Fixed assets', 'asset', null, '1000', false],
  ['1210', 'Plant and machinery', 'asset', 'fixed_asset', '1200', true],
  ['1220', 'Furniture and fixtures', 'asset', 'fixed_asset', '1200', true],
  ['1230', 'Vehicles', 'asset', 'fixed_asset', '1200', true],
  ['1240', 'Accumulated depreciation', 'asset', 'accumulated_depreciation', '1200', true],
  ['2000', 'Liabilities', 'liability', null, null, false],
  ['2100', 'Current liabilities', 'liability', null, '2000', false],
  ['2110', 'Accounts payable', 'liability', 'ap', '2100', true],
  ['2120', 'Goods received not invoiced', 'liability', 'grni', '2100', true],
  ['2130', 'Sales tax payable', 'liability', 'tax_payable', '2100', true],
  ['2140', 'Salaries payable', 'liability', 'salaries_payable', '2100', true],
  ['2150', 'Withholding tax payable', 'liability', 'wht_payable', '2100', true],
  ['2160', 'Customer advances', 'liability', 'customer_advance', '2100', true],
  ['2200', 'Long-term liabilities', 'liability', null, '2000', false],
  ['2210', 'Long-term loan', 'liability', 'loan', '2200', true],
  ['2220', 'Director loan', 'liability', 'loan', '2200', true],
  ['3000', 'Equity', 'equity', null, null, false],
  ['3110', 'Owner capital', 'equity', 'capital', '3000', true],
  ['3120', 'Retained earnings', 'equity', 'retained_earnings', '3000', true],
  ['3130', 'Drawings', 'equity', 'drawings', '3000', true],
  ['4000', 'Income', 'income', null, null, false],
  ['4110', 'Sales revenue', 'income', 'sales', '4000', true],
  ['4120', 'POS sales', 'income', 'pos_sales', '4000', true],
  ['4130', 'Export sales', 'income', 'sales_export', '4000', true],
  ['4140', 'Other income', 'income', 'other_income', '4000', true],
  ['5000', 'Cost of sales', 'expense', null, null, false],
  ['5110', 'Cost of goods sold', 'expense', 'cogs', '5000', true],
  ['5120', 'Inventory adjustment', 'expense', 'inventory_adjustment', '5000', true],
  ['5130', 'Freight inward', 'expense', 'freight_inward', '5000', true],
  ['5140', 'Power and fuel', 'expense', 'power_fuel', '5000', true],
  ['5150', 'Production wages', 'expense', 'production_wages', '5000', true],
  ['5160', 'Stores and spares consumed', 'expense', 'stores_consumed', '5000', true],
  ['6000', 'Operating expenses', 'expense', null, null, false],
  ['6110', 'Rent', 'expense', 'rent', '6000', true],
  ['6120', 'Salaries', 'expense', 'salaries', '6000', true],
  ['6130', 'Utilities', 'expense', 'utilities', '6000', true],
  ['6140', 'Transport', 'expense', 'transport', '6000', true],
  ['6150', 'Other expenses', 'expense', 'other_expense', '6000', true],
  ['6160', 'Discount allowed', 'expense', 'discount_allowed', '6000', true],
  ['6170', 'Bank charges', 'expense', 'bank_charges', '6000', true],
  ['6180', 'Repairs and maintenance', 'expense', 'repairs', '6000', true],
  ['6190', 'Insurance', 'expense', 'insurance', '6000', true],
  ['6200', 'Marketing', 'expense', 'marketing', '6000', true],
  ['6210', 'Office expenses', 'expense', 'office', '6000', true],
  ['6220', 'Professional fees', 'expense', 'professional_fees', '6000', true],
  ['6230', 'Depreciation', 'expense', 'depreciation', '6000', true],
  ['6240', 'Interest expense', 'expense', 'interest', '6000', true],
  ['6250', 'Communication', 'expense', 'communication', '6000', true],
  ['6260', 'Travel', 'expense', 'travel', '6000', true],
];

function buildChart(t: SeedTenant, onlyCodes?: string[]) {
  for (const [code, name, type, subtype, parentCode, isPostable] of CHART) {
    if (onlyCodes && !onlyCodes.includes(code)) continue;
    const a = t.ins('accounts', {
      code, name, type, subtype, parentCode,
      parentId: parentCode && t.accounts.has(parentCode) ? t.accounts.get(parentCode)!.id : null,
      currency: 'PKR', isPostable, isActive: true,
    });
    t.accounts.set(code, a);
  }
}

function buildPeriods(t: SeedTenant) {
  // FY Jul-Jun. Prior FY (2025-26) locked; seed FY (2026-27) open. Fixed
  // years only: reading the wall clock here made two seeds run in different
  // fiscal years produce different data, breaking byte-identical reseeds.
  for (const fy of [2025, 2026]) {
    for (let p = 1; p <= 12; p++) {
      const m = ((6 + p - 1) % 12) + 1; // period 1 = July
      const y = m >= 7 ? fy : fy + 1;
      const startsOn = monthDate(y, m, 1);
      const endsOn = addDays(monthDate(m === 12 ? y + 1 : y, m === 12 ? 1 : m + 1, 1), -1);
      t.periods.push(t.ins('fiscalPeriods', {
        year: fy, period: p, fiscalYear: `${fy}-${String(fy + 1).slice(2)}`,
        calendarYear: y, calendarMonth: m, startsOn, endsOn,
        status: fy <= 2025 ? 'locked' : 'open',
      }));
    }
  }
}

function loadModuleSpec(key: string): AnyRec | null {
  // Repo-relative only: a cwd-relative lookup made the seeded spec depend on
  // where the process was launched from.
  const roots: string[] = [];
  try { roots.push(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')); } catch { /* bundled */ }
  for (const root of roots) {
    const base = path.join(root, 'packages', 'modules');
    const candidates = [
      path.join(base, key, 'spec.json'),
      path.join(base, 'src', key, 'spec.json'),
    ];
    try {
      for (const dir of fs.readdirSync(base).sort()) candidates.push(path.join(base, dir, 'spec.json'));
    } catch { /* modules not built yet */ }
    for (const file of candidates) {
      try {
        const spec = JSON.parse(fs.readFileSync(file, 'utf8'));
        if (spec && spec.key === key) return spec;
      } catch { /* keep looking */ }
    }
  }
  return null;
}

const MINIMAL_ENTITIES: Record<string, [string, string, string][]> = {
  finance: [['account', 'Account', 'accounts'], ['journal_entry', 'Journal entry', 'journal_entries']],
  sales: [['customer', 'Customer', 'customers'], ['invoice', 'Invoice', 'invoices']],
  inventory: [['product', 'Product', 'products'], ['stock_move', 'Stock move', 'stock_moves']],
  purchasing: [['supplier', 'Supplier', 'suppliers'], ['purchase_order', 'Purchase order', 'purchase_orders']],
  pos: [['register', 'Register', 'registers'], ['pos_order', 'POS order', 'pos_orders']],
};
function minimalSpec(key: string): AnyRec {
  const settings: Record<string, AnyRec> = {
    finance: { fiscal_year_start_month: 7, base_currency: 'PKR' },
    sales: { credit_terms_days: 30 },
    inventory: { track_lots: true, allow_negative: false, bale_kg: 170 },
    purchasing: { approval_threshold: 500000, approval_threshold_minor: toMinor(500000) },
    pos: { offline: true },
  };
  return {
    key, version: 1, library_version: '1.0.0', name: MODULE_NAMES[key],
    icon: key, settings: settings[key] ?? {},
    entities: (MINIMAL_ENTITIES[key] ?? []).map(([k, label, table]) => ({
      key: k, label, plural: `${label}s`, table, id_prefix: null,
      fields: [{ key: 'name', label: 'Name', type: 'text', required: true, system: true }],
      list: { columns: ['name'], filters: [], search: ['name'] },
      form: { sections: [{ title: 'Basics', fields: ['name'] }] },
    })),
    workflows: [], pages: [], reports: [], permissions: [],
  };
}

function buildModules(t: SeedTenant) {
  for (const key of MODULE_KEYS) {
    t.ins('moduleInstalls', {
      moduleKey: key, key, status: 'active', installedVersion: 1, version: 1,
      installedAt: iso('2026-07-01'),
    });
    const found = loadModuleSpec(key);
    const spec = found ? { ...found, key, version: 1 } : minimalSpec(key);
    t.ins('moduleSpecs', {
      moduleKey: key, version: 1, spec, patch: null, parentVersion: null,
      authorType: 'system', authorId: null, approvedBy: t.owner?.id ?? null,
      approvedAt: iso('2026-07-01'), checks: { valid: true },
      note: found ? 'Library spec v1' : 'Minimal spec v1 (library spec not present at seed time)',
    });
  }
  t.tenant.installedModules = [...MODULE_KEYS];
}

function buildUoms(t: SeedTenant, codes: [string, string][]) {
  for (const [code, name] of codes) t.ins('uoms', { code, name, symbol: code });
}

// --- Rehman Textile Mills -----------------------------------------------------
// [sku, name, category, baseUom, costRs, saleRs, taxRate, trackLots]
const REHMAN_PRODUCTS: [string, string, string, string, number, number, number, boolean][] = [
  ['RAW-CTN-MLT', 'Multan cotton bale', 'Raw cotton', 'kg', 365, 395, 0, true],
  ['RAW-CTN-SND', 'Sindh cotton bale', 'Raw cotton', 'kg', 352, 382, 0, true],
  ['RAW-CTN-PNJ', 'Punjab cotton bale', 'Raw cotton', 'kg', 358, 388, 0, true],
  ['RAW-CTN-ORG', 'Organic cotton bale', 'Raw cotton', 'kg', 470, 520, 0, true],
  ['RAW-CTN-LNT', 'Cotton lint', 'Raw cotton', 'kg', 372, 402, 0, true],
  ['RAW-CTN-WST', 'Cotton waste', 'Raw cotton', 'kg', 95, 120, 0, false],
  ['YRN-20C', 'Yarn 20s carded', 'Yarn', 'kg', 520, 585, 0.18, true],
  ['YRN-20CM', 'Yarn 20s combed', 'Yarn', 'kg', 565, 635, 0.18, true],
  ['YRN-30C', 'Yarn 30s carded', 'Yarn', 'kg', 575, 645, 0.18, true],
  ['YRN-30CM', 'Yarn 30s combed', 'Yarn', 'kg', 625, 700, 0.18, true],
  ['YRN-40CM', 'Yarn 40s combed', 'Yarn', 'kg', 690, 775, 0.18, true],
  ['YRN-40CP', 'Yarn 40s compact', 'Yarn', 'kg', 745, 835, 0.18, true],
  ['YRN-16OE', 'Yarn 16s open-end', 'Yarn', 'kg', 455, 512, 0.18, true],
  ['YRN-24BL', 'Yarn 24s blended', 'Yarn', 'kg', 498, 560, 0.18, true],
  ['GRG-SHT', 'Greige sheeting 76x68', 'Greige fabric', 'm', 168, 198, 0.18, true],
  ['GRG-POP', 'Greige poplin', 'Greige fabric', 'm', 142, 168, 0.18, true],
  ['GRG-TWL', 'Greige twill', 'Greige fabric', 'm', 185, 218, 0.18, true],
  ['GRG-CNV', 'Greige canvas', 'Greige fabric', 'm', 215, 252, 0.18, true],
  ['GRG-LWN', 'Greige lawn', 'Greige fabric', 'm', 118, 140, 0.18, true],
  ['GRG-DRL', 'Greige drill', 'Greige fabric', 'm', 196, 230, 0.18, true],
  ['DYD-POP-NVY', 'Dyed poplin navy', 'Dyed fabric', 'm', 235, 285, 0.18, true],
  ['DYD-POP-WHT', 'Dyed poplin white', 'Dyed fabric', 'm', 222, 268, 0.18, true],
  ['DYD-POP-BLK', 'Dyed poplin black', 'Dyed fabric', 'm', 238, 288, 0.18, true],
  ['DYD-LWN-PRT', 'Printed lawn', 'Dyed fabric', 'm', 205, 255, 0.18, true],
  ['DYD-TWL-KHK', 'Dyed twill khaki', 'Dyed fabric', 'm', 268, 322, 0.18, true],
  ['DYD-SHT-BLC', 'Bleached sheeting', 'Dyed fabric', 'm', 248, 298, 0.18, true],
  ['DYD-CNV-OLV', 'Dyed canvas olive', 'Dyed fabric', 'm', 295, 355, 0.18, true],
  ['DYD-SHR', 'Finished shirting', 'Dyed fabric', 'm', 262, 318, 0.18, true],
  ['CHM-DYE-NVY', 'Reactive dye navy', 'Chemicals', 'kg', 1450, 1650, 0.18, true],
  ['CHM-CST', 'Caustic soda', 'Chemicals', 'kg', 185, 220, 0.18, false],
  ['CHM-H2O2', 'Hydrogen peroxide', 'Chemicals', 'litre', 165, 198, 0.18, false],
  ['CHM-STH', 'Sizing starch', 'Chemicals', 'kg', 128, 155, 0.18, false],
  ['CHM-SFT', 'Fabric softener', 'Chemicals', 'litre', 420, 495, 0.18, false],
  ['CHM-BLP', 'Bleaching powder', 'Chemicals', 'kg', 142, 172, 0.18, false],
  ['CHM-SDA', 'Soda ash', 'Chemicals', 'kg', 118, 145, 0.18, false],
  ['CHM-ACE', 'Acetic acid', 'Chemicals', 'litre', 235, 280, 0.18, false],
  ['PKG-PPB', 'PP packing bags', 'Packing', 'pcs', 85, 110, 0.18, false],
  ['PKG-CTN', 'Export cartons', 'Packing', 'pcs', 240, 300, 0.18, false],
  ['PKG-PLY', 'Poly bags', 'Packing', 'pcs', 12, 18, 0.18, false],
  ['PKG-CNE', 'Yarn cones', 'Packing', 'pcs', 28, 38, 0.18, false],
];
const CUSTOMER_NAMES: [string, string][] = [
  ['Al-Karam Garments', 'Lahore'], ['Chenab Apparel', 'Faisalabad'],
  ['Madina Textile Traders', 'Lahore'], ['Ravi Exports', 'Lahore'],
  ['Sialkot Stitch Co', 'Sialkot'], ['Indus Home Textiles', 'Karachi'],
  ['Punjab Fabrics', 'Faisalabad'], ['Noor Garment House', 'Multan'],
  ['City Cloth Merchants', 'Gujranwala'], ['Falcon Apparel', 'Lahore'],
  ['Shalimar Textiles', 'Lahore'], ['Crescent Weaving', 'Faisalabad'],
  ['Bismillah Traders', 'Multan'], ['Oceanic Exports', 'Karachi'],
  ['Zainab Boutique Supply', 'Lahore'], ['Harappa Home Linen', 'Lahore'],
  ['Sitara Garments', 'Faisalabad'], ['Mehran Cloth House', 'Multan'],
  ['Pak Punjab Traders', 'Gujranwala'], ['Rosewood Apparel', 'Karachi'],
  ['Anarkali Fabrics', 'Lahore'], ['Kohinoor Textile Mart', 'Faisalabad'],
  ['Delta Stitching', 'Sialkot'], ['Green Valley Exports', 'Lahore'],
  ['United Weavers', 'Faisalabad'],
];
const SUPPLIER_NAMES: [string, string, string][] = [
  ['Multan Cotton Ginners', 'Multan', 'Raw cotton'], ['Sindh Cotton Corporation', 'Sukkur', 'Raw cotton'],
  ['Punjab Kapas Traders', 'Vehari', 'Raw cotton'], ['Chenab Ginning Factory', 'Multan', 'Raw cotton'],
  ['Sitara Chemicals', 'Faisalabad', 'Chemicals'], ['Nimir Industrial Chemicals', 'Lahore', 'Chemicals'],
  ['DyStar Pakistan', 'Karachi', 'Chemicals'], ['Archroma Pakistan', 'Karachi', 'Chemicals'],
  ['Pak Pack Industries', 'Lahore', 'Packing'], ['Faisalabad Carton Co', 'Faisalabad', 'Packing'],
  ['Interloop Yarn Trading', 'Faisalabad', 'Yarn'], ['Crescent Bahuman Yarn', 'Pindi Bhattian', 'Yarn'],
];

function buildRehman(store: Store) {
  const t = new SeedTenant(store, {
    name: 'Rehman Textile Mills', slug: 'rehman', businessType: 'manufacturing',
    country: 'PK', currency: 'PKR', baseCurrency: 'PKR',
    fiscalYearStartMonth: 7, timezone: 'Asia/Karachi', plan: 'growth',
    settings: {
      currency: 'PKR', fiscalYearStartMonth: 7, timezone: 'Asia/Karachi',
      allowNegative: false,
      inventory: { allow_negative: false, allowNegative: false, trackLots: true, baleKg: 170 },
      purchasing: { approvalThresholdMinor: toMinor(500000), approval_threshold: 500000 },
      sales: { defaultTermsDays: 30 }, pos: { offline: true },
      tax: { salesTaxRate: 0.18 },
    },
    installedModules: [...MODULE_KEYS],
  }, 20260701);

  const mill = t.ins('locations', { name: 'Mill - Faisalabad', kind: 'factory', city: 'Faisalabad', address: 'Mill Road, Faisalabad', isDefault: true });
  const shop = t.ins('locations', { name: 'Shop - Lahore', kind: 'store', city: 'Lahore', address: 'Azam Cloth Market, Lahore', isDefault: false });
  t.locations = [mill, shop];
  buildRolesUsers(t, [
    { role: 'owner', name: 'Ayesha Raza', email: 'owner@rehman.example' },
    { role: 'manager', name: 'Bilal Ahmed', email: 'manager@rehman.example' },
    { role: 'accountant', name: 'Fatima Khan', email: 'accountant@rehman.example' },
    { role: 'cashier', name: 'Usman Ali', email: 'cashier@rehman.example', locationIds: [shop.id] },
    { role: 'storekeeper', name: 'Hassan Raza', email: 'storekeeper@rehman.example', locationIds: [mill.id] },
    { role: 'viewer', name: 'Sara Iqbal', email: 'viewer@rehman.example' },
  ]);
  buildChart(t);
  buildPeriods(t);
  buildModules(t);
  t.ins('businessProfiles', {
    version: 1, sourceConversationId: null,
    profile: {
      businessType: 'manufacturing', industry: 'textile', city: 'Faisalabad',
      employees: 48, currency: 'PKR', fiscalYearStartMonth: 7,
      buys: 'cotton bales from Multan (1 bale = 170 kg)', sells: 'yarn and fabric, wholesale on 30-day credit',
      locations: ['Mill - Faisalabad', 'Shop - Lahore'], trackLots: true,
      poApprovalThreshold: 500000, modules: [...MODULE_KEYS],
    },
  });
  buildUoms(t, [['kg', 'Kilogram'], ['bale', 'Cotton bale (170 kg)'], ['m', 'Metre'],
    ['roll', 'Fabric roll'], ['pcs', 'Pieces'], ['litre', 'Litre'], ['bag', 'Bag'], ['cone', 'Cone']]);

  const whMill = t.ins('warehouses', { name: 'Mill warehouse', code: 'WH-MILL', locationId: mill.id, isDefault: true, status: 'active' });
  const whRaw = t.ins('warehouses', { name: 'Raw material store', code: 'WH-RAW', locationId: mill.id, isDefault: false, status: 'active' });
  const whShop = t.ins('warehouses', { name: 'Shop warehouse', code: 'WH-SHOP', locationId: shop.id, isDefault: false, status: 'active' });
  t.warehouses = [whMill, whRaw, whShop];
  for (const wh of t.warehouses) {
    for (const code of ['A-01', 'A-02', 'B-01', 'B-02']) {
      t.bins.push(t.ins('bins', { warehouseId: wh.id, code, name: `${wh.name} ${code}` }));
    }
  }
  t.registers = [
    t.ins('registers', { locationId: shop.id, warehouseId: whShop.id, name: 'Lahore shop register', status: 'active' }),
    t.ins('registers', { locationId: mill.id, warehouseId: whMill.id, name: 'Mill sales counter', status: 'active' }),
  ];

  REHMAN_PRODUCTS.forEach(([sku, name, category, baseUom, cost, sale, taxRate, trackLots], i) => {
    const conversions = category === 'Raw cotton'
      ? [{ uom: 'bale', factor: 170 }, { uom: 'kg', factor: 1 }]
      : baseUom === 'm' ? [{ uom: 'roll', factor: 100 }, { uom: 'm', factor: 1 }]
      : category === 'Chemicals' ? [{ uom: 'bag', factor: 25 }, { uom: baseUom, factor: 1 }]
      : [{ uom: baseUom, factor: 1 }];
    const p = t.ins('products', {
      sku, name, kind: category === 'Packing' ? 'consumable' : 'stock', category,
      categoryId: null, baseUom, barcode: `896400${String(100000 + i)}`,
      costMethod: 'avg', trackLots, reorderPoint: category === 'Raw cotton' ? 17000 : 500,
      reorderQty: category === 'Raw cotton' ? 34000 : 1000,
      salePriceMinor: toMinor(['Yarn', 'Greige fabric', 'Dyed fabric'].includes(category) ? sale * 1.12 : sale), costMinor: toMinor(cost), taxRate,
      status: 'active', uomConversions: conversions,
    });
    t.products.push(p);
    for (const c of conversions) {
      t.ins('uomConversions', { productId: p.id, fromUom: c.uom, toUom: baseUom, factor: c.factor });
    }
    if (trackLots) {
      t.ins('lots', { productId: p.id, code: `LOT-2026-${String(i + 1).padStart(3, '0')}`, expiry: null, receivedOn: '2026-07-01' });
    }
  });
  CUSTOMER_NAMES.forEach(([name, city], i) => {
    const c = t.ins('customers', {
      code: `CUST-${String(i + 1).padStart(3, '0')}`, name, city,
      phone: `03${String(20 + (i % 25))}-${String(1000000 + i * 137)}`,
      email: `accounts@${name.toLowerCase().replace(/[^a-z]+/g, '')}.example`,
      ntn: `${String(1000000 + i * 7919)}-${i % 10}`, address: `${city}, Pakistan`,
      creditLimitMinor: toMinor(1500000 + (i % 6) * 750000),
      paymentTermsDays: [15, 30, 30, 45][i % 4], status: 'active',
    });
    t.customers.push(c);
    t.ins('contacts', { customerId: c.id, supplierId: null, name: `${name} accounts`, phone: c.phone, email: c.email, role: 'Accounts', isPrimary: true });
  });
  SUPPLIER_NAMES.forEach(([name, city, category], i) => {
    const s = t.ins('suppliers', {
      code: `SUP-${String(i + 1).padStart(3, '0')}`, name, city, category,
      phone: `03${String(30 + (i % 20))}-${String(2000000 + i * 211)}`,
      email: `sales@${name.toLowerCase().replace(/[^a-z]+/g, '')}.example`,
      ntn: `${String(2000000 + i * 104729)}-${i % 10}`, address: `${city}, Pakistan`,
      paymentTermsDays: [15, 30, 45][i % 3], currency: 'PKR', status: 'active',
    });
    t.suppliers.push(s);
  });

  // Opening stock (1 Jul 2026) sized so six months of sales never go negative.
  let openingInventoryMinor = 0;
  for (const p of t.products) {
    const targetRs = p.category === 'Raw cotton' ? 2600000
      : p.category === 'Yarn' || p.category === 'Dyed fabric' ? 3900000
      : p.category === 'Greige fabric' ? 2900000 : 700000;
    const qty = Math.max(10, Math.round(targetRs / (p.costMinor / 100)));
    const wh = p.category === 'Raw cotton' || p.category === 'Chemicals' ? whRaw : whMill;
    t.move('2026-07-01', p, wh, qty, p.costMinor, 'opening');
    openingInventoryMinor += Math.round(qty * p.costMinor);
    if (p.category === 'Dyed fabric' || p.category === 'Greige fabric') {
      const shopQty = Math.round(qty * 0.04);
      t.move('2026-07-01', p, whShop, shopQty, p.costMinor, 'opening');
      openingInventoryMinor += Math.round(shopQty * p.costMinor);
    }
  }
  const cashMinor = toMinor(1500000), bankMinor = toMinor(9000000);
  const plantMinor = toMinor(26000000), loanMinor = toMinor(10000000);
  t.post('2026-07-01', 'Opening balances', 'GJ', [
    { code: '1110', debitMinor: cashMinor }, { code: '1120', debitMinor: bankMinor },
    { code: '1140', debitMinor: openingInventoryMinor },
    { code: '1210', debitMinor: plantMinor },
    { code: '2210', creditMinor: loanMinor },
    { code: '3110', creditMinor: cashMinor + bankMinor + openingInventoryMinor + plantMinor - loanMinor },
  ], 'opening');

  const sellable = t.products.filter((p) => ['Yarn', 'Greige fabric', 'Dyed fabric'].includes(p.category));
  const posProducts = t.products.filter((p) => ['Greige fabric', 'Dyed fabric'].includes(p.category));
  const purchasable = t.products.filter((p) => ['Raw cotton', 'Chemicals', 'Packing', 'Yarn'].includes(p.category));
  const invoices: AnyRec[] = [];
  let taxOutMinor = 0, taxInMinor = 0;

  MONTHS.forEach(({ y, m }, mi) => {
    const growth = 1 + mi * 0.06;
    // --- Purchasing: PO -> GRN -> bill -> payment ---------------------------
    for (let i = 0; i < 6; i++) {
      const supplier = t.pick(t.suppliers);
      const orderDate = monthDate(y, m, t.int(2, 24));
      const lines: AnyRec[] = [];
      let subtotal = 0;
      const po = t.ins('purchaseOrders', {
        number: t.numberFor('PO', orderDate), supplierId: supplier.id,
        status: 'billed', orderDate, expectedDate: addDays(orderDate, 7),
        subtotalMinor: 0, taxMinor: 0, totalMinor: 0,
        approvalThresholdMinor: toMinor(500000),
      });
      for (let j = 0; j < t.int(2, 3); j++) {
        const pool = purchasable.filter((p) => p.category === supplier.category);
        const p = t.pick(pool.length ? pool : purchasable);
        const qty = p.category === 'Raw cotton' ? 170 * t.int(3, 9)
          : p.baseUom === 'pcs' ? t.int(100, 600) : Math.round(t.between(150, 700) * growth);
        const priceMinor = Math.round(p.costMinor * t.between(0.97, 1.03));
        const lineTotal = Math.round(qty * priceMinor);
        subtotal += lineTotal;
        lines.push(t.ins('poLines', {
          purchaseOrderId: po.id, productId: p.id, description: p.name, qty,
          receivedQty: qty, uom: p.baseUom,
          qtyBase: qty, priceMinor, taxRate: p.taxRate, lineTotalMinor: lineTotal,
        }));
      }
      const tax = lines.reduce((sum, l) => sum + Math.round(l.lineTotalMinor * l.taxRate), 0);
      taxInMinor += tax;
      Object.assign(po, { subtotalMinor: subtotal, taxMinor: tax, totalMinor: subtotal + tax });
      const receiptDate = addDays(orderDate, t.int(3, 6));
      const grn = t.ins('goodsReceipts', {
        number: t.numberFor('GRN', receiptDate), purchaseOrderId: po.id,
        supplierId: supplier.id, warehouseId: whRaw.id, status: 'received', receiptDate,
      });
      for (const l of lines) {
        const p = t.products.find((x) => x.id === l.productId)!;
        const wh = p.category === 'Yarn' ? whMill : whRaw;
        t.ins('grnLines', {
          goodsReceiptId: grn.id, poLineId: l.id, productId: p.id, qty: l.qty,
          lotId: null, lotCode: p.trackLots ? `LOT-${receiptDate.slice(0, 7)}-${p.sku}` : null,
          unitCostMinor: l.priceMinor,
        });
        t.move(receiptDate, p, wh, l.qty, l.priceMinor, 'goods_receipt', grn.id);
      }
      t.post(receiptDate, `Goods received ${grn.number}`, 'INV', [
        { code: '1140', debitMinor: subtotal },
        { code: '2120', creditMinor: subtotal, partnerType: 'supplier', partnerId: supplier.id },
      ], 'goods_receipt', grn.id);
      const billDate = addDays(receiptDate, 1);
      const bill = t.ins('supplierBills', {
        number: t.numberFor('BILL', billDate), supplierId: supplier.id,
        purchaseOrderId: po.id, goodsReceiptId: grn.id, status: 'paid',
        matchStatus: 'matched', issueDate: billDate,
        dueDate: addDays(billDate, supplier.paymentTermsDays),
        subtotalMinor: subtotal, taxMinor: tax, totalMinor: subtotal + tax, paidMinor: 0,
      });
      for (const l of lines) {
        t.ins('billLines', {
          billId: bill.id, productId: l.productId, description: l.description,
          qty: l.qty, priceMinor: l.priceMinor, taxRate: l.taxRate, lineTotalMinor: l.lineTotalMinor,
        });
      }
      t.post(billDate, `Supplier bill ${bill.number}`, 'AP', [
        { code: '2120', debitMinor: subtotal, partnerType: 'supplier', partnerId: supplier.id },
        { code: '1150', debitMinor: tax },
        { code: '2110', creditMinor: subtotal + tax, partnerType: 'supplier', partnerId: supplier.id },
      ], 'supplier_bill', bill.id);
      const payFrac = mi === 5 && i >= 4 ? 0.5 : 1;
      const payAmount = Math.round((subtotal + tax) * payFrac);
      const payDate = [addDays(billDate, t.int(10, 25)), '2026-12-31'].sort()[0];
      const pay = t.ins('paymentsOut', {
        number: t.numberFor('PAY', payDate), supplierId: supplier.id, billId: bill.id,
        date: payDate, method: 'bank', amountMinor: payAmount, ref: `IBFT-${bill.number}`, status: 'posted',
      });
      bill.paidMinor = payAmount;
      bill.status = payFrac === 1 ? 'paid' : 'partially_paid';
      t.post(payDate, `Payment ${pay.number} to ${supplier.name}`, 'PAY', [
        { code: '2110', debitMinor: payAmount, partnerType: 'supplier', partnerId: supplier.id },
        { code: '1120', creditMinor: payAmount },
      ], 'payment_out', pay.id);
    }

    // --- Sales invoices + receipts ------------------------------------------
    for (let i = 0; i < 14; i++) {
      const customer = t.pick(t.customers);
      const issueDate = monthDate(y, m, t.int(2, 27));
      const inv = t.ins('invoices', {
        number: t.numberFor('INV', issueDate), customerId: customer.id,
        salesOrderId: null, status: 'issued', issueDate,
        dueDate: addDays(issueDate, customer.paymentTermsDays),
        subtotalMinor: 0, taxMinor: 0, totalMinor: 0, paidMinor: 0,
        fbrInvoiceNo: null, currency: 'PKR',
      });
      let subtotal = 0, cogs = 0;
      for (let j = 0; j < 2; j++) {
        const p = t.pick(sellable);
        const wanted = p.baseUom === 'kg' ? Math.round(t.between(250, 760) * growth)
          : Math.round(t.between(600, 2000) * growth);
        const issued = t.issue(issueDate, p, whMill, wanted, 'invoice', inv.id);
        if (issued.qty <= 0) continue;
        const priceMinor = Math.round(p.salePriceMinor * t.between(0.98, 1.04));
        const lineTotal = Math.round(issued.qty * priceMinor);
        subtotal += lineTotal; cogs += issued.costMinor;
        t.ins('invoiceLines', {
          invoiceId: inv.id, productId: p.id, description: p.name, qty: issued.qty,
          uom: p.baseUom, priceMinor, discountPct: 0, taxRate: p.taxRate, lineTotalMinor: lineTotal,
        });
      }
      if (subtotal === 0) { inv.status = 'void'; continue; }
      const tax = Math.round(subtotal * 0.18);
      taxOutMinor += tax;
      Object.assign(inv, { subtotalMinor: subtotal, taxMinor: tax, totalMinor: subtotal + tax });
      invoices.push(inv);
      t.post(issueDate, `Invoice ${inv.number} to ${customer.name}`, 'AR', [
        { code: '1130', debitMinor: subtotal + tax, partnerType: 'customer', partnerId: customer.id },
        { code: '4110', creditMinor: subtotal },
        { code: '2130', creditMinor: tax },
      ], 'invoice', inv.id);
      if (cogs > 0) t.post(issueDate, `Cost of sales ${inv.number}`, 'INV', [
        { code: '5110', debitMinor: cogs }, { code: '1140', creditMinor: cogs },
      ], 'invoice', inv.id);
      const age = mi; // older invoices mostly settled
      const payFrac = age <= 3 ? 1 : age === 4 ? t.pick([1, 1, 0.5]) : t.pick([0, 0.5, 1, 0.5]);
      if (payFrac > 0) {
        const amount = Math.round((subtotal + tax) * payFrac);
        const payDate = [addDays(issueDate, t.int(12, 32)), '2026-12-31'].sort()[0];
        const method = t.rnd() < 0.06 ? 'cash' : 'bank';
        const rcpt = t.ins('paymentsIn', {
          number: t.numberFor('RCPT', payDate), customerId: customer.id, invoiceId: inv.id,
          date: payDate, method, amountMinor: amount, ref: `RCPT-${inv.number}`, status: 'posted',
        });
        rcpt.allocations = [{ invoiceId: inv.id, amountMinor: amount }];
        t.ins('paymentAllocations', { paymentId: rcpt.id, invoiceId: inv.id, amountMinor: amount });
        inv.paidMinor = amount;
        inv.status = payFrac === 1 ? 'paid' : 'partially_paid';
        t.post(payDate, `Receipt ${rcpt.number} from ${customer.name}`, 'BANK', [
          { code: method === 'cash' ? '1110' : '1120', debitMinor: amount },
          { code: '1130', creditMinor: amount, partnerType: 'customer', partnerId: customer.id },
        ], 'payment_in', rcpt.id);
      }
    }

    // --- Credit notes on the first July invoices (August) -------------------
    if (mi === 1) {
      for (const inv of invoices.slice(0, 3)) {
        const date = addDays(inv.issueDate, 20);
        const subtotal = Math.round(inv.subtotalMinor * 0.04);
        const tax = Math.round(subtotal * 0.18);
        const cn = t.ins('creditNotes', {
          number: t.numberFor('CN', date), customerId: inv.customerId, invoiceId: inv.id,
          status: 'issued', issueDate: date, date, subtotalMinor: subtotal, taxMinor: tax,
          totalMinor: subtotal + tax, reason: 'Quality allowance', journalEntryId: null,
        });
        const entry = t.post(date, `Credit note ${cn.number}`, 'AR', [
          { code: '4110', debitMinor: subtotal }, { code: '2130', debitMinor: tax },
          { code: '1130', creditMinor: subtotal + tax, partnerType: 'customer', partnerId: inv.customerId },
        ], 'credit_note', cn.id);
        cn.journalEntryId = entry.id;
        inv.creditedMinor = (inv.creditedMinor ?? 0) + subtotal + tax;
        if ((inv.paidMinor ?? 0) + inv.creditedMinor >= inv.totalMinor) inv.status = 'paid';
        taxOutMinor -= tax;
      }
    }

    // --- POS at the Lahore shop ---------------------------------------------
    const register = t.registers[0];
    let posCashMinor = 0;
    for (let d = 0; d < 10; d++) {
      const date = monthDate(y, m, 2 + d * 3);
      const shift = t.ins('shifts', {
        registerId: register.id, openedBy: t.users.cashier.id,
        openedAt: iso(date), closedAt: `${date}T20:00:00.000Z`,
        openingFloatMinor: toMinor(20000), countedCashMinor: 0,
        expectedCashMinor: 0, varianceMinor: 0, status: 'closed',
      });
      let shiftSubtotal = 0, shiftTax = 0, shiftCash = 0, shiftCard = 0, shiftCogs = 0;
      for (let i = 0; i < 3; i++) {
        const p = t.pick(posProducts);
        const wanted = Math.round(t.between(6, 42) * growth);
        const issued = t.issue(date, p, whShop, wanted, 'pos_order');
        if (issued.qty <= 0) continue;
        const lineTotal = Math.round(issued.qty * p.salePriceMinor);
        const tax = Math.round(lineTotal * 0.18);
        const order = t.ins('posOrders', {
          number: t.numberFor('POS', date), shiftId: shift.id, registerId: register.id,
          customerId: null, status: 'paid', orderDate: iso(date), date,
          subtotalMinor: lineTotal, taxMinor: tax, discountMinor: 0,
          totalMinor: lineTotal + tax, clientUuid: nextId(),
        });
        t.ins('posOrderLines', {
          posOrderId: order.id, productId: p.id, description: p.name, qty: issued.qty,
          priceMinor: p.salePriceMinor, discountPct: 0, taxRate: 0.18, lineTotalMinor: lineTotal,
        });
        const method = t.rnd() < 0.65 ? 'cash' : 'card';
        t.ins('posPayments', { posOrderId: order.id, method, amountMinor: lineTotal + tax, ref: null });
        shiftSubtotal += lineTotal; shiftTax += tax; shiftCogs += issued.costMinor;
        if (method === 'cash') shiftCash += lineTotal + tax; else shiftCard += lineTotal + tax;
      }
      taxOutMinor += shiftTax;
      posCashMinor += shiftCash;
      const total = shiftSubtotal + shiftTax;
      shift.expectedCashMinor = toMinor(20000) + shiftCash;
      shift.countedCashMinor = shift.expectedCashMinor;
      if (total > 0) {
        const lines: any[] = [];
        if (shiftCash > 0) lines.push({ code: '1110', debitMinor: shiftCash });
        if (shiftCard > 0) lines.push({ code: '1120', debitMinor: shiftCard });
        lines.push({ code: '4120', creditMinor: shiftSubtotal });
        if (shiftTax > 0) lines.push({ code: '2130', creditMinor: shiftTax });
        const entry = t.post(date, `POS day end ${date}`, 'POS', lines, 'pos_shift', shift.id);
        if (shiftCogs > 0) t.post(date, `POS cost of sales ${date}`, 'INV', [
          { code: '5110', debitMinor: shiftCogs }, { code: '1140', creditMinor: shiftCogs },
        ], 'pos_shift', shift.id);
        t.ins('dayEndPostings', {
          shiftId: shift.id, journalEntryId: entry.id, postingDate: date,
          totalMinor: total, status: 'posted',
        });
      }
    }

    // --- Monthly transfer mill -> shop, expenses -----------------------------
    const transferDate = monthDate(y, m, 5);
    const trLines: any[] = [];
    for (const p of posProducts.slice(0, 6)) {
      const qty = Math.min(900, t.available(p, whMill));
      if (qty <= 0) continue;
      const unit = t.avgCostMinor(p, whMill);
      t.move(transferDate, p, whMill, -qty, unit, 'transfer', undefined, 'transfer');
      t.move(transferDate, p, whShop, qty, unit, 'transfer', undefined, 'transfer');
      trLines.push({ productId: p.id, qty, uom: p.baseUom });
    }
    t.ins('transfers', {
      number: t.numberFor('TR', transferDate), fromWarehouseId: whMill.id,
      toWarehouseId: whShop.id, status: 'done', transferDate, lines: trLines,
    });
    const expenses: [string, string, number, string][] = [
      ['6110', 'Mill and shop rent', 450000, '1120'],
      ['6120', 'Staff salaries', Math.round(1450000 * growth), '1120'],
      ['6130', 'Electricity and gas', Math.round(t.between(620000, 820000) * growth), '1120'],
      ['6140', 'Transport and freight out', Math.round(t.between(240000, 360000) * growth), '1110'],
      ['6150', 'Other operating expenses', Math.round(t.between(90000, 160000)), '1110'],
      ['5140', 'Power and fuel', Math.round(t.between(430000, 580000) * growth), '1120'],
      ['5150', 'Production wages', Math.round(950000 * growth), '1120'],
    ];
    for (const [code, label, rs, payCode] of expenses) {
      const date = monthDate(y, m, t.int(25, 28));
      const amount = toMinor(rs);
      t.post(date, `${label} ${date.slice(0, 7)}`, 'PAY', [
        { code, debitMinor: amount }, { code: payCode, creditMinor: amount },
      ], 'expense');
    }
    if (posCashMinor > 0) {
      const deposit = Math.round(posCashMinor * 0.95);
      const date = monthDate(y, m, 28);
      t.post(date, `Shop cash deposited ${date.slice(0, 7)}`, 'BANK', [
        { code: '1120', debitMinor: deposit }, { code: '1110', creditMinor: deposit },
      ], 'cash_deposit');
    }
    if (mi === 2 || mi === 5) {
      // Quarterly sales-tax settlement: output tax offset by input tax.
      const date = monthDate(y, m, 28);
      const offset = Math.min(taxInMinor, taxOutMinor);
      const payable = taxOutMinor - offset;
      if (taxOutMinor > 0) {
        const lines: any[] = [{ code: '2130', debitMinor: taxOutMinor }];
        if (offset > 0) lines.push({ code: '1150', creditMinor: offset });
        if (payable > 0) lines.push({ code: '1120', creditMinor: payable });
        t.post(date, `Sales tax settlement ${date.slice(0, 7)}`, 'PAY', lines, 'tax_settlement');
      }
      taxOutMinor = 0; taxInMinor = Math.max(0, taxInMinor - offset);
    }
  });

  // --- Pipeline: deals, quotes, orders, deliveries --------------------------
  const stages = ['lead', 'qualified', 'quoted', 'negotiation', 'won', 'lost'];
  for (let i = 0; i < 18; i++) {
    const customer = t.pick(t.customers);
    t.ins('deals', {
      title: `${customer.name} bulk order`, customerId: customer.id,
      stage: stages[i % stages.length], valueMinor: toMinor(t.int(400000, 3200000)),
      probability: [0.1, 0.3, 0.5, 0.7, 1, 0][i % stages.length],
      ownerId: t.users.manager.id, expectedClose: addDays('2026-12-20', t.int(5, 60)),
      status: i % stages.length >= 4 ? 'closed' : 'open',
    });
  }
  for (let i = 0; i < 12; i++) {
    const customer = t.pick(t.customers);
    const date = monthDate(2026, t.int(9, 12), t.int(2, 26));
    const p = t.pick(sellable);
    const qty = t.int(400, 2000);
    const subtotal = Math.round(qty * p.salePriceMinor);
    const tax = Math.round(subtotal * 0.18);
    const quote = t.ins('quotes', {
      number: t.numberFor('QT', date), customerId: customer.id,
      status: t.pick(['sent', 'accepted', 'draft']), issueDate: date,
      validUntil: addDays(date, 15), subtotalMinor: subtotal, taxMinor: tax, totalMinor: subtotal + tax,
    });
    t.ins('quoteLines', {
      quoteId: quote.id, productId: p.id, description: p.name, qty, uom: p.baseUom,
      priceMinor: p.salePriceMinor, discountPct: 0, taxRate: 0.18, lineTotalMinor: subtotal,
    });
    if (i < 8) {
      const so = t.ins('salesOrders', {
        number: t.numberFor('SO', date), customerId: customer.id, quoteId: quote.id,
        status: t.pick(['confirmed', 'delivered', 'invoiced']), orderDate: date,
        subtotalMinor: subtotal, taxMinor: tax, totalMinor: subtotal + tax,
      });
      const soLine = t.ins('soLines', {
        salesOrderId: so.id, productId: p.id, description: p.name, qty, uom: p.baseUom,
        priceMinor: p.salePriceMinor, discountPct: 0, taxRate: 0.18, lineTotalMinor: subtotal,
      });
      const deliveryDate = addDays(date, 3);
      const dn = t.ins('deliveries', {
        number: t.numberFor('DN', deliveryDate), customerId: customer.id,
        salesOrderId: so.id, status: 'delivered', deliveryDate,
      });
      const issued = t.issue(deliveryDate, p, whMill, qty, 'delivery', dn.id);
      if (issued.qty <= 0) dn.status = 'picked';
      t.ins('deliveryLines', { deliveryId: dn.id, productId: p.id, soLineId: soLine.id, qty: issued.qty, uom: p.baseUom });
      if (issued.costMinor > 0) t.post(deliveryDate, `Cost of sales ${dn.number}`, 'INV', [
        { code: '5110', debitMinor: issued.costMinor }, { code: '1140', creditMinor: issued.costMinor },
      ], 'delivery', dn.id);
    }
  }
  // Requisitions, RFQs, stock counts, recurring templates, close tasks.
  for (let i = 0; i < 5; i++) {
    const date = monthDate(2026, 10 + (i % 3), t.int(3, 24));
    t.ins('requisitions', {
      number: t.numberFor('PR', date), status: t.pick(['approved', 'pending_approval', 'converted']),
      requestDate: date, neededBy: addDays(date, 10),
      lines: [{ productId: t.pick(purchasable).id, qty: t.int(100, 900) }],
      totalMinor: toMinor(t.int(150000, 900000)),
    });
    const rfq = t.ins('rfqs', {
      number: t.numberFor('RFQ', date), status: 'quoted', issueDate: date,
      lines: [{ productId: t.pick(purchasable).id, qty: t.int(200, 1200) }],
    });
    for (let j = 0; j < 2; j++) {
      t.ins('rfqQuotes', {
        rfqId: rfq.id, supplierId: t.pick(t.suppliers).id, lines: rfq.lines.map((l: AnyRec) => ({ ...l })),
        leadDays: t.int(4, 14), totalMinor: toMinor(t.int(300000, 1400000)), status: 'received',
      });
    }
  }
  {
    const date = '2026-12-20';
    const count = t.ins('stockCounts', {
      number: t.numberFor('CNT', date), warehouseId: whMill.id,
      status: 'counting', countDate: date,
    });
    for (const p of sellable.slice(0, 8)) {
      t.ins('countLines', {
        countId: count.id, productId: p.id, binId: null,
        expected: t.available(p, whMill), counted: null, variance: null,
      });
    }
  }
  t.ins('recurringEntries', { name: 'Monthly rent', cron: '0 9 1 * *', nextRun: '2027-01-01T09:00:00.000Z', status: 'active', template: { journal: 'PAY', lines: [{ code: '6110', debitMinor: toMinor(450000) }, { code: '1120', creditMinor: toMinor(450000) }] } });
  t.ins('recurringEntries', { name: 'Monthly salaries', cron: '0 9 28 * *', nextRun: '2026-12-28T09:00:00.000Z', status: 'active', template: { journal: 'PAY', lines: [{ code: '6120', debitMinor: toMinor(1850000) }, { code: '1120', creditMinor: toMinor(1850000) }] } });
  const decPeriod = t.periodFor('2026-12-15');
  for (const title of ['Reconcile bank', 'Review receivables ageing', 'Count shop stock', 'File sales tax return']) {
    t.ins('closeTasks', {
      periodId: decPeriod?.id ?? null, key: title.toLowerCase().replace(/[^a-z]+/g, '_'),
      title, ownerId: t.users.accountant.id, status: 'open', dueOn: '2027-01-10',
    });
  }
  t.ins('notifications', { userId: t.owner.id, kind: 'seed_ready', payload: { message: 'Your demo workspace is ready.' }, readAt: null });
  t.ins('usageCounters', { month: '2026-12', agentActions: 12, storageBytes: 1048576 });
  t.ins('auditLog', {
    at: iso('2026-12-25'), actorType: 'system', actorId: null, actorName: 'Tectonic seed',
    approvedBy: null, action: 'seed', entity: 'tenant', entityId: t.id, before: null,
    after: { slug: 'rehman' }, requestId: null,
  });
  t.flushSequences();
  return t;
}

// --- Al-Noor Pharmacy (isolation tenant) --------------------------------------
const ALNOOR_PRODUCTS: [string, string, string, number, number][] = [
  ['MED-PARA-500', 'Paracetamol 500mg (100 tabs)', 'Medicines', 180, 240],
  ['MED-AMOX-250', 'Amoxicillin 250mg (50 caps)', 'Medicines', 420, 560],
  ['MED-IBU-400', 'Ibuprofen 400mg (50 tabs)', 'Medicines', 260, 350],
  ['MED-OME-20', 'Omeprazole 20mg (28 caps)', 'Medicines', 380, 510],
  ['MED-CET-10', 'Cetirizine 10mg (30 tabs)', 'Medicines', 150, 210],
  ['MED-MET-500', 'Metformin 500mg (100 tabs)', 'Medicines', 290, 390],
  ['MED-VITD', 'Vitamin D3 drops', 'Wellness', 650, 850],
  ['MED-ORS', 'ORS sachets (10)', 'Wellness', 220, 300],
  ['MED-BAND', 'Adhesive bandages (100)', 'First aid', 320, 450],
  ['MED-ANTI', 'Antiseptic solution 500ml', 'First aid', 410, 560],
  ['MED-THERM', 'Digital thermometer', 'Devices', 950, 1350],
  ['MED-BPM', 'Blood pressure monitor', 'Devices', 4200, 5800],
];
const ALNOOR_CHART = ['1000', '1100', '1110', '1120', '1130', '1140', '1150',
  '2000', '2100', '2110', '2120', '2130', '3000', '3110', '4000', '4110', '4120',
  '5000', '5110', '5120', '6000', '6110', '6120', '6130', '6140', '6150'];

function buildAlnoor(store: Store) {
  const t = new SeedTenant(store, {
    name: 'Al-Noor Pharmacy', slug: 'alnoor', businessType: 'retail',
    country: 'PK', currency: 'PKR', baseCurrency: 'PKR',
    fiscalYearStartMonth: 7, timezone: 'Asia/Karachi', plan: 'growth',
    settings: {
      currency: 'PKR', fiscalYearStartMonth: 7, timezone: 'Asia/Karachi',
      allowNegative: false,
      inventory: { allow_negative: false, allowNegative: false, trackLots: true },
      sales: { defaultTermsDays: 0 }, pos: { offline: true },
      tax: { salesTaxRate: 0 },
    },
    installedModules: [...MODULE_KEYS],
  }, 20260702);
  const storeLoc = t.ins('locations', { name: 'Al-Noor Pharmacy - Lahore', kind: 'store', city: 'Lahore', address: 'Main Boulevard, Lahore', isDefault: true });
  t.locations = [storeLoc];
  buildRolesUsers(t, [
    { role: 'owner', name: 'Imran Sheikh', email: 'owner@alnoor.example' },
    { role: 'manager', name: 'Amina Tariq', email: 'manager@alnoor.example' },
    { role: 'cashier', name: 'Ali Hamza', email: 'cashier@alnoor.example' },
  ]);
  buildChart(t, ALNOOR_CHART);
  buildPeriods(t);
  buildModules(t);
  t.ins('businessProfiles', {
    version: 1, sourceConversationId: null,
    profile: { businessType: 'retail', industry: 'pharmacy', city: 'Lahore', employees: 8, currency: 'PKR', modules: [...MODULE_KEYS] },
  });
  buildUoms(t, [['pcs', 'Pieces'], ['pack', 'Pack'], ['box', 'Box']]);
  const wh = t.ins('warehouses', { name: 'Pharmacy store', code: 'WH-ALNOOR', locationId: storeLoc.id, isDefault: true, status: 'active' });
  t.warehouses = [wh];
  t.bins.push(t.ins('bins', { warehouseId: wh.id, code: 'S-01', name: 'Shelf 1' }));
  t.bins.push(t.ins('bins', { warehouseId: wh.id, code: 'S-02', name: 'Shelf 2' }));
  t.registers = [t.ins('registers', { locationId: storeLoc.id, warehouseId: wh.id, name: 'Pharmacy counter', status: 'active' })];

  ALNOOR_PRODUCTS.forEach(([sku, name, category, cost, sale], i) => {
    const p = t.ins('products', {
      sku, name, kind: 'stock', category, categoryId: null, baseUom: 'pcs',
      barcode: `896500${String(200000 + i)}`, costMethod: 'avg', trackLots: true,
      reorderPoint: 20, reorderQty: 50, salePriceMinor: toMinor(sale),
      costMinor: toMinor(cost), taxRate: 0, status: 'active',
      uomConversions: [{ uom: 'pcs', factor: 1 }, { uom: 'box', factor: 12 }],
    });
    t.products.push(p);
    t.ins('uomConversions', { productId: p.id, fromUom: 'box', toUom: 'pcs', factor: 12 });
    t.ins('lots', { productId: p.id, code: `EXP-2027-${String(i + 1).padStart(2, '0')}`, expiry: '2027-06-30', receivedOn: '2026-07-01' });
  });
  ['Walk-in customers', 'City Hospital', 'Green Clinic', 'Care Home Lahore', 'Dr. Khan Clinic', 'School Health Program']
    .forEach((name, i) => {
      t.customers.push(t.ins('customers', {
        code: `CUST-${String(i + 1).padStart(3, '0')}`, name, city: 'Lahore',
        phone: `0321-${String(3000000 + i * 101)}`, email: null, ntn: null,
        address: 'Lahore, Pakistan', creditLimitMinor: toMinor(200000),
        paymentTermsDays: 15, status: 'active',
      }));
    });
  ['Pharma Distributors Lahore', 'MediSupply Pakistan', 'HealthLine Traders', 'CureWell Agencies']
    .forEach((name, i) => {
      t.suppliers.push(t.ins('suppliers', {
        code: `SUP-${String(i + 1).padStart(3, '0')}`, name, city: 'Lahore',
        phone: `0322-${String(4000000 + i * 103)}`, email: null, ntn: null,
        address: 'Lahore, Pakistan', paymentTermsDays: 30, currency: 'PKR', status: 'active',
      }));
    });

  let openingInventoryMinor = 0;
  for (const p of t.products) {
    const qty = 220;
    t.move('2026-07-01', p, wh, qty, p.costMinor, 'opening');
    openingInventoryMinor += qty * p.costMinor;
  }
  const cashMinor = toMinor(150000), bankMinor = toMinor(2500000);
  t.post('2026-07-01', 'Opening balances', 'GJ', [
    { code: '1110', debitMinor: cashMinor }, { code: '1120', debitMinor: bankMinor },
    { code: '1140', debitMinor: openingInventoryMinor },
    { code: '3110', creditMinor: cashMinor + bankMinor + openingInventoryMinor },
  ], 'opening');

  // Three months of POS, one purchase cycle and rent/salaries per month.
  for (const { y, m } of MONTHS.slice(3)) {
    const supplier = t.pick(t.suppliers);
    const orderDate = monthDate(y, m, 4);
    let subtotal = 0;
    const po = t.ins('purchaseOrders', {
      number: t.numberFor('PO', orderDate), supplierId: supplier.id, status: 'billed',
      orderDate, expectedDate: addDays(orderDate, 3), subtotalMinor: 0, taxMinor: 0, totalMinor: 0,
    });
    const poLines: AnyRec[] = [];
    for (let j = 0; j < 3; j++) {
      const p = t.pick(t.products);
      const qty = t.int(40, 90);
      const lineTotal = qty * p.costMinor;
      subtotal += lineTotal;
      poLines.push(t.ins('poLines', {
        purchaseOrderId: po.id, productId: p.id, description: p.name, qty,
        receivedQty: qty, uom: 'pcs', qtyBase: qty, priceMinor: p.costMinor,
        taxRate: 0, lineTotalMinor: lineTotal,
      }));
    }
    Object.assign(po, { subtotalMinor: subtotal, totalMinor: subtotal });
    const receiptDate = addDays(orderDate, 2);
    const grn = t.ins('goodsReceipts', {
      number: t.numberFor('GRN', receiptDate), purchaseOrderId: po.id,
      supplierId: supplier.id, warehouseId: wh.id, status: 'received', receiptDate,
    });
    for (const l of poLines) {
      const p = t.products.find((x) => x.id === l.productId)!;
      t.ins('grnLines', { goodsReceiptId: grn.id, poLineId: l.id, productId: p.id, qty: l.qty, lotId: null, lotCode: null, unitCostMinor: l.priceMinor });
      t.move(receiptDate, p, wh, l.qty, l.priceMinor, 'goods_receipt', grn.id);
    }
    t.post(receiptDate, `Goods received ${grn.number}`, 'INV', [
      { code: '1140', debitMinor: subtotal },
      { code: '2120', creditMinor: subtotal, partnerType: 'supplier', partnerId: supplier.id },
    ], 'goods_receipt', grn.id);
    const bill = t.ins('supplierBills', {
      number: t.numberFor('BILL', receiptDate), supplierId: supplier.id,
      purchaseOrderId: po.id, goodsReceiptId: grn.id, status: 'paid', matchStatus: 'matched',
      issueDate: receiptDate, dueDate: addDays(receiptDate, 30),
      subtotalMinor: subtotal, taxMinor: 0, totalMinor: subtotal, paidMinor: subtotal,
    });
    for (const l of poLines) {
      t.ins('billLines', { billId: bill.id, productId: l.productId, description: l.description, qty: l.qty, priceMinor: l.priceMinor, taxRate: 0, lineTotalMinor: l.lineTotalMinor });
    }
    t.post(receiptDate, `Supplier bill ${bill.number}`, 'AP', [
      { code: '2120', debitMinor: subtotal, partnerType: 'supplier', partnerId: supplier.id },
      { code: '2110', creditMinor: subtotal, partnerType: 'supplier', partnerId: supplier.id },
    ], 'supplier_bill', bill.id);
    const payDate = addDays(receiptDate, 14);
    const pay = t.ins('paymentsOut', {
      number: t.numberFor('PAY', payDate), supplierId: supplier.id, billId: bill.id,
      date: payDate, method: 'bank', amountMinor: subtotal, ref: null, status: 'posted',
    });
    t.post(payDate, `Payment ${pay.number}`, 'PAY', [
      { code: '2110', debitMinor: subtotal, partnerType: 'supplier', partnerId: supplier.id },
      { code: '1120', creditMinor: subtotal },
    ], 'payment_out', pay.id);

    for (let d = 0; d < 8; d++) {
      const date = monthDate(y, m, 2 + d * 3);
      const shift = t.ins('shifts', {
        registerId: t.registers[0].id, openedBy: t.users.cashier.id,
        openedAt: iso(date), closedAt: `${date}T21:00:00.000Z`,
        openingFloatMinor: toMinor(10000), countedCashMinor: 0,
        expectedCashMinor: 0, varianceMinor: 0, status: 'closed',
      });
      let shiftTotal = 0, shiftCash = 0, shiftCard = 0, shiftCogs = 0;
      for (let i = 0; i < 4; i++) {
        const p = t.pick(t.products);
        const issued = t.issue(date, p, wh, t.int(1, 6), 'pos_order');
        if (issued.qty <= 0) continue;
        const total = Math.round(issued.qty * p.salePriceMinor);
        const order = t.ins('posOrders', {
          number: t.numberFor('POS', date), shiftId: shift.id,
          registerId: t.registers[0].id, customerId: null, status: 'paid',
          orderDate: iso(date), date, subtotalMinor: total, taxMinor: 0,
          discountMinor: 0, totalMinor: total, clientUuid: nextId(),
        });
        t.ins('posOrderLines', { posOrderId: order.id, productId: p.id, description: p.name, qty: issued.qty, priceMinor: p.salePriceMinor, discountPct: 0, taxRate: 0, lineTotalMinor: total });
        const method = t.rnd() < 0.7 ? 'cash' : 'card';
        t.ins('posPayments', { posOrderId: order.id, method, amountMinor: total, ref: null });
        shiftTotal += total; shiftCogs += issued.costMinor;
        if (method === 'cash') shiftCash += total; else shiftCard += total;
      }
      shift.expectedCashMinor = toMinor(10000) + shiftCash;
      shift.countedCashMinor = shift.expectedCashMinor;
      if (shiftTotal > 0) {
        const lines: any[] = [];
        if (shiftCash > 0) lines.push({ code: '1110', debitMinor: shiftCash });
        if (shiftCard > 0) lines.push({ code: '1120', debitMinor: shiftCard });
        lines.push({ code: '4120', creditMinor: shiftTotal });
        const entry = t.post(date, `POS day end ${date}`, 'POS', lines, 'pos_shift', shift.id);
        if (shiftCogs > 0) t.post(date, `POS cost of sales ${date}`, 'INV', [
          { code: '5110', debitMinor: shiftCogs }, { code: '1140', creditMinor: shiftCogs },
        ], 'pos_shift', shift.id);
        t.ins('dayEndPostings', { shiftId: shift.id, journalEntryId: entry.id, postingDate: date, totalMinor: shiftTotal, status: 'posted' });
      }
    }
    const rentDate = monthDate(y, m, 26);
    t.post(rentDate, `Shop rent ${rentDate.slice(0, 7)}`, 'PAY', [
      { code: '6110', debitMinor: toMinor(120000) }, { code: '1120', creditMinor: toMinor(120000) },
    ], 'expense');
    t.post(rentDate, `Staff salaries ${rentDate.slice(0, 7)}`, 'PAY', [
      { code: '6120', debitMinor: toMinor(280000) }, { code: '1120', creditMinor: toMinor(280000) },
    ], 'expense');
  }
  t.ins('usageCounters', { month: '2026-12', agentActions: 3, storageBytes: 262144 });
  t.ins('auditLog', {
    at: iso('2026-12-25'), actorType: 'system', actorId: null, actorName: 'Tectonic seed',
    approvedBy: null, action: 'seed', entity: 'tenant', entityId: t.id, before: null,
    after: { slug: 'alnoor' }, requestId: null,
  });
  t.flushSequences();
  return t;
}

// --- entry points ---------------------------------------------------------------
export interface SeedSummary {
  seeded: boolean;
  tenants: string[];
  counts: Record<string, number>;
}

export function seedAll(store: Store, opts: { force?: boolean } = {}): SeedSummary {
  if (!opts.force && store.data.tenants.length > 0) {
    return { seeded: false, tenants: store.data.tenants.map((x: any) => x.slug), counts: {} };
  }
  if (opts.force) {
    for (const c of COLLECTIONS) (store.data as any)[c] = [];
  }
  idCounter = 0;
  // Platform plan limits (global, tenantId null).
  const platformAt = iso('2026-07-01');
  for (const [plan, maxModules, maxUsers, agentActions] of [
    ['starter', 3, 5, 200], ['growth', 6, 25, 2000], ['scale', 9, 100, 10000],
  ] as const) {
    store.insert('planLimits' as any, {
      id: nextId(), tenantId: null, createdAt: platformAt, updatedAt: platformAt, custom: {},
      plan, maxModules, maxUsers, agentActionsMonth: agentActions, storageBytes: 1073741824,
    });
  }
  buildRehman(store);
  buildAlnoor(store);
  const counts: Record<string, number> = {};
  for (const c of COLLECTIONS) counts[c] = (store.data as any)[c].length;
  return { seeded: true, tenants: ['rehman', 'alnoor'], counts };
}

export function seedIfEmpty(store: Store): SeedSummary {
  if (store.data.tenants.length > 0) {
    return { seeded: false, tenants: store.data.tenants.map((x: any) => x.slug), counts: {} };
  }
  return seedAll(store);
}
