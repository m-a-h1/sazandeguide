'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  ChevronDown,
  ChevronUp,
  Coins,
  Layers,
  Receipt,
  Search,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import type { ExpenseItem, ProjectCurrency } from '../types/app';
import type { WorkflowActivityStatus } from '../utils/executiveAssistant';
import { formatDetailedQuantity, getUnitTypeLabel } from '../utils/detailedExpense';
import { formatJalaliDisplay, toPersianDigits } from '../utils/jalali';
import { formatCurrencyValue } from '../utils/pricing';
import type {
  BudgetVarianceStatus,
  ProjectPricesReport,
  StepPriceRow,
} from '../utils/processPricesAnalytics';

const STATUS_LABEL: Record<WorkflowActivityStatus, string> = {
  pending: 'در انتظار',
  awaiting_approval: 'نیازمند تأیید',
  in_progress: 'در حال اجرا',
  blocked: 'مسدود',
  completed: 'تکمیل‌شده',
  skipped: 'غیرمشمول',
};

const VARIANCE_STYLE: Record<
  BudgetVarianceStatus,
  { badge: string; text: string; bar: string; label: string }
> = {
  over: {
    badge: 'border-red-200 bg-red-50 text-red-800',
    text: 'text-red-700',
    bar: 'bg-red-600',
    label: 'بالاتر از برآورد',
  },
  under: {
    badge: 'border-emerald-200 bg-emerald-50 text-emerald-800',
    text: 'text-emerald-700',
    bar: 'bg-emerald-600',
    label: 'کمتر از برآورد',
  },
  on_budget: {
    badge: 'border-sky-200 bg-sky-50 text-sky-800',
    text: 'text-sky-700',
    bar: 'bg-sky-600',
    label: 'مطابق برآورد',
  },
  no_estimate: {
    badge: 'border-slate-200 bg-slate-100 text-slate-600',
    text: 'text-slate-600',
    bar: 'bg-slate-400',
    label: 'بدون برآورد',
  },
};

function formatPercentFa(val: number): string {
  return `${toPersianDigits(val.toFixed(1).replace(/\.0$/, ''))}٪`;
}

