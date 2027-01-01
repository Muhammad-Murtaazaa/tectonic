// Installer (docs/04 §2, docs/06 §3): applies a ModulePlan to the store —
// tenant, locations, roles, owner membership, chart of accounts, module
// installs + spec v1, document sequences, settings, first tasks, audit.
// Server-only (reads module spec.json files when present). Chart template
// comes from @tectonic/modules when available, else the standard codes in
// CONTRACTS.md. All mutations happen synchronously after optional imports
// resolve, so a caller holding the store lock never saves a half-install.
import fs from 'node:fs';
import path from 'node:path';
import { audit, ROLE_PERMISSIONS, ROLE_LABELS, err, type Ctx, type Store } from '@tectonic/core';
import { buildPlan, normalizePlanLocal, type ModuleKey, type ModulePlan, type PlannedModule } from './builder';
import type { DraftProfile } from './onboarding';

export interface ApplyPlanInput {
  profile: DraftProfile;
  modules?: PlannedModule[] | ModulePlan;
  plan?: ModulePlan;
  userId?: string; ownerUserId?: string;
  tenantId?: string; slug?: string; tenantName?: string;
}
export interface ApplyPlanResult {
  tenantSlug: string; tenantId: string; steps: string[];
  modules: ModuleKey[]; locations: { id: string; name: string; kind: string }[];
  accounts: number;
}

export const slugify = (name: string) =>
  name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'business';

// Standard chart (CONTRACTS.md codes) — fallback when @tectonic/modules has
// no chart template export yet. [code, name, type, subtype]
const STANDARD_CHART: [string, string, string, string][] = [
  ['1110', 'Cash in hand', 'asset', 'cash'],
  ['1120', 'Bank', 'asset', 'bank'],
  ['1130', 'Accounts receivable', 'asset', 'ar'],
  ['1140', 'Inventory', 'asset', 'inventory'],
  ['1150', 'Input sales tax', 'asset', 'input_tax'],
  ['2110', 'Accounts payable', 'liability', 'ap'],
  ['2120', 'Goods received not invoiced', 'liability', 'grni'],
  ['2130', 'Sales tax payable', 'liability', 'tax_payable'],
  ['3110', 'Owner capital', 'equity', 'capital'],
  ['4110', 'Sales revenue', 'income', 'sales'],
  ['5110', 'Cost of goods sold', 'expense', 'cogs'],
  ['5120', 'Inventory adjustment', 'expense', 'inventory_adjustment'],
  ['6110', 'Rent', 'expense', 'rent'],
  ['6120', 'Salaries', 'expense', 'salaries'],
  ['6130', 'Utilities', 'expense', 'utilities'],
  ['6140', 'Transport', 'expense', 'transport'],
  ['6150', 'Other expenses', 'expense', 'other_expense'],
];

const MODULE_META: Record<ModuleKey, { name: string; icon: string; screens: string[]; reports: string[] }> = {
  finance: { name: 'Finance', icon: 'landmark', screens: ['GL_Dashboard', 'GL_Accounts', 'GL_Journals', 'GL_TrialBalance'], reports: ['trial_balance', 'profit_and_loss', 'balance_sheet'] },
  sales: { name: 'Sales', icon: 'handshake', screens: ['Sales_01_Dashboard', 'Sales_04_Customers', 'Sales_08_Invoices'], reports: ['sales_by_customer', 'receivables_ageing'] },
  inventory: { name: 'Inventory', icon: 'box', screens: ['Inventory_01_Dashboard', 'Inventory_02_Products', 'Inventory_03_StockLevels'], reports: ['stock_valuation', 'slow_movers', 'reorder'] },
  purchasing: { name: 'Purchasing', icon: 'shopping-cart', screens: ['Purchasing_01_Dashboard', 'Purchasing_04_Orders', 'Purchasing_08_Suppliers'], reports: ['payables_ageing', 'purchase_by_supplier'] },
  pos: { name: 'Point of sale', icon: 'monitor-smartphone', screens: ['POS_01_Register', 'POS_05_Orders'], reports: ['day_end', 'sales_by_register'] },
  people: { name: 'People', icon: 'users', screens: ['People_01_Dashboard', 'People_06_Payroll'], reports: ['payroll_summary'] },
  manufacturing: { name: 'Manufacturing', icon: 'factory', screens: ['Manufacturing_01_Dashboard', 'Manufacturing_02_WorkOrders'], reports: ['production_cost'] },
  projects: { name: 'Projects', icon: 'folder-kanban', screens: ['Projects_01_Portfolio'], reports: ['project_profit'] },
  service: { name: 'Service', icon: 'wrench', screens: ['Service_01_Dashboard', 'Service_02_Tickets'], reports: ['ticket_ageing'] },
};

