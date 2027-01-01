import { describe, expect, it } from 'vitest';
import {
  CORE_MODULE_KEYS, MODULE_CATALOGUE, MODULE_DEPENDENCIES, MODULE_KEYS, MODULE_SPECS,
  PREVIEW_MODULE_KEYS, closureHolds, dependencyClosure, getCatalogueEntry, getSpec, moduleStatus,
} from './index';
import { CHART_TEMPLATES, CHART_TEMPLATE_KEYS, STANDARD_ACCOUNT_CODES, getChart } from './charts';

// Manual mirror of schemas/module-spec.schema.json (no ajv dependency):
// required keys, additionalProperties, enums, patterns and the conditional
// ref/options rules. Returns a list of problems; empty means valid.
const FIELD_TYPES = ['text', 'longtext', 'number', 'money', 'qty', 'percent', 'date', 'datetime',
  'bool', 'select', 'multiselect', 'ref', 'file', 'email', 'phone', 'ntn', 'cnic'];
const RULE_OPS = ['=', '!=', '>', '>=', '<', '<=', 'in', 'empty', 'not_empty'];
const KEY_RE = /^[a-z][a-z0-9_]{0,39}$/;
const SPEC_KEYS = ['key', 'version', 'library_version', 'name', 'icon', 'settings',
  'entities', 'workflows', 'rules', 'permissions', 'screens', 'reports'];
const ENTITY_KEYS = ['key', 'label', 'plural', 'table', 'id_prefix', 'custom', 'fields', 'list', 'form'];
const FIELD_KEYS = ['key', 'label', 'type', 'ref', 'options', 'unit', 'required', 'unique',
  'system', 'custom', 'mono', 'hidden', 'added_in', 'default', 'min', 'max', 'pattern', 'help'];

