import { audit } from '../audit';
import { err } from '../errors';
import { can } from '../permissions';
import type { Store } from '../store';
import type { Ctx } from '../types';
import { assertValid, reqString } from '../validate';

/**
 * Workspace services behind the enterprise UI: saved list views, the activity
 * timeline on a record, the approvals inbox and bulk payment reminders.
 * Every mutation writes an audit row (golden rule 6).
 */

export function member(ctx: Ctx) {
  if (!ctx?.tenantId || !ctx?.userId || ctx.userId === 'guest') throw err('UNAUTHENTICATED', 'Sign in first');
}

/* ---------------- saved views (per member, per list) ---------------- */

const LIST_KEY = /^[a-z0-9][a-z0-9._:/-]{0,80}$/i;
function viewsList(store: Store, ctx: Ctx, input: any) {
  member(ctx);
  const list = reqString(input?.list, 'list', 'List');
  return store.all('savedViews', ctx.tenantId)
    .filter((v: any) => v.list === list && v.userId === ctx.userId)
    .sort((a: any, b: any) => String(a.name).localeCompare(String(b.name)))
    .map((v: any) => ({ id: v.id, name: v.name, state: v.state }));
}
function viewsSave(store: Store, ctx: Ctx, input: any) {
  member(ctx);
  const list = reqString(input?.list, 'list', 'List');
  assertValid(LIST_KEY.test(list), 'That list name is not valid', { list: 'Not a valid list' });
  const name = reqString(input?.name, 'name', 'View name').trim().slice(0, 60);
  const state = input?.state && typeof input.state === 'object' ? input.state : {};
  assertValid(JSON.stringify(state).length <= 4000, 'That view is too large to save', { state: 'Too large' });
  const existing = store.all('savedViews', ctx.tenantId).find((v: any) => v.list === list && v.userId === ctx.userId && v.name.toLowerCase() === name.toLowerCase());
  if (existing) {
    const before = { ...existing };
    const after = store.update('savedViews', existing.id, ctx.tenantId, { state });
    audit(store, ctx, 'views.update', 'savedView', existing.id, before, after);
    return { id: after.id, name: after.name, state: after.state };
  }
  assertValid(store.all('savedViews', ctx.tenantId).filter((v: any) => v.userId === ctx.userId).length < 100, 'You have 100 saved views already. Delete one first.', {});
  const v = store.insert('savedViews', { tenantId: ctx.tenantId, userId: ctx.userId, list, name, state });
  audit(store, ctx, 'views.create', 'savedView', v.id, null, v);
  return { id: v.id, name: v.name, state: v.state };
}
function viewsDelete(store: Store, ctx: Ctx, input: any) {
  member(ctx);
  const v: any = store.must('savedViews', reqString(input?.id, 'id', 'View'), ctx.tenantId, 'View');
  if (v.userId !== ctx.userId) throw err('FORBIDDEN', 'That view belongs to someone else.');
  store.remove('savedViews', v.id, ctx.tenantId);
  audit(store, ctx, 'views.delete', 'savedView', v.id, v, null);
  return { deleted: v.id };
}

/* ---------------- activity timeline for one record ---------------- */

