'use client';

import React, { useEffect, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Download,
  Edit3,
  Eye,
  FileText,
  Mic,
  RefreshCw,
  Trash2,
  Volume2,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import type { DailyReport } from '../types/app';
import {
  formatAudioDuration,
  getAudioExtensionForMime,
  isReportAiPending,
  sanitizeAudioMimeType,
} from '../utils/dailyReport';
import { formatJalaliDisplay, toPersianDigits } from '../utils/jalali';
import { ReportAudioPlayer } from './ReportAudioPlayer';

interface ReportCardProps {
  report: DailyReport;
  mode: 'user' | 'admin';
  cardRef?: (el: HTMLElement | null) => void;
  onToggleRead?: (report: DailyReport, nextIsRead: boolean) => Promise<void>;
  onAutoMarkRead?: (report: DailyReport) => void;
  onRetryTranscribe?: (report: DailyReport) => Promise<void>;
  onEdit?: (report: DailyReport) => void;
  onDelete?: (report: DailyReport) => Promise<void>;
}

function formatPersianTime(iso: string): string {
  try {
    const dt = new Date(iso);
    const h = String(dt.getHours()).padStart(2, '0');
    const m = String(dt.getMinutes()).padStart(2, '0');
    return toPersianDigits(`${h}:${m}`);
  } catch {
    return '';
  }
}

export function ReportCard({
  report,
  mode,
  cardRef,
  onToggleRead,
  onAutoMarkRead,
  onRetryTranscribe,
  onEdit,
  onDelete,
}: ReportCardProps) {
  const { getAuthHeaders } = useAuth();
  const [transcriptOpen, setTranscriptOpen] = useState(false);
  const [audioBlobUrl, setAudioBlobUrl] = useState<string | null>(null);
  const [audioLoading, setAudioLoading] = useState(false);
  const [audioDownloading, setAudioDownloading] = useState(false);
  const [audioError, setAudioError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      if (audioBlobUrl) {
        URL.revokeObjectURL(audioBlobUrl);
      }
    };
  }, [audioBlobUrl]);

  const fetchAudioBlobUrl = async (): Promise<string | null> => {
    if (audioBlobUrl) return audioBlobUrl;
    if (!report.audioUrl) return null;
    const res = await fetch(report.audioUrl, {
      credentials: 'include',
      headers: getAuthHeaders(),
    });
    if (!res.ok) {
      const errBody = await res.json().catch(() => ({}));
      throw new Error(errBody.error || 'بارگذاری فایل صوتی انجام نشد.');
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    setAudioBlobUrl(url);
    return url;
  };

  const handleLoadAndPlayAudio = async () => {
    if (audioBlobUrl || audioLoading || !report.audioUrl) return;
    setAudioLoading(true);
    setAudioError(null);
    try {
      await fetchAudioBlobUrl();
      if (mode === 'admin' && !report.isRead && onAutoMarkRead) {
        onAutoMarkRead(report);
      }
    } catch (err: unknown) {
      setAudioError(
        err instanceof Error ? err.message : 'خطا در دریافت فایل صوتی.'
      );
    } finally {
      setAudioLoading(false);
    }
  };

  const handleDownloadAudio = async () => {
    if (audioDownloading || !report.audioUrl) return;
    setAudioDownloading(true);
    setAudioError(null);
    try {
      const url = await fetchAudioBlobUrl();
      if (!url) return;
      const sanitizedMime = sanitizeAudioMimeType(report.audioMimeType);
      const ext = sanitizedMime ? getAudioExtensionForMime(sanitizedMime) : 'webm';
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `voice-report-${report.id}.${ext}`;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      if (mode === 'admin' && !report.isRead && onAutoMarkRead) {
        onAutoMarkRead(report);
      }
    } catch (err: unknown) {
      setAudioError(
        err instanceof Error ? err.message : 'خطا در دانلود فایل صوتی.'
      );
    } finally {
      setAudioDownloading(false);
    }
  };

  const handleToggleTranscript = () => {
    const next = !transcriptOpen;
    setTranscriptOpen(next);
    if (next && mode === 'admin' && !report.isRead && onAutoMarkRead) {
      onAutoMarkRead(report);
    }
  };

  const handleToggleReadClick = async () => {
    if (!onToggleRead) return;
    setBusyAction('read');
    try {
      await onToggleRead(report, !report.isRead);
    } finally {
      setBusyAction(null);
    }
  };

  const handleRetryClick = async () => {
    if (!onRetryTranscribe) return;
    setBusyAction('retry');
    try {
      await onRetryTranscribe(report);
    } finally {
      setBusyAction(null);
    }
  };

  const handleDeleteClick = async () => {
    if (!onDelete) return;
    setBusyAction('delete');
    try {
      await onDelete(report);
    } finally {
      setBusyAction(null);
      setConfirmDelete(false);
    }
  };

  const createdTime = formatPersianTime(report.createdAt);

  return (
    <article
      ref={cardRef}
      data-report-id={report.id}
      data-report-unread={mode === 'admin' && !report.isRead ? 'true' : 'false'}
      className={`rounded-xl border bg-white p-4 transition-colors ${
        mode === 'admin' && !report.isRead
          ? 'border-amber-300 bg-amber-50/20'
          : 'border-slate-200'
      }`}
    >
      {/* Header row */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-bold text-slate-900">{report.title}</h3>
            {mode === 'admin' && (
              <span
                className={`text-[11px] font-bold ${
                  report.isRead ? 'text-emerald-700' : 'text-amber-700'
                }`}
              >
                · {report.isRead ? 'خوانده‌شده' : 'خوانده‌نشده'}
              </span>
            )}
            {mode === 'user' && (
              <span
                className={`text-[11px] font-semibold ${
                  report.isRead ? 'text-emerald-700' : 'text-slate-500'
                }`}
              >
                · {report.isRead ? 'مشاهده‌شده توسط مدیر' : 'در انتظار بررسی مدیر'}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 tabular-nums">
            {mode === 'admin' && (
              <>
                <span className="font-semibold text-slate-800">
                  {report.authorName}
                </span>
                {report.authorJobTitle && (
                  <>
                    <span>·</span>
                    <span>{report.authorJobTitle}</span>
                  </>
                )}
                <span>·</span>
              </>
            )}
            <span>{formatJalaliDisplay(report.reportDateJalali)}</span>
            {createdTime && (
              <>
                <span>·</span>
                <span>ساعت {createdTime}</span>
              </>
            )}
            {report.projectName && (
              <>
                <span>·</span>
                <span>پروژه: {report.projectName}</span>
              </>
            )}
            {report.hasAudio && (
              <>
                <span>·</span>
                <span className="inline-flex items-center gap-1 text-slate-700">
                  <Mic className="h-3 w-3" />
                  فایل صوتی
                  {report.audioDurationSec
                    ? ` (${toPersianDigits(formatAudioDuration(report.audioDurationSec))})`
                    : ''}
                </span>
              </>
            )}
          </div>
        </div>

        {/* Actions */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {mode === 'admin' && onToggleRead && (
            <button
              type="button"
              onClick={handleToggleReadClick}
              disabled={busyAction !== null}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                report.isRead
                  ? 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                  : 'border-emerald-700 bg-emerald-700 text-white hover:bg-emerald-800'
              }`}
            >
              {report.isRead ? (
                <>
                  <Eye className="h-3.5 w-3.5" />
                  تغییر به خوانده‌نشده
                </>
              ) : (
                <>
                  <Check className="h-3.5 w-3.5" />
                  ثبت به‌عنوان خوانده‌شده
                </>
              )}
            </button>
          )}

          {mode === 'user' && onEdit && (
            <button
              type="button"
              onClick={() => onEdit(report)}
              disabled={busyAction !== null}
              aria-label={`ویرایش گزارش ${report.title}`}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <Edit3 className="h-3.5 w-3.5" />
              ویرایش
            </button>
          )}

          {onDelete && !confirmDelete && (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              disabled={busyAction !== null}
              aria-label={`حذف گزارش ${report.title}`}
              className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50 whitespace-nowrap shrink-0"
            >
              <Trash2 className="h-3.5 w-3.5" />
              حذف
            </button>
          )}

          {onDelete && confirmDelete && (
            <div className="inline-flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleDeleteClick}
                disabled={busyAction === 'delete'}
                className="rounded-lg bg-red-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-red-700 whitespace-nowrap shrink-0"
              >
                {busyAction === 'delete' ? 'در حال حذف...' : 'تایید حذف'}
              </button>
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
              >
                انصراف
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Audio player */}
      {report.hasAudio && (
        <div className="mt-3 border-t border-slate-100 pt-3">
          {audioBlobUrl ? (
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <ReportAudioPlayer
                src={audioBlobUrl}
                fallbackDurationSec={report.audioDurationSec}
                autoPlay
                className="w-full sm:flex-1"
              />
              <button
                type="button"
                onClick={handleDownloadAudio}
                disabled={audioDownloading}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                <Download className="h-3.5 w-3.5 text-slate-600" />
                {audioDownloading ? 'در حال آماده سازی...' : 'دانلود صدا'}
              </button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleLoadAndPlayAudio}
                disabled={audioLoading || audioDownloading}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 whitespace-nowrap shrink-0"
              >
                <Volume2 className="h-3.5 w-3.5 text-sky-700" />
                {audioLoading ? 'در حال بارگذاری صدا...' : 'پخش صدای ضبط‌شده'}
              </button>
              <button
                type="button"
                onClick={handleDownloadAudio}
                disabled={audioLoading || audioDownloading}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                <Download className="h-3.5 w-3.5 text-slate-600" />
                {audioDownloading ? 'در حال دانلود...' : 'دانلود صدا'}
              </button>
              {audioError && (
                <span className="text-xs text-red-700">{audioError}</span>
              )}
            </div>
          )}
        </div>
      )}

      {/* AI Summary */}
      {report.summary && (
        <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
          <div className="text-[11px] font-bold text-slate-600">
            خلاصهٔ گزارش
          </div>
          <p className="mt-1 whitespace-pre-line text-xs leading-6 text-slate-800">
            {report.summary}
          </p>
        </div>
      )}

      {/* Written Notes */}
      {report.notes && (
        <div className="mt-3 text-xs leading-6 text-slate-700 whitespace-pre-line">
          <span className="font-bold text-slate-800">شرح مکتوب: </span>
          {report.notes}
        </div>
      )}

      {/* Async Transcription Processing Banner */}
      {isReportAiPending(report.transcriptionStatus) && (
        <div
          role="status"
          aria-live="polite"
          className="mt-3 flex items-center gap-2.5 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2.5 text-xs text-sky-900"
        >
          <RefreshCw className="h-3.5 w-3.5 animate-spin text-sky-700 shrink-0" />
          <div>
            <div className="font-semibold">
              در حال پیاده‌سازی متن و خلاصه‌سازی صوت در سرور...
            </div>
            <div className="text-[11px] text-sky-800/80">
              فایل صوتی ذخیره شده است؛ متن و خلاصه پس از پایان پردازش به‌صورت خودکار نمایش داده می‌شود.
            </div>
          </div>
        </div>
      )}

      {/* Transcription Failed Alert + Retry */}
      {report.transcriptionStatus === 'failed' && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          <span>
            {report.transcriptionError ||
              'پیاده‌سازی یا خلاصه‌سازی هوشمند صوت با خطا مواجه شد.'}
          </span>
          {onRetryTranscribe && (
            <button
              type="button"
              onClick={handleRetryClick}
              disabled={busyAction === 'retry'}
              className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-white px-2.5 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-100 whitespace-nowrap shrink-0"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${
                  busyAction === 'retry' ? 'animate-spin' : ''
                }`}
              />
              {busyAction === 'retry'
                ? 'در حال پردازش...'
                : 'تلاش مجدد پیاده‌سازی'}
            </button>
          )}
        </div>
      )}

      {/* Hidden-by-default Full Transcription Disclosure */}
      {report.transcript && (
        <div className="mt-3 border-t border-slate-100 pt-2.5">
          <button
            type="button"
            onClick={handleToggleTranscript}
            aria-expanded={transcriptOpen}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-800 hover:text-sky-950"
          >
            <FileText className="h-3.5 w-3.5" />
            <span>
              {transcriptOpen
                ? 'بستن متن کامل پیاده‌سازی صدا'
                : 'مشاهده متن کامل پیاده‌سازی صدا'}
            </span>
            {transcriptOpen ? (
              <ChevronUp className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
          </button>

          {transcriptOpen && (
            <div className="mt-2 rounded-lg border border-slate-200 bg-white p-3 text-xs leading-6 text-slate-800 whitespace-pre-line">
              {report.transcript}
            </div>
          )}
        </div>
      )}
    </article>
  );
}
