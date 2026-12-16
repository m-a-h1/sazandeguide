import { NextRequest, NextResponse } from 'next/server';
import { getPropertyVaultStatus } from '../../../../db/propertiesRepo';
import { requirePropertiesAdmin } from '../../../../lib/propertiesVaultAuth';
import {
  clearPropertiesVaultCookies,
  extractPropertiesVaultToken,
  verifyPropertiesVaultToken,
} from '../../../../lib/propertiesVaultSession';
import { handleRouteError } from '../../../../lib/serverAuth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const { auth, response } = await requirePropertiesAdmin(request);
  if (response || !auth) return response!;

  try {
    const status = await getPropertyVaultStatus(auth.dbUserId);
    if (!status.configured) {
      const res = NextResponse.json(
        { configured: false, unlocked: false, expiresAt: null },
        {
          headers: {
            'Cache-Control': 'no-store, no-cache, must-revalidate, private',
          },
        }
      );
      clearPropertiesVaultCookies(res);
      return res;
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
          configured: true,
          unlocked: false,
          expiresAt: null,
          expired: verified.reason === 'expired',
        },
        {
          headers: {
            'Cache-Control': 'no-store, no-cache, must-revalidate, private',
          },
        }
      );
      clearPropertiesVaultCookies(res);
      return res;
    }

    return NextResponse.json(
      {
        configured: true,
        unlocked: true,
        expiresAt: verified.expiresAt,
      },
      {
        headers: {
          'Cache-Control': 'no-store, no-cache, must-revalidate, private',
        },
      }
    );
  } catch (error) {
    return handleRouteError(error, 'خطا در دریافت وضعیت امنیتی بخش املاک.');
  }
}
