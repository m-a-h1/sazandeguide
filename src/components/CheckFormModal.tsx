'use client';

import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import type { CheckFormPayload } from '../context/WorkspaceContext';
import type {
  CheckDirection,
  CheckStatus,
  Project,
  ProjectCurrency,
  TreasuryCheck,
} from '../types/app';
import { getTodayJalali, normalizeDigits } from '../utils/jalali';
import { formatCurrencyValue, parseStrictNumericInput } from '../utils/pricing';
import {
  CHECK_DIRECTION_OPTIONS,
  CHECK_STATUS_OPTIONS,
  validateCheckInput,
} from '../utils/treasury';

interface CheckFormModalProps {
  open: boolean;
  projects: Project[];
  categorySuggestions: string[];
  currency: ProjectCurrency;
  initialCheck?: TreasuryCheck | null;
  onClose: () => void;
  onSave: (payload: CheckFormPayload) => Promise<boolean>;
}

const DEFAULT_CHECK_CATEGORIES = [
  'مواد و مصالح',
  'دستمزد و پیمانکاری',
  'پیش‌فروش / دریافتی از خریدار',
  'خرید زمین و مجوزها',
  'تأسیسات و تجهیزات',
  'سایر هزینه‌ها',
];

export function CheckFormModal({
  open,
  projects,
  categorySuggestions,
  currency,
  initialCheck,
  onClose,
  onSave,
}: CheckFormModalProps) {
  const [direction, setDirection] = useState<CheckDirection>('issued');
  const [checkNumber, setCheckNumber] = useState('');
  const [sayadId, setSayadId] = useState('');
  const [bankName, setBankName] = useState('');
  const [branch, setBranch] = useState('');
  const [amountRaw, setAmountRaw] = useState('');
  const [issueDateJalali, setIssueDateJalali] = useState('');
  const [dueDateJalali, setDueDateJalali] = useState('');
  const [partyName, setPartyName] = useState('');
  const [projectIdRaw, setProjectIdRaw] = useState('');
  const [categoryName, setCategoryName] = useState('');
  const [status, setStatus] = useState<CheckStatus>('pending');
  const [settlementDateJalali, setSettlementDateJalali] = useState('');
  const [transferredTo, setTransferredTo] = useState('');
  const [description, setDescription] = useState('');

  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError(null);
    const today = getTodayJalali();

    if (initialCheck) {
      setDirection(initialCheck.direction);
      setCheckNumber(initialCheck.checkNumber);
      setSayadId(initialCheck.sayadId);
      setBankName(initialCheck.bankName);
      setBranch(initialCheck.branch);
      setAmountRaw(String(initialCheck.amount));
      setIssueDateJalali(initialCheck.issueDateJalali);
      setDueDateJalali(initialCheck.dueDateJalali);
      setPartyName(initialCheck.partyName);
      setProjectIdRaw(
        initialCheck.projectId !== null ? String(initialCheck.projectId) : ''
      );
      setCategoryName(initialCheck.categoryName);
      setStatus(initialCheck.status);
      setSettlementDateJalali(initialCheck.settlementDateJalali || today);
      setTransferredTo(initialCheck.transferredTo);
      setDescription(initialCheck.description);
    } else {
      setDirection('issued');
      setCheckNumber('');
      setSayadId('');
      setBankName('');
      setBranch('');
      setAmountRaw('');
      setIssueDateJalali(today);
      setDueDateJalali(today);
      setPartyName('');
      setProjectIdRaw('');
      setCategoryName('');
      setStatus('pending');
      setSettlementDateJalali(today);
      setTransferredTo('');
      setDescription('');
    }
  }, [open, initialCheck]);

  if (!open) return null;

  const parsedAmount = amountRaw.trim()
    ? parseStrictNumericInput(amountRaw)
    : null;
  const allCategories = Array.from(
    new Set([...categorySuggestions, ...DEFAULT_CHECK_CATEGORIES])
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (parsedAmount === null) {
      setError('مبلغ چک را به‌صورت عددی معتبر وارد کنید.');
      return;
    }

    const validation = validateCheckInput({
      direction,
      checkNumber,
      sayadId,
      bankName,
      branch,
      amount: parsedAmount,
      issueDateJalali,
      dueDateJalali,
      settlementDateJalali:
        status === 'cleared' ? settlementDateJalali : '',
      partyName,
      projectId: projectIdRaw ? Number(projectIdRaw) : null,
      categoryName,
      status,
      transferredTo,
      description,
    });

    if (!validation.valid || !validation.data) {
      setError(validation.error || 'اطلاعات چک معتبر نیست.');
      return;
    }

    setSaving(true);
    const ok = await onSave(validation.data);
    setSaving(false);

    if (ok) {
      onClose();
    } else {
      setError('ذخیرهٔ چک با خطا روبه‌رو شد.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-900/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="check-form-modal-title"
    >
      <div className="my-6 w-full max-w-2xl rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 pb-4">
          <div>
            <h2
              id="check-form-modal-title"
              className="text-lg font-bold text-slate-900"
            >
              {initialCheck ? 'ویرایش مشخصات چک' : 'ثبت چک جدید'}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              چک‌ها در سطح کل کسب‌وکار سازنده مدیریت می‌شوند و با ثبت وضعیت «پاس شده»، موجودی نقدی خودکار به‌روزرسانی می‌شود.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="بستن فرم چک"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
              {error}
            </div>
          )}

          {/* Direction selector */}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {CHECK_DIRECTION_OPTIONS.map((opt) => {
              const active = direction === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setDirection(opt.value)}
                  className={`rounded-lg border px-3.5 py-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                    active
                      ? opt.value === 'issued'
                        ? 'border-rose-800 bg-rose-900 text-white'
                        : 'border-emerald-800 bg-emerald-900 text-white'
                      : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {/* Check #, Sayad ID, Amount */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label
                htmlFor="chk-number"
                className="block text-xs font-semibold text-slate-700"
              >
                شماره چک <span className="text-red-600">*</span>
              </label>
              <input
                id="chk-number"
                type="text"
                value={checkNumber}
                onChange={(e) => setCheckNumber(normalizeDigits(e.target.value))}
                placeholder="مثال: 482910"
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 tabular-nums focus:border-sky-700 focus:outline-none focus:ring-2 focus:ring-sky-700/20"
              />
            </div>

            <div>
              <label
                htmlFor="chk-sayad"
                className="block text-xs font-semibold text-slate-700"
              >
                شناسه صیادی (۱۶ رقم)
              </label>
              <input
                id="chk-sayad"
                type="text"
                value={sayadId}
                onChange={(e) => setSayadId(normalizeDigits(e.target.value))}
                placeholder="اختیاری (۱۶ رقم)"
                maxLength={19}
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 tabular-nums focus:border-sky-700 focus:outline-none focus:ring-2 focus:ring-sky-700/20"
              />
            </div>

            <div>
              <label
                htmlFor="chk-amount"
                className="block text-xs font-semibold text-slate-700"
              >
                مبلغ دقیق ({currency}) <span className="text-red-600">*</span>
              </label>
              <input
                id="chk-amount"
                type="text"
                inputMode="decimal"
                value={amountRaw}
                onChange={(e) => setAmountRaw(normalizeDigits(e.target.value))}
                placeholder="مثال: 250000000"
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 tabular-nums focus:border-sky-700 focus:outline-none focus:ring-2 focus:ring-sky-700/20"
              />
              {parsedAmount !== null && parsedAmount > 0 && (
                <p className="mt-1 text-[11px] text-slate-500 tabular-nums">
                  {formatCurrencyValue(parsedAmount, currency)}
                </p>
              )}
            </div>
          </div>

          {/* Bank, Branch, Party Name */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label
                htmlFor="chk-bank"
                className="block text-xs font-semibold text-slate-700"
              >
                نام بانک <span className="text-red-600">*</span>
              </label>
              <input
                id="chk-bank"
                type="text"
                value={bankName}
                onChange={(e) => setBankName(e.target.value)}
                placeholder="مثال: بانک ملت"
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-sky-700 focus:outline-none focus:ring-2 focus:ring-sky-700/20"
              />
            </div>

            <div>
              <label
                htmlFor="chk-branch"
                className="block text-xs font-semibold text-slate-700"
              >
                نام / کد شعبه
              </label>
              <input
                id="chk-branch"
                type="text"
                value={branch}
                onChange={(e) => setBranch(e.target.value)}
                placeholder="مثال: شعبه فردوسی"
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-sky-700 focus:outline-none focus:ring-2 focus:ring-sky-700/20"
              />
            </div>

            <div>
              <label
                htmlFor="chk-party"
                className="block text-xs font-semibold text-slate-700"
              >
                {direction === 'issued' ? 'در وجه (ذینفع)' : 'از طرف (صادرکننده)'}{' '}
                <span className="text-red-600">*</span>
              </label>
              <input
                id="chk-party"
                type="text"
                value={partyName}
                onChange={(e) => setPartyName(e.target.value)}
                placeholder={
                  direction === 'issued'
                    ? 'نام تأمین‌کننده یا پیمانکار'
                    : 'نام خریدار یا کارفرما'
                }
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-sky-700 focus:outline-none focus:ring-2 focus:ring-sky-700/20"
              />
            </div>
          </div>

          {/* Dates & Status */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label
                htmlFor="chk-issue-date"
                className="block text-xs font-semibold text-slate-700"
              >
                تاریخ صدور (شمسی) <span className="text-red-600">*</span>
              </label>
              <input
                id="chk-issue-date"
                type="text"
                value={issueDateJalali}
                onChange={(e) =>
                  setIssueDateJalali(normalizeDigits(e.target.value))
                }
                placeholder="1405/09/10"
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 tabular-nums focus:border-sky-700 focus:outline-none focus:ring-2 focus:ring-sky-700/20"
              />
            </div>

            <div>
              <label
                htmlFor="chk-due-date"
                className="block text-xs font-semibold text-slate-700"
              >
                تاریخ سررسید (شمسی) <span className="text-red-600">*</span>
              </label>
              <input
                id="chk-due-date"
                type="text"
                value={dueDateJalali}
                onChange={(e) =>
                  setDueDateJalali(normalizeDigits(e.target.value))
                }
                placeholder="1405/10/15"
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 tabular-nums focus:border-sky-700 focus:outline-none focus:ring-2 focus:ring-sky-700/20"
              />
            </div>

            <div>
              <label
                htmlFor="chk-status"
                className="block text-xs font-semibold text-slate-700"
              >
                وضعیت فعلی چک
              </label>
              <select
                id="chk-status"
                value={status}
                onChange={(e) => setStatus(e.target.value as CheckStatus)}
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-sky-700 focus:outline-none"
              >
                {CHECK_STATUS_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {status === 'cleared' && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-3.5">
              <label
                htmlFor="chk-settlement-date"
                className="block text-xs font-semibold text-emerald-950"
              >
                تاریخ دقیق وصول / پاس شدن (شمسی){' '}
                <span className="text-red-600">*</span>
              </label>
              <input
                id="chk-settlement-date"
                type="text"
                value={settlementDateJalali}
                onChange={(e) =>
                  setSettlementDateJalali(normalizeDigits(e.target.value))
                }
                className="mt-1.5 w-full max-w-xs rounded-lg border border-emerald-300 bg-white px-3 py-1.5 text-sm text-slate-900 tabular-nums focus:border-emerald-700 focus:outline-none"
              />
              <p className="mt-1.5 text-[11px] text-emerald-900">
                با ثبت وضعیت «پاس شده»، مبلغ این چک{' '}
                {direction === 'received'
                  ? 'به موجودی نقدی اضافه'
                  : 'از موجودی نقدی کسر'}{' '}
                می‌شود.
              </p>
            </div>
          )}

          {status === 'transferred' && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
              <label
                htmlFor="chk-transferred-to"
                className="block text-xs font-semibold text-slate-800"
              >
                خرج‌شده / منتقل‌شده به شخص یا شرکت:
              </label>
              <input
                id="chk-transferred-to"
                type="text"
                value={transferredTo}
                onChange={(e) => setTransferredTo(e.target.value)}
                placeholder="نام فرد یا شرکتی که چک به او پشت‌نویسی شده"
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 focus:border-sky-700 focus:outline-none"
              />
            </div>
          )}

          {/* Optional Project & Category */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="chk-project"
                className="block text-xs font-semibold text-slate-700"
              >
                پروژه مرتبط (اختیاری)
              </label>
              <select
                id="chk-project"
                value={projectIdRaw}
                onChange={(e) => setProjectIdRaw(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-sky-700 focus:outline-none"
              >
                <option value="">عمومی (مربوط به کل سازنده)</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="chk-category"
                className="block text-xs font-semibold text-slate-700"
              >
                دسته‌بندی هزینه / بابت (اختیاری)
              </label>
              <input
                id="chk-category"
                type="text"
                list="chk-category-options"
                value={categoryName}
                onChange={(e) => setCategoryName(e.target.value)}
                placeholder="مثال: مواد و مصالح، پیش‌فروش..."
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-sky-700 focus:outline-none"
              />
              <datalist id="chk-category-options">
                {allCategories.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </div>
          </div>

          <div>
            <label
              htmlFor="chk-desc"
              className="block text-xs font-semibold text-slate-700"
            >
              توضیحات تکمیلی
            </label>
            <textarea
              id="chk-desc"
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="شماره قرارداد، بابت خرید یا شرایط ویژه چک..."
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-sky-700 focus:outline-none"
            />
          </div>

          <div className="flex items-center justify-end gap-2.5 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              انصراف
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-slate-900 px-5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {saving
                ? 'در حال ذخیره...'
                : initialCheck
                  ? 'ذخیره تغییرات چک'
                  : 'ثبت چک'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