const SKIP = new Set(['updatedAt', 'createdAt', 'custom', 'tenantId', 'id', 'lines']);
const show = (v: any) => (v === null || v === undefined || v === '' ? '—' : typeof v === 'object' ? JSON.stringify(v).slice(0, 80) : String(v).slice(0, 80));
/** Top-level field changes between two audit snapshots, in words a person can read. */
export function diffFields(before: any, after: any): { field: string; from: string; to: string }[] {
  if (!before || !after || typeof before !== 'object' || typeof after !== 'object') return [];
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((k) => !SKIP.has(k));
  return keys
    .filter((k) => JSON.stringify(before[k]) !== JSON.stringify(after[k]))
    .slice(0, 8)
    .map((k) => ({ field: k, from: show(before[k]), to: show(after[k]) }));
}
/** Which module a record's history belongs to, so a member sees only what their role can open. */
const MODULE_OF: Record<string, string> = {
  customer: 'sales', invoice: 'sales', quote: 'sales', salesOrder: 'sales', delivery: 'sales', creditNote: 'sales', payment: 'sales', deal: 'sales',
  product: 'inventory', stockMove: 'inventory', transfer: 'inventory', stockCount: 'inventory', warehouse: 'inventory',
  purchaseOrder: 'purchasing', requisition: 'purchasing', supplier: 'purchasing', bill: 'purchasing', rfq: 'purchasing', goodsReceipt: 'purchasing',
  journalEntry: 'finance', account: 'finance', period: 'finance',
};
export const moduleOf = (entity: string) => MODULE_OF[entity] || (entity.includes('.') ? entity.split('.')[0] : 'settings');
function forRecord(store: Store, ctx: Ctx, input: any) {
  member(ctx);
  const id = reqString(input?.id, 'id', 'Record');
  const rows = store.all('auditLog', ctx.tenantId)
    .filter((a: any) => a.entityId === id && (can(ctx, moduleOf(String(a.entity)), 'view') || can(ctx, 'settings.audit', 'view')))
    .sort((a: any, b: any) => String(b.at || b.createdAt).localeCompare(String(a.at || a.createdAt)))
    .slice(0, 100);
  return rows.map((a: any) => ({
    id: a.id, at: a.at || a.createdAt, action: a.action, entity: a.entity,
    actorType: a.actorType, actorName: a.actorName || (a.actorType === 'agent' ? 'Tectonic Agent' : a.actorType === 'system' ? 'System' : 'Someone'),
    approvedBy: a.approvedBy || null,
    kind: !a.before ? 'created' : !a.after ? 'deleted' : 'changed',
    changes: diffFields(a.before, a.after),
  }));
}

/* ---------------- approvals inbox ---------------- */

type Item = {
  kind: 'agent' | 'journal' | 'po' | 'requisition'; id: string; title: string; subtitle: string;
  amountMinor?: number; createdAt: string; by?: string; href: string;
  approve: { action: string; input: any }; reject?: { action: string; input: any };
};
function inbox(store: Store, ctx: Ctx, input: any) {
  member(ctx);
  const slug = String(input?.slug || store.get('tenants', ctx.tenantId)?.slug || '');
  const userName = (id: string) => (id ? store.all('users').find((u: any) => u.id === id)?.name || '' : '');
  const items: Item[] = [];
  const owner = ctx.roleKey === 'owner' || ctx.actorType === 'system';
  if (owner || ctx.roleKey === 'manager') {
    for (const a of store.all('actionCards', ctx.tenantId).filter((x: any) => x.status === 'pending'))
      items.push({ kind: 'agent', id: a.id, title: a.title, subtitle: a.summary || 'Drafted by the agent', createdAt: a.createdAt, by: 'Tectonic Agent',
        href: `/${slug}`, approve: { action: 'agent.approveAction', input: { actionCardId: a.id } }, reject: { action: 'agent.rejectAction', input: { actionCardId: a.id } } });
  }
  if (owner || can(ctx, 'finance.journal', 'approve')) {
    for (const j of store.all('journalEntries', ctx.tenantId).filter((x: any) => x.status === 'pending_approval'))
      items.push({ kind: 'journal', id: j.id, title: `Journal ${j.number || ''}`.trim(), subtitle: j.memo || j.description || 'Journal entry waiting for approval',
        amountMinor: j.totalMinor ?? j.totalDebitMinor, createdAt: j.submittedAt || j.createdAt, by: userName(j.submittedBy || j.createdBy),
        href: `/${slug}/finance/journals?entry=${j.id}`, approve: { action: 'finance.approveJournal', input: { id: j.id } } });
  }
  if (owner || can(ctx, 'purchasing.po', 'approve') || can(ctx, 'purchasing', 'approve')) {
    const supplier = (id: string) => store.get('suppliers', id, ctx.tenantId)?.name || 'Supplier';
    for (const p of store.all('purchaseOrders', ctx.tenantId).filter((x: any) => x.status === 'pending_approval'))
      items.push({ kind: 'po', id: p.id, title: `Purchase order ${p.number}`, subtitle: supplier(p.supplierId), amountMinor: p.totalMinor,
        createdAt: p.createdAt, by: userName(p.createdBy), href: `/${slug}/purchasing/orders/${p.id}`,
        approve: { action: 'purchasing.approvePo', input: { id: p.id } }, reject: { action: 'purchasing.rejectPo', input: { id: p.id } } });
  }
  if (owner || can(ctx, 'purchasing.requisition', 'approve')) {
    for (const r of store.all('requisitions', ctx.tenantId).filter((x: any) => x.status === 'pending_approval'))
      items.push({ kind: 'requisition', id: r.id, title: `Requisition ${r.number}`, subtitle: r.notes || r.reason || `${(r.lines || []).length} line${(r.lines || []).length === 1 ? '' : 's'} · ${r.source === 'reorder' ? 'from the reorder list' : 'raised by staff'}`,
        amountMinor: r.estimatedTotalMinor ?? r.totalMinor, createdAt: r.createdAt, by: r.requestedBy || userName(r.requestedById || r.createdBy), href: `/${slug}/purchasing/requisitions`,
        approve: { action: 'purchasing.approveRequisition', input: { id: r.id } }, reject: { action: 'purchasing.rejectRequisition', input: { id: r.id } } });
  }
  items.sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
  return { total: items.length, items };
}

