import { NextRequest, NextResponse } from 'next/server';
import {
  createTreasuryInvoice,
  getTreasuryDataForUser,
  TreasuryValidationError,
} from '../../../../db/treasuryRepo';
import { handleRouteError, requireAuth } from '../../../../lib/serverAuth';
import { validateInvoiceInput } from '../../../../utils/treasury';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const { auth, response } = await requireAuth(request, {
    anyOfSections: ['treasury'],
  });
  if (response || !auth) return response!;

  try {
    const data = await getTreasuryDataForUser(auth.dbUserId);
    return NextResponse.json({ invoices: data.invoices });
  } catch (error) {
    return handleRouteError(error, 'خطا در دریافت لیست فاکتورها و قراردادها.');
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
        { error: 'اطلاعات فاکتور ارسال نشده است.' },
        { status: 400 }
      );
    }

    const checked = validateInvoiceInput(body as Record<string, unknown>);
    if (!checked.valid || !checked.data) {
      return NextResponse.json(
        { error: checked.error || 'اطلاعات فاکتور معتبر نیست.' },
        { status: 400 }
      );
    }

    const invoice = await createTreasuryInvoice(auth.dbUserId, checked.data);
    return NextResponse.json({ invoice }, { status: 201 });
  } catch (error) {
    if (error instanceof TreasuryValidationError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    return handleRouteError(error, 'خطا در ثبت فاکتور یا قرارداد.');
  }
}
