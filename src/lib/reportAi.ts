import { Type } from '@google/genai';
import {
  getDailyReportById,
  updateDailyReportRecord,
} from '../db/reportsRepo';
import type { DailyReport, ReportTranscriptionStatus } from '../types/app';
import { stripMarkdownCodeFence } from '../utils/aiConfig';
import {
  buildReportSummaryPrompt,
  cleanGeneratedReportSummary,
  isReportAiPending,
  REPORT_SUMMARY_SYSTEM_INSTRUCTION,
  sanitizeAudioMimeType,
  type AllowedAudioMime,
} from '../utils/dailyReport';
import { getActiveAiClient, isActiveAiConfigured } from './aiClient';
import { processReportForBuildAssistant } from './executiveAssistantEngine';
import { loadReportAudioBuffer } from './reportAudio';

const globalForReportJobs = globalThis as unknown as {
  __reportAiJobs?: Map<number, Promise<void>>;
};

function getInFlightJobs(): Map<number, Promise<void>> {
  if (!globalForReportJobs.__reportAiJobs) {
    globalForReportJobs.__reportAiJobs = new Map<number, Promise<void>>();
  }
  return globalForReportJobs.__reportAiJobs;
}

export function isReportAiJobInFlight(reportId: number): boolean {
  return getInFlightJobs().has(reportId);
}

export interface ReportAiProcessingResult {
  status: ReportTranscriptionStatus;
  transcript: string;
  summary: string;
  error: string;
}

export async function summarizePersianText(params: {
  reportTitle: string;
  transcript?: string;
  notes?: string;
}): Promise<string> {
  const prompt = buildReportSummaryPrompt(params);
  if (!prompt) return '';

  const active = await getActiveAiClient('summarizeReport');
  if (!active) {
    const status = await isActiveAiConfigured();
    throw new Error(
      status.missingMessage ||
        'کلید سرویس هوش مصنوعی در تنظیمات سرور تعریف نشده است.'
    );
  }

  const response = await active.client.models.generateContent({
    model: active.model,
    contents: prompt,
    config: {
      systemInstruction: REPORT_SUMMARY_SYSTEM_INSTRUCTION,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          summary: {
            type: Type.STRING,
            description:
              'خلاصه کوتاه فارسی فقط از کارها و موارد واقعی بیان‌شده در گزارش، بدون تیتر «خلاصه مدیریتی» و بدون ذکر بخش‌های غایب',
          },
        },
        required: ['summary'],
      },
    },
  });

  const raw = stripMarkdownCodeFence(response.text ?? '');
  if (!raw) return '';
  let extracted = raw;
  try {
    const parsed = JSON.parse(raw) as { summary?: string };
    extracted = typeof parsed.summary === 'string' ? parsed.summary.trim() : '';
  } catch {
    extracted = raw;
  }
  return cleanGeneratedReportSummary(extracted);
}

export async function transcribeAndSummarizeReportAudio(params: {
  audioBuffer: Buffer;
  mimeType: AllowedAudioMime;
  reportTitle: string;
  notes?: string;
}): Promise<ReportAiProcessingResult> {
  const active = await getActiveAiClient('transcribeAudio');
  if (!active) {
    const status = await isActiveAiConfigured();
    return {
      status: 'failed',
      transcript: '',
      summary: '',
      error:
        status.missingMessage ||
        'کلید سرویس هوش مصنوعی در تنظیمات سرور وارد نشده است.',
    };
  }

  try {
    const base64AudioString = params.audioBuffer.toString('base64');
    const audioPart = {
      inlineData: {
        mimeType: params.mimeType,
        data: base64AudioString,
      },
    };

    const transcriptionResponse = await active.client.models.generateContent({
      model: active.model,
      contents: {
        parts: [
          audioPart,
          {
            text: 'این فایل صوتی به زبان فارسی (گزارش روزانه کارگاهی/اداری) است. لطفاً گفتار داخل صدا را با بالاترین دقت، به‌صورت کامل، دقیقاً به زبان فارسی و بدون اضافه کردن یا حذف کردن مطلبی پیاده‌سازی کن.',
          },
        ],
      },
    });

    const transcript = (transcriptionResponse.text ?? '').trim();
    if (!transcript) {
      return {
        status: 'failed',
        transcript: '',
        summary: '',
        error:
          'متن گفتار قابل تشخیصی از فایل صوتی استخراج نشد. لطفاً با صدای واضح‌تر دوباره ضبط یا تلاش مجدد کنید.',
      };
    }

    let summary = '';
    try {
      summary = await summarizePersianText({
        reportTitle: params.reportTitle,
        transcript,
        notes: params.notes,
      });
    } catch (summaryErr) {
      console.error('Gemini report summarization failed:', summaryErr);
      return {
        status: 'failed',
        transcript,
        summary: '',
        error:
          'متن صدا پیاده‌سازی شد اما خلاصه‌سازی هوشمند با خطا مواجه شد. می‌توانید دوباره تلاش کنید.',
      };
    }

    return {
      status: 'completed',
      transcript,
      summary: summary || transcript,
      error: '',
    };
  } catch (err: unknown) {
    console.error('Gemini audio transcription failed:', err);
    const detail =
      err instanceof Error && err.message
        ? err.message
        : 'خطای نامشخص در ارتباط با سرویس هوش مصنوعی.';
    return {
      status: 'failed',
      transcript: '',
      summary: '',
      error: `پیاده‌سازی صوتی انجام نشد: ${detail}`,
    };
  }
}

