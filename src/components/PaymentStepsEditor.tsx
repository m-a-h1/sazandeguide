'use client';

import React, { useMemo, useState } from 'react';
import { CheckCircle2, Clock, Plus, Sparkles, Trash2 } from 'lucide-react';
import type {
  PaymentMethod,
  ProjectCurrency,
  ProjectSalePaymentStep,
  ProjectSalePaymentStepStatus,
} from '../types/app';
import { getTodayJalali, normalizeDigits, toPersianDigits } from '../utils/jalali';
import {
  formatCurrencyValue,
  formatNumericInputWithCommas,
  parseStrictNumericInput,
} from '../utils/pricing';
import { buildEvenPaymentSteps } from '../utils/projectSales';
import { PriceNumberInput } from './PriceNumberInput';

export interface DraftPaymentStepRow {
  localKey: string;
  id: number;
  title: string;
  amount: string;
  dueDateJalali: string;
  status: ProjectSalePaymentStepStatus;
  paidDateJalali: string;
  paidAmount: string;
  notes: string;
  paymentMethod: PaymentMethod;
  checkNumber: string;
  linkedCheckId: number | null;
}

export function stepsToDraftRows(
  steps: ProjectSalePaymentStep[]
): DraftPaymentStepRow[] {
  return steps.map((s, idx) => ({
    localKey: `step-${s.id || idx}-${idx}`,
    id: s.id || idx + 1,
    title: s.title,
    amount: formatNumericInputWithCommas(String(s.amount ?? 0)),
    dueDateJalali: s.dueDateJalali ?? '',
    status: s.status === 'paid' ? 'paid' : 'pending',
    paidDateJalali: s.paidDateJalali ?? '',
    paidAmount:
      s.status === 'paid'
        ? formatNumericInputWithCommas(String(s.paidAmount || s.amount || 0))
        : '',
    notes: s.notes ?? '',
    paymentMethod:
      s.paymentMethod === 'cash' ||
      s.paymentMethod === 'bank_transfer' ||
      s.paymentMethod === 'check'
        ? s.paymentMethod
        : s.status === 'pending'
          ? 'check'
          : 'bank_transfer',
    checkNumber: s.checkNumber ?? '',
    linkedCheckId: typeof s.linkedCheckId === 'number' ? s.linkedCheckId : null,
  }));
}

export function parseDraftRowsToSteps(
  rows: DraftPaymentStepRow[]
): { steps?: ProjectSalePaymentStep[]; error?: string } {
  if (rows.length === 0) {
    return { error: 'حداقل یک مرحله پرداخت باید تعریف شود.' };
  }
  const result: ProjectSalePaymentStep[] = [];
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const title = r.title.trim();
    if (!title) {
      return {
        error: `مرحله ${toPersianDigits(i + 1)}: عنوان مرحله را وارد کنید.`,
      };
    }
    const amt = r.amount.trim() ? parseStrictNumericInput(r.amount) : null;
    if (amt === null || amt < 0) {
      return {
        error: `مرحله ${toPersianDigits(i + 1)}: مبلغ مرحله معتبر نیست.`,
      };
    }
    const roundedAmt = Math.round(amt);
    let paidAmt = 0;
    if (r.status === 'paid') {
      const parsedPaid = r.paidAmount.trim()
        ? parseStrictNumericInput(r.paidAmount)
        : roundedAmt;
      if (parsedPaid === null || parsedPaid < 0) {
        return {
          error: `مرحله ${toPersianDigits(i + 1)}: مبلغ پرداختی معتبر نیست.`,
        };
      }
      paidAmt = Math.round(parsedPaid);
    }
    result.push({
      id: r.id || i + 1,
      stepNumber: i + 1,
      title,
      amount: roundedAmt,
      dueDateJalali: normalizeDigits(r.dueDateJalali.trim()),
      status: r.status,
      paidDateJalali:
        r.status === 'paid'
          ? normalizeDigits(r.paidDateJalali.trim()) ||
            normalizeDigits(r.dueDateJalali.trim()) ||
            getTodayJalali()
          : '',
      paidAmount: paidAmt,
      notes: r.notes.trim(),
      paymentMethod: r.paymentMethod,
      checkNumber: r.paymentMethod === 'check' ? normalizeDigits(r.checkNumber.trim()) : '',
      linkedCheckId: r.linkedCheckId ?? null,
    });
  }
  return { steps: result };
}

