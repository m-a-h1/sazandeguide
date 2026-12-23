import { NextRequest, NextResponse } from 'next/server';
import { createWarehouseMaterial } from '../../../../db/warehousingRepo';
import { handleRouteError, requireAuth } from '../../../../lib/serverAuth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  const { auth, response } = await requireAuth(request, {
    anyOfSections: ['warehousing'],
  });
  if (response || !auth) return response!;

  try {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'اطلاعات نامعتبر است.' }, { status: 400 });
    }

    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (name.length < 2 || name.length > 140) {
      return NextResponse.json(
        { error: 'نام مصالح باید بین ۲ تا ۱۴۰ کاراکتر باشد.' },
        { status: 400 }
      );
    }

    const totalQuantity = Number(body.totalQuantity);
    if (!Number.isFinite(totalQuantity) || totalQuantity < 0) {
      return NextResponse.json(
        { error: 'مقدار موجودی انبار باید عددی صفر یا مثبت باشد.' },
        { status: 400 }
      );
    }

    const unitEstimatedPriceRaw = body.unitEstimatedPrice;
    const unitEstimatedPrice =
      unitEstimatedPriceRaw === null ||
      unitEstimatedPriceRaw === undefined ||
      unitEstimatedPriceRaw === ''
        ? null
        : Number(unitEstimatedPriceRaw);

    const item = await createWarehouseMaterial({
      builderId: auth.dbUserId,
      name,
      category: typeof body.category === 'string' ? body.category : 'سایر مصالح',
      unit: typeof body.unit === 'string' ? body.unit : 'عدد',
      totalQuantity,
      location:
        typeof body.location === 'string' ? body.location : 'انبار مرکزی',
      unitEstimatedPrice:
        unitEstimatedPrice !== null && Number.isFinite(unitEstimatedPrice)
          ? unitEstimatedPrice
          : null,
      notes: typeof body.notes === 'string' ? body.notes : '',
      updatedByName: auth.displayName || auth.username,
      source: 'manual',
    });

    return NextResponse.json({ ok: true, item }, { status: 201 });
  } catch (error) {
    return handleRouteError(error, 'ثبت موجودی انبار انجام نشد.');
  }
}