export function enqueueReportAudioProcessing(params: {
  builderId: number;
  reportId: number;
  audioBuffer?: Buffer;
  mimeType?: AllowedAudioMime;
  reportTitle: string;
  notes?: string;
}): void {
  const jobs = getInFlightJobs();
  if (jobs.has(params.reportId)) {
    return;
  }

  const jobPromise = (async () => {
    // Yield to allow the HTTP upload response to flush immediately.
    await new Promise<void>((resolve) => setImmediate(resolve));

    try {
      let buffer = params.audioBuffer;
      let mime = params.mimeType;
      let title = params.reportTitle;
      let notes = params.notes ?? '';
      let prevTranscript = '';
      let prevSummary = '';

      const currentDoc = await getDailyReportById(
        params.builderId,
        params.reportId
      );
      if (!currentDoc || !currentDoc.hasAudio) {
        return;
      }

      title = currentDoc.title || title;
      notes = currentDoc.notes ?? notes;
      prevTranscript = currentDoc.transcript ?? '';
      prevSummary = currentDoc.summary ?? '';

      if (!buffer || !mime) {
        const loaded = await loadReportAudioBuffer(currentDoc);
        if (!loaded) {
          await updateDailyReportRecord(params.builderId, params.reportId, {
            transcriptionStatus: 'failed',
            transcriptionError: 'فایل صوتی این گزارش یافت نشد.',
          });
          return;
        }
        buffer = loaded.buffer;
        mime =
          sanitizeAudioMimeType(
            currentDoc.audioMimeType || loaded.mimeType || ''
          ) ?? 'audio/webm';
      }

      const aiResult = await transcribeAndSummarizeReportAudio({
        audioBuffer: buffer,
        mimeType: mime,
        reportTitle: title,
        notes,
      });

      await updateDailyReportRecord(params.builderId, params.reportId, {
        transcript: aiResult.transcript || prevTranscript,
        summary: aiResult.summary || prevSummary,
        transcriptionStatus: aiResult.status,
        transcriptionError: aiResult.error,
      });

      try {
        await processReportForBuildAssistant({
          builderId: params.builderId,
          reportId: params.reportId,
          source: 'ai_summary',
        });
      } catch (progErr) {
        console.warn('[build-assistant] audio summary analysis failed:', progErr);
      }
    } catch (err: unknown) {
      console.error('Background audio report AI job failed:', err);
      try {
        await updateDailyReportRecord(params.builderId, params.reportId, {
          transcriptionStatus: 'failed',
          transcriptionError:
            err instanceof Error && err.message
              ? `پردازش صوت انجام نشد: ${err.message}`
              : 'پردازش غیرهمزمان صوت با خطا مواجه شد.',
        });
      } catch (updateErr) {
        console.error('Failed updating error state on report:', updateErr);
      }
      try {
        await processReportForBuildAssistant({
          builderId: params.builderId,
          reportId: params.reportId,
          source: 'created',
        });
      } catch {}
    } finally {
      jobs.delete(params.reportId);
    }
  })();

  jobs.set(params.reportId, jobPromise);
}

export function enqueueReportTextSummary(params: {
  builderId: number;
  reportId: number;
  reportTitle: string;
  notes: string;
}): void {
  if (!params.notes.trim()) return;
  const jobs = getInFlightJobs();
  if (jobs.has(params.reportId)) return;

  const jobPromise = (async () => {
    await new Promise<void>((resolve) => setImmediate(resolve));
    try {
      const status = await isActiveAiConfigured();
      if (!status.configured) return;
      const summary = await summarizePersianText({
        reportTitle: params.reportTitle,
        notes: params.notes,
      });
      if (summary) {
        await updateDailyReportRecord(params.builderId, params.reportId, {
          summary,
          transcriptionStatus: 'none',
          transcriptionError: '',
        });
      }
      try {
        await processReportForBuildAssistant({
          builderId: params.builderId,
          reportId: params.reportId,
          source: 'ai_summary',
        });
      } catch (progErr) {
        console.warn('[build-assistant] text summary analysis failed:', progErr);
      }
    } catch {
      // Optional text summary; still analyze raw notes for build progress
      try {
        await processReportForBuildAssistant({
          builderId: params.builderId,
          reportId: params.reportId,
          source: 'created',
        });
      } catch {}
    } finally {
      jobs.delete(params.reportId);
    }
  })();

  jobs.set(params.reportId, jobPromise);
}

export function recoverStaleProcessingReports(
  reports: ReadonlyArray<DailyReport>
): void {
  const now = Date.now();
  for (const report of reports) {
    if (
      report.hasAudio &&
      isReportAiPending(report.transcriptionStatus) &&
      !isReportAiJobInFlight(report.id)
    ) {
      const updatedMs = new Date(report.updatedAt).getTime();
      if (Number.isFinite(updatedMs) && now - updatedMs > 15_000) {
        enqueueReportAudioProcessing({
          builderId: report.builderId,
          reportId: report.id,
          reportTitle: report.title,
          notes: report.notes,
        });
      }
    }
  }
}

