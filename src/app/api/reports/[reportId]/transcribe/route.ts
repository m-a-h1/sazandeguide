import { NextRequest, NextResponse } from 'next/server';
import {
  getDailyReportById,
  updateDailyReportRecord,
} from '../../../../../db/reportsRepo';
import {
  enqueueReportAudioProcessing,
  summarizePersianText,
} from '../../../../../lib/reportAi';
import { isActiveAiConfigured } from '../../../../../lib/aiClient';
import {
  handleRouteError,
  parsePositiveIntId,
  requireAuth,
} from '../../../../../lib/serverAuth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(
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
        { error: 'دسترسی به پردازش این گزارش مجاز نیست.' },
        { status: 403 }
      );
    }

    if (existing.hasAudio) {
      const aiStatus = await isActiveAiConfigured();
      if (!aiStatus.configured) {
        return NextResponse.json(
          {
            error:
              aiStatus.missingMessage ||
              'کلید سرویس هوش مصنوعی در تنظیمات سرور وارد نشده است.',
          },
          { status: 500 }
        );
      }

      const updated = await updateDailyReportRecord(auth.dbUserId, reportId, {
        transcriptionStatus: 'processing',
        transcriptionError: '',
      });

      enqueueReportAudioProcessing({
        builderId: auth.dbUserId,
        reportId,
        reportTitle: existing.title,
        notes: existing.notes,
      });

      return NextResponse.json({ report: updated }, { status: 202 });
    }

    if (!existing.notes.trim()) {
      return NextResponse.json(
        { error: 'متن یا صدایی برای خلاصه‌سازی وجود ندارد.' },
        { status: 400 }
      );
    }

    const summary = await summarizePersianText({
      reportTitle: existing.title,
      notes: existing.notes,
    });

    const updated = await updateDailyReportRecord(auth.dbUserId, reportId, {
      summary,
      transcriptionStatus: 'none',
      transcriptionError: '',
    });

    return NextResponse.json({ report: updated });
  } catch (error) {
    return handleRouteError(error, 'پردازش هوشمند گزارش انجام نشد.');
  }
}
