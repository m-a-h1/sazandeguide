import { NextRequest, NextResponse } from 'next/server';
import {
  deleteDailyReportRecord,
  getDailyReportById,
  getUnreadReportsCount,
  updateDailyReportRecord,
} from '../../../../db/reportsRepo';
import { ProjectModel } from '../../../../models/Project';
import {
  handleRouteError,
  parsePositiveIntId,
  requireAuth,
} from '../../../../lib/serverAuth';
import { validateDailyReportInput } from '../../../../utils/dailyReport';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ reportId: string }> }
) {
  const { auth, response } = await requireAuth(request, {
    anyOfSections: ['reports', 'admin_reports'],
  });
  if (response || !auth) return response!;

  try {
    const { reportId: rawId } = await context.params;
    const reportId = parsePositiveIntId(rawId);
    if (!reportId) {
      return NextResponse.json({ error: 'شناسه گزارش معتبر نیست.' }, { status: 400 });
    }

    const existing = await getDailyReportById(auth.dbUserId, reportId);
    if (!existing) {
      return NextResponse.json({ error: 'گزارش مورد نظر یافت نشد.' }, { status: 404 });
    }

    const authorKey = `${auth.actorType === 'team_user' ? 'team_user' : 'builder_admin'}:${auth.actorId}`;
    if (!auth.isWorkspaceAdmin && existing.authorKey !== authorKey) {
      return NextResponse.json(
        { error: 'شما مجوز ویرایش گزارش دیگران را ندارید.' },
        { status: 403 }
      );
    }

    const body = await request.json().catch(() => ({}));
    const validation = validateDailyReportInput({
      title: body?.title ?? existing.title,
      reportDateJalali: body?.reportDateJalali ?? existing.reportDateJalali,
      notes: body?.notes ?? existing.notes,
      hasAudio: existing.hasAudio,
      audioDurationSec: existing.audioDurationSec,
      projectId:
        body?.projectId !== undefined ? body.projectId : existing.projectId,
    });

    if (!validation.valid || !validation.data) {
      return NextResponse.json(
        { error: validation.error ?? 'اطلاعات گزارش معتبر نیست.' },
        { status: 400 }
      );
    }

    let projectName = '';
    if (validation.data.projectId) {
      const proj = await ProjectModel.findOne(
        { id: validation.data.projectId, userId: auth.dbUserId },
        { name: 1 }
      ).lean();
      projectName = proj?.name ?? '';
    }

    const updated = await updateDailyReportRecord(auth.dbUserId, reportId, {
      title: validation.data.title,
      reportDateJalali: validation.data.reportDateJalali,
      notes: validation.data.notes,
      projectId: projectName ? validation.data.projectId : null,
      projectName,
    });

    return NextResponse.json({ report: updated });
  } catch (error) {
    return handleRouteError(error, 'ویرایش گزارش انجام نشد.');
  }
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ reportId: string }> }
) {
  const { auth, response } = await requireAuth(request, {
    anyOfSections: ['reports', 'admin_reports'],
  });
  if (response || !auth) return response!;

  try {
    const { reportId: rawId } = await context.params;
    const reportId = parsePositiveIntId(rawId);
    if (!reportId) {
      return NextResponse.json({ error: 'شناسه گزارش معتبر نیست.' }, { status: 400 });
    }

    const existing = await getDailyReportById(auth.dbUserId, reportId);
    if (!existing) {
      return NextResponse.json({ error: 'گزارش مورد نظر یافت نشد.' }, { status: 404 });
    }

    const authorKey = `${auth.actorType === 'team_user' ? 'team_user' : 'builder_admin'}:${auth.actorId}`;
    if (!auth.isWorkspaceAdmin && existing.authorKey !== authorKey) {
      return NextResponse.json(
        { error: 'شما مجوز حذف گزارش دیگران را ندارید.' },
        { status: 403 }
      );
    }

    const deleted = await deleteDailyReportRecord(auth.dbUserId, reportId);
    if (!deleted) {
      return NextResponse.json({ error: 'حذف گزارش انجام نشد.' }, { status: 404 });
    }

    const totalUnreadCount = await getUnreadReportsCount(auth.dbUserId);
    return NextResponse.json({ ok: true, totalUnreadCount });
  } catch (error) {
    return handleRouteError(error, 'حذف گزارش انجام نشد.');
  }
}
