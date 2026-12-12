import { GoogleGenAI, Type } from '@google/genai';
import {
  getDailyReportById,
  updateDailyReportRecord,
} from '../db/reportsRepo';
import type { DailyReport, ReportTranscriptionStatus } from '../types/app';
import {
  isReportAiPending,
  sanitizeAudioMimeType,
  type AllowedAudioMime,
} from '../utils/dailyReport';
import { loadReportAudioBuffer } from './reportAudio';

let cachedAi: GoogleGenAI | null | undefined;
let cachedTranscribeAi: GoogleGenAI | null | undefined;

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

function getAiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  if (!cachedAi) {
    cachedAi = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedAi;
}

function getTranscribeAiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  if (!cachedTranscribeAi) {
    // gemini-3.5-transcribe is served on v1beta (SDK >= 3.0 defaults to v1).
    cachedTranscribeAi = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedTranscribeAi;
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
  const ai = getAiClient();
  if (!ai) {
    throw new Error(
      'کلید سرویس هوش مصنوعی (GEMINI_API_KEY) در تنظیمات محیطی سرور تعریف نشده است.'
    );
  }

  const parts: string[] = [];
  if (params.transcript?.trim()) {
    parts.push(`متن پیاده‌سازی صدای کاربر:\n${params.transcript.trim()}`);
  }
  if (params.notes?.trim()) {
    parts.push(`یادداشت متنی کاربر:\n${params.notes.trim()}`);
  }
  if (parts.length === 0) return '';

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: `عنوان گزارش: ${params.reportTitle || 'گزارش روزانه'}\n\n${parts.join('\n\n')}\n\nلطفاً یک خلاصهٔ مدیریتی دقیق، کوتاه و قابل فهم از کارهای انجام‌شده، موارد خرید یا اجرا، مشکلات احتمالی و پیگیری‌های مورد نیاز در این گزارش روزانه به زبان فارسی بنویس.`,
    config: {
      systemInstruction:
        'دستیار خلاصه‌سازی گزارش‌های روزانه پروژه‌های ساختمانی. خروجی را تماماً به زبان فارسی روان، دقیق، بدون اضافه‌گویی و بدون ساخت اطلاعات جعلی بنویس.',
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          summary: {
            type: Type.STRING,
            description:
              'خلاصه فارسی ۲ تا ۵ جمله‌ای یا بولت‌دار از محورهای اصلی گزارش روزانه',
          },
        },
        required: ['summary'],
      },
    },
  });

  const raw = (response.text ?? '').trim();
  if (!raw) return '';
  try {
    const parsed = JSON.parse(raw) as { summary?: string };
    return typeof parsed.summary === 'string' ? parsed.summary.trim() : '';
  } catch {
    return raw;
  }
}

export async function transcribeAndSummarizeReportAudio(params: {
  audioBuffer: Buffer;
  mimeType: AllowedAudioMime;
  reportTitle: string;
  notes?: string;
}): Promise<ReportAiProcessingResult> {
  const transcribeAi = getTranscribeAiClient();
  if (!transcribeAi) {
    return {
      status: 'failed',
      transcript: '',
      summary: '',
      error:
        'کلید سرویس هوش مصنوعی (GEMINI_API_KEY) در تنظیمات سرور (Settings > Secrets) وارد نشده است.',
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

    const transcriptionResponse = await transcribeAi.models.generateContent({
      model: 'gemini-3.5-transcribe',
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
  if (!params.notes.trim() || !process.env.GEMINI_API_KEY?.trim()) return;
  const jobs = getInFlightJobs();
  if (jobs.has(params.reportId)) return;

  const jobPromise = (async () => {
    await new Promise<void>((resolve) => setImmediate(resolve));
    try {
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
    } catch {
      // Optional text summary; ignore background error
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

