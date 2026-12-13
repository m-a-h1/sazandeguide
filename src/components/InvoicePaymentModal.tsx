'use client';

import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import type { InvoicePaymentPayload } from '../context/WorkspaceContext';
import type {
  BankAccount,
  PaymentMethod,
  ProjectCurrency,
  TreasuryCheck,
  TreasuryInvoice,
} from '../types/app';
import { formatBankAccountLabel } from '../utils/counterparties';
import {
  formatJalaliDisplay,
  getTodayJalali,
  normalizeDigits,
} from '../utils/jalali';
import { formatCurrencyValue, parseStrictNumericInput } from '../utils/pricing';
import {
  computeInvoiceSummary,
  getCheckDirectionLabel,
  getCheckStatusLabel,
  PAYMENT_METHOD_OPTIONS,
  validateInvoicePaymentInput,
} from '../utils/treasury';

interface InvoicePaymentModalProps {
  open: boolean;
  invoice: TreasuryInvoice | null;
  checks?: TreasuryCheck[];
  bankAccounts?: BankAccount[];
  currentBalance: number;
  currency: ProjectCurrency;
  onClose: () => void;
  onSave: (
    invoiceId: number,
    payload: InvoicePaymentPayload
  ) => Promise<boolean>;
}

export function InvoicePaymentModal({
  open,
  invoice,
  checks = [],
  bankAccounts = [],
  currentBalance,
  currency,
  onClose,
  onSave,
}: InvoicePaymentModalProps) {
  const safeChecks = Array.isArray(checks) ? checks : [];
  const safeBankAccounts = Array.isArray(bankAccounts) ? bankAccounts : [];

  const [dateJalali, setDateJalali] = useState('');
  const [amountRaw, setAmountRaw] = useState('');
  const [method, setMethod] = useState<PaymentMethod>('bank_transfer');
  const [checkIdRaw, setCheckIdRaw] = useState('');
  const [bankAccountIdRaw, setBankAccountIdRaw] = useState('');
  const [referenceNumber, setReferenceNumber] = useState('');
  const [note, setNote] = useState('');
  const [deductedFromCash, setDeductedFromCash] = useState(true);

  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const checksById = new Map(safeChecks.map((c) => [c.id, c]));
  const summary = invoice ? computeInvoiceSummary(invoice, checksById) : null;

  useEffect(() => {
    if (!open || !invoice) return;
    const invSummary = computeInvoiceSummary(
      invoice,
      new Map(safeChecks.map((c) => [c.id, c]))
    );
    setDateJalali(getTodayJalali());
    setAmountRaw(
      invSummary.remainingBalance > 0
        ? String(invSummary.remainingBalance)
        : ''
    );
    setMethod('bank_transfer');
    setCheckIdRaw('');
    setBankAccountIdRaw(safeBankAccounts[0] ? String(safeBankAccounts[0].id) : '');
    setReferenceNumber('');
    setNote('');
    setDeductedFromCash(true);
    setError(null);
  }, [open, invoice, checks, bankAccounts]);

  if (!open || !invoice || !summary) return null;

  const parsedAmount = amountRaw.trim()
    ? parseStrictNumericInput(amountRaw)
    : null;

  const selectedBankAccount =
    safeBankAccounts.find((a) => String(a.id) === bankAccountIdRaw) ?? null;

  // Prefer non-canceled/non-bounced checks at top for selection
  const selectableChecks = [...safeChecks].sort((a, b) => {
    const aInvalid = a.status === 'bounced' || a.status === 'canceled' ? 1 : 0;
    const bInvalid = b.status === 'bounced' || b.status === 'canceled' ? 1 : 0;
    if (aInvalid !== bInvalid) return aInvalid - bInvalid;
    return b.id - a.id;
  });

  const handleSelectCheck = (nextIdStr: string) => {
    setCheckIdRaw(nextIdStr);
    if (!nextIdStr) return;
    const selected = checksById.get(Number(nextIdStr));
    if (selected) {
      setAmountRaw(String(selected.amount));
      if (!referenceNumber.trim()) {
        setReferenceNumber(selected.sayadId || selected.checkNumber);
      }
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (parsedAmount === null) {
      setError('مبلغ پرداخت را به‌صورت عددی معتبر وارد کنید.');
      return;
    }

    if (
      method !== 'check' &&
      deductedFromCash &&
      safeBankAccounts.length > 0 &&
      !selectedBankAccount
    ) {
      setError('لطفاً حساب بانکی پرداخت‌کننده را انتخاب کنید.');
      return;
    }

    const validation = validateInvoicePaymentInput({
      dateJalali,
      amount: parsedAmount,
      method,
      checkId: method === 'check' && checkIdRaw ? Number(checkIdRaw) : null,
      bankAccountId:
        method !== 'check' && selectedBankAccount
          ? selectedBankAccount.id
          : null,
      bankAccountName:
        method !== 'check' && selectedBankAccount
          ? formatBankAccountLabel(selectedBankAccount)
          : '',
      referenceNumber,
      note,
      deductedFromCash: method === 'check' ? false : deductedFromCash,
    });

    if (!validation.valid || !validation.data) {
      setError(validation.error || 'اطلاعات پرداخت معتبر نیست.');
      return;
    }

    setSaving(true);
    const ok = await onSave(invoice.id, validation.data);
    setSaving(false);

    if (ok) {
      onClose();
    } else {
      setError('ثبت پرداخت مرحله‌ای انجام نشد.');
    }
  };

  const accountBalanceBefore = selectedBankAccount
    ? selectedBankAccount.balance
    : currentBalance;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-900/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="invoice-payment-modal-title"
    >
      <div className="my-6 w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 pb-4">
          <div className="min-w-0">
            <h2
              id="invoice-payment-modal-title"
              className="truncate text-base font-bold text-slate-900"
            >
              ثبت پرداخت برای «{invoice.title}»
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              {invoice.supplierName}
              {invoice.projectName ? ` · ${invoice.projectName}` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="بستن فرم ثبت پرداخت"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800">
              {error}
            </div>
          )}

          {/* Invoice Balance Overview */}
          <div className="grid grid-cols-3 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs tabular-nums">
            <div>
              <div className="text-slate-500">مبلغ کل</div>
              <div className="mt-0.5 font-bold text-slate-900">
                {formatCurrencyValue(invoice.totalAmount, currency)}
              </div>
            </div>
            <div>
              <div className="text-slate-500">پرداخت‌شده</div>
              <div className="mt-0.5 font-bold text-emerald-800">
                {formatCurrencyValue(summary.paidAmount, currency)}
              </div>
            </div>
            <div>
              <div className="text-slate-500">مانده فعلی</div>
              <div className="mt-0.5 font-extrabold text-rose-800">
                {formatCurrencyValue(summary.remainingBalance, currency)}
              </div>
            </div>
          </div>

          {/* Method selector */}
          <div>
            <span className="block text-xs font-semibold text-slate-700">
              روش پرداخت <span className="text-red-600">*</span>
            </span>
            <div className="mt-1.5 grid grid-cols-1 gap-2 sm:grid-cols-3">
              {PAYMENT_METHOD_OPTIONS.map((opt) => {
                const active = method === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setMethod(opt.value)}
                    className={`rounded-lg border px-2.5 py-2 text-[11px] font-semibold transition-colors ${
                      active
                        ? 'border-slate-900 bg-slate-900 text-white'
                        : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {method === 'check' && (
            <div className="rounded-lg border border-sky-200 bg-sky-50/70 p-3.5 space-y-2">
              <label
                htmlFor="pay-check-select"
                className="block text-xs font-semibold text-sky-950"
              >
                انتخاب چک از ماژول چک‌ها <span className="text-red-600">*</span>
              </label>
              <select
                id="pay-check-select"
                value={checkIdRaw}
                onChange={(e) => handleSelectCheck(e.target.value)}
                className="w-full rounded-lg border border-sky-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-sky-700 focus:outline-none"
              >
                <option value="">یک چک ثبت‌شده را انتخاب کنید...</option>
                {selectableChecks.map((c) => (
                  <option key={c.id} value={c.id}>
                    #{c.checkNumber} ({getCheckDirectionLabel(c.direction)}) ·{' '}
                    {c.partyName} · {formatCurrencyValue(c.amount, currency)} ·{' '}
                    {getCheckStatusLabel(c.status)} · سررسید{' '}
                    {formatJalaliDisplay(c.dueDateJalali)}
                  </option>
                ))}
              </select>
              {selectableChecks.length === 0 && (
                <p className="text-[11px] text-amber-800">
                  هنوز هیچ چکی در بخش مدیریت چک‌ها ثبت نشده است. ابتدا چک را در تب «مدیریت چک‌ها» ثبت کنید.
                </p>
              )}
              <p className="text-[11px] text-sky-900">
                پرداخت از طریق چک به‌صورت مستقیم از موجودی حساب کم نمی‌کند؛ موجودی حساب مرتبط فقط زمان «پاس شدن» چک به‌روزرسانی می‌شود تا محاسبه دوگانه رخ ندهد.
              </p>
            </div>
          )}

          {method !== 'check' && safeBankAccounts.length > 0 && (
            <div>
              <label
                htmlFor="pay-bank-account"
                className="block text-xs font-semibold text-slate-700"
              >
                حساب بانکی پرداخت‌کننده{' '}
                {deductedFromCash && <span className="text-red-600">*</span>}
              </label>
              <select
                id="pay-bank-account"
                value={bankAccountIdRaw}
                onChange={(e) => setBankAccountIdRaw(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-sky-700 focus:outline-none"
              >
                <option value="">انتخاب حساب بانکی...</option>
                {safeBankAccounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {formatBankAccountLabel(acc)} —{' '}
                    {formatCurrencyValue(acc.balance, currency)}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Amount & Date */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <div className="flex items-center justify-between">
                <label
                  htmlFor="pay-amount"
                  className="block text-xs font-semibold text-slate-700"
                >
                  مبلغ پرداخت ({currency}){' '}
                  <span className="text-red-600">*</span>
                </label>
                {summary.remainingBalance > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      setAmountRaw(String(summary.remainingBalance))
                    }
                    className="text-[11px] font-semibold text-sky-800 hover:underline"
                  >
                    تسویه کل باقیمانده
                  </button>
                )}
              </div>
              <input
                id="pay-amount"
                type="text"
                inputMode="decimal"
                value={amountRaw}
                onChange={(e) => setAmountRaw(normalizeDigits(e.target.value))}
                placeholder="مثال: 150000000"
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 tabular-nums focus:border-sky-700 focus:outline-none"
              />
              {parsedAmount !== null && parsedAmount > 0 && (
                <p className="mt-1 text-[11px] text-slate-500 tabular-nums">
                  {formatCurrencyValue(parsedAmount, currency)}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="pay-date"
                className="block text-xs font-semibold text-slate-700"
              >
                تاریخ پرداخت (شمسی) <span className="text-red-600">*</span>
              </label>
              <input
                id="pay-date"
                type="text"
                value={dateJalali}
                onChange={(e) => setDateJalali(normalizeDigits(e.target.value))}
                placeholder="1405/09/15"
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 tabular-nums focus:border-sky-700 focus:outline-none"
              />
            </div>
          </div>

          {/* Reference & Note */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="pay-ref"
                className="block text-xs font-semibold text-slate-700"
              >
                شماره پیگیری / فیش / رسید
              </label>
              <input
                id="pay-ref"
                type="text"
                value={referenceNumber}
                onChange={(e) =>
                  setReferenceNumber(normalizeDigits(e.target.value))
                }
                placeholder="کد رهگیری شبا یا شماره رسید"
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 tabular-nums focus:border-sky-700 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="pay-note"
                className="block text-xs font-semibold text-slate-700"
              >
                توضیحات مرحله پرداخت
              </label>
              <input
                id="pay-note"
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="مثال: پیش‌پرداخت، قسط دوم..."
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-sky-700 focus:outline-none"
              />
            </div>
          </div>

          {method !== 'check' && (
            <label className="flex items-start gap-2.5 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={deductedFromCash}
                onChange={(e) => setDeductedFromCash(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-slate-900 focus:ring-slate-900"
              />
              <div>
                <div className="font-semibold">
                  {selectedBankAccount
                    ? `کسر خودکار این مبلغ از حساب «${selectedBankAccount.title}»`
                    : 'کسر خودکار این مبلغ از موجودی نقدی خزانه'}
                </div>
                <div className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
                  {selectedBankAccount
                    ? `موجودی فعلی این حساب: ${formatCurrencyValue(accountBalanceBefore, currency)}`
                    : `موجودی فعلی: ${formatCurrencyValue(currentBalance, currency)}`}
                  {deductedFromCash && parsedAmount !== null && parsedAmount > 0
                    ? ` ← پس از ثبت: ${formatCurrencyValue(
                        accountBalanceBefore - parsedAmount,
                        currency
                      )}`
                    : ''}
                </div>
              </div>
            </label>
          )}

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
              {saving ? 'در حال ثبت...' : 'ثبت پرداخت'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
