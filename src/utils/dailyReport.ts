import { getTodayJalali, parseJalaliDate } from './jalali';

export const DEFAULT_DAILY_REPORT_TITLE = 'گزارش روزانه';
export const MAX_REPORT_AUDIO_BYTES = 15 * 1024 * 1024; // 15 MB

export type AllowedAudioMime =
  | 'audio/webm'
  | 'audio/ogg'
  | 'audio/mp4'
  | 'audio/mpeg'
  | 'audio/wav'
  | 'audio/aac'
  | 'audio/flac';

const ALLOWED_AUDIO_MIME_SET = new Set<AllowedAudioMime>([
  'audio/webm',
  'audio/ogg',
  'audio/mp4',
  'audio/mpeg',
  'audio/wav',
  'audio/aac',
  'audio/flac',
]);

export function sanitizeAudioMimeType(rawMime: string): AllowedAudioMime | null {
  if (!rawMime || typeof rawMime !== 'string') return null;
  const base = rawMime.split(';')[0]?.trim().toLowerCase() ?? '';
  if (!base) return null;

  if (base === 'video/webm' || base === 'audio/webm') return 'audio/webm';
  if (base === 'audio/ogg' || base === 'application/ogg') return 'audio/ogg';
  if (base === 'audio/mp4' || base === 'audio/m4a' || base === 'audio/x-m4a' || base === 'video/mp4') {
    return 'audio/mp4';
  }
  if (base === 'audio/mpeg' || base === 'audio/mp3') return 'audio/mpeg';
  if (base === 'audio/wav' || base === 'audio/x-wav' || base === 'audio/wave') return 'audio/wav';
  if (base === 'audio/aac') return 'audio/aac';
  if (base === 'audio/flac' || base === 'audio/x-flac') return 'audio/flac';

  return ALLOWED_AUDIO_MIME_SET.has(base as AllowedAudioMime)
    ? (base as AllowedAudioMime)
    : null;
}

export function getAudioExtensionForMime(mime: AllowedAudioMime): string {
  switch (mime) {
    case 'audio/webm':
      return 'webm';
    case 'audio/ogg':
      return 'ogg';
    case 'audio/mp4':
      return 'm4a';
    case 'audio/mpeg':
      return 'mp3';
    case 'audio/wav':
      return 'wav';
    case 'audio/aac':
      return 'aac';
    case 'audio/flac':
      return 'flac';
  }
}

/**
 * Inspects file header magic bytes to confirm/identify supported audio formats.
 * Rejects empty buffers or disguised HTML/image/executable files.
 */
export function detectAudioMimeFromBytes(
  bytes: Uint8Array,
  declaredMime?: string
): AllowedAudioMime | null {
  if (!bytes || bytes.length < 4) return null;

  // Reject HTML / XML / plain script uploads
  if (bytes[0] === 0x3c /* '<' */) return null;

  // WebM / Matroska EBML header: 1A 45 DF A3
  if (
    bytes[0] === 0x1a &&
    bytes[1] === 0x45 &&
    bytes[2] === 0xdf &&
    bytes[3] === 0xa3
  ) {
    return 'audio/webm';
  }

  // Ogg container: "OggS"
  if (
    bytes[0] === 0x4f &&
    bytes[1] === 0x67 &&
    bytes[2] === 0x67 &&
    bytes[3] === 0x53
  ) {
    return 'audio/ogg';
  }

  // RIFF WAVE: "RIFF....WAVE"
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x41 &&
    bytes[10] === 0x56 &&
    bytes[11] === 0x45
  ) {
    return 'audio/wav';
  }

  // FLAC: "fLaC"
  if (
    bytes[0] === 0x66 &&
    bytes[1] === 0x4c &&
    bytes[2] === 0x61 &&
    bytes[3] === 0x43
  ) {
    return 'audio/flac';
  }

  // MP4 / M4A: ....ftyp at offset 4
  if (
    bytes.length >= 8 &&
    bytes[4] === 0x66 &&
    bytes[5] === 0x74 &&
    bytes[6] === 0x79 &&
    bytes[7] === 0x70
  ) {
    return 'audio/mp4';
  }

  // MP3 with ID3 tag or MPEG frame sync
  if (
    (bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) ||
    (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0)
  ) {
    const sanitized = declaredMime ? sanitizeAudioMimeType(declaredMime) : null;
    if (sanitized === 'audio/aac') return 'audio/aac';
    return 'audio/mpeg';
  }

  // Fallback only if declared MIME is explicitly an allowed audio MIME (e.g. chunked webm without initial EBML header in rare browsers)
  const sanitizedDeclared = declaredMime
    ? sanitizeAudioMimeType(declaredMime)
    : null;
  if (sanitizedDeclared) {
    return sanitizedDeclared;
  }

  return null;
}

