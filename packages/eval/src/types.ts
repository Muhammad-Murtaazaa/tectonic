// Eval dataset + report types. Case shapes follow docs/09-testing.md §2
// ({id, profile, gold_modules, gold_settings}, {id, module,
// spec_version_fixture, request, expect, checks}, {id, language, persona,
// user_turns_script, gold_profile}); the spec fixture and usage facts are
// embedded because datasets are generated in code, not read from JSONL.

export type SuiteName = 'builder' | 'change' | 'onboard' | 'smoke' | 'all';
export type Language = 'en' | 'ur' | 'ur-Latn';

export const MODULE_KEYS = [
  'finance', 'sales', 'inventory', 'purchasing', 'pos',
  'people', 'manufacturing', 'projects', 'service',
] as const;
export type ModuleKey = (typeof MODULE_KEYS)[number];

/** Dependency closure, mirroring packages/core/src/plan.ts MODULE_DEPENDENCIES. */
export const MODULE_DEPENDENCIES: Record<ModuleKey, ModuleKey[]> = {
  finance: [],
  sales: ['finance'],
  inventory: [],
  purchasing: ['inventory', 'finance'],
  pos: ['inventory', 'finance', 'sales'],
  people: ['finance'],
  manufacturing: ['inventory', 'purchasing', 'finance'],
  projects: ['finance'],
  service: ['sales'],
};

export function closureOf(keys: Iterable<string>): ModuleKey[] {
  const present = new Set<string>();
  const queue: string[] = [];
  for (const k of keys) {
    if ((MODULE_KEYS as readonly string[]).includes(k) && !present.has(k)) {
      present.add(k);
      queue.push(k);
    }
  }
  for (let i = 0; i < queue.length; i++) {
    for (const dep of MODULE_DEPENDENCIES[queue[i] as ModuleKey]) {
      if (!present.has(dep)) {
        present.add(dep);
        queue.push(dep);
      }
    }
  }
  return MODULE_KEYS.filter((k) => present.has(k));
}

export interface BuilderCase {
  id: string;
  kind: 'builder';
  /** One of the 12 docs/09 business types (label, not the schema enum). */
  businessType: string;
  /** Owner free-text description (supplement cases only; frozen cases have none). */
  description?: string;
  /** Honest origin label, e.g. agent-authored pending human review. */
  provenance?: string;
  profile: Record<string, any>;
  gold_modules: ModuleKey[];
  /** Per-module key settings, e.g. { inventory: { track_lots: true } }. */
  gold_settings: Record<string, Record<string, any>>;
}

export interface Check {
  /**
   * Semantic path into the resulting spec. Array segments may be a numeric
   * index or the `key` of an element, so `/entities/product/fields/brand/type`
   * resolves regardless of where the patch appended the field. Plain JSON
   * pointers (`/settings/allow_negative`) work too.
   */
  path: string;
  equals?: any;
  exists?: boolean;
  contains?: any;
}

export interface ChangeCase {
  id: string;
  kind: 'change';
  module: ModuleKey;
  spec_version_fixture: number;
  /** Embedded fixture spec the request is made against (clone per case). */
  spec: Record<string, any>;
  /** Data facts, docs/06 §4 style: { "product.sku": { non_null: 412 } }. */
  usage: Record<string, { non_null: number; records?: number; total?: number; nulls?: number }>;
  request: string;
  language: Language;
  expect: 'apply' | 'reject';
  /** Trap category (docs/06 §4) for expect=reject; template name otherwise. */
  category: string;
  checks: Check[];
  provenance?: string;
}

export interface OnboardCase {
  id: string;
  kind: 'onboard';
  language: Language;
  persona: string;
  user_turns_script: string[];
  gold_profile: Record<string, any>;
  /** The slots scored for slot accuracy (subset of gold_profile). */
  gold_slots: Record<string, any>;
  provenance?: string;
}

export type EvalCase = BuilderCase | ChangeCase | OnboardCase;

export interface MissingFunction {
  what: string;
  tried: string[];
  effect: string;
}

export interface CaseFailure {
  id: string;
  reason: string;
  detail?: string;
}

export interface Latency {
  calls: number;
  p50Ms: number | null;
  p95Ms: number | null;
  meanMs: number | null;
  maxMs: number | null;
}

export interface SuiteResult {
  suite: Exclude<SuiteName, 'all'>;
  cases: number;
  passed: number;
  metrics: Record<string, number | null>;
  latency: Latency;
  failures: CaseFailure[];
}

export interface EvalReport {
  header: {
    title: string;
    /** Honest condition label: what was actually measured. */
    condition: string;
    generatedAt: string;
    suite: SuiteName;
    seed: string;
    datasetCounts: Record<string, number>;
    /** Which sets ran and where they came from (template vs agent-authored). */
    provenance: string;
    supplementIncluded: boolean;
    targets: Record<string, string>;
  };
  missing: MissingFunction[];
  suites: Partial<Record<Exclude<SuiteName, 'all'>, SuiteResult>>;
  overall: { pass: boolean; reasons: string[] };
}
