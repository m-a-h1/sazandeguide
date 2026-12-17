'use client';

import React, { useEffect, useState } from 'react';
import { Sliders, Type, Check, RotateCcw } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { toPersianDigits } from '../utils/jalali';

const FONT_SIZE_PRESETS = [
  { scale: 0.9, label: 'کوچک (۹۰٪)', description: 'فشرده‌تر برای صفحه‌نمایش‌های کوچک‌تر' },
  { scale: 1.0, label: 'عادی / پیش‌فرض (۱۰۰٪)', description: 'اندازه استاندارد و خوانا برای همه دستگاه‌ها' },
  { scale: 1.1, label: 'بزرگ (۱۱۰٪)', description: 'مناسب برای خوانایی بهتر' },
  { scale: 1.2, label: 'خیلی بزرگ (۱۲۰٪)', description: 'بزرگ‌نمایی مناسب برای وضوح بالا' },
  { scale: 1.3, label: 'بسیار بزرگ (۱۳۰٪)', description: 'حداکثر خوانایی و درشت‌نمایی متون' },
];

export function SettingsView() {
  const { user } = useAuth();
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
            <h1 className="text-lg font-bold text-slate-900">تنظیمات نمایش و فونت سایت</h1>
          </div>
          <p className="mt-1 text-xs text-slate-500">
            اندازه فونت و مقیاس نمایشی این سامانه روی هر دستگاه و برای هر کاربر به‌صورت اختصاصی ذخیره می‌شود.
          </p>
        </div>
        {savedMessage && (
          <div className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs font-semibold text-emerald-800 animate-fade-in">
            <Check className="h-4 w-4" />
            تنظیمات فونت ذخیره شد
          </div>
        )}
      </div>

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

        {/* Live Preview Box */}
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-5 space-y-3">
          <span className="text-xs font-semibold text-slate-700">پیش‌نمایش زنده اندازه متن:</span>
          <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-2">
            <h3 className="text-base font-bold text-slate-900">پروژه تجاری و مسکونی مفخم</h3>
            <p className="text-sm text-slate-700 leading-6">
              این یک متن آزمایشی برای بررسی خوانایی و اندازه فونت سامانه در مقیاس فعلی ({toPersianDigits(Math.round(currentScale * 100))}٪) است. تمامی اعداد و جداول مالی متناسب با انتخاب شما تغییر می‌کنند.
            </p>
            <div className="flex items-center gap-3 pt-2 text-xs text-slate-500">
              <span>کاربر: <strong className="text-slate-800">{user?.displayName || user?.username || 'مهمان'}</strong></span>
              <span>·</span>
              <span>دستگاه: <strong className="text-slate-800">ذخیره‌سازی محلی اختصاصی</strong></span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
