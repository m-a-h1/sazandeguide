import { NextRequest, NextResponse } from 'next/server';
import {
  createTreasuryCheck,
  getTreasuryDataForUser,
  TreasuryValidationError,
} from '../../../../db/treasuryRepo';
import { handleRouteError, requireAuth } from '../../../../lib/serverAuth';
import { syncTreasuryCheckAlarmsForBuilder } from '../../../../lib/treasuryCheckAlerts';
import { validateCheckInput } from '../../../../utils/treasury';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const { auth, response } = await requireAuth(request, {
    anyOfSections: ['treasury'],
  });
  if (response || !auth) return response!;

  try {
    void syncTreasuryCheckAlarmsForBuilder(auth.dbUserId).catch(() => {});
    const data = await getTreasuryDataForUser(auth.dbUserId);
    return NextResponse.json({
      cashBalance: data.cashBalance,
      bankAccounts: data.bankAccounts,
      checks: data.checks,
    });
  } catch (error) {
    return handleRouteError(error, 'خطا در دریافت لیست چک‌ها.');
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
        { error: 'اطلاعات چک ارسال نشده است.' },
        { status: 400 }
      );
    }

    const checked = validateCheckInput(body as Record<string, unknown>);
    if (!checked.valid || !checked.data) {
      return NextResponse.json(
        { error: checked.error || 'اطلاعات چک معتبر نیست.' },
        { status: 400 }
      );
    }

    const result = await createTreasuryCheck(auth.dbUserId, checked.data);
    void syncTreasuryCheckAlarmsForBuilder(auth.dbUserId, { force: true }).catch(() => {});
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    if (error instanceof TreasuryValidationError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    return handleRouteError(error, 'خطا در ثبت چک.');
  }
}
