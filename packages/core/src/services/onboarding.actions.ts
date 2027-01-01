// Onboarding actions (docs/06 §2-3): onboard.turn / onboard.plan /
// onboard.applyPlan, plus agent.onboard / agent.plan / agent.applyPlan
// aliases for the acceptance journeys. Coordinator wires `actions` into
// the registry in packages/core/src/actions.ts. Relative imports into
// packages/agents keep this working under vitest aliases and Next
// transpilePackages alike (package subpath exports are "."-only).
//
// Turns are stateful: the draft profile, turn count, pending slot and
// cumulative extracted facts persist on a conversations record, so a
// caller that only sends {message, conversationId} still accumulates the
// profile across turns. A caller-supplied profile (the onboarding UI)
// is merged over the stored draft.
import { onboardingTurnAsync, mergeProfile } from '../../../agents/src/onboarding';
import { buildPlanAsync } from '../../../agents/src/builder';
import { applyPlan } from '../../../agents/src/installer';
import { err } from '../errors';
import type { Ctx } from '../types';
import type { Store as StoreImpl } from '../store';

const isGuest = (ctx: Ctx) => !ctx?.userId || ctx.userId === 'guest';

/**
 * Find the onboarding conversation for this caller. A conversation id
 * belonging to another tenant/user is never honoured (no profile leak);
 * the caller simply starts a fresh conversation.
 */
function findConversation(store: StoreImpl, ctx: Ctx, conversationId: any) {
  if (!conversationId || typeof conversationId !== 'string') return undefined;
  const conv = (store.data.conversations as any[]).find((c) => c.id === conversationId);
  if (!conv || conv.kind !== 'onboarding') return undefined;
  if (conv.tenantId && ctx?.tenantId && conv.tenantId !== ctx.tenantId) return undefined;
  if (conv.userId && conv.userId !== 'guest' && !isGuest(ctx) && conv.userId !== ctx.userId) {
    return undefined;
  }
  return conv;
}

function mergeInputProfile(stored: any, inputProfile: any) {
  if (!inputProfile || typeof inputProfile !== 'object') return stored ?? {};
  const merged: any = mergeProfile(stored ?? {}, inputProfile);
  // Arrays the caller sent are authoritative (they may have removed an
  // entry); mergeProfile unions them, so restore the caller's version.
  for (const key of ['sells', 'sales_channels', 'locations', 'pain_points', 'special_rules']) {
    if (Array.isArray(inputProfile[key])) merged[key] = inputProfile[key];
  }
  return merged;
}

const reqProfile = (store: StoreImpl, ctx: Ctx, input: any) => {
  const conv = findConversation(store, ctx, input?.conversationId);
  const profile = mergeInputProfile(conv?.profile, input?.profile ?? input?.draft);
  if (!profile || typeof profile !== 'object' || !Object.keys(profile).length) {
    throw err('VALIDATION', 'Tell me about your business first.', { profile: 'Profile is required' });
  }
  return profile;
};

async function onboardTurn(store: StoreImpl, ctx: Ctx, input: any = {}) {
  const message = input?.message ?? input?.text;
  if (typeof message !== 'string' || !message.trim()) {
    throw err('VALIDATION', 'Tell me about your business in your own words.', { message: 'Message is required' });
  }
  const conv = findConversation(store, ctx, input.conversationId);
  const profile = mergeInputProfile(conv?.profile, input.profile ?? input.draft);
  const turn = Math.max(
    Number(input.turn ?? input.turnCount ?? 0) || 0,
    (conv?.turn ?? 0) + 1,
  );
  const result: any = await onboardingTurnAsync({
    message,
    profile,
    turn,
    pendingSlot: input.pendingSlot ?? input.askedSlot ?? input.pending_slot
      ?? conv?.nextSlot ?? undefined,
  });
  const extracted = { ...(conv?.extracted ?? {}), ...(result.extracted ?? {}) };
  let conversation = conv;
  if (!conversation) {
    conversation = store.insert('conversations', {
      tenantId: ctx?.tenantId ?? '',
      userId: ctx?.userId ?? 'guest',
      kind: 'onboarding',
      status: 'open',
      profile: result.profile,
      turn: result.turn,
      nextSlot: result.next_slot,
      extracted,
    });
  } else {
    conversation.profile = result.profile;
    conversation.turn = result.turn;
    conversation.nextSlot = result.next_slot;
    conversation.extracted = extracted;
    conversation.status = result.done ? 'done' : 'open';
    conversation.updatedAt = new Date().toISOString();
  }
  store.insert('messages', {
    tenantId: ctx?.tenantId ?? '',
    conversationId: conversation.id,
    role: 'user',
    content: message,
  });
  store.insert('messages', {
    tenantId: ctx?.tenantId ?? '',
    conversationId: conversation.id,
    role: 'agent',
    content: result.reply,
  });
  store.save();
  return { ...result, extracted, conversationId: conversation.id };
}

async function onboardPlan(store: StoreImpl, ctx: Ctx, input: any = {}) {
  return buildPlanAsync(reqProfile(store, ctx, input));
}

async function onboardApplyPlan(store: StoreImpl, ctx: Ctx, input: any = {}) {
  // Security audit G1: never forward client-supplied identity. The
  // installer derives tenant/owner from the session ctx only (and
  // re-checks membership itself for direct callers).
  const result = await applyPlan(store, ctx, {
    profile: reqProfile(store, ctx, input),
    modules: input.modules,
    plan: input.plan,
    slug: input.slug ?? input.tenant?.slug,
    tenantName: input.tenantName ?? input.name ?? input.tenant?.name,
  });
  store.save();
  return result;
}

export const actions = {
  /** {message, profile?, conversationId?, turn?, pendingSlot?} -> OnboardTurn + conversationId */
  'onboard.turn': onboardTurn,
  'agent.onboard': onboardTurn,

  /** {profile} -> ModulePlan */
  'onboard.plan': onboardPlan,
  'agent.plan': onboardPlan,

  /** {profile, modules?|plan?, slug?, tenantName?} -> {tenantSlug, steps[]} */
  'onboard.applyPlan': onboardApplyPlan,
  'agent.applyPlan': onboardApplyPlan,
};

export type OnboardingActions = typeof actions;
// Re-exported for direct service use / tests.
export { applyPlan };
