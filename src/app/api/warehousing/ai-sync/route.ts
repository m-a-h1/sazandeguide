import { NextRequest, NextResponse } from 'next/server';
import { syncPeriodicWarehouseMaterialsAndAlarms } from '../../../../lib/warehousingAiEngine';
import {
  handleRouteError,
  parsePositiveIntId,
  requireAuth,
} from '../../../../lib/serverAuth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  const { auth, response } = await requireAuth(request, {
    anyOfSections: ['warehousing'],
  });
  if (response || !auth) return response!;

  try {
    const body = await request.json().catch(() => ({}));
    const projectId =
      body && typeof body === 'object' && body.projectId && body.projectId !== 'all'
        ? parsePositiveIntId(String(body.projectId))
        : null;

    const result = await syncPeriodicWarehouseMaterialsAndAlarms({
      builderId: auth.dbUserId,
      projectId,
      trigger: 'manual',
      useAiModel: true,
    });

    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    return handleRouteError(error, 'اجرای بررسی هوشمند مصالح و هشدارها انجام نشد.');
  }
}
