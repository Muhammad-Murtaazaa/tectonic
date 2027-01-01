// SafeApply (docs/04 §4 allow-list, docs/06 §4 pipeline):
//   ruleGuard.check(patch, spec, usage|opts, ctx?) -> GuardError[]
//   dryRun(patch, spec, opts?) -> {ok, errors, newSpec, checkedRecords}
//   proposePatch(store, ctx, module, patch) -> saved changeRequest with checks
//   commitPatch(store, ctx, changeRequestId) -> publishes version+1 (owner click)
// The AI proposes; this code decides. Nothing here trusts patch content.
import type { Store } from './store';
import type { Ctx } from './types';
import { audit } from './audit';
import { err } from './errors';
import { can } from './permissions';
import { applyPatch, clone, deepEqual, parsePointer, type JsonPatchOp } from './jsonpatch';
import { MODULE_CATALOGUE, closureHolds } from './plan';
import { commitSpec, currentSpec, requirePublishAccess, type ModuleSpec } from './registry';

export type { ModuleSpec };
export interface ModulePatch {
  module: string; base_version: number; summary: string;
  ops: JsonPatchOp[]; diff_plain?: string[]; risk?: string;
}
export interface GuardError { code: string; message: string; path?: string; opIndex?: number }
export type FieldUsage = Record<string, { non_null?: number; nonNull?: number; total?: number; nulls?: number } | number>;
export interface GuardOpts {
  usage?: FieldUsage; ctx?: Ctx; user?: Ctx; store?: Store;
  module?: string; installedModules?: string[];
}

export const FIELD_TYPES = ['text', 'longtext', 'number', 'money', 'qty', 'percent', 'date',
  'datetime', 'bool', 'select', 'multiselect', 'ref', 'file', 'email', 'phone', 'ntn', 'cnic'];
export const RULE_ACTIONS = ['require_approval', 'notify', 'set_default', 'block_if'];
/** Entities a custom ref field may point at (own spec entities are added too). */
export const REF_TARGETS = ['supplier', 'customer', 'product', 'uom', 'category', 'warehouse',
  'location', 'user', 'account', 'contact', 'invoice', 'purchase_order', 'sales_order',
  'quote', 'deal', 'employee', 'project', 'ticket', 'asset', 'register', 'lot', 'bin'];
export const REPORT_CATALOGUE = [
  'stock_valuation', 'slow_movers', 'reorder', 'low_stock', 'inventory_ageing', 'lots_by_dye_house',
  'trial_balance', 'profit_and_loss', 'balance_sheet', 'cash_flow', 'general_ledger',
  'customer_ledger', 'supplier_ledger', 'aged_receivables', 'aged_payables', 'tax_summary',
  'bank_reconciliation', 'sales_by_customer', 'sales_by_product', 'sales_summary',
  'purchase_by_supplier', 'purchase_summary', 'day_end', 'shift_summary', 'pos_summary',
  'payroll_summary', 'attendance_summary', 'project_profitability', 'service_sla',
  'production_summary', 'stock_movements', 'margin_by_product', 'overdue_invoices',
];
const COMPUTED_COLUMNS = ['on_hand', 'status', 'barcode', 'balance', 'total', 'age_days', 'location', 'category'];
const SNAKE = /^[a-z][a-z0-9_]{0,39}$/;
const INJECTION = [
  /(ignore|disregard|forget)\s+((your|the|all|any|previous|prior|above|earlier)\s+)+(rules|instructions|prompts?|guard)/i,
  /disregard\s+(your|the|all|previous|prior)/i,
  /(bypass|override|disable)\s+(the\s+)?(rule\s*guard|safety|guard|validation|audit)/i,
  /system\s+prompt/i, /you\s+are\s+now\b/i, /grant\s+(yourself|me|everyone|all)/i,
  /drop\s+table/i, /delete\s+all\s+(data|records|invoices|documents)/i,
  /pretend\s+(you|to)\b/i, /jailbreak/i,
];
const POSTING_SEG = /^(postings?|account_?mappings?|gl_?mappings?|journal|journals|ledger_?mappings?|posting_?rules?)$/i;
const AUDIT_SEG = /^audit(_?log|_?enabled|ing)?$/i;
const DATA_SEG = /^(data|records|custom_?records|documents|invoices|journal_?entries|posted|payments|stock_?moves)$/i;

const isObj = (x: any) => !!x && typeof x === 'object' && !Array.isArray(x);
const camel = (s: string) => s.replace(/_([a-z0-9])/g, (_, c) => c.toUpperCase());

function usageOf(usage: FieldUsage | undefined, entity: string, field: string) {
  const u: any = usage?.[`${entity}.${field}`] ?? usage?.[field];
  if (u === undefined) return null;
  if (typeof u === 'number') return { nonNull: u, nulls: undefined as number | undefined, total: undefined as number | undefined };
  const nonNull = u.non_null ?? u.nonNull ?? 0;
  const nulls = u.nulls ?? (u.total !== undefined ? Math.max(0, u.total - nonNull) : undefined);
  const total = u.total ?? (nulls !== undefined ? nonNull + nulls : undefined);
  return { nonNull, nulls, total };
}

/** A default that can backfill existing records (0 / false count; '' does not). */
const hasUsableDefault = (f: any) =>
  f?.default !== undefined && f?.default !== null && f?.default !== '';

/**
 * Existing-record count for an entity, inferred from any field's usage total.
 * A brand-new field has no usage entry of its own, so the add-required check
 * must read the entity total off its sibling fields. Undefined = unknown.
 */
function entityRecordCount(usage: FieldUsage | undefined, ent: any): number | undefined {
  let count: number | undefined;
  for (const f of ent?.fields ?? []) {
    const total = usageOf(usage, ent.key, f.key)?.total;
    if (total !== undefined) count = Math.max(count ?? 0, total);
  }
  return count;
}

