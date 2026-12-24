'use client';

import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import type { CheckFormPayload } from '../context/WorkspaceContext';
import type {
  BankAccount,
  CheckStatus,
  ProjectCurrency,
  TreasuryCheck,
} from '../types/app';
import { formatBankAccountLabel } from '../utils/counterparties';
import {
  formatJalaliDisplay,
  getTodayJalali,
  normalizeDigits,
  parseJalaliDate,
} from '../utils/jalali';
import { formatCurrencyValue } from '../utils/pricing';
import {
  CHECK_STATUS_OPTIONS,
  computeCheckCashBalanceDelta,
  getCheckDirectionLabel,
} from '../utils/treasury';

interface CheckStatusModalProps {
  open: boolean;
  check: TreasuryCheck | null;
  currentBalance: number;
  bankAccounts?: BankAccount[];
  currency: ProjectCurrency;
  onClose: () => void;
  onSave: (
    checkId: number,
    updates: Partial<CheckFormPayload>
  ) => Promise<boolean>;
}

export function CheckStatusModal({
  open,
  check,
  currentBalance,
  bankAccounts = [],
  currency,
  onClose,
  onSave,
}: CheckStatusModalProps) {
  const safeBankAccounts = Array.isArray(bankAccounts) ? bankAccounts : [];
  const [status, setStatus] = useState<CheckStatus>('pending');
  const [bankAccountIdRaw, setBankAccountIdRaw] = useState('');
  const [settlementDateJalali, setSettlementDateJalali] = useState('');
  const [transferredTo, setTransferredTo] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open || !check) return;
    setStatus(check.status);
    setBankAccountIdRaw(
      check.bankAccountId
        ? String(check.bankAccountId)
        : safeBankAccounts[0]
          ? String(safeBankAccounts[0].id)
          : ''
    );
    setSettlementDateJalali(check.settlementDateJalali || getTodayJalali());
    setTransferredTo(check.transferredTo || '');
    setError(null);
  }, [open, check, bankAccounts]);

  if (!open || !check) return null;

  const selectedAccount =
    safeBankAccounts.find((a) => String(a.id) === bankAccountIdRaw) ?? null;

  const cashDelta = computeCheckCashBalanceDelta(
    {
      direction: check.direction,
      status: check.status,
      amount: check.amount,
    },
    {
      direction: check.direction,
      status,
      amount: check.amount,
    }
  );
  const nextBalance = currentBalance + cashDelta;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    let normalizedSettlement = '';
    if (status === 'cleared') {
      if (safeBankAccounts.length > 0 && !selectedAccount) {
        setError('برای ثبت وضعیت «پاس شده»، انتخاب حساب بانکی الزامی است.');
        return;
      }
      const parsed = parseJalaliDate(settlementDateJalali);
      if (!parsed.valid || !parsed.normalized) {
        setError(parsed.error || 'تاریخ وصول چک نامعتبر است.');
        return;
      }
      normalizedSettlement = parsed.normalized;
    }

    setSaving(true);
    const ok = await onSave(check.id, {
      status,
      settlementDateJalali: normalizedSettlement,
      transferredTo: status === 'transferred' ? transferredTo.trim() : '',
      ...(status === 'cleared' && selectedAccount
        ? {
            bankAccountId: selectedAccount.id,
            bankAccountName: formatBankAccountLabel(selectedAccount),
          }
        : {}),
    });
    setSaving(false);

    if (ok) {
      onClose();
    } else {
      setError('تغییر وضعیت چک انجام نشد.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overflow-hidden bg-slate-900/50 p-2.5 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="check-status-modal-title"
    >
      <div className="flex max-h-[calc(100dvh-1.25rem)] sm:max-h-[calc(100dvh-2rem)] w-full max-w-md flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-200 px-4 py-3.5 sm:px-6 sm:py-4">
          <div className="min-w-0">
            <h2
              id="check-status-modal-title"
              className="text-base font-bold text-slate-900"
            >
              تغییر وضعیت چک #{check.checkNumber}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
              {getCheckDirectionLabel(check.direction)} · {check.partyName} ·{' '}
              {formatCurrencyValue(check.amount, currency)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="بستن پنجره تغییر وضعیت چک"
            className="shrink-0 rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 min-h-0 overflow-y-auto overscroll-contain space-y-4 p-4 sm:p-6">
          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800">
              {error}
            </div>
          )}

          <div className="text-xs text-slate-600 tabular-nums">
            <span>حساب / بانک: {check.bankAccountName || check.bankName || 'ثبت‌نشده'}</span>
            <span className="mx-2 text-slate-300">·</span>
            <span>سررسید: {formatJalaliDisplay(check.dueDateJalali)}</span>
          </div>

          <div className="space-y-2">
            <span className="block text-xs font-semibold text-slate-700">
              وضعیت جدید چک:
            </span>
            <div className="grid grid-cols-1 gap-1.5">
              {CHECK_STATUS_OPTIONS.map((opt) => {
                const active = status === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setStatus(opt.value)}
                    className={`flex items-center justify-between rounded-lg border px-3.5 py-2.5 text-xs font-semibold transition-colors ${
                      active
                        ? 'border-slate-900 bg-slate-900 text-white'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {status === 'cleared' && (
            <div className="space-y-3">
              {safeBankAccounts.length > 0 && (
                <div>
                  <label
                    htmlFor="quick-bank-account"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    حساب بانکی مرتبط با پاس شدن چک{' '}
                    <span className="text-red-600">*</span>
                  </label>
                  <select
                    id="quick-bank-account"
                    value={bankAccountIdRaw}
                    onChange={(e) => setBankAccountIdRaw(e.target.value)}
                    className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-sky-700 focus:outline-none"
                  >
                    <option value="">حساب بانکی را انتخاب کنید...</option>
                    {safeBankAccounts.map((acc) => (
                      <option key={acc.id} value={acc.id}>
                        {formatBankAccountLabel(acc)} —{' '}
                        {formatCurrencyValue(acc.balance, currency)}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label
                  htmlFor="quick-settlement-date"
                  className="block text-xs font-semibold text-slate-700"
                >
                  تاریخ وصول / پاس شدن (شمسی){' '}
                  <span className="text-red-600">*</span>
                </label>
                <input
                  id="quick-settlement-date"
                  type="text"
                  value={settlementDateJalali}
                  onChange={(e) =>
                    setSettlementDateJalali(normalizeDigits(e.target.value))
                  }
                  placeholder="1405/09/15"
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 tabular-nums focus:border-sky-700 focus:outline-none"
                />
              </div>
            </div>
          )}

          {status === 'transferred' && (
            <div>
              <label
                htmlFor="quick-transferred-to"
                className="block text-xs font-semibold text-slate-700"
              >
                نام دریافت‌کننده انتقال (پشت‌نویسی به):
              </label>
              <input
                id="quick-transferred-to"
                type="text"
                value={transferredTo}
                onChange={(e) => setTransferredTo(e.target.value)}
                placeholder="نام تأمین‌کننده یا شخص"
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-sky-700 focus:outline-none"
              />
            </div>
          )}

          {cashDelta !== 0 && (
            <div className="rounded-lg border border-sky-200 bg-sky-50/70 p-3 text-xs space-y-1 tabular-nums">
              <div className="flex items-center justify-between text-sky-900">
                <span>تأثیر بر موجودی:</span>
                <span className="font-bold">
                  {cashDelta > 0 ? '+' : '−'}
                  {formatCurrencyValue(Math.abs(cashDelta), currency)}
                </span>
              </div>
              {selectedAccount && (
                <div className="flex items-center justify-between text-sky-900">
                  <span>موجودی جدید «{selectedAccount.title}»:</span>
                  <span className="font-bold">
                    {formatCurrencyValue(
                      selectedAccount.balance + cashDelta,
                      currency
                    )}
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between text-sky-950 font-extrabold">
                <span>موجودی کل خزانه پس از ثبت:</span>
                <span>{formatCurrencyValue(nextBalance, currency)}</span>
              </div>
            </div>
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
              {saving ? 'در حال ثبت...' : 'ذخیره وضعیت'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
