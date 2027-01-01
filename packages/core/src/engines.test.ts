import { describe, expect, it } from 'vitest';
import { accountByCode, accountBySubtype, assertMutable, ledger, periodForDate, postEntry, reverseEntry, trialBalance } from './posting';
import { adjustStock, assertMoveMutable, convertQty, issueStock, onHand, receiveStock, transferStock } from './stock';
import { createMemoryStore, type Store } from './store';
import { audit } from './audit';
import { fmtMoney, fmtPKR, fromMinor, qty as roundQty, sumMinor, toMinor } from './money';
import { nextNumber } from './numbering';
import { can, requireCan, ROLE_PERMISSIONS } from './permissions';
import type { Ctx } from './types';

const TENANT = 'tenant-1';
const ctx: Ctx = {
  tenantId: TENANT,
  userId: 'user-1',
  userName: 'Ayesha Raza',
  roleKey: 'owner',
  permissions: { '*': ['*'] },
  locationIds: [],
  actorType: 'user',
};

const CHART: [string, string, string, string][] = [
  ['1110', 'Cash in hand', 'asset', 'cash'],
  ['1120', 'Bank', 'asset', 'bank'],
  ['1130', 'Accounts receivable', 'asset', 'ar'],
  ['1140', 'Inventory', 'asset', 'inventory'],
  ['2110', 'Accounts payable', 'liability', 'ap'],
  ['2130', 'Sales tax payable', 'liability', 'tax_payable'],
  ['3110', 'Owner capital', 'equity', 'capital'],
  ['4110', 'Sales revenue', 'income', 'sales'],
  ['5110', 'Cost of goods sold', 'expense', 'cogs'],
  ['6110', 'Rent', 'expense', 'rent'],
];

function seed(): Store {
  const store = createMemoryStore();
  store.insert('tenants', { id: TENANT, tenantId: TENANT, name: 'Rehman Textile Mills', slug: 'rehman', settings: {} });
  for (const [code, name, type, subtype] of CHART) {
    store.insert('accounts', { tenantId: TENANT, code, name, type, subtype, parentCode: null, isPostable: true, isActive: true });
  }
  store.insert('fiscalPeriods', { tenantId: TENANT, year: 2026, period: 10, startsOn: '2026-10-01', endsOn: '2026-10-31', status: 'locked' });
  store.insert('fiscalPeriods', { tenantId: TENANT, year: 2026, period: 11, startsOn: '2026-11-01', endsOn: '2026-11-30', status: 'open' });
  store.insert('fiscalPeriods', { tenantId: TENANT, year: 2026, period: 12, startsOn: '2026-12-01', endsOn: '2026-12-31', status: 'open' });
  store.insert('warehouses', { id: 'wh-mill', tenantId: TENANT, name: 'Mill — Faisalabad' });
  store.insert('warehouses', { id: 'wh-shop', tenantId: TENANT, name: 'Shop — Lahore' });
  store.insert('products', {
    id: 'prod-cotton',
    tenantId: TENANT,
    sku: 'COT-001',
    name: 'Cotton bale',
    category: 'Raw material',
    baseUom: 'kg',
    salePriceMinor: 0,
    costMinor: 0,
    reorderPoint: 0,
    reorderQty: 0,
    trackLots: true,
    taxRate: 0,
    status: 'active',
    uomConversions: [{ uom: 'bale', factor: 170 }],
  });
  store.insert('products', {
    id: 'prod-yarn',
    tenantId: TENANT,
    sku: 'YRN-20S',
    name: 'Yarn 20s',
    category: 'Finished goods',
    baseUom: 'kg',
    salePriceMinor: 50000,
    costMinor: 0,
    reorderPoint: 0,
    reorderQty: 0,
    trackLots: false,
    taxRate: 0,
    status: 'active',
    uomConversions: [],
  });
  return store;
}

