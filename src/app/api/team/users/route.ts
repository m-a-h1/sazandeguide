import { NextRequest, NextResponse } from 'next/server';
import {
  createTeamUser,
  TeamConflictError,
  TeamValidationError,
} from '../../../../db/teamRepo';
import { handleRouteError, requireAuth } from '../../../../lib/serverAuth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  const { auth, response } = await requireAuth(request, {
    requireAdmin: true,
  });
  if (response || !auth) return response!;

  try {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return NextResponse.json(
        { error: 'اطلاعات کاربر جدید ارسال نشده است.' },
        { status: 400 }
      );
    }

    const user = await createTeamUser(
      auth.dbUserId,
      body as Record<string, unknown>
    );
    return NextResponse.json({ user }, { status: 201 });
  } catch (error) {
    if (error instanceof TeamValidationError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    if (error instanceof TeamConflictError) {
      return NextResponse.json({ error: error.message }, { status: 409 });
    }
    return handleRouteError(error, 'خطا در ایجاد کاربر جدید.');
  }
}