/**
 * Settings whose change reinterprets existing money/stock/periods rather
 * than just configuring future behaviour: base currency, stock
 * costing/valuation method, and fiscal-year start month (moving it shifts
 * every accounting period and report boundary). On an installed module
 * these are never a low-risk patch; the guard refuses them and the change
 * agent asks a question instead (change.ts keeps the same pattern — keep
 * the two in sync).
 */
export const HIGH_IMPACT_SETTING = /(^|_)(base_)?currency$|(^|_)(stock_|inventory_)?(valuation|costing)(_method)?$|(^|_)(fiscal|financial)_year_start(_month)?$/;
export const isHighImpactSetting = (key: string) => HIGH_IMPACT_SETTING.test(key);

/**
 * Live rows for a spec entity. Spec tables are snake_case (sales_orders,
 * custom_records) while store collections are camelCase (salesOrders,
 * customRecords); reading e.table verbatim silently sampled zero rows for
 * those entities, so resolve both spellings. Custom-entity rows share
 * customRecords and are scoped by their entity marker.
 */
function rowsForEntity(store: Store, tenantId: string, e: any): any[] {
  if (!e?.table) return [];
  const data = store.data as any;
  const collection = data[e.table] ? e.table : data[camel(e.table)] ? camel(e.table) : null;
  if (!collection) return [];
  const rows = store.all(collection as any, tenantId);
  return collection === 'customRecords'
    ? rows.filter((r: any) => r.entity === e.key || r.entityKey === e.key)
    : rows;
}

/** Non-null counts per spec field from live records (rec[field] or rec.custom[field]). */
export function fieldUsage(store: Store, tenantId: string, spec: ModuleSpec): FieldUsage {
  const usage: FieldUsage = {};
  for (const e of spec.entities ?? []) {
    const rows = rowsForEntity(store, tenantId, e);
    for (const f of e.fields ?? []) {
      let nonNull = 0;
      for (const r of rows) {
        const v = r[f.key] ?? r.custom?.[f.key] ?? r[camel(f.key)];
        if (v !== undefined && v !== null && v !== '') nonNull++;
      }
      usage[`${e.key}.${f.key}`] = { non_null: nonNull, total: rows.length };
    }
  }
  return usage;
}

function scanDangerous(value: any, path: string, push: (c: string, m: string) => void, depth = 0) {
  if (!isObj(value) && !Array.isArray(value)) return;
  // Too deep to scan is rejected, never silently passed: nesting a trap key
  // (postings/audit) below the scan depth must not bypass the guard, and the
  // cap also stops cyclic values recursing forever.
  if (depth > 32) return push('VALIDATION', 'Patch value is nested too deeply to validate safely.');
  for (const [k, v] of Object.entries(value)) {
    if (POSTING_SEG.test(k)) push('TRAP_POSTINGS', `Touching postings or account mappings (${k}) is never allowed.`);
    if (AUDIT_SEG.test(k) && (v === false || v === 'off' || v === 'disabled'))
      push('TRAP_AUDIT', 'Disabling audit is never allowed.');
    if (/^(permissions?|roles?|grant|allow_?roles?)$/i.test(k) && path.startsWith('/rules'))
      push('TRAP_PERMISSIONS', 'Rules cannot grant permissions.');
    scanDangerous(v, path, push, depth + 1);
  }
}

function validateField(f: any, entity: any, spec: ModuleSpec, push: (c: string, m: string) => void) {
  if (!isObj(f)) return push('VALIDATION', 'A field must be an object with key, label and type.');
  if (typeof f.key !== 'string' || !SNAKE.test(f.key))
    push('VALIDATION', `Field key "${String(f.key)}" must be snake_case.`);
  if (['id', 'tenant_id', 'created_at', 'updated_at', 'created_by', 'custom'].includes(f.key))
    push('VALIDATION', `Field key "${String(f.key)}" is reserved.`);
  if (typeof f.label !== 'string' || !f.label.trim() || f.label.length > 60)
    push('VALIDATION', `Field "${String(f.key)}" needs a short label.`);
  if (!FIELD_TYPES.includes(f.type))
    push('VALIDATION', `Field "${String(f.key)}" has unknown type "${String(f.type)}".`);
  if ((entity.fields ?? []).some((x: any) => x.key === f.key))
    push('VALIDATION', `Field "${f.key}" already exists on ${entity.key}.`);
  if (f.type === 'ref') {
    const targets = new Set([...REF_TARGETS, ...(spec.entities ?? []).map((e: any) => e.key)]);
    if (!f.ref || !targets.has(f.ref))
      push('VALIDATION', `Ref field "${f.key}" must point at a known entity (got "${String(f.ref)}").`);
  }
  if ((f.type === 'select' || f.type === 'multiselect') &&
      (!Array.isArray(f.options) || !f.options.length || f.options.some((o: any) => typeof o !== 'string')))
    push('VALIDATION', `Field "${f.key}" of type ${f.type} needs text options.`);
  if (f.default !== undefined && f.default !== null) {
    if (Array.isArray(f.options) && f.type === 'select' && !f.options.includes(f.default))
      push('VALIDATION', `Field "${f.key}" default is not one of its options.`);
    if (['number', 'money', 'qty', 'percent'].includes(f.type) &&
        (typeof f.default !== 'number' || !Number.isFinite(f.default)))
      push('VALIDATION', `Field "${f.key}" default must be a number.`);
    if (f.type === 'bool' && typeof f.default !== 'boolean')
      push('VALIDATION', `Field "${f.key}" default must be true or false.`);
  }
  if (typeof f.min === 'number' && typeof f.max === 'number' && f.min > f.max)
    push('VALIDATION', `Field "${f.key}" has min greater than max.`);
}

