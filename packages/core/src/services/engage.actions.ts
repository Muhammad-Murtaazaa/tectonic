import { audit } from '../audit';
import { err } from '../errors';
import { can } from '../permissions';
import type { Store } from '../store';
import type { Ctx } from '../types';
import { assertValid, reqString } from '../validate';
import { member, moduleOf } from './workspace.actions';

/**
 * Engagement services: comments with @mentions on any record, pinned pages,
 * per-member preferences (recent pages, onboarding progress, last visit) and
 * a "since you were last here" digest built from the audit log.
 */

/* ---------------- preferences ---------------- */

const SESSION_GAP_MS = 30 * 60 * 1000;
function prefsOf(store: Store, ctx: Ctx): any {
  const found = store.all('userPrefs', ctx.tenantId).find((p: any) => p.userId === ctx.userId);
  return found || store.insert('userPrefs', { tenantId: ctx.tenantId, userId: ctx.userId, recents: [], onboarding: {} });
}
const safeHref = (h: unknown) => {
  const s = String(h ?? '');
  return /^\/[a-z0-9][\w\-/?=&.%]*$/i.test(s) && !s.startsWith('//') ? s.slice(0, 200) : null;
};

function prefsGet(store: Store, ctx: Ctx) {
  member(ctx);
  const p = prefsOf(store, ctx);
  return { recents: p.recents || [], onboarding: p.onboarding || {}, lastSeenAt: p.lastSeenAt || null, prevSeenAt: p.prevSeenAt || null };
}

/** Called on each page view: keeps recent pages and moves the "last visit" mark when a new session starts. */
function prefsVisit(store: Store, ctx: Ctx, input: any) {
  member(ctx);
  const p = prefsOf(store, ctx);
  const now = new Date();
  const patch: any = { lastSeenAt: now.toISOString() };
  if (!p.lastSeenAt || now.getTime() - new Date(p.lastSeenAt).getTime() > SESSION_GAP_MS) patch.prevSeenAt = p.lastSeenAt || null;
  const href = safeHref(input?.href);
  if (href) {
    const label = String(input?.label ?? '').trim().slice(0, 80) || href;
    patch.recents = [{ href, label, at: now.toISOString() }, ...(p.recents || []).filter((r: any) => r.href !== href)].slice(0, 8);
  }
  store.update('userPrefs', p.id, ctx.tenantId, patch);
  return { ok: true };
}

const ONBOARDING_KEYS = new Set(['tourDoneAt', 'setupDismissedAt', 'setupCollapsed', 'dashboardTipSeen']);
function onboardingSet(store: Store, ctx: Ctx, input: any) {
  member(ctx);
  const key = reqString(input?.key, 'key', 'Setting');
  assertValid(ONBOARDING_KEYS.has(key), 'Unknown onboarding setting', { key: 'Unknown' });
  const p = prefsOf(store, ctx);
  const value = input?.value === null ? null : input?.value ?? new Date().toISOString();
  const onboarding = { ...(p.onboarding || {}), [key]: value };
  store.update('userPrefs', p.id, ctx.tenantId, { onboarding });
  return { onboarding };
}

/* ---------------- pins ---------------- */

function pinsList(store: Store, ctx: Ctx) {
  member(ctx);
  return store.all('pins', ctx.tenantId).filter((x: any) => x.userId === ctx.userId)
    .sort((a: any, b: any) => String(a.createdAt).localeCompare(String(b.createdAt)))
    .map((x: any) => ({ id: x.id, href: x.href, label: x.label, kind: x.kind }));
}
function pinsToggle(store: Store, ctx: Ctx, input: any) {
  member(ctx);
  const href = safeHref(input?.href);
  assertValid(!!href, 'That page cannot be pinned', { href: 'Not a page in this workspace' });
  const mine = store.all('pins', ctx.tenantId).filter((x: any) => x.userId === ctx.userId);
  const existing = mine.find((x: any) => x.href === href);
  if (existing) {
    store.remove('pins', existing.id, ctx.tenantId);
    return { pinned: false, pins: pinsList(store, ctx) };
  }
  assertValid(mine.length < 20, 'You can pin up to 20 pages. Unpin one first.', {});
  store.insert('pins', {
    tenantId: ctx.tenantId, userId: ctx.userId, href,
    label: String(input?.label ?? '').trim().slice(0, 60) || href, kind: String(input?.kind ?? 'page').slice(0, 20),
  });
  return { pinned: true, pins: pinsList(store, ctx) };
}

