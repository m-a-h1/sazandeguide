export type AiProvider = 'gemini' | 'gapgpt';

export type AiTaskKey =
  | 'analyzeProject'
  | 'suggestCategory'
  | 'summarizeReport'
  | 'transcribeAudio'
  | 'propertyDecisionChat'
  | 'executiveAssistant';

export type GapgptTaskModels = Record<AiTaskKey, string>;

export interface AiTaskDescriptor {
  key: AiTaskKey;
  label: string;
  description: string;
  directGeminiModel: string;
}

export const AI_TASK_CATALOG: ReadonlyArray<AiTaskDescriptor> = [
  {
    key: 'analyzeProject',
    label: 'تحلیل هوشمند پروژه',
    description:
      'تحلیل ساختار هزینه‌ها، ریسک‌های تورمی و ارائه پیشنهادهای مدیریتی در داشبورد پروژه',
    directGeminiModel: 'gemini-4-hydrogen',
  },
  {
    key: 'suggestCategory',
    label: 'پیشنهاد دسته‌بندی هزینه',
    description:
      'پیشنهاد سریع مسیر دسته و زیردسته مناسب هنگام ثبت اقلام هزینه جزیی',
    directGeminiModel: 'gemini-3.1-flash-lite',
  },
  {
    key: 'summarizeReport',
    label: 'خلاصه‌سازی گزارش روزانه',
    description:
      'تولید خلاصه مدیریتی فارسی از یادداشت متنی یا متن پیاده‌سازی‌شده گزارش روزانه',
    directGeminiModel: 'gemini-4-hydrogen',
  },
  {
    key: 'transcribeAudio',
    label: 'پیاده‌سازی صوت گزارش روزانه',
    description:
      'تبدیل فایل صوتی ضبط‌شده گزارش‌های کارگاهی/اداری به متن فارسی (نیازمند مدل پشتیبان صدا)',
    directGeminiModel: 'gemini-3.5-transcribe (v1beta)',
  },
  {
    key: 'propertyDecisionChat',
    label: 'مشاوره هوشمند فروش یا نگهداری ملک',
    description:
      'گفت‌وگوی تحلیلی برای مقایسه فروش فوری و نگهداری پروژه/ملک با فراخوانی ابزارهای محاسباتی و جریان نقد',
    directGeminiModel: 'gemini-4-hydrogen',
  },
  {
    key: 'executiveAssistant',
    label: 'دستیار مدیر اجرایی پروژه',
    description:
      'بررسی روزانه پروژه‌های فعال، مدیریت روند اجرایی، افزودن فعالیت‌های جاافتاده، یادآوری هماهنگی‌ها و پاسخ به چت شناور',
    directGeminiModel: 'gemini-4-hydrogen',
  },
];

export const DEFAULT_GAPGPT_BASE_URL = 'https://api.gapgpt.ir';
export const DEFAULT_GAPGPT_API_VERSION = 'v1';
export const DEFAULT_GAPGPT_MODEL = 'gemini-2.5-pro';

export function createEmptyGapgptTaskModels(): GapgptTaskModels {
  return {
    analyzeProject: '',
    suggestCategory: '',
    summarizeReport: '',
    transcribeAudio: '',
    propertyDecisionChat: '',
    executiveAssistant: '',
  };
}

export interface SanitizedAiConfig {
  provider: AiProvider;
  hasGeminiEnvKey: boolean;
  hasGapgptApiKey: boolean;
  gapgptApiKeyMasked: string;
  gapgptBaseUrl: string;
  gapgptApiVersion: string;
  gapgptModel: string;
  gapgptTaskModels: GapgptTaskModels;
  updatedBy: string;
  updatedAt: string;
}

export interface AiConfigPatchInput {
  provider?: unknown;
  gapgptApiKey?: unknown;
  clearGapgptApiKey?: unknown;
  gapgptBaseUrl?: unknown;
  gapgptApiVersion?: unknown;
  gapgptModel?: unknown;
  gapgptTaskModels?: unknown;
}

const PRIVATE_IP_PATTERNS = [
  /^localhost$/i,
  /^127\./,
  /^10\./,
  /^192\.168\./,
  /^172\.(1[6-9]|2\d|3[0-1])\./,
  /^169\.254\./,
  /^0\.0\.0\.0$/,
  /^::1$/,
  /^\[::1\]$/,
  /^fe80:/i,
  /^fc00:/i,
  /^fd[0-9a-f]{2}:/i,
];

export function normalizeAiProvider(raw: unknown): AiProvider | null {
  if (raw === 'gemini' || raw === 'gapgpt') return raw;
  return null;
}

export function normalizeAiTaskKey(raw: unknown): AiTaskKey | null {
  if (
    raw === 'analyzeProject' ||
    raw === 'suggestCategory' ||
    raw === 'summarizeReport' ||
    raw === 'transcribeAudio' ||
    raw === 'propertyDecisionChat' ||
    raw === 'executiveAssistant'
  ) {
    return raw;
  }
  return null;
}

