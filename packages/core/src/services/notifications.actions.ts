import { audit } from '../audit';
import { err } from '../errors';
import type { Ctx } from '../types';

/**
 * Notifications (G6): personal to the signed-in member, so there is no
 * module key for them in the permission matrix — every system role
 * (owner/manager/accountant/cashier/storekeeper/viewer) uses the topbar
 * bell. The gate is therefore membership-shaped, not module-shaped:
 * an authenticated tenant member holding at least one granted permission
 * (owner/system always pass). The guest ctx (empty tenant, no grants)
 * and a custom role with zero grants fail closed. Rows stay tenant+user
 * scoped exactly as before: own notifications plus tenant-wide ones
 * (no userId).
 */
function requireNotificationAccess(ctx: Ctx) {
  if (!ctx?.tenantId || !ctx?.userId || ctx.userId === 'guest')
    throw err('UNAUTHENTICATED', 'Sign in first');
  if (ctx.roleKey === 'owner' || ctx.actorType === 'system') return;
  const grants = Object.values(ctx.permissions || {});
  const hasGrant = grants.some((acts: any) =>
    Array.isArray(acts) ? acts.length > 0 : typeof acts === 'string' && acts.length > 0);
  if (!hasGrant)
    throw err('FORBIDDEN', "You don't have access to this workspace. Ask the owner for access.");
}

const mine = (ctx: Ctx) => (n: any) => !n.userId || n.userId === ctx.userId;

export const actions: Record<string, (store: any, ctx: Ctx, input: any) => any> = {
  'notifications.list': (store, ctx) => {
    requireNotificationAccess(ctx);
    return store.all('notifications', ctx.tenantId).filter(mine(ctx)).slice(-50).reverse();
  },
  'notifications.markAllRead': (store, ctx) => {
    requireNotificationAccess(ctx);
    let n = 0;
    for (const x of store.all('notifications', ctx.tenantId)) {
      if (mine(ctx)(x) && !x.readAt) { x.readAt = new Date().toISOString(); n++; }
    }
    audit(store, ctx, 'notifications.markAllRead', 'notification', 'all', null, { count: n });
    return { count: n };
  },
};
