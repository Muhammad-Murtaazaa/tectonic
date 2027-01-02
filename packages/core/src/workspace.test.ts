import { describe, expect, it } from 'vitest';
import { ACTIONS } from './actions';
import { ROLE_PERMISSIONS } from './permissions';
import { seedAll } from './seed';
import { createMemoryStore } from './store';
import { diffFields } from './services/workspace.actions';
import type { Ctx } from './types';

function demo() {
  const store = createMemoryStore();
  seedAll(store);
  const tenant: any = store.all('tenants').find((t: any) => t.slug === 'rehman');
  const ctxFor = (roleKey: string, userId = `u-${roleKey}`): Ctx => ({
    tenantId: tenant.id, userId, userName: roleKey, roleKey,
    permissions: ROLE_PERMISSIONS[roleKey] || {}, locationIds: [], actorType: 'user',
  });
  return { store, tenant, owner: ctxFor('owner'), viewer: ctxFor('viewer'), ctxFor };
}
const run = (name: string, store: any, ctx: Ctx, input: any = {}) => ACTIONS[name](store, ctx, input);

describe('saved views', () => {
  it('are private to the member, upsert by name, and are audited', () => {
    const { store, owner, ctxFor } = demo();
    run('views.save', store, owner, { list: 'sales.invoices', name: 'Overdue', state: { q: 'overdue' } });
    run('views.save', store, owner, { list: 'sales.invoices', name: 'overdue', state: { q: 'late' } });
    const mine = run('views.list', store, owner, { list: 'sales.invoices' });
    expect(mine).toHaveLength(1);
    expect(mine[0].state).toEqual({ q: 'late' });
    const other = ctxFor('manager', 'someone-else');
    expect(run('views.list', store, other, { list: 'sales.invoices' })).toHaveLength(0);
    expect(() => run('views.delete', store, other, { id: mine[0].id })).toThrow(/someone else/);
    run('views.delete', store, owner, { id: mine[0].id });
    expect(run('views.list', store, owner, { list: 'sales.invoices' })).toHaveLength(0);
    const acts = store.all('auditLog').filter((a: any) => a.entity === 'savedView').map((a: any) => a.action);
    expect(acts).toEqual(['views.create', 'views.update', 'views.delete']);
  });
  it('reject a guest', () => {
    const { store } = demo();
    expect(() => run('views.list', store, { tenantId: '', userId: 'guest', roleKey: 'viewer', permissions: {}, locationIds: [], actorType: 'user' }, { list: 'x' })).toThrow(/Sign in/);
  });
});

describe('activity timeline', () => {
  it('reads field changes from audit snapshots', () => {
    expect(diffFields({ name: 'A', phone: '1', updatedAt: 'x' }, { name: 'B', phone: '1', updatedAt: 'y' })).toEqual([{ field: 'name', from: 'A', to: 'B' }]);
    expect(diffFields(null, { a: 1 })).toEqual([]);
  });
  it('returns a record history, newest first, with what changed', () => {
    const { store, owner } = demo();
    const c: any = store.all('customers', owner.tenantId)[0];
    const oldPhone = c.phone ?? '—';
    run('sales.upsertCustomer', store, owner, { id: c.id, phone: '0300-1234567' });
    const rows = run('audit.forRecord', store, owner, { id: c.id });
    expect(rows[0].kind).toBe('changed');
    expect(rows[0].changes).toContainEqual({ field: 'phone', from: oldPhone, to: '0300-1234567' });
  });
  it('hides history from a role that cannot open the module', () => {
    const { store, owner, ctxFor } = demo();
    const c: any = store.all('customers', owner.tenantId)[0];
    run('sales.upsertCustomer', store, owner, { id: c.id, phone: '0300-7654321' });
    const noSales = { ...ctxFor('custom'), permissions: { pos: ['view'] } };
    expect(run('audit.forRecord', store, noSales, { id: c.id })).toHaveLength(0);
  });
});

describe('approvals inbox', () => {
  it('collects agent cards and purchase orders waiting for approval, and approving clears them', () => {
    const { store, owner } = demo();
    run('agent.chat', store, owner, { message: 'Draft a PO for low stock' });
    const box = run('approvals.inbox', store, owner, { slug: 'rehman' });
    const card = box.items.find((i: any) => i.kind === 'agent');
    expect(card).toBeTruthy();
    expect(card.approve.action).toBe('agent.approveAction');
    run(card.approve.action, store, owner, card.approve.input);
    expect(run('approvals.inbox', store, owner, { slug: 'rehman' }).items.some((i: any) => i.id === card.id)).toBe(false);
  });
  it('shows a viewer nothing they cannot approve', () => {
    const { store, owner, viewer } = demo();
    run('agent.chat', store, owner, { message: 'Draft a PO for low stock' });
    expect(run('approvals.inbox', store, viewer, {}).items).toHaveLength(0);
  });
});

describe('bulk reminders', () => {
  it('queues one reminder per invoice that still has money owed, skips the rest, audits each', () => {
    const { store, owner } = demo();
    const invs: any[] = store.all('invoices', owner.tenantId);
    const owed = invs.filter((i) => i.status !== 'draft' && (i.totalMinor || 0) - (i.paidMinor || 0) - (i.creditedMinor || 0) > 0).slice(0, 2);
    const paid = invs.find((i) => i.status === 'paid');
    const res = run('sales.queueReminders', store, owner, { invoiceIds: [...owed.map((i) => i.id), paid.id, 'nope'] });
    expect(res.queued).toBe(2);
    expect(res.skipped.map((s: any) => s.reason).sort()).toEqual(['not found', 'nothing owed']);
    expect(store.all('auditLog').filter((a: any) => a.action === 'sales.queueReminder')).toHaveLength(2);
  });
  it('is refused without Sales access', () => {
    const { store, viewer, owner } = demo();
    const inv: any = store.all('invoices', owner.tenantId)[0];
    expect(() => run('sales.queueReminders', store, viewer, { invoiceIds: [inv.id] })).toThrow(/access to Sales/);
  });
});
