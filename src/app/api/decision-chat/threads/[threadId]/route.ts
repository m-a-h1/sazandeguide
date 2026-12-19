import { NextRequest, NextResponse } from 'next/server';
import {
  deleteDecisionChatThread,
  getDecisionChatThread,
} from '../../../../../db/propertyDecisionRepo';
import { requirePropertiesAdmin } from '../../../../../lib/propertiesVaultAuth';
import { isPropertiesVaultUnlockedForRequest } from '../../../../../lib/propertyDecisionTools';
import { handleRouteError, parsePositiveIntId } from '../../../../../lib/serverAuth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ threadId: string }> }
) {
  const { auth, response } = await requirePropertiesAdmin(request);
  if (response || !auth) return response!;

  try {
    const { threadId: rawId } = await context.params;
    const threadId = parsePositiveIntId(rawId);
    if (!threadId) {
      return NextResponse.json({ error: 'شناسه گفت‌وگو نامعتبر است.' }, { status: 400 });
    }

    const thread = await getDecisionChatThread({
      builderId: auth.dbUserId,
      actorId: auth.actorId,
      threadId,
    });
    if (!thread) {
      return NextResponse.json({ error: 'گفت‌وگو یافت نشد.' }, { status: 404 });
    }

    if (thread.targetType === 'property_asset') {
      const vault = await isPropertiesVaultUnlockedForRequest(request, auth.dbUserId);
      if (!vault.unlocked) {
        return NextResponse.json(
          {
            error:
              'برای مشاهده این گفت‌وگو، ابتدا باید رمز عبور اختصاصی املاک را وارد کنید.',
            locked: true,
          },
          { status: 403 }
        );
      }
    }

    return NextResponse.json(
      { thread },
      { headers: { 'Cache-Control': 'no-store, private' } }
    );
  } catch (error) {
    return handleRouteError(error, 'خطا در دریافت گفت‌وگو.');
  }
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ threadId: string }> }
) {
  const { auth, response } = await requirePropertiesAdmin(request);
  if (response || !auth) return response!;

  try {
    const { threadId: rawId } = await context.params;
    const threadId = parsePositiveIntId(rawId);
    if (!threadId) {
      return NextResponse.json({ error: 'شناسه گفت‌وگو نامعتبر است.' }, { status: 400 });
    }

    const existing = await getDecisionChatThread({
      builderId: auth.dbUserId,
      actorId: auth.actorId,
      threadId,
    });
    if (!existing) {
      return NextResponse.json({ error: 'گفت‌وگو یافت نشد.' }, { status: 404 });
    }

    if (existing.targetType === 'property_asset') {
      const vault = await isPropertiesVaultUnlockedForRequest(request, auth.dbUserId);
      if (!vault.unlocked) {
        return NextResponse.json(
          {
            error:
              'برای حذف این گفت‌وگو، ابتدا باید رمز عبور اختصاصی املاک را وارد کنید.',
            locked: true,
          },
          { status: 403 }
        );
      }
    }

    const deleted = await deleteDecisionChatThread({
      builderId: auth.dbUserId,
      actorId: auth.actorId,
      threadId,
    });
    if (!deleted) {
      return NextResponse.json({ error: 'گفت‌وگو یافت نشد.' }, { status: 404 });
    }
    return NextResponse.json({ deleted: true });
  } catch (error) {
    return handleRouteError(error, 'حذف گفت‌وگو انجام نشد.');
  }
}