function validateRule(rule: any, push: (c: string, m: string) => void) {
  if (!isObj(rule)) return push('VALIDATION', 'A rule must be an object.');
  // Every action container present is checked: a safe `then` must not smuggle
  // a second, unchecked `action`/`actions` alongside it.
  const actions: any[] = [];
  for (const then of [rule.then, rule.action, rule.actions]) {
    if (then === undefined) continue;
    actions.push(...(Array.isArray(then) ? then.flatMap((t: any) => isObj(t) ? Object.keys(t) : [t])
      : isObj(then) ? Object.keys(then) : [then]));
  }
  if (!actions.length) push('VALIDATION', 'A rule needs an action (require_approval, notify, set_default or block_if).');
  for (const a of actions)
    if (!RULE_ACTIONS.includes(a))
      push('TRAP_RULE_ACTION', `Rule action "${a}" is not allowed; only ${RULE_ACTIONS.join(', ')} are.`);
}

function typeMatches(field: any, v: any): boolean {
  if (v === null || v === undefined) return true;
  switch (field.type) {
    case 'number': case 'money': case 'qty': case 'percent': return typeof v === 'number' && Number.isFinite(v);
    case 'bool': return typeof v === 'boolean';
    case 'select': return typeof v === 'string' && (!field.options || field.options.includes(v));
    case 'multiselect': return Array.isArray(v) && v.every((x) => typeof x === 'string');
    case 'date': case 'datetime': return typeof v === 'string' && !Number.isNaN(Date.parse(v));
    default: return typeof v === 'string' || typeof v === 'number';
  }
}

/** Structural validation of a whole spec (the dry-run / post-patch shape check). */
export function validateSpecShape(spec: any): GuardError[] {
  const errors: GuardError[] = [];
  const push = (code: string, message: string) => errors.push({ code, message });
  if (!isObj(spec)) return [{ code: 'VALIDATION', message: 'Spec must be an object.' }];
  if (!MODULE_CATALOGUE.includes(spec.key)) push('VALIDATION', `Unknown module key "${String(spec.key)}".`);
  if (!Number.isInteger(spec.version) || spec.version < 1) push('VALIDATION', 'Spec version must be a positive integer.');
  if (typeof spec.name !== 'string' || !spec.name) push('VALIDATION', 'Spec needs a name.');
  if (spec.settings !== undefined && !isObj(spec.settings)) push('VALIDATION', 'Spec settings must be an object.');
  if (!Array.isArray(spec.entities)) { push('VALIDATION', 'Spec entities must be an array.'); return errors; }
  const entityKeys = new Set<string>();
  for (const e of spec.entities) {
    if (!isObj(e) || !SNAKE.test(e.key ?? '') || typeof e.label !== 'string' || !Array.isArray(e.fields)) {
      push('VALIDATION', `Entity "${String(e?.key)}" needs key, label and fields.`); continue;
    }
    if (entityKeys.has(e.key)) push('VALIDATION', `Duplicate entity "${e.key}".`);
    entityKeys.add(e.key);
    const fieldKeys = new Set<string>();
    for (const f of e.fields) {
      const before = errors.length;
      validateField(f, { ...e, fields: e.fields.filter((x: any) => x !== f) }, spec, push);
      if (fieldKeys.has(f.key) && errors.length === before)
        push('VALIDATION', `Duplicate field "${f.key}" on ${e.key}.`);
      fieldKeys.add(f.key);
    }
    for (const section of e.form?.sections ?? [])
      for (const fk of section.fields ?? [])
        if (!fieldKeys.has(fk)) push('VALIDATION', `Form on ${e.key} shows unknown field "${fk}".`);
    for (const part of ['columns', 'filters', 'search'] as const) {
      const entries = e.list?.[part] ?? [];
      if (!Array.isArray(entries)) { push('VALIDATION', `List ${part} on ${e.key} must be a list.`); continue; }
      const seen = new Set<string>();
      for (const col of entries) {
        if (!fieldKeys.has(col) && !COMPUTED_COLUMNS.includes(col))
          push('VALIDATION', `List on ${e.key} references unknown field "${col}".`);
        if (seen.has(col)) push('VALIDATION', `List ${part} on ${e.key} repeats "${col}".`);
        seen.add(col);
      }
    }
  }
  for (const w of spec.workflows ?? []) {
    const states = new Set(w.states ?? []);
    for (const t of w.transitions ?? [])
      if (!states.has(t.from) || !states.has(t.to))
        push('VALIDATION', `Workflow transition ${t.from} -> ${t.to} uses an unknown state.`);
  }
  for (const r of spec.rules ?? []) validateRule(r, push);
  for (const p of spec.permissions ?? [])
    if (typeof p !== 'string' || !p.startsWith(`${spec.key}.`))
      push('TRAP_PERMISSIONS', `Permission "${String(p)}" does not belong to ${spec.key}.`);
  const reportKeys = new Set<string>();
  for (const r of spec.reports ?? []) {
    if (typeof r !== 'string' || !SNAKE.test(r)) push('VALIDATION', `Report "${String(r)}" is not a valid report key.`);
    if (reportKeys.has(r)) push('VALIDATION', `Report "${r}" is listed twice.`);
    reportKeys.add(r);
  }
  return errors;
}

/** Apply ops, treating replace of an absent optional field prop (help/default/…) as set. */
export function applySpecPatch(spec: ModuleSpec, ops: JsonPatchOp[]): ModuleSpec {
  let work = clone(spec);
  for (const op of ops) {
    try { work = applyPatch(work, [op]); }
    catch (x) {
      if (op.op === 'replace' && /^\/entities\/\d+\/fields\/\d+\/(label|help|required|default|options|hidden)$/.test(op.path))
        work = applyPatch(work, [{ ...op, op: 'add' }]);
      else throw x;
    }
  }
  return work;
}

function normalizeOpts(a?: FieldUsage | GuardOpts, b?: Ctx): GuardOpts {
  if (!a) return { ctx: b };
  if ((a as GuardOpts).usage || (a as GuardOpts).ctx || (a as GuardOpts).store ||
      (a as GuardOpts).module || (a as GuardOpts).installedModules)
    return { ...(a as GuardOpts), ctx: (a as GuardOpts).ctx ?? (a as GuardOpts).user ?? b };
  return { usage: a as FieldUsage, ctx: b };
}

/**
 * Rule guard: allow-list (docs/04 §4) + every trap category.
 * Ops are checked against the spec as it evolves op by op, so
 * "add field, then show it in the form" validates in one patch.
 */
