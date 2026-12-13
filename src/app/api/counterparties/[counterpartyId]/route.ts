import { NextRequest, NextResponse } from 'next/server';
import {
  CounterpartyConflictError,
  CounterpartyNotFoundError,
  CounterpartyValidationError,
  deleteCounterparty,
  updateCounterparty,
} from '../../../../db/counterpartiesRepo';
import {
  handleRouteError,
  parsePositiveIntId,
  requireAuth,
} from '../../../../lib/serverAuth';
import { validateCounterpartyInput } from '../../../../utils/counterparties';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ counterpartyId: string }> }
) {
  const { auth, response } = await requireAuth(request, {
    anyOfSections: ['counterparties'],
  });
  if (response || !auth) return response!;

  try {
    const { counterpartyId: rawId } = await context.params;
    const counterpartyId = parsePositiveIntId(rawId);
    if (!counterpartyId) {
      return NextResponse.json(
        { error: 'شناسهٔ طرف‌حساب نامعتبر است.' },
        { status: 400 }
      );
    }

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json(
        { error: 'اطلاعات ویرایش طرف‌حساب ارسال نشده است.' },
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

    const counterparty = await updateCounterparty(
      auth.dbUserId,
      counterpartyId,
      checked.data
    );
    return NextResponse.json({ counterparty });
  } catch (error) {
    if (error instanceof CounterpartyNotFoundError) {
      return NextResponse.json({ error: error.message }, { status: 404 });
    }
    if (error instanceof CounterpartyValidationError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    if (error instanceof CounterpartyConflictError) {
      return NextResponse.json({ error: error.message }, { status: 409 });
    }
    return handleRouteError(error, 'خطا در ویرایش طرف‌حساب.');
  }
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ counterpartyId: string }> }
) {
  const { auth, response } = await requireAuth(request, {
    anyOfSections: ['counterparties'],
  });
  if (response || !auth) return response!;

  try {
    const { counterpartyId: rawId } = await context.params;
    const counterpartyId = parsePositiveIntId(rawId);
    if (!counterpartyId) {
      return NextResponse.json(
        { error: 'شناسهٔ طرف‌حساب نامعتبر است.' },
        { status: 400 }
      );
    }

    await deleteCounterparty(auth.dbUserId, counterpartyId);
    return NextResponse.json({ deleted: true });
  } catch (error) {
    if (error instanceof CounterpartyNotFoundError) {
      return NextResponse.json({ error: error.message }, { status: 404 });
    }
    return handleRouteError(error, 'خطا در حذف طرف‌حساب.');
  }
}
