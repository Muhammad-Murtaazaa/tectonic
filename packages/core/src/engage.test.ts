import { describe, expect, it } from 'vitest';
import { ACTIONS } from './actions';
import { ROLE_PERMISSIONS } from './permissions';
import { seedAll } from './seed';
import { parseMentions } from './services/engage.actions';
import { createMemoryStore } from './store';
import type { Ctx } from './types';

function demo() {
  const store = createMemoryStore();
  seedAll(store);
  const tenant: any = store.all('tenants').find((t: any) => t.slug === 'rehman');
  const ms: any[] = store.all('memberships', tenant.id);
  const ctxFor = (roleKey: string): Ctx => {
    const m = ms.find((x) => x.roleKey === roleKey);
    return { tenantId: tenant.id, userId: m.userId, userName: roleKey, roleKey, permissions: ROLE_PERMISSIONS[roleKey] || {}, locationIds: [], actorType: 'user' };
  };
  return { store, tenant, owner: ctxFor('owner'), manager: ctxFor('manager'), cashier: ctxFor('cashier') };
}
const run = (name: string, store: any, ctx: Ctx, input: any = {}) => ACTIONS[name](store, ctx, input);

describe('comments and mentions', () => {
  it('parses mention tokens', () => {
    expect(parseMentions('hi @[Ali Khan](u-1) and @[Sara](u-2), again @[Ali](u-1)')).toEqual(['u-1', 'u-2']);
  });
  it('adds a comment, notifies the mentioned member once, and lists it', () => {
    const { store, owner, manager } = demo();
    const inv: any = store.all('invoices', owner.tenantId)[0];
    const res = run('comments.add', store, owner, { entity: 'invoice', id: inv.id, body: `@[Manager](${manager.userId}) please chase this`, href: `/rehman/sales/invoices/${inv.id}`, label: inv.number });
    expect(res.notified).toBe(1);
    const n = store.all('notifications', owner.tenantId).find((x: any) => x.type === 'mention');
    expect(n.userId).toBe(manager.userId);
    expect(n.body).toBe('@Manager please chase this');
    const list = run('comments.list', store, manager, { entity: 'invoice', id: inv.id });
    expect(list).toHaveLength(1);
    expect(list[0].mine).toBe(false);
  });
  it('keeps comments to people who can open the record, and deletes only your own', () => {
    const { store, owner, manager, cashier } = demo();
    const je: any = store.all('journalEntries', owner.tenantId)[0];
    expect(() => run('comments.list', store, cashier, { entity: 'journalEntry', id: je.id })).toThrow(/access/);
    const c = run('comments.add', store, owner, { entity: 'journalEntry', id: je.id, body: 'Checked' });
    expect(() => run('comments.delete', store, manager, { id: c.id })).toThrow(/own comments/);
    run('comments.delete', store, owner, { id: c.id });
    expect(run('comments.list', store, owner, { entity: 'journalEntry', id: je.id })).toHaveLength(0);
  });
});

describe('pins, prefs and onboarding', () => {
  it('toggles pins and rejects outside links', () => {
    const { store, owner } = demo();
    expect(run('pins.toggle', store, owner, { href: '/rehman/sales/invoices', label: 'Invoices' }).pinned).toBe(true);
    expect(run('pins.list', store, owner)).toHaveLength(1);
    expect(run('pins.toggle', store, owner, { href: '/rehman/sales/invoices' }).pinned).toBe(false);
    expect(() => run('pins.toggle', store, owner, { href: 'https://evil.example' })).toThrow(/cannot be pinned/);
    expect(() => run('pins.toggle', store, owner, { href: '//evil.example' })).toThrow(/cannot be pinned/);
  });
  it('records recent pages newest first without duplicates, and stores onboarding flags', () => {
    const { store, owner } = demo();
    run('prefs.visit', store, owner, { href: '/rehman/a', label: 'A' });
    run('prefs.visit', store, owner, { href: '/rehman/b', label: 'B' });
    run('prefs.visit', store, owner, { href: '/rehman/a', label: 'A' });
    expect(run('prefs.get', store, owner).recents.map((r: any) => r.href)).toEqual(['/rehman/a', '/rehman/b']);
    run('onboarding.set', store, owner, { key: 'tourDoneAt' });
    expect(run('prefs.get', store, owner).onboarding.tourDoneAt).toBeTruthy();
    expect(() => run('onboarding.set', store, owner, { key: 'isAdmin' })).toThrow(/Unknown/);
  });
  it('digests what others did since the last visit, within the member’s modules', () => {
    const { store, owner, manager } = demo();
    const c: any = store.all('customers', owner.tenantId)[0];
    run('sales.upsertCustomer', store, manager, { id: c.id, phone: '0300-1112223' });
    const d = run('digest.sinceLastVisit', store, owner, { slug: 'rehman' });
    expect(d.items.some((i: any) => /customer change/.test(i.label))).toBe(true);
  });
});
