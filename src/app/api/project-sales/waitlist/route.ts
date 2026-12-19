import { NextRequest, NextResponse } from 'next/server';
import {
  createWaitlistEntry,
  deleteWaitlistEntry,
  mapSalesRepoError,
  updateWaitlistEntryStatus,
} from '../../../../db/projectSalesRepo';
import {
  handleRouteError,
  parsePositiveIntId,
  requireAuth,
} from '../../../../lib/serverAuth';
import type { ProjectWaitlistStatus } from '../../../../types/app';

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
        { error: 'اطلاعات لیست انتظار ارسال نشده است.' },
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

    const buyerId =
      obj.buyerId !== undefined && obj.buyerId !== null && obj.buyerId !== ''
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
        : typeof obj.buyerPhone === 'string'
          ? obj.buyerPhone
          : null;
    const buyerInput =
      obj.buyer && typeof obj.buyer === 'object' && !Array.isArray(obj.buyer)
        ? (obj.buyer as Record<string, unknown>)
        : null;

    const result = await createWaitlistEntry({
      builderId: auth.dbUserId,
      projectId,
      rawInput: obj,
      buyerId,
      counterpartyId,
      fallbackPhone,
      buyerInput,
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
    return handleRouteError(error, 'ثبت در لیست انتظار انجام نشد.');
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
        { error: 'شناسه پروژه یا رکورد لیست انتظار نامعتبر است.' },
        { status: 400 }
      );
    }

    const status: ProjectWaitlistStatus =
      obj.status === 'waiting' ||
      obj.status === 'contacted' ||
      obj.status === 'converted' ||
      obj.status === 'canceled'
        ? obj.status
        : 'waiting';

    const entry = await updateWaitlistEntryStatus({
      builderId: auth.dbUserId,
      projectId,
      entryId,
      status,
      notes: typeof obj.notes === 'string' ? obj.notes : undefined,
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
    return handleRouteError(error, 'به‌روزرسانی لیست انتظار انجام نشد.');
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
        { error: 'شناسه پروژه یا رکورد لیست انتظار نامعتبر است.' },
        { status: 400 }
      );
    }

    const deleted = await deleteWaitlistEntry({
      builderId: auth.dbUserId,
      projectId,
      entryId,
    });
    if (!deleted) {
      return NextResponse.json(
        { error: 'رکورد لیست انتظار یافت نشد.' },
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
    return handleRouteError(error, 'حذف از لیست انتظار انجام نشد.');
  }
}
