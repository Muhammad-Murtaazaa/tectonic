import { describe, expect, it } from 'vitest';
import { createMemoryStore } from '@tectonic/core';
import { detectLanguage } from './language';
import { onboardingTurn, type DraftProfile } from './onboarding';
import { approvalThreshold, buildPlan, buildPlanAsync, profileUoms } from './builder';
import { actions } from '../../core/src/services/onboarding.actions';
import { applyPlan } from './installer';

describe('language detection (3 scripts)', () => {
  it('detects English', () => {
    expect(detectLanguage('We sell medicines from our pharmacy in Lahore and keep stock.')).toBe('en');
    expect(detectLanguage('How many staff do you have?')).toBe('en');
  });
  it('detects Urdu script', () => {
    expect(detectLanguage('ہم فیصل آباد میں دھاگہ بناتے ہیں اور ادھار پر بیچتے ہیں۔')).toBe('ur');
    expect(detectLanguage('میری لاہور میں ایک دکان ہے۔')).toBe('ur');
  });
  it('detects Roman Urdu', () => {
    expect(detectLanguage('Assalam o alaikum, mera naam Ayesha hai. Hamari Faisalabad mein textile mill hai.')).toBe('ur-Latn');
    expect(detectLanguage('Zyada tar wholesale udhaar pe, 30 din. Lahore mein ek chhoti dukaan bhi hai.')).toBe('ur-Latn');
  });
});

// docs/09 §3 demo script, then answers to whatever follow-ups remain.
const REHMAN_SCRIPT = [
  'Assalam o alaikum, mera naam Ayesha hai. Hamari Faisalabad mein textile mill hai.',
  'Hum Multan se kapas khareedte hain, dhaaga banate hain, aur kuch kapra bhi.',
  'Haan, kapas gaanthon mein aati hai, ek gaanth 170 kilo.',
  'Zyada tar wholesale udhaar pe, 30 din. Lahore mein ek chhoti dukaan bhi hai.',
  '48 log kaam karte hain.',
  '5 lakh se upar ki PO main khud approve karti hoon.',
];
const FOLLOW_UPS: Record<string, string> = {
  business_name: 'Business ka naam Rehman Textile Mills hai.',
  pain_points: 'Stock ki ginti ghalat hoti hai aur har order ka munafa nahi pata chalta.',
  holds_stock: 'Haan, stock rakhte hain.',
  buys_from_suppliers: 'Haan, suppliers se khareedte hain.',
  credit_sales: 'Haan, udhaar pe bechte hain.',
  pos_needed: 'Haan, dukaan par walk-in gahak aate hain.',
  payroll_needed: 'Haan, tankhwah ka hisaab chahiye.',
  manufactures: 'Haan, hum khud banate hain.',
  staff_count: '48 log hain.',
  city: 'Faisalabad mein hain.',
};

function runRehman() {
  let profile: DraftProfile = {};
  let turn = 0;
  let last: ReturnType<typeof onboardingTurn> | null = null;
  const replies: string[] = [];
  const extractedAll: Record<string, any> = {};
  const feed = (message: string) => {
    turn += 1;
    last = onboardingTurn({ message, profile, turn, pendingSlot: last?.next_slot ?? undefined });
    profile = last.profile;
    replies.push(last.reply);
    Object.assign(extractedAll, last.extracted);
    expect(last.language).toBe('ur-Latn');
    // One question per turn.
    expect((last.reply.match(/\?/g) ?? []).length).toBe(1);
  };
  for (const message of REHMAN_SCRIPT) feed(message);
  while (!last!.done && turn < 10) {
    const slot = last!.next_slot ?? last!.missing_slots[0];
    feed(FOLLOW_UPS[slot] ?? 'Haan.');
  }
  return { profile, last: last!, turns: turn, replies, extractedAll };
}