function validateSpec(spec: any): string[] {
  const errs: string[] = [];
  const bad = (m: string) => errs.push(`${spec?.key ?? '?'}: ${m}`);
  if (!spec || typeof spec !== 'object') return ['spec is not an object'];
  for (const k of Object.keys(spec)) if (!SPEC_KEYS.includes(k)) bad(`unknown top-level key ${k}`);
  if (!MODULE_KEYS.includes(spec.key)) bad(`key ${spec.key} not in catalogue enum`);
  if (!Number.isInteger(spec.version) || spec.version < 1) bad('version must be integer >= 1');
  if (typeof spec.name !== 'string' || !spec.name) bad('name required');
  if (spec.settings !== undefined && (typeof spec.settings !== 'object' || Array.isArray(spec.settings)))
    bad('settings must be an object');
  if (!Array.isArray(spec.entities) || spec.entities.length === 0) bad('entities required');

  const entityKeys = new Set<string>();
  for (const e of spec.entities ?? []) {
    for (const k of Object.keys(e)) if (!ENTITY_KEYS.includes(k)) bad(`entity ${e.key}: unknown key ${k}`);
    if (!KEY_RE.test(e.key ?? '')) bad(`entity key ${e.key} fails pattern`);
    if (entityKeys.has(e.key)) bad(`duplicate entity ${e.key}`);
    entityKeys.add(e.key);
    if (!e.label) bad(`entity ${e.key}: label required`);
    if (!Array.isArray(e.fields) || e.fields.length === 0) bad(`entity ${e.key}: fields required`);
    const fieldKeys = new Set<string>();
    for (const f of e.fields ?? []) {
      for (const k of Object.keys(f)) if (!FIELD_KEYS.includes(k)) bad(`${e.key}.${f.key}: unknown field key ${k}`);
      if (!KEY_RE.test(f.key ?? '')) bad(`${e.key}.${f.key}: field key fails pattern`);
      if (fieldKeys.has(f.key)) bad(`${e.key}: duplicate field ${f.key}`);
      fieldKeys.add(f.key);
      if (!f.label || f.label.length > 60) bad(`${e.key}.${f.key}: label required, <= 60 chars`);
      if (!FIELD_TYPES.includes(f.type)) bad(`${e.key}.${f.key}: bad type ${f.type}`);
      if (f.type === 'ref' && !f.ref) bad(`${e.key}.${f.key}: ref field requires ref`);
      if ((f.type === 'select' || f.type === 'multiselect') && !f.options?.length)
        bad(`${e.key}.${f.key}: ${f.type} requires options`);
      if (f.help && f.help.length > 200) bad(`${e.key}.${f.key}: help > 200 chars`);
      if (f.default !== undefined && f.options && !f.options.includes(f.default))
        bad(`${e.key}.${f.key}: default not in options`);
    }
    // list/form config must reference real fields
    for (const c of e.list?.columns ?? []) if (!fieldKeys.has(c)) bad(`${e.key}: list column ${c} is not a field`);
    for (const c of e.list?.filters ?? []) if (!fieldKeys.has(c)) bad(`${e.key}: list filter ${c} is not a field`);
    for (const c of e.list?.search ?? []) if (!fieldKeys.has(c)) bad(`${e.key}: search field ${c} is not a field`);
    for (const s of e.form?.sections ?? []) {
      if (!s.title || !Array.isArray(s.fields)) bad(`${e.key}: form section needs title + fields`);
      for (const c of s.fields ?? []) if (!fieldKeys.has(c)) bad(`${e.key}: form field ${c} is not a field`);
    }
  }

  const perms = new Set<string>(spec.permissions ?? []);
  for (const p of perms) if (!p.startsWith(`${spec.key}.`)) bad(`permission ${p} not under ${spec.key}.`);
  if (!perms.has(`${spec.key}.view`)) bad('missing coarse <module>.view permission');

  for (const w of spec.workflows ?? []) {
    if (!entityKeys.has(w.entity)) bad(`workflow entity ${w.entity} unknown`);
    if (!Array.isArray(w.states) || w.states.length < 2) bad(`workflow ${w.entity}: states required`);
    const ent = spec.entities.find((e: any) => e.key === w.entity);
    // Pipeline entities (deal, candidate) track the workflow in `stage`.
    const statusField = ent?.fields.find((f: any) => f.key === 'status' || f.key === 'stage');
    if (!statusField?.options) bad(`workflow ${w.entity}: no status/stage select field`);
    else {
      for (const s of w.states) if (!statusField.options.includes(s))
        bad(`workflow ${w.entity}: state ${s} not in ${statusField.key} options`);
      for (const s of statusField.options) if (!w.states.includes(s))
        bad(`workflow ${w.entity}: ${statusField.key} option ${s} is not a state`);
    }
    for (const t of w.transitions ?? []) {
      if (!w.states.includes(t.from) || !w.states.includes(t.to))
        bad(`workflow ${w.entity}: transition ${t.from}->${t.to} outside states`);
      if (!t.action) bad(`workflow ${w.entity}: transition action required`);
      if (t.permission && !perms.has(t.permission))
        bad(`workflow ${w.entity}: permission ${t.permission} not declared`);
    }
    // Every state must be reachable from the initial state (no dead
    // 'cancelled'/'overdue' states that no transition can enter).
    const reachable = new Set<string>([w.states[0]]);
    let grew = true;
    while (grew) {
      grew = false;
      for (const t of w.transitions ?? [])
        if (reachable.has(t.from) && !reachable.has(t.to)) { reachable.add(t.to); grew = true; }
    }
    for (const s of w.states) if (!reachable.has(s))
      bad(`workflow ${w.entity}: state ${s} unreachable from ${w.states[0]}`);
  }

  for (const r of spec.rules ?? []) {
    if (!r.key || !entityKeys.has(r.entity)) bad(`rule ${r.key}: entity ${r.entity} unknown`);
    if (!r.when?.field || !RULE_OPS.includes(r.when?.op) || !('value' in (r.when ?? {})))
      bad(`rule ${r.key}: when needs field/op/value`);
    const ent = spec.entities.find((e: any) => e.key === r.entity);
    if (ent && !ent.fields.some((f: any) => f.key === r.when.field))
      bad(`rule ${r.key}: field ${r.when.field} not on ${r.entity}`);
    const thenKeys = Object.keys(r.then ?? {});
    if (thenKeys.length === 0) bad(`rule ${r.key}: then needs an action`);
    for (const k of thenKeys)
      if (!['require_approval', 'notify', 'set_default', 'block_if'].includes(k))
        bad(`rule ${r.key}: disallowed then action ${k}`);
  }

  for (const k of ['screens', 'reports'] as const) {
    if (!Array.isArray(spec[k]) || spec[k].length === 0) bad(`${k} list required`);
    if (new Set(spec[k]).size !== spec[k]?.length) bad(`${k} has duplicates`);
  }
  return errs;
}

