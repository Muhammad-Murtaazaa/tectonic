// ModulePlan normalizer (docs/04 §2, docs/06 §3): never trust the model's
// list. Unknown keys are dropped, the dependency closure is added with
// reason "Needed by X", settings pass through after light validation.

export const MODULE_CATALOGUE = [
  'finance', 'sales', 'inventory', 'purchasing', 'pos',
  'people', 'manufacturing', 'projects', 'service',
] as const;
export type ModuleKey = (typeof MODULE_CATALOGUE)[number];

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

export interface PlanModule { key: ModuleKey; reason: string; settings: Record<string, any> }
export interface ModulePlan {
  modules: PlanModule[];
  questions: string[];
  notes?: string;
  dropped: string[];
  warnings: string[];
}

const isPlainObject = (x: any) => !!x && typeof x === 'object' && !Array.isArray(x);

/** Light settings validation: plain object of JSON values, no prototype keys. */
function cleanSettings(raw: any, key: string, warnings: string[]): Record<string, any> {
  if (raw === undefined || raw === null) return {};
  if (!isPlainObject(raw)) {
    warnings.push(`Settings for ${key} were not an object and were dropped.`);
    return {};
  }
  // Depth-capped: cyclic or absurdly deep settings truncate instead of
  // overflowing the stack (model/API JSON should never nest this far).
  const clean = (v: any, depth = 0): any => {
    if (depth > 16) return undefined;
    if (Array.isArray(v)) return v.map((x) => clean(x, depth + 1)).filter((x) => x !== undefined);
    if (isPlainObject(v)) {
      const o: Record<string, any> = {};
      for (const [k, val] of Object.entries(v)) {
        if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
        const c = clean(val, depth + 1);
        if (c !== undefined) o[k] = c;
      }
      return o;
    }
    if (typeof v === 'number' && !Number.isFinite(v)) return undefined;
    if (['string', 'number', 'boolean'].includes(typeof v) || v === null) return v;
    return undefined; // functions, symbols, undefined
  };
  return clean(raw);
}

export function normalizePlan(input: any): ModulePlan {
  const warnings: string[] = [];
  const dropped: string[] = [];
  const rawModules: any[] = Array.isArray(input) ? input
    : Array.isArray(input?.modules) ? input.modules : [];

  const modules: PlanModule[] = [];
  const present = new Set<string>();
  for (const m of rawModules) {
    const key = typeof m === 'string' ? m : m?.key;
    if (!MODULE_CATALOGUE.includes(key)) {
      if (key !== undefined) dropped.push(String(key));
      continue;
    }
    if (present.has(key)) continue; // first mention wins
    present.add(key);
    const reason = typeof m?.reason === 'string' && m.reason.trim()
      ? m.reason.trim().slice(0, 200) : `You need ${key}.`;
    modules.push({ key, reason, settings: cleanSettings(m?.settings, key, warnings) });
  }

  // Dependency closure, BFS over the graph in the order modules were chosen.
  const queue = modules.map((m) => m.key);
  for (let i = 0; i < queue.length; i++) {
    for (const dep of MODULE_DEPENDENCIES[queue[i]]) {
      if (present.has(dep)) continue;
      present.add(dep);
      modules.push({ key: dep, reason: `Needed by ${queue[i]}`, settings: {} });
      queue.push(dep);
    }
  }

  const questions = (Array.isArray(input?.questions) ? input.questions : [])
    .filter((q: any) => typeof q === 'string' && q.trim()).slice(0, 3);
  const notes = typeof input?.notes === 'string' ? input.notes.slice(0, 400) : undefined;
  return { modules, questions, ...(notes ? { notes } : {}), dropped, warnings };
}

/** True when every dependency of every listed module is also listed. */
export function closureHolds(keys: string[]): boolean {
  const set = new Set(keys);
  return keys.every((k) => k in MODULE_DEPENDENCIES
    && MODULE_DEPENDENCIES[k as ModuleKey].every((d) => set.has(d)));
}

export const plan = { normalize: normalizePlan, catalogue: MODULE_CATALOGUE, dependencies: MODULE_DEPENDENCIES, closureHolds };
