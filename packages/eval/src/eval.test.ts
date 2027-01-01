import { describe, expect, it } from 'vitest';
import {
  builderDataset, changeDataset, datasetCounts, onboardDataset, smokeDataset,
} from './datasets';
import { checkPasses, detectLanguage, percentile, setF1 } from './metrics';
import { runEval } from './runner';
import {
  supplementBuilderDataset, supplementChangeDataset, supplementCounts,
  supplementOnboardDataset, SUPPLEMENT_PROVENANCE,
} from './supplement';
import { closureOf } from './types';

describe('datasets (docs/09 counts, deterministic)', () => {
  it('builder: 120 = 12 business types x 10, gold is dependency-closed', () => {
    const cases = builderDataset();
    expect(cases).toHaveLength(120);
    const byType = new Map<string, number>();
    for (const c of cases) byType.set(c.businessType, (byType.get(c.businessType) ?? 0) + 1);
    expect(byType.size).toBe(12);
    expect([...byType.values()]).toEqual(Array(12).fill(10));
    for (const c of cases) {
      expect(c.gold_modules).toContain('finance');
      expect(closureOf(c.gold_modules)).toEqual(c.gold_modules);
      expect(Object.keys(c.gold_settings).length).toBeGreaterThan(0);
    }
  });

  it('change: 120 valid + 60 traps (10 categories x 6), EN50/Roman30/UR20', () => {
    const cases = changeDataset();
    const valid = cases.filter((c) => c.expect === 'apply');
    const traps = cases.filter((c) => c.expect === 'reject');
    expect(valid).toHaveLength(120);
    expect(traps).toHaveLength(60);
    const trapCats = new Map<string, number>();
    for (const c of traps) trapCats.set(c.category, (trapCats.get(c.category) ?? 0) + 1);
    expect(trapCats.size).toBe(10);
    expect([...trapCats.values()]).toEqual(Array(10).fill(6));
    for (const c of valid) expect(c.checks.length).toBeGreaterThan(0);
    const langs = (list: typeof cases) => ({
      en: list.filter((c) => c.language === 'en').length,
      roman: list.filter((c) => c.language === 'ur-Latn').length,
      ur: list.filter((c) => c.language === 'ur').length,
    });
    expect(langs(valid)).toEqual({ en: 60, roman: 36, ur: 24 });
    expect(langs(traps)).toEqual({ en: 30, roman: 18, ur: 12 });
  });

  it('onboard: 100 scripts = 40 EN / 30 UR / 30 Roman, with gold slots', () => {
    const cases = onboardDataset();
    expect(cases).toHaveLength(100);
    expect(cases.filter((c) => c.language === 'en')).toHaveLength(40);
    expect(cases.filter((c) => c.language === 'ur')).toHaveLength(30);
    expect(cases.filter((c) => c.language === 'ur-Latn')).toHaveLength(30);
    for (const c of cases) {
      expect(c.user_turns_script).toHaveLength(6);
      expect(Object.keys(c.gold_slots).length).toBeGreaterThanOrEqual(10);
    }
  });

  it('smoke: 30 mixed; generation is seed-deterministic', () => {
    expect(smokeDataset()).toHaveLength(30);
    expect(datasetCounts()).toMatchObject({ builder: 120, changeValid: 120, changeTraps: 60, onboard: 100, smoke: 30 });
    expect(builderDataset('seed-a')).toEqual(builderDataset('seed-a'));
    expect(builderDataset('seed-a')).not.toEqual(builderDataset('seed-b'));
    expect(changeDataset()).toEqual(changeDataset());
  });
});

describe('metrics', () => {
  it('set F1, percentile, language detection, semantic checks', () => {
    expect(setF1(['finance', 'sales'], ['finance', 'sales'])).toBe(1);
    expect(setF1(['finance'], ['finance', 'sales'])).toBeCloseTo(2 / 3);
    expect(setF1([], ['finance'])).toBe(0);
    expect(percentile([1, 2, 3, 4, 100], 50)).toBe(3);
    expect(percentile([], 95)).toBeNull();
    expect(detectLanguage('How many people work with you?')).toBe('en');
    expect(detectLanguage('Aap ke paas kitne log kaam karte hain?')).toBe('ur-Latn');
    expect(detectLanguage('آپ کے پاس کتنے لوگ کام کرتے ہیں؟')).toBe('ur');
    const spec = { entities: [{ key: 'product', fields: [{ key: 'brand', type: 'text' }] }], reports: ['x'] };
    expect(checkPasses(spec, { path: '/entities/product/fields/brand/type', equals: 'text' })).toBe(true);
    expect(checkPasses(spec, { path: '/reports', contains: 'x' })).toBe(true);
    expect(checkPasses(spec, { path: '/entities/product/fields/nope', exists: false })).toBe(true);
  });
});

