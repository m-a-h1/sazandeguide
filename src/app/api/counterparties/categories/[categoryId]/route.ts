import { NextRequest, NextResponse } from 'next/server';
import {
  CounterpartyConflictError,
  CounterpartyNotFoundError,
  CounterpartyValidationError,
  deleteCounterpartyCategory,
  updateCounterpartyCategory,
} from '../../../../../db/counterpartiesRepo';
import {
  handleRouteError,
  parsePositiveIntId,
  requireAuth,
} from '../../../../../lib/serverAuth';
import { validateCounterpartyCategoryInput } from '../../../../../utils/counterparties';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ categoryId: string }> }
) {
  const { auth, response } = await requireAuth(request, {
    anyOfSections: ['counterparties'],
  });
  if (response || !auth) return response!;

  try {
    const { categoryId: rawId } = await context.params;
    const categoryId = parsePositiveIntId(rawId);
    if (!categoryId) {
      return NextResponse.json(
        { error: 'شناسهٔ دسته‌بندی نامعتبر است.' },
        { status: 400 }
      );
    }

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json(
        { error: 'اطلاعات ویرایش دسته‌بندی ارسال نشده است.' },
        { status: 400 }
      );
    }

    const checked = validateCounterpartyCategoryInput(
      body as Record<string, unknown>
    );
    if (!checked.valid || !checked.data) {
      return NextResponse.json(
        { error: checked.error || 'اطلاعات دسته‌بندی معتبر نیست.' },
        { status: 400 }
      );
    }

    const category = await updateCounterpartyCategory(
      auth.dbUserId,
      categoryId,
      checked.data
    );
    return NextResponse.json({ category });
  } catch (error) {
    if (error instanceof CounterpartyNotFoundError) {
      return NextResponse.json({ error: error.message }, { status: 404 });
    }
    if (error instanceof CounterpartyConflictError) {
      return NextResponse.json({ error: error.message }, { status: 409 });
    }
    return handleRouteError(error, 'خطا در ویرایش دسته‌بندی.');
  }
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ categoryId: string }> }
) {
  const { auth, response } = await requireAuth(request, {
    anyOfSections: ['counterparties'],
  });
  if (response || !auth) return response!;

  try {
    const { categoryId: rawId } = await context.params;
    const categoryId = parsePositiveIntId(rawId);
    if (!categoryId) {
      return NextResponse.json(
        { error: 'شناسهٔ دسته‌بندی نامعتبر است.' },
        { status: 400 }
      );
    }

    const body = await request.json().catch(() => null);
    let targetCategoryId: number | null = null;
    if (body && typeof body === 'object' && body.targetCategoryId) {
      const parsed = Number(body.targetCategoryId);
      if (Number.isInteger(parsed) && parsed > 0) {
        targetCategoryId = parsed;
      }
    }

    await deleteCounterpartyCategory(
      auth.dbUserId,
      categoryId,
      targetCategoryId
    );
    return NextResponse.json({ deleted: true });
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
    return handleRouteError(error, 'خطا در حذف دسته‌بندی.');
  }
}
