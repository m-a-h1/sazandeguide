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

    let bankAccountId: number | null = null;
    if (
      body.bankAccountId !== undefined &&
      body.bankAccountId !== null &&
      body.bankAccountId !== ''
    ) {
      const parsedId = Number(body.bankAccountId);
      if (!Number.isInteger(parsedId) || parsedId <= 0) {
        return NextResponse.json(
          { error: 'شناسهٔ حساب بانکی انتخاب‌شده معتبر نیست.' },
          { status: 400 }
        );
      }
      bankAccountId = parsedId;
    }

    const note = typeof body.note === 'string' ? body.note.slice(0, 200) : '';
    const result = await updateBuilderCashBalance(auth.dbUserId, {
      mode,
      amount,
      bankAccountId,
      actorName: auth.displayName || auth.username || '',
      note,
    });
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof TreasuryNotFoundError) {
      return NextResponse.json({ error: error.message }, { status: 404 });
    }
    return handleRouteError(error, 'خطا در به‌روزرسانی موجودی نقدی.');
  }
}
