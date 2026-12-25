import { NextRequest, NextResponse } from 'next/server';
import {
  createSellQueueEntry,
  deleteSellQueueEntry,
  mapSalesRepoError,
  updateSellQueueEntry,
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
        { error: 'اطلاعات صف فروش ارسال نشده است.' },
        { status: 400 }
      );
    }
    const obj = body as Record<string, unknown>;
    const projectId = parsePositiveIntId(String(obj.projectId ?? ''));
    if (!projectId) {
      return NextResponse.json(
        { error: 'شناسه پروژه نامعتبر است.' },
        { status: 400 }
      );
    }

    const sellerId =
      obj.sellerId !== undefined && obj.sellerId !== null && obj.sellerId !== ''
        ? parsePositiveIntId(String(obj.sellerId))
        : obj.buyerId !== undefined && obj.buyerId !== null && obj.buyerId !== ''
          ? parsePositiveIntId(String(obj.buyerId))
          : null;
    const counterpartyId =
      obj.counterpartyId !== undefined &&
      obj.counterpartyId !== null &&
      obj.counterpartyId !== ''
        ? parsePositiveIntId(String(obj.counterpartyId))
        : null;
    const fallbackPhone =
      typeof obj.fallbackPhone === 'string'
        ? obj.fallbackPhone
        : typeof obj.sellerPhone === 'string'
          ? obj.sellerPhone
          : null;
    const sellerInput =
      obj.seller && typeof obj.seller === 'object' && !Array.isArray(obj.seller)
        ? (obj.seller as Record<string, unknown>)
        : obj.buyer && typeof obj.buyer === 'object' && !Array.isArray(obj.buyer)
          ? (obj.buyer as Record<string, unknown>)
          : null;

    const result = await createSellQueueEntry({
      builderId: auth.dbUserId,
      projectId,
      rawInput: obj,
      sellerId,
      counterpartyId,
      fallbackPhone,
      sellerInput,
    });
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    const mapped = mapSalesRepoError(error);
    if (mapped) {
      return NextResponse.json(
        { error: mapped.message },
        { status: mapped.status }
      );
    }
    return handleRouteError(error, 'ثبت در صف فروش انجام نشد.');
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
        { error: 'اطلاعات درخواست نامعتبر است.' },
        { status: 400 }
      );
    }
    const obj = body as Record<string, unknown>;
    const projectId = parsePositiveIntId(String(obj.projectId ?? ''));
    const entryId = parsePositiveIntId(String(obj.entryId ?? ''));
    if (!projectId || !entryId) {
      return NextResponse.json(
        { error: 'شناسه پروژه یا رکورد صف فروش نامعتبر است.' },
        { status: 400 }
      );
    }

    const entry = await updateSellQueueEntry({
      builderId: auth.dbUserId,
      projectId,
      entryId,
      rawInput: obj,
    });
    return NextResponse.json({ entry });
  } catch (error) {
    const mapped = mapSalesRepoError(error);
    if (mapped) {
      return NextResponse.json(
        { error: mapped.message },
        { status: mapped.status }
      );
    }
    return handleRouteError(error, 'به‌روزرسانی صف فروش انجام نشد.');
  }
}

export async function DELETE(request: NextRequest) {
  const { auth, response } = await requireAuth(request, {
    anyOfSections: ['project_sales'],
  });
  if (response || !auth) return response!;

  try {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return NextResponse.json(
        { error: 'اطلاعات درخواست نامعتبر است.' },
        { status: 400 }
      );
    }
    const obj = body as Record<string, unknown>;
    const projectId = parsePositiveIntId(String(obj.projectId ?? ''));
    const entryId = parsePositiveIntId(String(obj.entryId ?? ''));
    if (!projectId || !entryId) {
      return NextResponse.json(
        { error: 'شناسه پروژه یا رکورد صف فروش نامعتبر است.' },
        { status: 400 }
      );
    }

    const deleted = await deleteSellQueueEntry({
      builderId: auth.dbUserId,
      projectId,
      entryId,
    });
    if (!deleted) {
      return NextResponse.json(
        { error: 'رکورد صف فروش یافت نشد.' },
        { status: 404 }
      );
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    const mapped = mapSalesRepoError(error);
    if (mapped) {
      return NextResponse.json(
        { error: mapped.message },
        { status: mapped.status }
      );
    }
    return handleRouteError(error, 'حذف از صف فروش انجام نشد.');
  }
}
