import { NextRequest, NextResponse } from 'next/server';
import { listBalanceLogsForUser } from '../../../../db/treasuryRepo';
import {
  handleRouteError,
  parsePositiveIntId,
  requireAuth,
} from '../../../../lib/serverAuth';
import type { BalanceLogSource } from '../../../../types/app';
import { BALANCE_LOG_SOURCE_LABELS } from '../../../../utils/balanceLog';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const { auth, response } = await requireAuth(request, {
    anyOfSections: ['treasury', 'project_sales'],
  });
  if (response || !auth) return response!;

  try {
    const rawSource = request.nextUrl.searchParams.get('source') ?? '';
    const source =
      rawSource && rawSource in BALANCE_LOG_SOURCE_LABELS
        ? (rawSource as BalanceLogSource)
        : undefined;

    const rawBankId = request.nextUrl.searchParams.get('bankAccountId');
    const bankAccountId = rawBankId
      ? (parsePositiveIntId(rawBankId) ?? undefined)
      : undefined;

    const rawLimit = Number(request.nextUrl.searchParams.get('limit') ?? 250);
    const limit = Number.isFinite(rawLimit)
      ? Math.min(Math.max(Math.round(rawLimit), 1), 500)
      : 250;

    const logs = await listBalanceLogsForUser(auth.dbUserId, {
      source,
      bankAccountId,
      limit,
    });
    return NextResponse.json({ logs });
  } catch (error) {
    return handleRouteError(error, 'خطا در دریافت گزارش تغییرات موجودی.');
  }
}