describe('Rehman Roman-Urdu onboarding (docs/09 §3)', () => {
  it('reaches done in ≤10 turns with the expected profile', () => {
    const { profile, last, turns, extractedAll } = runRehman();
    expect(last.done).toBe(true);
    expect(turns).toBeLessThanOrEqual(10);
    expect(profile.business_name).toBe('Rehman Textile Mills');
    expect(profile.business_type).toBe('manufacturing');
    expect(profile.industry).toBe('textiles');
    expect(profile.city).toBe('Faisalabad'); // Multan is the supplier origin, not home
    expect(profile.manufactures).toBe(true);
    expect(profile.holds_stock).toBe(true);
    expect(profile.buys_from_suppliers).toBe(true);
    expect(profile.credit_sales).toBe(true);
    expect(profile.pos_needed).toBe(true); // Lahore shop
    expect(profile.payroll_needed).toBe(true);
    expect(profile.staff_count).toBe(48);
    expect(profile.locations).toEqual(expect.arrayContaining([
      { name: 'Faisalabad mill', kind: 'factory' },
      { name: 'Lahore shop', kind: 'store' },
    ]));
    expect(extractedAll.bale_uom).toEqual({ name: 'bale', base: 'kg', factor: 170 });
    expect(extractedAll.approval_threshold).toBe(500000);
    expect(extractedAll.credit_terms_days).toBe(30);
    expect(profile.special_rules).toEqual(expect.arrayContaining([
      'POs above PKR 500,000 need owner approval',
      'cotton bought in bales of 170 kg',
    ]));
    expect(profile.pain_points?.length).toBeGreaterThan(0);
  });

  it('builder plan includes finance/inventory/purchasing/sales/pos (+manufacturing)', async () => {
    const { profile } = runRehman();
    for (const plan of [buildPlan(profile), await buildPlanAsync(profile)]) {
      const keys = plan.modules.map((m) => m.key);
      for (const key of ['finance', 'inventory', 'purchasing', 'sales', 'pos', 'manufacturing']) {
        expect(keys).toContain(key);
      }
      const byKey = Object.fromEntries(plan.modules.map((m) => [m.key, m]));
      expect(byKey.finance.settings.chart_template).toBe('pk_sme_manufacturing');
      expect(byKey.inventory.settings.track_lots).toBe(true);
      expect(byKey.inventory.settings.uoms).toEqual([{ name: 'bale', base: 'kg', factor: 170 }]);
      expect(byKey.purchasing.settings.approval_threshold).toBe(500000);
      expect(byKey.sales.settings.credit_control).toBe(true);
      expect(byKey.pos.settings.locations).toContain('Lahore shop');
      // People is suggested in notes for inferred payroll, not forced (docs/04).
      expect(keys).not.toContain('people');
      expect(plan.notes).toMatch(/People can be added later for 48 staff payroll/);
      for (const m of plan.modules) expect(m.reason.length).toBeGreaterThanOrEqual(5);
    }
  });

  it('installer creates tenant, chart, installs, sequences, tasks and audit', async () => {
    const { profile } = runRehman();
    const store = createMemoryStore();
    const owner = store.insert('users', { tenantId: '', email: 'owner@rehman.example', name: 'Ayesha Raza', locale: 'ur-Latn' });
    const ctx: any = {
      tenantId: '', userId: owner.id, userName: 'Ayesha Raza', roleKey: 'owner',
      permissions: { '*': ['*'] }, locationIds: [], actorType: 'user',
    };
    const result = await applyPlan(store, ctx, { profile, modules: buildPlan(profile) });
    expect(result.tenantSlug).toBe('rehman-textile-mills');
    expect(result.steps.length).toBeGreaterThan(5);
    const tenant = store.data.tenants.find((t: any) => t.slug === result.tenantSlug);
    expect(tenant.installedModules).toEqual(expect.arrayContaining(
      ['finance', 'inventory', 'purchasing', 'sales', 'pos', 'manufacturing']));
    expect(tenant.settings.approval_threshold).toBe(500000);
    expect(store.all('locations', tenant.id)).toHaveLength(2);
    expect(store.all('roles', tenant.id).map((r: any) => r.key)).toContain('owner');
    expect(store.all('memberships', tenant.id)[0]).toMatchObject({ userId: owner.id, roleKey: 'owner' });
    // Real chart template from @tectonic/modules, not the minimal fallback.
    expect(result.accounts).toBeGreaterThanOrEqual(55);
    const codes = store.all('accounts', tenant.id).map((a: any) => a.code);
    for (const code of ['1110', '1130', '1140', '2110', '4110', '5110']) expect(codes).toContain(code);
    expect(store.all('moduleInstalls', tenant.id)).toHaveLength(result.modules.length);
    expect(store.all('moduleSpecs', tenant.id).every((s: any) => s.version === 1)).toBe(true);
    // Real spec.json from packages/modules, not a synthesised shell.
    const invSpec = store.all('moduleSpecs', tenant.id).find((s: any) => s.moduleKey === 'inventory');
    expect(invSpec.spec.entities.length).toBeGreaterThan(0);
    expect(invSpec.spec.settings.track_lots).toBe(true);
    expect(store.all('docSequences', tenant.id).map((s: any) => s.prefix))
      .toEqual(expect.arrayContaining(['JE', 'INV', 'PO', 'POS']));
    expect(store.all('uoms', tenant.id)).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: 'bale', baseUom: 'kg', factor: 170 }),
    ]));
    expect(store.all('notifications', tenant.id).length).toBeGreaterThanOrEqual(3);
    expect(store.all('auditLog', tenant.id).some((a: any) => a.action === 'onboard.applyPlan')).toBe(true);
    expect(store.all('fiscalPeriods', tenant.id)).toHaveLength(12);
  });
});