const DOC_PREFIXES: Record<string, string[]> = {
  finance: ['JE'], sales: ['QUO', 'SO', 'INV', 'CN', 'PAY'],
  inventory: ['ADJ', 'TRF', 'CNT'], purchasing: ['PR', 'PO', 'GRN', 'BILL'],
  pos: ['POS'], people: ['PAYROLL'], manufacturing: ['WO'],
  projects: ['PRJ'], service: ['TKT'],
};

// ---------------------------------------------------- optional imports
interface ChartRow { code: string; name: string; type: string; subtype?: string; parentCode?: string | null; isPostable: boolean }
function normaliseChart(raw: any): ChartRow[] | null {
  const list = Array.isArray(raw) ? raw : raw?.accounts ?? raw?.chart ?? null;
  if (!Array.isArray(list) || !list.length) return null;
  const out: ChartRow[] = [];
  for (const a of list) {
    if (Array.isArray(a) && a.length >= 2) {
      out.push({ code: String(a[0]), name: String(a[1]), type: String(a[2] ?? 'asset'), subtype: a[3] ? String(a[3]) : undefined, parentCode: a[4] ? String(a[4]) : null, isPostable: true });
    } else if (a && typeof a === 'object' && a.code && a.name) {
      out.push({
        code: String(a.code), name: String(a.name), type: String(a.type ?? 'asset'),
        subtype: a.subtype ? String(a.subtype) : undefined,
        parentCode: a.parentCode ? String(a.parentCode) : null,
        isPostable: a.isPostable !== false,
      });
    }
  }
  return out.length ? out : null;
}

async function loadModulesPackage(): Promise<any | null> {
  try {
    const spec = '@tectonic/modules';
    return await import(/* @vite-ignore */ /* webpackIgnore: true */ spec);
  } catch { return null; }
}

async function chartFromModules(template: string): Promise<ChartRow[] | null> {
  const mod = await loadModulesPackage();
  if (!mod) return null;
  const candidates = [
    () => mod.getChart?.(template), () => mod.getChartTemplate?.(template),
    () => mod.chartTemplate?.(template),
    () => mod.CHART_TEMPLATES?.[template], () => mod.chartTemplates?.[template],
    () => mod.CHART_TEMPLATE, () => mod.chartTemplate, () => mod.STANDARD_CHART,
  ];
  for (const get of candidates) {
    try { const chart = normaliseChart(get()); if (chart) return chart; } catch { /* next */ }
  }
  return null;
}