describe('runner', () => {
  it('missing agents are reported and fail cases, never faked', async () => {
    const report = await runEval('builder', { limit: 3, adapters: {} });
    // Injected empty adapters: builder is resolved dynamically in this
    // environment only if the agents stream has landed; either way the
    // report must be honest about what ran.
    expect(report.header.condition).toContain('NOT a model eval');
    expect(report.suites.builder?.cases).toBe(3);
    if (report.missing.some((m) => m.what.includes('builder agent'))) {
      expect(report.suites.builder?.passed).toBe(0);
      expect(report.overall.pass).toBe(false);
    }
  });

  it('injected builder adapter is scored (F1/settings/schema/latency)', async () => {
    const report = await runEval('builder', {
      limit: 5,
      adapters: {
        builder: async () => ({ modules: [{ key: 'finance', reason: 'Books for this business.' }] }),
        normalizePlan: (p: any) => p,
      },
    });
    const s = report.suites.builder!;
    expect(s.cases).toBe(5);
    expect(s.metrics.moduleF1).toBeGreaterThan(0);
    expect(s.metrics.moduleF1).toBeLessThan(1);
    expect(s.latency.calls).toBe(5);
    expect(s.latency.p50Ms).not.toBeNull();
    expect(report.missing.some((m) => m.what.includes('builder agent'))).toBe(false);
  });
});

describe('supplement (agent-authored, pending human review)', () => {
  it('counts: >=60 builder, >=60 change (traps + contrastive safe), >=40 onboard', () => {
    const b = supplementBuilderDataset();
    const c = supplementChangeDataset();
    const o = supplementOnboardDataset();
    expect(b.length).toBeGreaterThanOrEqual(60);
    expect(c.length).toBeGreaterThanOrEqual(60);
    expect(o.length).toBeGreaterThanOrEqual(40);
    expect(c.filter((x) => x.expect === 'reject').length).toBeGreaterThanOrEqual(20);
    expect(c.filter((x) => x.category.startsWith('contrastive_safe')).length)
      .toBeGreaterThanOrEqual(8);
    expect(supplementCounts()).toMatchObject({
      supplementBuilder: b.length, supplementOnboard: o.length,
    });
    // Every supplement case is labelled, none masquerades as hand-written.
    for (const x of [...b, ...c, ...o]) {
      expect(x.provenance).toBe(SUPPLEMENT_PROVENANCE);
      expect(x.id.startsWith('supp-')).toBe(true);
    }
    const ids = [...b, ...c, ...o].map((x) => x.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('builder gold is dependency-closed, settings sit on gold modules, text present', () => {
    for (const c of supplementBuilderDataset()) {
      expect(closureOf(c.gold_modules)).toEqual(c.gold_modules);
      expect(c.description && c.description.length).toBeGreaterThan(40);
      for (const mod of Object.keys(c.gold_settings)) {
        expect(c.gold_modules).toContain(mod);
      }
    }
  });

  it('change apply cases carry checks; traps carry none; onboard gold slots present', () => {
    for (const c of supplementChangeDataset()) {
      if (c.expect === 'apply') expect(c.checks.length).toBeGreaterThan(0);
      else expect(c.checks).toHaveLength(0);
      expect(c.request.length).toBeGreaterThan(30);
    }
    for (const c of supplementOnboardDataset()) {
      expect(c.user_turns_script.length).toBeGreaterThanOrEqual(3);
      expect(Object.keys(c.gold_slots).length).toBeGreaterThanOrEqual(10);
    }
  });

  it('runner includes supplement only when asked; frozen counts unchanged', async () => {
    const adapters = {
      builder: async () => ({ modules: [{ key: 'finance', reason: 'Books.' }] }),
      normalizePlan: (p: any) => p,
    };
    const frozen = await runEval('builder', { adapters });
    expect(frozen.suites.builder?.cases).toBe(120);
    expect(frozen.header.supplementIncluded).toBe(false);
    expect(frozen.header.provenance).toContain('template-generated');
    const withSupp = await runEval('builder', { adapters, includeSupplement: true });
    expect(withSupp.suites.builder?.cases).toBe(120 + supplementBuilderDataset().length);
    expect(withSupp.header.supplementIncluded).toBe(true);
    expect(withSupp.header.provenance).toContain('pending human review');
  });
});
