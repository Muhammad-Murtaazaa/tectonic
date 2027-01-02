import { describe, expect, it } from 'vitest';
import { ACTIONS } from './actions';
import { ROLE_PERMISSIONS } from './permissions';
import { seedAll } from './seed';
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
  return { store, owner: ctxFor('owner'), cashier: ctxFor('cashier') };
}
const run = (name: string, store: any, ctx: Ctx, input: any = {}) => ACTIONS[name](store, ctx, input);

describe('document templates', () => {
  it('reads defaults for any member, saves cleaned settings for editors only', () => {
    const { store, owner, cashier } = demo();
    expect(run('documents.get', store, cashier).documents.layout).toBe('modern');
    expect(() => run('documents.update', store, cashier, { layout: 'bold' })).toThrow();
    const r = run('documents.update', store, owner, { layout: 'bold', accent: '#1f3a5f', headerFields: ['phone', 'hack'], columns: ['sku'], titles: { invoice: 'Invoice' } });
    expect(r.documents).toMatchObject({ layout: 'bold', accent: '#1F3A5F', headerFields: ['phone'], columns: ['sku', 'amount'] });
    expect(r.documents.titles).toMatchObject({ invoice: 'Invoice', quote: 'Quotation' });
    expect(() => run('documents.update', store, owner, { accent: 'red' })).toThrow(/colour/);
  });
});

describe('form rules', () => {
  it('hides and requires fields, never hides locked ones, and enforces required on save', () => {
    const { store, owner } = demo();
    const r = run('forms.update', store, owner, { form: 'customer', rules: { name: { hidden: true }, ntn: { hidden: true }, email: { required: true, label: 'Billing email' } } });
    expect(r.rules.customer).toEqual({ ntn: { hidden: true }, email: { required: true, label: 'Billing email' } });
    expect(() => run('sales.upsertCustomer', store, owner, { name: 'New Co' })).toThrow(/Billing email is required/);
    expect(run('sales.upsertCustomer', store, owner, { name: 'New Co', email: 'a@b.co' }).name).toBe('New Co');
  });
});

describe('appearance', () => {
  it('stores per-member choices within safe ranges', () => {
    const { store, owner, cashier } = demo();
    const a = run('appearance.set', store, owner, { accent: 'violet', fontScale: 400, sidebar: 'autohide', theme: 'nope' });
    expect(a).toMatchObject({ accent: 'violet', fontScale: 125, sidebar: 'autohide', theme: 'dark' });
    expect(run('appearance.get', store, cashier).accent).toBe('lime');
    expect(() => run('appearance.set', store, owner, { customAccent: 'blue' })).toThrow();
  });
});