export function normalizeReportTitle(raw: unknown): string {
  const cleaned = typeof raw === 'string' ? raw.trim().slice(0, 140) : '';
  return cleaned || DEFAULT_DAILY_REPORT_TITLE;
}

export function validateDailyReportInput(input: {
  title?: unknown;
  reportDateJalali?: unknown;
  notes?: unknown;
  hasAudio: boolean;
  audioDurationSec?: unknown;
  projectId?: unknown;
}): {
  valid: boolean;
  data?: {
    title: string;
    reportDateJalali: string;
    notes: string;
    audioDurationSec: number | null;
    projectId: number | null;
  };
  error?: string;
} {
  const title = normalizeReportTitle(input.title);

  const rawDate =
    typeof input.reportDateJalali === 'string' && input.reportDateJalali.trim()
      ? input.reportDateJalali
      : getTodayJalali();
  const parsedDate = parseJalaliDate(rawDate);
  if (!parsedDate.valid || !parsedDate.normalized) {
    return {
      valid: false,
      error: parsedDate.error ?? 'تاریخ گزارش معتبر نیست.',
    };
  }

  const notes =
    typeof input.notes === 'string' ? input.notes.trim().slice(0, 8000) : '';

  if (!input.hasAudio && notes.length === 0) {
    return {
      valid: false,
      error: 'لطفاً شرح گزارش را بنویسید یا صدای خود را ضبط کنید.',
    };
  }

  let audioDurationSec: number | null = null;
  if (
    input.audioDurationSec !== undefined &&
    input.audioDurationSec !== null &&
    input.audioDurationSec !== ''
  ) {
    const num = Number(input.audioDurationSec);
    if (Number.isFinite(num) && num >= 0 && num <= 7200) {
      audioDurationSec = Math.round(num);
    }
  }

  let projectId: number | null = null;
  if (
    input.projectId !== undefined &&
    input.projectId !== null &&
    input.projectId !== ''
  ) {
    const pid = Number(input.projectId);
    if (!Number.isInteger(pid) || pid <= 0) {
      return { valid: false, error: 'پروژه انتخاب‌شده معتبر نیست.' };
    }
    projectId = pid;
  }

  return {
    valid: true,
    data: {
      title,
      reportDateJalali: parsedDate.normalized,
      notes,
      audioDurationSec,
      projectId,
    },
  };
}

