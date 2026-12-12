import { NextRequest, NextResponse } from 'next/server';
import { listTeamData } from '../../../db/teamRepo';
import { handleRouteError, requireAuth } from '../../../lib/serverAuth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const { auth, response } = await requireAuth(request, {
    requireAdmin: true,
  });
  if (response || !auth) return response!;

  try {
    const data = await listTeamData(auth.dbUserId);
    return NextResponse.json(data);
  } catch (error) {
    return handleRouteError(error, 'خطا در دریافت فهرست نقش‌ها و کاربران.');
  }
}
