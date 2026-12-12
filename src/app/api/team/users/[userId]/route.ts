import { NextRequest, NextResponse } from 'next/server';
import {
  deleteTeamUser,
  TeamConflictError,
  TeamNotFoundError,
  TeamValidationError,
  updateTeamUser,
} from '../../../../../db/teamRepo';
import {
  handleRouteError,
  parsePositiveIntId,
  requireAuth,
} from '../../../../../lib/serverAuth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ userId: string }> }
) {
  const { auth, response } = await requireAuth(request, {
    requireAdmin: true,
  });
  if (response || !auth) return response!;

  try {
    const { userId: rawUserId } = await context.params;
    const userId = parsePositiveIntId(rawUserId);
    if (!userId) {
      return NextResponse.json(
        { error: 'شناسهٔ کاربر نامعتبر است.' },
        { status: 400 }
      );
    }

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return NextResponse.json(
        { error: 'اطلاعات ویرایش کاربر ارسال نشده است.' },
        { status: 400 }
      );
    }

    const user = await updateTeamUser(
      auth.dbUserId,
      userId,
      body as Record<string, unknown>
    );
    return NextResponse.json({ user });
  } catch (error) {
    if (error instanceof TeamValidationError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    if (error instanceof TeamConflictError) {
      return NextResponse.json({ error: error.message }, { status: 409 });
    }
    if (error instanceof TeamNotFoundError) {
      return NextResponse.json({ error: error.message }, { status: 404 });
    }
    return handleRouteError(error, 'خطا در ویرایش اطلاعات کاربر.');
  }
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ userId: string }> }
) {
  const { auth, response } = await requireAuth(request, {
    requireAdmin: true,
  });
  if (response || !auth) return response!;

  try {
    const { userId: rawUserId } = await context.params;
    const userId = parsePositiveIntId(rawUserId);
    if (!userId) {
      return NextResponse.json(
        { error: 'شناسهٔ کاربر نامعتبر است.' },
        { status: 400 }
      );
    }

    await deleteTeamUser(auth.dbUserId, userId);
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof TeamNotFoundError) {
      return NextResponse.json({ error: error.message }, { status: 404 });
    }
    return handleRouteError(error, 'خطا در حذف کاربر.');
  }
}