/* ---------------- comments + mentions ---------------- */

/** Mentions are written as @[Name](userId) by the composer. */
export function parseMentions(body: string): string[] {
  const ids = new Set<string>();
  for (const m of body.matchAll(/@\[[^\]]{1,80}\]\(([\w-]{1,64})\)/g)) ids.add(m[1]!);
  return [...ids];
}
function requireRecordAccess(ctx: Ctx, entity: string) {
  if (!can(ctx, moduleOf(entity), 'view')) throw err('FORBIDDEN', "You don't have access to this record.");
}
const memberIds = (store: Store, tenantId: string) =>
  new Set(store.all('memberships', tenantId).filter((m: any) => m.status !== 'removed').map((m: any) => m.userId));
const userName = (store: Store, id: string) => store.all('users').find((u: any) => u.id === id)?.name || 'Someone';

function commentsList(store: Store, ctx: Ctx, input: any) {
  member(ctx);
  const entity = reqString(input?.entity, 'entity', 'Record type');
  const id = reqString(input?.id, 'id', 'Record');
  requireRecordAccess(ctx, entity);
  return store.all('comments', ctx.tenantId)
    .filter((c: any) => c.entity === entity && c.entityId === id && !c.deletedAt)
    .sort((a: any, b: any) => String(a.createdAt).localeCompare(String(b.createdAt)))
    .map((c: any) => ({ id: c.id, body: c.body, authorId: c.authorId, authorName: userName(store, c.authorId), createdAt: c.createdAt, mine: c.authorId === ctx.userId }));
}
function commentsAdd(store: Store, ctx: Ctx, input: any) {
  member(ctx);
  const entity = reqString(input?.entity, 'entity', 'Record type');
  const id = reqString(input?.id, 'id', 'Record');
  requireRecordAccess(ctx, entity);
  const body = reqString(input?.body, 'body', 'Comment').trim();
  assertValid(body.length > 0 && body.length <= 2000, 'Comments must be 1 to 2000 characters', { body: '1 to 2000 characters' });
  const c = store.insert('comments', { tenantId: ctx.tenantId, entity, entityId: id, body, authorId: ctx.userId });
  audit(store, ctx, 'comments.add', entity, id, null, { commentId: c.id });
  const members = memberIds(store, ctx.tenantId);
  const href = safeHref(input?.href);
  const label = String(input?.label ?? 'a record').slice(0, 80);
  const author = ctx.userName || userName(store, ctx.userId);
  const notified: string[] = [];
  for (const uid of parseMentions(body)) {
    if (uid === ctx.userId || !members.has(uid)) continue;
    store.insert('notifications', {
      tenantId: ctx.tenantId, userId: uid, type: 'mention', title: `${author} mentioned you on ${label}`,
      body: body.replace(/@\[([^\]]+)\]\([\w-]+\)/g, '@$1').slice(0, 140), href, status: 'unread', createdBy: ctx.userId,
    });
    notified.push(uid);
  }
  return { id: c.id, notified: notified.length };
}
function commentsDelete(store: Store, ctx: Ctx, input: any) {
  member(ctx);
  const c: any = store.must('comments', reqString(input?.id, 'id', 'Comment'), ctx.tenantId, 'Comment');
  if (c.authorId !== ctx.userId && ctx.roleKey !== 'owner') throw err('FORBIDDEN', 'You can only delete your own comments.');
  store.update('comments', c.id, ctx.tenantId, { deletedAt: new Date().toISOString() });
  audit(store, ctx, 'comments.delete', c.entity, c.entityId, { commentId: c.id }, null);
  return { deleted: c.id };
}
function peopleMentionable(store: Store, ctx: Ctx) {
  member(ctx);
  return store.all('memberships', ctx.tenantId).filter((m: any) => m.status !== 'removed')
    .map((m: any) => ({ id: m.userId, name: userName(store, m.userId), role: m.roleKey }))
    .filter((p: any) => p.id !== ctx.userId)
    .sort((a: any, b: any) => a.name.localeCompare(b.name));
}

