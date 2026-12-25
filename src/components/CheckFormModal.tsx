'use client';

import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import type { CheckFormPayload } from '../context/WorkspaceContext';
import type {
  BankAccount,
  CheckDirection,
  CheckStatus,
  Counterparty,
  Project,
  ProjectCurrency,
  TreasuryCheck,
} from '../types/app';
import { formatBankAccountLabel } from '../utils/counterparties';
import { getTodayJalali, normalizeDigits } from '../utils/jalali';
import { formatCurrencyValue, parseStrictNumericInput } from '../utils/pricing';
import {
  CHECK_DIRECTION_OPTIONS,
  CHECK_STATUS_OPTIONS,
  DEFAULT_ISSUED_CHECK_ALARM_DAYS,
  validateCheckInput,
} from '../utils/treasury';
import { PriceNumberInput } from './PriceNumberInput';

interface CheckFormModalProps {
  open: boolean;
  projects?: Project[];
  counterparties?: Counterparty[];
  bankAccounts?: BankAccount[];
  categorySuggestions?: string[];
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
  projects = [],
  counterparties = [],
  bankAccounts = [],
  categorySuggestions = [],
  currency,
  initialCheck,
  onClose,
  onSave,
}: CheckFormModalProps) {
  const safeProjects = Array.isArray(projects) ? projects : [];
  const safeCounterparties = Array.isArray(counterparties) ? counterparties : [];
  const safeBankAccounts = Array.isArray(bankAccounts) ? bankAccounts : [];
  const safeCategorySuggestions = Array.isArray(categorySuggestions)
    ? categorySuggestions
    : [];
  const [direction, setDirection] = useState<CheckDirection>('issued');
  const [checkNumber, setCheckNumber] = useState('');
  const [sayadId, setSayadId] = useState('');
  const [bankAccountIdRaw, setBankAccountIdRaw] = useState('');
  const [amountRaw, setAmountRaw] = useState('');
  const [issueDateJalali, setIssueDateJalali] = useState('');
  const [dueDateJalali, setDueDateJalali] = useState('');
  const [partySelectionRaw, setPartySelectionRaw] = useState('');
  const [projectIdRaw, setProjectIdRaw] = useState('');
  const [categoryName, setCategoryName] = useState('');
  const [status, setStatus] = useState<CheckStatus>('pending');
  const [settlementDateJalali, setSettlementDateJalali] = useState('');
  const [transferredTo, setTransferredTo] = useState('');
  const [description, setDescription] = useState('');
  const [alarmDaysBefore, setAlarmDaysBefore] = useState(
    String(DEFAULT_ISSUED_CHECK_ALARM_DAYS)
  );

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
      setBankAccountIdRaw(
        initialCheck.bankAccountId !== null
          ? String(initialCheck.bankAccountId)
          : ''
      );
      setAmountRaw(String(initialCheck.amount));
      setIssueDateJalali(initialCheck.issueDateJalali);
      setDueDateJalali(initialCheck.dueDateJalali);
      if (initialCheck.partyId !== null) {
        setPartySelectionRaw(String(initialCheck.partyId));
      } else if (initialCheck.partyName) {
        const matched = safeCounterparties.find(
          (cp) => cp.fullName === initialCheck.partyName
        );
        setPartySelectionRaw(matched ? String(matched.id) : '__legacy__');
      } else {
        setPartySelectionRaw('');
      }
      setProjectIdRaw(
        initialCheck.projectId !== null ? String(initialCheck.projectId) : ''
      );
      setCategoryName(initialCheck.categoryName);
      setStatus(initialCheck.status);
      setSettlementDateJalali(initialCheck.settlementDateJalali || today);
      setTransferredTo(initialCheck.transferredTo);
      setDescription(initialCheck.description);
      setAlarmDaysBefore(
        String(
          typeof initialCheck.alarmDaysBefore === 'number'
            ? initialCheck.alarmDaysBefore
            : DEFAULT_ISSUED_CHECK_ALARM_DAYS
        )
      );
    } else {
      const defaultAcc = safeBankAccounts[0] ?? null;
      setDirection('issued');
      setCheckNumber('');
      setSayadId('');
      setBankAccountIdRaw(defaultAcc ? String(defaultAcc.id) : '');
      setAmountRaw('');
      setIssueDateJalali(today);
      setDueDateJalali(today);
      setPartySelectionRaw('');
      setProjectIdRaw('');
      setCategoryName('');
      setStatus('pending');
      setSettlementDateJalali(today);
      setTransferredTo('');
      setDescription('');
      setAlarmDaysBefore(String(DEFAULT_ISSUED_CHECK_ALARM_DAYS));
    }
  }, [open, initialCheck, counterparties, bankAccounts]);

  if (!open) return null;

  const parsedAmount = amountRaw.trim()
    ? parseStrictNumericInput(amountRaw)
    : null;
  const allCategories = Array.from(
    new Set([...safeCategorySuggestions, ...DEFAULT_CHECK_CATEGORIES])
  );

  const selectedBankAccount =
    safeBankAccounts.find((a) => String(a.id) === bankAccountIdRaw) ?? null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (parsedAmount === null) {
      setError('مبلغ چک را به‌صورت عددی معتبر وارد کنید.');
      return;
    }

    let partyId: number | null = null;
    let partyName = '';
    if (partySelectionRaw === '__legacy__' && initialCheck?.partyName) {
      partyName = initialCheck.partyName;
    } else if (partySelectionRaw) {
      const selectedParty = safeCounterparties.find(
        (cp) => String(cp.id) === partySelectionRaw
      );
      if (selectedParty) {
        partyId = selectedParty.id;
        partyName = selectedParty.fullName;
      }
    }

    if (safeBankAccounts.length > 0 && !selectedBankAccount) {
      setError('لطفاً حساب بانکی مرتبط با چک را انتخاب کنید.');
      return;
    }

    const derivedBankName = selectedBankAccount
      ? selectedBankAccount.bankName || selectedBankAccount.title
      : initialCheck?.bankName ?? '';
    const derivedBranch = selectedBankAccount
      ? selectedBankAccount.branch || ''
      : initialCheck?.branch ?? '';

    const validation = validateCheckInput({
      direction,
      checkNumber,
      sayadId,
      bankName: derivedBankName,
      branch: derivedBranch,
      bankAccountId: selectedBankAccount ? selectedBankAccount.id : null,
      bankAccountName: selectedBankAccount
        ? formatBankAccountLabel(selectedBankAccount)
        : '',
      amount: parsedAmount,
      issueDateJalali,
      dueDateJalali,
      settlementDateJalali:
        status === 'cleared' ? settlementDateJalali : '',
      partyId,
      partyName,
      projectId: projectIdRaw ? Number(projectIdRaw) : null,
      categoryName,
      status,
      transferredTo,
      description,
      alarmDaysBefore:
        direction === 'issued'
          ? Number(normalizeDigits(alarmDaysBefore.trim() || String(DEFAULT_ISSUED_CHECK_ALARM_DAYS)))
          : 0,
      linkedOrderId: initialCheck?.linkedOrderId ?? null,
      linkedStepId: initialCheck?.linkedStepId ?? null,
      sourceType: initialCheck?.sourceType ?? 'manual',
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
      className="fixed inset-0 z-50 flex items-center justify-center overflow-hidden bg-slate-900/50 p-2.5 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="check-form-modal-title"
    >
      <div className="flex max-h-[calc(100dvh-1.25rem)] sm:max-h-[calc(100dvh-2rem)] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-200 px-4 py-3.5 sm:px-6 sm:py-4">
          <div className="min-w-0">
            <h2
              id="check-form-modal-title"
              className="text-base sm:text-lg font-bold text-slate-900"
            >
              {initialCheck ? 'ویرایش مشخصات چک' : 'ثبت چک جدید'}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              طرف‌حساب و حساب بانکی مرتبط را انتخاب کنید؛ با ثبت وضعیت «پاس شده»، موجودی حساب بانکی انتخاب‌شده خودکار به‌روزرسانی می‌شود.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="بستن فرم چک"
            className="shrink-0 rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 min-h-0 overflow-y-auto overscroll-contain space-y-4 p-4 sm:p-6">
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
              <PriceNumberInput
                id="chk-amount"
                allowDecimal
                value={amountRaw}
                onChange={setAmountRaw}
                currency={currency}
                placeholder="250000000"
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-sky-700 focus:outline-none focus:ring-2 focus:ring-sky-700/20"
              />
            </div>
          </div>

          {/* Counterparty Select & Bank Account Select */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="chk-party"
                className="block text-xs font-semibold text-slate-700"
              >
                {direction === 'issued' ? 'در وجه (ذینفع)' : 'از طرف (صادرکننده)'}{' '}
                <span className="text-red-600">*</span>
              </label>
              <select
                id="chk-party"
                value={partySelectionRaw}
                onChange={(e) => setPartySelectionRaw(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-sky-700 focus:outline-none"
              >
                <option value="">
                  {safeCounterparties.length === 0
                    ? 'ابتدا طرف‌حساب را در بخش طرف‌حساب‌ها بسازید...'
                    : 'طرف‌حساب را انتخاب کنید...'}
                </option>
                {initialCheck &&
                  initialCheck.partyId === null &&
                  initialCheck.partyName &&
                  !safeCounterparties.some(
                    (c) => c.fullName === initialCheck.partyName
                  ) && (
                    <option value="__legacy__">
                      {initialCheck.partyName} (ثبت‌شده قبلی)
                    </option>
                  )}
                {safeCounterparties.map((cp) => (
                  <option key={cp.id} value={cp.id}>
                    {cp.fullName}
                    {cp.categoryName ? ` (${cp.categoryName})` : ''}
                  </option>
                ))}
              </select>
              {safeCounterparties.length === 0 && (
                <p className="mt-1 text-[11px] text-amber-800">
                  برای انتخاب از فهرست، ابتدا از منوی «طرف‌حساب‌ها و همکاران» افراد یا شرکت‌ها را ثبت کنید.
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="chk-bank-account"
                className="block text-xs font-semibold text-slate-700"
              >
                {direction === 'issued'
                  ? 'حساب بانکی برداشت (صادرکننده)'
                  : 'حساب بانکی واریز / وصول'}{' '}
                {safeBankAccounts.length > 0 && (
                  <span className="text-red-600">*</span>
                )}
              </label>
              <select
                id="chk-bank-account"
                value={bankAccountIdRaw}
                onChange={(e) => setBankAccountIdRaw(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-sky-700 focus:outline-none"
              >
                <option value="">
                  {safeBankAccounts.length === 0
                    ? 'حساب بانکی ثبت نشده (اختیاری)'
                    : 'انتخاب حساب بانکی...'}
                </option>
                {safeBankAccounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {formatBankAccountLabel(acc)} —{' '}
                    {formatCurrencyValue(acc.balance, currency)}
                  </option>
                ))}
              </select>
              {safeBankAccounts.length === 0 && (
                <p className="mt-1 text-[11px] text-amber-800">
                  برای انتخاب مستقیم حساب بانکی، ابتدا در بخش «حساب‌های بانکی» خزانه‌داری یک حساب ثبت کنید.
                </p>
              )}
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

          {direction === 'issued' ? (
            <div className="rounded-lg border border-amber-200 bg-amber-50/60 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <label
                    htmlFor="chk-alarm-days"
                    className="block text-xs font-semibold text-amber-950"
                  >
                    یادآوری قبل از سررسید چک خروجی (روز)
                  </label>
                  <p className="mt-0.5 text-[11px] text-amber-900">
                    پیش‌فرض ۱۴ روز (۲ هفته) قبل از سررسید؛ در روز سررسید پیام تأیید تغییر موجودی به مدیر و حسابدار ارسال می‌شود.
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <input
                    id="chk-alarm-days"
                    type="text"
                    inputMode="numeric"
                    value={alarmDaysBefore}
                    onChange={(e) =>
                      setAlarmDaysBefore(normalizeDigits(e.target.value))
                    }
                    className="w-16 rounded-lg border border-amber-300 bg-white px-2.5 py-1.5 text-center text-xs font-bold text-slate-900 tabular-nums focus:border-amber-700 focus:outline-none"
                  />
                  {[7, 14, 30].map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setAlarmDaysBefore(String(d))}
                      className={`rounded-md border px-2 py-1 text-[11px] font-semibold tabular-nums ${
                        alarmDaysBefore === String(d)
                          ? 'border-amber-700 bg-amber-700 text-white'
                          : 'border-amber-300 bg-white text-amber-900 hover:bg-amber-100'
                      }`}
                    >
                      {d.toLocaleString('fa-IR')}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <div className="rounded-lg border border-sky-200 bg-sky-50/60 px-3.5 py-2.5 text-[11px] text-sky-950">
              هشدار چک دریافتی (ورودی) دقیقاً در روز سررسید فعال می‌شود و پس از تأیید مدیر یا حسابدار در چت شناور به موجودی کل خزانه اضافه خواهد شد.
            </div>
          )}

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
                  ? 'به موجودی حساب انتخاب‌شده اضافه'
                  : 'از موجودی حساب انتخاب‌شده کسر'}{' '}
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
                {safeProjects.map((p) => (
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
