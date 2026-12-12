import { NextRequest, NextResponse } from 'next/server';
import { setDailyReportReadStatus } from '../../../../../db/reportsRepo';
import {
  handleRouteError,
  parsePositiveIntId,
  requireAuth,
} from '../../../../../lib/serverAuth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ reportId: string }> }
) {
  const { auth, response } = await requireAuth(request, {
    requireAdmin: true,
  });
  if (response || !auth) return response!;

  try {
    const { reportId: rawId } = await context.params;
    const reportId = parsePositiveIntId(rawId);
    if (!reportId) {
      return NextResponse.json({ error: 'شناسه گزارش معتبر نیست.' }, { status: 400 });
    }

    const body = await request.json().catch(() => ({}));
    const isRead = body?.isRead === undefined ? true : Boolean(body.isRead);

    const result = await setDailyReportReadStatus({
      builderId: auth.dbUserId,
      reportId,
      isRead,
      readByName: auth.displayName,
    });

    if (!result.report) {
      return NextResponse.json({ error: 'گزارش مورد نظر یافت نشد.' }, { status: 404 });
    }

    return NextResponse.json(result);
  } catch (error) {
    return handleRouteError(error, 'به‌روزرسانی وضعیت مطالعه گزارش انجام نشد.');
  }
}
