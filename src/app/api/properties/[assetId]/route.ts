import { NextRequest, NextResponse } from 'next/server';
import {
  deletePropertyAsset,
  updatePropertyAsset,
} from '../../../../db/propertiesRepo';
import { requireUnlockedPropertiesVault } from '../../../../lib/propertiesVaultAuth';
import {
  handleRouteError,
  parsePositiveIntId,
} from '../../../../lib/serverAuth';
import { validatePropertyAssetInput } from '../../../../utils/properties';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ assetId: string }> }
) {
  const { auth, expiresAt, response } =
    await requireUnlockedPropertiesVault(request);
  if (response || !auth) return response!;

  try {
    const { assetId: rawId } = await context.params;
    const assetId = parsePositiveIntId(rawId);
    if (!assetId) {
      return NextResponse.json(
        { error: 'شناسهٔ دارایی نامعتبر است.' },
        { status: 400 }
      );
    }

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return NextResponse.json(
        { error: 'اطلاعات ویرایش ارسال نشده است.' },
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

    const updated = await updatePropertyAsset(
      auth.dbUserId,
      assetId,
      validated.data
    );
    if (!updated) {
      return NextResponse.json(
        { error: 'دارایی مورد نظر یافت نشد.' },
        { status: 404 }
      );
    }

    return NextResponse.json(
      {
        asset: updated.asset,
        summary: updated.summary,
        expiresAt,
      },
      {
        headers: {
          'Cache-Control': 'no-store, no-cache, must-revalidate, private',
        },
      }
    );
  } catch (error) {
    return handleRouteError(error, 'ویرایش اطلاعات دارایی انجام نشد.');
  }
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ assetId: string }> }
) {
  const { auth, expiresAt, response } =
    await requireUnlockedPropertiesVault(request);
  if (response || !auth) return response!;

  try {
    const { assetId: rawId } = await context.params;
    const assetId = parsePositiveIntId(rawId);
    if (!assetId) {
      return NextResponse.json(
        { error: 'شناسهٔ دارایی نامعتبر است.' },
        { status: 400 }
      );
    }

    const result = await deletePropertyAsset(auth.dbUserId, assetId);
    if (!result.deleted) {
      return NextResponse.json(
        { error: 'دارایی مورد نظر یافت نشد.' },
        { status: 404 }
      );
    }

    return NextResponse.json(
      {
        ok: true,
        summary: result.summary,
        expiresAt,
      },
      {
        headers: {
          'Cache-Control': 'no-store, no-cache, must-revalidate, private',
        },
      }
    );
  } catch (error) {
    return handleRouteError(error, 'حذف دارایی انجام نشد.');
  }
}
