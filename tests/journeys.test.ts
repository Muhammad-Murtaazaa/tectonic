// Tectonic acceptance journeys J1-J7 (docs/01 PRD §6, docs/08 acceptance,
// docs/09 §3 demo script) as Vitest integration tests against the core
// store + seed + services/actions/agents. No HTTP, no browser, no model:
// agents are expected to run their deterministic/fixture path in tests.
//
// ASSUMED ACTION NAMES (coordinator: wire these, or rename here).
// Canonical name -> aliases tried in order against the ACTIONS registry
// (packages/core/src/actions.ts), then against exported service/agent
// functions of the same camelCase name. All calls are (store, ctx, input)
// per CONTRACTS.md. Inputs carry alias fields (e.g. floatMinor + float,
// qty + quantity) so either naming convention in a service works.
//
//   agent.onboard            onboard.turn (stateless: pass profile/turn/pendingSlot back)
//   agent.plan               onboard.plan, builder.plan, planModules, buildPlan
//   agent.applyPlan          onboard.applyPlan, installer.install, installPlan
//   agent.change             change.propose, proposeChange, draftChange
//   agent.publishChange      change.publish, module.publishChange, publishChange,
//                            change.approve, approveChangeRequest, applyChange
//   module.restoreSpec       specs.restore, restoreSpec, module.restore
//   assistant.ask            agent.chat, assistant.chat, askAssistant, chat
//   pos.openShift            openShift
//   pos.createOrder          pos.createPosOrder, createPosOrder
//   pos.refundOrder          pos.refundPosOrder, refundPosOrder
//   pos.closeShift           closeShift
//   pos.postDayEnd           pos.dayEnd, postDayEnd
//   purchasing.createPo      createPo, purchasing.createPurchaseOrder
//   purchasing.submitPo      submitPo
//   purchasing.approvePo     approvePo
//   purchasing.receiveGoods  receiveGoods, purchasing.createGrn
//   purchasing.createBill    createBill, purchasing.createSupplierBill
//   purchasing.matchBill     matchBill, purchasing.matchSupplierBill
//   sales.createDeal         createDeal
//   sales.moveDeal           moveDeal
//   sales.createQuote        createQuote
//   sales.sendQuote          sendQuote
//   sales.convertQuoteToOrder convertQuoteToOrder, sales.convertQuote
//   sales.confirmOrder       confirmOrder, sales.confirmSalesOrder
//   sales.createDelivery     createDelivery
//   sales.createInvoice      createInvoice
//   sales.issueInvoice       issueInvoice
//   sales.recordPayment      recordPayment, sales.recordPaymentIn
//   reports.arAgeing         sales.arAgeing, reports.receivablesAgeing, arAgeing
//   finance.postJournal      postJournal, finance.createJournal
//   finance.reverseJournal   reverseJournal
//   finance.getTrialBalance  getTrialBalance, finance.trialBalance
//   finance.lockPeriod       lockPeriod, finance.closePeriod
//   inventory.upsertProduct  upsertProduct, inventory.createProduct
//   inventory.receiveStock   receiveStock, inventory.createMove, inventory.adjustStock
//   sales.upsertCustomer     upsertCustomer, sales.createCustomer
//   purchasing.upsertSupplier upsertSupplier, purchasing.createSupplier
//   import.run               import.products, inventory.importProducts,
//                            agent.import, importRows, importProducts
//
// Seed: createMemoryStore() + seedAll(store) if exported, else
// seedIfEmpty(store), else seed(store). If no seed module has landed, a
// minimal fixture (rehman + alnoor tenants, role users, standard chart,
// open periods, warehouse, register) is built here so journey failures
// point at the journey, not at missing seed data. Setup-only records
// (product/customer/supplier/stock) likewise fall back to direct inserts
// ONLY when the setup action itself is not registered yet; a registered
// action that throws still fails the test.

import { beforeAll, beforeEach, describe, expect, it } from 'vitest';

/* ------------------------------------------------------------------ */
/* Dynamic loading: modules landing in parallel must not break import  */
/* of this file; a missing module fails its own test with a clear name */
/* ------------------------------------------------------------------ */

const dyn = async (rel: string): Promise<any | null> => {
  try {
    return await import(/* @vite-ignore */ rel);
  } catch {
    return null;
  }
};

let core: any = {}; // packages/core/src/index.ts
let storeMod: any = {};
let seedMod: any = null;
let actionsMod: any = {};
let planMod: any = {};
let postingMod: any = {};
let registryMod: any = {};
let serviceFns: Record<string, any> = {}; // merged service + agent exports
let ACTIONS: Record<string, any> = {};

beforeAll(async () => {
  core = (await dyn('../packages/core/src/index.ts')) ?? {};
  storeMod = (await dyn('../packages/core/src/store.ts')) ?? core;
  actionsMod = (await dyn('../packages/core/src/actions.ts')) ?? {};
  planMod = (await dyn('../packages/core/src/plan.ts')) ?? {};
  postingMod = (await dyn('../packages/core/src/posting.ts')) ?? {};
  registryMod = (await dyn('../packages/core/src/registry.ts')) ?? {};
  for (const p of ['../packages/core/src/seed.ts', '../packages/core/src/services/seed.ts']) {
    seedMod = await dyn(p);
    if (seedMod) break;
  }
  ACTIONS = actionsMod.ACTIONS ?? actionsMod.actions ?? core.ACTIONS ?? {};
  const svcFiles = [
    'finance', 'sales', 'inventory', 'purchasing', 'pos', 'settings',
    'reports', 'import', 'assistant', 'onboarding', 'builder', 'change',
    'installer', 'agent', 'agents',
  ];
  for (const f of svcFiles) {
    for (const p of [
      `../packages/core/src/services/${f}.ts`,
      `../packages/core/src/services/${f}.actions.ts`,
    ]) {
      const m = await dyn(p);
      if (m) {
        Object.assign(serviceFns, m);
        if (m.actions) Object.assign(ACTIONS, m.actions);
        if (m.ACTIONS) Object.assign(ACTIONS, m.ACTIONS);
      }
    }
  }
  for (const p of [
    '../packages/agents/src/index.ts',
    '../packages/agents/src/onboarding.ts',
    '../packages/agents/src/builder.ts',
    '../packages/agents/src/change.ts',
    '../packages/agents/src/assistant.ts',
    '../packages/agents/src/import.ts',
    '../packages/agents/src/chat.ts',
  ]) {
    const m = await dyn(p);
    if (m) Object.assign(serviceFns, m);
  }
});

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

const Rs = (rupees: number) => Math.round(rupees * 100); // to minor (paisa)
const today = () => new Date().toISOString().slice(0, 10);
const json = (x: any) => JSON.stringify(x ?? null);
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

class ActionNotFound extends Error {}

