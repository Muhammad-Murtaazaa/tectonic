import { uid, type Store } from '../store';
import type { Ctx } from '../types';
import { err } from '../errors';
import { audit } from '../audit';

/**
 * Public waitlist (marketing site). No tenant exists yet for these people,
 * so records live under the synthetic `platform` tenant and every mutation
 * is audited as the system actor, whoever submitted the form.
 */
export const WAITLIST_TENANT_ID = 'platform';

export interface WaitlistJoinInput {
  name: string;
  email: string;
  businessType?: string;
  city?: string;
  /** Referral code from a shared `/waitlist?ref=<code>` link. */
  ref?: string;
  /** Alias for `ref`, accepted for callers that name it after the stored field. */
  referralCode?: string;
}

export interface WaitlistJoinResult {
  id: string;
  name: string;
  email: string;
  businessType: string;
  city: string;
  status: string;
  position: number;
  referralCode: string;
  /** Code this signup arrived with ('' when none was supplied). */
  referredByCode: string;
  /** How many signups this person's own referral link has brought in. */
  referralCount: number;
  alreadyJoined: boolean;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function clean(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().replace(/\s+/g, ' ').slice(0, max) : '';
}

function systemCtx(ctx: Ctx): Ctx {
  return {
    ...ctx,
    tenantId: WAITLIST_TENANT_ID,
    userId: 'system',
    userName: 'Tectonic',
    roleKey: 'system',
    permissions: {},
    locationIds: [],
    actorType: 'system',
  };
}

/** Referral codes are issued uppercase; normalise whatever the link carried. */
function cleanRef(value: unknown): string {
  return clean(value, 32).toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function codeForId(id: string): string {
  return String(id).replace(/-/g, '').slice(0, 8).toUpperCase();
}

/**
 * Resolve a supplied ref to the waitlist row that issued it. Returns null for
 * an unknown code and for self-referral (the joiner's own email), so neither
 * is ever credited.
 */
function resolveReferrer(store: Store, ref: string, joinerEmail: string): any | null {
  if (!ref) return null;
  const referrer = store
    .all('waitlist', WAITLIST_TENANT_ID)
    .find((r: any) => String(r.referralCode || codeForId(r.id)).toUpperCase() === ref);
  if (!referrer) return null;
  if (typeof referrer.email === 'string' && referrer.email.toLowerCase() === joinerEmail) return null;
  return referrer;
}

/** Derived count is authoritative; the stored counter mirrors it for cheap reads. */
function referralCountOf(store: Store, id: string): number {
  return store.all('waitlist', WAITLIST_TENANT_ID).filter((r: any) => r.referredById === id).length;
}

/**
 * Credit a referrer for a newly attributed signup: bump their stored counter
 * to the derived count and audit it on their record.
 */
function creditReferrer(store: Store, sys: Ctx, referrer: any, joiner: any): void {
  const before = { referralCount: referrer.referralCount || 0 };
  const count = referralCountOf(store, referrer.id);
  const updated = store.update('waitlist', referrer.id, WAITLIST_TENANT_ID, { referralCount: count });
  audit(store, sys, 'waitlist.referral', 'waitlist', referrer.id, before, {
    referralCount: updated.referralCount,
    referredId: joiner.id,
    referredEmail: joiner.email,
    referredByCode: joiner.referredByCode || '',
  });
}

function positionOf(store: Store, id: string): number {
  const rows = store.all('waitlist', WAITLIST_TENANT_ID);
  const idx = rows.findIndex((r: any) => r.id === id);
  return idx >= 0 ? idx + 1 : rows.length;
}

function toResult(store: Store, rec: any, alreadyJoined: boolean): WaitlistJoinResult {
  return {
    id: rec.id,
    name: rec.name,
    email: rec.email,
    businessType: rec.businessType || '',
    city: rec.city || '',
    status: rec.status || 'waiting',
    position: positionOf(store, rec.id),
    referralCode: rec.referralCode || codeForId(rec.id),
    referredByCode: rec.referredByCode || '',
    referralCount: referralCountOf(store, rec.id),
    alreadyJoined,
  };
}

export function joinWaitlist(store: Store, ctx: Ctx, input: WaitlistJoinInput): WaitlistJoinResult {
  const name = clean(input?.name, 120);
  const email = clean(input?.email, 254).toLowerCase();
  const businessType = clean(input?.businessType, 80);
  const city = clean(input?.city, 80);
  const ref = cleanRef(input?.ref ?? input?.referralCode);

  const fields: Record<string, string> = {};
  if (name.length < 2) fields.name = 'Tell us your name.';
  if (!EMAIL_RE.test(email)) fields.email = 'Enter a valid work email.';
  if (Object.keys(fields).length > 0) {
    throw err('VALIDATION', 'Check the highlighted fields and try again.', fields);
  }

  const sys = systemCtx(ctx);
  const existing = store
    .all('waitlist', WAITLIST_TENANT_ID)
    .find((r: any) => typeof r.email === 'string' && r.email.toLowerCase() === email);

  if (existing) {
    // Dedupe on email: keep the original place in line, refresh the details
    // they just gave us, and audit the change if anything actually moved.
    const patch: Record<string, string> = {};
    if (name && name !== existing.name) patch.name = name;
    if (businessType && businessType !== existing.businessType) patch.businessType = businessType;
    if (city && city !== existing.city) patch.city = city;
    // Backfill a code for rows created before referral codes were issued.
    if (!existing.referralCode) patch.referralCode = codeForId(existing.id);
    // First attribution wins: a rejoin through someone's link credits that
    // referrer only if this signup was never attributed before, so repeat
    // joins can neither move credit nor count twice.
    const referrer = existing.referredById ? null : resolveReferrer(store, ref, email);
    if (referrer && referrer.id !== existing.id) {
      patch.referredByCode = ref;
      patch.referredById = referrer.id;
    } else if (ref && !existing.referredByCode) {
      // Unknown/self ref: keep what the link carried, credit nobody.
      patch.referredByCode = ref;
    }
    if (Object.keys(patch).length > 0) {
      const before = {
        name: existing.name,
        businessType: existing.businessType,
        city: existing.city,
        referredByCode: existing.referredByCode || '',
        referredById: existing.referredById || null,
      };
      const updated = store.update('waitlist', existing.id, WAITLIST_TENANT_ID, patch);
      audit(store, sys, 'waitlist.update', 'waitlist', existing.id, before, {
        name: updated.name,
        businessType: updated.businessType,
        city: updated.city,
        referredByCode: updated.referredByCode || '',
        referredById: updated.referredById || null,
      });
      if (patch.referredById && referrer) creditReferrer(store, sys, referrer, updated);
      return toResult(store, updated, true);
    }
    return toResult(store, existing, true);
  }

  const referrer = resolveReferrer(store, ref, email);
  // Referral code derives from the record id so it is stable and unique;
  // mint the id first so the code is stored with the record, not patched in.
  const id = uid();
  const rec = store.insert('waitlist', {
    id,
    tenantId: WAITLIST_TENANT_ID,
    name,
    email,
    businessType,
    city,
    status: 'waiting',
    source: 'landing',
    referralCode: codeForId(id),
    // Keep the code the link carried even if it resolves to nobody (unknown
    // or self-referral); only a resolved referrer is credited.
    referredByCode: ref,
    referredById: referrer ? referrer.id : null,
    referralCount: 0,
  });
  audit(store, sys, 'waitlist.join', 'waitlist', rec.id, null, {
    name: rec.name,
    email: rec.email,
    businessType: rec.businessType,
    city: rec.city,
    status: rec.status,
    source: rec.source,
    referredByCode: rec.referredByCode,
    referredById: rec.referredById,
  });
  if (referrer) creditReferrer(store, sys, referrer, rec);
  return toResult(store, rec, false);
}

export const actions = {
  'waitlist.join': (store: Store, ctx: Ctx, input: WaitlistJoinInput) => joinWaitlist(store, ctx, input),
};
