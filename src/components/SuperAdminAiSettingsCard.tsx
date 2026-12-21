'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Cpu,
  Eye,
  EyeOff,
  Globe,
  KeyRound,
  Layers,
  Loader2,
  Save,
  Sparkles,
  Trash2,
  Zap,
} from 'lucide-react';
import {
  AI_TASK_CATALOG,
  createEmptyGapgptTaskModels,
  type AiProvider,
  type AiTaskKey,
  type GapgptTaskModels,
  type SanitizedAiConfig,
} from '../utils/aiConfig';

interface SuperAdminAiSettingsCardProps {
  getAuthHeaders: () => Record<string, string>;
}

const GAPGPT_MODEL_PRESETS = [
  'gemini-2.5-pro',
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
  'gpt-4o',
  'gpt-4o-mini',
  'gpt-4o-transcribe',
];

export function SuperAdminAiSettingsCard({
  getAuthHeaders,
}: SuperAdminAiSettingsCardProps) {
  const [config, setConfig] = useState<SanitizedAiConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testingTarget, setTestingTarget] = useState<AiTaskKey | 'default' | null>(
    null
  );

  const [provider, setProvider] = useState<AiProvider>('gemini');
  const [gapgptApiKey, setGapgptApiKey] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [gapgptBaseUrl, setGapgptBaseUrl] = useState('https://api.gapgpt.ir');
  const [gapgptApiVersion, setGapgptApiVersion] = useState('v1');
  const [gapgptModel, setGapgptModel] = useState('gemini-2.5-pro');
  const [gapgptTaskModels, setGapgptTaskModels] = useState<GapgptTaskModels>(
    createEmptyGapgptTaskModels
  );

  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const testing = testingTarget !== null;

  const loadConfig = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/ai-config', {
        credentials: 'include',
        cache: 'no-store',
        headers: getAuthHeaders(),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.config) {
        throw new Error(data?.error || 'خطا در دریافت تنظیمات هوش مصنوعی.');
      }
      const next = data.config as SanitizedAiConfig;
      setConfig(next);
      setProvider(next.provider);
      setGapgptBaseUrl(next.gapgptBaseUrl || 'https://api.gapgpt.ir');
      setGapgptApiVersion(next.gapgptApiVersion || 'v1');
      setGapgptModel(next.gapgptModel || 'gemini-2.5-pro');
      setGapgptTaskModels({
        ...createEmptyGapgptTaskModels(),
        ...(next.gapgptTaskModels ?? {}),
      });
      setGapgptApiKey('');
    } catch (err) {
      setFeedback({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'دریافت تنظیمات هوش مصنوعی انجام نشد.',
      });
    } finally {
      setLoading(false);
    }
  }, [getAuthHeaders]);

  useEffect(() => {
    loadConfig();
  }, [loadConfig]);

  const handleTaskModelChange = (task: AiTaskKey, value: string) => {
    setGapgptTaskModels((prev) => ({
      ...prev,
      [task]: value,
    }));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    if (
      provider === 'gapgpt' &&
      !gapgptApiKey.trim() &&
      !config?.hasGapgptApiKey
    ) {
      setFeedback({
        type: 'error',
        message: 'برای فعال‌سازی GapGPT، کلید API آن را وارد کنید.',
      });
      return;
    }

    setSaving(true);
    try {
      const sanitizedTasks: GapgptTaskModels = {
        analyzeProject: gapgptTaskModels.analyzeProject.trim(),
        suggestCategory: gapgptTaskModels.suggestCategory.trim(),
        summarizeReport: gapgptTaskModels.summarizeReport.trim(),
        transcribeAudio: gapgptTaskModels.transcribeAudio.trim(),
        propertyDecisionChat: gapgptTaskModels.propertyDecisionChat.trim(),
        executiveAssistant: gapgptTaskModels.executiveAssistant.trim(),
      };

      const res = await fetch('/api/admin/ai-config', {
        method: 'PATCH',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...getAuthHeaders(),
        },
        body: JSON.stringify({
          provider,
          gapgptBaseUrl: gapgptBaseUrl.trim(),
          gapgptApiVersion: gapgptApiVersion.trim(),
          gapgptModel: gapgptModel.trim(),
          gapgptTaskModels: sanitizedTasks,
          ...(gapgptApiKey.trim() ? { gapgptApiKey: gapgptApiKey.trim() } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.config) {
        setFeedback({
          type: 'error',
          message: data?.error || 'ذخیرهٔ تنظیمات هوش مصنوعی انجام نشد.',
        });
        return;
      }

      const updated = data.config as SanitizedAiConfig;
      setConfig(updated);
      setProvider(updated.provider);
      setGapgptBaseUrl(updated.gapgptBaseUrl);
      setGapgptApiVersion(updated.gapgptApiVersion);
      setGapgptModel(updated.gapgptModel);
      setGapgptTaskModels({
        ...createEmptyGapgptTaskModels(),
        ...(updated.gapgptTaskModels ?? {}),
      });
      setGapgptApiKey('');
      setFeedback({
        type: 'success',
        message:
          updated.provider === 'gapgpt'
            ? 'اتصال هوش مصنوعی روی سرویس GapGPT و مدل‌های وظایف در پایگاه داده ذخیره شد.'
            : 'اتصال هوش مصنوعی روی سرویس مستقیم Gemini ذخیره شد.',
      });
    } catch {
      setFeedback({
        type: 'error',
        message: 'خطا در برقراری ارتباط با سرور برای ذخیره تنظیمات.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleClearGapgptKey = async () => {
    setFeedback(null);
    setSaving(true);
    try {
      const res = await fetch('/api/admin/ai-config', {
        method: 'PATCH',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...getAuthHeaders(),
        },
        body: JSON.stringify({
          provider: 'gemini',
          clearGapgptApiKey: true,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.config) {
        setFeedback({
          type: 'error',
          message: data?.error || 'حذف کلید GapGPT انجام نشد.',
        });
        return;
      }
      const updated = data.config as SanitizedAiConfig;
      setConfig(updated);
      setProvider(updated.provider);
      setGapgptApiKey('');
      setFeedback({
        type: 'success',
        message: 'کلید ذخیره‌شده GapGPT حذف شد و اتصال به Gemini تغییر یافت.',
      });
    } catch {
      setFeedback({
        type: 'error',
        message: 'خطا در حذف کلید GapGPT.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleTestConnection = async (task?: AiTaskKey) => {
    setFeedback(null);
    setTestingTarget(task ?? 'default');
    try {
      const res = await fetch('/api/admin/ai-config/test', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...getAuthHeaders(),
        },
        body: JSON.stringify({
          provider,
          gapgptApiKey: gapgptApiKey.trim() || undefined,
          gapgptBaseUrl: gapgptBaseUrl.trim(),
          gapgptApiVersion: gapgptApiVersion.trim(),
          gapgptModel: gapgptModel.trim(),
          gapgptTaskModels: {
            analyzeProject: gapgptTaskModels.analyzeProject.trim(),
            suggestCategory: gapgptTaskModels.suggestCategory.trim(),
            summarizeReport: gapgptTaskModels.summarizeReport.trim(),
            transcribeAudio: gapgptTaskModels.transcribeAudio.trim(),
          },
          ...(task ? { task } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        setFeedback({
          type: 'error',
          message: data?.error || 'تست اتصال به سرویس هوش مصنوعی ناموفق بود.',
        });
        return;
      }
      const taskLabel = task
        ? AI_TASK_CATALOG.find((t) => t.key === task)?.label
        : null;
      setFeedback({
        type: 'success',
        message: taskLabel
          ? `اتصال موفق برای «${taskLabel}» (${data.model}): ${data.replyPreview}`
          : `اتصال موفق (${data.model}): ${data.replyPreview}`,
      });
    } catch {
      setFeedback({
        type: 'error',
        message: 'خطا در ارسال درخواست آزمایش اتصال.',
      });
    } finally {
      setTestingTarget(null);
    }
  };

  return (
    <section
      aria-labelledby="superadmin-ai-settings-title"
      className="rounded-xl border border-slate-200 bg-white"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-5">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-900 text-white">
            <Cpu className="h-5 w-5" />
          </div>
          <div>
            <h2
              id="superadmin-ai-settings-title"
              className="text-base font-bold text-slate-900"
            >
              مدیریت اتصال هوش مصنوعی (AI)
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              تعیین روش اتصال و انتخاب مدل هر وظیفه هوشمند در سامانه (تحلیل پروژه، دسته‌بندی، خلاصه‌سازی و پیاده‌سازی صوت)
            </p>
          </div>
        </div>

        {config && (
          <span
            data-testid="active-ai-provider-badge"
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold ${
              config.provider === 'gapgpt'
                ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                : 'bg-sky-50 text-sky-900 border border-sky-200'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" />
            {config.provider === 'gapgpt'
              ? `فعال: سرویس GapGPT (${config.gapgptModel})`
              : 'فعال: اتصال مستقیم Gemini'}
          </span>
        )}
      </div>

      {loading ? (
        <div className="flex items-center justify-center gap-2 p-8 text-sm text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin" />
          در حال بارگذاری تنظیمات هوش مصنوعی...
        </div>
      ) : (
        <form onSubmit={handleSave} className="space-y-5 p-5">
          {feedback && (
            <div
              role="status"
              className={`rounded-lg border px-4 py-3 text-xs font-medium ${
                feedback.type === 'success'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                  : 'border-red-200 bg-red-50 text-red-900'
              }`}
            >
              {feedback.message}
            </div>
          )}

          {/* Provider selector cards */}
          <div className="grid gap-3 md:grid-cols-2">
            <button
              type="button"
              onClick={() => setProvider('gemini')}
              aria-pressed={provider === 'gemini'}
              className={`flex flex-col items-start gap-2 rounded-xl border p-4 text-right transition ${
                provider === 'gemini'
                  ? 'border-sky-700 bg-sky-50/70 ring-2 ring-sky-700/20'
                  : 'border-slate-200 bg-white hover:bg-slate-50'
              }`}
            >
              <div className="flex w-full items-center justify-between gap-2">
                <span className="inline-flex items-center gap-2 text-sm font-bold text-slate-900">
                  <Sparkles className="h-4 w-4 text-sky-700" />
                  اتصال مستقیم Gemini
                </span>
                {provider === 'gemini' && (
                  <CheckCircle2 className="h-4 w-4 text-sky-700" />
                )}
              </div>
              <p className="text-xs leading-5 text-slate-600">
                اتصال مستقیم به Google Gemini با کلید محیطی سرور (GEMINI_API_KEY)
              </p>
              <span
                className={`mt-1 inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-medium ${
                  config?.hasGeminiEnvKey
                    ? 'bg-emerald-100 text-emerald-800'
                    : 'bg-amber-100 text-amber-800'
                }`}
              >
                {config?.hasGeminiEnvKey
                  ? 'کلید سرور تعریف شده است'
                  : 'کلید محیطی سرور تنظیم نشده'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setProvider('gapgpt')}
              aria-pressed={provider === 'gapgpt'}
              className={`flex flex-col items-start gap-2 rounded-xl border p-4 text-right transition ${
                provider === 'gapgpt'
                  ? 'border-emerald-700 bg-emerald-50/60 ring-2 ring-emerald-700/20'
                  : 'border-slate-200 bg-white hover:bg-slate-50'
              }`}
            >
              <div className="flex w-full items-center justify-between gap-2">
                <span className="inline-flex items-center gap-2 text-sm font-bold text-slate-900">
                  <Globe className="h-4 w-4 text-emerald-700" />
                  سرویس گپ‌جی‌پی‌تی (GapGPT)
                </span>
                {provider === 'gapgpt' && (
                  <CheckCircle2 className="h-4 w-4 text-emerald-700" />
                )}
              </div>
              <p className="text-xs leading-5 text-slate-600">
                اتصال از طریق مسیر <span className="font-mono">api.gapgpt.ir</span> (نسخه <span className="font-mono">v1</span>) با کلید رمزنگاری‌شده در پایگاه داده
              </p>
              <span
                className={`mt-1 inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-medium ${
                  config?.hasGapgptApiKey
                    ? 'bg-emerald-100 text-emerald-800'
                    : 'bg-slate-100 text-slate-600'
                }`}
              >
                {config?.hasGapgptApiKey
                  ? `کلید در پایگاه داده ثبت شده (${config.gapgptApiKeyMasked})`
                  : 'کلید در پایگاه داده ثبت نشده'}
              </span>
            </button>
          </div>

          {/* GapGPT Database API Key & Connection Settings */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
                <KeyRound className="h-4 w-4 text-slate-600" />
                تنظیمات پایه و کلید اختصاصی GapGPT (ذخیره رمزنگاری‌شده در پایگاه داده)
              </div>
              {config?.hasGapgptApiKey && (
                <button
                  type="button"
                  onClick={handleClearGapgptKey}
                  disabled={saving}
                  className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50"
                >
                  <Trash2 className="h-3 w-3" />
                  حذف کلید ذخیره‌شده
                </button>
              )}
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <div className="md:col-span-2">
                <label
                  htmlFor="gapgpt-api-key"
                  className="block text-xs font-semibold text-slate-700"
                >
                  کلید API گپ‌جی‌پی‌تی (ذخیره امن در پایگاه داده)
                </label>
                <div className="relative mt-1.5">
                  <input
                    id="gapgpt-api-key"
                    type={showKey ? 'text' : 'password'}
                    value={gapgptApiKey}
                    onChange={(e) => setGapgptApiKey(e.target.value)}
                    dir={gapgptApiKey ? 'ltr' : 'rtl'}
                    autoComplete="new-password"
                    placeholder={
                      config?.hasGapgptApiKey
                        ? `کلید فعلی (${config.gapgptApiKeyMasked}) فعال است — برای تغییر وارد کنید`
                        : 'کلید API دریافت‌شده از GapGPT را وارد کنید'
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white pr-3.5 py-2 pl-10 font-mono text-xs text-slate-900 focus:border-sky-700 focus:outline-none focus:ring-2 focus:ring-sky-700/20"
                  />
                  <button
                    type="button"
                    onClick={() => setShowKey((prev) => !prev)}
                    aria-label={showKey ? 'مخفی‌کردن کلید' : 'نمایش کلید'}
                    className="absolute left-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-700"
                  >
                    {showKey ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>

              <div>
                <label
                  htmlFor="gapgpt-base-url"
                  className="block text-xs font-semibold text-slate-700"
                >
                  آدرس پایه سرویس (Base URL)
                </label>
                <input
                  id="gapgpt-base-url"
                  type="url"
                  dir="ltr"
                  value={gapgptBaseUrl}
                  onChange={(e) => setGapgptBaseUrl(e.target.value)}
                  placeholder="https://api.gapgpt.ir"
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 font-mono text-xs text-slate-900 focus:border-sky-700 focus:outline-none focus:ring-2 focus:ring-sky-700/20"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="gapgpt-api-version"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    نسخه API
                  </label>
                  <input
                    id="gapgpt-api-version"
                    type="text"
                    dir="ltr"
                    value={gapgptApiVersion}
                    onChange={(e) => setGapgptApiVersion(e.target.value)}
                    placeholder="v1"
                    className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 font-mono text-xs text-slate-900 focus:border-sky-700 focus:outline-none focus:ring-2 focus:ring-sky-700/20"
                  />
                </div>

                <div>
                  <label
                    htmlFor="gapgpt-model"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    نام مدل پیش‌فرض
                  </label>
                  <input
                    id="gapgpt-model"
                    type="text"
                    dir="ltr"
                    list="gapgpt-model-presets"
                    value={gapgptModel}
                    onChange={(e) => setGapgptModel(e.target.value)}
                    placeholder="gemini-2.5-pro"
                    className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 font-mono text-xs text-slate-900 focus:border-sky-700 focus:outline-none focus:ring-2 focus:ring-sky-700/20"
                  />
                  <datalist id="gapgpt-model-presets">
                    {GAPGPT_MODEL_PRESETS.map((m) => (
                      <option key={m} value={m} />
                    ))}
                  </datalist>
                </div>
              </div>
            </div>

            {/* Per-Task GapGPT Model Selection */}
            <div className="border-t border-slate-200 pt-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
                  <Layers className="h-4 w-4 text-sky-800" />
                  تعیین مدل اختصاصی برای هر وظیفه (GapGPT)
                </div>
                <span className="text-[11px] text-slate-500">
                  در صورت خالی‌بودن هر فیلد، مدل پیش‌فرض ({gapgptModel.trim() || 'gemini-2.5-pro'}) استفاده می‌شود.
                </span>
              </div>

              <div
                data-testid="gapgpt-task-models-list"
                className="grid gap-3 md:grid-cols-2"
              >
                {AI_TASK_CATALOG.map((task) => {
                  const currentValue = gapgptTaskModels[task.key] ?? '';
                  const isTestingTask = testingTarget === task.key;
                  return (
                    <div
                      key={task.key}
                      className="flex flex-col justify-between gap-3 rounded-lg border border-slate-200 bg-white p-3.5"
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <label
                            htmlFor={`gapgpt-task-${task.key}`}
                            className="text-xs font-bold text-slate-900"
                          >
                            {task.label}
                          </label>
                          <span className="inline-flex shrink-0 items-center rounded bg-slate-100 px-2 py-0.5 font-mono text-[10px] text-slate-600">
                            Gemini: {task.directGeminiModel}
                          </span>
                        </div>
                        <p className="text-[11px] leading-4 text-slate-500">
                          {task.description}
                        </p>
                      </div>

                      <div className="flex items-center gap-2">
                        <input
                          id={`gapgpt-task-${task.key}`}
                          type="text"
                          dir="ltr"
                          list="gapgpt-model-presets"
                          value={currentValue}
                          onChange={(e) =>
                            handleTaskModelChange(task.key, e.target.value)
                          }
                          placeholder={`پیش‌فرض (${gapgptModel.trim() || 'gemini-2.5-pro'})`}
                          className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 font-mono text-xs text-slate-900 focus:border-sky-700 focus:bg-white focus:outline-none focus:ring-2 focus:ring-sky-700/20"
                        />
                        <button
                          type="button"
                          onClick={() => handleTestConnection(task.key)}
                          disabled={testing || saving}
                          aria-label={`تست مدل ${task.label}`}
                          className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                        >
                          {isTestingTask ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <Zap className="h-3 w-3 text-amber-600" />
                          )}
                          تست
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="text-[11px] text-slate-500">
              {config?.updatedAt
                ? `آخرین به‌روزرسانی توسط ${config.updatedBy || 'مدیر کل'}`
                : 'تغییرات بلافاصله برای کل سامانه اعمال می‌شود.'}
            </div>

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => handleTestConnection()}
                disabled={testing || saving}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                {testingTarget === 'default' ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Zap className="h-3.5 w-3.5 text-amber-600" />
                )}
                {testingTarget === 'default' ? 'در حال آزمایش...' : 'تست اتصال'}
              </button>

              <button
                type="submit"
                disabled={saving || testing}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                {saving ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Save className="h-3.5 w-3.5" />
                )}
                {saving ? 'در حال ذخیره...' : 'ذخیره تنظیمات'}
              </button>
            </div>
          </div>
        </form>
      )}
    </section>
  );
}
