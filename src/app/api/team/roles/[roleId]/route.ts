import { NextRequest, NextResponse } from 'next/server';
import {
  deleteTeamRole,
  TeamConflictError,
  TeamNotFoundError,
  TeamValidationError,
  updateTeamRole,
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
  context: { params: Promise<{ roleId: string }> }
) {
  const { auth, response } = await requireAuth(request, {
    requireAdmin: true,
  });
  if (response || !auth) return response!;

  try {
    const { roleId: rawRoleId } = await context.params;
    const roleId = parsePositiveIntId(rawRoleId);
    if (!roleId) {
      return NextResponse.json(
        { error: 'شناسهٔ نقش شغلی نامعتبر است.' },
        { status: 400 }
      );
    }

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return NextResponse.json(
        { error: 'اطلاعات ویرایش نقش شغلی ارسال نشده است.' },
        { status: 400 }
      );
    }

    const role = await updateTeamRole(
      auth.dbUserId,
      roleId,
      body as Record<string, unknown>
    );
    return NextResponse.json({ role });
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
    return handleRouteError(error, 'خطا در ویرایش نقش شغلی.');
  }
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ roleId: string }> }
) {
  const { auth, response } = await requireAuth(request, {
    requireAdmin: true,
  });
  if (response || !auth) return response!;

  try {
    const { roleId: rawRoleId } = await context.params;
    const roleId = parsePositiveIntId(rawRoleId);
    if (!roleId) {
      return NextResponse.json(
        { error: 'شناسهٔ نقش شغلی نامعتبر است.' },
        { status: 400 }
      );
    }

    await deleteTeamRole(auth.dbUserId, roleId);
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof TeamNotFoundError) {
      return NextResponse.json({ error: error.message }, { status: 404 });
    }
    return handleRouteError(error, 'خطا در حذف نقش شغلی.');
  }
}
