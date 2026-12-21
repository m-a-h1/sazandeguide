import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import {
  runDailyReviewForAllActiveProjects,
  runProjectDailyReview,
} from '../../../../../lib/executiveAssistantEngine';
import {
  handleRouteError,
  parsePositiveIntId,
  requireAuth,
} from '../../../../../lib/serverAuth';
import { BuilderModel } from '../../../../../models/Builder';
import { connectToDatabase } from '../../../../../lib/mongodb';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function isValidCronSecret(request: NextRequest): boolean {
  const configured = (process.env.CRON_SECRET ?? '').trim();
  if (!configured) return false;
  const header = (request.headers.get('authorization') ?? '').trim();
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token) return false;
  const a = Buffer.from(token);
  const b = Buffer.from(configured);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}));
  const projectId =
    body?.projectId !== undefined && body?.projectId !== null
      ? parsePositiveIntId(String(body.projectId))
      : null;

  // Allow scheduled cloud cron jobs via CRON_SECRET OR signed-in workspace admin
  if (isValidCronSecret(request)) {
    try {
      await connectToDatabase();
      const builders = await BuilderModel.find({ isActive: true })
        .select({ id: 1 })
        .lean();
      const allResults = [];
      for (const b of builders) {
        const res = await runDailyReviewForAllActiveProjects({
          builderId: b.id,
          trigger: 'daily',
        });
        allResults.push({ builderId: b.id, projects: res });
      }
      return NextResponse.json({ ok: true, results: allResults });
    } catch (error) {
      return handleRouteError(error, 'اجرای بررسی روزانه زمان‌بندی‌شده انجام نشد.');
    }
  }

  const { auth, response } = await requireAuth(request, {
    anyOfSections: ['build_process'],
  });
  if (response || !auth) return response!;

  try {
    if (projectId) {
      const result = await runProjectDailyReview({
        builderId: auth.dbUserId,
        projectId,
        trigger: 'manual',
      });
      return NextResponse.json({ ok: true, result });
    }

    const results = await runDailyReviewForAllActiveProjects({
      builderId: auth.dbUserId,
      trigger: 'manual',
    });
    return NextResponse.json({ ok: true, results });
  } catch (error) {
    return handleRouteError(error, 'اجرای بررسی روزانه پروژه انجام نشد.');
  }
}
