import { NextRequest, NextResponse } from 'next/server';
import {
  addPaymentToTreasuryInvoice,
  TreasuryNotFoundError,
  TreasuryValidationError,
} from '../../../../../../db/treasuryRepo';
import {
  handleRouteError,
  parsePositiveIntId,
  requireAuth,
} from '../../../../../../lib/serverAuth';
import { validateInvoicePaymentInput } from '../../../../../../utils/treasury';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ invoiceId: string }> }
) {
  const { auth, response } = await requireAuth(request, {
    anyOfSections: ['treasury'],
  });
  if (response || !auth) return response!;

  try {
    const { invoiceId: rawInvoiceId } = await context.params;
    const invoiceId = parsePositiveIntId(rawInvoiceId);
    if (!invoiceId) {
      return NextResponse.json(
        { error: 'شناسهٔ فاکتور نامعتبر است.' },
        { status: 400 }
      );
    }

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json(
        { error: 'اطلاعات پرداخت ارسال نشده است.' },
        { status: 400 }
      );
    }

    const checked = validateInvoicePaymentInput(body as Record<string, unknown>);
    if (!checked.valid || !checked.data) {
      return NextResponse.json(
        { error: checked.error || 'اطلاعات پرداخت معتبر نیست.' },
        { status: 400 }
      );
    }

    const result = await addPaymentToTreasuryInvoice(
      auth.dbUserId,
      invoiceId,
      checked.data
    );
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    if (error instanceof TreasuryNotFoundError) {
      return NextResponse.json({ error: error.message }, { status: 404 });
    }
    if (error instanceof TreasuryValidationError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    return handleRouteError(error, 'خطا در ثبت پرداخت مرحله‌ای.');
  }
}