describe('other languages end-to-end (smoke)', () => {
  it('English pharmacy turn extracts type, city, stock, credit=false', () => {
    const r = onboardingTurn({
      message: 'I run a pharmacy in Lahore. We keep stock, buy from suppliers, and sell for cash only to walk-in customers. 6 staff work here.',
      profile: {}, turn: 1,
    });
    expect(r.language).toBe('en');
    expect(r.profile.business_type).toBe('pharmacy');
    expect(r.profile.city).toBe('Lahore');
    expect(r.profile.holds_stock).toBe(true);
    expect(r.profile.buys_from_suppliers).toBe(true);
    expect(r.profile.credit_sales).toBe(false);
    expect(r.profile.pos_needed).toBe(true);
    expect(r.profile.staff_count).toBe(6);
    expect(r.reply).toMatch(/\?$/);
  });

  it('Urdu-script turn replies in Urdu script with one question', () => {
    const r = onboardingTurn({
      message: 'ہماری فیصل آباد میں ٹیکسٹائل مل ہے، ہم دھاگہ بناتے ہیں۔',
      profile: {}, turn: 1,
    });
    expect(r.language).toBe('ur');
    expect(r.profile.city).toBe('Faisalabad');
    expect(r.profile.manufactures).toBe(true);
    expect(r.reply).toMatch(/؟$/);
    expect((r.reply.match(/؟/g) ?? []).length).toBe(1);
  });

  it('bare yes/no answers the pending boolean slot', () => {
    const first = onboardingTurn({ message: 'We are a wholesale trading business in Karachi selling products.', profile: {}, turn: 1 });
    const second = onboardingTurn({
      message: 'No', profile: first.profile, turn: 2, pendingSlot: first.next_slot ?? undefined,
    });
    if (first.next_slot) expect((second.profile as any)[first.next_slot]).toBe(false);
  });
});


