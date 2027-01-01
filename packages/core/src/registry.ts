// Spec registry (docs/06 §4): versioned ModuleSpecs per tenant+module in the
// moduleSpecs collection. History is never deleted; restore publishes the old
// spec as a new version and leaves business/custom data untouched.
import type { Store } from './store';
import type { Ctx } from './types';
import { audit } from './audit';
import { err } from './errors';
import { clone } from './jsonpatch';
import { can } from './permissions';
import { MODULE_CATALOGUE } from './plan';

/** Publishing/restoring a spec needs owner or settings:edit (system bypasses via can()). */
export function requirePublishAccess(ctx: Ctx) {
  if (ctx.roleKey === 'owner' || ctx.actorType === 'system' || can(ctx, 'settings', 'edit')) return;
  throw err('FORBIDDEN', 'Only the owner or an admin with Settings access can publish module changes.');
}

export type ModuleSpec = Record<string, any> & {
  key: string; version: number; name?: string; entities: any[];
  settings?: Record<string, any>; workflows?: any[]; rules?: any[];
  permissions?: string[]; reports?: string[]; screens?: string[];
};

/** A moduleSpecs record may wrap the spec ({spec:{...}}) or be the spec itself. */
export function specOf(rec: any): ModuleSpec | null {
  if (!rec) return null;
  if (rec.spec && typeof rec.spec === 'object') return rec.spec;
  if (Array.isArray(rec.entities) && rec.key) return rec;
  return null;
}
const moduleOf = (rec: any) => rec.module ?? rec.moduleKey ?? specOf(rec)?.key;
const versionOf = (rec: any) => Number(rec.version ?? specOf(rec)?.version ?? 0);

function records(store: Store, tenantId: string, module: string): any[] {
  // Stable sort: on duplicate versions the later-inserted record wins as current.
  return store.all('moduleSpecs', tenantId)
    .filter((r: any) => moduleOf(r) === module)
    .sort((a: any, b: any) => versionOf(a) - versionOf(b));
}

export function listVersions(store: Store, tenantId: string, module: string) {
  return records(store, tenantId, module).map((r: any) => ({
    id: r.id, module, version: versionOf(r),
    status: r.status ?? 'superseded', createdAt: r.createdAt,
    approvedBy: r.approvedBy ?? null, source: r.source ?? null,
    changeRequestId: r.changeRequestId ?? null,
  }));
}

export function getSpecVersion(store: Store, tenantId: string, module: string, version: number): ModuleSpec | null {
  const rec = records(store, tenantId, module).find((r: any) => versionOf(r) === Number(version));
  const spec = specOf(rec);
  return spec ? clone(spec) : null;
}

/** Current (highest-version) spec for a tenant module, or null if not installed. */
export function currentSpec(store: Store, tenantId: string, module: string): ModuleSpec | null {
  const recs = records(store, tenantId, module);
  if (!recs.length) return null;
  const spec = specOf(recs[recs.length - 1]);
  return spec ? clone(spec) : null;
}
export function currentVersion(store: Store, tenantId: string, module: string): number {
  const recs = records(store, tenantId, module);
  return recs.length ? versionOf(recs[recs.length - 1]) : 0;
}

export interface CommitMeta {
  source?: string; changeRequestId?: string; summary?: string; patch?: any;
}

/**
 * Publish `spec` as the next version of `module`. The spec's own version field
 * is overwritten with the assigned version. Returns the stored spec.
 */
export function commitSpec(store: Store, ctx: Ctx, module: string, spec: ModuleSpec, meta: CommitMeta = {}): ModuleSpec {
  requirePublishAccess(ctx);
  if (!(MODULE_CATALOGUE as readonly string[]).includes(module))
    throw err('VALIDATION', `Unknown module "${module}" cannot be committed to the registry`);
  if (!spec || typeof spec !== 'object' || !Array.isArray(spec.entities))
    throw err('VALIDATION', `Cannot commit a ${module} spec without entities`);
  if (spec.key && spec.key !== module)
    throw err('VALIDATION', `Spec key "${spec.key}" does not match module "${module}"`);
  const before = currentSpec(store, ctx.tenantId, module);
  const version = currentVersion(store, ctx.tenantId, module) + 1;
  const stored: ModuleSpec = { ...clone(spec), key: module, version };
  for (const r of records(store, ctx.tenantId, module)) r.status = 'superseded';
  const rec = store.insert('moduleSpecs', {
    tenantId: ctx.tenantId, module, version, status: 'current',
    spec: stored, source: meta.source ?? 'commit',
    changeRequestId: meta.changeRequestId ?? null,
    summary: meta.summary ?? null, patch: meta.patch ?? null,
    approvedBy: ctx.approvedBy ?? ctx.userId, createdBy: ctx.userId,
  });
  // Keep the install row pointing at the live version when one exists.
  const install = store.all('moduleInstalls', ctx.tenantId)
    .find((i: any) => (i.module ?? i.key ?? i.moduleKey) === module);
  if (install) { install.version = version; install.specVersion = version; install.updatedAt = new Date().toISOString(); }
  audit(store, ctx, 'module.spec.commit', 'moduleSpec', rec.id,
    before ? { module, version: before.version } : null,
    { module, version, source: meta.source ?? 'commit', changeRequestId: meta.changeRequestId ?? null });
  return clone(stored);
}

/**
 * Restore an old version: publishes its spec as a brand-new version.
 * Business records and custom data (customRecords, record.custom) are kept.
 */
export function restoreSpec(store: Store, ctx: Ctx, module: string, version: number): ModuleSpec {
  const old = getSpecVersion(store, ctx.tenantId, module, version);
  if (!old) throw err('NOT_FOUND', `No version ${version} of the ${module} spec`);
  const restored = commitSpec(store, ctx, module, old, {
    source: 'restore', summary: `Restored ${module} spec version ${version}`,
  });
  audit(store, ctx, 'module.spec.restore', 'moduleSpec', module,
    { module, restoredFrom: version }, { module, version: restored.version });
  return restored;
}

export const registry = {
  current: currentSpec, currentVersion, getVersion: getSpecVersion,
  list: listVersions, commit: commitSpec, restore: restoreSpec,
};
