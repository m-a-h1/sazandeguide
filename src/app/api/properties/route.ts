import { NextRequest, NextResponse } from 'next/server';
import {
  createPropertyAsset,
  listPropertyAssetsWithSummary,
} from '../../../db/propertiesRepo';
import { requireUnlockedPropertiesVault } from '../../../lib/propertiesVaultAuth';
import { handleRouteError } from '../../../lib/serverAuth';
import { validatePropertyAssetInput } from '../../../utils/properties';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const { auth, expiresAt, response } =
    await requireUnlockedPropertiesVault(request);
  if (response || !auth) return response!;

  try {
    const data = await listPropertyAssetsWithSummary(auth.dbUserId);
    return NextResponse.json(
      {
        assets: data.assets,
        summary: data.summary,
        expiresAt,
      },
      {
        headers: {
          'Cache-Control': 'no-store, no-cache, must-revalidate, private',
        },
      }
    );
  } catch (error) {
    return handleRouteError(error, 'خطا در دریافت فهرست املاک و دارایی‌ها.');
  }
}

export async function POST(request: NextRequest) {
  const { auth, expiresAt, response } =
    await requireUnlockedPropertiesVault(request);
  if (response || !auth) return response!;

  try {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return NextResponse.json(
        { error: 'اطلاعات ملک یا دارایی ارسال نشده است.' },
        { status: 400 }
      );
    }

    const validated = validatePropertyAssetInput(
      body as Record<string, unknown>
    );
    if (!validated.valid || !validated.data) {
      return NextResponse.json(
        { error: validated.error ?? 'اطلاعات واردشده معتبر نیست.' },
        { status: 400 }
      );
    }

    const created = await createPropertyAsset(auth.dbUserId, validated.data);
    return NextResponse.json(
      {
        asset: created.asset,
        summary: created.summary,
        expiresAt,
      },
      {
        status: 201,
        headers: {
          'Cache-Control': 'no-store, no-cache, must-revalidate, private',
        },
      }
    );
  } catch (error) {
    return handleRouteError(error, 'ثبت ملک یا دارایی انجام نشد.');
  }
}