describe('negation extraction (EN / Roman Urdu / Urdu script)', () => {
  const turn = (message: string, profile: DraftProfile = {}) =>
    onboardingTurn({ message, profile, turn: 1 });

  it('English: negated manufacture/credit/pos/payroll/projects/after-sales stay false', () => {
    const r1 = turn('We run City General Store, a retail business in Lahore. We sell products. We do not manufacture anything.');
    expect(r1.profile.business_type).toBe('retail');
    expect(r1.profile.manufactures).toBe(false);
    expect(r1.profile.sells).toEqual(['products']);
    const r2 = turn('We do not sell on credit; payment is upfront. We do not need a shop counter till.', r1.profile);
    expect(r2.profile.credit_sales).toBe(false);
    expect(r2.profile.pos_needed).toBe(false);
    const r3 = turn('10 people work with us. Payroll is handled outside; we do not need it here. We do not run projects. We do not provide after-sales service.', r2.profile);
    expect(r3.profile.payroll_needed).toBe(false);
    expect(r3.profile.projects).toBe(false);
    expect(r3.profile.after_sales_service).toBe(false);
    // After-sales mention must not pollute sells with services.
    expect(r3.profile.sells).toEqual(['products']);
    // A later neutral turn must not resurrect manufactures from the type.
    const r4 = turn('We buy from suppliers regularly.', r3.profile);
    expect(r4.profile.manufactures).toBe(false);
    expect(r4.profile.business_type).toBe('retail');
  });

  it('English services: no stock, sells services only, projects true', () => {
    const r = turn('We run a services agency in Karachi. We sell services. We do not hold stock. We run projects for clients.');
    expect(r.profile.sells).toEqual(['services']);
    expect(r.profile.holds_stock).toBe(false);
    expect(r.profile.projects).toBe(true);
  });

  it('Roman Urdu negations', () => {
    expect(turn('Hum udhaar pe nahi bechte, payment pehle milti hai.').profile.credit_sales).toBe(false);
    expect(turn('Counter till ki zaroorat nahi hai.').profile.pos_needed).toBe(false);
    expect(turn('Hum manufacture nahi karte.').profile.manufactures).toBe(false);
    expect(turn('Hum stock nahi rakhte.').profile.holds_stock).toBe(false);
    expect(turn('Hum suppliers se nahi khareedte.').profile.buys_from_suppliers).toBe(false);
    expect(turn('Payroll bahar se hoti hai, yahan nahi chahiye.').profile.payroll_needed).toBe(false);
    expect(turn('Hum projects nahi karte. After-sales service nahi dete.').profile.projects).toBe(false);
    expect(turn('Hum projects nahi karte. After-sales service nahi dete.').profile.after_sales_service).toBe(false);
    expect(turn('Hum clients ke projects karte hain.').profile.projects).toBe(true);
  });

  it('Urdu-script negations', () => {
    expect(turn('ہم ادھار پر نہیں بیچتے، ادائیگی پہلے ملتی ہے۔').profile.credit_sales).toBe(false);
    expect(turn('کاؤنٹر ٹل کی ضرورت نہیں ہے۔').profile.pos_needed).toBe(false);
    expect(turn('ہم خود تیار نہیں کرتے۔').profile.manufactures).toBe(false);
    expect(turn('ہم اسٹاک نہیں رکھتے۔').profile.holds_stock).toBe(false);
    expect(turn('ہم سپلائرز سے نہیں خریدتے۔').profile.buys_from_suppliers).toBe(false);
    expect(turn('تنخواہ باہر سے ہوتی ہے، یہاں نہیں چاہیے۔').profile.payroll_needed).toBe(false);
    expect(turn('ہم پروجیکٹس نہیں کرتے۔ فروخت کے بعد سروس نہیں دیتے۔').profile.projects).toBe(false);
    expect(turn('ہم پروجیکٹس نہیں کرتے۔ فروخت کے بعد سروس نہیں دیتے۔').profile.after_sales_service).toBe(false);
  });

  it('explicit false is not overwritten by business-type inference', () => {
    const r = turn('Hamari Lahore mein furniture ki dukaan hai.',
      { manufactures: false, business_type: 'manufacturing', industry: 'furniture' });
    expect(r.profile.manufactures).toBe(false);
  });

  it('partial negation does not flip the keyword', () => {
    expect(turn('We sell on credit, not just cash. Shop in Lahore.').profile.credit_sales).toBe(true);
  });
});

describe('language: greeting alone does not flip the reply', () => {
  it('English after an assalam greeting stays English', () => {
    expect(detectLanguage('Assalam o alaikum, I am Ayesha Raza. We run City General Store, a retail business in Lahore.')).toBe('en');
    const r = onboardingTurn({
      message: 'Assalam o alaikum, I am Ayesha Raza. We run City General Store, a retail business in Lahore.',
      profile: {}, turn: 1,
    });
    expect(r.language).toBe('en');
    expect(r.profile.business_name).toBe('City General Store');
  });
  it('Roman Urdu after the greeting stays Roman Urdu', () => {
    expect(detectLanguage('Assalam o alaikum, mera naam Ayesha hai. Hamari Faisalabad mein textile mill hai.')).toBe('ur-Latn');
  });
});

