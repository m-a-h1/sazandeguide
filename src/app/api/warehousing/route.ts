import { NextRequest, NextResponse } from 'next/server';
import { getWarehousingSnapshot } from '../../../db/warehousingRepo';
import { ensurePeriodicWarehouseSyncOncePerDay } from '../../../lib/warehousingAiEngine';
import {
  handleRouteError,
  parsePositiveIntId,
  requireAuth,
} from '../../../lib/serverAuth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const { auth, response } = await requireAuth(request, {
    anyOfSections: ['warehousing'],
  });
  if (response || !auth) return response!;

  try {
    // Non-blocking daily check for ongoing projects & alarms
    void ensurePeriodicWarehouseSyncOncePerDay(auth.dbUserId);

    const projectIdParam = request.nextUrl.searchParams.get('projectId');
    const projectId =
      projectIdParam && projectIdParam !== 'all'
        ? parsePositiveIntId(projectIdParam)
        : null;

    const snapshot = await getWarehousingSnapshot({
      builderId: auth.dbUserId,
      projectId,
    });

    return NextResponse.json(snapshot, {
      headers: { 'Cache-Control': 'no-store, private' },
    });
  } catch (error) {
    return handleRouteError(error, 'بارگذاری اطلاعات انبارداری انجام نشد.');
  }
}
