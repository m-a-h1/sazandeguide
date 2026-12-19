'use client';

import React, { useState } from 'react';
import { Bell, BellRing, Loader2, Send, Settings2 } from 'lucide-react';
import { useReportPushNotifications } from '../hooks/useReportPushNotifications';
import { toPersianDigits } from '../utils/jalali';
import { ReportPushActivationModal } from './ReportPushActivationModal';

export function ReportPushNotificationControl() {
  const controller = useReportPushNotifications();
  const [modalOpen, setModalOpen] = useState(false);

  const {
    uiState,
    loading,
    testing,
    busy,
    activeDevicesCount,
    notice,
    clearNotice,
    sendTest,
  } = controller;

  if (loading && uiState === 'loading') {
    return null;
  }

  const isSubscribed = uiState === 'subscribed';
  const isEmbedded = uiState === 'embedded';
  const isDenied = uiState === 'denied';

  const statusText =
    uiState === 'unconfigured'
      ? 'نیازمند تنظیم کلیدهای VAPID روی سرور'
      : uiState === 'unsupported'
        ? 'نیازمند افزودن به صفحه اصلی در آیفون یا مرورگر پشتیبان'
        : isEmbedded
          ? 'در پنجره پیش‌نمایش غیرفعال است — برای فعال‌سازی راهنما را ببینید.'
          : isDenied
            ? 'مجوز اعلان در مرورگر مسدود است.'
            : isSubscribed
              ? `فعال روی این دستگاه (${toPersianDigits(activeDevicesCount)} دستگاه ثبت‌شده)`
              : activeDevicesCount > 0
                ? `غیرفعال روی این دستگاه (${toPersianDigits(activeDevicesCount)} دستگاه دیگر فعال است)`
                : 'غیرفعال روی این دستگاه';

  const buttonLabel = isSubscribed
    ? 'تنظیمات اعلان'
    : isEmbedded || isDenied
      ? 'راهنمای فعال‌سازی'
      : uiState === 'unconfigured' || uiState === 'unsupported'
        ? 'مشاهده وضعیت'
        : 'فعال‌سازی اعلان';

  return (
    <>
      <div className="flex flex-col gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            {isSubscribed ? (
              <BellRing className="h-4 w-4 shrink-0 text-emerald-700" />
            ) : (
              <Bell className="h-4 w-4 shrink-0 text-slate-600" />
            )}
            <div className="min-w-0">
              <span className="font-bold text-slate-900">
                اعلان فوری (Push) گزارش‌های جدید
              </span>
              <span className="mr-2 text-[11px] text-slate-500">
                {statusText}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            {isSubscribed && (
              <button
                type="button"
                onClick={() => void sendTest()}
                disabled={testing || busy}
                className="inline-flex items-center gap-1 rounded-lg border border-sky-300 bg-sky-50 px-2.5 py-1.5 text-[11px] font-semibold text-sky-900 hover:bg-sky-100 disabled:opacity-50"
              >
                {testing ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Send className="h-3 w-3" />
                )}
                تست اعلان
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                clearNotice();
                setModalOpen(true);
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[11px] font-bold transition-colors ${
                isSubscribed
                  ? 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                  : 'bg-slate-900 text-white hover:bg-slate-800'
              }`}
            >
              {isSubscribed ? (
                <Settings2 className="h-3.5 w-3.5" />
              ) : (
                <Bell className="h-3.5 w-3.5" />
              )}
              {buttonLabel}
            </button>
          </div>
        </div>

        {notice && !modalOpen && (
          <div
            className={`rounded border px-2.5 py-1.5 text-[11px] ${
              notice.type === 'ok'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                : notice.type === 'err'
                  ? 'border-red-200 bg-red-50 text-red-900'
                  : 'border-slate-200 bg-white text-slate-700'
            }`}
          >
            {notice.text}
          </div>
        )}
      </div>

      <ReportPushActivationModal
        open={modalOpen}
        controller={controller}
        onClose={() => setModalOpen(false)}
      />
    </>
  );
}

export function AdminPushPromptHost() {
  const controller = useReportPushNotifications();
  const [latchedOpen, setLatchedOpen] = useState(false);
  const [closedManually, setClosedManually] = useState(false);

  React.useEffect(() => {
    if (!closedManually && controller.shouldAutoOpen && !latchedOpen) {
      setLatchedOpen(true);
    }
  }, [closedManually, controller.shouldAutoOpen, latchedOpen]);

  return (
    <ReportPushActivationModal
      open={latchedOpen && !closedManually}
      controller={controller}
      showDismissOptions
      onClose={() => {
        setClosedManually(true);
        setLatchedOpen(false);
      }}
    />
  );
}