export function ProcessPricesAnalyticsTab({
  report,
  currency,
  focusedStepKey,
  onClearFocus,
  onJumpToStep,
}: {
  report: ProjectPricesReport;
  currency: ProjectCurrency;
  focusedStepKey?: string | null;
  onClearFocus?: () => void;
  onJumpToStep: (activityKey: string) => void;
}) {
  const [filterMode, setFilterMode] = useState<
    'all' | 'with_expenses' | 'no_expenses' | 'over' | 'under'
  >('all');
  const [query, setQuery] = useState('');
  const [expandedKeys, setExpandedKeys] = useState<Record<string, boolean>>({});
  const [showUnlinked, setShowUnlinked] = useState(false);
  const [showOrphaned, setShowOrphaned] = useState(true);

  useEffect(() => {
    if (!focusedStepKey) return;
    setFilterMode('all');
    setQuery('');
    setExpandedKeys((prev) => ({ ...prev, [focusedStepKey]: true }));
    const timer = window.setTimeout(() => {
      const el = document.getElementById(`price-step-${focusedStepKey}`);
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 80);
    return () => window.clearTimeout(timer);
  }, [focusedStepKey]);

  const toggleExpand = (key: string) => {
    setExpandedKeys((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const filteredRows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return report.rows.filter((row) => {
      if (filterMode === 'with_expenses' && row.expenseCount === 0) return false;
      if (filterMode === 'no_expenses' && row.expenseCount > 0) return false;
      if (filterMode === 'over' && row.varianceStatus !== 'over') return false;
      if (filterMode === 'under' && row.varianceStatus !== 'under') return false;
      if (!q) return true;
      const matchStep =
        row.title.toLowerCase().includes(q) ||
        row.phaseLabel.toLowerCase().includes(q) ||
        row.ownerName.toLowerCase().includes(q);
      if (matchStep) return true;
      return row.expenses.some(
        (e) =>
          e.title.toLowerCase().includes(q) ||
          e.categoryName.toLowerCase().includes(q) ||
          (e.description ?? '').toLowerCase().includes(q)
      );
    });
  }, [report.rows, filterMode, query]);

  const estimatedVariance = report.estimatedStepsVarianceAmount;
  const isOverOverall = estimatedVariance !== null && estimatedVariance > 0;
  const isUnderOverall = estimatedVariance !== null && estimatedVariance < 0;

  return (
    <div dir="rtl" className="space-y-4">
      {/* Whole-project expenses summary banner */}
      <div
        className={`rounded-2xl border p-4 shadow-xs ${
          isOverOverall
            ? 'border-red-200 bg-red-50/70'
            : isUnderOverall
              ? 'border-emerald-200 bg-emerald-50/70'
              : 'border-slate-200 bg-white'
        }`}
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                isOverOverall
                  ? 'bg-red-600 text-white'
                  : isUnderOverall
                    ? 'bg-emerald-600 text-white'
                    : 'bg-slate-900 text-white'
              }`}
            >
              <Coins className="h-5 w-5" />
            </div>
            <div className="min-w-0 flex-1">
              <h2 className="text-sm font-extrabold text-slate-900">
                گزارش کل قیمت‌ها و هزینه‌های مراحل پروژه
              </h2>
              <p className="mt-0.5 text-xs text-slate-700">
                {report.totalAllStepsExpense > 0
                  ? `تاکنون ${formatCurrencyValue(report.totalAllStepsExpense, currency)} هزینه به مراحل پیشرفت پروژه متصل شده است (${toPersianDigits(report.stepsWithExpenseCount)} مرحله دارای هزینه).`
                  : 'هنوز هیچ هزینه‌ای به مراحل پیشرفت متصل نشده است. هنگام ثبت هزینهٔ جزئی، مرحله مربوطه را انتخاب کنید.'}
              </p>
            </div>
          </div>

          {estimatedVariance !== null && (
            <div
              className={`inline-flex flex-wrap items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-extrabold tabular-nums ${
                isOverOverall
                  ? 'border-red-200 bg-white text-red-800'
                  : isUnderOverall
                    ? 'border-emerald-200 bg-white text-emerald-800'
                    : 'border-sky-200 bg-white text-sky-800'
              }`}
            >
              {isOverOverall ? (
                <TrendingUp className="h-3.5 w-3.5" />
              ) : isUnderOverall ? (
                <TrendingDown className="h-3.5 w-3.5" />
              ) : null}
              {isOverOverall
                ? `${formatCurrencyValue(estimatedVariance, currency)} بالاتر از برآورد`
                : isUnderOverall
                  ? `${formatCurrencyValue(Math.abs(estimatedVariance), currency)} کمتر از برآورد`
                  : 'دقیقاً مطابق برآورد'}
              {report.estimatedStepsVariancePercent !== null &&
                estimatedVariance !== 0 && (
                  <span className="text-[11px] opacity-80">
                    ({formatPercentFa(Math.abs(report.estimatedStepsVariancePercent))})
                  </span>
                )}
            </div>
          )}
        </div>

        {/* KPI Grid */}
        <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-slate-200/80 bg-white px-3 py-2.5">
            <div className="text-[11px] text-slate-500">جمع کل هزینه‌های مراحل</div>
            <div className="mt-0.5 text-sm font-extrabold text-slate-950 tabular-nums">
              {formatCurrencyValue(report.totalAllStepsExpense, currency)}
            </div>
            <div className="mt-0.5 text-[10px] text-slate-500 tabular-nums">
              {toPersianDigits(report.stepsWithExpenseCount)} از{' '}
              {toPersianDigits(report.rows.length)} مرحله فعال
              {report.totalOrphanedStepExpense > 0
                ? ` • ${formatCurrencyValue(report.totalOrphanedStepExpense, currency)} حذف‌شده`
                : ''}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200/80 bg-white px-3 py-2.5">
            <div className="text-[11px] text-slate-500">برآورد ثبت‌شده مراحل</div>
            <div className="mt-0.5 text-sm font-extrabold text-slate-950 tabular-nums">
              {report.stepsWithEstimateCount > 0
                ? formatCurrencyValue(report.totalEstimatedCost, currency)
                : '—'}
            </div>
            <div className="mt-0.5 text-[10px] text-slate-500 tabular-nums">
              {report.stepsWithEstimateCount > 0
                ? `برای ${toPersianDigits(report.stepsWithEstimateCount)} مرحله برآورد وارد شده`
                : 'برآورد هزینه در ویرایش مراحل خالی است'}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200/80 bg-white px-3 py-2.5">
            <div className="text-[11px] text-slate-500">هزینه‌های بدون مرحله متصل</div>
            <div className="mt-0.5 text-sm font-extrabold text-amber-800 tabular-nums">
              {formatCurrencyValue(report.totalUnlinkedExpense, currency)}
            </div>
            <div className="mt-0.5 text-[10px] text-slate-500 tabular-nums">
              {toPersianDigits(report.unlinkedExpenses.length)} ردیف ثبت‌شده بدون مرحله
            </div>
          </div>

          <div className="rounded-xl border border-slate-200/80 bg-white px-3 py-2.5">
            <div className="text-[11px] text-slate-500">جمع کل هزینه‌های پروژه</div>
            <div className="mt-0.5 text-sm font-extrabold text-sky-900 tabular-nums">
              {formatCurrencyValue(report.grandTotalExpense, currency)}
            </div>
            <div className="mt-0.5 text-[10px] text-slate-500 tabular-nums">
              {toPersianDigits(report.overBudgetCount)} بالاتر •{' '}
              {toPersianDigits(report.underBudgetCount)} کمتر از برآورد
            </div>
          </div>
        </div>
      </div>

      {/* Highlights: Top Spending Steps & Phase Breakdown */}
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="flex items-center gap-2 border-b border-slate-100 pb-2.5">
            <Receipt className="h-4 w-4 text-sky-700" />
            <h3 className="text-xs font-extrabold text-slate-900">
              پرهزینه‌ترین مراحل پروژه
            </h3>
          </div>
          {report.topSpendingSteps.length === 0 ? (
            <p className="py-6 text-center text-xs text-slate-500">
              هنوز هزینه‌ای به مراحل متصل نشده است.
            </p>
          ) : (
            <div className="mt-3 space-y-2.5">
              {report.topSpendingSteps.map((row) => {
                const widthPct =
                  report.maxStepExpense > 0
                    ? Math.max(4, Math.round((row.actualExpenseTotal / report.maxStepExpense) * 100))
                    : 0;
                return (
                  <div
                    key={row.key}
                    className="rounded-xl border border-slate-100 bg-slate-50/70 p-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="truncate text-xs font-bold text-slate-900">
                          {row.title}
                        </div>
                        <div className="text-[10px] text-slate-500 tabular-nums">
                          {row.phaseLabel} • {toPersianDigits(row.expenseCount)} ردیف •{' '}
                          {formatPercentFa(row.shareOfStepsTotalPercent)} از کل مراحل
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-xs font-extrabold text-slate-900 tabular-nums">
                          {formatCurrencyValue(row.actualExpenseTotal, currency)}
                        </span>
                        <button
                          type="button"
                          onClick={() => onJumpToStep(row.key)}
                          className="inline-flex items-center gap-0.5 rounded-md border border-slate-200 bg-white px-2 py-1 text-[10px] font-bold text-slate-700 hover:bg-slate-100"
                        >
                          نمایش
                          <ArrowUpRight className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                    <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                      <div
                        className="h-full rounded-full bg-sky-600"
                        style={{ width: `${widthPct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="flex items-center gap-2 border-b border-slate-100 pb-2.5">
            <Layers className="h-4 w-4 text-emerald-700" />
            <h3 className="text-xs font-extrabold text-slate-900">
              تفکیک هزینه بر اساس فازهای اجرا
            </h3>
          </div>
          {report.phaseBreakdown.length === 0 ? (
            <p className="py-6 text-center text-xs text-slate-500">
              فازی ثبت نشده است.
            </p>
          ) : (
            <div className="mt-3 space-y-2.5">
              {report.phaseBreakdown.map((phase) => {
                const maxPhase = Math.max(
                  ...report.phaseBreakdown.map((p) => p.actualTotal),
                  0
                );
                const widthPct =
                  maxPhase > 0
                    ? Math.max(phase.actualTotal > 0 ? 4 : 0, Math.round((phase.actualTotal / maxPhase) * 100))
                    : 0;
                return (
                  <div
                    key={phase.phaseLabel}
                    className="rounded-xl border border-slate-100 bg-slate-50/70 p-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <div className="truncate font-bold text-slate-900">
                          {phase.phaseLabel}
                        </div>
                        <div className="text-[10px] text-slate-500 tabular-nums">
                          {toPersianDigits(phase.stepCount)} مرحله •{' '}
                          {toPersianDigits(phase.expenseCount)} هزینه
                          {phase.estimatedTotal > 0
                            ? ` • برآورد: ${formatCurrencyValue(phase.estimatedTotal, currency)}`
                            : ''}
                        </div>
                      </div>
                      <div className="text-left shrink-0 tabular-nums">
                        <div className="font-extrabold text-slate-900">
                          {formatCurrencyValue(phase.actualTotal, currency)}
                        </div>
                        {phase.actualTotal > 0 && (
                          <div className="text-[10px] text-slate-500">
                            {formatPercentFa(phase.shareOfStepsTotalPercent)}
                          </div>
                        )}
                      </div>
                    </div>
                    <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                      <div
                        className="h-full rounded-full bg-emerald-600"
                        style={{ width: `${widthPct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Over-budget warning strip if any */}
      {report.overBudgetSteps.length > 0 && (
        <div className="rounded-2xl border border-red-200 bg-red-50/60 p-3.5 shadow-xs">
          <div className="flex items-center gap-2 text-xs font-extrabold text-red-900">
            <AlertTriangle className="h-4 w-4 text-red-600" />
            مراحل بالاتر از برآورد اولیه ({toPersianDigits(report.overBudgetCount)} مرحله)
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            {report.overBudgetSteps.map((row) => (
              <button
                key={row.key}
                type="button"
                onClick={() => {
                  setExpandedKeys((prev) => ({ ...prev, [row.key]: true }));
                  document
                    .getElementById(`price-step-${row.key}`)
                    ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-white px-2.5 py-1.5 text-[11px] font-bold text-red-800 hover:bg-red-100 tabular-nums"
              >
                <span>{row.title}</span>
                <span className="text-red-600">
                  (+{formatCurrencyValue(row.varianceAmount ?? 0, currency)})
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Filter & Per-Step Expenses Table */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-slate-200 bg-slate-50 px-4 py-3">
          <div>
            <h3 className="text-xs font-extrabold text-slate-900">
              ریز هزینه‌های هر مرحله پیشرفت
            </h3>
            <p className="mt-0.5 text-[11px] text-slate-500">
              برای مشاهده جزئیات فاکتورها و خریدهای هر مرحله، روی ردیف آن کلیک کنید.
            </p>
          </div>
          <div className="flex w-full sm:w-auto flex-wrap items-center gap-2">
            {focusedStepKey && onClearFocus && (
              <button
                type="button"
                onClick={onClearFocus}
                className="rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1.5 text-[11px] font-bold text-sky-900 hover:bg-sky-100"
              >
                نمایش عادی همه
              </button>
            )}
            <div className="relative min-w-0 flex-1 sm:flex-none">
              <Search className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="جستجو مرحله یا هزینه..."
                className="w-full sm:w-48 rounded-lg border border-slate-300 bg-white py-1.5 pr-8 pl-2.5 text-xs text-slate-900 focus:border-sky-700 focus:outline-none"
              />
            </div>
            <select
              value={filterMode}
              onChange={(e) =>
                setFilterMode(
                  e.target.value as
                    | 'all'
                    | 'with_expenses'
                    | 'no_expenses'
                    | 'over'
                    | 'under'
                )
              }
              className="w-full sm:w-auto rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800"
            >
              <option value="all">همه مراحل ({toPersianDigits(report.rows.length)})</option>
              <option value="with_expenses">
                دارای هزینه ({toPersianDigits(report.stepsWithExpenseCount)})
              </option>
              <option value="no_expenses">
                بدون هزینه ({toPersianDigits(report.rows.length - report.stepsWithExpenseCount)})
              </option>
              <option value="over">
                بالاتر از برآورد ({toPersianDigits(report.overBudgetCount)})
              </option>
              <option value="under">
                کمتر از برآورد ({toPersianDigits(report.underBudgetCount)})
              </option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-right text-xs">
            <thead className="border-b border-slate-200 bg-slate-50/70 text-[11px] text-slate-600">
              <tr>
                <th className="px-4 py-2.5 font-bold">مرحله / فاز</th>
                <th className="px-3 py-2.5 font-bold">تعداد هزینه</th>
                <th className="px-3 py-2.5 font-bold">برآورد مرحله</th>
                <th className="px-3 py-2.5 font-bold">هزینه واقعی ثبت‌شده</th>
                <th className="px-3 py-2.5 font-bold">سهم از کل مراحل</th>
                <th className="px-3 py-2.5 font-bold">وضعیت نسبت به برآورد</th>
                <th className="px-3 py-2.5 font-bold text-left">اقدام</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredRows.length === 0 ? (
                <tr>
                  <td
                    colSpan={7}
                    className="px-4 py-10 text-center text-xs text-slate-500"
                  >
                    موردی با فیلتر انتخاب‌شده یافت نشد.
                  </td>
                </tr>
              ) : (
                filteredRows.map((row: StepPriceRow) => {
                  const isOpen = Boolean(expandedKeys[row.key]);
                  const isFocused = focusedStepKey === row.key;
                  const style = VARIANCE_STYLE[row.varianceStatus];
                  const barPct =
                    row.estimatedCost && row.estimatedCost > 0
                      ? Math.min(
                          100,
                          Math.round((row.actualExpenseTotal / row.estimatedCost) * 100)
                        )
                      : report.maxStepExpense > 0
                        ? Math.round((row.actualExpenseTotal / report.maxStepExpense) * 100)
                        : 0;

                  return (
                    <React.Fragment key={row.key}>
                      <tr
                        id={`price-step-${row.key}`}
                        className={`transition-colors ${
                          isFocused
                            ? 'bg-sky-50/70'
                            : isOpen
                              ? 'bg-slate-50/80'
                              : 'hover:bg-slate-50/60'
                        }`}
                      >
                        <td className="px-4 py-3">
                          <button
                            type="button"
                            onClick={() => toggleExpand(row.key)}
                            className="flex w-full items-start gap-2 text-right"
                          >
                            <span className="mt-0.5 text-slate-400">
                              {isOpen ? (
                                <ChevronUp className="h-4 w-4" />
                              ) : (
                                <ChevronDown className="h-4 w-4" />
                              )}
                            </span>
                            <div className="min-w-0">
                              <div className="font-bold text-slate-900">
                                {row.title}
                              </div>
                              <div className="mt-0.5 text-[10px] text-slate-500">
                                {row.phaseLabel} • {STATUS_LABEL[row.status]}
                                {row.ownerName ? ` • ${row.ownerName}` : ''}
                              </div>
                            </div>
                          </button>
                        </td>

                        <td className="px-3 py-3 tabular-nums">
                          <span className="font-bold text-slate-800">
                            {toPersianDigits(row.expenseCount)} ردیف
                          </span>
                          {row.generalCount > 0 && row.detailedCount > 0 && (
                            <div className="text-[10px] text-slate-500">
                              {toPersianDigits(row.detailedCount)} جزئی /{' '}
                              {toPersianDigits(row.generalCount)} کلی
                            </div>
                          )}
                        </td>

                        <td className="px-3 py-3 tabular-nums text-slate-700">
                          {row.estimatedCost !== null
                            ? formatCurrencyValue(row.estimatedCost, currency)
                            : '—'}
                          {row.costBasis && (
                            <div className="text-[10px] text-slate-400">
                              {row.costBasis}
                            </div>
                          )}
                        </td>

                        <td className="px-3 py-3 tabular-nums">
                          <div className="font-extrabold text-slate-950">
                            {formatCurrencyValue(row.actualExpenseTotal, currency)}
                          </div>
                          {row.actualExpenseTotal > 0 && (
                            <div className="mt-1 h-1.5 w-24 overflow-hidden rounded-full bg-slate-200">
                              <div
                                className={`h-full rounded-full ${style.bar}`}
                                style={{ width: `${Math.max(4, barPct)}%` }}
                              />
                            </div>
                          )}
                        </td>

                        <td className="px-3 py-3 tabular-nums font-semibold text-slate-700">
                          {row.actualExpenseTotal > 0
                            ? formatPercentFa(row.shareOfStepsTotalPercent)
                            : '—'}
                        </td>

                        <td className="px-3 py-3 tabular-nums">
                          <span
                            className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[10px] font-bold ${style.badge}`}
                          >
                            {style.label}
                          </span>
                          {row.varianceAmount !== null && row.varianceAmount !== 0 && (
                            <div
                              className={`mt-1 text-[10px] font-semibold ${style.text}`}
                            >
                              {row.varianceAmount > 0 ? '+' : '-'}
                              {formatCurrencyValue(
                                Math.abs(row.varianceAmount),
                                currency
                              )}
                            </div>
                          )}
                        </td>

                        <td className="px-3 py-3 text-left">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => toggleExpand(row.key)}
                              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-100"
                            >
                              {isOpen ? 'بستن' : 'جزئیات'}
                            </button>
                            <button
                              type="button"
                              onClick={() => onJumpToStep(row.key)}
                              className="inline-flex items-center gap-0.5 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-bold text-sky-800 hover:bg-sky-50"
                              title="نمایش در نقشه درختی"
                            >
                              نقشه
                              <ArrowUpRight className="h-3 w-3" />
                            </button>
                          </div>
                        </td>
                      </tr>

                      {isOpen && (
                        <tr className="bg-slate-50/90">
                          <td colSpan={7} className="px-6 py-3">
                            {row.expenses.length === 0 ? (
                              <div className="py-2 text-xs text-slate-500">
                                هنوز هزینه‌ای به مرحله «{row.title}» متصل نشده است.
                              </div>
                            ) : (
                              <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                                <ExpenseSubTable
                                  expenses={row.expenses}
                                  currency={currency}
                                />
                              </div>
                            )}
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })
              )}
            </tbody>
            {report.rows.length > 0 && (
              <tfoot className="border-t-2 border-slate-200 bg-slate-50 text-xs font-extrabold text-slate-900">
                <tr>
                  <td className="px-4 py-3">جمع کل مراحل فعال</td>
                  <td className="px-3 py-3 tabular-nums">
                    {toPersianDigits(
                      report.rows.reduce((sum, r) => sum + r.expenseCount, 0)
                    )}{' '}
                    ردیف
                  </td>
                  <td className="px-3 py-3 tabular-nums">
                    {report.stepsWithEstimateCount > 0
                      ? formatCurrencyValue(report.totalEstimatedCost, currency)
                      : '—'}
                  </td>
                  <td className="px-3 py-3 tabular-nums text-sky-900">
                    {formatCurrencyValue(report.totalLinkedStepExpense, currency)}
                  </td>
                  <td className="px-3 py-3 tabular-nums">۱۰۰٪</td>
                  <td colSpan={2} className="px-3 py-3 text-[11px] font-medium text-slate-600">
                    {report.totalAllStepsExpense !== report.totalLinkedStepExpense
                      ? `همراه با مراحل حذف‌شده: ${formatCurrencyValue(report.totalAllStepsExpense, currency)}`
                      : ''}
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>

      {/* Orphaned step expenses (if a step was deleted/reverted after expenses were linked) */}
      {report.orphanedExpenses.length > 0 && (
        <div className="overflow-hidden rounded-2xl border border-amber-200 bg-amber-50/50 shadow-xs">
          <button
            type="button"
            onClick={() => setShowOrphaned((v) => !v)}
            className="flex w-full items-center justify-between gap-2 px-4 py-3 text-right"
          >
            <div>
              <div className="text-xs font-extrabold text-amber-950">
                هزینه‌های متصل به مراحل حذف‌شده ({toPersianDigits(report.orphanedExpenses.length)} ردیف)
              </div>
              <div className="text-[11px] text-amber-800 tabular-nums">
                جمع کل: {formatCurrencyValue(report.totalOrphanedStepExpense, currency)}
              </div>
            </div>
            {showOrphaned ? (
              <ChevronUp className="h-4 w-4 text-amber-700" />
            ) : (
              <ChevronDown className="h-4 w-4 text-amber-700" />
            )}
          </button>
          {showOrphaned && (
            <div className="border-t border-amber-200 bg-white">
              <ExpenseSubTable
                expenses={report.orphanedExpenses}
                currency={currency}
                showStepColumn
              />
            </div>
          )}
        </div>
      )}

      {/* Unlinked expenses reconciliation section */}
      {report.unlinkedExpenses.length > 0 && (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
          <button
            type="button"
            onClick={() => setShowUnlinked((v) => !v)}
            className="flex w-full items-center justify-between gap-2 bg-slate-50 px-4 py-3 text-right hover:bg-slate-100/70"
          >
            <div>
              <div className="text-xs font-extrabold text-slate-900">
                هزینه‌های بدون مرحله پیشرفت متصل ({toPersianDigits(report.unlinkedExpenses.length)} ردیف)
              </div>
              <div className="text-[11px] text-slate-600 tabular-nums">
                جمع کل: {formatCurrencyValue(report.totalUnlinkedExpense, currency)} — برای انتساب به یک مرحله، هزینه را در صفحه هزینه‌های جزئی ویرایش کنید.
              </div>
            </div>
            {showUnlinked ? (
              <ChevronUp className="h-4 w-4 text-slate-500" />
            ) : (
              <ChevronDown className="h-4 w-4 text-slate-500" />
            )}
          </button>
          {showUnlinked && (
            <div className="border-t border-slate-200">
              <ExpenseSubTable
                expenses={report.unlinkedExpenses}
                currency={currency}
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function ExpenseSubTable({
  expenses,
  currency,
  showStepColumn = false,
}: {
  expenses: ExpenseItem[];
  currency: ProjectCurrency;
  showStepColumn?: boolean;
}) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[600px] text-right text-[11px]">
        <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
          <tr>
            <th className="px-3 py-2 font-bold">تاریخ</th>
            <th className="px-3 py-2 font-bold">عنوان / دسته‌بندی</th>
            {showStepColumn && <th className="px-3 py-2 font-bold">مرحله قبلی</th>}
            <th className="px-3 py-2 font-bold">مقدار / واحد</th>
            <th className="px-3 py-2 font-bold">منبع</th>
            <th className="px-3 py-2 font-bold text-left">مبلغ</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {expenses.map((exp) => (
            <tr key={exp.id} className="hover:bg-slate-50/70">
              <td className="px-3 py-2 tabular-nums text-slate-600 whitespace-nowrap">
                {formatJalaliDisplay(exp.dateJalali)}
              </td>
              <td className="px-3 py-2">
                <div className="font-bold text-slate-900">
                  {exp.title || exp.categoryName}
                </div>
                <div className="text-[10px] text-slate-500">
                  {exp.categoryName}
                  {exp.subcategory ? ` • ${exp.subcategory}` : ''}
                  {exp.description ? ` — ${exp.description}` : ''}
                </div>
              </td>
              {showStepColumn && (
                <td className="px-3 py-2 text-amber-800 font-semibold">
                  {exp.processStepTitle || exp.processStepKey || '—'}
                </td>
              )}
              <td className="px-3 py-2 tabular-nums text-slate-700 whitespace-nowrap">
                {exp.entryMode === 'detailed' || exp.unitType
                  ? `${formatDetailedQuantity(exp)} (${getUnitTypeLabel(exp.unitType)})`
                  : '—'}
              </td>
              <td className="px-3 py-2 text-slate-600 whitespace-nowrap">
                {exp.source}
              </td>
              <td className="px-3 py-2 text-left font-extrabold text-slate-950 tabular-nums whitespace-nowrap">
                {formatCurrencyValue(exp.baseAmount, currency)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