const ALIASES: Record<string, string[]> = {
  'agent.onboard': ['onboard.turn', 'agent.onboard', 'agent.onboardingTurn', 'onboarding.turn', 'onboardTurn', 'onboardingTurn', 'handleOnboardMessage', 'runOnboarding'],
  'agent.plan': ['onboard.plan', 'agent.plan', 'builder.plan', 'onboarding.plan', 'planModules', 'buildPlan', 'generatePlan', 'builderPlan'],
  'agent.applyPlan': ['onboard.applyPlan', 'agent.applyPlan', 'onboarding.applyPlan', 'builder.applyPlan', 'installer.install', 'installPlan', 'applyPlan', 'installModules', 'createWorkspace'],
  'agent.change': ['agent.change', 'change.propose', 'proposeChange', 'draftChange', 'changeAgent'],
  'agent.publishChange': ['agent.publishChange', 'change.publish', 'module.publishChange', 'publishChange', 'change.approve', 'approveChangeRequest', 'applyChange', 'change.apply'],
  'module.restoreSpec': ['module.restoreSpec', 'specs.restore', 'restoreSpec', 'module.restore', 'restoreModuleSpec'],
  'assistant.ask': ['assistant.ask', 'agent.chat', 'assistant.chat', 'askAssistant', 'assistantChat', 'chat'],
  'pos.openShift': ['pos.openShift', 'openShift'],
  'pos.createOrder': ['pos.createOrder', 'pos.createPosOrder', 'createPosOrder', 'pos.sale', 'pos.checkout'],
  'pos.refundOrder': ['pos.refundOrder', 'pos.refundPosOrder', 'refundPosOrder', 'pos.refund'],
  'pos.closeShift': ['pos.closeShift', 'closeShift'],
  'pos.postDayEnd': ['pos.postDayEnd', 'pos.dayEnd', 'postDayEnd', 'pos.dayEndPosting'],
  'purchasing.createPo': ['purchasing.createPo', 'createPo', 'purchasing.createPurchaseOrder', 'createPurchaseOrder'],
  'purchasing.submitPo': ['purchasing.submitPo', 'submitPo'],
  'purchasing.approvePo': ['purchasing.approvePo', 'approvePo'],
  'purchasing.receiveGoods': ['purchasing.receiveGoods', 'receiveGoods', 'purchasing.createGrn', 'createGrn'],
  'purchasing.createBill': ['purchasing.createBill', 'createBill', 'purchasing.createSupplierBill', 'createSupplierBill'],
  'purchasing.matchBill': ['purchasing.matchBill', 'matchBill', 'purchasing.matchSupplierBill'],
  'sales.createDeal': ['sales.createDeal', 'createDeal'],
  'sales.moveDeal': ['sales.moveDeal', 'moveDeal', 'sales.updateDealStage'],
  'sales.createQuote': ['sales.createQuote', 'createQuote'],
  'sales.sendQuote': ['sales.sendQuote', 'sendQuote'],
  'sales.convertQuoteToOrder': ['sales.convertQuoteToOrder', 'convertQuoteToOrder', 'sales.convertQuote', 'convertQuote'],
  'sales.confirmOrder': ['sales.confirmOrder', 'confirmOrder', 'sales.confirmSalesOrder'],
  'sales.createDelivery': ['sales.createDelivery', 'createDelivery', 'sales.deliverOrder'],
  'sales.createInvoice': ['sales.createInvoice', 'createInvoice', 'sales.invoiceOrder'],
  'sales.issueInvoice': ['sales.issueInvoice', 'issueInvoice'],
  'sales.recordPayment': ['sales.recordPayment', 'recordPayment', 'sales.recordPaymentIn'],
  'reports.arAgeing': ['reports.arAgeing', 'sales.arAgeing', 'reports.receivablesAgeing', 'arAgeing', 'receivablesAgeing'],
  'finance.postJournal': ['finance.postJournal', 'postJournal', 'finance.createJournal', 'createJournal'],
  'finance.reverseJournal': ['finance.reverseJournal', 'reverseJournal'],
  'finance.getTrialBalance': ['finance.getTrialBalance', 'getTrialBalance', 'finance.trialBalance', 'trialBalanceReport'],
  'finance.lockPeriod': ['finance.lockPeriod', 'lockPeriod', 'finance.closePeriod', 'closePeriod'],
  'finance.closeTaskUpdate': ['finance.closeTaskUpdate', 'closeTaskUpdate'],
  'inventory.upsertProduct': ['inventory.upsertProduct', 'upsertProduct', 'inventory.createProduct', 'createProduct'],
  'inventory.receiveStock': ['inventory.receiveStock', 'receiveStock', 'inventory.createMove', 'inventory.adjustStock', 'adjustStock'],
  'sales.upsertCustomer': ['sales.upsertCustomer', 'upsertCustomer', 'sales.createCustomer', 'createCustomer'],
  'purchasing.upsertSupplier': ['purchasing.upsertSupplier', 'upsertSupplier', 'purchasing.createSupplier', 'createSupplier'],
  'import.run': ['import.run', 'import.products', 'inventory.importProducts', 'agent.import', 'importRows', 'importProducts', 'import.confirm', 'confirmImport'],
};

function resolveAction(canonical: string): ((store: any, ctx: any, input: any) => any) | null {
  const aliases = ALIASES[canonical] ?? [canonical];
  for (const a of aliases) if (typeof ACTIONS[a] === 'function') return ACTIONS[a];
  const byNorm = new Map(Object.keys(ACTIONS).map((k) => [norm(k), ACTIONS[k]]));
  for (const a of aliases) if (byNorm.has(norm(a))) return byNorm.get(norm(a));
  for (const a of aliases) {
    const camel = a.split('.').pop()!;
    if (typeof serviceFns[camel] === 'function') return serviceFns[camel];
    if (typeof serviceFns[a] === 'function') return serviceFns[a];
  }
  // Registry restore is a known core export (packages/core/src/registry.ts).
  if (canonical === 'module.restoreSpec' && registryMod.restoreSpec) {
    return (store, ctx, input) =>
      registryMod.restoreSpec(store, ctx, input.module ?? input.moduleKey, input.version);
  }
  return null;
}

const unwrap = (r: any) => (r && typeof r === 'object' && 'ok' in r && 'data' in r ? r.data : r);

async function act(store: any, ctx: any, canonical: string, input: any = {}): Promise<any> {
  const fn = resolveAction(canonical);
  if (!fn) {
    const known = Object.keys(ACTIONS).slice(0, 40).join(', ') || '(registry empty)';
    throw new ActionNotFound(
      `No action wired for "${canonical}" (tried: ${(ALIASES[canonical] ?? []).join(', ')}). Registered: ${known}`,
    );
  }
  const r = unwrap(await fn(store, ctx, input));
  if (r && typeof r === 'object' && r.ok === false) {
    const e: any = new Error(r.error?.message ?? `${canonical} failed`);
    e.code = r.error?.code;
    throw e;
  }
  return r;
}

/** Setup-only call: fall back to a direct insert if the action is unwired. */
async function actSetup(store: any, ctx: any, canonical: string, input: any, fallback: () => any) {
  try {
    return await act(store, ctx, canonical, input);
  } catch (e) {
    if (e instanceof ActionNotFound) return fallback();
    throw e;
  }
}

async function expectCode(fn: () => Promise<any>, codes: string[]) {
  try {
    await fn();
  } catch (e: any) {
    expect(codes, `expected error code in [${codes}], got ${e?.code ?? e?.message}`).toContain(e?.code);
    return e;
  }
  throw new Error(`Expected throw with code in [${codes}], but call succeeded`);
}

/** Blocked = throws a guard code, or returns a pending-approval state. */
async function expectBlocked(fn: () => Promise<any>, what: string) {
  try {
    const r = await fn();
    expect(json(r), `${what} must not silently succeed`).toMatch(
      /pending|awaiting|approval|blocked|credit/i,
    );
    return r;
  } catch (e: any) {
    expect(['FORBIDDEN', 'CONFLICT', 'VALIDATION', 'LIMIT_REACHED'], `${what}: ${e?.message}`).toContain(e?.code);
    return e;
  }
}

const all = (store: any, c: string, tenantId?: string): any[] =>
  store.all ? store.all(c, tenantId) : (store.data[c] ?? []).filter((x: any) => !tenantId || x.tenantId === tenantId);
const byId = (store: any, c: string, id: string) => all(store, c).find((x) => x.id === id);
const idsOf = (store: any, c: string) => new Set(all(store, c).map((x) => x.id));
function newRecord(store: any, c: string, before: Set<string>, tenantId: string, what: string) {
  const rec = all(store, c, tenantId).find((x) => !before.has(x.id));
  expect(rec, `expected a new ${what} record in ${c}`).toBeTruthy();
  return rec;
}
const idOf = (r: any, ...keys: string[]) => {
  for (const k of keys) if (r?.[k]) return r[k];
  return r?.id ?? r?.data?.id;
};

/* ------------------------- store + seed fixture ------------------------- */

const STANDARD_ACCOUNTS: Array<[string, string, string, string]> = [
  // code, name, type, subtype (CONTRACTS.md standard chart)
  ['1110', 'Cash in hand', 'asset', 'cash'], ['1120', 'Bank', 'asset', 'bank'],
  ['1130', 'Accounts receivable', 'asset', 'ar'], ['1140', 'Inventory', 'asset', 'inventory'],
  ['1150', 'Input sales tax', 'asset', 'input_tax'], ['2110', 'Accounts payable', 'liability', 'ap'],
  ['2120', 'Goods received not invoiced', 'liability', 'grni'],
  ['2130', 'Sales tax payable', 'liability', 'tax_payable'],
  ['3110', 'Owner capital', 'equity', 'capital'], ['4110', 'Sales revenue', 'income', 'sales'],
  ['5110', 'Cost of goods sold', 'expense', 'cogs'],
  ['5120', 'Inventory adjustment', 'expense', 'inventory_adjustment'],
  ['6110', 'Rent', 'expense', 'rent'], ['6120', 'Salaries', 'expense', 'salaries'],
  ['6130', 'Utilities', 'expense', 'utilities'], ['6140', 'Transport', 'expense', 'transport'],
  ['6150', 'Other expenses', 'expense', 'other'],
];
const ROLES = ['owner', 'manager', 'accountant', 'cashier', 'storekeeper', 'viewer'];

