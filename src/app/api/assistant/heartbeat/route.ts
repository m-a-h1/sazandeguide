import { NextRequest, NextResponse } from 'next/server';
import { upsertUserPresenceHeartbeat } from '../../../../db/executiveAssistantRepo';
import { handleRouteError, requireAuth } from '../../../../lib/serverAuth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  const { auth, response } = await requireAuth(request);
  if (response || !auth) return response!;

  try {
    const body = await request.json().catch(() => ({}));
    const deviceTabId =
      typeof body?.deviceTabId === 'string' ? body.deviceTabId.trim() : '';
    if (!deviceTabId || deviceTabId.length > 120) {
      return NextResponse.json(
        { error: 'شناسه تب/دستگاه نامعتبر است.' },
        { status: 400 }
      );
    }

    if (auth.actorType === 'superadmin') {
      return NextResponse.json(
        { ok: true },
        { headers: { 'Cache-Control': 'no-store, private' } }
      );
    }

    await upsertUserPresenceHeartbeat({
      builderId: auth.dbUserId,
      actorType: auth.actorType,
      actorId: auth.actorId,
      deviceTabId,
      isVisible: Boolean(body?.isVisible),
      isChatOpen: Boolean(body?.isChatOpen),
      path: typeof body?.path === 'string' ? body.path : '/dashboard',
    });

    return NextResponse.json(
      { ok: true },
      { headers: { 'Cache-Control': 'no-store, private' } }
    );
  } catch (error) {
    return handleRouteError(error, 'ثبت وضعیت حضور انجام نشد.');
  }
}