describe('eval residuals: POs vs POS, restaurant sells, code-switched Roman Urdu', () => {
  const turn = (message: string, profile: DraftProfile = {}) =>
    onboardingTurn({ message, profile, turn: 1 });

  it('"POs above PKR … need owner approval" is purchase orders, not point of sale', () => {
    // An explicit counter=false must survive a later approval-rule turn.
    const r1 = turn('We run Rehman Traders, a wholesale business in Sialkot. We do not need a shop counter till.');
    expect(r1.profile.pos_needed).toBe(false);
    const r2 = turn('Currency is PKR and our fiscal year starts in month 7. POs above PKR 250,000 need owner approval. That is all, please set it up.', r1.profile);
    expect(r2.profile.pos_needed).toBe(false);
    // On its own it sets nothing, in any casing of the purchase-order plural.
    expect(turn('POs above PKR 250,000 need owner approval.').profile.pos_needed).toBeUndefined();
    expect(turn('pos above PKR 250,000 need owner approval.').profile.pos_needed).toBeUndefined();
  });

  it('genuine POS mentions still set pos_needed, negated ones clear it', () => {
    expect(turn('We need a POS at the shop.').profile.pos_needed).toBe(true);
    expect(turn('Humein dukaan ke liye pos chahiye.').profile.pos_needed).toBe(true);
    expect(turn('We need a point of sale system.').profile.pos_needed).toBe(true);
    expect(turn('We do not need a POS.').profile.pos_needed).toBe(false);
  });

  it('a restaurant sells products and services even when only one half is named', () => {
    const r1 = turn('Assalam o alaikum, mera naam Ali hai. Hamari Lahore mein restaurant ki dukaan hai, naam City Restaurant hai.');
    const r2 = turn('Hum products bechte hain. Stock hamare apne godown mein rehta hai.', r1.profile);
    expect([...(r2.profile.sells ?? [])].sort()).toEqual(['products', 'services']);
    const ur = turn('ہم مصنوعات بیچتے ہیں۔', { business_type: 'restaurant', industry: 'food' });
    expect([...(ur.profile.sells ?? [])].sort()).toEqual(['products', 'services']);
  });

  it('explicit "products only / no services" vetoes the restaurant inference', () => {
    const r = turn('We run a restaurant in Lahore. We sell products only, no services.');
    expect(r.profile.sells).toEqual(['products']);
  });

  it('Roman-Urdu frame around English loanword sentences stays Roman Urdu', () => {
    const mixed = 'Currency PKR hai aur fiscal year month 7 se shuru hota hai. '
      + 'Track lots / batches for stock. POs above PKR 250,000 need owner approval. '
      + 'Bas itna hi, setup kar dein.';
    expect(detectLanguage(mixed)).toBe('ur-Latn');
    expect(turn(mixed, { language: 'ur-Latn' }).language).toBe('ur-Latn');
    // The same content written as English stays English.
    expect(detectLanguage('Currency is PKR and our fiscal year starts in month 7. '
      + 'POs above PKR 250,000 need owner approval. That is all, please set it up.')).toBe('en');
  });
});

describe('fiscal year start month (numeric, 3 scripts)', () => {
  const turn = (message: string, profile: DraftProfile = {}) =>
    onboardingTurn({ message, profile, turn: 6 });
  it('parses month numbers and overrides the July default', () => {
    const base = { fiscal_year_start_month: 7 };
    expect(turn('Currency is PKR and our fiscal year starts in month 1.', base)
      .profile.fiscal_year_start_month).toBe(1);
    expect(turn('Currency PKR hai aur fiscal year month 1 se shuru hota hai.', base)
      .profile.fiscal_year_start_month).toBe(1);
    expect(turn('کرنسی PKR ہے اور مالی سال مہینہ 1 سے شروع ہوتا ہے۔', base)
      .profile.fiscal_year_start_month).toBe(1);
    expect(turn('Our fiscal year starts in July.', base)
      .profile.fiscal_year_start_month).toBe(7);
  });
});

