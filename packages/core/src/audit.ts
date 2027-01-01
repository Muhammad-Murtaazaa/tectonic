import type { Store } from './store';
import type { Ctx } from './types';

/**
 * Every mutation writes an audit row (AGENTS.md golden rule 6).
 * before/after are deep-cloned and scrubbed: the old shallow scrub let
 * nested secrets through ({user:{passwordHash}}), turned arrays into
 * objects, and aliased the live record, so a later mutation rewrote
 * history (a posted entry's audit row flipped to "reversed" with it).
 * `code` is only dropped for credential-bearing entities — an account
 * or customer code is exactly what an audit diff should keep.
 */
const SENSITIVE = new Set([
  'password',
  'passwordHash',
  'token',
  'tokenHash',
  'secret',
  'apiKey',
  'otp',
  'otpCode',
  'verificationCode',
  'resetToken',
  'sessionToken',
]);
const CODE_IS_SECRET = /otp|session|auth|verification|credential/i;

export function audit(store: Store, ctx: Ctx, action: string, entity: string, entityId: string, before: any = null, after: any = null) {
  return store.insert('auditLog', {
    tenantId: ctx.tenantId,
    at: new Date().toISOString(),
    actorType: ctx.actorType,
    actorId: ctx.userId,
    actorName: ctx.userName || '',
    approvedBy: ctx.approvedBy || null,
    action,
    entity,
    entityId,
    before: scrub(before, entity),
    after: scrub(after, entity),
    requestId: ctx.requestId || null,
  });
}

function scrub(value: any, entity: string, seen = new WeakSet<object>()): any {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value.toISOString();
  if (typeof value !== 'object') return value;
  if (seen.has(value)) return '[circular]';
  seen.add(value);
  try {
    if (Array.isArray(value)) return value.map((item) => scrub(item, entity, seen));
    const out: Record<string, any> = {};
    for (const [key, item] of Object.entries(value)) {
      if (SENSITIVE.has(key)) continue;
      if (key === 'code' && CODE_IS_SECRET.test(entity)) continue;
      out[key] = scrub(item, entity, seen);
    }
    return out;
  } finally {
    seen.delete(value);
  }
}