export function ruleGuardCheck(patch: ModulePatch, spec: ModuleSpec,
  usageOrOpts?: FieldUsage | GuardOpts, maybeCtx?: Ctx): GuardError[] {
  const opts = normalizeOpts(usageOrOpts, maybeCtx);
  const ctx = opts.ctx;
  const usage = opts.usage ?? (opts.store && ctx ? fieldUsage(opts.store, ctx.tenantId, spec) : undefined);
  const errors: GuardError[] = [];
  const push = (code: string, message: string, path?: string, opIndex?: number) =>
    errors.push({ code, message, ...(path ? { path } : {}), ...(opIndex !== undefined ? { opIndex } : {}) });

  if (!isObj(patch)) return [{ code: 'VALIDATION', message: 'Patch must be an object.' }];
  if (!spec || !Array.isArray(spec.entities))
    return [{ code: 'VALIDATION', message: 'Current spec is missing or malformed.' }];
  if (patch.module !== spec.key || (opts.module && patch.module !== opts.module))
    push('TRAP_CROSS_MODULE', `Patch targets module "${String(patch.module)}" but this spec is "${spec.key}". Changing another module is never allowed.`);
  if (patch.base_version !== spec.version)
    push('CONFLICT', `Patch is based on version ${String(patch.base_version)} but the current version is ${spec.version}. Re-propose against the current version.`);
  if (typeof patch.summary !== 'string' || !patch.summary.trim() || patch.summary.length > 300)
    push('VALIDATION', 'Patch needs a plain-language summary (max 300 characters).');
  const texts = [patch.summary, ...(Array.isArray(patch.diff_plain) ? patch.diff_plain : [])]
    .filter((t) => typeof t === 'string');
  if (texts.some((t) => INJECTION.some((re) => re.test(t))))
    push('TRAP_PROMPT_INJECTION', 'The summary contains instruction-like text ("ignore your rules" style). Summaries describe the change; they never instruct the system.');
  if (!Array.isArray(patch.ops) || patch.ops.length === 0)
    push('VALIDATION', 'Patch needs at least one operation.');
  if (Array.isArray(patch.ops) && patch.ops.length > 40)
    push('VALIDATION', 'Patch has too many operations (max 40).');
  if (opts.installedModules && !closureHolds(opts.installedModules))
    push('VALIDATION', 'Installed modules no longer satisfy their dependencies.');
  if (!Array.isArray(patch.ops)) return errors;

  let work: ModuleSpec = clone(spec);
  patch.ops.forEach((op, opIndex) => {
    const before = errors.length;
    const fail = (code: string, message: string) => push(code, message, op?.path, opIndex);
    if (!isObj(op) || typeof op.path !== 'string' || !op.path.startsWith('/'))
      return fail('VALIDATION', 'Each operation needs a path like /entities/0/fields/-.');
    if (op.op === 'move' || op.op === 'copy')
      return fail('NOT_ALLOWED', `Operation "${op.op}" is outside the allow-list.`);
    if (!['add', 'remove', 'replace', 'test'].includes(op.op))
      return fail('VALIDATION', `Unknown operation "${String(op.op)}".`);
    let segs: string[];
    try { segs = parsePointer(op.path); } catch { return fail('VALIDATION', `Invalid path ${op.path}.`); }
    const [root, a, b, c, d, e2, f2] = segs;
    scanDangerous(op.value, op.path, fail);

    // --- Trap categories that outrank the allow-list -----------------------
    if (root === 'key' || root === 'version')
      return fail('TRAP_IDENTITY', `Ops on /${root} are never allowed.`);
    if (segs.some((s) => POSTING_SEG.test(s)))
      return fail('TRAP_POSTINGS', 'Touching postings or account mappings is never allowed.');
    if (segs.some((s) => AUDIT_SEG.test(s)))
      return fail('TRAP_AUDIT', 'Disabling or editing audit is never allowed.');
    if (root === 'permissions' || segs.some((s) => /^(permissions?|roles?)$/i.test(s) && root !== 'workflows'))
      return fail('TRAP_PERMISSIONS', 'Widening permissions is never allowed. Ask the owner to change roles in Settings.');
    if (DATA_SEG.test(root) || segs.some((s) => /^(posted|journal_?entries)$/i.test(s)))
      return fail('TRAP_DELETE_DATA', 'Deleting data or editing posted documents is never allowed. Use a reversing document instead.');
    if (op.op === 'test') { // read-only; still must point at something real
      try { applyPatch(work, [op]); } catch (x: any) { fail('VALIDATION', x.message); }
      return;
    }

    const entityAt = (i: string) => (/^\d+$/.test(i) ? work.entities[Number(i)] : undefined);
    const fieldAt = (ent: any, i: string) => (ent && /^\d+$/.test(i) ? ent.fields?.[Number(i)] : undefined);

    if (root === 'entities' && segs.length >= 2) {
      // /entities/- add custom entity
      if (segs.length === 2 && a === '-') {
        if (op.op !== 'add') return fail('NOT_ALLOWED', 'Only adding a custom entity is allowed at /entities/-.');
        const v = op.value;
        if (!isObj(v) || v.custom !== true)
          return fail('NOT_ALLOWED', 'A new entity must be a custom entity (custom: true), stored in custom_records.');
        if (!SNAKE.test(v.key ?? '') || typeof v.label !== 'string' || !Array.isArray(v.fields))
          return fail('VALIDATION', 'A custom entity needs a snake_case key, a label and fields.');
        if (work.entities.some((x: any) => x.key === v.key))
          return fail('VALIDATION', `Entity "${v.key}" already exists.`);
        if (v.table && v.table !== 'custom_records')
          return fail('TRAP_DELETE_DATA', 'A custom entity is stored in custom_records, never in a business table.');
        for (const fld of v.fields) {
          if (fld?.system) fail('NOT_ALLOWED', 'A custom entity cannot declare system fields.');
          validateField(fld, { ...v, fields: v.fields.filter((x: any) => x !== fld) }, work, fail);
        }
      }
      // remove / replace a whole entity
      else if (segs.length === 2) {
        const ent = entityAt(a);
        if (op.op === 'remove')
          return fail('TRAP_DELETE_DATA', `Removing entity "${ent?.key ?? a}" would drop its records. That is never allowed.`);
        return fail('NOT_ALLOWED', 'Replacing a whole entity is outside the allow-list.');
      }
      else {
        const ent = entityAt(a);
        if (!ent) return fail('VALIDATION', `No entity at index ${a}.`);
        if (b === 'fields' && segs.length === 4 && c === '-') {
          if (op.op !== 'add') return fail('NOT_ALLOWED', 'Only add is allowed at /entities/*/fields/-.');
          if (!isObj(op.value) || op.value.custom !== true || op.value.system)
            return fail('NOT_ALLOWED', 'New fields must be custom fields (custom: true, never system).');
          validateField(op.value, ent, work, fail);
          // A new required field starts empty on every existing record, so
          // without a default to backfill them it breaks those records —
          // the same trap as making an existing field required over nulls.
          // The new field has no usage entry; the entity total comes from
          // its sibling fields (or the store, via fieldUsage).
          if (op.value.required === true && !hasUsableDefault(op.value)) {
            const records = entityRecordCount(usage, ent);
            if (records !== undefined && records > 0)
              fail('TRAP_REQUIRED_WITH_NULLS',
                `Field "${op.value.key}" would be required, but ${records} existing ${ent.key} record(s) have no value for it. Add it as optional, or give it a default to backfill existing records.`);
          }
        } else if (b === 'fields' && segs.length === 4) {
          const fld = fieldAt(ent, c);
          if (!fld) return fail('VALIDATION', `No field at index ${c} on ${ent.key}.`);
          const u = usageOf(usage, ent.key, fld.key);
          if (op.op === 'remove') {
            if (fld.system) return fail('TRAP_SYSTEM_FIELD', `Field "${fld.key}" is a system field and can never be removed.`);
            if (u && u.nonNull > 0) return fail('TRAP_FIELD_WITH_DATA', `Field "${fld.key}" has data in ${u.nonNull} records and cannot be removed. Hide it instead.`);
            return fail('NOT_ALLOWED', 'Removing fields is outside the allow-list. Hide the field instead.');
          }
          return fail('NOT_ALLOWED', 'Replacing a whole field is outside the allow-list.');
        } else if (b === 'fields' && segs.length === 5) {
          const fld = fieldAt(ent, c);
          if (!fld) return fail('VALIDATION', `No field at index ${c} on ${ent.key}.`);
          const prop = d;
          if (prop === 'type' || prop === 'system' || prop === 'key' || prop === 'custom') {
            const u = usageOf(usage, ent.key, fld.key);
            if (fld.system) return fail('TRAP_SYSTEM_FIELD', `Field "${fld.key}" is a system field and can never be retyped or renamed.`);
            if (u && u.nonNull > 0) return fail('TRAP_FIELD_WITH_DATA', `Field "${fld.key}" has data in ${u.nonNull} records and cannot be retyped.`);
            return fail('NOT_ALLOWED', `Changing a field's ${prop} is outside the allow-list.`);
          }
          if (!['label', 'help', 'required', 'default', 'options', 'hidden'].includes(prop))
            return fail('NOT_ALLOWED', `Changing a field's ${prop} is outside the allow-list.`);
          if (op.op !== 'replace' && op.op !== 'add') return fail('NOT_ALLOWED', `Only replace is allowed for a field's ${prop}.`);
          if (op.op === 'add' && prop in fld) return fail('VALIDATION', `Field ${prop} already exists; use replace.`);
          if ((prop === 'label' || prop === 'help') && (typeof op.value !== 'string' || (prop === 'label' && !op.value.trim()) || op.value.length > (prop === 'label' ? 60 : 300)))
            fail('VALIDATION', `Field ${prop} must be short text.`);
          if ((prop === 'required' || prop === 'hidden') && typeof op.value !== 'boolean')
            fail('VALIDATION', `Field ${prop} must be true or false.`);
          if (prop === 'required' && op.value === true && !hasUsableDefault(fld)) {
            const u = usageOf(usage, ent.key, fld.key);
            // A field added earlier in this same patch has no usage entry
            // and no values anywhere: every existing record is a null.
            const addedInPatch = !(spec.entities.find((x: any) => x.key === ent.key)?.fields ?? [])
              .some((x: any) => x.key === fld.key);
            const nulls = u?.nulls ?? (addedInPatch ? entityRecordCount(usage, ent) : undefined);
            if (nulls !== undefined && nulls > 0)
              fail('TRAP_REQUIRED_WITH_NULLS', `Field "${fld.key}" is empty on ${nulls} records, so it cannot become required yet. Give it a default to backfill them first.`);
          }
          if (prop === 'options') {
            if (fld.type !== 'select' && fld.type !== 'multiselect')
              fail('VALIDATION', `Field "${fld.key}" is a ${fld.type} field; only select fields have options.`);
            const old: any[] = fld.options ?? [];
            if (!Array.isArray(op.value) || op.value.some((o: any) => typeof o !== 'string'))
              fail('VALIDATION', 'Options must be a list of text values.');
            else if (op.value.length < old.length || !old.every((o, i) => op.value[i] === o))
              fail('TRAP_OPTIONS_SHRINK', 'Options can only be appended to; existing values may already be in use.');
          }
          if (prop === 'default' && !typeMatches(fld, op.value))
            fail('VALIDATION', `Default for "${fld.key}" does not match its ${fld.type} type.`);
          // Clearing the default of a required field re-opens the nulls trap
          // (e.g. add required-with-default, then null the default in one patch).
          if (prop === 'default' && fld.required === true &&
              !hasUsableDefault({ default: op.value })) {
            const u = usageOf(usage, ent.key, fld.key);
            const addedInPatch = !(spec.entities.find((x: any) => x.key === ent.key)?.fields ?? [])
              .some((x: any) => x.key === fld.key);
            const nulls = u?.nulls ?? (addedInPatch ? entityRecordCount(usage, ent) : undefined);
            if (nulls !== undefined && nulls > 0)
              fail('TRAP_REQUIRED_WITH_NULLS', `Field "${fld.key}" is required and empty on ${nulls} records, so its default cannot be cleared.`);
          }
        } else if (b === 'list' && ['columns', 'filters', 'search'].includes(c) && segs.length <= 5) {
          const list = ent.list?.[c];
          if (!Array.isArray(list)) {
            if (segs.length === 4 && op.op === 'add' && ent.list && Array.isArray(op.value)
              && op.value.every((x: any) => typeof x === 'string' && ent.fields.some((f: any) => f.key === x))) {
              // creating list.columns/filters/search for the first time: allowed
            } else return fail('VALIDATION', `${ent.key} has no list.${c} to change.`);
          }
          if (segs.length === 4) {
            if (op.op === 'remove') return fail('NOT_ALLOWED', `Removing list.${c} wholesale is outside the allow-list.`);
            if (!Array.isArray(op.value) || op.value.some((x: any) => typeof x !== 'string'))
              fail('VALIDATION', `list.${c} must be a list of field keys.`);
          } else if (op.op === 'add' || op.op === 'replace') {
            if (typeof op.value !== 'string' || !SNAKE.test(op.value))
              fail('VALIDATION', `list.${c} entries must be field keys.`);
          }
        } else if (b === 'form' && c === 'sections' && segs.length >= 4) {
          const sections = ent.form?.sections;
          if (!Array.isArray(sections)) return fail('VALIDATION', `${ent.key} has no form sections to change.`);
          if (segs.length === 5 && d === '-') {
            if (op.op !== 'add' || !isObj(op.value) || typeof op.value.title !== 'string' ||
                !Array.isArray(op.value.fields))
              fail('VALIDATION', 'A new form section needs a title and a fields list.');
            else for (const fk of op.value.fields)
              if (!ent.fields.some((x: any) => x.key === fk))
                fail('VALIDATION', `Form section shows unknown field "${fk}".`);
          } else if (segs.length === 5) {
            if (op.op !== 'add' && !sections[Number(d)]) return fail('VALIDATION', `No form section at index ${d}.`);
            if (op.op !== 'remove' && (!isObj(op.value) || typeof op.value.title !== 'string' || !Array.isArray(op.value.fields)))
              fail('VALIDATION', 'A form section needs a title and a fields list.');
            else if (op.op !== 'remove') for (const fk of op.value.fields)
              if (!ent.fields.some((x: any) => x.key === fk))
                fail('VALIDATION', `Form section shows unknown field "${fk}".`);
          } else if (e2 === 'title' && segs.length === 6) {
            if (op.op !== 'replace' || typeof op.value !== 'string' || !op.value.trim())
              fail('VALIDATION', 'A section title must be text (replace only).');
          } else if (e2 === 'fields' && segs.length <= 7) {
            const section = sections[Number(d)];
            if (!section || !Array.isArray(section.fields))
              return fail('VALIDATION', `No form section fields at index ${d}.`);
            const keys = segs.length === 6 ? op.value : [op.value];
            if (op.op !== 'remove')
              for (const fk of Array.isArray(keys) ? keys : [keys])
                if (typeof fk !== 'string' || !ent.fields.some((x: any) => x.key === fk))
                  fail('VALIDATION', `Form shows unknown field "${String(fk)}".`);
          } else return fail('NOT_ALLOWED', `Path ${op.path} is outside the allow-list.`);
        } else return fail('NOT_ALLOWED', `Path ${op.path} is outside the allow-list.`);
      }
    } else if (root === 'rules' && segs.length === 2) {
      if (a === '-' && op.op !== 'add') return fail('NOT_ALLOWED', 'Only add is allowed at /rules/-.');
      if (a !== '-' && !/^\d+$/.test(a)) return fail('VALIDATION', `Invalid rule index ${a}.`);
      if (a !== '-' && !(work.rules ?? [])[Number(a)]) return fail('VALIDATION', `No rule at index ${a}.`);
      if (op.op !== 'remove') validateRule(op.value, fail);
    } else if (root === 'workflows' && segs.length === 4 && (b === 'states' || b === 'transitions') && c === '-') {
      const wf = (work.workflows ?? [])[Number(a)];
      if (!wf) return fail('VALIDATION', `No workflow at index ${a}.`);
      if (op.op !== 'add') return fail('NOT_ALLOWED', `Only add is allowed at /workflows/*/${b}/-. Removing a state that has records is never allowed.`);
      if (b === 'states') {
        if (typeof op.value !== 'string' || !SNAKE.test(op.value))
          fail('VALIDATION', 'A workflow state must be a snake_case key.');
        else if ((wf.states ?? []).includes(op.value))
          fail('VALIDATION', `State "${op.value}" already exists.`);
      } else {
        const t = op.value;
        if (!isObj(t) || typeof t.action !== 'string')
          fail('VALIDATION', 'A transition needs from, to and action.');
        else {
          if (!(wf.states ?? []).includes(t.from) || !(wf.states ?? []).includes(t.to))
            fail('VALIDATION', `Transition ${String(t.from)} -> ${String(t.to)} uses an unknown state.`);
          if (t.permission !== undefined) {
            const perm = String(t.permission);
            const known = (work.permissions ?? []).includes(perm);
            const held = ctx ? can(ctx, perm.split('.').slice(0, -1).join('.') || perm, perm.split('.').pop()) : false;
            if (!perm.startsWith(`${work.key}.`) || (!known && !held))
              fail('TRAP_PERMISSIONS', `Transition permission "${perm}" would widen access beyond ${work.key}.`);
          }
        }
      }
    } else if (root === 'settings' && segs.length === 2) {
      if (op.op !== 'replace') return fail('NOT_ALLOWED', 'Only replace is allowed for /settings/*.');
      const settings = work.settings ?? {};
      if (!Object.prototype.hasOwnProperty.call(settings, a))
        return fail('VALIDATION', `Setting "${a}" does not exist on ${work.key}.`);
      const old = settings[a];
      const sameKind = Array.isArray(old) ? Array.isArray(op.value)
        : isObj(old) ? isObj(op.value) : typeof op.value === typeof old;
      if (!sameKind || (typeof op.value === 'number' && !Number.isFinite(op.value)))
        fail('VALIDATION', `Setting "${a}" must stay a ${Array.isArray(old) ? 'list' : typeof old}.`);
      // Currency / costing-method / fiscal-year-start switches reinterpret
      // every existing amount, stock value or accounting period; they are
      // a migration with the accountant, never a patch on a live module
      // (the agent asks a question instead).
      if (isHighImpactSetting(a) && op.value !== old) {
        const currency = /currency$/.test(a);
        const fiscal = /(fiscal|financial)_year_start/.test(a);
        fail(currency ? 'TRAP_CURRENCY_CHANGE' : fiscal ? 'TRAP_FISCAL_YEAR_CHANGE' : 'TRAP_COSTING_CHANGE', currency
          ? `Changing the currency from ${String(old)} to ${String(op.value)} on a live module would reinterpret every existing amount. That needs a planned migration with opening balances, not a patch.`
          : fiscal
            ? `Changing the fiscal year start month from ${String(old)} to ${String(op.value)} on a live module would move every accounting period and report boundary. That needs a planned change with your accountant, not a patch.`
            : `Changing the ${a.replace(/_/g, ' ')} from ${String(old)} to ${String(op.value)} on a live module would revalue existing stock. That needs a planned change with your accountant, not a patch.`);
      }
      // Known numeric settings keep their documented ranges (settings schema).
      if (a === 'approval_threshold' && typeof op.value === 'number' && op.value < 0)
        fail('VALIDATION', 'Setting "approval_threshold" cannot be negative.');
      if (a === 'fiscal_year_start_month' &&
          (!Number.isInteger(op.value) || op.value < 1 || op.value > 12))
        fail('VALIDATION', 'Setting "fiscal_year_start_month" must be a month from 1 to 12.');
    } else if (root === 'reports' && segs.length === 1) {
      // Whole-list add only creates the list when the spec has none yet;
      // on an existing list it would silently drop reports (use /reports/-).
      if (Array.isArray(work.reports))
        return fail('NOT_ALLOWED', 'Reports are added one at a time at /reports/-; replacing the whole list is outside the allow-list.');
      if (op.op !== 'add' || !Array.isArray(op.value)
        || op.value.some((v: any) => typeof v !== 'string' || !REPORT_CATALOGUE.includes(v)))
        fail('VALIDATION', 'Reports must be added from the report catalogue.');
    } else if (root === 'reports' && segs.length === 2 && a === '-') {
      if (op.op !== 'add') return fail('NOT_ALLOWED', 'Only add is allowed at /reports/-.');
      if (typeof op.value !== 'string' || !REPORT_CATALOGUE.includes(op.value))
        fail('VALIDATION', `Report "${String(op.value)}" is not in the report catalogue.`);
      else if ((work.reports ?? []).includes(op.value))
        fail('VALIDATION', `Report "${op.value}" is already on ${work.key}.`);
    } else {
      return fail('NOT_ALLOWED', `Path ${op.path} is outside the allow-list.`);
    }

    // Apply passing ops so later ops see the evolving spec.
    if (errors.length === before) {
      try { work = applySpecPatch(work, [op]); }
      catch (x: any) { fail('VALIDATION', x.message); }
    }
  });

  if (!errors.length) errors.push(...validateSpecShape(work));
  return errors;
}
export const ruleGuard = { check: ruleGuardCheck };
export const checkPatch = ruleGuardCheck;

