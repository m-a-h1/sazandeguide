import { NextRequest, NextResponse } from 'next/server';
import {
  changePropertyVaultPassword,
  setupPropertyVaultPassword,
} from '../../../../db/propertiesRepo';
import { requirePropertiesAdmin } from '../../../../lib/propertiesVaultAuth';
import {
  createPropertiesVaultToken,
  getPropertiesVaultCookieOptions,
} from '../../../../lib/propertiesVaultSession';
import { handleRouteError } from '../../../../lib/serverAuth';
import { validatePasswordChangeInput } from '../../../../utils/rbac';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  const { auth, response } = await requirePropertiesAdmin(request);
  if (response || !auth) return response!;

  try {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return NextResponse.json(
        { error: 'اطلاعات رمز عبور ارسال نشده است.' },
        { status: 400 }
      );
    }

    const mode = body.mode === 'setup' ? 'setup' : 'change';

    if (mode === 'setup') {
      const newPassword =
        typeof body.newPassword === 'string' ? body.newPassword : '';
      const confirmPassword =
        typeof body.confirmPassword === 'string' ? body.confirmPassword : undefined;

      if (newPassword.length < 6 || newPassword.length > 128) {
        return NextResponse.json(
          { error: 'رمز عبور بخش املاک باید بین ۶ تا ۱۲۸ کاراکتر باشد.' },
          { status: 400 }
        );
      }
      if (confirmPassword !== undefined && newPassword !== confirmPassword) {
        return NextResponse.json(
          { error: 'رمز عبور و تکرار آن یکسان نیستند.' },
          { status: 400 }
        );
      }

      const setupRes = await setupPropertyVaultPassword(
        auth.dbUserId,
        newPassword
      );
      if (setupRes.ok === false) {
        return NextResponse.json(
          {
            error:
              'رمز عبور این بخش قبلاً تنظیم شده است. برای تغییر آن از گزینهٔ تغییر رمز استفاده کنید.',
          },
          { status: 409 }
        );
      }

      const { token, expiresAt } = createPropertiesVaultToken({
        builderId: auth.dbUserId,
        passwordVersion: setupRes.passwordVersion,
      });
      const res = NextResponse.json(
        {
          ok: true,
          unlocked: true,
          expiresAt,
          token,
          message: 'رمز عبور اختصاصی بخش املاک با موفقیت تنظیم و باز شد.',
        },
        {
          headers: {
            'Cache-Control': 'no-store, no-cache, must-revalidate, private',
          },
        }
      );
      res.cookies.set({
        ...getPropertiesVaultCookieOptions(request),
        value: token,
      });
      return res;
    }

    const validated = validatePasswordChangeInput(
      body as Record<string, unknown>
    );
    if (!validated.valid || !validated.data) {
      return NextResponse.json(
        { error: validated.error ?? 'اطلاعات رمز عبور معتبر نیست.' },
        { status: 400 }
      );
    }

    const changed = await changePropertyVaultPassword({
      builderId: auth.dbUserId,
      currentPassword: validated.data.currentPassword,
      newPassword: validated.data.newPassword,
    });

    if (changed.ok === false) {
      if (changed.reason === 'not_configured') {
        return NextResponse.json(
          { error: 'ابتدا باید رمز عبور این بخش را تنظیم کنید.' },
          { status: 400 }
        );
      }
      return NextResponse.json(
        { error: 'رمز عبور فعلی بخش املاک نادرست است.' },
        { status: 400 }
      );
    }

    const { token, expiresAt } = createPropertiesVaultToken({
      builderId: auth.dbUserId,
      passwordVersion: changed.passwordVersion,
    });
    const res = NextResponse.json(
      {
        ok: true,
        unlocked: true,
        expiresAt,
        token,
        message: 'رمز عبور اختصاصی بخش املاک با موفقیت تغییر یافت.',
      },
      {
        headers: {
          'Cache-Control': 'no-store, no-cache, must-revalidate, private',
        },
      }
    );
    res.cookies.set({
      ...getPropertiesVaultCookieOptions(request),
      value: token,
    });
    return res;
  } catch (error) {
    return handleRouteError(error, 'تنظیم یا تغییر رمز بخش املاک انجام نشد.');
  }
}
