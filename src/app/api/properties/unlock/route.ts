import { NextRequest, NextResponse } from 'next/server';
import { verifyAndUnlockPropertyVault } from '../../../../db/propertiesRepo';
import { requirePropertiesAdmin } from '../../../../lib/propertiesVaultAuth';
import {
  createPropertiesVaultToken,
  getPropertiesVaultCookieOptions,
} from '../../../../lib/propertiesVaultSession';
import { handleRouteError } from '../../../../lib/serverAuth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  const { auth, response } = await requirePropertiesAdmin(request);
  if (response || !auth) return response!;

  try {
    const body = await request.json().catch(() => null);
    const password =
      body && typeof body.password === 'string' ? body.password : '';
    if (!password) {
      return NextResponse.json(
        { error: 'لطفاً رمز عبور بخش املاک و دارایی‌ها را وارد کنید.' },
        { status: 400 }
      );
    }

    const verified = await verifyAndUnlockPropertyVault(
      auth.dbUserId,
      password
    );
    if (verified.ok === false) {
      if (verified.reason === 'not_configured') {
        return NextResponse.json(
          {
            error: 'هنوز رمز عبور اختصاصی این بخش تنظیم نشده است.',
            configured: false,
          },
          { status: 400 }
        );
      }
      return NextResponse.json(
        { error: 'رمز عبور بخش املاک و دارایی‌ها نادرست است.' },
        { status: 400 }
      );
    }

    const { token, expiresAt } = createPropertiesVaultToken({
      builderId: auth.dbUserId,
      passwordVersion: verified.passwordVersion,
    });

    const res = NextResponse.json(
      {
        unlocked: true,
        expiresAt,
        token,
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
    return handleRouteError(error, 'باز کردن بخش املاک انجام نشد.');
  }
}
