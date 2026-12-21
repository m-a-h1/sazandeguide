import { NextRequest, NextResponse } from 'next/server';
import {
  allocateDailyReportId,
  createDailyReportRecord,
  getUnreadReportsCount,
  listUserDailyReports,
} from '../../../db/reportsRepo';
import {
  enqueueReportAudioProcessing,
  enqueueReportTextSummary,
  recoverStaleProcessingReports,
} from '../../../lib/reportAi';
import { isActiveAiConfigured } from '../../../lib/aiClient';
import { storeReportAudio } from '../../../lib/reportAudio';
import { sendNewReportPushToAdmin } from '../../../lib/webPush';
import {
  processReportForBuildAssistant,
  runProjectDailyReview,
} from '../../../lib/executiveAssistantEngine';
import { ProjectModel } from '../../../models/Project';
import {
  handleRouteError,
  requireAuth,
} from '../../../lib/serverAuth';
import type { ReportTranscriptionStatus } from '../../../types/app';
import {
  detectAudioMimeFromBytes,
  MAX_REPORT_AUDIO_BYTES,
  validateDailyReportInput,
  type AllowedAudioMime,
} from '../../../utils/dailyReport';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const { auth, response } = await requireAuth(request, {
    anyOfSections: ['reports', 'admin_reports'],
  });
  if (response || !auth) return response!;

  try {
    const dateParam = request.nextUrl.searchParams.get('date') ?? undefined;
    const authorActorType =
      auth.actorType === 'team_user' ? 'team_user' : 'builder_admin';

    const result = await listUserDailyReports({
      builderId: auth.dbUserId,
      authorActorType,
      authorActorId: auth.actorId,
      dateJalali: dateParam,
    });

    recoverStaleProcessingReports(result.reports);

    return NextResponse.json(result);
  } catch (error) {
    return handleRouteError(error, 'خطا در دریافت گزارش‌های روزانه.');
  }
}

