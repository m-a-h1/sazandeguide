'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  FileCheck2,
  Plus,
  Send,
  SlidersHorizontal,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useWorkspace } from '../context/WorkspaceContext';
import type { DailyReport } from '../types/app';
import {
  DEFAULT_DAILY_REPORT_TITLE,
  hasAnyPendingReportAi,
  isReportAiPending,
} from '../utils/dailyReport';
import {
  addDaysToJalali,
  formatJalaliDisplay,
  getTodayJalali,
  toPersianDigits,
} from '../utils/jalali';
import { JalaliDatePicker } from './JalaliDatePicker';
import { ReportCard } from './ReportCard';
import {
  VoiceRecorderField,
  type RecordedAudioPayload,
} from './VoiceRecorderField';

const REPORT_TITLE_PRESETS = [
  DEFAULT_DAILY_REPORT_TITLE,
  'گزارش پیشرفت کارگاه',
  'گزارش خرید و تأمین مصالح',
  'گزارش مالی و پرداخت‌ها',
  'گزارش هماهنگی و جلسات',
];

export function UserReportsView() {
  const { getAuthHeaders } = useAuth();
  const {
    projects,
    activeProjectId,
    isWorkspaceAdmin,
    setUnreadReportsCount,
  } = useWorkspace();

  const todayJalali = getTodayJalali();
  const [selectedDate, setSelectedDate] = useState<string>(todayJalali);
  const [reports, setReports] = useState<DailyReport[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [listError, setListError] = useState<string | null>(null);

  // Composer form state (Title defaults to 'گزارش روزانه')
  const [title, setTitle] = useState<string>(DEFAULT_DAILY_REPORT_TITLE);
  const [formDate, setFormDate] = useState<string>(todayJalali);
  const [projectId, setProjectId] = useState<string>(
    activeProjectId ? String(activeProjectId) : ''
  );
  const [notes, setNotes] = useState<string>('');
  const [recordedAudio, setRecordedAudio] =
    useState<RecordedAudioPayload | null>(null);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);
  const [detailsOpen, setDetailsOpen] = useState<boolean>(false);

  // Edit modal/inline state
  const [editingReport, setEditingReport] = useState<DailyReport | null>(null);
  const [editTitle, setEditTitle] = useState<string>('');
  const [editDate, setEditDate] = useState<string>('');
  const [editProjectId, setEditProjectId] = useState<string>('');
  const [editNotes, setEditNotes] = useState<string>('');
  const [editSaving, setEditSaving] = useState<boolean>(false);
  const [editError, setEditError] = useState<string | null>(null);

  const loadReportsForDate = useCallback(
    async (targetDate: string, opts?: { silent?: boolean }) => {
      if (!opts?.silent) {
        setLoading(true);
        setListError(null);
      }
      try {
        const res = await fetch(
          `/api/reports?date=${encodeURIComponent(targetDate)}`,
          {
            credentials: 'include',
            cache: 'no-store',
            headers: getAuthHeaders(),
          }
        );
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data.error || 'بارگذاری گزارش‌های روز انجام نشد.');
        }
        setReports(Array.isArray(data.reports) ? data.reports : []);
      } catch (err: unknown) {
        if (!opts?.silent) {
          setListError(
            err instanceof Error ? err.message : 'خطا در دریافت گزارش‌ها.'
          );
        }
      } finally {
        if (!opts?.silent) {
          setLoading(false);
        }
      }
    },
    [getAuthHeaders]
  );

  useEffect(() => {
    void loadReportsForDate(selectedDate);
  }, [selectedDate, loadReportsForDate]);

  const hasPendingReports = hasAnyPendingReportAi(reports);
  useEffect(() => {
    if (!hasPendingReports) return;
    const intervalId = setInterval(() => {
      void loadReportsForDate(selectedDate, { silent: true });
    }, 2500);
    return () => clearInterval(intervalId);
  }, [hasPendingReports, selectedDate, loadReportsForDate]);

  useEffect(() => {
    setFormDate(selectedDate);
  }, [selectedDate]);

  const handleSubmitReport = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setFormSuccess(null);

    if (!recordedAudio && !notes.trim()) {
      setFormError('لطفاً شرح گزارش را بنویسید یا صدای خود را ضبط کنید.');
      return;
    }

    setSubmitting(true);
    try {
      const fd = new FormData();
      fd.set('title', title.trim() || DEFAULT_DAILY_REPORT_TITLE);
      fd.set('reportDateJalali', formDate || todayJalali);
      fd.set('notes', notes.trim());
      if (projectId) fd.set('projectId', projectId);
      if (recordedAudio) {
        fd.set('audio', recordedAudio.blob, recordedAudio.fileName);
        if (recordedAudio.durationSec > 0) {
          fd.set('audioDurationSec', String(recordedAudio.durationSec));
        }
      }

      const res = await fetch('/api/reports', {
        method: 'POST',
        credentials: 'include',
        headers: getAuthHeaders(),
        body: fd,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.report) {
        throw new Error(data.error || 'ثبت گزارش انجام نشد.');
      }

      const created = data.report as DailyReport;
      if (typeof data.totalUnreadCount === 'number' && isWorkspaceAdmin) {
        setUnreadReportsCount(data.totalUnreadCount);
      }

      setTitle(DEFAULT_DAILY_REPORT_TITLE);
      setNotes('');
      setRecordedAudio(null);
      setFormSuccess(
        created.hasAudio && isReportAiPending(created.transcriptionStatus)
          ? 'گزارش و فایل صوتی با موفقیت ذخیره شد. پیاده‌سازی و خلاصه‌سازی به‌صورت غیرهمزمان در سرور در حال انجام است.'
          : created.hasAudio && created.transcriptionStatus === 'completed'
            ? 'گزارش شما ذخیره، به متن فارسی پیاده‌سازی و خلاصه‌سازی شد.'
            : created.hasAudio && created.transcriptionStatus === 'failed'
              ? 'گزارش و فایل صوتی ذخیره شد، اما پیاده‌سازی هوشمند انجام نشد.'
              : 'گزارش روزانه با موفقیت ثبت شد.'
      );

      if (created.reportDateJalali === selectedDate) {
        setReports((prev) => [created, ...prev]);
      } else {
        setSelectedDate(created.reportDateJalali);
      }
    } catch (err: unknown) {
      setFormError(
        err instanceof Error ? err.message : 'ثبت گزارش روزانه انجام نشد.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleRetryTranscribe = async (report: DailyReport) => {
    setListError(null);
    try {
      const res = await fetch(`/api/reports/${report.id}/transcribe`, {
        method: 'POST',
        credentials: 'include',
        headers: getAuthHeaders(),
      });
      const data = await res.json().catch(() => ({}));
      if (data.report) {
        setReports((prev) =>
          prev.map((r) => (r.id === report.id ? (data.report as DailyReport) : r))
        );
      }
      if (!res.ok) {
        setListError(data.error || 'تلاش مجدد پیاده‌سازی انجام نشد.');
      }
    } catch (err: unknown) {
      setListError(
        err instanceof Error ? err.message : 'خطا در پیاده‌سازی صوت.'
      );
    }
  };

  const handleDeleteReport = async (report: DailyReport) => {
    setListError(null);
    try {
      const res = await fetch(`/api/reports/${report.id}`, {
        method: 'DELETE',
        credentials: 'include',
        headers: getAuthHeaders(),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'حذف گزارش انجام نشد.');
      }
      setReports((prev) => prev.filter((r) => r.id !== report.id));
      if (typeof data.totalUnreadCount === 'number' && isWorkspaceAdmin) {
        setUnreadReportsCount(data.totalUnreadCount);
      }
    } catch (err: unknown) {
      setListError(err instanceof Error ? err.message : 'حذف گزارش انجام نشد.');
    }
  };

  const openEdit = (report: DailyReport) => {
    setEditingReport(report);
    setEditTitle(report.title);
    setEditDate(report.reportDateJalali);
    setEditProjectId(report.projectId ? String(report.projectId) : '');
    setEditNotes(report.notes);
    setEditError(null);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingReport) return;
    setEditError(null);
    setEditSaving(true);
    try {
      const res = await fetch(`/api/reports/${editingReport.id}`, {
        method: 'PATCH',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...getAuthHeaders(),
        },
        body: JSON.stringify({
          title: editTitle.trim() || DEFAULT_DAILY_REPORT_TITLE,
          reportDateJalali: editDate,
          projectId: editProjectId ? Number(editProjectId) : null,
          notes: editNotes.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.report) {
        throw new Error(data.error || 'ویرایش گزارش انجام نشد.');
      }
      const updated = data.report as DailyReport;
      if (updated.reportDateJalali === selectedDate) {
        setReports((prev) =>
          prev.map((r) => (r.id === updated.id ? updated : r))
        );
      } else {
        setReports((prev) => prev.filter((r) => r.id !== updated.id));
      }
      setEditingReport(null);
    } catch (err: unknown) {
      setEditError(
        err instanceof Error ? err.message : 'ویرایش گزارش انجام نشد.'
      );
    } finally {
      setEditSaving(false);
    }
  };

  const isToday = selectedDate === todayJalali;

  return (
    <div className="space-y-6">
      {/* Page Header & Jalali Date Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3.5 sm:p-4">
        <div>
          <h1 className="text-base font-extrabold text-slate-900">
            گزارش کار روزانه من
          </h1>
          <p className="mt-0.5 hidden sm:block text-xs text-slate-500">
            ثبت گزارش فعالیت‌های روزانه به‌صورت صوتی یا متنی با پیاده‌سازی و خلاصه‌سازی هوشمند فارسی
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={() => {
              const prev = addDaysToJalali(selectedDate, -1);
              if (prev) setSelectedDate(prev);
            }}
            aria-label="روز قبل"
            className="rounded-lg border border-slate-300 bg-white p-2 text-slate-700 hover:bg-slate-50"
          >
            <ChevronRight className="h-4 w-4" />
          </button>

          <JalaliDatePicker
            id="user-report-date-filter"
            value={selectedDate}
            onChange={setSelectedDate}
            align="left"
          />

          <button
            type="button"
            onClick={() => {
              const next = addDaysToJalali(selectedDate, 1);
              if (next) setSelectedDate(next);
            }}
            aria-label="روز بعد"
            className="rounded-lg border border-slate-300 bg-white p-2 text-slate-700 hover:bg-slate-50"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>

          {!isToday && (
            <button
              type="button"
              onClick={() => setSelectedDate(todayJalali)}
              className="rounded-lg border border-sky-700 bg-sky-50 px-3 py-2 text-xs font-semibold text-sky-900 hover:bg-sky-100 whitespace-nowrap shrink-0"
            >
              امروز
            </button>
          )}
        </div>
      </div>

      {/* Create Daily Report Form (Voice-first on mobile, full controls preserved) */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
        <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <Plus className="h-4 w-4 text-slate-800" />
            <h2 className="text-sm font-bold text-slate-900">ثبت گزارش جدید</h2>
          </div>
          <span className="text-[11px] font-medium text-slate-500 tabular-nums md:hidden">
            {formatJalaliDisplay(formDate)}
          </span>
        </div>

        <form onSubmit={handleSubmitReport} className="mt-4 space-y-4">
          {/* Primary Centered Voice Recorder Stage */}
          <VoiceRecorderField
            value={recordedAudio}
            onChange={setRecordedAudio}
            disabled={submitting}
          />

          {/* Mobile Quick Summary & Toggle for Optional Details */}
          <div className="md:hidden">
            <button
              type="button"
              onClick={() => setDetailsOpen((prev) => !prev)}
              aria-expanded={detailsOpen}
              className="flex w-full items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              <span className="flex items-center gap-2 truncate">
                <SlidersHorizontal className="h-3.5 w-3.5 text-slate-500 shrink-0" />
                <span className="truncate">
                  {detailsOpen
                    ? 'بستن جزئیات و توضیحات متنی'
                    : `عنوان: ${title.trim() || DEFAULT_DAILY_REPORT_TITLE}${
                        notes.trim() ? ' · دارای متن' : ''
                      }`}
                </span>
              </span>
              <span className="inline-flex items-center gap-1 text-[11px] text-sky-800 shrink-0">
                {detailsOpen ? 'بستن' : 'تغییر یا متن'}
                {detailsOpen ? (
                  <ChevronUp className="h-3.5 w-3.5" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" />
                )}
              </span>
            </button>
          </div>

          {/* Detailed Report Fields (Always shown on desktop md+, expandable on mobile) */}
          <div
            className={
              detailsOpen
                ? 'space-y-4 border-t border-slate-100 pt-4'
                : 'hidden md:block space-y-4 border-t border-slate-100 pt-4'
            }
          >
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <div className="md:col-span-2">
                <label
                  htmlFor="report-title-input"
                  className="block text-xs font-semibold text-slate-700"
                >
                  نام / عنوان گزارش
                </label>
                <input
                  id="report-title-input"
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={DEFAULT_DAILY_REPORT_TITLE}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-900 focus:border-sky-700 focus:outline-none"
                />
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] text-slate-500">پیشنهاد سریع:</span>
                  {REPORT_TITLE_PRESETS.map((presetName) => (
                    <button
                      key={presetName}
                      type="button"
                      onClick={() => setTitle(presetName)}
                      className={`rounded-md border px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                        title.trim() === presetName
                          ? 'border-slate-900 bg-slate-900 text-white'
                          : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {presetName}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-3">
                <div>
                  <JalaliDatePicker
                    id="report-create-date"
                    label="تاریخ گزارش"
                    value={formDate}
                    onChange={setFormDate}
                    align="left"
                  />
                </div>

                {projects.length > 0 && (
                  <div>
                    <label
                      htmlFor="report-project-select"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      پروژهٔ مرتبط (اختیاری)
                    </label>
                    <select
                      id="report-project-select"
                      value={projectId}
                      onChange={(e) => setProjectId(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-900 focus:border-sky-700 focus:outline-none"
                    >
                      <option value="">کل مجموعه (بدون پروژه خاص)</option>
                      {projects.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
            </div>

            <div>
              <label
                htmlFor="report-notes-input"
                className="block text-xs font-semibold text-slate-700"
              >
                توضیحات متنی (اختیاری در صورت ضبط صدا)
              </label>
              <textarea
                id="report-notes-input"
                rows={3}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="شرح فعالیت‌های انجام‌شده، پیگیری‌ها، مصالح تحویلی یا موارد مهم امروز..."
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs leading-6 text-slate-900 focus:border-sky-700 focus:outline-none"
              />
            </div>
          </div>

          {formError && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
              {formError}
            </div>
          )}

          {formSuccess && (
            <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
              <FileCheck2 className="h-4 w-4 shrink-0" />
              <span>{formSuccess}</span>
            </div>
          )}

          <div className="flex items-center justify-end gap-3">
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex w-full md:w-auto items-center justify-center gap-2 rounded-lg bg-slate-900 px-5 py-3 md:py-2 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              <Send className="h-3.5 w-3.5" />
              {submitting
                ? recordedAudio
                  ? 'در حال بارگذاری صوت و ثبت گزارش...'
                  : 'در حال ثبت گزارش...'
                : 'ثبت گزارش روزانه'}
            </button>
          </div>
        </form>
      </section>

      {/* Selected Day Reports List */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-sm font-bold text-slate-900 tabular-nums">
            گزارش‌های {isToday ? 'امروز' : 'تاریخ'}{' '}
            ({formatJalaliDisplay(selectedDate)}) ·{' '}
            {toPersianDigits(reports.length)} مورد
          </h2>
        </div>

        {listError && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-800">
            {listError}
          </div>
        )}

        {loading ? (
          <div className="space-y-3">
            {[1, 2].map((n) => (
              <div
                key={n}
                className="h-28 animate-pulse rounded-xl border border-slate-200 bg-white"
              />
            ))}
          </div>
        ) : reports.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-8 text-center">
            <p className="text-sm font-semibold text-slate-700">
              برای تاریخ {formatJalaliDisplay(selectedDate)} گزارشی ثبت نشده است.
            </p>
            <p className="mt-1 text-xs text-slate-500">
              از فرم بالا گزارش جدید ثبت کنید یا از تقویم شمسی تاریخ دیگری را انتخاب نمایید.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {reports.map((report) => (
              <ReportCard
                key={report.id}
                report={report}
                mode="user"
                onRetryTranscribe={handleRetryTranscribe}
                onEdit={openEdit}
                onDelete={handleDeleteReport}
              />
            ))}
          </div>
        )}
      </section>

      {/* Edit Report Modal */}
      {editingReport && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="ویرایش گزارش روزانه"
          className="fixed inset-0 z-50 flex items-center justify-center overflow-hidden bg-slate-900/45 p-2.5 sm:p-6"
        >
          <div className="flex max-h-[calc(100dvh-1.25rem)] sm:max-h-[calc(100dvh-3rem)] w-full max-w-lg flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
            <div className="shrink-0 border-b border-slate-200 px-4 py-3.5 sm:px-5 sm:py-4">
              <h3 className="text-sm font-bold text-slate-900">
                ویرایش گزارش روزانه
              </h3>
            </div>
            <form onSubmit={handleSaveEdit} className="flex-1 min-h-0 overflow-y-auto overscroll-contain space-y-3 p-4 sm:p-5">
              <div>
                <label
                  htmlFor="edit-report-title"
                  className="block text-xs font-semibold text-slate-700"
                >
                  نام گزارش
                </label>
                <input
                  id="edit-report-title"
                  type="text"
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-sky-700 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <JalaliDatePicker
                    id="edit-report-date"
                    label="تاریخ گزارش"
                    value={editDate}
                    onChange={setEditDate}
                  />
                </div>
                {projects.length > 0 && (
                  <div>
                    <label
                      htmlFor="edit-report-project"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      پروژهٔ مرتبط
                    </label>
                    <select
                      id="edit-report-project"
                      value={editProjectId}
                      onChange={(e) => setEditProjectId(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-sky-700 focus:outline-none"
                    >
                      <option value="">کل مجموعه</option>
                      {projects.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              <div>
                <label
                  htmlFor="edit-report-notes"
                  className="block text-xs font-semibold text-slate-700"
                >
                  توضیحات متنی
                </label>
                <textarea
                  id="edit-report-notes"
                  rows={4}
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs leading-6 text-slate-900 focus:border-sky-700 focus:outline-none"
                />
              </div>

              {editError && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                  {editError}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingReport(null)}
                  className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  disabled={editSaving}
                  className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
                >
                  {editSaving ? 'در حال ذخیره...' : 'ذخیره تغییرات'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
