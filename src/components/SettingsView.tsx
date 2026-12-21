'use client';

import React, { useEffect, useState } from 'react';
import { Bell, Sliders, Type, Check, RotateCcw } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { ReportPushNotificationControl } from './ReportPushNotificationControl';

const FONT_SIZE_PRESETS = [
  { scale: 0.9, label: 'کوچک (۹۰٪)', description: 'فشرده‌تر برای صفحه‌نمایش‌های کوچک‌تر' },
  { scale: 1.0, label: 'عادی / پیش‌فرض (۱۰۰٪)', description: 'اندازه استاندارد و خوانا برای همه دستگاه‌ها' },
  { scale: 1.1, label: 'بزرگ (۱۱۰٪)', description: 'مناسب برای خوانایی بهتر' },
  { scale: 1.2, label: 'خیلی بزرگ (۱۲۰٪)', description: 'بزرگ‌نمایی مناسب برای وضوح بالا' },
  { scale: 1.3, label: 'بسیار بزرگ (۱۳۰٪)', description: 'حداکثر خوانایی و درشت‌نمایی متون' },
];

export function SettingsView() {
  const { user } = useAuth();
  const isBuilderAdmin = Boolean(
    user?.isWorkspaceAdmin && user?.actorType === 'builder_admin'
  );
  const canUsePush =
    user?.actorType === 'builder_admin' || user?.actorType === 'team_user';
  const storageKey = `builder_app_font_scale_${user?.username || 'guest'}`;

  const [currentScale, setCurrentScale] = useState<number>(1.0);
  const [savedMessage, setSavedMessage] = useState(false);

  useEffect(() => {
    try {
      const stored = localStorage.getItem(storageKey);
      if (stored) {
        const parsed = parseFloat(stored);
        if (Number.isFinite(parsed) && parsed >= 0.8 && parsed <= 1.5) {
          setCurrentScale(parsed);
          document.documentElement.style.fontSize = `${parsed * 16}px`;
        }
      }
    } catch {}
  }, [storageKey]);

  const handleSelectScale = (scale: number) => {
    setCurrentScale(scale);
    try {
      localStorage.setItem(storageKey, String(scale));
      document.documentElement.style.fontSize = `${scale * 16}px`;
      setSavedMessage(true);
      setTimeout(() => setSavedMessage(false), 2500);
    } catch {}
  };

  const handleReset = () => {
    handleSelectScale(1.0);
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <div>
          <div className="inline-flex items-center gap-2 text-sky-800">
            <Sliders className="h-5 w-5" />
            <h1 className="text-lg font-bold text-slate-900">تنظیمات</h1>
          </div>
          <p className="mt-1 text-xs text-slate-500">
            مدیریت نمایش، اندازه فونت و{canUsePush ? ' تنظیمات اعلان‌های فوری اختصاصی حساب شما' : ' ترجیحات کاربری این دستگاه'}.
          </p>
        </div>
        {savedMessage && (
          <div className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs font-semibold text-emerald-800 animate-fade-in">
            <Check className="h-4 w-4" />
            تنظیمات فونت ذخیره شد
          </div>
        )}
      </div>

      {canUsePush && (
        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm space-y-4">
          <div className="flex items-center gap-2 border-b border-slate-100 pb-4">
            <Bell className="h-5 w-5 text-slate-700" />
            <div>
              <h2 className="text-sm font-bold text-slate-900">اعلان‌های فوری (Push) اختصاصی کاربر</h2>
              <p className="mt-0.5 text-[11px] text-slate-500">
                {isBuilderAdmin
                  ? 'دریافت اعلان ثبت گزارش جدید کاربران و پیام‌های دستیار فرایند ساخت (فقط زمانی که داخل چت نیستید و فقط برای حساب خودتان).'
                  : 'دریافت اعلان پیام‌ها و پرسش‌های دستیار فرایند ساخت فقط برای حساب کاربری شما و فقط زمانی که در صفحه چت نیستید.'}
              </p>
            </div>
          </div>
          <ReportPushNotificationControl />
        </div>
      )}

      {/* Font Size Settings Card */}
      <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm space-y-6">
        <div className="flex items-center justify-between border-b border-slate-100 pb-4">
          <div className="flex items-center gap-2">
            <Type className="h-5 w-5 text-slate-700" />
            <h2 className="text-sm font-bold text-slate-900">انتخاب اندازه فونت سامانه</h2>
          </div>
          <button
            type="button"
            onClick={handleReset}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            بازنشانی به پیش‌فرض
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {FONT_SIZE_PRESETS.map((preset) => {
            const active = currentScale === preset.scale;
            return (
              <button
                key={preset.scale}
                type="button"
                onClick={() => handleSelectScale(preset.scale)}
                className={`flex flex-col items-start rounded-xl border p-4 text-right transition-all ${
                  active
                    ? 'border-sky-700 bg-sky-50/70 shadow-xs ring-2 ring-sky-700/20'
                    : 'border-slate-200 bg-slate-50/50 hover:border-slate-300 hover:bg-slate-50'
                }`}
              >
                <div className="flex w-full items-center justify-between">
                  <span className={`text-sm font-bold ${active ? 'text-sky-950' : 'text-slate-900'}`}>
                    {preset.label}
                  </span>
                  {active && (
                    <span className="flex h-5 w-5 items-center justify-center rounded-full bg-sky-700 text-white">
                      <Check className="h-3.5 w-3.5" />
                    </span>
                  )}
                </div>
                <p className="mt-1 text-xs text-slate-500">{preset.description}</p>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
