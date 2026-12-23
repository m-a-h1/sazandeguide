'use client';

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Calendar,
  CheckCircle2,
  Clock,
  Search,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import type { WorkflowActivityStatus } from '../utils/executiveAssistant';
import type {
  ProjectTimingReport,
  ScheduleHealth,
  StepTimingRow,
} from '../utils/processTimingAnalytics';
import { toPersianDigits } from '../utils/jalali';

const STATUS_LABEL: Record<WorkflowActivityStatus, string> = {
  pending: 'در انتظار',
  awaiting_approval: 'نیازمند تأیید',
  in_progress: 'در حال اجرا',
  blocked: 'مسدود',
  completed: 'تکمیل‌شده',
  skipped: 'غیرمشمول',
};

const HEALTH_STYLE: Record<
  ScheduleHealth,
  { badge: string; text: string; bar: string; label: string }
> = {
  ahead: {
    badge: 'border-emerald-200 bg-emerald-50 text-emerald-800',
    text: 'text-emerald-700',
    bar: 'bg-emerald-600',
    label: 'جلوتر از برنامه',
  },
  on_track: {
    badge: 'border-sky-200 bg-sky-50 text-sky-800',
    text: 'text-sky-700',
    bar: 'bg-sky-600',
    label: 'مطابق برنامه',
  },
  behind: {
    badge: 'border-red-200 bg-red-50 text-red-800',
    text: 'text-red-700',
    bar: 'bg-red-600',
    label: 'عقب‌تر از برنامه',
  },
  unknown: {
    badge: 'border-slate-200 bg-slate-100 text-slate-600',
    text: 'text-slate-500',
    bar: 'bg-slate-300',
    label: 'نامشخص',
  },
};

function formatVarianceText(varianceDays: number | null): string {
  if (varianceDays === null) return '—';
  if (varianceDays === 0) return 'مطابق برنامه';
  if (varianceDays > 0) return `${toPersianDigits(varianceDays)} روز عقب‌تر`;
  return `${toPersianDigits(Math.abs(varianceDays))} روز جلوتر`;
}