interface PaymentStepsEditorProps {
  rows: DraftPaymentStepRow[];
  onChange: (nextRows: DraftPaymentStepRow[]) => void;
  totalAmount: number;
  currency: ProjectCurrency;
  defaultStartDateJalali: string;
  showQuickGenerator?: boolean;
}

export function PaymentStepsEditor({
  rows,
  onChange,
  totalAmount,
  currency,
  defaultStartDateJalali,
  showQuickGenerator = true,
}: PaymentStepsEditorProps) {
  const [quickStepsCount, setQuickStepsCount] = useState('4');
  const [quickDownPayment, setQuickDownPayment] = useState('');
  const [firstStepPaid, setFirstStepPaid] = useState(true);

  const stats = useMemo(() => {
    let plannedTotal = 0;
    let paidTotal = 0;
    let paidCount = 0;

    for (const r of rows) {
      const a = parseStrictNumericInput(r.amount) ?? 0;
      const safeA = Math.max(0, Math.round(a));
      plannedTotal += safeA;
      if (r.status === 'paid') {
        paidCount += 1;
        const p = r.paidAmount.trim()
          ? (parseStrictNumericInput(r.paidAmount) ?? safeA)
          : safeA;
        paidTotal += Math.max(0, Math.round(p));
      }
    }

    const target = Math.max(0, Math.round(totalAmount));
    const diff = target - plannedTotal;

    return {
      plannedTotal,
      paidTotal,
      paidCount,
      target,
      diff,
    };
  }, [rows, totalAmount]);

  const handleGenerateSchedule = () => {
    const count = Math.max(
      1,
      Math.min(36, Math.round(parseStrictNumericInput(quickStepsCount) ?? 3))
    );
    const down = Math.max(
      0,
      Math.round(parseStrictNumericInput(quickDownPayment) ?? 0)
    );
    const generated = buildEvenPaymentSteps({
      totalAmount: stats.target,
      stepCount: count,
      startDateJalali: defaultStartDateJalali || getTodayJalali(),
      downPaymentAmount: down,
      firstStepPaid,
    });
    onChange(stepsToDraftRows(generated));
  };

  const handleAddStep = () => {
    const nextNum = rows.length + 1;
    const maxId = rows.reduce((m, r) => Math.max(m, r.id), 0);
    const remainingToPlan = Math.max(0, stats.diff);
    onChange([
      ...rows,
      {
        localKey: `new-step-${Date.now()}-${nextNum}`,
        id: maxId + 1,
        title: `مرحله ${toPersianDigits(nextNum)}`,
        amount:
          remainingToPlan > 0
            ? formatNumericInputWithCommas(String(remainingToPlan))
            : '0',
        dueDateJalali: defaultStartDateJalali || getTodayJalali(),
        status: 'pending',
        paidDateJalali: '',
        paidAmount: '',
        notes: '',
        paymentMethod: 'check',
        checkNumber: '',
        linkedCheckId: null,
      },
    ]);
  };

  const handleAdjustLastStep = () => {
    if (rows.length === 0) return;
    let targetIdx = -1;
    for (let i = rows.length - 1; i >= 0; i--) {
      if (rows[i].status === 'pending') {
        targetIdx = i;
        break;
      }
    }
    if (targetIdx === -1) targetIdx = rows.length - 1;

    const currentAmt = Math.max(
      0,
      Math.round(parseStrictNumericInput(rows[targetIdx].amount) ?? 0)
    );
    const nextAmt = Math.max(0, currentAmt + stats.diff);
    const next = [...rows];
    next[targetIdx] = {
      ...next[targetIdx],
      amount: formatNumericInputWithCommas(String(nextAmt)),
      paidAmount:
        next[targetIdx].status === 'paid'
          ? formatNumericInputWithCommas(String(nextAmt))
          : next[targetIdx].paidAmount,
    };
    onChange(next);
  };

  const toggleStepStatus = (idx: number) => {
    const next = [...rows];
    const row = next[idx];
    if (!row) return;
    if (row.status === 'paid') {
      next[idx] = {
        ...row,
        status: 'pending',
        paidDateJalali: '',
        paidAmount: '',
      };
    } else {
      next[idx] = {
        ...row,
        status: 'paid',
        paidDateJalali:
          row.paidDateJalali.trim() ||
          row.dueDateJalali.trim() ||
          getTodayJalali(),
        paidAmount: row.amount,
      };
    }
    onChange(next);
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="text-xs font-bold text-slate-900">
            برنامه و مراحل پرداخت مرحله‌ای ({toPersianDigits(rows.length)} مرحله)
          </h4>
          <p className="text-[11px] text-slate-500">
            تمامی مراحل پرداخت خریدار را از ابتدا ثبت کنید؛ پس از انجام هر مرحله می‌توانید وضعیت آن را «انجام شد» بزنید یا مبالغ و تاریخ‌ها را ویرایش کنید.
          </p>
        </div>

        <button
          type="button"
          onClick={handleAddStep}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-800 hover:bg-slate-100 whitespace-nowrap shrink-0"
        >
          <Plus className="h-3.5 w-3.5" />
          افزودن مرحله
        </button>
      </div>

      {showQuickGenerator && (
        <div className="rounded-lg border border-slate-200 bg-white p-3 space-y-2.5">
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12 sm:items-end">
            <div className="sm:col-span-3">
              <label
                htmlFor="quick-steps-count"
                className="block text-[11px] font-semibold text-slate-700"
              >
                تعداد کل مراحل
              </label>
              <input
                id="quick-steps-count"
                type="text"
                inputMode="numeric"
                value={quickStepsCount}
                onChange={(e) =>
                  setQuickStepsCount(normalizeDigits(e.target.value))
                }
                className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs tabular-nums focus:border-sky-700 focus:outline-none"
              />
            </div>

            <div className="sm:col-span-5">
              <label
                htmlFor="quick-down-payment"
                className="block text-[11px] font-semibold text-slate-700"
              >
                پیش‌پرداخت مرحله اول (اختیاری)
              </label>
              <PriceNumberInput
                id="quick-down-payment"
                value={quickDownPayment}
                onChange={setQuickDownPayment}
                currency={currency}
                placeholder="خالی = تقسیم مساوی"
                showFormattedCaption={false}
                className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-slate-900 focus:border-sky-700 focus:outline-none"
              />
            </div>

            <div className="sm:col-span-4 flex items-center justify-end">
              <button
                type="button"
                onClick={handleGenerateSchedule}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-sky-800 px-3 py-2 text-xs font-semibold text-white hover:bg-sky-900 whitespace-nowrap"
              >
                <Sparkles className="h-3.5 w-3.5" />
                تولید برنامه مراحل
              </button>
            </div>
          </div>

          <label className="flex items-center gap-2 text-[11px] font-medium text-slate-700">
            <input
              type="checkbox"
              checked={firstStepPaid}
              onChange={(e) => setFirstStepPaid(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-slate-300 text-sky-700"
            />
            مرحله اول (پیش‌پرداخت) هم‌اکنون دریافت شده است
          </label>
        </div>
      )}

      {/* Steps List */}
      <div className="space-y-2.5">
        {rows.map((row, idx) => {
          const isPaid = row.status === 'paid';
          return (
            <div
              key={row.localKey}
              className={`rounded-xl border p-3 transition-colors ${
                isPaid
                  ? 'border-emerald-200 bg-emerald-50/40'
                  : 'border-slate-200 bg-white'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
                <div className="flex items-center gap-2">
                  <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-slate-900 text-[11px] font-bold text-white tabular-nums">
                    {toPersianDigits(idx + 1)}
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 text-[11px] font-bold ${
                      isPaid ? 'text-emerald-800' : 'text-amber-800'
                    }`}
                  >
                    {isPaid ? (
                      <>
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        انجام شده (پرداخت‌شده)
                      </>
                    ) : (
                      <>
                        <Clock className="h-3.5 w-3.5" />
                        در انتظار پرداخت
                      </>
                    )}
                  </span>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => toggleStepStatus(idx)}
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                      isPaid
                        ? 'border border-emerald-300 bg-white text-emerald-800 hover:bg-emerald-50'
                        : 'bg-emerald-700 text-white hover:bg-emerald-800'
                    }`}
                  >
                    {isPaid ? 'بازگرداندن به در انتظار' : 'تایید انجام (پرداخت شد)'}
                  </button>
                  {rows.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        onChange(rows.filter((_, rIdx) => rIdx !== idx))
                      }
                      aria-label={`حذف مرحله ${idx + 1}`}
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-700"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>

              <div className="mt-2.5 grid grid-cols-1 gap-2.5 sm:grid-cols-12">
                <div className="sm:col-span-4">
                  <label className="block text-[11px] font-medium text-slate-600">
                    عنوان مرحله
                  </label>
                  <input
                    type="text"
                    value={row.title}
                    onChange={(e) => {
                      const next = [...rows];
                      next[idx] = { ...row, title: e.target.value };
                      onChange(next);
                    }}
                    placeholder={`مرحله ${toPersianDigits(idx + 1)}`}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900 focus:border-sky-700 focus:outline-none"
                  />
                </div>

                <div className="sm:col-span-5">
                  <label className="block text-[11px] font-medium text-slate-600">
                    مبلغ مرحله ({currency})
                  </label>
                  <PriceNumberInput
                    value={row.amount}
                    onChange={(val) => {
                      const next = [...rows];
                      next[idx] = {
                        ...row,
                        amount: val,
                        paidAmount: isPaid && !row.paidAmount ? val : row.paidAmount,
                      };
                      onChange(next);
                    }}
                    currency={currency}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-900 focus:border-sky-700 focus:outline-none"
                  />
                </div>

                <div className="sm:col-span-3">
                  <label className="block text-[11px] font-medium text-slate-600">
                    تاریخ سررسید (شمسی)
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    placeholder="1405/10/01"
                    value={row.dueDateJalali}
                    onChange={(e) => {
                      const next = [...rows];
                      next[idx] = {
                        ...row,
                        dueDateJalali: normalizeDigits(e.target.value),
                      };
                      onChange(next);
                    }}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 tabular-nums focus:border-sky-700 focus:outline-none"
                  />
                </div>
              </div>

              <div className="mt-2.5 grid grid-cols-1 gap-2.5 sm:grid-cols-12">
                <div className="sm:col-span-4">
                  <label className="block text-[11px] font-medium text-slate-600">
                    روش پرداخت مرحله
                  </label>
                  <select
                    value={row.paymentMethod}
                    onChange={(e) => {
                      const nextMethod = e.target.value as PaymentMethod;
                      const next = [...rows];
                      next[idx] = { ...row, paymentMethod: nextMethod };
                      onChange(next);
                    }}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-900 focus:border-sky-700 focus:outline-none"
                  >
                    <option value="check">چک (ثبت خودکار در خزانه‌داری)</option>
                    <option value="bank_transfer">حواله بانکی</option>
                    <option value="cash">نقدی</option>
                  </select>
                </div>

                {row.paymentMethod === 'check' && (
                  <div className="sm:col-span-8 flex flex-wrap items-end gap-2">
                    <div className="flex-1 min-w-[160px]">
                      <label className="block text-[11px] font-medium text-slate-600">
                        شماره چک (اختیاری — در صورت خالی بودن خودکار ساخته می‌شود)
                      </label>
                      <input
                        type="text"
                        dir="ltr"
                        value={row.checkNumber}
                        onChange={(e) => {
                          const next = [...rows];
                          next[idx] = {
                            ...row,
                            checkNumber: normalizeDigits(e.target.value),
                          };
                          onChange(next);
                        }}
                        placeholder="مثال: 123456"
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 tabular-nums focus:border-sky-700 focus:outline-none"
                      />
                    </div>
                    {row.linkedCheckId ? (
                      <span className="rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1.5 text-[11px] font-semibold text-sky-900 whitespace-nowrap">
                        متصل به چک خزانه #{toPersianDigits(row.linkedCheckId)}
                      </span>
                    ) : (
                      <span className="rounded-lg bg-amber-50 px-2.5 py-1.5 text-[10px] font-medium text-amber-900 whitespace-nowrap">
                        پس از ثبت قرارداد در خزانه‌داری ثبت می‌شود
                      </span>
                    )}
                  </div>
                )}
              </div>

              {isPaid && (
                <div className="mt-2.5 grid grid-cols-1 gap-2.5 rounded-lg border border-emerald-200 bg-white p-2.5 sm:grid-cols-12">
                  <div className="sm:col-span-4">
                    <label className="block text-[11px] font-medium text-emerald-900">
                      تاریخ انجام پرداخت
                    </label>
                    <input
                      type="text"
                      dir="ltr"
                      placeholder="1405/09/15"
                      value={row.paidDateJalali}
                      onChange={(e) => {
                        const next = [...rows];
                        next[idx] = {
                          ...row,
                          paidDateJalali: normalizeDigits(e.target.value),
                        };
                        onChange(next);
                      }}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1 text-xs tabular-nums focus:border-emerald-700 focus:outline-none"
                    />
                  </div>
                  <div className="sm:col-span-4">
                    <label className="block text-[11px] font-medium text-emerald-900">
                      مبلغ پرداخت‌شده واقعی
                    </label>
                    <PriceNumberInput
                      value={row.paidAmount || row.amount}
                      onChange={(val) => {
                        const next = [...rows];
                        next[idx] = { ...row, paidAmount: val };
                        onChange(next);
                      }}
                      currency={currency}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-semibold text-slate-900 focus:border-emerald-700 focus:outline-none"
                    />
                  </div>
                  <div className="sm:col-span-4">
                    <label className="block text-[11px] font-medium text-slate-600">
                      یادداشت / شماره فیش
                    </label>
                    <input
                      type="text"
                      value={row.notes}
                      onChange={(e) => {
                        const next = [...rows];
                        next[idx] = { ...row, notes: e.target.value };
                        onChange(next);
                      }}
                      placeholder="شماره چک یا واریز"
                      className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1 text-xs focus:border-sky-700 focus:outline-none"
                    />
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Summary & Balance Check */}
      <div className="rounded-xl border border-slate-200 bg-white p-3 text-xs space-y-2 tabular-nums">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-3 text-slate-700">
            <span>
              مجموع مراحل:{' '}
              <strong className="text-slate-900">
                {formatCurrencyValue(stats.plannedTotal, currency)}
              </strong>
            </span>
            <span className="text-slate-300">|</span>
            <span>
              انجام‌شده:{' '}
              <strong className="text-emerald-800">
                {toPersianDigits(stats.paidCount)} از{' '}
                {toPersianDigits(rows.length)} مرحله (
                {formatCurrencyValue(stats.paidTotal, currency)})
              </strong>
            </span>
          </div>

          {stats.target > 0 && stats.diff !== 0 ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-amber-800">
                اختلاف با کل قرارداد:{' '}
                {formatCurrencyValue(Math.abs(stats.diff), currency)}
                {stats.diff > 0 ? ' (کمتر از کل)' : ' (بیشتر از کل)'}
              </span>
              <button
                type="button"
                onClick={handleAdjustLastStep}
                className="rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-900 hover:bg-amber-100 whitespace-nowrap"
              >
                تطبیق با مانده قرارداد
              </button>
            </div>
          ) : stats.target > 0 ? (
            <span className="font-semibold text-emerald-700">
              مجموع مراحل با مبلغ قرارداد منطبق است
            </span>
          ) : null}
        </div>
      </div>
    </div>
  );
}