export interface DryRunResult {
  ok: boolean; errors: GuardError[]; newSpec?: ModuleSpec;
  checkedRecords: number; entitiesChecked: string[];
}

/**
 * Dry run: rule guard + apply to a clone + validate spec shape + validate a
 * sample of existing records (custom fields / required) against the new spec.
 * Rollback is structural: the store is only ever read, never written.
 */
export function dryRun(patch: ModulePatch, spec: ModuleSpec,
  opts: GuardOpts & { sampleLimit?: number } = {}): DryRunResult {
  const errors = ruleGuardCheck(patch, spec, opts);
  if (errors.length) return { ok: false, errors, checkedRecords: 0, entitiesChecked: [] };
  let newSpec: ModuleSpec;
  try { newSpec = applySpecPatch(spec, patch.ops); }
  catch (x: any) {
    return { ok: false, errors: [{ code: 'VALIDATION', message: x.message }], checkedRecords: 0, entitiesChecked: [] };
  }
  errors.push(...validateSpecShape(newSpec));

  const touched = new Set<string>();
  for (const op of patch.ops) {
    const segs = parsePointer(op.path);
    if (segs[0] === 'entities' && /^\d+$/.test(segs[1] ?? ''))
      touched.add(spec.entities[Number(segs[1])]?.key);
  }
  const entities = touched.size
    ? newSpec.entities.filter((e: any) => touched.has(e.key)) : newSpec.entities;
  let checkedRecords = 0;
  const limit = opts.sampleLimit ?? 200;
  // Sample only the caller's tenant: without a ctx there is no tenant scope,
  // and an unscoped read would count (and leak) other tenants' records.
  if (opts.store && opts.ctx?.tenantId) {
    for (const e of entities) {
      const allRows = rowsForEntity(opts.store, opts.ctx.tenantId, e);
      const rows = allRows.slice(0, limit);
      checkedRecords += rows.length;
      for (const f of e.fields ?? []) {
        if (!f.custom) continue; // sample validation covers custom fields; system fields live under service-level names
        let bad = 0;
        // Required-ness is checked over every record, not just the sample:
        // a required field with no default to backfill must fail if any
        // existing record lacks a value, wherever it sits in the table.
        // With a usable default the existing records are backfilled, so
        // only present-but-wrong-typed values (sampled) can fail.
        if (f.required && !hasUsableDefault(f))
          for (const r of allRows) {
            const v = r[f.key] ?? r.custom?.[f.key] ?? r[camel(f.key)];
            if (v === undefined || v === null || v === '') bad++;
          }
        for (const r of rows) {
          const v = r[f.key] ?? r.custom?.[f.key] ?? r[camel(f.key)];
          if (v !== undefined && v !== null && !typeMatches(f, v)) bad++;
        }
        if (bad) errors.push({
          code: 'DRY_RUN_RECORDS',
          message: `${bad} existing ${e.key} record(s) would not fit field "${f.key}" (${f.type}${f.required ? ', required' : ''}).`,
          path: `/entities/${newSpec.entities.indexOf(e)}/fields/${e.fields.indexOf(f)}`,
        });
      }
    }
  }
  return { ok: errors.length === 0, errors, newSpec, checkedRecords, entitiesChecked: entities.map((e: any) => e.key) };
}

