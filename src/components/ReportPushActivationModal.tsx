'use client';

import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  BellOff,
  BellRing,
  CheckCircle2,
  ExternalLink,
  Loader2,
  RefreshCw,
  Send,
  X,
} from 'lucide-react';
import type { ReportPushController } from '../hooks/useReportPushNotifications';
import { toPersianDigits } from '../utils/jalali';

interface ReportPushActivationModalProps {
  open: boolean;
  controller: ReportPushController;
  onClose: () => void;
  showDismissOptions?: boolean;
}

function getSafeOpenInNewTabUrl(): string {
  if (typeof window === 'undefined') {
    return '/dashboard?section=admin_reports';
  }
  try {
    const parsed = new URL(window.location.href);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      parsed.searchParams.set('section', 'admin_reports');
      return parsed.toString();
    }
  } catch {}
  return '/dashboard?section=admin_reports';
}

export function ReportPushActivationModal({
  open,
  controller,
  onClose,
  showDismissOptions = false,
}: ReportPushActivationModalProps) {
  const [newTabUrl, setNewTabUrl] = useState('/dashboard?section=admin_reports');

  useEffect(() => {
    if (!open) return;
    setNewTabUrl(getSafeOpenInNewTabUrl());
  }, [open]);

  if (!open) return null;

  const {
    uiState,
    activeDevicesCount,
    busy,
    testing,
    loading,
    notice,
    enable,
    disable,
    sendTest,
    refresh,
    dismissForSession,
    dismissPermanently,
  } = controller;

  const handleClose = () => {
    if (showDismissOptions && uiState !== 'subscribed') {
      dismissForSession();
    }
    onClose();
  };

  const handleNeverShowAgain = () => {
    dismissPermanently();
    onClose();
  };

  const isSubscribed = uiState === 'subscribed';
  const isEmbedded = uiState === 'embedded';
  const isDenied = uiState === 'denied';
  const isUnsupported = uiState === 'unsupported';
  const isUnconfigured = uiState === 'unconfigured';
  const isReady = uiState === 'ready';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overflow-hidden bg-slate-900/50 p-2.5 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="report-push-modal-title"
    >
      <div className="flex max-h-[calc(100dvh-1.25rem)] sm:max-h-[calc(100dvh-2rem)] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl">
        {/* Header */}
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-slate-200 px-4 py-3.5 sm:px-5 sm:py-4">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                isSubscribed
                  ? 'bg-emerald-50 text-emerald-700'
                  : isEmbedded || isDenied
                    ? 'bg-amber-50 text-amber-700'
                    : 'bg-slate-100 text-slate-900'
              }`}
            >
              {isSubscribed ? (
                <BellRing className="h-5 w-5" />
              ) : isEmbedded || isDenied ? (
                <AlertTriangle className="h-5 w-5" />
              ) : (
                <Bell className="h-5 w-5" />
              )}
            </div>
            <div className="min-w-0">
              <h2
                id="report-push-modal-title"
                className="text-sm font-extrabold text-slate-900"
              >
                {isSubscribed
                  ? 'اعلان فوری گزارش‌ها فعال است'
                  : 'فعال‌سازی اعلان گزارش‌های جدید'}
              </h2>
              <p className="mt-0.5 text-[11px] text-slate-500">
                {isSubscribed
                  ? `${toPersianDigits(activeDevicesCount)} دستگاه ثبت‌شده برای دریافت اعلان`
                  : 'دریافت اطلاعیه لحظه‌ای با نام فرستنده'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleClose}
            aria-label="بستن پنجره اعلان"
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain space-y-4 p-4 sm:p-5 text-xs leading-6 text-slate-700">
          {notice && (
            <div
              className={`rounded-lg border px-3.5 py-2.5 text-xs font-medium ${
                notice.type === 'ok'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                  : notice.type === 'err'
                    ? 'border-red-200 bg-red-50 text-red-900'
                    : 'border-slate-200 bg-slate-50 text-slate-700'
              }`}
            >
              {notice.text}
            </div>
          )}

          {isReady && (
            <div className="space-y-3">
              <p>
                با فعال‌سازی اعلان مرورگر، هر زمان یکی از کاربران تیم گزارش
                روزانه جدیدی ثبت کند، بلافاصله اعلانی حاوی{' '}
                <strong className="text-slate-900">نام فرستنده</strong> و عنوان
                گزارش روی این دستگاه دریافت می‌کنید.
              </p>
              <ul className="space-y-1.5 rounded-xl border border-slate-200 bg-slate-50 p-3 text-[11px] text-slate-700">
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                  <span>نمایش فوری حتی زمانی که سامانه بسته است</span>
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                  <span>با کلیک روی اعلان، مستقیم به بخش گزارش‌های کاربران می‌روید</span>
                </li>
              </ul>
            </div>
          )}

          {isEmbedded && (
            <div className="space-y-3">
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-amber-950">
                <p className="font-bold">
                  سامانه داخل پنجره پیش‌نمایش باز شده است
                </p>
                <p className="mt-1 text-[11px] leading-5">
                  حتی اگر مجوز اعلان برای سایت میزبان فعال باشد، مرورگرها داخل
                  فریم پیش‌نمایش اجازه ثبت اعلان Push نمی‌دهند. برای فعال‌سازی،
                  سامانه را در یک تب مستقل باز کنید و مجوز اعلان را همان‌جا
                  تأیید نمایید.
                </p>
              </div>
            </div>
          )}

          {isDenied && (
            <div className="space-y-3">
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-amber-950">
                <p className="font-bold">مجوز اعلان در مرورگر مسدود است</p>
                <ol className="mt-2 list-decimal space-y-1 pr-4 text-[11px] leading-5">
                  <li>روی آیکون قفل یا تنظیمات در کنار نوار آدرس مرورگر کلیک کنید.</li>
                  <li>گزینه <strong>Notifications / اعلان‌ها</strong> را روی Allow قرار دهید.</li>
                  <li>صفحه را یک بار تازه‌سازی کنید یا دکمه «بررسی مجدد» را بزنید.</li>
                </ol>
              </div>
            </div>
          )}

          {isUnsupported && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-[11px] leading-5 text-slate-700">
              این مرورگر یا محیط از اعلان وب (Web Push) پشتیبانی نمی‌کند. در
              آیفون و آیپد، ابتدا سامانه را از منوی Share با گزینه{' '}
              <strong>Add to Home Screen</strong> به صفحه اصلی اضافه کنید و سپس
              از همان آیکون وارد شوید.
            </div>
          )}

          {isUnconfigured && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-[11px] leading-5 text-slate-700">
              کلیدهای امنیتی ارسال اعلان (VAPID) هنوز روی سرور تنظیم نشده‌اند.
              پس از ثبت کلیدهای <span dir="ltr">VAPID_PUBLIC_KEY</span> و{' '}
              <span dir="ltr">VAPID_PRIVATE_KEY</span>، این گزینه قابل فعال‌سازی
              خواهد بود.
            </div>
          )}

          {isSubscribed && (
            <div className="space-y-3">
              <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-emerald-950">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" />
                <span className="text-[11px] font-medium">
                  این دستگاه برای دریافت اعلان گزارش‌های جدید با نام فرستنده ثبت
                  شده است.
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void sendTest()}
                  disabled={testing || busy}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-sky-300 bg-sky-50 px-3 py-2 text-xs font-semibold text-sky-900 hover:bg-sky-100 disabled:opacity-50"
                >
                  {testing ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Send className="h-3.5 w-3.5" />
                  )}
                  ارسال اعلان آزمایشی
                </button>
                <button
                  type="button"
                  onClick={() => void disable()}
                  disabled={busy || testing}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  <BellOff className="h-3.5 w-3.5" />
                  غیرفعال‌سازی روی این دستگاه
                </button>
              </div>
            </div>
          )}

          {loading && !isSubscribed && (
            <div className="flex items-center justify-center gap-2 py-4 text-xs text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>در حال بررسی وضعیت اعلان مرورگر...</span>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 px-5 py-3.5">
          <div>
            {showDismissOptions && !isSubscribed && (
              <button
                type="button"
                onClick={handleNeverShowAgain}
                className="text-[11px] font-medium text-slate-500 hover:text-slate-800 hover:underline"
              >
                دیگر نمایش داده نشود
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleClose}
              className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              {isSubscribed || isUnconfigured || isUnsupported
                ? 'بستن'
                : 'بعداً'}
            </button>

            {isReady && (
              <button
                type="button"
                onClick={() => void enable()}
                disabled={busy}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-60"
              >
                {busy ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Bell className="h-3.5 w-3.5" />
                )}
                فعال‌سازی اعلان
              </button>
            )}

            {isEmbedded && (
              <a
                href={newTabUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                باز کردن در تب جدید
              </a>
            )}

            {isDenied && (
              <button
                type="button"
                onClick={() => void refresh()}
                disabled={loading}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-60"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`}
                />
                بررسی مجدد
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