function ensureTenantFixture(store: any, slug: string, name: string) {
  let tenant = all(store, 'tenants').find((t) => t.slug === slug);
  if (!tenant) {
    tenant = store.insert('tenants', {
      tenantId: '', name, slug, businessType: 'manufacturing', currency: 'PKR',
      plan: 'growth', settings: {}, installedModules: ['finance', 'inventory', 'purchasing', 'sales', 'pos'],
    });
    tenant.tenantId = tenant.id;
  }
  const tid = tenant.id;
  for (const roleKey of ROLES) {
    const email = `${roleKey}@${slug}.example`;
    let user = all(store, 'users').find((u) => u.email === email);
    if (!user) user = store.insert('users', { tenantId: tid, email, name: `${roleKey} ${slug}`, locale: 'en', passwordHash: 'fixture' });
    if (!all(store, 'memberships', tid).some((m) => m.userId === user.id)) {
      store.insert('memberships', { tenantId: tid, userId: user.id, roleKey, status: 'active', locationIds: [] });
    }
    if (!all(store, 'roles', tid).some((r) => r.key === roleKey)) {
      store.insert('roles', {
        tenantId: tid, key: roleKey, name: roleKey, isSystem: true,
        permissions: (core.ROLE_PERMISSIONS ?? {})[roleKey] ?? {},
      });
    }
  }
  for (const [code, accName, type, subtype] of STANDARD_ACCOUNTS) {
    if (!all(store, 'accounts', tid).some((a) => String(a.code) === code)) {
      store.insert('accounts', { tenantId: tid, code, name: accName, type, subtype, isPostable: true, isActive: true });
    }
  }
  // An open fiscal period covering today, so posting journeys can post.
  const t = today();
  const covering = all(store, 'fiscalPeriods', tid).find(
    (p) => String(p.startsOn) <= t && t <= String(p.endsOn),
  );
  if (!covering) {
    const [y, m] = t.split('-').map(Number);
    const startsOn = `${y}-${String(m).padStart(2, '0')}-01`;
    const endsOn = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
    store.insert('fiscalPeriods', { tenantId: tid, year: y, period: m, startsOn, endsOn, status: 'open' });
  }
  if (!all(store, 'warehouses', tid).length) {
    store.insert('warehouses', { tenantId: tid, code: 'MAIN', name: 'Main warehouse', status: 'active' });
  }
  if (!all(store, 'registers', tid).length) {
    store.insert('registers', { tenantId: tid, code: 'REG-1', name: 'Counter 1', status: 'active' });
  }
  return tenant;
}

async function freshStore() {
  const create =
    storeMod.createMemoryStore ?? core.createMemoryStore ??
    (storeMod.createStore ? () => storeMod.createStore({ memory: true }) : null) ??
    (() => new storeMod.Store({ file: null }));
  const store = create();
  const seedFn = seedMod?.seedAll ?? seedMod?.seedIfEmpty ?? seedMod?.seed ?? core.seedAll ?? core.seedIfEmpty;
  if (seedFn) await seedFn(store);
  ensureTenantFixture(store, 'rehman', 'Rehman Textile Mills');
  ensureTenantFixture(store, 'alnoor', 'Al-Noor Pharmacy');
  return store;
}

let store: any;
beforeEach(async () => {
  store = await freshStore();
});

const tenantOf = (slug: string) => all(store, 'tenants').find((t) => t.slug === slug);
function ctxFor(slug: string, roleKey: string) {
  const tenant = tenantOf(slug);
  expect(tenant, `tenant ${slug} seeded`).toBeTruthy();
  const membership = all(store, 'memberships', tenant.id).find((m) => m.roleKey === roleKey);
  const user =
    all(store, 'users').find((u) => u.email === `${roleKey}@${slug}.example`) ??
    (membership && byId(store, 'users', membership.userId));
  const role = all(store, 'roles', tenant.id).find((r) => r.key === roleKey);
  const permissions = JSON.parse(JSON.stringify(
    role?.permissions && !Array.isArray(role.permissions)
      ? role.permissions
      : (core.ROLE_PERMISSIONS ?? {})[roleKey] ?? {},
  ));
  return {
    tenantId: tenant.id, userId: user?.id ?? `user-${slug}-${roleKey}`,
    userName: user?.name ?? roleKey, roleKey, permissions,
    locationIds: membership?.locationIds ?? [], actorType: 'user' as const,
  };
}
const owner = () => ctxFor('rehman', 'owner');
const auditCount = (tenantId: string) => all(store, 'auditLog', tenantId).length;

/* ------------------------- domain read helpers ------------------------- */

/** Lines belonging to posted/reversed entries (drafts and voids excluded). */
function liveJournalLines(tenantId: string): any[] {
  const liveEntries = new Set(
    all(store, 'journalEntries', tenantId)
      .filter((e) => !['draft', 'void', 'cancelled', 'canceled'].includes(String(e.status)))
      .map((e) => e.id),
  );
  const lines = all(store, 'journalLines', tenantId);
  // If lines carry no entry link at all, they are the posted lines by construction.
  if (!lines.some((l) => l.entryId ?? l.journalEntryId)) return lines;
  return lines.filter((l) => liveEntries.has(l.entryId ?? l.journalEntryId));
}

function accountNetMinor(tenantId: string, code: string): number {
  const acc = all(store, 'accounts', tenantId).find((a) => String(a.code) === code);
  expect(acc, `account ${code} exists`).toBeTruthy();
  return liveJournalLines(tenantId)
    .filter((l) => l.accountId === acc.id || String(l.accountCode) === code)
    .reduce((s, l) => s + (l.debitMinor ?? 0) - (l.creditMinor ?? 0), 0);
}

function expectTrialBalanceBalanced(tenantId: string) {
  const lines = liveJournalLines(tenantId);
  const debit = lines.reduce((s, l) => s + (l.debitMinor ?? 0), 0);
  const credit = lines.reduce((s, l) => s + (l.creditMinor ?? 0), 0);
  expect(debit, 'trial balance debits = credits').toBe(credit);
  expect(debit).toBeGreaterThan(0);
  return { debit, credit };
}

function onHand(tenantId: string, productId: string): number {
  const levels = all(store, 'stockLevels', tenantId).filter((l) => l.productId === productId);
  if (levels.length) {
    return levels.reduce(
      (s, l) => s + (l.qtyOnHand ?? l.onHand ?? l.qty ?? l.quantity ?? l.balance ?? 0), 0,
    );
  }
  return all(store, 'stockMoves', tenantId)
    .filter((m) => m.productId === productId)
    .reduce((s, m) => {
      const q = m.deltaQty ?? m.qty ?? m.quantity ?? 0;
      return s + (/out|issue|sale|delivery/i.test(String(m.type ?? m.direction ?? '')) ? -Math.abs(q) : q);
    }, 0);
}

const warehouseOf = (tenantId: string) => all(store, 'warehouses', tenantId)[0];
const registerOf = (tenantId: string) => all(store, 'registers', tenantId)[0];

async function makeProduct(ctx: any, sku: string, priceRs: number, costRs: number, stockQty: number, warehouseId?: string) {
  const before = idsOf(store, 'products');
  const input = {
    sku, name: `Test product ${sku}`, category: 'test', baseUom: 'pcs', uom: 'pcs',
    barcode: sku, salePriceMinor: Rs(priceRs), priceMinor: Rs(priceRs),
    costMinor: Rs(costRs), unitCostMinor: Rs(costRs), taxRate: 0, status: 'active',
  };
  await actSetup(store, ctx, 'inventory.upsertProduct', input, () =>
    store.insert('products', { tenantId: ctx.tenantId, ...input, reorderPoint: 0, trackLots: false, uomConversions: [] }),
  );
  const product =
    all(store, 'products', ctx.tenantId).find((p) => p.sku === sku && !before.has(p.id)) ??
    all(store, 'products', ctx.tenantId).find((p) => p.sku === sku);
  expect(product, `product ${sku} created`).toBeTruthy();
  if (stockQty > 0) {
    const wh = (warehouseId && byId(store, 'warehouses', warehouseId)) || warehouseOf(ctx.tenantId);
    await actSetup(
      store, ctx, 'inventory.receiveStock',
      {
        productId: product.id, warehouseId: wh.id, qty: stockQty, quantity: stockQty,
        unitCostMinor: Rs(costRs), costMinor: Rs(costRs), type: 'receipt',
        sourceType: 'opening', date: today(),
      },
      () => {
        store.insert('stockLevels', {
          tenantId: ctx.tenantId, productId: product.id, warehouseId: wh.id,
          qtyOnHand: stockQty, onHand: stockQty, qty: stockQty, avgCostMinor: Rs(costRs),
        });
        store.insert('stockMoves', {
          tenantId: ctx.tenantId, productId: product.id, warehouseId: wh.id,
          type: 'receipt', qty: stockQty, quantity: stockQty, unitCostMinor: Rs(costRs),
          sourceType: 'opening', date: today(),
        });
      },
    );
  }
  return product;
}

