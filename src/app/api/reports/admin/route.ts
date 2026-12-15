import { NextRequest, NextResponse } from 'next/server';
import {
  listAdminDailyReports,
  markFilteredReportsRead,
  markReportIdsRead,
} from '../../../../db/reportsRepo';
import { recoverStaleProcessingReports } from '../../../../lib/reportAi';
import { handleRouteError, requireAuth } from '../../../../lib/serverAuth';
import {
  resolveReportDateWindow,
  type ReportRangePreset,
} from '../../../../utils/jalali';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function parsePreset(raw: string | null | undefined): ReportRangePreset {
  if (raw === '7d' || raw === '30d' || raw === 'date') return raw;
  return 'today';
}

export async function GET(request: NextRequest) {
  const { auth, response } = await requireAuth(request, {
    requireAdmin: true,
  });
  if (response || !auth) return response!;

  try {
    const sp = request.nextUrl.searchParams;
    const preset = parsePreset(sp.get('preset'));
    const dateJalali = sp.get('date') ?? undefined;
    const windowPage = Number(sp.get('windowPage') || 1);
    const page = Number(sp.get('page') || 1);
    const pageSize = Number(sp.get('pageSize') || 15);
    const authorKey = sp.get('authorKey') ?? undefined;
    const search = sp.get('search') ?? undefined;

    const result = await listAdminDailyReports({
      builderId: auth.dbUserId,
      preset,
      dateJalali,
      windowPage: Number.isFinite(windowPage) ? windowPage : 1,
      page: Number.isFinite(page) ? page : 1,
      pageSize: Number.isFinite(pageSize) ? pageSize : 15,
      authorKey,
      search,
    });

    recoverStaleProcessingReports(result.reports);

    return NextResponse.json(result);
  } catch (error) {
    return handleRouteError(error, 'خطا در دریافت گزارش‌های کاربران.');
  }
}

export async function PATCH(request: NextRequest) {
  const { auth, response } = await requireAuth(request, {
    requireAdmin: true,
  });
  if (response || !auth) return response!;

  try {
    const body = await request.json().catch(() => ({}));

    if (Array.isArray(body?.reportIds)) {
      const reportIds = body.reportIds
        .map((val: unknown) => Number(val))
        .filter((num: number) => Number.isInteger(num) && num > 0);
      const result = await markReportIdsRead({
        builderId: auth.dbUserId,
        reportIds,
        readByName: auth.displayName,
      });
      return NextResponse.json(result);
    }

    const preset = parsePreset(body?.preset);
    const dateJalali =
      typeof body?.date === 'string' ? body.date : undefined;
    const windowPage = Number(body?.windowPage || 1);
    const authorKey =
      typeof body?.authorKey === 'string' ? body.authorKey.trim() : undefined;

    const window = resolveReportDateWindow({
      preset,
      selectedDateJalali: dateJalali,
      windowPage: Number.isFinite(windowPage) ? windowPage : 1,
    });

    const result = await markFilteredReportsRead({
      builderId: auth.dbUserId,
      startDateJalali: window.startDateJalali,
      endDateJalali: window.endDateJalali,
      authorKey: authorKey || undefined,
      readByName: auth.displayName,
    });

    return NextResponse.json(result);
  } catch (error) {
    return handleRouteError(error, 'ثبت مطالعهٔ گزارش‌ها انجام نشد.');
  }
}