/** Deterministic RNG so the property test is reproducible. */
function mulberry32(seedValue: number) {
  let a = seedValue;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('posting engine', () => {
  it('property: 200 random balanced postings keep the trial balance balanced', () => {
    const store = seed();
    const rand = mulberry32(20261225);
    const codes = CHART.map(([code]) => code);
    let expectedTotal = 0;
    for (let i = 0; i < 200; i++) {
      const total = 1 + Math.floor(rand() * 1_000_000);
      expectedTotal += total;
      const shuffled = [...codes].sort(() => rand() - 0.5);
      // Half the entries split the debit side across two accounts.
      const lines =
        i % 2 === 0
          ? [
              { accountCode: shuffled[0], debitMinor: total },
              { accountCode: shuffled[1], creditMinor: total },
            ]
          : [
              { accountCode: shuffled[0], debitMinor: Math.floor(total / 2) },
              { accountCode: shuffled[1], debitMinor: total - Math.floor(total / 2) },
              { accountCode: shuffled[2], creditMinor: total },
            ];
      const entry = postEntry(store, ctx, { date: '2026-11-15', memo: `Random ${i}`, journal: 'GJ', lines });
      expect(entry.status).toBe('posted');
      expect(entry.lines).toHaveLength(lines.length);
    }
    const tb = trialBalance(store, TENANT);
    expect(tb.rows).toHaveLength(CHART.length);
    expect(tb.totals.debitMinor).toBe(expectedTotal);
    expect(tb.totals.creditMinor).toBe(expectedTotal);
    expect(tb.totals.balanceMinor).toBe(0);
    expect(tb.rows.reduce((a, r) => a + r.balanceMinor, 0)).toBe(0);
    for (const row of tb.rows) expect(row.balanceMinor).toBe(row.debitMinor - row.creditMinor);
    expect(store.all('journalEntries', TENANT)).toHaveLength(200);
    expect(store.all('auditLog', TENANT).filter((a: any) => a.action === 'journalEntry.post')).toHaveLength(200);
  });

  it('rejects unbalanced, one-sided and float-minor entries without writing anything', () => {
    const store = seed();
    expect(() =>
      postEntry(store, ctx, {
        date: '2026-11-15',
        lines: [
          { accountCode: '1110', debitMinor: 1000 },
          { accountCode: '4110', creditMinor: 999 },
        ],
      }),
    ).toThrowError(expect.objectContaining({ code: 'UNBALANCED' }));
    expect(() =>
      postEntry(store, ctx, {
        date: '2026-11-15',
        lines: [
          { accountCode: '1110', debitMinor: 1000, creditMinor: 1000 },
          { accountCode: '4110', creditMinor: 1000 },
        ],
      }),
    ).toThrowError(expect.objectContaining({ code: 'VALIDATION' }));
    expect(() =>
      postEntry(store, ctx, {
        date: '2026-11-15',
        lines: [
          { accountCode: '1110', debitMinor: 10.5 },
          { accountCode: '4110', creditMinor: 10.5 },
        ],
      }),
    ).toThrowError(expect.objectContaining({ code: 'VALIDATION' }));
    expect(store.all('journalEntries', TENANT)).toHaveLength(0);
    expect(store.all('journalLines', TENANT)).toHaveLength(0);
    // A rejected posting burns no JE number.
    const ok = postEntry(store, ctx, {
      date: '2026-11-15',
      lines: [
        { accountCode: '1110', debitMinor: 1000 },
        { accountCode: '4110', creditMinor: 1000 },
      ],
    });
    expect(ok.number).toBe('JE-2026-11-0001');
  });

  it('blocks posting into a locked period and into a date with no period', () => {
    const store = seed();
    const lines = [
      { accountCode: '1110', debitMinor: 500 },
      { accountCode: '4110', creditMinor: 500 },
    ];
    expect(periodForDate(store, TENANT, '2026-10-15')?.status).toBe('locked');
    expect(periodForDate(store, TENANT, '2026-11-15')?.status).toBe('open');
    expect(periodForDate(store, TENANT, '2027-03-01')).toBeUndefined();
    expect(() => postEntry(store, ctx, { date: '2026-10-15', lines })).toThrowError(
      expect.objectContaining({ code: 'PERIOD_LOCKED' }),
    );
    expect(() => postEntry(store, ctx, { date: '2027-03-01', lines })).toThrowError(
      expect.objectContaining({ code: 'PERIOD_LOCKED' }),
    );
    expect(store.all('journalEntries', TENANT)).toHaveLength(0);
  });

  it('posted entries are immutable; drafts are mutable and excluded from the trial balance', () => {
    const store = seed();
    const posted = postEntry(store, ctx, {
      date: '2026-11-15',
      lines: [
        { subtype: 'cash', debitMinor: 2000 },
        { subtype: 'sales', creditMinor: 2000 },
      ],
    });
    expect(() => assertMutable(posted)).toThrowError(expect.objectContaining({ code: 'CONFLICT' }));
    expect(() => assertMutable(store.get('journalEntries', posted.id, TENANT))).toThrowError(
      expect.objectContaining({ code: 'CONFLICT' }),
    );
    const draft = postEntry(store, ctx, {
      date: '2026-11-16',
      status: 'draft',
      lines: [
        { accountCode: '1110', debitMinor: 700 },
        { accountCode: '4110', creditMinor: 700 },
      ],
    });
    expect(() => assertMutable(draft)).not.toThrow();
    const tb = trialBalance(store, TENANT);
    expect(tb.totals.debitMinor).toBe(2000);
    expect(tb.rows.find((r) => r.code === '1110')?.balanceMinor).toBe(2000);
    expect(tb.rows.find((r) => r.code === '4110')?.balanceMinor).toBe(-2000);
  });

  it('reversal nets to zero, marks the original reversed, and cannot be repeated', () => {
    const store = seed();
    const entry = postEntry(store, ctx, {
      date: '2026-11-15',
      memo: 'Sale',
      lines: [
        { accountCode: '1130', debitMinor: 12345, partnerType: 'customer', partnerId: 'cust-1' },
        { accountCode: '4110', creditMinor: 12345 },
      ],
    });
    const reversal = reverseEntry(store, ctx, entry.id, '2026-11-20');
    expect(reversal.reversalOfId).toBe(entry.id);
    expect(reversal.lines[0].creditMinor).toBe(12345);
    expect(reversal.lines[1].debitMinor).toBe(12345);
    const original = store.get('journalEntries', entry.id, TENANT);
    expect(original.status).toBe('reversed');
    expect(original.reversedById).toBe(reversal.id);
    expect(() => assertMutable(original)).toThrowError(expect.objectContaining({ code: 'CONFLICT' }));
    const tb = trialBalance(store, TENANT);
    expect(tb.totals.debitMinor).toBe(tb.totals.creditMinor);
    for (const row of tb.rows) expect(row.balanceMinor).toBe(0);
    expect(() => reverseEntry(store, ctx, entry.id, '2026-11-21')).toThrowError(
      expect.objectContaining({ code: 'CONFLICT' }),
    );
    // Reversing into a locked period fails and leaves the entry posted.
    const entry2 = postEntry(store, ctx, {
      date: '2026-11-15',
      lines: [
        { accountCode: '1110', debitMinor: 100 },
        { accountCode: '4110', creditMinor: 100 },
      ],
    });
    expect(() => reverseEntry(store, ctx, entry2.id, '2026-10-15')).toThrowError(
      expect.objectContaining({ code: 'PERIOD_LOCKED' }),
    );
    expect(store.get('journalEntries', entry2.id, TENANT).status).toBe('posted');
  });

  it('account lookups, ledger running balance and cross-tenant isolation', () => {
    const store = seed();
    expect(accountByCode(store, TENANT, '1140')?.subtype).toBe('inventory');
    expect(accountBySubtype(store, TENANT, 'cogs')?.code).toBe('5110');
    expect(accountByCode(store, TENANT, '9999')).toBeUndefined();
    expect(accountByCode(store, 'other-tenant', '1110')).toBeUndefined();
    postEntry(store, ctx, {
      date: '2026-11-10',
      lines: [
        { accountCode: '1110', debitMinor: 1000 },
        { accountCode: '3110', creditMinor: 1000 },
      ],
    });
    postEntry(store, ctx, {
      date: '2026-11-12',
      lines: [
        { accountCode: '6110', debitMinor: 300 },
        { accountCode: '1110', creditMinor: 300 },
      ],
    });
    const cash = accountByCode(store, TENANT, '1110');
    const rows = ledger(store, TENANT, cash.id);
    expect(rows.map((r) => r.balanceMinor)).toEqual([1000, 700]);
    expect(ledger(store, TENANT, '1110')).toHaveLength(2);
    expect(() => ledger(store, 'other-tenant', cash.id)).toThrowError(expect.objectContaining({ code: 'NOT_FOUND' }));
    expect(() =>
      postEntry(store, { ...ctx, tenantId: 'other-tenant' }, {
        date: '2026-11-15',
        lines: [
          { accountId: cash.id, debitMinor: 1 },
          { accountCode: '4110', creditMinor: 1 },
        ],
      }),
    ).toThrowError(expect.objectContaining({ code: 'NOT_FOUND' }));
  });

  it('JE numbering: 50 sequential unique numbers', () => {
    const store = seed();
    const numbers = new Set<string>();
    for (let i = 0; i < 50; i++) {
      const entry = postEntry(store, ctx, {
        date: '2026-11-15',
        lines: [
          { accountCode: '1110', debitMinor: 100 + i },
          { accountCode: '4110', creditMinor: 100 + i },
        ],
      });
      expect(entry.number).toBe(`JE-2026-11-${String(i + 1).padStart(4, '0')}`);
      numbers.add(entry.number);
    }
    expect(numbers.size).toBe(50);
  });
});

describe('stock engine', () => {
  it('converts bale to kg via product uomConversions (1 bale = 170 kg)', () => {
    const store = seed();
    expect(convertQty(store, TENANT, 'prod-cotton', 1, 'bale')).toBe(170);
    expect(convertQty(store, TENANT, 'prod-cotton', 2.5, 'bale')).toBe(425);
    expect(convertQty(store, TENANT, 'prod-cotton', 40, 'kg')).toBe(40);
    expect(() => convertQty(store, TENANT, 'prod-yarn', 1, 'crate')).toThrowError(
      expect.objectContaining({ code: 'VALIDATION' }),
    );
  });

  it('moving-average cost on level and product; issue costed at the average', () => {
    const store = seed();
    receiveStock(store, ctx, { productId: 'prod-yarn', warehouseId: 'wh-mill', qty: 10, unitCostMinor: 100, sourceType: 'grn', sourceId: 'grn-1' });
    const second = receiveStock(store, ctx, { productId: 'prod-yarn', warehouseId: 'wh-mill', qty: 10, unitCostMinor: 200, sourceType: 'grn', sourceId: 'grn-2' });
    expect(second.avgCostMinor).toBe(150);
    expect(second.onHand).toBe(20);
    const level = store.all('stockLevels', TENANT).find((l: any) => l.productId === 'prod-yarn');
    expect(level).toMatchObject({ qty: 20, avgCostMinor: 150, costMinor: 150, valueMinor: 3000 });
    expect(store.get('products', 'prod-yarn', TENANT).costMinor).toBe(150);

    const issue = issueStock(store, ctx, { productId: 'prod-yarn', warehouseId: 'wh-mill', qty: 5, sourceType: 'delivery', sourceId: 'dn-1' });
    expect(issue.costMinor).toBe(750);
    expect(issue.avgCostMinor).toBe(150);
    expect(issue.onHand).toBe(15);
    expect(onHand(store, TENANT, 'prod-yarn', 'wh-mill')).toBe(15);
    expect(onHand(store, TENANT, 'prod-yarn')).toBe(15);

    // Issuing the rest takes the exact remaining value, no residue.
    const rest = issueStock(store, ctx, { productId: 'prod-yarn', warehouseId: 'wh-mill', qty: 15 });
    expect(rest.costMinor).toBe(2250);
    const empty = store.all('stockLevels', TENANT).find((l: any) => l.productId === 'prod-yarn');
    expect(empty).toMatchObject({ qty: 0, valueMinor: 0 });
    expect(store.all('stockMoves', TENANT)).toHaveLength(4);
    expect(() => assertMoveMutable(store.all('stockMoves', TENANT)[0])).toThrowError(
      expect.objectContaining({ code: 'CONFLICT' }),
    );
  });

  it('blocks insufficient stock without mutating, unless tenant allows negative', () => {
    const store = seed();
    receiveStock(store, ctx, { productId: 'prod-yarn', warehouseId: 'wh-mill', qty: 3, unitCostMinor: 100 });
    const movesBefore = store.all('stockMoves', TENANT).length;
    expect(() => issueStock(store, ctx, { productId: 'prod-yarn', warehouseId: 'wh-mill', qty: 4 })).toThrowError(
      expect.objectContaining({ code: 'INSUFFICIENT_STOCK' }),
    );
    expect(() => issueStock(store, ctx, { productId: 'prod-yarn', warehouseId: 'wh-shop', qty: 1 })).toThrowError(
      expect.objectContaining({ code: 'INSUFFICIENT_STOCK' }),
    );
    expect(onHand(store, TENANT, 'prod-yarn', 'wh-mill')).toBe(3);
    expect(store.all('stockMoves', TENANT)).toHaveLength(movesBefore);

    const tenant = store.get('tenants', TENANT);
    tenant.settings = { allowNegative: true };
    const issue = issueStock(store, ctx, { productId: 'prod-yarn', warehouseId: 'wh-mill', qty: 5 });
    expect(issue.costMinor).toBe(500);
    expect(issue.onHand).toBe(-2);
    expect(onHand(store, TENANT, 'prod-yarn')).toBe(-2);
  });

  it('lotCode support: lots are created, tracked per level, and issued by lot', () => {
    const store = seed();
    receiveStock(store, ctx, { productId: 'prod-cotton', warehouseId: 'wh-mill', qty: 170, unitCostMinor: 300, lotCode: 'LOT-A' });
    receiveStock(store, ctx, { productId: 'prod-cotton', warehouseId: 'wh-mill', qty: 170, unitCostMinor: 400, lotCode: 'LOT-B' });
    expect(store.all('lots', TENANT).map((l: any) => l.code).sort()).toEqual(['LOT-A', 'LOT-B']);
    expect(onHand(store, TENANT, 'prod-cotton', 'wh-mill')).toBe(340);
    const issue = issueStock(store, ctx, { productId: 'prod-cotton', warehouseId: 'wh-mill', qty: 170, lotCode: 'LOT-B' });
    expect(issue.costMinor).toBe(170 * 400);
    expect(issue.avgCostMinor).toBe(400);
    const levels = store.all('stockLevels', TENANT).filter((l: any) => l.productId === 'prod-cotton');
    expect(levels.find((l: any) => l.lotCode === 'LOT-A')).toMatchObject({ qty: 170, avgCostMinor: 300 });
    expect(levels.find((l: any) => l.lotCode === 'LOT-B')).toMatchObject({ qty: 0, valueMinor: 0 });
    // The emptied lot cannot be issued again even though other lots have stock.
    expect(() => issueStock(store, ctx, { productId: 'prod-cotton', warehouseId: 'wh-mill', qty: 1, lotCode: 'LOT-B' })).toThrowError(
      expect.objectContaining({ code: 'INSUFFICIENT_STOCK' }),
    );
  });

  it('transfer moves quantity and value between warehouses at source average', () => {
    const store = seed();
    receiveStock(store, ctx, { productId: 'prod-yarn', warehouseId: 'wh-mill', qty: 10, unitCostMinor: 100 });
    receiveStock(store, ctx, { productId: 'prod-yarn', warehouseId: 'wh-shop', qty: 10, unitCostMinor: 300 });
    const move = transferStock(store, ctx, { productId: 'prod-yarn', fromWarehouseId: 'wh-mill', toWarehouseId: 'wh-shop', qty: 4 });
    expect(move.costMinor).toBe(400);
    expect(move.onHandFrom).toBe(6);
    expect(move.onHandTo).toBe(14);
    expect(onHand(store, TENANT, 'prod-yarn')).toBe(20);
    const shop = store.all('stockLevels', TENANT).find((l: any) => l.warehouseId === 'wh-shop');
    // (10*300 + 4*100) / 14 = 242.857 -> 243
    expect(shop).toMatchObject({ qty: 14, valueMinor: 3400, avgCostMinor: 243 });
    expect(() =>
      transferStock(store, ctx, { productId: 'prod-yarn', fromWarehouseId: 'wh-mill', toWarehouseId: 'wh-mill', qty: 1 }),
    ).toThrowError(expect.objectContaining({ code: 'VALIDATION' }));
    expect(() =>
      transferStock(store, ctx, { productId: 'prod-yarn', fromWarehouseId: 'wh-mill', toWarehouseId: 'wh-shop', qty: 99 }),
    ).toThrowError(expect.objectContaining({ code: 'INSUFFICIENT_STOCK' }));
  });

  it('adjustStock handles positive and negative deltas with costing', () => {
    const store = seed();
    receiveStock(store, ctx, { productId: 'prod-yarn', warehouseId: 'wh-mill', qty: 10, unitCostMinor: 100 });
    const up = adjustStock(store, ctx, { productId: 'prod-yarn', warehouseId: 'wh-mill', deltaQty: 5, unitCostMinor: 220, reason: 'Count variance' });
    expect(up.costMinor).toBe(1100);
    expect(up.onHand).toBe(15);
    // (1000 + 1100) / 15 = 140
    expect(up.avgCostMinor).toBe(140);
    const down = adjustStock(store, ctx, { productId: 'prod-yarn', warehouseId: 'wh-mill', deltaQty: -5 });
    expect(down.costMinor).toBe(700);
    expect(down.onHand).toBe(10);
    expect(() => adjustStock(store, ctx, { productId: 'prod-yarn', warehouseId: 'wh-mill', deltaQty: 0 })).toThrowError(
      expect.objectContaining({ code: 'VALIDATION' }),
    );
    expect(() => adjustStock(store, ctx, { productId: 'prod-yarn', warehouseId: 'wh-mill', deltaQty: -99 })).toThrowError(
      expect.objectContaining({ code: 'INSUFFICIENT_STOCK' }),
    );
    const moves = store.all('stockMoves', TENANT);
    expect(moves.map((m: any) => m.type)).toEqual(['receive', 'adjust', 'adjust']);
    expect(moves.map((m: any) => m.number)).toEqual(['MV-2026-0001', 'MV-2026-0002', 'MV-2026-0003'].map((n) => n.replace('2026', String(new Date().getFullYear()))));
    expect(store.all('auditLog', TENANT).filter((a: any) => a.entity === 'stockMove')).toHaveLength(3);
  });
});

describe('money engine (minor units, no float drift)', () => {
  it('toMinor rounds half away from zero on the decimal value', () => {
    // Math.round(x * 100) gets every one of these wrong from float drift.
    expect(toMinor(1.005)).toBe(101);
    expect(toMinor(0.145)).toBe(15);
    expect(toMinor(1.255)).toBe(126);
    expect(toMinor(10.075)).toBe(1008);
    expect(toMinor(2.675)).toBe(268);
    expect(toMinor(-1.005)).toBe(-101);
    expect(toMinor(0.1 + 0.2)).toBe(30);
    expect(toMinor(1234567.895)).toBe(123456790);
    expect(toMinor(0)).toBe(0);
    expect(fromMinor(101)).toBe(1.01);
  });

  it('property: random rupee amounts survive minor round-trip and sum exactly', () => {
    const rand = mulberry32(777);
    let minorTotal = 0;
    for (let i = 0; i < 500; i++) {
      const paisa = Math.floor(rand() * 10_000_000) - 5_000_000;
      expect(toMinor(fromMinor(paisa))).toBe(paisa);
      minorTotal += paisa;
    }
    expect(Number.isSafeInteger(minorTotal)).toBe(true);
    expect(sumMinor([10.5, 10.5])).toBe(22);
    expect(sumMinor([100, -30, 7])).toBe(77);
  });

  it('qty rounds to 4dp half away from zero and never returns -0', () => {
    expect(roundQty(1.23455)).toBe(1.2346);
    expect(roundQty(0.00005)).toBe(0.0001);
    expect(roundQty(-0.00005)).toBe(-0.0001);
    expect(Object.is(roundQty(-0.00001), -0)).toBe(false);
    expect(roundQty(-0.00001)).toBe(0);
  });

  it('fmtMoney formats from integer paisa', () => {
    expect(fmtPKR(0)).toBe('PKR 0');
    expect(fmtPKR(5)).toBe('PKR 0.05');
    expect(fmtPKR(50)).toBe('PKR 0.5');
    expect(fmtPKR(-50)).toBe('-PKR 0.5');
    expect(fmtPKR(123456789)).toBe('PKR 1,234,567.89');
    expect(fmtMoney(100, 'USD')).toBe('USD 1');
  });
});

describe('numbering engine', () => {
  it('uniqueness under async concurrency simulation: 100 interleaved callers', async () => {
    const store = seed();
    const out: string[] = [];
    await Promise.all(
      Array.from({ length: 100 }, async () => {
        await new Promise((r) => setTimeout(r, Math.random() * 5));
        out.push(nextNumber(store, TENANT, 'INV'));
      }),
    );
    expect(new Set(out).size).toBe(100);
    const seqs = out.map((n) => Number(n.split('-')[2])).sort((a, b) => a - b);
    expect(seqs).toEqual(Array.from({ length: 100 }, (_, i) => i + 1));
  });

  it('tenant and prefix isolation; prefix is case-normalised', () => {
    const store = seed();
    const year = new Date().getFullYear();
    expect(nextNumber(store, TENANT, 'inv')).toBe(`INV-${year}-0001`);
    expect(nextNumber(store, TENANT, 'INV')).toBe(`INV-${year}-0002`);
    expect(nextNumber(store, 'other-tenant', 'INV')).toBe(`INV-${year}-0001`);
    expect(nextNumber(store, TENANT, 'PO')).toBe(`PO-${year}-0001`);
  });

  it('corrupt or missing sequence never mints undefined/NaN or re-issues a live number', () => {
    const store = seed();
    const year = new Date().getFullYear();
    store.insert('invoices', { tenantId: TENANT, number: `INV-${year}-0007`, status: 'issued' });
    // Sequence row exists but `next` is missing entirely.
    store.insert('docSequences', { tenantId: TENANT, prefix: 'INV', year });
    expect(nextNumber(store, TENANT, 'INV')).toBe(`INV-${year}-0008`);
    expect(nextNumber(store, TENANT, 'INV')).toBe(`INV-${year}-0009`);
    // Float / duplicate sequence rows are repaired and advanced together.
    store.insert('docSequences', { tenantId: TENANT, prefix: 'PO', year, next: 2.7 });
    store.insert('docSequences', { tenantId: TENANT, prefix: 'PO', year, next: 2.7 });
    expect(nextNumber(store, TENANT, 'PO')).toBe(`PO-${year}-0003`);
    expect(nextNumber(store, TENANT, 'PO')).toBe(`PO-${year}-0004`);
  });

  it('JE month comes from the calendar date, not the server timezone', () => {
    const store = seed();
    expect(nextNumber(store, TENANT, 'JE', new Date('2026-12-01T00:00:00Z'))).toBe('JE-2026-12-0001');
    expect(nextNumber(store, TENANT, 'JE', new Date('2027-01-01T00:00:00Z'))).toBe('JE-2027-01-0001');
    expect(() => nextNumber(store, TENANT, 'INV', new Date('junk'))).toThrowError(
      expect.objectContaining({ code: 'VALIDATION' }),
    );
    expect(() => nextNumber(store, TENANT, '  ')).toThrowError(expect.objectContaining({ code: 'VALIDATION' }));
  });
});

describe('permissions engine', () => {
  const asRole = (roleKey: string): Ctx => ({ ...ctx, roleKey, permissions: ROLE_PERMISSIONS[roleKey] });

  it('matrix spot checks: cashier and storekeeper have no finance access', () => {
    for (const role of ['cashier', 'storekeeper']) {
      for (const action of ['view', 'create', 'edit', 'approve', 'delete']) {
        expect(can(asRole(role), 'finance', action)).toBe(false);
        expect(can(asRole(role), 'finance.journal', action)).toBe(false);
      }
    }
    expect(can(asRole('cashier'), 'pos', 'create')).toBe(true);
    expect(can(asRole('cashier'), 'pos.order', 'approve')).toBe(false);
    expect(can(asRole('cashier'), 'pos.order', 'delete')).toBe(false);
    expect(() => requireCan(asRole('cashier'), 'finance.journal', 'view')).toThrowError(
      expect.objectContaining({ code: 'FORBIDDEN' }),
    );
  });

  it('manager cannot approve/delete finance; accountant can; viewer is read-only', () => {
    expect(can(asRole('manager'), 'finance.journal', 'create')).toBe(true);
    expect(can(asRole('manager'), 'finance.journal', 'approve')).toBe(false);
    expect(can(asRole('manager'), 'finance.journal', 'delete')).toBe(false);
    expect(can(asRole('accountant'), 'finance.journal', 'approve')).toBe(true);
    expect(can(asRole('viewer'), 'finance.journal', 'view')).toBe(true);
    expect(can(asRole('viewer'), 'finance.journal', 'create')).toBe(false);
    expect(can(asRole('owner'), 'finance.journal', 'delete')).toBe(true);
  });

  it('string grants match exactly, never by substring; empty resource/action denied', () => {
    const legacy: Ctx = { ...ctx, roleKey: 'custom', permissions: { finance: 'view' as any } };
    expect(can(legacy, 'finance.journal', 'view')).toBe(true);
    expect(can(legacy, 'finance.journal', 'vie')).toBe(false);
    expect(can(legacy, 'finance.journal', 'ew')).toBe(false);
    expect(can(asRole('cashier'), '', 'view')).toBe(false);
    expect(can(asRole('cashier'), 'pos', '')).toBe(false);
  });

  it('entity view grant makes the module viewable, but never coarse approve', () => {
    const custom: Ctx = { ...ctx, roleKey: 'custom', permissions: { 'finance.journal': ['view', 'approve'] } };
    expect(can(custom, 'finance', 'view')).toBe(true);
    expect(can(custom, 'finance', 'approve')).toBe(false);
    expect(can(custom, 'finance.journal', 'approve')).toBe(true);
    const coarse: Ctx = { ...ctx, roleKey: 'custom', permissions: { 'finance.view': ['view'] } };
    expect(can(coarse, 'finance.journal', 'view')).toBe(true);
    expect(can(coarse, 'finance.journal', 'create')).toBe(false);
  });
});

describe('audit engine', () => {
  it('deep-scrubs nested secrets, keeps arrays and business codes, clones history', () => {
    const store = seed();
    const after: any = {
      code: '1110',
      nested: { passwordHash: 'x', token: 'y', name: 'Cash' },
      list: [{ passwordHash: 'z', qty: 3 }],
    };
    const row = audit(store, ctx, 'account.create', 'account', 'a1', [{ a: 1 }], after);
    expect(row.after.code).toBe('1110');
    expect(row.after.nested).toEqual({ name: 'Cash' });
    expect(row.after.list).toEqual([{ qty: 3 }]);
    expect(Array.isArray(row.before)).toBe(true);
    // Later mutation of the live record must not rewrite the audit row.
    after.nested.name = 'Changed';
    after.list[0].qty = 99;
    expect(row.after.nested.name).toBe('Cash');
    expect(row.after.list[0].qty).toBe(3);
    // Credential entities still lose `code` (OTP codes are secrets).
    const otp = audit(store, ctx, 'auth.otp', 'otp', 'o1', null, { code: '123456', email: 'a@b.c' });
    expect(otp.after).toEqual({ email: 'a@b.c' });
  });

  it('posting and stock mutations each write an audit row with actor', () => {
    const store = seed();
    postEntry(store, ctx, {
      date: '2026-11-15',
      lines: [
        { accountCode: '1110', debitMinor: 500 },
        { accountCode: '4110', creditMinor: 500 },
      ],
    });
    receiveStock(store, ctx, { productId: 'prod-yarn', warehouseId: 'wh-mill', qty: 2, unitCostMinor: 100 });
    issueStock(store, ctx, { productId: 'prod-yarn', warehouseId: 'wh-mill', qty: 1 });
    const rows = store.all('auditLog', TENANT);
    expect(rows.map((r: any) => r.action)).toEqual(['journalEntry.post', 'stockMove.receive', 'stockMove.issue']);
    for (const row of rows) {
      expect(row.actorId).toBe(ctx.userId);
      expect(row.actorType).toBe('user');
      expect(row.tenantId).toBe(TENANT);
      expect(row.after).toBeTruthy();
    }
    // The posted entry's audit snapshot stays "posted" after reversal.
    const entry = store.all('journalEntries', TENANT)[0];
    reverseEntry(store, ctx, entry.id, '2026-11-20');
    const postRow = store.all('auditLog', TENANT).find((r: any) => r.action === 'journalEntry.post');
    expect(postRow.after.status).toBe('posted');
  });
});

describe('posting engine second QA', () => {
  const lines = [
    { accountCode: '1110', debitMinor: 1000 },
    { accountCode: '4110', creditMinor: 1000 },
  ];

  it('reversal still works after the account is deactivated; backdated reversal refused', () => {
    const store = seed();
    const entry = postEntry(store, ctx, { date: '2026-11-15', lines });
    accountByCode(store, TENANT, '1110').isActive = false;
    // Ordinary posting to the inactive account is still refused…
    expect(() => postEntry(store, ctx, { date: '2026-11-16', lines })).toThrowError(
      expect.objectContaining({ code: 'VALIDATION' }),
    );
    // …but reversing the entry that already hit it is not.
    const reversal = reverseEntry(store, ctx, entry.id, '2026-11-20');
    expect(reversal.reversalOfId).toBe(entry.id);
    expect(trialBalance(store, TENANT).totals.balanceMinor).toBe(0);

    const later = postEntry(store, ctx, {
      date: '2026-12-15',
      lines: [
        { accountCode: '1120', debitMinor: 10 },
        { accountCode: '4110', creditMinor: 10 },
      ],
    });
    expect(() => reverseEntry(store, ctx, later.id, '2026-11-01')).toThrowError(
      expect.objectContaining({ code: 'VALIDATION' }),
    );
    expect(store.get('journalEntries', later.id, TENANT).status).toBe('posted');
  });

  it('caller cannot forge reversalOfId; unsafe-integer amounts refused', () => {
    const store = seed();
    const entry = postEntry(store, ctx, { date: '2026-11-15', lines, reversalOfId: 'forged' } as any);
    expect(entry.reversalOfId).toBeNull();
    const big = Number.MAX_SAFE_INTEGER + 100;
    expect(() =>
      postEntry(store, ctx, {
        date: '2026-11-15',
        lines: [
          { accountCode: '1110', debitMinor: big },
          { accountCode: '4110', creditMinor: big },
        ],
      }),
    ).toThrowError(expect.objectContaining({ code: 'VALIDATION' }));
    expect(() => assertMutable(undefined)).toThrowError(expect.objectContaining({ code: 'NOT_FOUND' }));
  });

  it('trial balance surfaces deleted-account lines instead of dropping them', () => {
    const store = seed();
    postEntry(store, ctx, { date: '2026-11-15', lines });
    const cash = accountByCode(store, TENANT, '1110');
    store.remove('accounts', cash.id, TENANT);
    const tb = trialBalance(store, TENANT);
    expect(tb.totals.debitMinor).toBe(1000);
    expect(tb.totals.creditMinor).toBe(1000);
    expect(tb.totals.balanceMinor).toBe(0);
    expect(tb.rows.find((r) => r.code === '1110')?.type).toBe('unknown');
  });

  it('ledger window running balance includes the opening balance', () => {
    const store = seed();
    postEntry(store, ctx, { date: '2026-11-10', lines });
    postEntry(store, ctx, {
      date: '2026-12-10',
      lines: [
        { accountCode: '6110', debitMinor: 300 },
        { accountCode: '1110', creditMinor: 300 },
      ],
    });
    expect(ledger(store, TENANT, '1110', { from: '2026-12-01' }).map((r: any) => r.balanceMinor)).toEqual([700]);
    expect(ledger(store, TENANT, '1110').map((r: any) => r.balanceMinor)).toEqual([1000, 700]);
  });

  it('overlapping periods: an open period wins regardless of row order', () => {
    const store = seed();
    store.insert('fiscalPeriods', { tenantId: TENANT, year: 2026, period: 11, startsOn: '2026-11-01', endsOn: '2026-11-30', status: 'locked' });
    expect(periodForDate(store, TENANT, '2026-11-15')?.status).toBe('open');
    expect(postEntry(store, ctx, { date: '2026-11-15', lines }).status).toBe('posted');
  });
});

describe('stock engine second QA', () => {
  it('property: random receives/issues conserve value and quantity exactly', () => {
    const store = seed();
    const rand = mulberry32(4242);
    let receivedValue = 0;
    let issuedCost = 0;
    let on = 0;
    for (let i = 0; i < 300; i++) {
      if (on < 5 || rand() < 0.55) {
        const q = 1 + Math.floor(rand() * 20);
        const c = 1 + Math.floor(rand() * 500);
        receivedValue += receiveStock(store, ctx, { productId: 'prod-yarn', warehouseId: 'wh-mill', qty: q, unitCostMinor: c }).costMinor;
        on += q;
      } else {
        const q = 1 + Math.floor(rand() * Math.min(on, 20));
        issuedCost += issueStock(store, ctx, { productId: 'prod-yarn', warehouseId: 'wh-mill', qty: q }).costMinor;
        on -= q;
      }
    }
    const level = store.all('stockLevels', TENANT).find((l: any) => l.productId === 'prod-yarn');
    expect(onHand(store, TENANT, 'prod-yarn', 'wh-mill')).toBe(on);
    expect(issuedCost + level.valueMinor).toBe(receivedValue);
    expect(store.all('auditLog', TENANT).filter((a: any) => a.entity === 'stockMove')).toHaveLength(300);
    // Issuing everything left leaves exactly zero value, no residue.
    if (on > 0) {
      const rest = issueStock(store, ctx, { productId: 'prod-yarn', warehouseId: 'wh-mill', qty: on });
      expect(issuedCost + rest.costMinor).toBe(receivedValue);
      expect(level).toMatchObject({ qty: 0, valueMinor: 0 });
    }
  });

  it('bale conversion: fallback 170kg, plural units, receive/issue in kg', () => {
    const store = seed();
    // prod-yarn has no uomConversions: documented bale = 170 kg fallback.
    expect(convertQty(store, TENANT, 'prod-yarn', 2, 'bale')).toBe(340);
    expect(convertQty(store, TENANT, 'prod-yarn', 2, 'bales')).toBe(340);
    expect(convertQty(store, TENANT, 'prod-cotton', 1, 'Bales')).toBe(170);
    expect(convertQty(store, TENANT, 'prod-cotton', 5, 'kgs')).toBe(5);
    const kg = convertQty(store, TENANT, 'prod-cotton', 3, 'bale');
    receiveStock(store, ctx, { productId: 'prod-cotton', warehouseId: 'wh-mill', qty: kg, unitCostMinor: 300, lotCode: 'LOT-1' });
    expect(onHand(store, TENANT, 'prod-cotton', 'wh-mill')).toBe(510);
    const issue = issueStock(store, ctx, {
      productId: 'prod-cotton',
      warehouseId: 'wh-mill',
      qty: convertQty(store, TENANT, 'prod-cotton', 1, 'bale'),
      lotCode: 'LOT-1',
    });
    expect(issue.costMinor).toBe(170 * 300);
    expect(issue.onHand).toBe(340);
  });

  it('negative stock blocked on issue, adjust and transfer alike', () => {
    const store = seed();
    receiveStock(store, ctx, { productId: 'prod-yarn', warehouseId: 'wh-mill', qty: 2, unitCostMinor: 100 });
    expect(() => issueStock(store, ctx, { productId: 'prod-yarn', warehouseId: 'wh-mill', qty: 3 })).toThrowError(
      expect.objectContaining({ code: 'INSUFFICIENT_STOCK' }),
    );
    expect(() => adjustStock(store, ctx, { productId: 'prod-yarn', warehouseId: 'wh-mill', deltaQty: -3 })).toThrowError(
      expect.objectContaining({ code: 'INSUFFICIENT_STOCK' }),
    );
    expect(() =>
      transferStock(store, ctx, { productId: 'prod-yarn', fromWarehouseId: 'wh-mill', toWarehouseId: 'wh-shop', qty: 3 }),
    ).toThrowError(expect.objectContaining({ code: 'INSUFFICIENT_STOCK' }));
    expect(onHand(store, TENANT, 'prod-yarn', 'wh-mill')).toBe(2);
    expect(store.all('stockMoves', TENANT)).toHaveLength(1);
  });
});