export async function POST(request: NextRequest) {
  const { auth, response } = await requireAuth(request, {
    anyOfSections: ['reports', 'admin_reports'],
  });
  if (response || !auth) return response!;

  try {
    const contentType = request.headers.get('content-type') || '';

    let rawTitle: unknown = '';
    let rawDate: unknown = '';
    let rawNotes: unknown = '';
    let rawDuration: unknown = null;
    let rawProjectId: unknown = null;
    let audioBuffer: Buffer | null = null;
    let detectedAudioMime: AllowedAudioMime | null = null;

    if (contentType.includes('multipart/form-data')) {
      const formData = await request.formData();
      rawTitle = formData.get('title');
      rawDate = formData.get('reportDateJalali');
      rawNotes = formData.get('notes');
      rawDuration = formData.get('audioDurationSec');
      rawProjectId = formData.get('projectId');

      const audioEntry = formData.get('audio');
      if (audioEntry && typeof audioEntry !== 'string' && audioEntry.size > 0) {
        if (audioEntry.size > MAX_REPORT_AUDIO_BYTES) {
          return NextResponse.json(
            { error: 'حجم فایل صوتی نباید بیشتر از ۱۵ مگابایت باشد.' },
            { status: 400 }
          );
        }
        const arrayBuf = await audioEntry.arrayBuffer();
        const bytes = new Uint8Array(arrayBuf);
        const mime = detectAudioMimeFromBytes(bytes, audioEntry.type);
        if (!mime) {
          return NextResponse.json(
            {
              error:
                'فرمت فایل صوتی پشتیبانی نمی‌شود. فرمت‌های مجاز: WebM، MP3، M4A، OGG و WAV.',
            },
            { status: 400 }
          );
        }
        audioBuffer = Buffer.from(arrayBuf);
        detectedAudioMime = mime;
      }
    } else {
      const body = await request.json().catch(() => ({}));
      rawTitle = body?.title;
      rawDate = body?.reportDateJalali;
      rawNotes = body?.notes;
      rawDuration = body?.audioDurationSec;
      rawProjectId = body?.projectId;
    }

    const validation = validateDailyReportInput({
      title: rawTitle,
      reportDateJalali: rawDate,
      notes: rawNotes,
      hasAudio: Boolean(audioBuffer),
      audioDurationSec: rawDuration,
      projectId: rawProjectId,
    });

    if (!validation.valid || !validation.data) {
      return NextResponse.json(
        { error: validation.error ?? 'اطلاعات گزارش معتبر نیست.' },
        { status: 400 }
      );
    }

    const authorActorType =
      auth.actorType === 'team_user' ? 'team_user' : 'builder_admin';
    const authorKey = `${authorActorType}:${auth.actorId}`;
    const reportId = await allocateDailyReportId();

    let audioStorage: 'none' | 's3' | 'db' = 'none';
    let audioKey = '';
    let transcriptionStatus: ReportTranscriptionStatus = 'none';
    let transcriptionError = '';

    let projectName = '';
    if (validation.data.projectId) {
      const proj = await ProjectModel.findOne(
        { id: validation.data.projectId, userId: auth.dbUserId },
        { name: 1 }
      ).lean();
      projectName = proj?.name ?? '';
    }

    const aiStatus = await isActiveAiConfigured();

    const hasAudio = Boolean(audioBuffer && detectedAudioMime);
    if (audioBuffer && detectedAudioMime) {
      const stored = await storeReportAudio({
        reportId,
        builderId: auth.dbUserId,
        builderName: auth.displayName || auth.username || `builder-${auth.dbUserId}`,
        authorKey,
        buffer: audioBuffer,
        mimeType: detectedAudioMime,
        projectName: projectName || undefined,
      });
      audioStorage = stored.audioStorage;
      audioKey = stored.audioKey;

      if (!aiStatus.configured) {
        transcriptionStatus = 'failed';
        transcriptionError = aiStatus.missingMessage;
      } else {
        transcriptionStatus = 'processing';
      }
    }

    const created = await createDailyReportRecord({
      id: reportId,
      builderId: auth.dbUserId,
      authorActorType,
      authorActorId: auth.actorId,
      authorName: auth.displayName,
      authorUsername: auth.username,
      authorJobTitle: auth.isWorkspaceAdmin
        ? 'مدیر مجموعه (ادمین)'
        : auth.jobTitle || 'کاربر تیم',
      title: validation.data.title,
      reportDateJalali: validation.data.reportDateJalali,
      notes: validation.data.notes,
      hasAudio,
      audioStorage,
      audioKey,
      audioMimeType: detectedAudioMime ?? '',
      audioDurationSec: validation.data.audioDurationSec,
      transcript: '',
      summary: '',
      transcriptionStatus,
      transcriptionError,
      projectId: validation.data.projectId,
    });

    if (audioBuffer && detectedAudioMime && transcriptionStatus === 'processing') {
      enqueueReportAudioProcessing({
        builderId: auth.dbUserId,
        reportId,
        audioBuffer,
        mimeType: detectedAudioMime,
        reportTitle: validation.data.title,
        notes: validation.data.notes,
      });
    } else if (
      !hasAudio &&
      validation.data.notes.length >= 40 &&
      aiStatus.configured
    ) {
      enqueueReportTextSummary({
        builderId: auth.dbUserId,
        reportId,
        reportTitle: validation.data.title,
        notes: validation.data.notes,
      });
    }

    const totalUnreadCount = await getUnreadReportsCount(auth.dbUserId);

    // Notify admin devices via Web Push whenever a user adds a report
    if (authorActorType === 'team_user') {
      await sendNewReportPushToAdmin({
        builderId: auth.dbUserId,
        reportId,
        senderName: auth.displayName || auth.username || 'کاربر تیم',
        reportTitle: validation.data.title,
        reportDateJalali: validation.data.reportDateJalali,
      });
    }

    const willRunAsyncSummary =
      (Boolean(audioBuffer && detectedAudioMime) &&
        transcriptionStatus === 'processing') ||
      (!hasAudio &&
        validation.data.notes.length >= 40 &&
        aiStatus.configured);

    if (!willRunAsyncSummary) {
      try {
        await processReportForBuildAssistant({
          builderId: auth.dbUserId,
          reportId,
          source: 'created',
        });
      } catch (progErr) {
        console.warn('[build-assistant] report progress analysis failed:', progErr);
      }
    }

    // Immediate event-driven review by the Executive Manager Assistant (non-blocking)
    if (validation.data.projectId) {
      try {
        await runProjectDailyReview({
          builderId: auth.dbUserId,
          projectId: validation.data.projectId,
          trigger: 'report_event',
          triggerReportId: reportId,
        });
      } catch (reviewErr) {
        console.warn('[executive-assistant] report event review failed:', reviewErr);
      }
    }

    return NextResponse.json(
      { report: created, totalUnreadCount },
      { status: 201 }
    );
  } catch (error) {
    return handleRouteError(error, 'ثبت گزارش روزانه انجام نشد.');
  }
}
