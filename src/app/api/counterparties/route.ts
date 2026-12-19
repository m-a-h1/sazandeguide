import { NextRequest, NextResponse } from 'next/server';
import {
  CounterpartyConflictError,
  CounterpartyValidationError,
  createCounterparty,
  getCounterpartiesDataForUser,
} from '../../../db/counterpartiesRepo';
import { handleRouteError, requireAuth } from '../../../lib/serverAuth';
import { validateCounterpartyInput } from '../../../utils/counterparties';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const { auth, response } = await requireAuth(request, {
    anyOfSections: ['counterparties', 'treasury', 'project_sales'],
  });
  if (response || !auth) return response!;

  try {
    const data = await getCounterpartiesDataForUser(auth.dbUserId);
    return NextResponse.json(data);
  } catch (error) {
    return handleRouteError(error, 'خطا در دریافت لیست طرف‌حساب‌ها.');
  }
}

export async function POST(request: NextRequest) {
  const { auth, response } = await requireAuth(request, {
    anyOfSections: ['counterparties'],
  });
  if (response || !auth) return response!;

  try {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json(
        { error: 'اطلاعات طرف‌حساب ارسال نشده است.' },
        { status: 400 }
      );
    }

    const checked = validateCounterpartyInput(body as Record<string, unknown>);
    if (!checked.valid || !checked.data) {
      return NextResponse.json(
        { error: checked.error || 'اطلاعات طرف‌حساب معتبر نیست.' },
        { status: 400 }
      );
    }

    const counterparty = await createCounterparty(auth.dbUserId, checked.data);
    return NextResponse.json({ counterparty }, { status: 201 });
  } catch (error) {
    if (error instanceof CounterpartyValidationError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    if (error instanceof CounterpartyConflictError) {
      return NextResponse.json({ error: error.message }, { status: 409 });
    }
    return handleRouteError(error, 'خطا در ثبت طرف‌حساب.');
  }
}
