import { NextRequest, NextResponse } from 'next/server';
import {
  deleteWarehouseMaterial,
  updateWarehouseMaterial,
} from '../../../../../db/warehousingRepo';
import {
  handleRouteError,
  parsePositiveIntId,
  requireAuth,
} from '../../../../../lib/serverAuth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ materialId: string }> }
) {
  const { auth, response } = await requireAuth(request, {
    anyOfSections: ['warehousing'],
  });
  if (response || !auth) return response!;

  try {
    const { materialId: rawId } = await context.params;
    const materialId = parsePositiveIntId(rawId);
    if (!materialId) {
      return NextResponse.json({ error: 'شناسه مصالح نامعتبر است.' }, { status: 400 });
    }

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'اطلاعات نامعتبر است.' }, { status: 400 });
    }

    const result = await updateWarehouseMaterial({
      builderId: auth.dbUserId,
      materialId,
      name: typeof body.name === 'string' ? body.name : undefined,
      category: typeof body.category === 'string' ? body.category : undefined,
      unit: typeof body.unit === 'string' ? body.unit : undefined,
      totalQuantity:
        body.totalQuantity !== undefined ? Number(body.totalQuantity) : undefined,
      location: typeof body.location === 'string' ? body.location : undefined,
      unitEstimatedPrice:
        body.unitEstimatedPrice === undefined
          ? undefined
          : body.unitEstimatedPrice === null || body.unitEstimatedPrice === ''
            ? null
            : Number(body.unitEstimatedPrice),
      notes: typeof body.notes === 'string' ? body.notes : undefined,
      updatedByName: auth.displayName || auth.username,
    });

    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }
    return NextResponse.json({ ok: true, item: result.item });
  } catch (error) {
    return handleRouteError(error, 'ویرایش موجودی انبار انجام نشد.');
  }
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ materialId: string }> }
) {
  const { auth, response } = await requireAuth(request, {
    anyOfSections: ['warehousing'],
  });
  if (response || !auth) return response!;

  try {
    const { materialId: rawId } = await context.params;
    const materialId = parsePositiveIntId(rawId);
    if (!materialId) {
      return NextResponse.json({ error: 'شناسه مصالح نامعتبر است.' }, { status: 400 });
    }

    const result = await deleteWarehouseMaterial({
      builderId: auth.dbUserId,
      materialId,
    });
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    return handleRouteError(error, 'حذف کالای انبار انجام نشد.');
  }
}
