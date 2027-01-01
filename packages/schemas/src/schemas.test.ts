import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ZodTypeAny } from 'zod';
import {
  BLOCK_TYPES,
  BUSINESS_PROFILE_KEYS,
  BuilderOutputSchema,
  BusinessProfileSchema,
  ChangeResponseSchema,
  ImportMappingSchema,
  ModulePatchSchema,
  ModulePlanSchema,
  ModuleSpecSchema,
  OnboardTurnSchema,
  ScreenCfgSchema,
} from './index';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../../..'); // repo root
const readJson = (p: string) => JSON.parse(readFileSync(p, 'utf8'));

/** Every fixture in schemas/examples must be mapped here — no silent skips. */
const FIXTURE_SCHEMAS: Record<string, ZodTypeAny> = {
  'business-profile.example.json': BusinessProfileSchema,
  'change-response.question.example.json': ChangeResponseSchema,
  'change-response.refuse.example.json': ChangeResponseSchema,
  'module-patch.example.json': ModulePatchSchema,
  'module-plan.example.json': ModulePlanSchema,
  'module-spec.inventory.example.json': ModuleSpecSchema,
};

describe('fixture parity: schemas/examples/*.json', () => {
  const files = readdirSync(path.join(root, 'schemas/examples'))
    .filter((f) => f.endsWith('.json'))
    .sort();

  it('maps every example file to a schema', () => {
    expect(files).toEqual(Object.keys(FIXTURE_SCHEMAS).sort());
  });

  it.each(files)('accepts %s', (file) => {
    const data = readJson(path.join(root, 'schemas/examples', file));
    const result = FIXTURE_SCHEMAS[file].safeParse(data);
    if (!result.success) throw new Error(`${file}: ${result.error.message}`);
    expect(result.success).toBe(true);
  });

  it('change-response patch variant accepts the module-patch example', () => {
    const patch = readJson(path.join(root, 'schemas/examples/module-patch.example.json'));
    expect(ChangeResponseSchema.safeParse({ kind: 'patch', patch }).success).toBe(true);
  });
});

describe('design/screens.json validates against ScreenCfg', () => {
  const screens = readJson(path.join(root, 'design/screens.json')) as Record<
    string,
    { title?: string; cfg: unknown }
  >;
  const withCfg = Object.entries(screens).filter(([, v]) => v && v.cfg != null);

  it('has the 86 designed screens with a cfg', () => {
    expect(withCfg.length).toBe(86);
  });

  it('accepts every screen cfg', () => {
    const failures: string[] = [];
    for (const [name, v] of withCfg) {
      const r = ScreenCfgSchema.safeParse(v.cfg);
      if (!r.success)
        failures.push(`${name}: ${r.error.issues.map((i) => `${i.path.join('.')} ${i.message}`).join('; ')}`);
    }
    expect(failures).toEqual([]);
  });

  it('covers all 30 known block types', () => {
    const seen = new Set<string>();
    const walk = (bs: unknown): void => {
      if (!Array.isArray(bs)) return;
      for (const b of bs) {
        if (Array.isArray(b)) walk(b);
        else if (b && typeof b === 'object' && 'type' in b) seen.add(String((b as { type: unknown }).type));
      }
    };
    for (const [, v] of withCfg) {
      const cfg = v.cfg as { rows: unknown[]; drawer?: { blocks?: unknown } };
      for (const row of cfg.rows)
        walk(Array.isArray(row) ? row : (row as { blocks?: unknown }).blocks);
      walk(cfg.drawer?.blocks);
    }
    expect([...seen].sort()).toEqual([...BLOCK_TYPES].sort());
  });
});

describe('docs/06 agent shapes', () => {
  it('accepts the OnboardTurn example', () => {
    expect(
      OnboardTurnSchema.safeParse({
        reply: 'Achha, to aap Multan se kapas khareedte hain. Kya aap kapra bhi khud banate hain?',
        language: 'ur-Latn',
        profile_update: {
          industry: 'textiles',
          manufactures: true,
          locations: [{ name: 'Faisalabad mill', kind: 'factory' }],
        },
        missing_slots: ['credit_sales', 'pos_needed', 'staff_count'],
        done: false,
      }).success,
    ).toBe(true);
  });

  it('accepts the ImportMapping example', () => {
    expect(
      ImportMappingSchema.safeParse({
        entity: 'product',
        mapping: [
          { source: 'Item Name', field: 'name' },
          { source: 'Rate', field: 'sale_price', transform: 'parse_money' },
        ],
        unmapped: ['Remarks'],
        new_fields_suggested: [{ key: 'staple_mm', label: 'Staple length', type: 'number' }],
      }).success,
    ).toBe(true);
  });
});