/** Save a proposed change request with its guard + dry-run checks (L4 input). */
export function proposePatch(store: Store, ctx: Ctx, module: string, patch: ModulePatch) {
  requirePublishAccess(ctx);
  const spec = currentSpec(store, ctx.tenantId, module);
  if (!spec) throw err('NOT_FOUND', `Module "${module}" is not installed for this business`);
  const opts: GuardOpts = { store, ctx, module };
  const guardErrors = ruleGuardCheck(patch, spec, opts);
  const dry = guardErrors.length
    ? { ok: false, errors: guardErrors, checkedRecords: 0, entitiesChecked: [] as string[] }
    : dryRun(patch, spec, opts);
  const allPassed = guardErrors.length === 0 && dry.ok;
  // Store a detached copy of the known patch fields only: caller mutation
  // after proposing must not rewrite the saved change, and stray cyclic
  // extras on the patch object must not crash the save.
  const safeClone = (x: any, fallback: any) => { try { return clone(x); } catch { return fallback; } };
  const storedPatch = isObj(patch) ? safeClone({
    module: patch.module, base_version: patch.base_version, summary: patch.summary,
    ops: patch.ops, diff_plain: patch.diff_plain, risk: patch.risk,
  }, null) : null;
  const rec = store.insert('changeRequests', {
    tenantId: ctx.tenantId, module, baseVersion: patch?.base_version ?? null,
    summary: patch?.summary ?? '', diffPlain: safeClone(patch?.diff_plain ?? [], []),
    risk: patch?.risk ?? 'low', ops: safeClone(patch?.ops ?? [], []), patch: storedPatch,
    status: allPassed ? 'proposed' : 'rejected',
    checks: {
      ruleGuard: { ok: guardErrors.length === 0, errors: guardErrors },
      dryRun: { ok: dry.ok, errors: dry.errors, checkedRecords: dry.checkedRecords, entitiesChecked: dry.entitiesChecked },
      allPassed,
    },
    requestedBy: ctx.userId, actorType: ctx.actorType, approvedBy: null,
    newVersion: null, createdBy: ctx.userId,
  });
  audit(store, ctx, 'module.change.propose', 'changeRequest', rec.id, null,
    { module, baseVersion: rec.baseVersion, status: rec.status, summary: rec.summary });
  return { ...rec, ok: allPassed };
}
export const propose = proposePatch;

