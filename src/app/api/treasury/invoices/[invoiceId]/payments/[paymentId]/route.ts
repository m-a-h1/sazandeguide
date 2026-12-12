import { NextRequest, NextResponse } from 'next/server';
import {
  deletePaymentFromTreasuryInvoice,
  TreasuryNotFoundError,
} from '../../../../../../../db/treasuryRepo';
import {
  handleRouteError,
  parsePositiveIntId,
  requireAuth,
} from '../../../../../../../lib/serverAuth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ invoiceId: string; paymentId: string }> }
) {
  const { auth, response } = await requireAuth(request, {
    anyOfSections: ['treasury'],
  });
  if (response || !auth) return response!;

  try {
    const { invoiceId: rawInvoiceId, paymentId: rawPaymentId } =
      await context.params;
    const invoiceId = parsePositiveIntId(rawInvoiceId);
    const paymentId = parsePositiveIntId(rawPaymentId);
    if (!invoiceId || !paymentId) {
      return NextResponse.json(
        { error: 'شناسهٔ فاکتور یا پرداخت نامعتبر است.' },
        { status: 400 }
      );
    }

    const result = await deletePaymentFromTreasuryInvoice(
      auth.dbUserId,
      invoiceId,
      paymentId
    );
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof TreasuryNotFoundError) {
      return NextResponse.json({ error: error.message }, { status: 404 });
    }
    return handleRouteError(error, 'خطا در حذف ردیف پرداخت.');
  }
}