describe('builder: non-bale UoMs and lakh approval from special_rules', () => {
  it('parses carton/dozen/sack pack sizes into inventory uoms', () => {
    expect(profileUoms({ special_rules: ['Goods arrive in cartons of 24 pcs.'] }))
      .toEqual([{ name: 'carton', base: 'pcs', factor: 24 }]);
    expect(profileUoms({ special_rules: ['Garments are packed in dozens of 12 pcs.'] }))
      .toEqual([{ name: 'dozen', base: 'pcs', factor: 12 }]);
    expect(profileUoms({ special_rules: ['Flour is bought in sacks of 50 kg.'] }))
      .toEqual([{ name: 'sack', base: 'kg', factor: 50 }]);
    const plan = buildPlan({
      business_type: 'wholesale_trading', sells: ['products'], holds_stock: true,
      buys_from_suppliers: true, special_rules: ['Goods arrive in cartons of 24 pcs.'],
    });
    expect(plan.modules.find((m) => m.key === 'inventory')?.settings.uoms)
      .toEqual([{ name: 'carton', base: 'pcs', factor: 24 }]);
  });
  it('parses lakh approval thresholds, rejects bare small numbers', () => {
    expect(approvalThreshold({ special_rules: ['Purchases over 5 lakh need my approval'] })).toBe(500000);
    expect(approvalThreshold({ special_rules: ['Purchases over 5 need approval'] })).toBeUndefined();
  });
  it('explicit pos_needed=false vetoes walk-in/store inference', () => {
    const plan = buildPlan({
      business_type: 'retail', sells: ['products'], holds_stock: true,
      pos_needed: false, sales_channels: ['walk_in'],
      locations: [{ name: 'Lahore shop', kind: 'store' }],
    });
    expect(plan.modules.map((m) => m.key)).not.toContain('pos');
  });
});

describe('stateful onboard actions (J1 shape: message + conversationId only)', () => {
  it('accumulates the Rehman profile, plans 5 MVP modules, installs a new tenant', async () => {
    const store = createMemoryStore();
    const rehman = store.insert('tenants', {
      tenantId: '', name: 'Rehman Textile Mills', slug: 'rehman',
      businessType: 'manufacturing', currency: 'PKR', plan: 'growth',
      settings: {}, installedModules: ['finance', 'inventory', 'purchasing', 'sales', 'pos'],
    });
    rehman.tenantId = rehman.id;
    const owner = store.insert('users', { tenantId: rehman.id, email: 'owner@rehman.example', name: 'Ayesha Raza', locale: 'ur-Latn' });
    store.insert('memberships', { tenantId: rehman.id, userId: owner.id, roleKey: 'owner', status: 'active', locationIds: [] });
    const ctx: any = {
      tenantId: rehman.id, userId: owner.id, roleKey: 'owner',
      permissions: { '*': ['*'] }, locationIds: [], actorType: 'user',
    };
    let conversationId: string | undefined;
    let last: any = null;
    for (const message of REHMAN_SCRIPT) {
      last = await actions['agent.onboard'](store, ctx, { message, conversationId, locale: 'ur-roman' });
      conversationId = last.conversationId;
      expect(conversationId).toBeTruthy();
    }
    const profileJson = JSON.stringify(last.profile);
    expect(profileJson).toMatch(/textile|manufacturing/i);
    expect(last.profile.staff_count).toBe(48);
    expect(profileJson).toMatch(/170/);
    expect(profileJson).toMatch(/500,000/);
    expect(last.reply).not.toMatch(/[؀-ۿ]/);

    const plan: any = await actions['agent.plan'](store, ctx, { profile: last.profile });
    const planKeys = plan.modules.map((m: any) => m.key);
    for (const key of ['finance', 'inventory', 'purchasing', 'sales', 'pos']) {
      expect(planKeys).toContain(key);
    }

    const installed: any = await actions['agent.applyPlan'](store, ctx, {
      plan, modules: plan.modules, profile: last.profile,
      tenantName: 'Ayesha Textile Mills', slug: 'ayesha-textile',
    });
    expect(installed.tenantSlug).toBe('ayesha-textile');
    expect(installed.tenantId).not.toBe(rehman.id);
    expect(store.all('accounts', installed.tenantId).length).toBeGreaterThanOrEqual(10);
    expect(store.all('auditLog', installed.tenantId)
      .some((a: any) => a.action === 'onboard.applyPlan')).toBe(true);
    // Owner membership belongs to the ctx user on the new tenant.
    expect(store.all('memberships', installed.tenantId))
      .toEqual([expect.objectContaining({ userId: owner.id, roleKey: 'owner' })]);
  });
});

