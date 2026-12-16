import { NextRequest, NextResponse } from 'next/server';
import { changeBuilderPassword } from '../../../../db/buildersRepo';
import { handleRouteError, requireAuth } from '../../../../lib/serverAuth';
import { validatePasswordChangeInput } from '../../../../utils/rbac';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  const { auth, response } = await requireAuth(request, {
    requireAdmin: true,
  });
  if (response || !auth) return response!;

  if (auth.actorType !== 'builder_admin') {
    return NextResponse.json(
      { error: 'فقط مدیر اصلی مجموعه مجاز به تغییر رمز عبور ادمین است.' },
      { status: 403 }
    );
  }

  try {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return NextResponse.json(
        { error: 'اطلاعات تغییر رمز عبور ارسال نشده است.' },
        { status: 400 }
      );
    }

    const validated = validatePasswordChangeInput(body as Record<string, unknown>);
    if (!validated.valid || !validated.data) {
      return NextResponse.json(
        { error: validated.error ?? 'اطلاعات رمز عبور معتبر نیست.' },
        { status: 400 }
      );
    }

    const result = await changeBuilderPassword({
      builderId: auth.dbUserId,
      currentPassword: validated.data.currentPassword,
      newPassword: validated.data.newPassword,
    });

    if (result.ok === false) {
      if (result.reason === 'not_found') {
        return NextResponse.json(
          { error: 'حساب کاربری مدیر یافت نشد.' },
          { status: 404 }
        );
      }
      return NextResponse.json(
        { error: 'رمز عبور فعلی نادرست است.' },
        { status: 400 }
      );
    }

    return NextResponse.json(
      {
        ok: true,
        message: 'رمز عبور مدیر مجموعه با موفقیت تغییر یافت.',
      },
      {
        headers: {
          'Cache-Control': 'no-store, no-cache, must-revalidate, private',
        },
      }
    );
  } catch (error) {
    return handleRouteError(error, 'تغییر رمز عبور با خطا مواجه شد.');
  }
}