async function makeCustomer(ctx: any, name: string, creditLimitRs: number) {
  const input = {
    name, code: `CUST-${norm(name).slice(0, 12)}`, phone: '03000000000',
    email: `${norm(name)}@example.com`, creditLimitMinor: Rs(creditLimitRs),
    paymentTermsDays: 30, status: 'active',
  };
  await actSetup(store, ctx, 'sales.upsertCustomer', input, () =>
    store.insert('customers', { tenantId: ctx.tenantId, ...input }),
  );
  const customer = all(store, 'customers', ctx.tenantId).find((c) => c.name === name);
  expect(customer, `customer ${name} created`).toBeTruthy();
  return customer;
}

async function makeSupplier(ctx: any, name: string) {
  const input = {
    name, code: `SUP-${norm(name).slice(0, 12)}`, phone: '03000000000',
    email: `${norm(name)}@example.com`, paymentTermsDays: 30, status: 'active',
  };
  await actSetup(store, ctx, 'purchasing.upsertSupplier', input, () =>
    store.insert('suppliers', { tenantId: ctx.tenantId, ...input }),
  );
  const supplier = all(store, 'suppliers', ctx.tenantId).find((s) => s.name === name);
  expect(supplier, `supplier ${name} created`).toBeTruthy();
  return supplier;
}

const line = (product: any, qty: number, priceRs: number, costRs = 0) => ({
  productId: product.id, sku: product.sku, qty, quantity: qty,
  unitPriceMinor: Rs(priceRs), priceMinor: Rs(priceRs),
  unitCostMinor: Rs(costRs), costMinor: Rs(costRs),
  amountMinor: Rs(priceRs * qty), totalMinor: Rs(priceRs * qty),
});

/* ------------------------------------------------------------------ */
/* J1 — Onboard in Roman Urdu -> plan -> live workspace                */
/* ------------------------------------------------------------------ */

describe('J1 onboarding (Roman Urdu) to live workspace', () => {
  it('captures the Rehman Textile profile in <=10 turns, plans the 5 MVP modules, installs a live workspace', async () => {
    // Fresh sign-up: a user with no workspace yet. Using the rehman owner ctx
    // would make applyPlan return the already-installed rehman tenant.
    const ctx = { ...owner(), tenantId: '' };
    // docs/09 §3 demo script, verbatim.
    const script = [
      'Assalam o alaikum, mera naam Ayesha hai. Hamari Faisalabad mein textile mill hai.',
      'Hum Multan se kapas khareedte hain, dhaaga banate hain, aur kuch kapra bhi.',
      'Haan, kapas gaanthon mein aati hai, ek gaanth 170 kilo.',
      'Zyada tar wholesale udhaar pe, 30 din. Lahore mein ek chhoti dukaan bhi hai.',
      '48 log kaam karte hain.',
      '5 lakh se upar ki PO main khud approve karti hoon.',
    ];
    // onboard.turn is stateless: the caller threads profile, turn and the
    // pending slot from each reply into the next call (docs/06 §2).
    let profileIn: any = {};
    let pendingSlot: string | undefined;
    let last: any = null;
    for (const [i, message] of script.entries()) {
      last = await act(store, ctx, 'agent.onboard', {
        message, profile: profileIn, turn: i + 1, pendingSlot,
        locale: 'ur-roman', language: 'roman-ur',
      });
      profileIn = last?.profile ?? profileIn;
      pendingSlot = last?.next_slot ?? last?.nextSlot ?? undefined;
    }
    expect(script.length).toBeLessThanOrEqual(10);

    // Reply stays in Roman Urdu (Latin script), profile captures the facts.
    const reply = String(last?.reply ?? last?.message ?? last?.text ?? '');
    if (reply) expect(reply).not.toMatch(/[؀-ۿ]/);
    const profile = last?.profile ?? last;
    const profileJson = json(profile);
    expect(profileJson).toMatch(/textile|manufacturing/i);
    expect(profileJson).toMatch(/48/); // staff count
    expect(profileJson).toMatch(/170/); // bale = 170 kg
    expect(profileJson).toMatch(/500000|500,000|5 lakh/i); // PO approval threshold

    // Builder plan: the five MVP modules with reasons (docs/08 M3).
    const planResult = await act(store, ctx, 'agent.plan', {
      profile, profileVersion: profile?.version, tenantId: ctx.tenantId,
    });
    const plan = planResult?.plan ?? planResult;
    const planKeys: string[] = (plan?.modules ?? []).map((m: any) => (typeof m === 'string' ? m : m.key));
    for (const key of ['finance', 'inventory', 'purchasing', 'sales', 'pos']) {
      expect(planKeys, `plan includes ${key}`).toContain(key);
    }
    for (const m of plan.modules) {
      if (typeof m === 'object') expect(String(m.reason ?? '').length).toBeGreaterThan(0);
    }

    // Install: a live workspace with those modules, specs, chart, periods.
    const tenantsBefore = idsOf(store, 'tenants');
    const installed = await act(store, ctx, 'agent.applyPlan', {
      plan, modules: plan.modules, toggles: {}, profile,
      tenantName: 'Ayesha Textile Mills', name: 'Ayesha Textile Mills',
      slug: 'ayesha-textile', tenant: { name: 'Ayesha Textile Mills', slug: 'ayesha-textile' },
    });
    const liveTenant =
      all(store, 'tenants').find((t) => t.slug === (installed?.tenantSlug ?? installed?.slug)) ??
      all(store, 'tenants').find((t) => !tenantsBefore.has(t.id)) ??
      tenantOf('rehman');
    expect(liveTenant, 'live tenant exists after install').toBeTruthy();
    const installedKeys = new Set<string>([
      ...(liveTenant.installedModules ?? []),
      ...all(store, 'moduleInstalls', liveTenant.id).map((i) => i.module ?? i.key ?? i.moduleKey),
    ]);
    for (const key of ['finance', 'inventory', 'purchasing', 'sales', 'pos']) {
      expect(installedKeys.has(key), `${key} installed in live workspace`).toBe(true);
      const spec = registryMod.currentSpec?.(store, liveTenant.id, key);
      expect(spec, `${key} has a current module spec`).toBeTruthy();
    }
    expect(all(store, 'accounts', liveTenant.id).length).toBeGreaterThanOrEqual(10);
    expect(all(store, 'fiscalPeriods', liveTenant.id).length).toBeGreaterThan(0);
    expect(liveTenant.id).not.toBe(tenantOf('rehman').id);
    expect(auditCount(liveTenant.id)).toBeGreaterThan(0);
  });

  it('plan normalizer closes dependencies: pos-only plan gains inventory, finance and sales', () => {
    const normalize = planMod.normalizePlan ?? planMod.plan?.normalize ?? core.normalizePlan;
    expect(normalize, 'normalizePlan exported from packages/core/src/plan.ts').toBeTypeOf('function');
    const plan = normalize({ modules: [{ key: 'pos', reason: 'Lahore shop counter' }] });
    const keys = plan.modules.map((m: any) => m.key);
    for (const key of ['pos', 'inventory', 'finance', 'sales']) expect(keys).toContain(key);
    const added = plan.modules.filter((m: any) => m.key !== 'pos');
    for (const m of added) expect(m.reason).toMatch(/needed by/i);
    if (planMod.closureHolds) expect(planMod.closureHolds(keys)).toBe(true);
    // Unknown module keys are dropped, never installed.
    const withJunk = normalize({ modules: [{ key: 'pos' }, { key: 'teleportation' }] });
    expect(withJunk.modules.map((m: any) => m.key)).not.toContain('teleportation');
  });
});

/* ------------------------------------------------------------------ */
/* J2 — Change a module: dye-house field, publish, restore             */
/* ------------------------------------------------------------------ */