export function validateGapgptBaseUrl(raw: unknown): {
  valid: boolean;
  url?: string;
  error?: string;
} {
  const input =
    typeof raw === 'string' && raw.trim()
      ? raw.trim().replace(/\/+$/, '')
      : DEFAULT_GAPGPT_BASE_URL;

  if (input.length > 240) {
    return { valid: false, error: 'آدرس سرویس GapGPT بیش از حد طولانی است.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(input);
  } catch {
    return { valid: false, error: 'فرمت آدرس سرویس GapGPT معتبر نیست.' };
  }

  if (parsed.protocol !== 'https:') {
    return {
      valid: false,
      error: 'آدرس سرویس GapGPT باید با پروتکل امن https:// شروع شود.',
    };
  }

  if (parsed.username || parsed.password) {
    return {
      valid: false,
      error: 'آدرس سرویس نباید شامل اطلاعات کاربری باشد.',
    };
  }

  const host = parsed.hostname.toLowerCase();
  if (!host || PRIVATE_IP_PATTERNS.some((p) => p.test(host))) {
    return {
      valid: false,
      error: 'آدرس سرویس نمی‌تواند دامنه داخلی یا محلی باشد.',
    };
  }

  return {
    valid: true,
    url:
      parsed.origin +
      (parsed.pathname === '/' ? '' : parsed.pathname.replace(/\/+$/, '')),
  };
}

export function validateGapgptApiVersion(raw: unknown): {
  valid: boolean;
  version?: string;
  error?: string;
} {
  const value =
    typeof raw === 'string' && raw.trim()
      ? raw.trim()
      : DEFAULT_GAPGPT_API_VERSION;

  if (!/^[a-zA-Z0-9._-]{1,20}$/.test(value)) {
    return {
      valid: false,
      error: 'نسخه API سرویس GapGPT معتبر نیست (مثال: v1).',
    };
  }
  return { valid: true, version: value };
}

export function validateGapgptModel(raw: unknown): {
  valid: boolean;
  model?: string;
  error?: string;
} {
  const value =
    typeof raw === 'string' && raw.trim() ? raw.trim() : DEFAULT_GAPGPT_MODEL;

  if (!/^[a-zA-Z0-9._:/-]{2,80}$/.test(value)) {
    return {
      valid: false,
      error: 'نام مدل GapGPT معتبر نیست (مثال: gemini-2.5-pro).',
    };
  }
  return { valid: true, model: value };
}

export function normalizeGapgptTaskModels(raw: unknown): GapgptTaskModels {
  const base = createEmptyGapgptTaskModels();
  if (!raw || typeof raw !== 'object') return base;
  const record = raw as Record<string, unknown>;
  for (const descriptor of AI_TASK_CATALOG) {
    const val = record[descriptor.key];
    if (typeof val === 'string') {
      base[descriptor.key] = val.trim();
    }
  }
  return base;
}

export function validateGapgptTaskModels(
  raw: unknown,
  current?: GapgptTaskModels
): {
  valid: boolean;
  taskModels?: GapgptTaskModels;
  error?: string;
} {
  const next: GapgptTaskModels = {
    ...(current ?? createEmptyGapgptTaskModels()),
  };
  if (raw === undefined || raw === null) {
    return { valid: true, taskModels: next };
  }
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    return { valid: false, error: 'فرمت مدل‌های وظایف هوش مصنوعی معتبر نیست.' };
  }

  const input = raw as Record<string, unknown>;
  for (const descriptor of AI_TASK_CATALOG) {
    if (!(descriptor.key in input)) continue;
    const rawVal = input[descriptor.key];
    if (rawVal === null || rawVal === undefined) {
      next[descriptor.key] = '';
      continue;
    }
    if (typeof rawVal !== 'string') {
      return {
        valid: false,
        error: `نام مدل انتخاب‌شده برای «${descriptor.label}» معتبر نیست.`,
      };
    }
    const trimmed = rawVal.trim();
    if (!trimmed) {
      next[descriptor.key] = '';
      continue;
    }
    if (!/^[a-zA-Z0-9._:/-]{2,80}$/.test(trimmed)) {
      return {
        valid: false,
        error: `نام مدل «${descriptor.label}» معتبر نیست (مثال: gemini-2.5-pro).`,
      };
    }
    next[descriptor.key] = trimmed;
  }

  return { valid: true, taskModels: next };
}

export function resolveGapgptModelForTask(
  defaultModel: string | undefined | null,
  taskModels: Partial<GapgptTaskModels> | undefined | null,
  task: AiTaskKey
): string {
  const override = taskModels?.[task]?.trim();
  if (override) return override;
  const fallback = defaultModel?.trim();
  return fallback || DEFAULT_GAPGPT_MODEL;
}

export function maskApiKey(rawKey: string): string {
  const key = rawKey.trim();
  if (!key) return '';
  if (key.length <= 8) {
    return `${key.slice(0, 2)}••••${key.slice(-2)}`;
  }
  return `${key.slice(0, 4)}••••${key.slice(-4)}`;
}

export function buildGapgptClientOptions(params: {
  apiKey: string;
  baseUrl?: string;
  apiVersion?: string;
}) {
  const cleanKey = params.apiKey.trim();
  const baseUrl = (params.baseUrl || DEFAULT_GAPGPT_BASE_URL)
    .trim()
    .replace(/\/+$/, '');
  const apiVersion = (params.apiVersion || DEFAULT_GAPGPT_API_VERSION).trim();

  return {
    apiKey: cleanKey,
    httpOptions: {
      baseUrl,
      apiVersion,
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  };
}

export function stripMarkdownCodeFence(rawText: string): string {
  const trimmed = rawText.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fenced && typeof fenced[1] === 'string') {
    return fenced[1].trim();
  }
  return trimmed;
}

export function getAiMissingKeyMessage(provider: AiProvider): string {
  if (provider === 'gapgpt') {
    return 'کلید سرویس GapGPT در پنل مدیر کل تنظیم نشده است.';
  }
  return 'کلید سرویس هوش مصنوعی (GEMINI_API_KEY) در تنظیمات محیطی سرور تعریف نشده است.';
}