describe('BuilderOutput (docs/06 §3): { profile, plan }', () => {
  const profile = readJson(path.join(root, 'schemas/examples/business-profile.example.json'));
  const plan = readJson(path.join(root, 'schemas/examples/module-plan.example.json'));

  it('accepts the profile + plan examples composed as one builder output', () => {
    const result = BuilderOutputSchema.safeParse({ profile, plan });
    if (!result.success) throw new Error(result.error.message);
    expect(result.data.profile.business_name).toBe(profile.business_name);
    expect(result.data.plan.modules.map((m) => m.key)).toEqual(
      plan.modules.map((m: { key: string }) => m.key),
    );
  });

  it('accepts an extracted profile with no business_name (owner never gave one)', () => {
    const { business_name: _omitted, ...nameless } = profile;
    expect(BusinessProfileSchema.safeParse(nameless).success).toBe(true);
    expect(BuilderOutputSchema.safeParse({ profile: nameless, plan }).success).toBe(true);
  });

  it('rejects a present-but-empty business_name', () => {
    expect(
      BuilderOutputSchema.safeParse({ profile: { ...profile, business_name: '' }, plan }).success,
    ).toBe(false);
  });

  it('JSON schema required[] excludes business_name (optional everywhere)', () => {
    const schema = readJson(path.join(root, 'schemas/business-profile.schema.json'));
    expect(schema.required).not.toContain('business_name');
    expect([...schema.required].sort()).toEqual([
      'business_type', 'buys_from_suppliers', 'country', 'currency',
      'holds_stock', 'language', 'locations', 'sells',
    ]);
    // Still a real name when present: defined, non-empty, bounded.
    expect(schema.properties.business_name).toMatchObject({
      type: 'string', minLength: 1, maxLength: 120,
    });
  });
});