export function formatAudioDuration(seconds: number | null | undefined): string {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < 0) {
    return '۰۰:۰۰';
  }
  const total = Math.floor(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function mapMicrophoneErrorToPersian(input: {
  errorName?: string;
  errorMessage?: string;
  permissionState?: 'granted' | 'denied' | 'prompt' | 'unknown';
  isInIframe?: boolean;
}): string {
  const name = (input.errorName ?? '').trim();
  const msg = (input.errorMessage ?? '').toLowerCase();

  if (
    name === 'NotFoundError' ||
    name === 'DevicesNotFoundError'
  ) {
    return 'هیچ میکروفونی روی این دستگاه شناسایی نشد. لطفاً اتصال میکروفون را بررسی کنید یا فایل صوتی بارگذاری نمایید.';
  }

  if (
    name === 'NotReadableError' ||
    name === 'TrackStartError'
  ) {
    return 'میکروفون در برنامه دیگری در حال استفاده است یا دسترسی سخت‌افزاری به آن ممکن نیست. لطفاً برنامه‌های دیگر را ببندید یا فایل صوتی بارگذاری نمایید.';
  }

  if (
    name === 'NotAllowedError' ||
    name === 'PermissionDeniedError' ||
    name === 'SecurityError'
  ) {
    if (msg.includes('policy') || msg.includes('permissions policy')) {
      return 'مرورگر دسترسی میکروفون را در قاب پیش‌نمایش مسدود کرده است. لطفاً صفحه را یک‌بار نوسازی (Refresh) کنید و در صورت ادامه، فایل صوتی را بارگذاری نمایید.';
    }
    if (input.permissionState === 'denied') {
      return 'مجوز میکروفون در مرورگر مسدود شده است. روی آیکون تنظیمات/قفل کنار نوار آدرس کلیک کرده، دسترسی میکروفون را روی «Allow» قرار دهید و صفحه را بازخوانی کنید.';
    }
    if (input.isInIframe) {
      return 'مرورگر اجازه دسترسی به میکروفون را در این قاب صادر نکرد. لطفاً مجوز میکروفون را از نوار آدرس تایید کنید، صفحه را Refresh نمایید یا فایل صوتی بارگذاری کنید.';
    }
    return 'دسترسی به میکروفون تایید نشد. لطفاً مجوز میکروفون مرورگر را تایید کنید یا فایل صوتی بارگذاری نمایید.';
  }

  return 'دسترسی به میکروفون برقرار نشد. لطفاً مجوز و اتصال میکروفون را بررسی کنید یا فایل صوتی بارگذاری نمایید.';
}

export function isReportAiPending(
  status: string | null | undefined
): boolean {
  return status === 'pending' || status === 'processing';
}

export function hasAnyPendingReportAi(
  reports: ReadonlyArray<{ transcriptionStatus?: string | null }>
): boolean {
  return reports.some((r) => isReportAiPending(r.transcriptionStatus));
}

export const REPORT_SUMMARY_SYSTEM_INSTRUCTION =
  'دستیار خلاصه‌سازی گزارش‌های روزانه. خروجی را تماماً به زبان فارسی روان، دقیق، خلاصه و بدون ساخت اطلاعات اضافه بنویس. فقط اطلاعات و کارهایی را که واقعاً در گزارش ذکر شده است خلاصه کن. هرگز دربارهٔ بخش‌هایی که در گزارش به آن‌ها اشاره‌ای نشده است چیزی ننویس و از جملاتی مانند «موردی ذکر نشده است» یا «مشکلی گزارش نشده است» استفاده نکن. هرگز تیترهای تکراری مثل «خلاصه مدیریتی گزارش روزانه» یا «خلاصه گزارش» و نشانه‌گذاری Markdown مانند ** یا --- را در متن قرار نده.';

export function buildReportSummaryPrompt(params: {
  reportTitle: string;
  transcript?: string;
  notes?: string;
}): string {
  const parts: string[] = [];
  if (params.transcript?.trim()) {
    parts.push(`متن پیاده‌سازی صدای کاربر:\n${params.transcript.trim()}`);
  }
  if (params.notes?.trim()) {
    parts.push(`یادداشت متنی کاربر:\n${params.notes.trim()}`);
  }
  if (parts.length === 0) return '';

  const title = params.reportTitle?.trim() || DEFAULT_DAILY_REPORT_TITLE;

  return `عنوان گزارش: ${title}

${parts.join('\n\n')}

فقط مطالب، کارهای انجام‌شده، خریدها، مشکلات یا پیگیری‌هایی را که واقعاً در گزارش بالا بیان شده است به‌صورت خلاصه، دقیق و مستقیم به زبان فارسی بنویس.
قواعد الزامی:
- تیترهای تکراری مانند «خلاصه مدیریتی گزارش روزانه» یا «خلاصه گزارش» را ننویس.
- اگر دربارهٔ خرید، اجرا، مشکل یا پیگیری در گزارش صحبتی نشده، آن موضوع را اصلاً نیاور و هرگز ننویس «موردی ذکر نشده است» یا «مشکلی گزارش نشده است».
- خروجی را به صورت متن ساده و در صورت نیاز با بولت‌های خط تیره (-) بنویس و از Markdown مانند **، # یا --- استفاده نکن.`;
}

const REDUNDANT_SUMMARY_HEADER_REGEX =
  /^(?:[-•*]\s*)?(?:خلاصه[ٔ\u200c\s]+(?:مدیریتی\s+)?گزارش(?:\s+روزانه)?|خلاصه[ٔ\u200c\s]+مدیریتی)\s*[:：]?\s*$/;

const MISSING_INFO_LINE_REGEX =
  /(?:موردی\s+(?:در\s+گزارش\s+)?(?:ذکر|ثبت|گزارش|عنوان|بیان)\s+نشده|مشکلی\s+(?:در\s+گزارش\s+)?(?:ذکر|ثبت|گزارش|عنوان|مطرح|بیان)\s+نشده|مورد\s+خاصی\s+(?:ذکر|ثبت|گزارش)\s+نشده|اطلاعاتی\s+(?:در\s+این\s+(?:خصوص|مورد|باره)\s+)?(?:ذکر|ثبت|ارائه)\s+نشده|اقدام\s+یا\s+مشکلی\s+گزارش\s+نشده|موردی\s+گزارش\s+نشده)/;

function isSectionHeaderOnlyLine(line: string): boolean {
  const withoutBullet = line.replace(/^[-•*]\s+/, '').trim();
  if (!withoutBullet.endsWith(':') && !withoutBullet.endsWith('：')) {
    return false;
  }
  return withoutBullet.length <= 60;
}

export function cleanGeneratedReportSummary(rawSummary: string): string {
  if (!rawSummary || typeof rawSummary !== 'string') return '';

  const rawLines = rawSummary.split(/\r?\n/);
  const cleanedLines: string[] = [];

  for (const rawLine of rawLines) {
    let line = rawLine
      .replace(/\*\*/g, '')
      .replace(/__/g, '')
      .replace(/^\s*#{1,6}\s+/, '')
      .trim();

    if (!line) {
      cleanedLines.push('');
      continue;
    }

    // Drop Markdown horizontal rules (---, ***, ___)
    if (/^[-_*]{3,}$/.test(line)) {
      continue;
    }

    // Normalize leading "* " bullet to "- "
    if (/^\*\s+/.test(line)) {
      line = `- ${line.slice(1).trim()}`;
    }

    // Drop redundant summary header lines
    if (REDUNDANT_SUMMARY_HEADER_REGEX.test(line)) {
      continue;
    }

    // Drop lines stating that info/problems/purchases were not mentioned
    if (MISSING_INFO_LINE_REGEX.test(line)) {
      continue;
    }

    cleanedLines.push(line);
  }

  // Remove orphaned section headers (lines ending with ":" whose body was stripped)
  const finalLines: string[] = [];
  for (let i = 0; i < cleanedLines.length; i++) {
    const current = cleanedLines[i];
    if (!current) {
      finalLines.push('');
      continue;
    }

    if (isSectionHeaderOnlyLine(current)) {
      let nextNonEmpty: string | null = null;
      for (let j = i + 1; j < cleanedLines.length; j++) {
        if (cleanedLines[j].trim()) {
          nextNonEmpty = cleanedLines[j];
          break;
        }
      }
      if (!nextNonEmpty || isSectionHeaderOnlyLine(nextNonEmpty)) {
        continue;
      }
    }

    finalLines.push(current);
  }

  return finalLines
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