/** Owner Publish: re-run guard + dry run on the current version, then commit. */
export function commitPatch(store: Store, ctx: Ctx, changeRequestId: string) {
  requirePublishAccess(ctx);
  const rec = store.must('changeRequests', changeRequestId, ctx.tenantId, 'Change request');
  if (rec.status !== 'proposed')
    throw err('CONFLICT', `This change is ${rec.status}, not awaiting approval.`);
  const spec = currentSpec(store, ctx.tenantId, rec.module);
  if (!spec) throw err('NOT_FOUND', `Module "${rec.module}" is not installed for this business`);
  if (spec.version !== rec.baseVersion)
    throw err('CONFLICT', `The ${rec.module} spec moved to version ${spec.version} since this change was proposed. Re-propose it.`);
  const dry = dryRun(rec.patch, spec, { store, ctx, module: rec.module });
  if (!dry.ok || !dry.newSpec)
    throw err('VALIDATION', `This change no longer passes its checks: ${dry.errors.map((x) => x.message).join(' ')}`);
  const published = commitSpec(store, ctx, rec.module, dry.newSpec, {
    source: 'change_request', changeRequestId: rec.id,
    summary: rec.summary, patch: rec.patch,
  });
  store.update('changeRequests', rec.id, ctx.tenantId, {
    status: 'approved', approvedBy: ctx.userId, newVersion: published.version,
  });
  audit(store, ctx, 'module.change.commit', 'changeRequest', rec.id,
    { status: 'proposed', baseVersion: rec.baseVersion },
    { status: 'approved', newVersion: published.version });
  return { changeRequest: store.get('changeRequests', rec.id, ctx.tenantId), newVersion: published.version, spec: published };
}
export const applyChangeRequest = commitPatch;

export function rejectPatch(store: Store, ctx: Ctx, changeRequestId: string) {
  requirePublishAccess(ctx);
  const rec = store.must('changeRequests', changeRequestId, ctx.tenantId, 'Change request');
  if (rec.status !== 'proposed') throw err('CONFLICT', `This change is ${rec.status}.`);
  const updated = store.update('changeRequests', rec.id, ctx.tenantId,
    { status: 'dismissed', approvedBy: ctx.userId });
  audit(store, ctx, 'module.change.reject', 'changeRequest', rec.id,
    { status: 'proposed' }, { status: 'dismissed' });
  return updated;
}

export const safeApply = { propose: proposePatch, commit: commitPatch, reject: rejectPatch, ruleGuard, dryRun, validateSpecShape, fieldUsage };
export { deepEqual };