describe('module specs', () => {
  it('ships exactly the nine catalogue modules', () => {
    expect([...MODULE_KEYS].sort()).toEqual(
      ['finance', 'inventory', 'manufacturing', 'people', 'pos', 'projects', 'purchasing', 'sales', 'service']);
    expect(MODULE_CATALOGUE).toHaveLength(9);
  });

  it.each(MODULE_KEYS)('%s spec validates against the module-spec schema shape', (key) => {
    const spec = getSpec(key)!;
    expect(spec.key).toBe(key);
    expect(validateSpec(spec)).toEqual([]);
    // every shipped field is a system field (custom fields arrive via patches)
    for (const e of spec.entities)
      for (const f of e.fields) expect(f.system, `${key}.${e.key}.${f.key}`).toBe(true);
    expect(spec.settings && Object.keys(spec.settings).length).toBeGreaterThan(0);
  });

  it('later modules are labelled preview, MVP modules core (PRD §5)', () => {
    expect([...PREVIEW_MODULE_KEYS].sort())
      .toEqual(['manufacturing', 'people', 'projects', 'service']);
    expect([...CORE_MODULE_KEYS].sort())
      .toEqual(['finance', 'inventory', 'pos', 'purchasing', 'sales']);
    for (const e of MODULE_CATALOGUE) {
      expect(e.status).toBe(moduleStatus(e.key));
      if (e.status === 'preview') expect(e.description).toMatch(/^Preview: /);
      else expect(e.description).not.toMatch(/^Preview: /);
    }
    expect(moduleStatus('nope')).toBeUndefined();
  });

  it('getSpec returns undefined for unknown modules', () => {
    expect(getSpec('nope')).toBeUndefined();
    expect(getCatalogueEntry('nope')).toBeUndefined();
  });

  it('screens are unique across modules and match docs/05 ownership', () => {
    const all = MODULE_KEYS.flatMap((k) => MODULE_SPECS[k].screens ?? []);
    expect(new Set(all).size).toBe(all.length);
    expect(MODULE_SPECS.inventory.screens).toContain('Inventory_07_StockCount');
    expect(MODULE_SPECS.sales.screens).toHaveLength(9);
    expect(MODULE_SPECS.pos.screens).toHaveLength(7);
    expect(MODULE_SPECS.finance.screens).toContain('finance/GL_TrialBalance');
    expect(MODULE_SPECS.finance.screens).toContain('Reports_02_PnL');
    expect(MODULE_SPECS.service.screens).toContain('Service_07_Knowledge');
  });

  it('purchasing carries the PKR 500,000 PO approval rule and setting', () => {
    const spec = MODULE_SPECS.purchasing;
    const rule = spec.rules?.find((r) => r.key === 'po_approval');
    expect(rule).toMatchObject({
      entity: 'purchase_order',
      when: { field: 'total', op: '>', value: 500000 },
      then: { require_approval: 'owner' },
    });
    expect(spec.settings?.approval_threshold).toBe(500000);
  });

  it('sales carries credit-limit control', () => {
    const spec = MODULE_SPECS.sales;
    expect(spec.settings?.credit_control).toBe(true);
    const rule = spec.rules?.find((r) => r.key === 'credit_limit_block');
    expect(rule?.entity).toBe('invoice');
    expect(rule?.then.block_if).toMatch(/credit limit/);
    const customer = spec.entities.find((e) => e.key === 'customer')!;
    expect(customer.fields.some((f) => f.key === 'credit_limit' && f.type === 'money')).toBe(true);
  });

  it('finance defaults to a real chart template, PKR, July fiscal year', () => {
    const s = MODULE_SPECS.finance.settings!;
    expect(CHART_TEMPLATE_KEYS).toContain(s.chart_template);
    expect(s.currency).toBe('PKR');
    expect(s.fiscal_year_start_month).toBe(7);
  });

  it('inventory defaults keep stock non-negative with lot tracking and bale UoM', () => {
    const s = MODULE_SPECS.inventory.settings!;
    expect(s.allow_negative).toBe(false);
    expect(s.track_lots).toBe(true);
    expect(s.uoms).toContainEqual({ name: 'bale', base: 'kg', factor: 170 });
  });
});

