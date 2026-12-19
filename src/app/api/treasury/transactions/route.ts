import { NextRequest, NextResponse } from 'next/server';
import { listTreasuryTransactionsForUser } from '../../../../db/treasuryRepo';
import {
  handleRouteError,
  parsePositiveIntId,
  requireAuth,
} from '../../../../lib/serverAuth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const { auth, response } = await requireAuth(request, {
    anyOfSections: ['treasury', 'project_sales'],
  });
  if (response || !auth) return response!;

  try {
    const projectIdParam = request.nextUrl.searchParams.get('projectId');
    const orderIdParam = request.nextUrl.searchParams.get('orderId');
    const projectId = projectIdParam
      ? (parsePositiveIntId(projectIdParam) ?? undefined)
      : undefined;
    const orderId = orderIdParam
      ? (parsePositiveIntId(orderIdParam) ?? undefined)
      : undefined;

    const transactions = await listTreasuryTransactionsForUser(auth.dbUserId, {
      projectId,
      orderId,
      limit: 200,
    });
    return NextResponse.json({ transactions });
  } catch (error) {
    return handleRouteError(
      error,
      'خطا در دریافت سوابق تراکنش‌های متصل به فروش.'
    );
  }
}
