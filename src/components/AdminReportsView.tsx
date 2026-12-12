'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  Search,
  Users,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useWorkspace } from '../context/WorkspaceContext';
import type { DailyReport, ReportAuthorSummary } from '../types/app';
import { hasAnyPendingReportAi } from '../utils/dailyReport';
import {
  formatJalaliDisplay,
  getTodayJalali,
  toPersianDigits,
  type ReportRangePreset,
} from '../utils/jalali';
import { JalaliDatePicker } from './JalaliDatePicker';
import { ReportCard } from './ReportCard';

type AdminReportsTab = 'daily' | 'by_user';

export function AdminReportsView() {
  const { getAuthHeaders } = useAuth();
  const { unreadReportsCount, setUnreadReportsCount } = useWorkspace();

  const todayJalali = getTodayJalali();
  const [activeTab, setActiveTab] = useState<AdminReportsTab>('daily');
  const [preset, setPreset] = useState<ReportRangePreset>('today');
  const [selectedDate, setSelectedDate] = useState<string>(todayJalali);
  const [windowPage, setWindowPage] = useState<number>(1);
  const [page, setPage] = useState<number>(1);
  const [selectedAuthorKey, setSelectedAuthorKey] = useState<string>('');
  const [searchInput, setSearchInput] = useState<string>('');
  const [appliedSearch, setAppliedSearch] = useState<string>('');

  const [reports, setReports] = useState<DailyReport[]>([]);
  const [authors, setAuthors] = useState<ReportAuthorSummary[]>([]);
  const [totalCount, setTotalCount] = useState<number>(0);
  const [totalPages, setTotalPages] = useState<number>(1);
  const [windowUnreadCount, setWindowUnreadCount] = useState<number>(0);
  const [startDateJalali, setStartDateJalali] = useState<string>(todayJalali);
  const [endDateJalali, setEndDateJalali] = useState<string>(todayJalali);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [markingAll, setMarkingAll] = useState<boolean>(false);

  const fetchAdminReports = useCallback(async (opts?: { silent?: boolean }) => {
    if (!opts?.silent) {
      setLoading(true);
      setError(null);
    }
    try {
      const qs = new URLSearchParams();
      qs.set('preset', preset);
      qs.set('windowPage', String(windowPage));
      qs.set('page', String(page));
      qs.set('pageSize', '15');
      if (preset === 'date' && selectedDate) {
        qs.set('date', selectedDate);
      }
      if (activeTab === 'by_user' && selectedAuthorKey) {
        qs.set('authorKey', selectedAuthorKey);
      }
      if (appliedSearch.trim()) {
        qs.set('search', appliedSearch.trim());
      }

      const res = await fetch(`/api/reports/admin?${qs.toString()}`, {
        credentials: 'include',
        cache: 'no-store',
        headers: getAuthHeaders(),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'دریافت گزارش‌های کاربران انجام نشد.');
      }

      const loadedAuthors: ReportAuthorSummary[] = Array.isArray(data.authors)
        ? data.authors
        : [];
      setAuthors(loadedAuthors);

      // On Tab 2, default to first available user automatically if none selected
      if (
        activeTab === 'by_user' &&
        !selectedAuthorKey &&
        loadedAuthors.length > 0
      ) {
        setSelectedAuthorKey(loadedAuthors[0].authorKey);
        return;
      }

      setReports(Array.isArray(data.reports) ? data.reports : []);
      setTotalCount(typeof data.totalCount === 'number' ? data.totalCount : 0);
      setTotalPages(typeof data.totalPages === 'number' ? data.totalPages : 1);
      setWindowUnreadCount(
        typeof data.windowUnreadCount === 'number' ? data.windowUnreadCount : 0
      );
      if (typeof data.startDateJalali === 'string') {
        setStartDateJalali(data.startDateJalali);
      }
      if (typeof data.endDateJalali === 'string') {
        setEndDateJalali(data.endDateJalali);
      }
      if (typeof data.totalUnreadCount === 'number') {
        setUnreadReportsCount(data.totalUnreadCount);
      }
    } catch (err: unknown) {
      if (!opts?.silent) {
        setError(
          err instanceof Error ? err.message : 'خطا در دریافت گزارش‌های کاربران.'
        );
      }
    } finally {
      if (!opts?.silent) {
        setLoading(false);
      }
    }
  }, [
    preset,
    windowPage,
    page,
    selectedDate,
    activeTab,
    selectedAuthorKey,
    appliedSearch,
    getAuthHeaders,
    setUnreadReportsCount,
  ]);

  useEffect(() => {
    void fetchAdminReports();
  }, [fetchAdminReports]);

  const hasPendingReports = hasAnyPendingReportAi(reports);
  useEffect(() => {
    if (!hasPendingReports) return;
    const intervalId = setInterval(() => {
      void fetchAdminReports({ silent: true });
    }, 2500);
    return () => clearInterval(intervalId);
  }, [hasPendingReports, fetchAdminReports]);

  const handlePresetChange = (nextPreset: ReportRangePreset) => {
    setPreset(nextPreset);
    setWindowPage(1);
    setPage(1);
    if (nextPreset === 'today') {
      setSelectedDate(todayJalali);
    }
  };

  const handleCalendarDateSelect = (dateJalali: string) => {
    setSelectedDate(dateJalali);
    setPreset('date');
    setWindowPage(1);
    setPage(1);
  };

  const handleToggleRead = async (report: DailyReport, nextIsRead: boolean) => {
    try {
      const res = await fetch(`/api/reports/${report.id}/read`, {
        method: 'PATCH',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...getAuthHeaders(),
        },
        body: JSON.stringify({ isRead: nextIsRead }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.report) {
        throw new Error(data.error || 'تغییر وضعیت مطالعه انجام نشد.');
      }
      const updated = data.report as DailyReport;
      setReports((prev) =>
        prev.map((r) => (r.id === updated.id ? updated : r))
      );
      if (typeof data.totalUnreadCount === 'number') {
        setUnreadReportsCount(data.totalUnreadCount);
      }
      setWindowUnreadCount((prev) =>
        Math.max(0, prev + (updated.isRead ? -1 : 1))
      );
      setAuthors((prev) =>
        prev.map((a) =>
          a.authorKey === updated.authorKey
            ? {
                ...a,
                unreadCount: Math.max(
                  0,
                  a.unreadCount + (updated.isRead ? -1 : 1)
                ),
              }
            : a
        )
      );
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : 'به‌روزرسانی وضعیت مطالعه انجام نشد.'
      );
    }
  };

  const handleAutoMarkRead = (report: DailyReport) => {
    if (!report.isRead) {
      void handleToggleRead(report, true);
    }
  };

  const handleMarkAllFilteredRead = async () => {
    setMarkingAll(true);
    setError(null);
    try {
      const res = await fetch('/api/reports/admin', {
        method: 'PATCH',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...getAuthHeaders(),
        },
        body: JSON.stringify({
          preset,
          date: selectedDate,
          windowPage,
          authorKey: activeTab === 'by_user' ? selectedAuthorKey : undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'ثبت مطالعهٔ همه گزارش‌ها انجام نشد.');
      }
      if (typeof data.totalUnreadCount === 'number') {
        setUnreadReportsCount(data.totalUnreadCount);
      }
      await fetchAdminReports();
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : 'ثبت مطالعهٔ همه گزارش‌ها انجام نشد.'
      );
    } finally {
      setMarkingAll(false);
    }
  };

  const handleRetryTranscribe = async (report: DailyReport) => {
    setError(null);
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
        setError(data.error || 'تلاش مجدد پیاده‌سازی انجام نشد.');
      }
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : 'خطا در پیاده‌سازی صوت.'
      );
    }
  };

  const handleDeleteReport = async (report: DailyReport) => {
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
      if (typeof data.totalUnreadCount === 'number') {
        setUnreadReportsCount(data.totalUnreadCount);
      }
      await fetchAdminReports();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'حذف گزارش انجام نشد.');
    }
  };

  const selectedAuthor = authors.find(
    (a) => a.authorKey === selectedAuthorKey
  );

  return (
    <div className="space-y-5">
      {/* Header + Tabs */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-base font-extrabold text-slate-900">
              بررسی گزارش‌های روزانه کاربران
            </h1>
            <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
              کل گزارش‌های خوانده‌نشده: {toPersianDigits(unreadReportsCount)} مورد
            </p>
          </div>

          {windowUnreadCount > 0 && (
            <button
              type="button"
              onClick={handleMarkAllFilteredRead}
              disabled={markingAll}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-700 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-900 hover:bg-emerald-100 disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              <CheckCheck className="h-4 w-4" />
              {markingAll
                ? 'در حال ثبت...'
                : `ثبت همهٔ این بازه به‌عنوان خوانده‌شده (${toPersianDigits(windowUnreadCount)})`}
            </button>
          )}
        </div>

        {/* Two Tabs */}
        <div
          role="tablist"
          aria-label="نمای بررسی گزارش‌ها"
          className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'daily'}
            onClick={() => {
              setActiveTab('daily');
              setPage(1);
            }}
            className={`rounded-lg px-3.5 py-2 text-xs font-bold whitespace-nowrap shrink-0 ${
              activeTab === 'daily'
                ? 'bg-slate-900 text-white'
                : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
            }`}
          >
            گزارش‌های روزانه همه کاربران
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'by_user'}
            onClick={() => {
              setActiveTab('by_user');
              setPage(1);
            }}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold whitespace-nowrap shrink-0 ${
              activeTab === 'by_user'
                ? 'bg-slate-900 text-white'
                : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
            }`}
          >
            <Users className="h-3.5 w-3.5" />
            گزارش‌های بر اساس کاربر
          </button>
        </div>

        {/* Timeframe Presets + Jalali Calendar + Search (active in BOTH tabs) */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { id: 'today', label: 'امروز' },
                { id: '7d', label: '۷ روز گذشته' },
                { id: '30d', label: '۳۰ روز گذشته' },
              ] as const
            ).map((btn) => (
              <button
                key={btn.id}
                type="button"
                onClick={() => handlePresetChange(btn.id)}
                className={`rounded-lg px-3 py-2 text-xs font-semibold whitespace-nowrap shrink-0 ${
                  preset === btn.id
                    ? 'bg-sky-900 text-white'
                    : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                {btn.label}
              </button>
            ))}

            <JalaliDatePicker
              id="admin-report-calendar"
              value={selectedDate}
              onChange={handleCalendarDateSelect}
              isActive={preset === 'date'}
              align="right"
            />
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              setPage(1);
              setAppliedSearch(searchInput);
            }}
            className="flex w-full sm:w-auto items-center gap-1.5"
          >
            <div className="relative flex-1 sm:flex-none">
              <Search className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchInput}
                onChange={(e) => {
                  setSearchInput(e.target.value);
                  if (!e.target.value.trim() && appliedSearch) {
                    setAppliedSearch('');
                    setPage(1);
                  }
                }}
                placeholder="جستجو در عنوان، خلاصه یا نام..."
                className="w-full sm:w-56 rounded-lg border border-slate-300 bg-white py-2 pr-8 pl-3 text-xs text-slate-900 focus:border-sky-700 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              جستجو
            </button>
          </form>
        </div>

        {/* Active Window Info + 30-day Historical Pagination */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs">
          <div className="text-slate-700 tabular-nums">
            {startDateJalali === endDateJalali ? (
              <span>
                بازهٔ فعال:{' '}
                <strong className="text-slate-900">
                  {formatJalaliDisplay(startDateJalali)}
                </strong>
              </span>
            ) : (
              <span>
                بازهٔ فعال از{' '}
                <strong className="text-slate-900">
                  {formatJalaliDisplay(startDateJalali)}
                </strong>{' '}
                تا{' '}
                <strong className="text-slate-900">
                  {formatJalaliDisplay(endDateJalali)}
                </strong>
              </span>
            )}
            <span className="mx-2 text-slate-400">·</span>
            <span>{toPersianDigits(totalCount)} گزارش یافت شد</span>
          </div>

          {preset === '30d' && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setWindowPage((w) => Math.max(1, w - 1));
                  setPage(1);
                }}
                disabled={windowPage <= 1}
                className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40 whitespace-nowrap shrink-0"
              >
                <ChevronRight className="h-3.5 w-3.5" />
                ۳۰ روز جدیدتر
              </button>
              <span className="text-[11px] font-semibold text-slate-600 tabular-nums">
                بازهٔ ۳۰ روزهٔ {toPersianDigits(windowPage)}
              </span>
              <button
                type="button"
                onClick={() => {
                  setWindowPage((w) => w + 1);
                  setPage(1);
                }}
                className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100 whitespace-nowrap shrink-0"
              >
                ۳۰ روز قبل‌تر
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-800">
          {error}
        </div>
      )}

      {/* Main Body */}
      <div
        className={
          activeTab === 'by_user'
            ? 'grid grid-cols-1 gap-5 lg:grid-cols-12'
            : 'space-y-4'
        }
      >
        {/* Tab 2: User List Panel */}
        {activeTab === 'by_user' && (
          <aside className="lg:col-span-4 rounded-xl border border-slate-200 bg-white p-3.5 h-fit">
            <div className="pb-2.5 border-b border-slate-100 text-xs font-bold text-slate-900">
              انتخاب کاربر ({toPersianDigits(authors.length)})
            </div>

            {authors.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-500">
                هنوز کاربری در مجموعه ثبت نشده است.
              </p>
            ) : (
              <div className="mt-2.5 space-y-1.5">
                {authors.map((author) => {
                  const selected = author.authorKey === selectedAuthorKey;
                  return (
                    <button
                      key={author.authorKey}
                      type="button"
                      onClick={() => {
                        setSelectedAuthorKey(author.authorKey);
                        setPage(1);
                      }}
                      className={`flex w-full items-center justify-between gap-2 rounded-lg border px-3 py-2.5 text-right ${
                        selected
                          ? 'border-slate-900 bg-slate-900 text-white'
                          : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="truncate text-xs font-bold">
                          {author.authorName}
                        </div>
                        <div
                          className={`truncate text-[11px] ${
                            selected ? 'text-slate-300' : 'text-slate-500'
                          }`}
                        >
                          {author.authorJobTitle} · {author.authorUsername}
                        </div>
                      </div>

                      <div className="text-left shrink-0 tabular-nums space-y-0.5">
                        <div
                          className={`text-[11px] font-bold ${
                            author.unreadCount > 0
                              ? selected
                                ? 'text-amber-300'
                                : 'text-amber-700'
                              : selected
                                ? 'text-slate-300'
                                : 'text-slate-500'
                          }`}
                        >
                          {author.unreadCount > 0
                            ? `${toPersianDigits(author.unreadCount)} خوانده‌نشده`
                            : 'همه خوانده‌شده'}
                        </div>
                        <div
                          className={`text-[10px] ${
                            selected ? 'text-slate-300' : 'text-slate-400'
                          }`}
                        >
                          کل: {toPersianDigits(author.totalCount)}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </aside>
        )}

        {/* Reports List Column */}
        <section
          className={
            activeTab === 'by_user' ? 'lg:col-span-8 space-y-3' : 'space-y-3'
          }
        >
          {activeTab === 'by_user' && selectedAuthor && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs">
              <div>
                <span className="font-bold text-slate-900">
                  گزارش‌های {selectedAuthor.authorName}
                </span>
                <span className="mx-1.5 text-slate-400">·</span>
                <span className="text-slate-600">
                  {selectedAuthor.authorJobTitle}
                </span>
              </div>
              <span className="text-slate-500 tabular-nums">
                مجموع کل گزارش‌ها: {toPersianDigits(selectedAuthor.totalCount)}
              </span>
            </div>
          )}

          {loading ? (
            <div className="space-y-3">
              {[1, 2, 3].map((n) => (
                <div
                  key={n}
                  className="h-32 animate-pulse rounded-xl border border-slate-200 bg-white"
                />
              ))}
            </div>
          ) : reports.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white p-10 text-center">
              <p className="text-sm font-semibold text-slate-700">
                در این بازه زمانی گزارشی یافت نشد.
              </p>
              <p className="mt-1 text-xs text-slate-500">
                می‌توانید بازهٔ ۷ روز یا ۳۰ روز گذشته را انتخاب کنید یا با دکمهٔ «۳۰ روز قبل‌تر» و تقویم شمسی تاریخ‌های پیشین را بررسی نمایید.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {reports.map((report) => (
                <ReportCard
                  key={report.id}
                  report={report}
                  mode="admin"
                  onToggleRead={handleToggleRead}
                  onAutoMarkRead={handleAutoMarkRead}
                  onRetryTranscribe={handleRetryTranscribe}
                  onDelete={handleDeleteReport}
                />
              ))}
            </div>
          )}

          {/* List Pagination inside active window */}
          {totalPages > 1 && (
            <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs">
              <button
                type="button"
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={page <= 1}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
              >
                <ChevronRight className="h-3.5 w-3.5" />
                صفحه قبل
              </button>

              <span className="font-semibold text-slate-700 tabular-nums">
                صفحه {toPersianDigits(page)} از {toPersianDigits(totalPages)}
              </span>

              <button
                type="button"
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                disabled={page >= totalPages}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
              >
                صفحه بعد
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
