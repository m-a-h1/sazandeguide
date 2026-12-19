import { NextRequest, NextResponse } from 'next/server';
import {
  createBuyerAccount,
  mapSalesRepoError,
  updateBuyerAccount,
} from '../../../../db/projectSalesRepo';
import {
  handleRouteError,
  parsePositiveIntId,
  requireAuth,
} from '../../../../lib/serverAuth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  const { auth, response } = await requireAuth(request, {
    anyOfSections: ['project_sales'],
  });
  if (response || !auth) return response!;

  try {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return NextResponse.json(
        { error: 'اطلاعات خریدار ارسال نشده است.' },
        { status: 400 }
      );
    }

    const buyer = await createBuyerAccount(
      auth.dbUserId,
      body as Record<string, unknown>
    );
    return NextResponse.json({ buyer }, { status: 201 });
  } catch (error) {
    const mapped = mapSalesRepoError(error);
    if (mapped) {
      return NextResponse.json(
        { error: mapped.message },
        { status: mapped.status }
      );
    }
    return handleRouteError(error, 'خطا در ثبت حساب خریدار.');
  }
}

export async function PATCH(request: NextRequest) {
  const { auth, response } = await requireAuth(request, {
    anyOfSections: ['project_sales'],
  });
  if (response || !auth) return response!;

  try {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return NextResponse.json(
        { error: 'اطلاعات ویرایش خریدار نامعتبر است.' },
        { status: 400 }
      );
    }
    const obj = body as Record<string, unknown>;
    const buyerId = parsePositiveIntId(String(obj.buyerId ?? ''));
    if (!buyerId) {
      return NextResponse.json(
        { error: 'شناسه خریدار نامعتبر است.' },
        { status: 400 }
      );
    }

    const buyer = await updateBuyerAccount(auth.dbUserId, buyerId, obj);
    return NextResponse.json({ buyer });
  } catch (error) {
    const mapped = mapSalesRepoError(error);
    if (mapped) {
      return NextResponse.json(
        { error: mapped.message },
        { status: mapped.status }
      );
    }
    return handleRouteError(error, 'خطا در ویرایش حساب خریدار.');
  }
}