/** Find spec.json files under packages/modules, searching from cwd upward. */
function specFilesFromDisk(): Map<string, any> {
  const found = new Map<string, any>();
  let dir = process.cwd();
  for (let depth = 0; depth < 6; depth++) {
    const base = path.join(dir, 'packages', 'modules');
    if (fs.existsSync(base)) {
      const walk = (d: string, n: number) => {
        if (n > 4) return;
        for (const entry of fs.readdirSync(d, { withFileTypes: true })) {
          const full = path.join(d, entry.name);
          if (entry.isDirectory() && entry.name !== 'node_modules') walk(full, n + 1);
          else if (entry.isFile() && /(^spec\.json$|\.spec\.json$)/.test(entry.name)) {
            try {
              const spec = JSON.parse(fs.readFileSync(full, 'utf8'));
              const key = spec.key ?? entry.name.replace(/\.spec\.json$/, '');
              if (key && !found.has(key)) found.set(key, spec);
            } catch { /* unreadable spec file: synthesise instead */ }
          }
        }
      };
      try { walk(base, 0); } catch { /* ignore */ }
      break;
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return found;
}

async function specsFromModules(keys: ModuleKey[]): Promise<Map<string, any>> {
  const found = specFilesFromDisk();
  const mod = await loadModulesPackage();
  if (mod) {
    for (const key of keys) {
      if (found.has(key)) continue;
      try {
        const spec = mod.getSpec?.(key) ?? mod.getModuleSpec?.(key) ?? mod.MODULE_SPECS?.[key]
          ?? mod.specs?.[key] ?? mod.MODULES?.[key]?.spec;
        if (spec && typeof spec === 'object') found.set(key, spec);
      } catch { /* synthesise */ }
    }
  }
  return found;
}

function synthesiseSpec(key: ModuleKey, settings: Record<string, any>): any {
  const meta = MODULE_META[key];
  return {
    key, version: 1, library_version: '1.0.0', name: meta.name, icon: meta.icon,
    settings, entities: [], workflows: [], rules: [],
    permissions: [`${key}.view`], screens: meta.screens, reports: meta.reports,
  };
}

// ------------------------------------------------------------------ apply
export async function applyPlan(store: Store, ctx: Ctx, input: ApplyPlanInput): Promise<ApplyPlanResult> {
  const profile = input?.profile ?? {};
  const planInput = input?.plan ?? input?.modules ?? buildPlan(profile);
  let plan = normalizePlanLocal(planInput);
  if (!plan.modules.length && (profile.business_type || profile.business_name)) {
    plan = buildPlan(profile);
  }
  if (!plan.modules.length) throw err('VALIDATION', 'Choose at least one module to install.', { modules: 'No modules in plan' });
  // Bare module keys (the onboarding UI toggles) must not lose the builder
  // settings derived from the profile: chart template, bale/carton UoMs,
  // approval threshold, credit terms. Provided settings win.
  const deterministic = new Map(buildPlan(profile).modules.map((m) => [m.key, m]));
  plan = {
    ...plan,
    modules: plan.modules.map((m) => {
      const det = deterministic.get(m.key);
      if (!det) return m;
      return {
        ...m,
        reason: m.reason && !/^You need /.test(m.reason) ? m.reason : det.reason,
        settings: { ...det.settings, ...m.settings },
      };
    }),
  };
  const name = input?.tenantName ?? profile.business_name
    ?? (profile.city ? `${profile.city} ${profile.industry ?? 'business'}` : undefined);
  if (!name) throw err('VALIDATION', 'What is the name of your business?', { business_name: 'Business name is required' });

  const financeSettings = plan.modules.find((m) => m.key === 'finance')?.settings ?? {};
  const template = String(financeSettings.chart_template ?? 'pk_sme_trading');
  // Optional imports first; everything below is one synchronous mutation.
  const chart = (await chartFromModules(template)) ?? normaliseChart(STANDARD_CHART)!;
  const diskSpecs = await specsFromModules(plan.modules.map((m) => m.key));

  const steps: string[] = [];
  const keys = plan.modules.map((m) => m.key);

  // Identity (security audit G1): client-supplied tenantId / ownerUserId
  // are never trusted. A named tenant is honoured only when the session
  // ctx user is an authenticated member of it, and owner membership is
  // granted only to the ctx user themselves. Guests create a fresh tenant
  // with no owner membership.
  const authUser = ctx?.userId && ctx.userId !== 'guest'
    ? store.data.users.find((u: any) => u.id === ctx.userId)
    : undefined;
  const isMember = (tenantId: string) => !!authUser && store.data.memberships.some(
    (m: any) => m.tenantId === tenantId && m.userId === authUser.id && m.status !== 'disabled');
  const requestedTenantId = input?.tenantId && isMember(input.tenantId)
    ? input.tenantId : undefined;
  const candidateId = requestedTenantId ?? (ctx?.tenantId || undefined);
  const explicitSlug = input?.slug ? slugify(input.slug) : undefined;

  const idempotentReturn = (found: any) => {
    audit(store, { ...ctx, tenantId: found.id, actorType: ctx?.actorType ?? 'agent' },
      'onboard.applyPlan', 'tenant', found.id, null,
      { slug: found.slug, name: found.name, modules: found.installedModules, idempotent: true });
    return {
      tenantSlug: found.slug, tenantId: found.id, modules: found.installedModules,
      locations: store.all('locations', found.id).map((l: any) => ({ id: l.id, name: l.name, kind: l.kind })),
      accounts: store.all('accounts', found.id).length,
      steps: [`${found.name} is already set up at /${found.slug}.`],
    };
  };

  // Tenant: reuse a signed-up draft tenant (no modules yet) named by the
  // session; an already-installed tenant is an idempotent no-op, unless
  // the caller explicitly asks for a different workspace slug, which
  // creates a new tenant instead of silently returning the old one.
  let tenant: any = null;
  let reuseDraft = false;
  const found = candidateId
    ? store.data.tenants.find((t: any) => t.id === candidateId)
    : undefined;
  if (found) {
    const installed = (found.installedModules ?? []).length > 0;
    const wantsDifferent = !!explicitSlug && explicitSlug !== found.slug;
    if (!installed) { tenant = found; reuseDraft = true; }
    else if (!wantsDifferent) return idempotentReturn(found);
  }
  if (!tenant && explicitSlug) {
    const bySlug = store.data.tenants.find((t: any) => t.slug === explicitSlug);
    if (bySlug && isMember(bySlug.id) && (bySlug.installedModules ?? []).length) {
      return idempotentReturn(bySlug);
    }
  }
  const settings: Record<string, any> = {
    language: profile.language ?? 'en', city: profile.city, industry: profile.industry,
    staffCount: profile.staff_count, painPoints: profile.pain_points ?? [],
    specialRules: profile.special_rules ?? [], allowNegative: false,
    fiscalYearStartMonth: profile.fiscal_year_start_month ?? 7,
    chartTemplate: template, onboardingProfile: profile, onboardingPlan: plan,
  };
  for (const m of plan.modules) {
    if (m.settings?.approval_threshold) {
      settings.approval_threshold = m.settings.approval_threshold;
      settings.approvalThresholdMinor = Math.round(m.settings.approval_threshold * 100);
    }
    if (m.settings?.track_lots !== undefined) settings.trackLots = m.settings.track_lots;
    if (m.settings?.credit_control !== undefined) settings.creditControl = m.settings.credit_control;
    if (m.settings?.credit_terms_days) settings.creditTermsDays = m.settings.credit_terms_days;
  }

  if (!tenant) {
    const base = slugify(input?.slug ?? name);
    let slug = base;
    for (let i = 2; store.data.tenants.some((t: any) => t.slug === slug); i++) slug = `${base}-${i}`;
    tenant = store.insert('tenants', {
      tenantId: '', name, slug, businessType: profile.business_type ?? 'other',
      industry: profile.industry, city: profile.city, country: profile.country ?? 'PK',
      currency: profile.currency ?? 'PKR', language: profile.language ?? 'en',
      plan: 'trial', status: 'active', settings, installedModules: keys,
    });
    tenant.tenantId = tenant.id; // tenant records are their own tenant scope
    steps.push(`Created ${name} at /${slug}.`);
  } else {
    if (explicitSlug && explicitSlug !== tenant.slug) {
      let slug = explicitSlug;
      for (let i = 2; store.data.tenants.some((t: any) => t.slug === slug && t.id !== tenant.id); i++) {
        slug = `${explicitSlug}-${i}`;
      }
      tenant.slug = slug;
    }
    Object.assign(tenant, {
      name, businessType: profile.business_type ?? tenant.businessType,
      industry: profile.industry, city: profile.city,
      currency: profile.currency ?? tenant.currency ?? 'PKR',
      language: profile.language ?? tenant.language ?? 'en',
      status: 'active', settings: { ...(tenant.settings ?? {}), ...settings },
      installedModules: keys, updatedAt: new Date().toISOString(),
    });
    steps.push(`Set up ${name} at /${tenant.slug}.`);
  }
  const tenantId = tenant.id;
  const tctx: Ctx = { ...ctx, tenantId, actorType: ctx?.actorType ?? 'agent' };

  store.insert('businessProfiles', { tenantId, ...profile, profile, plan });

  // Locations (+ warehouses / registers where the modules need them).
  // Blank / placeholder / duplicate profile locations are dropped, and
  // records that already exist (draft tenant, partial retry) are reused.
  const KINDS = new Set(['store', 'warehouse', 'factory', 'office']);
  const seenLoc = new Set<string>();
  const cleanedLocs = (profile.locations ?? []).filter((l: any) => {
    const name = String(l?.name ?? '').trim();
    if (!name || /^main location$/i.test(name)) return false;
    const key = `${name.toLowerCase()}|${l.kind}`;
    if (seenLoc.has(key)) return false;
    seenLoc.add(key);
    return true;
  }).map((l: any) => ({
    name: String(l.name).trim(),
    kind: KINDS.has(l.kind) ? l.kind : 'office',
  }));
  const profileLocs = cleanedLocs.length
    ? cleanedLocs
    : [{ name: profile.city ? `${profile.city} office` : 'Main office', kind: 'office' as const }];
  const locationRecs: any[] = [];
  const usedCodes = new Set(store.all('locations', tenantId).map((l: any) => l.code));
  const uniqueCode = (name: string) => {
    const base = slugify(name);
    let code = base;
    for (let i = 2; usedCodes.has(code); i++) code = `${base}-${i}`;
    usedCodes.add(code);
    return code;
  };
  for (const loc of profileLocs) {
    const existing = store.all('locations', tenantId)
      .find((l: any) => l.name.toLowerCase() === loc.name.toLowerCase() && l.kind === loc.kind);
    const rec = existing ?? store.insert('locations', {
      tenantId, name: loc.name, kind: loc.kind, city: profile.city,
      code: uniqueCode(loc.name), isActive: true,
    });
    locationRecs.push(rec);
    if (keys.includes('inventory') && loc.kind !== 'office'
      && !store.all('warehouses', tenantId).some((w: any) => w.locationId === rec.id)) {
      store.insert('warehouses', { tenantId, name: loc.name, locationId: rec.id, code: rec.code, isActive: true });
    }
    if (keys.includes('pos') && loc.kind === 'store'
      && !store.all('registers', tenantId).some((r: any) => r.locationId === rec.id)) {
      store.insert('registers', { tenantId, name: `${loc.name} register`, locationId: rec.id, status: 'closed', isActive: true });
    }
  }
  // POS with no store location still needs a register to open a shift on.
  if (keys.includes('pos') && locationRecs.length
    && !store.all('registers', tenantId).length) {
    const first = locationRecs[0];
    store.insert('registers', {
      tenantId, name: `${first.name} register`, locationId: first.id,
      status: 'closed', isActive: true,
    });
  }
  steps.push(`Added ${locationRecs.length} location${locationRecs.length === 1 ? '' : 's'}: ${locationRecs.map((l) => l.name).join(', ')}.`);

  // Roles + owner membership
  const roleRecs: Record<string, any> = {};
  for (const [roleKey, permissions] of Object.entries(ROLE_PERMISSIONS)) {
    roleRecs[roleKey] = store.all('roles', tenantId).find((r: any) => r.key === roleKey)
      ?? store.insert('roles', {
        tenantId, key: roleKey, name: ROLE_LABELS[roleKey] ?? roleKey,
        isSystem: true, permissions,
      });
  }
  steps.push(`Created ${Object.keys(roleRecs).length} roles: ${Object.keys(roleRecs).join(', ')}.`);
  // Owner membership only for the authenticated ctx user (G1); a named
  // ownerUserId/userId in the input is ignored.
  if (authUser) {
    const membership = store.data.memberships.find(
      (m: any) => m.tenantId === tenantId && m.userId === authUser.id);
    if (!membership) {
      store.insert('memberships', {
        tenantId, userId: authUser.id, roleId: roleRecs.owner.id, roleKey: 'owner',
        status: 'active', locationIds: locationRecs.map((l) => l.id),
      });
    } else if (reuseDraft && membership.roleKey !== 'owner') {
      // The member setting up their own draft workspace becomes its owner.
      membership.roleKey = 'owner';
      membership.roleId = roleRecs.owner.id;
      membership.status = 'active';
      membership.locationIds = locationRecs.map((l) => l.id);
      membership.updatedAt = new Date().toISOString();
    }
    steps.push(`Made ${authUser.name ?? authUser.email ?? 'you'} the owner.`);
  }

  // Chart of accounts (skip codes a draft tenant already has)
  const existingCodes = new Set(store.all('accounts', tenantId).map((a: any) => String(a.code)));
  for (const account of chart) {
    if (existingCodes.has(String(account.code))) continue;
    store.insert('accounts', {
      tenantId, code: account.code, name: account.name, type: account.type,
      subtype: account.subtype, parentCode: account.parentCode ?? null,
      isPostable: account.isPostable, isActive: true, currency: tenant.currency,
    });
  }
  steps.push(`Created ${chart.length} accounts from the ${template} chart.`);

  // Fiscal periods for the current fiscal year
  const fyStart = profile.fiscal_year_start_month ?? 7;
  const today = new Date();
  let fyYear = today.getFullYear();
  if (today.getMonth() + 1 < fyStart) fyYear -= 1;
  for (let i = 0; i < 12; i++) {
    const start = new Date(Date.UTC(fyYear, fyStart - 1 + i, 1));
    const end = new Date(Date.UTC(fyYear, fyStart + i, 0));
    if (store.all('fiscalPeriods', tenantId)
      .some((fp: any) => fp.year === fyYear && fp.period === i + 1)) continue;
    store.insert('fiscalPeriods', {
      tenantId, year: fyYear, period: i + 1,
      startsOn: start.toISOString().slice(0, 10), endsOn: end.toISOString().slice(0, 10),
      status: 'open',
    });
  }
  steps.push(`Opened the ${fyYear} fiscal year (${12} periods).`);

  // Units of measure from module settings (e.g. bale = 170 kg)
  if (keys.includes('inventory')) {
    const seen = new Set<string>(
      store.all('uoms', tenantId).map((u: any) => String(u.name)));
    const addUom = (uomName: string, base: string, factor: number) => {
      if (seen.has(uomName)) return;
      seen.add(uomName);
      store.insert('uoms', { tenantId, name: uomName, code: uomName, baseUom: base, base, factor, isActive: true });
    };
    addUom('pcs', 'pcs', 1); addUom('kg', 'kg', 1);
    for (const m of plan.modules) {
      for (const u of m.settings?.uoms ?? []) {
        if (u?.name && u?.factor) addUom(String(u.name), String(u.base ?? 'kg'), Number(u.factor));
      }
    }
    if (seen.size > 2) steps.push(`Added units: ${[...seen].join(', ')}.`);
  }

  // Module installs + spec v1
  for (const m of plan.modules) {
    const disk = diskSpecs.get(m.key);
    const spec = disk
      ? { ...disk, key: m.key, version: 1, settings: { ...(disk.settings ?? {}), ...m.settings } }
      : synthesiseSpec(m.key, m.settings);
    if (m.settings?.approval_threshold && m.key === 'purchasing') {
      spec.rules = [...(spec.rules ?? []), {
        key: 'po_approval', entity: 'purchase_order',
        when: { field: 'total', op: '>', value: m.settings.approval_threshold },
        then: { require_approval: 'owner' },
      }];
    }
    if (!store.all('moduleSpecs', tenantId)
      .some((sp: any) => (sp.moduleKey ?? sp.key) === m.key && sp.version === 1)) {
      store.insert('moduleSpecs', {
        tenantId, moduleKey: m.key, key: m.key, version: 1, spec, status: 'active',
      });
    }
    if (store.all('moduleInstalls', tenantId)
      .some((mi: any) => (mi.moduleKey ?? mi.key) === m.key)) continue;
    store.insert('moduleInstalls', {
      tenantId, moduleKey: m.key, key: m.key, status: 'active',
      settings: m.settings, version: 1, specVersion: 1,
      installedAt: new Date().toISOString(), reason: m.reason,
    });
  }
  steps.push(`Installed ${keys.length} modules: ${keys.join(', ')}.`);

  // Document sequences
  const year = today.getFullYear();
  let seqCount = 0;
  for (const key of keys) {
    for (const prefix of DOC_PREFIXES[key] ?? []) {
      if (!store.data.docSequences.some((s: any) => s.tenantId === tenantId && s.prefix === prefix && s.year === year)) {
        store.insert('docSequences', { tenantId, prefix, year, next: 1 });
        seqCount++;
      }
    }
  }
  steps.push(`Started ${seqCount} document number series for ${year}.`);

  // First tasks
  const tasks: [string, string, string][] = [
    ['Add your first products', 'I set up your units and locations. Add products so stock and sales stay exact.', `/${tenant.slug}/inventory`],
    ['Invite your team', 'Roles are ready. Invite your manager, accountant and counter staff.', `/${tenant.slug}/settings`],
    ['Enter opening balances', 'Add opening cash, bank and stock so your first reports are true.', `/${tenant.slug}/finance`],
  ];
  if (keys.includes('pos')) tasks.push(['Open your first register shift', 'Your shop register is ready for walk-in sales.', `/${tenant.slug}/pos`]);
  for (const [title, body, link] of tasks) {
    if (store.all('notifications', tenantId).some((n: any) => n.title === title)) continue;
    store.insert('notifications', {
      tenantId, userId: authUser?.id ?? null, title, body, link,
      kind: 'task', status: 'open', isRead: false, read: false,
    });
  }
  steps.push(`Left ${tasks.length} first tasks for you.`);

  audit(store, tctx, 'onboard.applyPlan', 'tenant', tenantId, null,
    { slug: tenant.slug, name, modules: keys, accounts: chart.length });
  steps.push('Recorded everything in the audit log.');

  return {
    tenantSlug: tenant.slug, tenantId, steps, modules: keys,
    locations: locationRecs.map((l) => ({ id: l.id, name: l.name, kind: l.kind })),
    accounts: chart.length,
  };
}
export const installPlan = applyPlan;
