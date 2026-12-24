'use client';

import React, { useState } from 'react';
import { Download, MoreVertical, Share, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'header' | 'sidebar' | 'login';
}

export function PWAInstallButton({ variant = 'header' }: PWAInstallButtonProps) {
  const { installMode, install } = usePWAInstall();
  const [guideOpen, setGuideOpen] = useState(false);

  if (installMode === 'hidden') {
    return null;
  }

  const handleClick = async () => {
    if (installMode === 'prompt') {
      await install();
      return;
    }
    setGuideOpen(true);
  };

  const label =
    installMode === 'prompt'
      ? 'نصب اپلیکیشن'
      : variant === 'header'
        ? 'نصب روی گوشی'
        : 'نصب اپلیکیشن روی گوشی';

  const buttonClass =
    variant === 'sidebar'
      ? 'flex w-full items-center justify-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs font-semibold text-sky-900 hover:bg-sky-100 transition-colors'
      : variant === 'login'
        ? 'inline-flex w-full items-center justify-center gap-2 rounded-lg border border-sky-200 bg-sky-50 px-4 py-2 text-xs font-semibold text-sky-900 hover:bg-sky-100 transition-colors'
        : 'inline-flex items-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs font-semibold text-sky-900 hover:bg-sky-100 whitespace-nowrap shrink-0';

  return (
    <>
      <button type="button" onClick={handleClick} className={buttonClass}>
        {installMode === 'prompt' ? (
          <Download className="h-3.5 w-3.5 shrink-0" />
        ) : (
          <Smartphone className="h-3.5 w-3.5 shrink-0" />
        )}
        <span>{label}</span>
      </button>

      {guideOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center overflow-hidden bg-slate-900/50 p-2.5 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-install-guide-title"
        >
          <div className="flex max-h-[calc(100dvh-1.25rem)] sm:max-h-[calc(100dvh-2rem)] w-full max-w-sm flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xl">
            <div className="flex shrink-0 items-start justify-between gap-3">
              <div className="flex min-w-0 items-center gap-2.5">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-900 text-sky-400">
                  <Smartphone className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <h3
                    id="pwa-install-guide-title"
                    className="text-sm font-bold text-slate-900"
                  >
                    {installMode === 'ios_guide'
                      ? 'نصب روی آیفون و آیپد'
                      : 'نصب اپلیکیشن روی گوشی اندروید'}
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    دسترسی مستقیم از صفحه اصلی گوشی
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setGuideOpen(false)}
                aria-label="بستن راهنمای نصب"
                className="shrink-0 rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 flex-1 min-h-0 overflow-y-auto overscroll-contain">
            {installMode === 'ios_guide' ? (
              <ol className="space-y-2.5 text-xs leading-6 text-slate-700">
                <li className="flex items-start gap-2 rounded-lg bg-slate-50 p-2.5">
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-slate-900 text-[11px] font-bold text-white">
                    ۱
                  </span>
                  <span>
                    در نوار مرورگر <strong>Safari</strong> دکمه اشتراک‌گذاری{' '}
                    <span className="inline-flex items-center gap-1 rounded bg-white px-1.5 py-0.5 font-semibold text-slate-900 border border-slate-200">
                      <Share className="h-3 w-3" />
                      Share
                    </span>{' '}
                    را بزنید.
                  </span>
                </li>
                <li className="flex items-start gap-2 rounded-lg bg-slate-50 p-2.5">
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-slate-900 text-[11px] font-bold text-white">
                    ۲
                  </span>
                  <span>
                    صفحه را به پایین بکشید و گزینه{' '}
                    <strong>Add to Home Screen</strong> (افزودن به صفحه اصلی) را
                    انتخاب کنید.
                  </span>
                </li>
                <li className="flex items-start gap-2 rounded-lg bg-slate-50 p-2.5">
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-slate-900 text-[11px] font-bold text-white">
                    ۳
                  </span>
                  <span>
                    در پایان دکمه <strong>Add</strong> را بزنید تا آیکون برنامه روی
                    صفحه اصلی قرار بگیرد.
                  </span>
                </li>
              </ol>
            ) : (
              <ol className="mt-4 space-y-2.5 text-xs leading-6 text-slate-700">
                <li className="flex items-start gap-2 rounded-lg bg-slate-50 p-2.5">
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-slate-900 text-[11px] font-bold text-white">
                    ۱
                  </span>
                  <span>
                    در مرورگر <strong>Chrome</strong> دکمه منو{' '}
                    <span className="inline-flex items-center rounded bg-white px-1 py-0.5 border border-slate-200">
                      <MoreVertical className="h-3.5 w-3.5" />
                    </span>{' '}
                    در بالای صفحه را بزنید.
                  </span>
                </li>
                <li className="flex items-start gap-2 rounded-lg bg-slate-50 p-2.5">
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-slate-900 text-[11px] font-bold text-white">
                    ۲
                  </span>
                  <span>
                    گزینه <strong>نصب برنامه (Install app)</strong> یا{' '}
                    <strong>افزودن به صفحه اصلی</strong> را انتخاب کنید.
                  </span>
                </li>
              </ol>
            )}
            </div>

            <button
              type="button"
              onClick={() => setGuideOpen(false)}
              className="mt-4 shrink-0 w-full rounded-lg bg-slate-900 py-2 text-xs font-semibold text-white hover:bg-slate-800"
            >
              متوجه شدم
            </button>
          </div>
        </div>
      )}
    </>
  );
}