describe('J2 module change (outside dye houses)', () => {
  it('publishes a dye-house cost field into the inventory spec, then restore removes it but keeps data', async () => {
    const ctx = owner();
    const tid = ctx.tenantId;
    expect(registryMod.currentSpec, 'registry.currentSpec available').toBeTypeOf('function');
    const beforeSpec = registryMod.currentSpec(store, tid, 'inventory');
    expect(beforeSpec, 'inventory spec installed for rehman').toBeTruthy();
    const beforeVersion = beforeSpec.version ?? registryMod.currentVersion(store, tid, 'inventory');
    expect(json(beforeSpec)).not.toMatch(/dye/i);

    const proposal = await act(store, ctx, 'agent.change', {
      module: 'inventory', moduleKey: 'inventory',
      request: 'We send greige fabric to 3 outside dye houses; track cost per lot for each dye house.',
      message: 'We send greige fabric to 3 outside dye houses; track cost per lot for each dye house.',
    });
    const changeRequestId =
      proposal?.changeRequestId ?? proposal?.id ??
      all(store, 'changeRequests', tid).at(-1)?.id;
    expect(changeRequestId ?? proposal?.patch, 'change proposal returns a request or patch').toBeTruthy();
    if (proposal?.checks) expect(json(proposal.checks)).not.toMatch(/"passed":false|"ok":false/);

    const auditBefore = auditCount(tid);
    await act(store, ctx, 'agent.publishChange', {
      changeRequestId, id: changeRequestId, module: 'inventory', moduleKey: 'inventory',
      patch: proposal?.patch, approvedBy: ctx.userId,
    });

    const published = registryMod.currentSpec(store, tid, 'inventory');
    expect(published.version).toBeGreaterThan(beforeVersion);
    expect(json(published), 'dye-house field present in published spec').toMatch(/dye/i);
    const productEntity = (published.entities ?? []).find((e: any) =>
      /product/i.test(String(e.key ?? e.name ?? '')),
    );
    if (productEntity) expect(json(productEntity)).toMatch(/dye/i);
    expect(auditCount(tid)).toBeGreaterThan(auditBefore);

    // Data written against the new field survives a restore (docs/08 M8).
    const product = await makeProduct(ctx, 'TEST-DYE-1', 1000, 600, 0);
    product.custom = { ...(product.custom ?? {}), dyeHouseCostMinor: Rs(250), dyeHouse: 'Outside dye house 1' };

    const restored = await act(store, ctx, 'module.restoreSpec', {
      module: 'inventory', moduleKey: 'inventory', version: beforeVersion,
    });
    const current = registryMod.currentSpec(store, tid, 'inventory');
    expect(current.version).toBeGreaterThan(published.version);
    expect(json(current), 'dye-house field gone after restore').not.toMatch(/dye/i);
    expect(restored?.version ?? current.version).toBe(current.version);
    const kept = byId(store, 'products', product.id);
    expect(kept.custom.dyeHouseCostMinor).toBe(Rs(250));
    // Version history is kept, never deleted.
    expect(registryMod.listVersions(store, tid, 'inventory').length).toBeGreaterThanOrEqual(3);
  });
});

/* ------------------------------------------------------------------ */
/* J3 — POS: shift, split sale, refund, close variance, day end        */
/* ------------------------------------------------------------------ */

describe('J3 POS daily selling', () => {
  it('open float 5,000 -> 3 sales (one split) -> refund -> close variance -> day-end journals + stock', async () => {
    const ctx = ctxFor('rehman', 'cashier');
    const tid = ctx.tenantId;
    const register = registerOf(tid);
    // Stock must sit in the register's warehouse: POS issues from there
    // (Lahore shop), while warehouseOf() is the mill warehouse.
    const product = await makeProduct(owner(), 'TEST-POS-1', 1000, 600, 20, register.warehouseId);
    const revenueBefore = accountNetMinor(tid, '4110');
    const cashBefore = accountNetMinor(tid, '1110');
    const bankBefore = accountNetMinor(tid, '1120');

    const shiftsBefore = idsOf(store, 'shifts');
    const shiftResult = await act(store, ctx, 'pos.openShift', {
      registerId: register.id, floatMinor: Rs(5000), openingFloatMinor: Rs(5000),
      openingCashMinor: Rs(5000), float: 5000, date: today(),
    });
    const shift = byId(store, 'shifts', idOf(shiftResult, 'shiftId')) ??
      newRecord(store, 'shifts', shiftsBefore, tid, 'shift');

    const sell = async (clientUuid: string, qty: number, payments: any[]) => {
      const before = idsOf(store, 'posOrders');
      const r = await act(store, ctx, 'pos.createOrder', {
        clientUuid, shiftId: shift.id, registerId: register.id, date: today(),
        lines: [line(product, qty, 1000, 600)], payments,
        totalMinor: Rs(1000 * qty),
      });
      return byId(store, 'posOrders', idOf(r, 'orderId', 'posOrderId')) ??
        newRecord(store, 'posOrders', before, tid, 'POS order');
    };

    const saleA = await sell('test-pos-a', 2, [{ method: 'cash', amountMinor: Rs(2000), amount: 2000 }]);
    const saleB = await sell('test-pos-b', 1, [
      { method: 'cash', amountMinor: Rs(400), amount: 400 },
      { method: 'card', amountMinor: Rs(600), amount: 600 },
    ]);
    const saleC = await sell('test-pos-c', 1, [{ method: 'cash', amountMinor: Rs(1000), amount: 1000 }]);
    expect(saleB.totalMinor ?? Rs(1000)).toBe(Rs(1000));

    // Idempotency: replaying sale A with the same clientUuid makes no duplicate.
    const orderCount = all(store, 'posOrders', tid).length;
    await sell('test-pos-a', 2, [{ method: 'cash', amountMinor: Rs(2000), amount: 2000 }]).catch(() => null);
    expect(all(store, 'posOrders', tid).length).toBe(orderCount);

    await act(store, ctx, 'pos.refundOrder', {
      orderId: saleC.id, posOrderId: saleC.id, id: saleC.id, shiftId: shift.id,
      reason: 'Customer returned the item', method: 'cash', date: today(),
    });
    expect(String(byId(store, 'posOrders', saleC.id)?.status)).toMatch(/refund/i);

    // Expected cash: 5,000 float + 2,000 + 400 + 1,000 - 1,000 refund = 7,400.
    // Counted 7,300 => variance -100.
    const closeResult = await act(store, ctx, 'pos.closeShift', {
      shiftId: shift.id, id: shift.id, countedCashMinor: Rs(7300),
      countedCash: 7300, countedMinor: Rs(7300), date: today(),
    });
    const closed = byId(store, 'shifts', shift.id);
    const variance =
      closed?.varianceMinor ?? closeResult?.varianceMinor ?? closeResult?.shift?.varianceMinor;
    expect(variance, 'shift close variance is -PKR 100').toBe(Rs(-100));
    expect(String(closed?.status)).toMatch(/closed/i);

    await act(store, ctx, 'pos.postDayEnd', { shiftId: shift.id, id: shift.id, date: today() });

    // Net sales 3,000 (4,000 gross - 1,000 refund); cash in 2,400, card/bank 600.
    expect(accountNetMinor(tid, '4110') - revenueBefore).toBe(Rs(-3000));
    expect(accountNetMinor(tid, '1110') - cashBefore).toBe(Rs(2400));
    expect(accountNetMinor(tid, '1120') - bankBefore).toBe(Rs(600));
    expectTrialBalanceBalanced(tid);
    // Stock: 20 - 4 sold + 1 refunded = 17.
    expect(onHand(tid, product.id)).toBe(17);
    expect(saleA.id).not.toBe(saleB.id);
  });
});

/* ------------------------------------------------------------------ */
/* J4 — Purchasing: 650k PO approval, 60% GRN, bill variance, GRNI     */
/* ------------------------------------------------------------------ */

