import { NextResponse } from 'next/server';
import { AppError, getStore } from '@tectonic/core';
import { actions } from '../../../../../../packages/core/src/services/onboarding.actions';
import { getSession } from '../../../../lib/session';

export const dynamic = 'force-dynamic';

const guestCtx = {
  tenantId: '', userId: 'guest', roleKey: 'viewer',
  permissions: {}, locationIds: [], actorType: 'user' as const,
};

/** POST {profile} -> {ok, data: ModulePlan} */
export async function POST(req: Request) {
  try {
    const input = await req.json().catch(() => ({}));
    const session = await getSession().catch(() => null);
    const store = session?.store ?? getStore();
    const ctx = session?.ctx ?? guestCtx;
    const data = await actions['onboard.plan'](store, ctx, input);
    return NextResponse.json({ ok: true, data });
  } catch (e: any) {
    if (e instanceof AppError) {
      return NextResponse.json(
        { ok: false, error: { code: e.code, message: e.message, fields: e.fields } },
        { status: e.code === 'FORBIDDEN' ? 403 : e.code === 'NOT_FOUND' ? 404 : 400 });
    }
    console.error(e);
    return NextResponse.json(
      { ok: false, error: { code: 'VALIDATION', message: e?.message || 'Something went wrong' } },
      { status: 400 });
  }
}
