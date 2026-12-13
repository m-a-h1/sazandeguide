import { NextRequest, NextResponse } from 'next/server';
import {
  deleteBankAccount,
  TreasuryNotFoundError,
  TreasuryValidationError,
  updateBankAccount,
} from '../../../../../db/treasuryRepo';
import {
  handleRouteError,
  parsePositiveIntId,
  requireAuth,
} from '../../../../../lib/serverAuth';
import { validateBankAccountInput } from '../../../../../utils/counterparties';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ accountId: string }> }
) {
  const { auth, response } = await requireAuth(request, {
    anyOfSections: ['treasury'],
  });
  if (response || !auth) return response!;

  try {
    const { accountId: rawId } = await context.params;
    const accountId = parsePositiveIntId(rawId);
    if (!accountId) {
      return NextResponse.json(
        { error: 'شناسهٔ حساب بانکی نامعتبر است.' },
        { status: 400 }
      );
    }

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json(
        { error: 'اطلاعات ویرایش حساب بانکی ارسال نشده است.' },
        { status: 400 }
      );
    }

    const checked = validateBankAccountInput(body as Record<string, unknown>);
    if (!checked.valid || !checked.data) {
      return NextResponse.json(
        { error: checked.error || 'اطلاعات حساب بانکی معتبر نیست.' },
        { status: 400 }
      );
    }

    const result = await updateBankAccount(
      auth.dbUserId,
      accountId,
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
    return handleRouteError(error, 'خطا در ویرایش حساب بانکی.');
  }
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ accountId: string }> }
) {
  const { auth, response } = await requireAuth(request, {
    anyOfSections: ['treasury'],
  });
  if (response || !auth) return response!;

  try {
    const { accountId: rawId } = await context.params;
    const accountId = parsePositiveIntId(rawId);
    if (!accountId) {
      return NextResponse.json(
        { error: 'شناسهٔ حساب بانکی نامعتبر است.' },
        { status: 400 }
      );
    }

    const result = await deleteBankAccount(auth.dbUserId, accountId);
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof TreasuryNotFoundError) {
      return NextResponse.json({ error: error.message }, { status: 404 });
    }
    return handleRouteError(error, 'خطا در حذف حساب بانکی.');
  }
}