/* ---------------- bulk payment reminders ---------------- */

function queueReminders(store: Store, ctx: Ctx, input: any) {
  member(ctx);
  if (!can(ctx, 'sales', 'create') && ctx.roleKey !== 'owner') throw err('FORBIDDEN', "You don't have access to Sales. Ask the owner for access.");
  const ids: string[] = Array.isArray(input?.invoiceIds) ? input.invoiceIds.map(String).slice(0, 200) : [];
  assertValid(ids.length > 0, 'Pick at least one invoice', { invoiceIds: 'Pick at least one invoice' });
  const queued: string[] = []; const skipped: { id: string; reason: string }[] = [];
  for (const id of ids) {
    const inv: any = store.get('invoices', id, ctx.tenantId);
    if (!inv) { skipped.push({ id, reason: 'not found' }); continue; }
    const balance = (inv.totalMinor || 0) - (inv.paidMinor || 0) - (inv.creditedMinor || 0);
    if (['draft', 'void', 'cancelled'].includes(String(inv.status)) || balance <= 0) { skipped.push({ id, reason: 'nothing owed' }); continue; }
    const customer: any = store.get('customers', inv.customerId, ctx.tenantId);
    const note = store.insert('notifications', {
      tenantId: ctx.tenantId, type: 'invoice_reminder', channel: 'whatsapp', customerId: inv.customerId || null, invoiceId: inv.id,
      title: `Reminder: ${inv.number}`, message: `Payment reminder for ${inv.number}${customer ? ` to ${customer.name}` : ''}.`,
      status: 'queued', createdBy: ctx.userId,
    });
    audit(store, ctx, 'sales.queueReminder', 'invoice', inv.id, null, { notificationId: note.id });
    queued.push(inv.number || inv.id);
  }
  return { queued: queued.length, numbers: queued, skipped };
}

export const actions: Record<string, (store: any, ctx: Ctx, input: any) => any> = {
  'views.list': viewsList,
  'views.save': viewsSave,
  'views.delete': viewsDelete,
  'audit.forRecord': forRecord,
  'approvals.inbox': inbox,
  'sales.queueReminders': queueReminders,
};
