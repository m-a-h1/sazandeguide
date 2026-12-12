import { NextRequest, NextResponse } from 'next/server';
import {
  TreasuryNotFoundError,
  updateBuilderCashBalance,
} from '../../../../db/treasuryRepo';
import { handleRouteError, requireAuth } from '../../../../lib/serverAuth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function PATCH(request: NextRequest) {
  const { auth, response } = await requireAuth(request, {
    anyOfSections: ['treasury'],
  });
  if (response || !auth) return response!;

  try {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json(
        { error: 'ساختار درخواست نامعتبر است.' },
        { status: 400 }
      );
    }

    const mode = body.mode === 'set' || body.mode === 'adjust' ? body.mode : null;
    if (!mode) {
      return NextResponse.json(
        { error: 'نوع عملیات موجودی نقدی باید تنظیم یا تعدیل باشد.' },
        { status: 400 }
      );
    }

    const amount = Number(body.amount);
    if (!Number.isFinite(amount)) {
      return NextResponse.json(
        { error: 'مبلغ واردشده معتبر نیست.' },
        { status: 400 }
      );
    }

    const cashBalance = await updateBuilderCashBalance(auth.dbUserId, {
      mode,
      amount,
    });
    return NextResponse.json({ cashBalance });
  } catch (error) {
    if (error instanceof TreasuryNotFoundError) {
      return NextResponse.json({ error: error.message }, { status: 404 });
    }
    return handleRouteError(error, 'خطا در به‌روزرسانی موجودی نقدی.');
  }
}
