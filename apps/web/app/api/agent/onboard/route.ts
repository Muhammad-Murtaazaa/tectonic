import { NextResponse } from 'next/server';
import { AppError, getStore } from '@tectonic/core';
import { actions } from '../../../../../../packages/core/src/services/onboarding.actions';
import { getSession } from '../../../../lib/session';

export const dynamic = 'force-dynamic';

const guestCtx = {
  tenantId: '', userId: 'guest', roleKey: 'viewer',
  permissions: {}, locationIds: [], actorType: 'user' as const,
};

function fail(e: any) {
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

/** POST {message, profile?, turn?, pendingSlot?} -> {ok, data: OnboardTurn}.
 *  With Accept: text/event-stream (or ?stream=1) the reply streams as SSE
 *  `token` events, then a final `done` event carrying the full turn. */
export async function POST(req: Request) {
  try {
    const input = await req.json().catch(() => ({}));
    const session = await getSession().catch(() => null);
    const store = session?.store ?? getStore();
    const ctx = session?.ctx ?? guestCtx;
    const data: any = await actions['onboard.turn'](store, ctx, input);

    const wantsStream = req.headers.get('accept')?.includes('text/event-stream')
      || new URL(req.url).searchParams.get('stream') === '1';
    if (!wantsStream) return NextResponse.json({ ok: true, data });

    const encoder = new TextEncoder();
    const words = String(data.reply ?? '').split(/(?<=\s)/);
    const stream = new ReadableStream({
      start(controller) {
        for (const word of words) {
          controller.enqueue(encoder.encode(`event: token\ndata: ${JSON.stringify({ text: word })}\n\n`));
        }
        controller.enqueue(encoder.encode(`event: done\ndata: ${JSON.stringify({ ok: true, data })}\n\n`));
        controller.close();
      },
    });
    return new Response(stream, {
      headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' },
    });
  } catch (e) { return fail(e); }
}
