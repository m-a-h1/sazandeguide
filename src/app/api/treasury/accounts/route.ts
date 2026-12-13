import { NextRequest, NextResponse } from 'next/server';
import {
  createBankAccount,
  getTreasuryDataForUser,
  TreasuryValidationError,
} from '../../../../db/treasuryRepo';
import { handleRouteError, requireAuth } from '../../../../lib/serverAuth';
import { validateBankAccountInput } from '../../../../utils/counterparties';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const { auth, response } = await requireAuth(request, {
    anyOfSections: ['treasury'],
  });
  if (response || !auth) return response!;

  try {
    const data = await getTreasuryDataForUser(auth.dbUserId);
    return NextResponse.json({
      bankAccounts: data.bankAccounts,
      cashBalance: data.cashBalance,
    });
  } catch (error) {
    return handleRouteError(error, 'خطا در دریافت لیست حساب‌های بانکی.');
  }
}

export async function POST(request: NextRequest) {
  const { auth, response } = await requireAuth(request, {
    anyOfSections: ['treasury'],
  });
  if (response || !auth) return response!;

  try {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json(
        { error: 'اطلاعات حساب بانکی ارسال نشده است.' },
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

    const result = await createBankAccount(auth.dbUserId, checked.data);
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    if (error instanceof TreasuryValidationError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    return handleRouteError(error, 'خطا در ثبت حساب بانکی.');
  }
}
