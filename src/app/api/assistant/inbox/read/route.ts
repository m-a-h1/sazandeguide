import { NextRequest, NextResponse } from 'next/server';
import { markInboxMessageRead } from '../../../../../db/executiveAssistantRepo';
import {
  handleRouteError,
  parsePositiveIntId,
  requireAuth,
} from '../../../../../lib/serverAuth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function PATCH(request: NextRequest) {
  const { auth, response } = await requireAuth(request, {
    anyOfSections: ['build_process', 'treasury'],
  });
  if (response || !auth) return response!;

  try {
    const body = await request.json().catch(() => ({}));
    const markAll = Boolean(body?.markAll);
    const messageId =
      !markAll && body?.messageId !== undefined
        ? parsePositiveIntId(String(body.messageId))
        : null;

    if (!markAll && !messageId) {
      return NextResponse.json(
        { error: 'شناسه پیام نامعتبر است.' },
        { status: 400 }
      );
    }

    const recipientActorType =
      auth.actorType === 'team_user' ? 'team_user' : 'builder_admin';
    const recipientActorId =
      auth.actorType === 'team_user' ? auth.actorId : auth.dbUserId;

    const unreadCount = await markInboxMessageRead({
      builderId: auth.dbUserId,
      recipientActorType,
      recipientActorId,
      messageId,
      markAll,
    });

    return NextResponse.json({ ok: true, unreadCount });
  } catch (error) {
    return handleRouteError(error, 'به‌روزرسانی وضعیت خوانده‌شدن انجام نشد.');
  }
}
