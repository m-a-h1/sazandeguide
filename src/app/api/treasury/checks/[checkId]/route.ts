import { NextRequest, NextResponse } from 'next/server';
import {
  deleteTreasuryCheck,
  getTreasuryCheckById,
  TreasuryNotFoundError,
  TreasuryValidationError,
  updateTreasuryCheck,
} from '../../../../../db/treasuryRepo';
import {
  handleRouteError,
  parsePositiveIntId,
  requireAuth,
} from '../../../../../lib/serverAuth';
import { validateCheckInput } from '../../../../../utils/treasury';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ checkId: string }> }
) {
  const { auth, response } = await requireAuth(request, {
    anyOfSections: ['treasury'],
  });
  if (response || !auth) return response!;

  try {
    const { checkId: rawCheckId } = await context.params;
    const checkId = parsePositiveIntId(rawCheckId);
    if (!checkId) {
      return NextResponse.json(
        { error: 'شناسهٔ چک نامعتبر است.' },
        { status: 400 }
      );
    }

    const existing = await getTreasuryCheckById(auth.dbUserId, checkId);
    if (!existing) {
      return NextResponse.json(
        { error: 'چک مورد نظر یافت نشد.' },
        { status: 404 }
      );
    }

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json(
        { error: 'اطلاعات ویرایش چک ارسال نشده است.' },
        { status: 400 }
      );
    }

    const raw = body as Record<string, unknown>;
    const merged: Record<string, unknown> = {
      direction: raw.direction !== undefined ? raw.direction : existing.direction,
      checkNumber:
        raw.checkNumber !== undefined ? raw.checkNumber : existing.checkNumber,
      sayadId: raw.sayadId !== undefined ? raw.sayadId : existing.sayadId,
      bankName: raw.bankName !== undefined ? raw.bankName : existing.bankName,
      branch: raw.branch !== undefined ? raw.branch : existing.branch,
      bankAccountId:
        raw.bankAccountId !== undefined
          ? raw.bankAccountId
          : existing.bankAccountId,
      bankAccountName:
        raw.bankAccountName !== undefined
          ? raw.bankAccountName
          : existing.bankAccountName,
      amount: raw.amount !== undefined ? raw.amount : existing.amount,
      issueDateJalali:
        raw.issueDateJalali !== undefined
          ? raw.issueDateJalali
          : existing.issueDateJalali,
      dueDateJalali:
        raw.dueDateJalali !== undefined
          ? raw.dueDateJalali
          : existing.dueDateJalali,
      settlementDateJalali:
        raw.settlementDateJalali !== undefined
          ? raw.settlementDateJalali
          : existing.settlementDateJalali,
      partyId: raw.partyId !== undefined ? raw.partyId : existing.partyId,
      partyName:
        raw.partyName !== undefined ? raw.partyName : existing.partyName,
      projectId:
        raw.projectId !== undefined ? raw.projectId : existing.projectId,
      categoryName:
        raw.categoryName !== undefined ? raw.categoryName : existing.categoryName,
      status: raw.status !== undefined ? raw.status : existing.status,
      transferredTo:
        raw.transferredTo !== undefined
          ? raw.transferredTo
          : existing.transferredTo,
      description:
        raw.description !== undefined ? raw.description : existing.description,
    };

    const checked = validateCheckInput(merged);
    if (!checked.valid || !checked.data) {
      return NextResponse.json(
        { error: checked.error || 'اطلاعات چک معتبر نیست.' },
        { status: 400 }
      );
    }

    const result = await updateTreasuryCheck(
      auth.dbUserId,
      checkId,
      checked.data
    );
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof TreasuryNotFoundError) {
      return NextResponse.json({ error: error.message }, { status: 404 });
    }
    if (error instanceof TreasuryValidationError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    return handleRouteError(error, 'خطا در ویرایش چک.');
  }
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ checkId: string }> }
) {
  const { auth, response } = await requireAuth(request, {
    anyOfSections: ['treasury'],
  });
  if (response || !auth) return response!;

  try {
    const { checkId: rawCheckId } = await context.params;
    const checkId = parsePositiveIntId(rawCheckId);
    if (!checkId) {
      return NextResponse.json(
        { error: 'شناسهٔ چک نامعتبر است.' },
        { status: 400 }
      );
    }

    const result = await deleteTreasuryCheck(auth.dbUserId, checkId);
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof TreasuryNotFoundError) {
      return NextResponse.json({ error: error.message }, { status: 404 });
    }
    return handleRouteError(error, 'خطا در حذف چک.');
  }
}