/* ---------------- since you were last here ---------------- */

const DIGEST: { match: RegExp; label: (n: number) => string; module: string; href: string }[] = [
  { match: /^sales\.payment\.record$/, label: (n) => `${n} customer payment${n === 1 ? '' : 's'} recorded`, module: 'sales', href: 'sales/invoices' },
  { match: /^sales\.invoice\.issue$/, label: (n) => `${n} invoice${n === 1 ? '' : 's'} issued`, module: 'sales', href: 'sales/invoices' },
  { match: /^sales\.(order|quote)\.(create|confirm|convert)$/, label: (n) => `${n} quote and order update${n === 1 ? '' : 's'}`, module: 'sales', href: 'sales/orders' },
  { match: /^sales\.customer\.(create|update)$/, label: (n) => `${n} customer change${n === 1 ? '' : 's'}`, module: 'sales', href: 'sales/customers' },
  { match: /^pos\.order\.create$/, label: (n) => `${n} point-of-sale sale${n === 1 ? '' : 's'}`, module: 'pos', href: 'pos' },
  { match: /^purchasing\.(approvePo|submitPo|createPo)$/, label: (n) => `${n} purchase order update${n === 1 ? '' : 's'}`, module: 'purchasing', href: 'purchasing/orders' },
  { match: /^purchasing\.receiveGoods$|^transfer\.create$|^stockCount\.post$|^inventory\./, label: (n) => `${n} stock movement${n === 1 ? '' : 's'}`, module: 'inventory', href: 'inventory/movements' },
  { match: /^journalEntry\./, label: (n) => `${n} journal update${n === 1 ? '' : 's'}`, module: 'finance', href: 'finance/journals' },
  { match: /^agent\./, label: (n) => `${n} agent action${n === 1 ? '' : 's'}`, module: 'any', href: 'approvals' },
  { match: /^comments\.add$/, label: (n) => `${n} new comment${n === 1 ? '' : 's'}`, module: 'any', href: '' },
];
function digest(store: Store, ctx: Ctx, input: any) {
  member(ctx);
  const p = prefsOf(store, ctx);
  const since = p.prevSeenAt || new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const rows = store.all('auditLog', ctx.tenantId).filter((a: any) => String(a.at || a.createdAt) > since && a.actorId !== ctx.userId);
  const slug = String(input?.slug || '');
  const items: { label: string; count: number; href: string }[] = [];
  for (const d of DIGEST) {
    if (d.module !== 'any' && !can(ctx, d.module, 'view')) continue;
    const n = rows.filter((r: any) => d.match.test(String(r.action))).length;
    if (n) items.push({ label: d.label(n), count: n, href: `/${slug}${d.href ? `/${d.href}` : ''}` });
  }
  const mentions = store.all('notifications', ctx.tenantId).filter((n: any) => n.userId === ctx.userId && n.type === 'mention' && !n.readAt && String(n.createdAt) > since).length;
  return { since, firstVisit: !p.prevSeenAt, mentions, items: items.sort((a, b) => b.count - a.count).slice(0, 6), total: rows.length };
}

export const actions: Record<string, (store: any, ctx: Ctx, input: any) => any> = {
  'prefs.get': prefsGet,
  'prefs.visit': prefsVisit,
  'onboarding.set': onboardingSet,
  'pins.list': pinsList,
  'pins.toggle': pinsToggle,
  'comments.list': commentsList,
  'comments.add': commentsAdd,
  'comments.delete': commentsDelete,
  'people.mentionable': peopleMentionable,
  'digest.sinceLastVisit': digest,
};