describe('invalid documents are rejected', () => {
  const profile = readJson(path.join(root, 'schemas/examples/business-profile.example.json'));
  const plan = readJson(path.join(root, 'schemas/examples/module-plan.example.json'));
  const spec = readJson(path.join(root, 'schemas/examples/module-spec.inventory.example.json'));
  const patch = readJson(path.join(root, 'schemas/examples/module-patch.example.json'));

  const cases: [string, ZodTypeAny, unknown][] = [
    ['profile: unknown business_type', BusinessProfileSchema, { ...profile, business_type: 'spaceship' }],
    ['profile: lowercase country', BusinessProfileSchema, { ...profile, country: 'pk' }],
    ['profile: extra property', BusinessProfileSchema, { ...profile, ceo: 'x' }],
    ['profile: missing required holds_stock', BusinessProfileSchema, { ...profile, holds_stock: undefined }],
    ['profile: confidence above 1', BusinessProfileSchema, { ...profile, confidence: { pos_needed: 1.5 } }],
    ['plan: unknown module key', ModulePlanSchema, { modules: [{ key: 'crm', reason: 'Because reasons.' }] }],
    ['plan: no modules', ModulePlanSchema, { modules: [] }],
    ['plan: reason too short', ModulePlanSchema, { modules: [{ key: 'finance', reason: 'x' }] }],
    ['builder: plan only, no extracted profile', BuilderOutputSchema, { plan }],
    ['builder: profile only, no plan', BuilderOutputSchema, { profile }],
    ['builder: bare ModulePlan (pre-BuilderOutput shape)', BuilderOutputSchema, plan],
    ['builder: extra top-level key', BuilderOutputSchema, { profile, plan, notes: 'x' }],
    ['builder: profile is not a BusinessProfile', BuilderOutputSchema, {
      profile: { ...profile, business_type: 'spaceship' }, plan,
    }],
    ['builder: plan has unknown module key', BuilderOutputSchema, {
      profile, plan: { modules: [{ key: 'crm', reason: 'Because reasons.' }] },
    }],
    ['builder: profile/plan swapped', BuilderOutputSchema, { profile: plan, plan: profile }],
    ['spec: unknown module key', ModuleSpecSchema, { ...spec, key: 'crm' }],
    ['spec: ref field without ref', ModuleSpecSchema, {
      ...spec,
      entities: [{ key: 'thing', label: 'Thing', fields: [{ key: 'owner', label: 'Owner', type: 'ref' }] }],
    }],
    ['spec: select field without options', ModuleSpecSchema, {
      ...spec,
      entities: [{ key: 'thing', label: 'Thing', fields: [{ key: 'grade', label: 'Grade', type: 'select' }] }],
    }],
    ['spec: bad entity key', ModuleSpecSchema, {
      ...spec, entities: [{ key: 'Bad Key', label: 'Thing', fields: [] }],
    }],
    ['spec: rule with empty then', ModuleSpecSchema, {
      ...spec,
      rules: [{ key: 'r', entity: 'product', when: { field: 'total', op: '>', value: 1 }, then: {} }],
    }],
    ['patch: add op without value', ModulePatchSchema, {
      ...patch, ops: [{ op: 'add', path: '/reports/-' }],
    }],
    ['patch: move op without from', ModulePatchSchema, {
      ...patch, ops: [{ op: 'move', path: '/reports/0' }],
    }],
    ['patch: path without leading slash', ModulePatchSchema, {
      ...patch, ops: [{ op: 'remove', path: 'reports/0' }],
    }],
    ['patch: unknown risk', ModulePatchSchema, { ...patch, risk: 'extreme' }],
    ['change: unknown kind', ChangeResponseSchema, { kind: 'maybe', question: '?' }],
    ['change: question with extra patch', ChangeResponseSchema, { kind: 'question', question: '?', patch }],
    ['screen: missing rows', ScreenCfgSchema, { shell: 'app', head: { title: 'X' } }],
    ['screen: rows not an array', ScreenCfgSchema, { rows: 'nope' }],
    ['screen: block without type', ScreenCfgSchema, { rows: [[{ items: [] }]] }],
    ['screen: bad shell', ScreenCfgSchema, { shell: 'kiosk', rows: [] }],
    ['screen: unknown top-level key', ScreenCfgSchema, { rows: [], bogus: 1 }],
    ['screen: known block unknown prop', ScreenCfgSchema, { rows: [[{ type: 'note', text: 'x', bogus: 1 }]] }],
    ['screen: malformed known block (note text not string)', ScreenCfgSchema, { rows: [[{ type: 'note', text: 42 }]] }],
    ['screen: malformed known block (bad column align)', ScreenCfgSchema, {
      rows: [[{ type: 'table', cols: [{ l: 'A', a: 'justify' }], rows: [] }]],
    }],
    ['screen: malformed known block (bad action variant)', ScreenCfgSchema, {
      rows: [[{ type: 'actions', items: [{ l: 'Go', v: 'danger' }] }]],
    }],
    ['spec: rule when without value', ModuleSpecSchema, {
      ...spec,
      rules: [{ key: 'r', entity: 'product', when: { field: 'total', op: 'empty' }, then: { notify: 'owner' } }],
    }],
    ['spec: money default as rupee float', ModuleSpecSchema, {
      ...spec,
      entities: [{ key: 'thing', label: 'Thing', fields: [{ key: 'price', label: 'Price', type: 'money', default: 12.5 }] }],
    }],
    ['spec: money min as float', ModuleSpecSchema, {
      ...spec,
      entities: [{ key: 'thing', label: 'Thing', fields: [{ key: 'price', label: 'Price', type: 'money', min: 0.5 }] }],
    }],
    ['spec: added_in below 1', ModuleSpecSchema, {
      ...spec,
      entities: [{ key: 'thing', label: 'Thing', fields: [{ key: 'a', label: 'A', type: 'text', added_in: 0 }] }],
    }],
    ['onboard: bad language', OnboardTurnSchema, {
      reply: 'Hi', language: 'fr', profile_update: {}, missing_slots: [], done: false,
    }],
    ['onboard: unknown missing slot', OnboardTurnSchema, {
      reply: 'Hi', language: 'en', profile_update: {}, missing_slots: ['ceo_name'], done: false,
    }],
    ['onboard: invalid profile_update value', OnboardTurnSchema, {
      reply: 'Hi', language: 'en', profile_update: { staff_count: 0 }, missing_slots: [], done: false,
    }],
    ['import: unknown transform', ImportMappingSchema, {
      entity: 'product', mapping: [{ source: 'Rate', field: 'sale_price', transform: 'eval' }],
    }],
    ['import: bad field key', ImportMappingSchema, {
      entity: 'product', mapping: [{ source: 'Rate', field: 'Sale Price' }],
    }],
  ];

  it.each(cases)('rejects %s', (_name, schema, data) => {
    expect(schema.safeParse(data).success).toBe(false);
  });

  it('accepts a patch op whose value is explicitly null', () => {
    expect(
      ModulePatchSchema.safeParse({
        ...patch, ops: [{ op: 'replace', path: '/settings/track_lots', value: null }],
      }).success,
    ).toBe(true);
  });

  it('accepts an unknown block type (renderer note-block fallback)', () => {
    expect(ScreenCfgSchema.safeParse({ rows: [[{ type: 'hologram', items: [] }]] }).success).toBe(true);
  });

  it('accepts a rule whose when.value is explicitly null, and money minor ints', () => {
    expect(
      ModuleSpecSchema.safeParse({
        ...spec,
        entities: [{
          key: 'thing', label: 'Thing',
          fields: [{ key: 'price', label: 'Price', type: 'money', default: 1250, min: 0, added_in: 2 }],
        }],
        rules: [{ key: 'r', entity: 'thing', when: { field: 'price', op: 'empty', value: null }, then: { notify: 'owner' } }],
      }).success,
    ).toBe(true);
  });

  it('BUSINESS_PROFILE_KEYS matches the schema shape', () => {
    expect([...BUSINESS_PROFILE_KEYS].sort()).toEqual(
      Object.keys(BusinessProfileSchema.shape).sort(),
    );
  });
});