describe('catalogue dependencies (docs/04 §2)', () => {
  it('matches the documented dependency graph', () => {
    expect(MODULE_DEPENDENCIES).toEqual({
      finance: [], sales: ['finance'], inventory: [],
      purchasing: ['inventory', 'finance'],
      pos: ['inventory', 'finance', 'sales'],
      people: ['finance'],
      manufacturing: ['inventory', 'purchasing', 'finance'],
      projects: ['finance'], service: ['sales'],
    });
    for (const e of MODULE_CATALOGUE) {
      expect(e.dependencies).toEqual(MODULE_DEPENDENCIES[e.key]);
      expect(e.icon).toBeTruthy();
      expect(e.reason.length).toBeGreaterThan(10);
      expect(e.spec).toBe(MODULE_SPECS[e.key]);
    }
  });

  it('closure adds missing dependencies breadth-first with reasons', () => {
    expect(dependencyClosure(['pos']).map((m) => m.key))
      .toEqual(['pos', 'inventory', 'finance', 'sales']);
    expect(dependencyClosure(['service']).map((m) => m.key))
      .toEqual(['service', 'sales', 'finance']);
    const mfg = dependencyClosure(['manufacturing']);
    expect(mfg.map((m) => m.key)).toEqual(['manufacturing', 'inventory', 'purchasing', 'finance']);
    expect(mfg.find((m) => m.key === 'purchasing')?.reason).toBe('Needed by manufacturing');
    expect(dependencyClosure(['finance', 'inventory']).map((m) => m.key)).toEqual(['finance', 'inventory']);
    expect(dependencyClosure(['bogus', 'sales', 'sales']).map((m) => m.key)).toEqual(['sales', 'finance']);
  });

  it('closureHolds agrees with the closure for every single module', () => {
    for (const k of MODULE_KEYS) {
      const closed = dependencyClosure([k]).map((m) => m.key);
      expect(closureHolds(closed)).toBe(true);
      expect(closureHolds([k])).toBe(MODULE_DEPENDENCIES[k].length === 0);
    }
  });
});

describe('PK SME chart templates', () => {
  it.each(CHART_TEMPLATE_KEYS)('%s has ~60 accounts incl. CONTRACTS standard codes', (key) => {
    const chart = getChart(key)!;
    expect(chart.accounts.length).toBeGreaterThanOrEqual(55);
    expect(chart.accounts.length).toBeLessThanOrEqual(80);
    const byCode = new Map(chart.accounts.map((a) => [a.code, a]));
    expect(byCode.size).toBe(chart.accounts.length); // unique codes
    // CONTRACTS standard codes: exact name + account type, not just subtype.
    const STANDARD_NAMES: Record<string, [string, string]> = {
      '1110': ['Cash in hand', 'asset'], '1120': ['Bank', 'asset'],
      '1130': ['Accounts receivable', 'asset'], '1140': ['Inventory', 'asset'],
      '1150': ['Input sales tax', 'asset'], '2110': ['Accounts payable', 'liability'],
      '2120': ['Goods received not invoiced', 'liability'],
      '2130': ['Sales tax payable', 'liability'], '3110': ['Owner capital', 'equity'],
      '4110': ['Sales revenue', 'income'], '5110': ['Cost of goods sold', 'expense'],
      '5120': ['Inventory adjustment', 'expense'], '6110': ['Rent', 'expense'],
      '6120': ['Salaries and wages', 'expense'], '6130': ['Utilities', 'expense'],
      '6140': ['Transport and fuel', 'expense'], '6150': ['Other expenses', 'expense'],
    };
    expect(Object.keys(STANDARD_NAMES).sort())
      .toEqual(Object.keys(STANDARD_ACCOUNT_CODES).sort());
    for (const [code, subtype] of Object.entries(STANDARD_ACCOUNT_CODES)) {
      const acct = byCode.get(code);
      expect(acct, `${key} missing standard account ${code}`).toBeDefined();
      expect(acct!.subtype).toBe(subtype);
      expect(acct!.isPostable).toBe(true);
      expect([acct!.name, acct!.type]).toEqual(STANDARD_NAMES[code]);
    }
    for (const a of chart.accounts) {
      expect(['asset', 'liability', 'equity', 'income', 'expense']).toContain(a.type);
      if (a.parentCode) {
        const parent = byCode.get(a.parentCode);
        expect(parent, `${key} ${a.code} parent ${a.parentCode}`).toBeDefined();
        expect(parent!.isPostable).toBe(false);
        expect(parent!.type).toBe(a.type);
      }
    }
    const codes = chart.accounts.map((a) => a.code);
    expect(codes).toEqual([...codes].sort());
  });

  it('variants carry their trade-specific accounts', () => {
    const codes = (k: string) => new Set(getChart(k)!.accounts.map((a) => a.code));
    expect(codes('pk_sme_manufacturing')).toContain('1142'); // WIP
    expect(codes('pk_sme_retail')).toContain('4150'); // POS sales
    expect(codes('pk_sme_trading')).toContain('5140'); // purchases
    expect(getChart('pk_sme_nope')).toBeUndefined();
    expect(Object.keys(CHART_TEMPLATES)).toHaveLength(3);
  });
});