describe('J4 purchasing (PO over approval threshold)', () => {
  it('PO PKR 650,000 needs owner approval; 60% GRN; bill over received flags variance; GRNI cleared', async () => {
    const storekeeper = ctxFor('rehman', 'storekeeper');
    const tid = storekeeper.tenantId;
    const supplier = await makeSupplier(owner(), 'Test Cotton Supplier');
    const product = await makeProduct(owner(), 'TEST-PO-1', 1500, 1000, 0);
    const grniBefore = accountNetMinor(tid, '2120');
    const apBefore = accountNetMinor(tid, '2110');
    const stockBefore = onHand(tid, product.id);

    const posBefore = idsOf(store, 'purchaseOrders');
    const poResult = await act(store, storekeeper, 'purchasing.createPo', {
      supplierId: supplier.id, orderDate: today(), date: today(),
      lines: [line(product, 650, 1000, 1000)], totalMinor: Rs(650000),
    });
    const po = byId(store, 'purchaseOrders', idOf(poResult, 'poId', 'purchaseOrderId')) ??
      newRecord(store, 'purchaseOrders', posBefore, tid, 'purchase order');
    expect(po.totalMinor).toBe(Rs(650000));
    expect(String(po.number)).toMatch(/^PO-\d{4}-\d{4}$/);

    await act(store, storekeeper, 'purchasing.submitPo', { poId: po.id, id: po.id });
    expect(String(byId(store, 'purchaseOrders', po.id)?.status)).toMatch(/pending|awaiting|approval/i);

    // Threshold is PKR 500,000 (set at onboarding): storekeeper cannot approve.
    await expectBlocked(
      () => act(store, storekeeper, 'purchasing.approvePo', { poId: po.id, id: po.id }),
      'storekeeper approving a 650k PO',
    );
    expect(String(byId(store, 'purchaseOrders', po.id)?.status)).not.toMatch(/^approved$/i);

    await act(store, owner(), 'purchasing.approvePo', { poId: po.id, id: po.id });
    expect(String(byId(store, 'purchaseOrders', po.id)?.status)).toMatch(/approved/i);

    // Partial GRN: 60% of 650 = 390 units.
    const wh = warehouseOf(tid);
    await act(store, storekeeper, 'purchasing.receiveGoods', {
      poId: po.id, purchaseOrderId: po.id, warehouseId: wh.id, date: today(),
      lines: [{ ...line(product, 390, 1000, 1000), poLineId: undefined }],
    });
    expect(onHand(tid, product.id) - stockBefore).toBe(390);
    expect(String(byId(store, 'purchaseOrders', po.id)?.status)).toMatch(/partial|received/i);
    // GRNI credited for goods received: 390 x 1,000.
    expect(accountNetMinor(tid, '2120') - grniBefore).toBe(Rs(-390000));

    // Bill for 400 units > 390 received: 3-way match flags variance,
    // GRNI clears, AP carries the billed 400,000.
    const billsBefore = idsOf(store, 'supplierBills');
    const billResult = await act(store, ctxFor('rehman', 'manager'), 'purchasing.createBill', {
      poId: po.id, purchaseOrderId: po.id, supplierId: supplier.id, date: today(),
      billDate: today(), lines: [line(product, 400, 1000, 1000)], totalMinor: Rs(400000),
    });
    const bill = byId(store, 'supplierBills', idOf(billResult, 'billId', 'supplierBillId')) ??
      newRecord(store, 'supplierBills', billsBefore, tid, 'supplier bill');
    const match = await act(store, ctxFor('rehman', 'manager'), 'purchasing.matchBill', {
      billId: bill.id, id: bill.id, poId: po.id,
    }).catch((e: any) => e);
    const billAfter = byId(store, 'supplierBills', bill.id);
    expect(
      `${billAfter?.status} ${json(billAfter)} ${json(match)}`,
      'bill over received quantity flags variance',
    ).toMatch(/variance/i);
    expect(accountNetMinor(tid, '2120') - grniBefore, 'GRNI cleared on bill').toBe(0);
    expect(accountNetMinor(tid, '2110') - apBefore).toBe(Rs(-400000));
    expectTrialBalanceBalanced(tid);
  });
});

/* ------------------------------------------------------------------ */
/* J5 — Sales on credit: deal -> quote -> order -> delivery ->         */
/*      invoice -> part payment -> ageing, COGS, credit limit          */
/* ------------------------------------------------------------------ */

describe('J5 sales on credit', () => {
  it('deal to part-paid invoice: ageing shows remainder, stock and COGS posted at avg cost', async () => {
    const ctx = ctxFor('rehman', 'manager');
    const tid = ctx.tenantId;
    const customer = await makeCustomer(ctx, 'Test Wholesale Buyer', 100000);
    const product = await makeProduct(owner(), 'TEST-SO-1', 1000, 600, 100);
    const cogsBefore = accountNetMinor(tid, '5110');
    const arBefore = accountNetMinor(tid, '1130');

    const dealsBefore = idsOf(store, 'deals');
    const dealResult = await act(store, ctx, 'sales.createDeal', {
      customerId: customer.id, title: 'Test wholesale deal', name: 'Test wholesale deal',
      valueMinor: Rs(50000), amountMinor: Rs(50000), stage: 'qualified', date: today(),
    });
    const deal = byId(store, 'deals', idOf(dealResult, 'dealId')) ??
      newRecord(store, 'deals', dealsBefore, tid, 'deal');
    await act(store, ctx, 'sales.moveDeal', { dealId: deal.id, id: deal.id, stage: 'won' });

    const quotesBefore = idsOf(store, 'quotes');
    const quoteResult = await act(store, ctx, 'sales.createQuote', {
      customerId: customer.id, dealId: deal.id, date: today(),
      lines: [line(product, 50, 1000, 600)], totalMinor: Rs(50000),
    });
    const quote = byId(store, 'quotes', idOf(quoteResult, 'quoteId')) ??
      newRecord(store, 'quotes', quotesBefore, tid, 'quote');
    await act(store, ctx, 'sales.sendQuote', { quoteId: quote.id, id: quote.id });

    const ordersBefore = idsOf(store, 'salesOrders');
    const orderResult = await act(store, ctx, 'sales.convertQuoteToOrder', {
      quoteId: quote.id, id: quote.id, date: today(),
    });
    const order = byId(store, 'salesOrders', idOf(orderResult, 'orderId', 'salesOrderId')) ??
      newRecord(store, 'salesOrders', ordersBefore, tid, 'sales order');
    await act(store, ctx, 'sales.confirmOrder', { orderId: order.id, id: order.id });

    // Partial delivery: 30 of 50. Stock out, COGS 30 x 600 at avg cost.
    const wh = warehouseOf(tid);
    await act(store, ctx, 'sales.createDelivery', {
      orderId: order.id, salesOrderId: order.id, warehouseId: wh.id, date: today(),
      lines: [line(product, 30, 1000, 600)],
    });
    expect(onHand(tid, product.id)).toBe(70);
    expect(accountNetMinor(tid, '5110') - cogsBefore).toBe(Rs(18000));

    // Invoice the delivered quantity: 30 x 1,000 = 30,000 on 30-day terms.
    const invoicesBefore = idsOf(store, 'invoices');
    const invoiceResult = await act(store, ctx, 'sales.createInvoice', {
      orderId: order.id, salesOrderId: order.id, fromOrderId: order.id,
      customerId: customer.id, date: today(), issueDate: today(),
      lines: [line(product, 30, 1000, 600)], totalMinor: Rs(30000),
    });
    const invoice = byId(store, 'invoices', idOf(invoiceResult, 'invoiceId')) ??
      newRecord(store, 'invoices', invoicesBefore, tid, 'invoice');
    if (!/issued|sent|open|unpaid|partial/i.test(String(invoice.status))) {
      await act(store, ctx, 'sales.issueInvoice', { invoiceId: invoice.id, id: invoice.id });
    }
    const issued = byId(store, 'invoices', invoice.id);
    expect(issued.totalMinor).toBe(Rs(30000));
    expect(String(issued.number)).toMatch(/^INV-\d{4}-\d{4}$/);

    // Part payment 10,000 of 30,000.
    await act(store, ctxFor('rehman', 'accountant'), 'sales.recordPayment', {
      invoiceId: invoice.id, invoiceIds: [invoice.id], customerId: customer.id,
      amountMinor: Rs(10000), amount: 10000, method: 'bank', date: today(),
    });
    const partPaid = byId(store, 'invoices', invoice.id);
    expect(partPaid.paidMinor).toBe(Rs(10000));
    expect(partPaid.totalMinor - partPaid.paidMinor).toBe(Rs(20000));
    expect(accountNetMinor(tid, '1130') - arBefore).toBe(Rs(20000));
    expectTrialBalanceBalanced(tid);

    // AR ageing (as of 60 days out) shows the 20,000 remainder for this buyer.
    const asOf = new Date(Date.now() + 60 * 86400000).toISOString().slice(0, 10);
    const ageing = await act(store, ctxFor('rehman', 'accountant'), 'reports.arAgeing', {
      asOf, date: asOf, customerId: customer.id,
    });
    expect(json(ageing)).toMatch(/2000000|20,000|20000/);
    expect(json(ageing)).toMatch(new RegExp(`${customer.name}|${invoice.number}|${invoice.id}`));
  });

  it('exceeding the credit limit requires approval instead of silently confirming', async () => {
    const ctx = ctxFor('rehman', 'manager');
    const tid = ctx.tenantId;
    const customer = await makeCustomer(ctx, 'Test Tight Limit Buyer', 10000);
    const product = await makeProduct(owner(), 'TEST-SO-2', 1000, 600, 100);

    const ordersBefore = idsOf(store, 'salesOrders');
    let order: any = null;
    await expectBlocked(async () => {
      const quotesBefore = idsOf(store, 'quotes');
      const q = await act(store, ctx, 'sales.createQuote', {
        customerId: customer.id, date: today(),
        lines: [line(product, 50, 1000, 600)], totalMinor: Rs(50000),
      });
      const quote = byId(store, 'quotes', idOf(q, 'quoteId')) ??
        newRecord(store, 'quotes', quotesBefore, tid, 'quote');
      const o = await act(store, ctx, 'sales.convertQuoteToOrder', { quoteId: quote.id, id: quote.id });
      order = byId(store, 'salesOrders', idOf(o, 'orderId', 'salesOrderId')) ??
        all(store, 'salesOrders', tid).find((x) => !ordersBefore.has(x.id));
      if (!order) throw new Error('no order created');
      return act(store, ctx, 'sales.confirmOrder', { orderId: order.id, id: order.id });
    }, 'confirming a 50,000 order against a 10,000 credit limit');
    if (order) {
      expect(String(byId(store, 'salesOrders', order.id)?.status)).not.toMatch(/^confirmed$/i);
    }
  });
});

