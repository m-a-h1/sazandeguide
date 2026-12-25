import { NextRequest, NextResponse } from 'next/server';
import {
  cancelProjectSaleOrder,
  completeProjectSaleOrderStep,
  createProjectSaleOrder,
  deleteProjectSaleOrder,
  mapSalesRepoError,
  updateProjectSaleOrderContract,
  updateProjectSaleOrderPayment,
} from '../../../../db/projectSalesRepo';
import {
  handleRouteError,
  parsePositiveIntId,
  requireAuth,
} from '../../../../lib/serverAuth';
import { syncTreasuryCheckAlarmsForBuilder } from '../../../../lib/treasuryCheckAlerts';
import type { ProjectSalePaymentStatus } from '../../../../types/app';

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
        { error: 'اطلاعات ثبت فروش ارسال نشده است.' },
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
    const waitlistEntryId =
      obj.waitlistEntryId !== undefined &&
      obj.waitlistEntryId !== null &&
      obj.waitlistEntryId !== ''
        ? parsePositiveIntId(String(obj.waitlistEntryId))
        : null;

    const buyerInput =
      obj.buyer && typeof obj.buyer === 'object' && !Array.isArray(obj.buyer)
        ? (obj.buyer as Record<string, unknown>)
        : null;
    const bankAccountId =
      obj.bankAccountId !== undefined &&
      obj.bankAccountId !== null &&
      obj.bankAccountId !== ''
        ? parsePositiveIntId(String(obj.bankAccountId))
        : null;

    const result = await createProjectSaleOrder({
      builderId: auth.dbUserId,
      projectId,
      rawInput: obj,
      buyerId,
      counterpartyId,
      fallbackPhone,
      buyerInput,
      waitlistEntryId,
      bankAccountId,
    });

    void syncTreasuryCheckAlarmsForBuilder(auth.dbUserId, { force: true }).catch(
      () => {}
    );
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    const mapped = mapSalesRepoError(error);
    if (mapped) {
      return NextResponse.json(
        { error: mapped.message },
        { status: mapped.status }
      );
    }
    return handleRouteError(error, 'ثبت فروش انجام نشد.');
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
    const orderId = parsePositiveIntId(String(obj.orderId ?? ''));
    if (!projectId || !orderId) {
      return NextResponse.json(
        { error: 'شناسه پروژه یا قرارداد نامعتبر است.' },
        { status: 400 }
      );
    }

    if (obj.action === 'cancel') {
      const result = await cancelProjectSaleOrder({
        builderId: auth.dbUserId,
        projectId,
        orderId,
        actorName: auth.displayName || auth.username || '',
      });
      return NextResponse.json(result);
    }

    const bankAccountId =
      obj.bankAccountId !== undefined &&
      obj.bankAccountId !== null &&
      obj.bankAccountId !== ''
        ? parsePositiveIntId(String(obj.bankAccountId))
        : null;

    if (obj.action === 'complete_step') {
      const stepId = parsePositiveIntId(String(obj.stepId ?? ''));
      if (!stepId) {
        return NextResponse.json(
          { error: 'شناسه مرحله پرداخت نامعتبر است.' },
          { status: 400 }
        );
      }
      const order = await completeProjectSaleOrderStep({
        builderId: auth.dbUserId,
        projectId,
        orderId,
        stepId,
        paidDateJalali:
          typeof obj.paidDateJalali === 'string'
            ? obj.paidDateJalali
            : undefined,
        bankAccountId,
      });
      return NextResponse.json({ order });
    }

    if (obj.action === 'edit_contract') {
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
      const result = await updateProjectSaleOrderContract({
        builderId: auth.dbUserId,
        projectId,
        orderId,
        rawInput: obj,
        buyerId,
        counterpartyId,
        fallbackPhone,
        bankAccountId,
        actorName: auth.displayName || auth.username || '',
      });
      void syncTreasuryCheckAlarmsForBuilder(auth.dbUserId, { force: true }).catch(
        () => {}
      );
      return NextResponse.json(result);
    }

    const paymentStatus: ProjectSalePaymentStatus =
      obj.paymentStatus === 'paid' ||
      obj.paymentStatus === 'partial' ||
      obj.paymentStatus === 'pending'
        ? obj.paymentStatus
        : 'partial';
    const paidAmount = Number(obj.paidAmount ?? 0);

    const order = await updateProjectSaleOrderPayment({
      builderId: auth.dbUserId,
      projectId,
      orderId,
      paidAmount,
      paymentStatus,
      paymentSteps: Array.isArray(obj.paymentSteps)
        ? obj.paymentSteps
        : undefined,
      notes: typeof obj.notes === 'string' ? obj.notes : undefined,
      bankAccountId,
      actorName: auth.displayName || auth.username || '',
    });
    void syncTreasuryCheckAlarmsForBuilder(auth.dbUserId, { force: true }).catch(
      () => {}
    );
    return NextResponse.json({ order });
  } catch (error) {
    const mapped = mapSalesRepoError(error);
    if (mapped) {
      return NextResponse.json(
        { error: mapped.message },
        { status: mapped.status }
      );
    }
    return handleRouteError(error, 'به‌روزرسانی قرارداد انجام نشد.');
  }
}

export async function DELETE(request: NextRequest) {
  const { auth, response } = await requireAuth(request, {
    anyOfSections: ['project_sales'],
  });
  if (response || !auth) return response!;

  try {
    const body = await request.json().catch(() => null);
    const obj = (body && typeof body === 'object' ? body : {}) as Record<
      string,
      unknown
    >;
    const projectId = parsePositiveIntId(
      String(obj.projectId ?? request.nextUrl.searchParams.get('projectId') ?? '')
    );
    const orderId = parsePositiveIntId(
      String(obj.orderId ?? request.nextUrl.searchParams.get('orderId') ?? '')
    );
    if (!projectId || !orderId) {
      return NextResponse.json(
        { error: 'شناسه پروژه یا قرارداد نامعتبر است.' },
        { status: 400 }
      );
    }

    const result = await deleteProjectSaleOrder({
      builderId: auth.dbUserId,
      projectId,
      orderId,
      actorName: auth.displayName || auth.username || '',
    });
    return NextResponse.json(result);
  } catch (error) {
    const mapped = mapSalesRepoError(error);
    if (mapped) {
      return NextResponse.json(
        { error: mapped.message },
        { status: mapped.status }
      );
    }
    return handleRouteError(error, 'حذف قرارداد انجام نشد.');
  }
}