describe('installer security (G1) and idempotency', () => {
  const profile: DraftProfile = {
    business_name: 'City General Store', business_type: 'retail', city: 'Lahore',
    sells: ['products'], holds_stock: true, buys_from_suppliers: true,
    locations: [{ name: 'Lahore shop', kind: 'store' }],
  };
  const guestCtx: any = {
    tenantId: '', userId: 'guest', roleKey: 'viewer',
    permissions: {}, locationIds: [], actorType: 'user',
  };

  it('guest cannot take over a draft tenant or grant owner to a named user', async () => {
    const store = createMemoryStore();
    const draft = store.insert('tenants', {
      tenantId: '', name: 'Victim Draft', slug: 'victim-draft',
      businessType: 'other', currency: 'PKR', plan: 'trial',
      settings: {}, installedModules: [],
    });
    draft.tenantId = draft.id;
    const victim = store.insert('users', { tenantId: draft.id, email: 'victim@example.com', name: 'Victim', locale: 'en' });
    const result: any = await actions['onboard.applyPlan'](store, guestCtx, {
      profile, tenantId: draft.id, ownerUserId: victim.id, userId: victim.id,
    });
    // A fresh tenant was created; the draft and the victim are untouched.
    expect(result.tenantId).not.toBe(draft.id);
    const draftAfter = store.data.tenants.find((t: any) => t.id === draft.id);
    expect(draftAfter.name).toBe('Victim Draft');
    expect(draftAfter.installedModules).toEqual([]);
    expect(store.all('memberships', result.tenantId)).toHaveLength(0);
    expect(store.data.memberships.some((m: any) => m.userId === victim.id)).toBe(false);
  });

  it('direct applyPlan also ignores named identity for a guest ctx', async () => {
    const store = createMemoryStore();
    const victim = store.insert('users', { tenantId: '', email: 'victim@example.com', name: 'Victim', locale: 'en' });
    const result = await applyPlan(store, guestCtx, {
      profile, ownerUserId: victim.id, userId: victim.id,
    } as any);
    expect(store.all('memberships', result.tenantId)).toHaveLength(0);
  });

  it('re-applying to the ctx tenant is idempotent (no duplicate installs)', async () => {
    const store = createMemoryStore();
    const owner = store.insert('users', { tenantId: '', email: 'owner@example.com', name: 'Owner', locale: 'en' });
    const ctx: any = {
      tenantId: '', userId: owner.id, roleKey: 'owner',
      permissions: { '*': ['*'] }, locationIds: [], actorType: 'user',
    };
    const first = await applyPlan(store, ctx, { profile, modules: ['finance', 'inventory', 'sales', 'pos'] as any });
    const installsBefore = store.all('moduleInstalls', first.tenantId).length;
    const accountsBefore = store.all('accounts', first.tenantId).length;
    const second = await applyPlan(store, { ...ctx, tenantId: first.tenantId },
      { profile, modules: ['finance', 'inventory', 'sales', 'pos'] as any });
    expect(second.tenantId).toBe(first.tenantId);
    expect(store.all('moduleInstalls', first.tenantId)).toHaveLength(installsBefore);
    expect(store.all('accounts', first.tenantId)).toHaveLength(accountsBefore);
    expect(store.data.tenants).toHaveLength(1);
  });

  it('bare module keys keep builder settings (chart, UoM, approval)', async () => {
    const store = createMemoryStore();
    const result = await applyPlan(store, guestCtx, {
      profile: {
        ...profile, business_type: 'manufacturing', industry: 'textiles',
        manufactures: true,
        special_rules: ['cotton bought in bales of 170 kg', 'POs above PKR 500,000 need owner approval'],
      },
      modules: ['finance', 'inventory', 'purchasing', 'sales', 'pos'] as any,
    });
    const tenant = store.data.tenants.find((t: any) => t.id === result.tenantId);
    expect(tenant.settings.approval_threshold).toBe(500000);
    expect(store.all('uoms', result.tenantId)).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: 'bale', factor: 170 }),
    ]));
    const purchasing = store.all('moduleInstalls', result.tenantId)
      .find((m: any) => m.moduleKey === 'purchasing');
    expect(purchasing.settings.approval_threshold).toBe(500000);
  });
});
