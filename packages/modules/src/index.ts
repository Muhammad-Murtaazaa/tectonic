// Module library loader (docs/04 §2-3): the nine tested modules as data.
// Specs live in packages/modules/<key>/spec.json and validate against
// schemas/module-spec.schema.json. The catalogue carries the dependency
// graph core uses for plan closure; reasons are the default plain-language
// line shown when a module is recommended or pulled in as a dependency.

import financeSpec from '../finance/spec.json';
import salesSpec from '../sales/spec.json';
import inventorySpec from '../inventory/spec.json';
import purchasingSpec from '../purchasing/spec.json';
import posSpec from '../pos/spec.json';
import peopleSpec from '../people/spec.json';
import manufacturingSpec from '../manufacturing/spec.json';
import projectsSpec from '../projects/spec.json';
import serviceSpec from '../service/spec.json';

export * from './charts';

export type ModuleKey =
  | 'finance' | 'sales' | 'inventory' | 'purchasing' | 'pos'
  | 'people' | 'manufacturing' | 'projects' | 'service';

export interface FieldSpec {
  key: string; label: string; type: string;
  ref?: string; options?: string[]; unit?: string;
  required?: boolean; unique?: boolean; system?: boolean; custom?: boolean;
  mono?: boolean; hidden?: boolean; added_in?: number;
  default?: unknown; min?: number; max?: number; pattern?: string; help?: string;
}
export interface EntitySpec {
  key: string; label: string; plural?: string; table?: string;
  id_prefix?: string | null; custom?: boolean;
  fields: FieldSpec[];
  list?: { columns?: string[]; filters?: string[]; search?: string[] };
  form?: { sections?: { title: string; fields: string[] }[] };
}
export interface WorkflowSpec {
  entity: string; states: string[];
  transitions?: { from: string; to: string; action: string; permission?: string; guards?: string[] }[];
}
export interface RuleSpec {
  key: string; entity: string;
  when: { field: string; op: string; value: unknown };
  then: { require_approval?: string; notify?: string; set_default?: Record<string, unknown>; block_if?: string };
}
export interface ModuleSpec {
  key: ModuleKey; version: number; library_version?: string;
  name: string; icon?: string; settings?: Record<string, unknown>;
  entities: EntitySpec[]; workflows?: WorkflowSpec[]; rules?: RuleSpec[];
  permissions?: string[]; screens?: string[]; reports?: string[];
}

const asSpec = (j: unknown) => j as ModuleSpec;

export const MODULE_SPECS: Record<ModuleKey, ModuleSpec> = {
  finance: asSpec(financeSpec),
  sales: asSpec(salesSpec),
  inventory: asSpec(inventorySpec),
  purchasing: asSpec(purchasingSpec),
  pos: asSpec(posSpec),
  people: asSpec(peopleSpec),
  manufacturing: asSpec(manufacturingSpec),
  projects: asSpec(projectsSpec),
  service: asSpec(serviceSpec),
};

export function getSpec(key: string): ModuleSpec | undefined {
  return (MODULE_SPECS as Record<string, ModuleSpec>)[key];
}

/** MVP modules ship end to end; later modules (docs/01-PRD §5.2) are preview. */
export type ModuleStatus = 'core' | 'preview';

export const PREVIEW_MODULE_KEYS: ModuleKey[] = ['people', 'manufacturing', 'projects', 'service'];
export const CORE_MODULE_KEYS: ModuleKey[] = ['finance', 'sales', 'inventory', 'purchasing', 'pos'];

export function moduleStatus(key: string): ModuleStatus | undefined {
  if ((PREVIEW_MODULE_KEYS as string[]).includes(key)) return 'preview';
  if ((CORE_MODULE_KEYS as string[]).includes(key)) return 'core';
  return undefined;
}

export interface CatalogueEntry {
  key: ModuleKey;
  name: string;
  icon: string;
  /** 'preview' for the later modules (people/manufacturing/projects/service). */
  status: ModuleStatus;
  description: string;
  /** Default reason shown in a module plan (docs/04 §2). */
  reason: string;
  dependencies: ModuleKey[];
  spec: ModuleSpec;
}

/** Dependency graph from docs/04 §2 — must match core's plan closure. */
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

const META: Record<ModuleKey, { description: string; reason: string }> = {
  finance: {
    description: 'Chart of accounts, journals, periods and reports.',
    reason: 'Every sale and purchase needs to post to your books.',
  },
  sales: {
    description: 'Customers, pipeline, quotes, orders and invoices.',
    reason: 'You sell to customers, including on credit.',
  },
  inventory: {
    description: 'Products, stock levels, lots, transfers and counts.',
    reason: 'You hold stock and need counts you can trust.',
  },
  purchasing: {
    description: 'Suppliers, requisitions, RFQs, purchase orders and bills.',
    reason: 'You buy from suppliers and want approvals on big orders.',
  },
  pos: {
    description: 'Register, shifts, walk-in sales and day-end posting.',
    reason: 'Your shop sells walk-in at a counter.',
  },
  people: {
    description: 'Employees, attendance, leave, payroll and recruiting.',
    reason: 'You have staff to pay and attendance to track.',
  },
  manufacturing: {
    description: 'Work orders, bills of materials, quality and maintenance.',
    reason: 'You turn raw material into finished goods.',
  },
  projects: {
    description: 'Projects, tasks, timesheets and milestone billing.',
    reason: 'You deliver work in projects and bill by milestone.',
  },
  service: {
    description: 'Tickets, field visits, assets, SLAs and knowledge base.',
    reason: 'You support customers after the sale.',
  },
};

export const MODULE_KEYS = Object.keys(MODULE_SPECS) as ModuleKey[];

export const MODULE_CATALOGUE: CatalogueEntry[] = MODULE_KEYS.map((key) => ({
  key,
  name: MODULE_SPECS[key].name,
  icon: MODULE_SPECS[key].icon ?? 'box',
  status: moduleStatus(key)!,
  description: moduleStatus(key) === 'preview'
    ? `Preview: ${META[key].description}`
    : META[key].description,
  reason: META[key].reason,
  dependencies: MODULE_DEPENDENCIES[key],
  spec: MODULE_SPECS[key],
}));

export function getCatalogueEntry(key: string): CatalogueEntry | undefined {
  return MODULE_CATALOGUE.find((e) => e.key === key);
}

/**
 * Dependency closure (BFS, docs/04 §2): the requested modules in order,
 * then each missing dependency with reason "Needed by X".
 */
export function dependencyClosure(
  keys: string[],
): { key: ModuleKey; reason: string }[] {
  const out: { key: ModuleKey; reason: string }[] = [];
  const present = new Set<string>();
  for (const k of keys) {
    const entry = getCatalogueEntry(k);
    if (!entry || present.has(k)) continue;
    present.add(k);
    out.push({ key: entry.key, reason: entry.reason });
  }
  for (let i = 0; i < out.length; i++) {
    for (const dep of MODULE_DEPENDENCIES[out[i].key]) {
      if (present.has(dep)) continue;
      present.add(dep);
      out.push({ key: dep, reason: `Needed by ${out[i].key}` });
    }
  }
  return out;
}

export function closureHolds(keys: string[]): boolean {
  const set = new Set(keys);
  return keys.every((k) =>
    (MODULE_DEPENDENCIES[k as ModuleKey] ?? []).every((d) => set.has(d)));
}