export function ProcessTimingAnalyticsTab({
  report,
  onJumpToStep,
}: {
  report: ProjectTimingReport;
  onJumpToStep: (activityKey: string) => void;
}) {
  const [healthFilter, setHealthFilter] = useState<'all' | ScheduleHealth>('all');
  const [query, setQuery] = useState('');

  const filteredRows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return report.rows.filter((row) => {
      if (healthFilter !== 'all' && row.health !== healthFilter) return false;
      if (!q) return true;
      return (
        row.title.toLowerCase().includes(q) ||
        row.phaseLabel.toLowerCase().includes(q) ||
        row.ownerName.toLowerCase().includes(q) ||
        row.causeSummary.toLowerCase().includes(q)
      );
    });
  }, [report.rows, healthFilter, query]);

  const projectStyle = HEALTH_STYLE[report.projectStatus];
  const projectHeadline =
    report.projectVarianceDays === null
      ? 'برای محاسبه انحراف زمانی کل پروژه، تاریخ برنامه‌ای مراحل را تکمیل کنید.'
      : report.projectVarianceDays > 0
        ? `پروژه در مجموع ${toPersianDigits(report.projectVarianceDays)} روز کاری عقب‌تر از برنامه اولیه است.`
        : report.projectVarianceDays < 0
          ? `پروژه در مجموع ${toPersianDigits(Math.abs(report.projectVarianceDays))} روز کاری جلوتر از برنامه اولیه است.`
          : 'پروژه دقیقاً مطابق برنامه زمانی اولیه پیش می‌رود.';

  return (
    <div dir="rtl" className="space-y-4">
      {/* Whole-project verdict banner */}
      <div
        className={`rounded-2xl border p-4 shadow-xs ${
          report.projectStatus === 'behind'
            ? 'border-red-200 bg-red-50/70'
            : report.projectStatus === 'ahead'
              ? 'border-emerald-200 bg-emerald-50/70'
              : report.projectStatus === 'on_track'
                ? 'border-sky-200 bg-sky-50/70'
                : 'border-slate-200 bg-slate-50'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white ${
                report.projectStatus === 'behind'
                  ? 'bg-red-600'
                  : report.projectStatus === 'ahead'
                    ? 'bg-emerald-600'
                    : report.projectStatus === 'on_track'
                      ? 'bg-sky-700'
                      : 'bg-slate-500'
              }`}
            >
              {report.projectStatus === 'behind' ? (
                <TrendingDown className="h-5 w-5" />
              ) : report.projectStatus === 'ahead' ? (
                <TrendingUp className="h-5 w-5" />
              ) : (
                <CheckCircle2 className="h-5 w-5" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-extrabold text-slate-900">
                  وضعیت زمانی کل پروژه: {projectStyle.label}
                </h2>
                {report.projectVarianceDays !== null && (
                  <span
                    className={`rounded border px-2 py-0.5 text-[11px] font-bold tabular-nums ${projectStyle.badge}`}
                  >
                    {formatVarianceText(report.projectVarianceDays)}
                  </span>
                )}
              </div>
              <p className="mt-1 text-xs text-slate-700">{projectHeadline}</p>
            </div>
          </div>

          {report.missingDataCount > 0 && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-[11px] font-semibold text-amber-900 tabular-nums">
              {toPersianDigits(report.missingDataCount)} مرحله هنوز تاریخ یا مدت برنامه‌ای کامل ندارد
            </div>
          )}
        </div>

        {/* Whole-Project Timing Metrics Grid */}
        <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-white/80 bg-white p-3 shadow-2xs">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500">
              <Calendar className="h-3.5 w-3.5 text-slate-400" />
              بازه زمانی برنامه‌ای (تخمین کل)
            </div>
            <div className="mt-1.5 text-xs font-extrabold text-slate-900 tabular-nums">
              {report.plannedStartDateJalali || '—'} ←{' '}
              {report.plannedEndDateJalali || '—'}
            </div>
            <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
              {report.totalPlannedWorkingDays !== null
                ? `${toPersianDigits(report.totalPlannedWorkingDays)} روز کاری`
                : 'نامشخص'}
              {report.totalPlannedCalendarDays !== null
                ? ` (${toPersianDigits(report.totalPlannedCalendarDays)} روز تقویمی)`
                : ''}
            </div>
          </div>

          <div className="rounded-xl border border-white/80 bg-white p-3 shadow-2xs">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500">
              <Clock className="h-3.5 w-3.5 text-sky-600" />
              زمان واقعی / پیش‌بینی فعلی کل
            </div>
            <div className="mt-1.5 text-xs font-extrabold text-slate-900 tabular-nums">
              {report.actualStartDateJalali || report.plannedStartDateJalali || '—'} ←{' '}
              {report.projectedEndDateJalali || '—'}
            </div>
            <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
              {report.totalProjectedWorkingDays !== null
                ? `${toPersianDigits(report.totalProjectedWorkingDays)} روز کاری`
                : 'نامشخص'}
              {report.actualStartDateJalali ? ' (بر اساس شروع واقعی)' : ' (بر اساس پیش‌بینی)'}
            </div>
          </div>

          <div className="rounded-xl border border-white/80 bg-white p-3 shadow-2xs">
            <div className="text-[11px] font-semibold text-slate-500">
              مجموع نفر/روز مراحل (تخمین در برابر ثبت‌شده)
            </div>
            <div className="mt-1.5 flex items-baseline gap-2 tabular-nums">
              <span className="text-base font-extrabold text-slate-900">
                {toPersianDigits(report.sumEstimatedStepDays)}
              </span>
              <span className="text-[11px] text-slate-500">روز تخمینی</span>
              <span className="text-slate-300">/</span>
              <span className="text-base font-extrabold text-sky-800">
                {toPersianDigits(report.sumActualStepDays)}
              </span>
              <span className="text-[11px] text-slate-500">واقعی/سپری‌شده</span>
            </div>
            <div className="mt-1 text-[10px] text-slate-500 tabular-nums">
              برای {toPersianDigits(report.stepsWithActualDurationCount)} از{' '}
              {toPersianDigits(report.totalSteps)} مرحله زمان واقعی ثبت شده (به‌دلیل موازی بودن، جمع مراحل بیشتر از طول کل پروژه است).
            </div>
          </div>

          <div className="rounded-xl border border-white/80 bg-white p-3 shadow-2xs">
            <div className="text-[11px] font-semibold text-slate-500">
              تفکیک وضعیت زمانی مراحل
            </div>
            <div className="mt-2 grid grid-cols-3 gap-1.5 text-center tabular-nums">
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-1.5 py-1">
                <div className="text-sm font-extrabold text-emerald-800">
                  {toPersianDigits(report.aheadCount)}
                </div>
                <div className="text-[10px] font-semibold text-emerald-700">
                  جلوتر
                </div>
              </div>
              <div className="rounded-lg border border-sky-200 bg-sky-50 px-1.5 py-1">
                <div className="text-sm font-extrabold text-sky-800">
                  {toPersianDigits(report.onTrackCount)}
                </div>
                <div className="text-[10px] font-semibold text-sky-700">
                  مطابق
                </div>
              </div>
              <div className="rounded-lg border border-red-200 bg-red-50 px-1.5 py-1">
                <div className="text-sm font-extrabold text-red-800">
                  {toPersianDigits(report.behindCount)}
                </div>
                <div className="text-[10px] font-semibold text-red-700">
                  عقب‌تر
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Root-Cause Breakdown: What Caused Delays vs Ahead */}
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="flex items-center gap-2 border-b border-slate-100 pb-2.5">
            <AlertTriangle className="h-4 w-4 text-red-600" />
            <h3 className="text-xs font-extrabold text-slate-900">
              عوامل اصلی عقب‌افتادگی (ریشه تأخیر)
            </h3>
          </div>
          {report.topDelayContributors.length === 0 ? (
            <p className="py-5 text-center text-xs text-slate-500">
              در حال حاضر هیچ مرحله‌ای منشأ تأخیر داخلی ثبت‌نشده ندارد.
            </p>
          ) : (
            <div className="mt-3 space-y-2">
              {report.topDelayContributors.map((item: StepTimingRow) => (
                <div
                  key={item.key}
                  className="flex flex-col sm:flex-row sm:items-start justify-between gap-2.5 sm:gap-3 rounded-xl border border-red-100 bg-red-50/40 p-2.5 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-bold text-slate-900">{item.title}</div>
                    <div className="mt-0.5 text-[11px] text-slate-600">
                      {item.causeSummary}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="rounded border border-red-200 bg-white px-2 py-0.5 text-[11px] font-extrabold text-red-700 tabular-nums">
                      +{toPersianDigits(item.selfDelayDays)} روز
                    </span>
                    <button
                      type="button"
                      onClick={() => onJumpToStep(item.key)}
                      title="مشاهده روی نقشه"
                      className="inline-flex items-center gap-0.5 rounded-lg border border-slate-300 bg-white px-2 py-1 text-[10px] font-bold text-slate-700 hover:bg-slate-100"
                    >
                      نمایش
                      <ArrowUpRight className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="flex items-center gap-2 border-b border-slate-100 pb-2.5">
            <TrendingUp className="h-4 w-4 text-emerald-600" />
            <h3 className="text-xs font-extrabold text-slate-900">
              مراحل جلوتر از برنامه (صرفه‌جویی زمانی)
            </h3>
          </div>
          {report.topAheadContributors.length === 0 ? (
            <p className="py-5 text-center text-xs text-slate-500">
              هنوز مرحله‌ای زودتر از تاریخ برنامه‌ای به اتمام نرسیده است.
            </p>
          ) : (
            <div className="mt-3 space-y-2">
              {report.topAheadContributors.map((item: StepTimingRow) => (
                <div
                  key={item.key}
                  className="flex flex-col sm:flex-row sm:items-start justify-between gap-2.5 sm:gap-3 rounded-xl border border-emerald-100 bg-emerald-50/40 p-2.5 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-bold text-slate-900">{item.title}</div>
                    <div className="mt-0.5 text-[11px] text-slate-600">
                      {item.causeSummary}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="rounded border border-emerald-200 bg-white px-2 py-0.5 text-[11px] font-extrabold text-emerald-700 tabular-nums">
                      {toPersianDigits(Math.abs(item.varianceDays ?? 0))} روز زودتر
                    </span>
                    <button
                      type="button"
                      onClick={() => onJumpToStep(item.key)}
                      title="مشاهده روی نقشه"
                      className="inline-flex items-center gap-0.5 rounded-lg border border-slate-300 bg-white px-2 py-1 text-[10px] font-bold text-slate-700 hover:bg-slate-100"
                    >
                      نمایش
                      <ArrowUpRight className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Step-by-Step Detailed Timing Comparison Table */}
      <div className="rounded-2xl border border-slate-200 bg-white shadow-xs overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-4 py-3">
          <div>
            <h3 className="text-xs font-extrabold text-slate-900">
              جزئیات زمان‌بندی تک‌تک مراحل ({toPersianDigits(filteredRows.length)} از{' '}
              {toPersianDigits(report.rows.length)})
            </h3>
            <p className="mt-0.5 text-[11px] text-slate-500">
              مقایسه مدت تخمینی با واقعی/سپری‌شده، تاریخ برنامه‌ای با واقعی/پیش‌بینی و منشأ هر عقب‌افتادگی.
            </p>
          </div>
          <div className="flex w-full sm:w-auto flex-wrap items-center gap-2">
            <div className="relative min-w-0 flex-1 sm:flex-none">
              <Search className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="جستجوی مرحله، فاز یا مسئول..."
                className="w-full sm:w-48 rounded-lg border border-slate-300 bg-white py-1.5 pr-8 pl-2.5 text-xs focus:border-sky-700 focus:outline-none"
              />
            </div>
            <select
              value={healthFilter}
              onChange={(e) =>
                setHealthFilter(e.target.value as 'all' | ScheduleHealth)
              }
              aria-label="فیلتر وضعیت زمانی"
              className="w-full sm:w-auto rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700"
            >
              <option value="all">همه وضعیت‌های زمانی</option>
              <option value="behind">فقط عقب‌تر از برنامه</option>
              <option value="ahead">فقط جلوتر از برنامه</option>
              <option value="on_track">فقط مطابق برنامه</option>
              <option value="unknown">بدون تاریخ کامل</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[920px] border-collapse text-right text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-bold text-slate-600">
                <th className="px-3.5 py-2.5">مرحله / فاز</th>
                <th className="px-3 py-2.5">وضعیت</th>
                <th className="px-3 py-2.5">مدت تخمینی / واقعی</th>
                <th className="px-3 py-2.5">بازه برنامه‌ای</th>
                <th className="px-3 py-2.5">واقعی / پیش‌بینی</th>
                <th className="px-3 py-2.5">جلوتر / عقب‌تر</th>
                <th className="px-3 py-2.5">علت / بخش مؤثر</th>
                <th className="px-3 py-2.5 text-center">نقشه</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredRows.length === 0 ? (
                <tr>
                  <td
                    colSpan={8}
                    className="px-4 py-8 text-center text-xs text-slate-500"
                  >
                    موردی با فیلتر انتخاب‌شده یافت نشد.
                  </td>
                </tr>
              ) : (
                filteredRows.map((row) => {
                  const style = HEALTH_STYLE[row.health];
                  const est = row.estimatedDays ?? 0;
                  const act = row.actualOrElapsedDays ?? 0;
                  const maxBar = Math.max(est, act, 1);
                  const estPct = est > 0 ? Math.round((est / maxBar) * 100) : 0;
                  const actPct = act > 0 ? Math.round((act / maxBar) * 100) : 0;

                  return (
                    <tr
                      key={row.key}
                      className="transition-colors hover:bg-slate-50/80"
                    >
                      <td className="px-3.5 py-3 align-top">
                        <div className="font-bold text-slate-900">
                          {row.title}
                        </div>
                        <div className="mt-0.5 text-[10px] text-slate-500">
                          {row.phaseLabel || 'بدون فاز'}
                          {row.ownerName ? ` • مسئول: ${row.ownerName}` : ''}
                        </div>
                      </td>
                      <td className="px-3 py-3 align-top whitespace-nowrap">
                        <span className="inline-block rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-semibold text-slate-700">
                          {STATUS_LABEL[row.status]}
                        </span>
                      </td>
                      <td className="px-3 py-3 align-top tabular-nums min-w-[155px]">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-slate-600">
                            تخمین:{' '}
                            <strong>
                              {row.estimatedDays !== null
                                ? `${toPersianDigits(row.estimatedDays)} روز`
                                : 'نامشخص'}
                            </strong>
                          </span>
                          <span
                            className={
                              row.durationDeltaDays !== null &&
                              row.durationDeltaDays > 0
                                ? 'font-bold text-red-700'
                                : 'font-semibold text-sky-800'
                            }
                          >
                            {row.actualOrElapsedDays !== null
                              ? `${toPersianDigits(row.actualOrElapsedDays)} روز${
                                  row.isElapsedOnly ? '*' : ''
                                }`
                              : '—'}
                          </span>
                        </div>
                        {est > 0 && (
                          <div className="mt-1.5 space-y-1">
                            <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                              <div
                                className="h-full rounded-full bg-slate-400"
                                style={{ width: `${estPct}%` }}
                              />
                            </div>
                            {act > 0 && (
                              <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                                <div
                                  className={`h-full rounded-full ${
                                    row.durationDeltaDays !== null &&
                                    row.durationDeltaDays > 0
                                      ? 'bg-red-500'
                                      : 'bg-emerald-500'
                                  }`}
                                  style={{ width: `${actPct}%` }}
                                />
                              </div>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-3 align-top text-[11px] text-slate-700 tabular-nums whitespace-nowrap">
                        <div>شروع: {row.plannedStartDateJalali || '—'}</div>
                        <div>پایان: {row.plannedEndDateJalali || '—'}</div>
                      </td>
                      <td className="px-3 py-3 align-top text-[11px] tabular-nums whitespace-nowrap">
                        <div className="text-slate-700">
                          شروع: {row.actualStartDateJalali || 'ثبت‌نشده'}
                        </div>
                        <div
                          className={
                            row.actualEndDateJalali
                              ? 'font-bold text-slate-900'
                              : row.isOverdueEstimate
                                ? 'font-bold text-red-700'
                                : 'text-sky-800'
                          }
                        >
                          {row.actualEndDateJalali
                            ? `پایان واقعی: ${row.actualEndDateJalali}`
                            : row.isOverdueEstimate
                              ? `تا امروز: ${row.effectiveEndDateJalali}`
                              : `پیش‌بینی: ${row.effectiveEndDateJalali || '—'}`}
                        </div>
                      </td>
                      <td className="px-3 py-3 align-top whitespace-nowrap">
                        <span
                          className={`inline-block rounded border px-2 py-0.5 text-[10px] font-bold tabular-nums ${style.badge}`}
                        >
                          {formatVarianceText(row.varianceDays)}
                        </span>
                      </td>
                      <td className="px-3 py-3 align-top text-[11px] text-slate-600 max-w-[230px]">
                        <div>{row.causeSummary}</div>
                        {row.primaryBlockerKey && (
                          <button
                            type="button"
                            onClick={() => onJumpToStep(row.primaryBlockerKey!)}
                            className="mt-1 inline-flex items-center gap-0.5 text-[10px] font-bold text-sky-800 hover:underline"
                          >
                            مشاهده پیش‌نیاز مؤثر: {row.primaryBlockerTitle}
                            <ArrowUpRight className="h-3 w-3" />
                          </button>
                        )}
                      </td>
                      <td className="px-3 py-3 align-top text-center">
                        <button
                          type="button"
                          onClick={() => onJumpToStep(row.key)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[10px] font-bold text-slate-700 hover:border-sky-400 hover:bg-sky-50 hover:text-sky-900"
                        >
                          ویرایش
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        <div className="border-t border-slate-100 bg-slate-50 px-4 py-2 text-[10px] text-slate-500">
          علامت (*) در ستون واقعی نشان‌دهنده روزهای کاری سپری‌شده تا امروز برای مراحل در حال اجرا است. محاسبه روزهای کاری بر اساس تقویم کاری پروژه (حذف جمعه‌ها و تعطیلات ثبت‌شده) انجام می‌شود.
        </div>
      </div>
    </div>
  );
}
