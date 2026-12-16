import { NextRequest, NextResponse } from 'next/server';
import { getPropertyVaultStatus } from '../db/propertiesRepo';
import {
  clearPropertiesVaultCookies,
  extractPropertiesVaultToken,
  verifyPropertiesVaultToken,
} from './propertiesVaultSession';
import {
  handleRouteError,
  requireAuth,
  type VerifiedAuthContext,
} from './serverAuth';

export async function requirePropertiesAdmin(request: NextRequest): Promise<{
  auth: VerifiedAuthContext | null;
  response: NextResponse | null;
}> {
  const { auth, response } = await requireAuth(request, {
    requireAdmin: true,
  });
  if (response || !auth) return { auth: null, response };

  if (auth.actorType !== 'builder_admin') {
    return {
      auth: null,
      response: NextResponse.json(
        { error: 'این بخش فقط مخصوص مدیر اصلی مجموعه (ادمین) است.' },
        { status: 403 }
      ),
    };
  }
  return { auth, response: null };
}

export async function requireUnlockedPropertiesVault(
  request: NextRequest
): Promise<{
  auth: VerifiedAuthContext | null;
  expiresAt: number;
  response: NextResponse | null;
}> {
  const { auth, response } = await requirePropertiesAdmin(request);
  if (response || !auth) {
    return { auth: null, expiresAt: 0, response };
  }

  try {
    const status = await getPropertyVaultStatus(auth.dbUserId);
    if (!status.configured) {
      const res = NextResponse.json(
        {
          error: 'ابتدا باید رمز عبور اختصاصی بخش املاک و دارایی‌ها را تنظیم کنید.',
          locked: true,
          configured: false,
        },
        { status: 403 }
      );
      clearPropertiesVaultCookies(res);
      return { auth: null, expiresAt: 0, response: res };
    }

    const token = extractPropertiesVaultToken(request);
    const verified = verifyPropertiesVaultToken({
      token,
      expectedBuilderId: auth.dbUserId,
      expectedPasswordVersion: status.passwordVersion,
    });

    if (verified.valid === false) {
      const res = NextResponse.json(
        {
          error:
            verified.reason === 'expired'
              ? 'نشست ۱۰ دقیقه‌ای بخش املاک به پایان رسید. لطفاً دوباره رمز عبور این بخش را وارد کنید.'
              : 'برای دسترسی به اطلاعات املاک و دارایی‌ها، وارد کردن رمز عبور اختصاصی الزامی است.',
          locked: true,
          configured: true,
          expired: verified.reason === 'expired',
        },
        {
          status: 403,
          headers: {
            'Cache-Control': 'no-store, no-cache, must-revalidate, private',
          },
        }
      );
      clearPropertiesVaultCookies(res);
      return { auth: null, expiresAt: 0, response: res };
    }

    return { auth, expiresAt: verified.expiresAt, response: null };
  } catch (error) {
    return {
      auth: null,
      expiresAt: 0,
      response: handleRouteError(error, 'خطا در بررسی وضعیت بخش املاک.'),
    };
  }
}