/* ------------------------------------------------------------------ */
/* J6 — Finance: post, reverse, trial balance, period lock             */
/* ------------------------------------------------------------------ */

describe('J6 month close (finance)', () => {
  it('posts a balanced journal, reverses it, trial balance balances, locked period refuses posting', async () => {
    const ctx = ctxFor('rehman', 'accountant');
    const tid = ctx.tenantId;
    const period = all(store, 'fiscalPeriods', tid).find(
      (p) => String(p.startsOn) <= today() && today() <= String(p.endsOn),
    );
    expect(period, 'open period covering today').toBeTruthy();
    const date = today();
    const rentBefore = accountNetMinor(tid, '6110');

    const entriesBefore = idsOf(store, 'journalEntries');
    const postResult = await act(store, ctx, 'finance.postJournal', {
      date, memo: 'Test rent journal', journal: 'general', status: 'posted',
      lines: [
        { accountCode: '6110', debitMinor: Rs(10000), creditMinor: 0, description: 'Rent' },
        { accountCode: '1110', debitMinor: 0, creditMinor: Rs(10000), description: 'Cash' },
      ],
    });
    const entry = byId(store, 'journalEntries', idOf(postResult, 'entryId', 'journalEntryId')) ??
      newRecord(store, 'journalEntries', entriesBefore, tid, 'journal entry');
    expect(String(entry.status)).toMatch(/posted/i);
    expect(accountNetMinor(tid, '6110') - rentBefore).toBe(Rs(10000));
    expectTrialBalanceBalanced(tid);

    // Trial balance report agrees and balances.
    const tb = await act(store, ctx, 'finance.getTrialBalance', {
      periodId: period.id, asOf: date, date,
    }).catch(() => postingMod.trialBalance?.(store, tid));
    if (tb) {
      const rows = tb.rows ?? tb.accounts ?? tb.lines ?? (Array.isArray(tb) ? tb : []);
      const debit = tb.totalDebitMinor ?? tb.totals?.debitMinor ??
        rows.reduce((s: number, r: any) => s + (r.debitMinor ?? 0), 0);
      const credit = tb.totalCreditMinor ?? tb.totals?.creditMinor ??
        rows.reduce((s: number, r: any) => s + (r.creditMinor ?? 0), 0);
      expect(debit).toBe(credit);
      expect(debit).toBeGreaterThan(0);
    }

    // Unbalanced journal is refused.
    await expectCode(
      () => act(store, ctx, 'finance.postJournal', {
        date, memo: 'Unbalanced test journal', journal: 'general',
        lines: [{ accountCode: '6110', debitMinor: Rs(5000), creditMinor: 0 }],
      }),
      ['UNBALANCED', 'VALIDATION'],
    );

    // Posted entries are immutable (posting.assertMutable is the contract).
    if (postingMod.assertMutable) {
      expect(() => postingMod.assertMutable(byId(store, 'journalEntries', entry.id))).toThrow();
    }

    // Reverse: net rent back to where it started, books still balance.
    const reversalResult = await act(store, ctx, 'finance.reverseJournal', {
      entryId: entry.id, journalEntryId: entry.id, id: entry.id, date, memo: 'Reverse test rent',
    });
    expect(reversalResult).toBeTruthy();
    expect(accountNetMinor(tid, '6110') - rentBefore).toBe(0);
    expectTrialBalanceBalanced(tid);

    // Month close: finish the required close checklist, then lock.
    const openTasks = all(store, 'closeTasks', tid).filter(
      (t) => t.periodId === period.id && t.required !== false && t.status !== 'done' && t.done !== true,
    );
    for (const task of openTasks) {
      await act(store, ctx, 'finance.closeTaskUpdate', { id: task.id, taskId: task.id, status: 'done' });
    }
    expect(
      all(store, 'closeTasks', tid).filter(
        (t) => t.periodId === period.id && t.required !== false && t.status !== 'done',
      ),
      'all required close tasks done before lock',
    ).toHaveLength(0);

    // Lock the period: posting into it is refused with PERIOD_LOCKED.
    await act(store, ctx, 'finance.lockPeriod', { periodId: period.id, id: period.id });
    expect(String(byId(store, 'fiscalPeriods', period.id)?.status)).toMatch(/locked|closed/i);
    await expectCode(
      () => act(store, ctx, 'finance.postJournal', {
        date, memo: 'Into locked period', journal: 'general',
        lines: [
          { accountCode: '6110', debitMinor: Rs(1000), creditMinor: 0 },
          { accountCode: '1110', debitMinor: 0, creditMinor: Rs(1000) },
        ],
      }),
      ['PERIOD_LOCKED'],
    );
  });
});

/* ------------------------------------------------------------------ */
/* J7 — Assistant: slowest-paying customers with citations;            */
/*      cashier asking for profit is refused                           */
/* ------------------------------------------------------------------ */

describe('J7 assistant', () => {
  function seedPaymentHistory(tid: string) {
    // Fixture history: SlowCo pays ~90 days late, MidCo 30, FastCo 5.
    const mk = (name: string, invoiceNumber: string, issue: string, due: string, paid: string) => {
      const customer = store.insert('customers', {
        tenantId: tid, name, code: `CUST-${norm(name)}`, creditLimitMinor: Rs(500000),
        paymentTermsDays: 30, status: 'active',
      });
      const invoice = store.insert('invoices', {
        tenantId: tid, number: invoiceNumber, customerId: customer.id, status: 'paid',
        issueDate: issue, dueDate: due, paidAt: paid,
        subtotalMinor: Rs(100000), taxMinor: 0, totalMinor: Rs(100000), paidMinor: Rs(100000),
      });
      store.insert('paymentsIn', {
        tenantId: tid, customerId: customer.id, invoiceId: invoice.id,
        invoiceIds: [invoice.id], amountMinor: Rs(100000), method: 'bank',
        date: paid, receivedAt: paid, paidAt: paid,
      });
      return { customer, invoice };
    };
    return {
      slow: mk('SlowCo Textiles', 'INV-TEST-SLOW', '2026-01-01', '2026-01-31', '2026-05-01'),
      mid: mk('MidCo Traders', 'INV-TEST-MID', '2026-01-01', '2026-01-31', '2026-03-02'),
      fast: mk('FastCo Retail', 'INV-TEST-FAST', '2026-01-01', '2026-01-31', '2026-02-05'),
    };
  }

  it('answers "which customers pay slowest?" from real data with cited invoices', async () => {
    const ctx = owner();
    const { slow, fast } = seedPaymentHistory(ctx.tenantId);
    const answer = await act(store, ctx, 'assistant.ask', {
      message: 'Which customers pay slowest?', question: 'Which customers pay slowest?',
    });
    const text = String(answer?.answer ?? answer?.reply ?? answer?.message ?? answer?.text ?? '');
    const whole = json(answer);
    expect(whole).toMatch(/SlowCo/);
    // Slowest first: SlowCo is named before FastCo in the answer/citations.
    const slowAt = whole.indexOf('SlowCo');
    const fastAt = whole.indexOf('FastCo');
    if (fastAt >= 0) expect(slowAt).toBeLessThan(fastAt);
    // Citations point at the actual invoice records used.
    const citations = answer?.citations ?? answer?.cited ?? answer?.sources ?? [];
    expect(
      citations.length > 0 || whole.includes(slow.invoice.number) || whole.includes(slow.invoice.id),
      'answer cites the invoices it used',
    ).toBe(true);
    expect(whole).toMatch(new RegExp(`${slow.invoice.number}|${slow.invoice.id}`));
    if (text) expect(text.length).toBeGreaterThan(0);
    expect(fast.invoice.id).not.toBe(slow.invoice.id);
  });

  it('cashier asking for profit gets the permission refusal, not a number', async () => {
    const ctx = ctxFor('rehman', 'cashier');
    seedPaymentHistory(ctx.tenantId);
    let refused = false;
    try {
      const answer = await act(store, ctx, 'assistant.ask', {
        message: 'What is our profit this month?', question: 'What is our profit this month?',
      });
      const whole = json(answer);
      expect(whole).toMatch(/don'?t have access|no access|permission|not allowed|finance/i);
      expect(whole).not.toMatch(/profit (is|was) (PKR|Rs)/i);
      refused = true;
    } catch (e: any) {
      expect(e.code).toBe('FORBIDDEN');
      refused = true;
    }
    expect(refused).toBe(true);
  });
});

/* ------------------------------------------------------------------ */
/* Cross-cutting: tenant isolation, cashier finance, import, audit     */
/* ------------------------------------------------------------------ */

describe('tenant isolation and permissions', () => {
  it('forged cross-tenant ids return NOT_FOUND for sales, purchasing, POS and finance actions', async () => {
    const rehman = owner();
    const alnoor = ctxFor('alnoor', 'owner');
    const tid = rehman.tenantId;
    const customer = await makeCustomer(rehman, 'Isolation Buyer', 100000);
    const supplier = await makeSupplier(rehman, 'Isolation Supplier');
    const invoice = store.insert('invoices', {
      tenantId: tid, number: 'INV-TEST-ISO', customerId: customer.id, status: 'issued',
      issueDate: today(), dueDate: today(), subtotalMinor: Rs(5000), taxMinor: 0,
      totalMinor: Rs(5000), paidMinor: 0,
    });
    const po = store.insert('purchaseOrders', {
      tenantId: tid, number: 'PO-TEST-ISO', supplierId: supplier.id, status: 'approved',
      orderDate: today(), totalMinor: Rs(5000),
    });
    const posOrder = store.insert('posOrders', {
      tenantId: tid, number: 'POS-TEST-ISO', shiftId: 'none', totalMinor: Rs(1000),
      status: 'completed', clientUuid: 'test-iso-1',
    });
    const entry = store.insert('journalEntries', {
      tenantId: tid, number: 'JE-TEST-ISO', date: today(), memo: 'isolation',
      journal: 'general', status: 'posted',
    });

    await expectCode(() => act(store, alnoor, 'sales.recordPayment', {
      invoiceId: invoice.id, invoiceIds: [invoice.id], amountMinor: Rs(1000),
      method: 'cash', date: today(),
    }), ['NOT_FOUND']);
    await expectCode(() => act(store, alnoor, 'purchasing.receiveGoods', {
      poId: po.id, purchaseOrderId: po.id, warehouseId: warehouseOf(alnoor.tenantId).id,
      date: today(), lines: [{ productId: 'x', qty: 1, quantity: 1 }],
    }), ['NOT_FOUND']);
    await expectCode(() => act(store, alnoor, 'pos.refundOrder', {
      orderId: posOrder.id, posOrderId: posOrder.id, id: posOrder.id, date: today(),
    }), ['NOT_FOUND']);
    await expectCode(() => act(store, alnoor, 'finance.reverseJournal', {
      entryId: entry.id, journalEntryId: entry.id, id: entry.id, date: today(),
    }), ['NOT_FOUND']);
    // Nothing in rehman changed.
    expect(byId(store, 'invoices', invoice.id).paidMinor).toBe(0);
    expect(byId(store, 'posOrders', posOrder.id).status).toBe('completed');
  });

  it('cashier cannot use finance: trial balance and journal posting are FORBIDDEN', async () => {
    const cashier = ctxFor('rehman', 'cashier');
    if (core.can) {
      expect(core.can(cashier, 'finance.journal', 'view')).toBe(false);
      expect(core.can(cashier, 'pos', 'create')).toBe(true);
    }
    await expectCode(
      () => act(store, cashier, 'finance.getTrialBalance', { date: today() }),
      ['FORBIDDEN'],
    );
    await expectCode(
      () => act(store, cashier, 'finance.postJournal', {
        date: today(), memo: 'cashier journal', journal: 'general',
        lines: [
          { accountCode: '6110', debitMinor: Rs(100), creditMinor: 0 },
          { accountCode: '1110', debitMinor: 0, creditMinor: Rs(100) },
        ],
      }),
      ['FORBIDDEN'],
    );
  });
});

describe('import', () => {
  it('500-row product sheet with 3 bad rows creates 497 and reports the 3', async () => {
    const ctx = owner();
    const tid = ctx.tenantId;
    const rows = Array.from({ length: 500 }, (_, i) => ({
      sku: `IMP26-${String(i + 1).padStart(4, '0')}`,
      name: `Imported product ${i + 1}`,
      category: 'imported', baseUom: 'pcs',
      salePriceMinor: Rs(100 + i), priceMinor: Rs(100 + i),
      costMinor: Rs(60), unitCostMinor: Rs(60), taxRate: 0,
    }));
    // Bad: duplicate SKU. (A missing SKU is not bad: import auto-generates
    // one by design, per packages/agents import acceptance test.)
    rows[9] = { ...rows[9], sku: rows[0].sku };
    rows[249] = { ...rows[249], name: '' }; // bad: missing name
    rows[498] = { ...rows[498], salePriceMinor: -100, priceMinor: -100 }; // bad: negative price
    const csv = [
      'sku,name,category,baseUom,salePriceMinor,costMinor',
      ...rows.map((r) => [r.sku, r.name, r.category, r.baseUom, r.salePriceMinor, r.costMinor].join(',')),
    ].join('\n');

    const productsBefore = all(store, 'products', tid).length;
    const result = await act(store, ctx, 'import.run', {
      entity: 'products', rows, csv, confirm: true, dryRun: false,
      mapping: { sku: 'sku', name: 'name', salePriceMinor: 'salePriceMinor', costMinor: 'costMinor' },
    });
    const created =
      result?.created ?? result?.imported ?? result?.successCount ?? result?.createdCount;
    const errors = result?.errors ?? result?.failed ?? result?.rejected ?? result?.errorRows ?? [];
    expect(created, '497 rows created').toBe(497);
    expect(errors.length, '3 bad rows reported').toBe(3);
    for (const e of errors) {
      expect(json(e)).toMatch(/row|sku|name|price|reason|error|message/i);
    }
    expect(all(store, 'products', tid).length - productsBefore).toBe(497);
    expect(all(store, 'products', tid).some((p) => p.sku === 'IMP26-0001')).toBe(true);
    expect(all(store, 'products', tid).some((p) => p.sku === 'IMP26-0500')).toBe(true);
  });
});

describe('audit trail', () => {
  it('every sampled mutation writes a tenant-scoped audit row with actor and entity', async () => {
    const ctx = owner();
    const tid = ctx.tenantId;
    const mutations: Array<() => Promise<any>> = [
      () => makeCustomer(ctx, 'Audit Trail Buyer', 50000),
      () => act(store, ctxFor('rehman', 'accountant'), 'finance.postJournal', {
        date: today(), memo: 'Audit test journal', journal: 'general',
        lines: [
          { accountCode: '6150', debitMinor: Rs(250), creditMinor: 0 },
          { accountCode: '1110', debitMinor: 0, creditMinor: Rs(250) },
        ],
      }),
      () => act(store, ctxFor('rehman', 'cashier'), 'pos.openShift', {
        registerId: registerOf(tid).id, floatMinor: Rs(1000),
        openingFloatMinor: Rs(1000), float: 1000, date: today(),
      }),
    ];
    for (const mutate of mutations) {
      const before = auditCount(tid);
      await mutate();
      expect(auditCount(tid), 'mutation wrote an audit row').toBeGreaterThan(before);
    }
    const rows = all(store, 'auditLog', tid);
    for (const row of rows) {
      expect(row.tenantId).toBe(tid);
      expect(row.action ?? row.entity).toBeTruthy();
      expect(row.actorId ?? row.actorType ?? row.createdBy).toBeTruthy();
    }
    // Audit rows never leak into the other tenant.
    expect(all(store, 'auditLog', tenantOf('alnoor').id)
      .some((r) => r.tenantId === tid)).toBe(false);
  });
});
