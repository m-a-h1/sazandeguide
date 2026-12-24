'use client';

import React, { useEffect, useState } from 'react';
import { Wallet, X } from 'lucide-react';
import type { BankAccount, ProjectCurrency } from '../types/app';
import { formatBankAccountLabel } from '../utils/counterparties';
import { formatCurrencyValue, parseStrictNumericInput } from '../utils/pricing';
import { PriceNumberInput } from './PriceNumberInput';

interface TreasuryCashBalanceModalProps {
  open: boolean;
  currentBalance: number;
  bankAccounts?: BankAccount[];
  initialAccountId?: number | null;
  currency: ProjectCurrency;
  onClose: () => void;
  onSave: (
    mode: 'set' | 'adjust',
    amount: number,
    bankAccountId?: number | null
  ) => Promise<boolean>;
}

export function TreasuryCashBalanceModal({
  open,
  currentBalance,
  bankAccounts = [],
  initialAccountId = null,
  currency,
  onClose,
  onSave,
}: TreasuryCashBalanceModalProps) {
  const safeBankAccounts = Array.isArray(bankAccounts) ? bankAccounts : [];
  const [selectedAccountIdRaw, setSelectedAccountIdRaw] = useState('');
  const [mode, setMode] = useState<'set' | 'adjust'>('set');
  const [adjustSign, setAdjustSign] = useState<1 | -1>(1);
  const [amountRaw, setAmountRaw] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setMode('set');
    setAdjustSign(1);
    setError(null);

    if (safeBankAccounts.length > 0) {
      const target =
        (initialAccountId &&
          safeBankAccounts.find((a) => a.id === initialAccountId)) ||
        safeBankAccounts[0];
      setSelectedAccountIdRaw(String(target.id));
      setAmountRaw(target.balance !== 0 ? String(target.balance) : '0');
    } else {
      setSelectedAccountIdRaw('');
      setAmountRaw(currentBalance !== 0 ? String(currentBalance) : '');
    }
  }, [open, currentBalance, bankAccounts, initialAccountId]);

  if (!open) return null;

  const selectedAccount =
    safeBankAccounts.find((a) => String(a.id) === selectedAccountIdRaw) ?? null;
  const activeBalance = selectedAccount ? selectedAccount.balance : currentBalance;

  const parsed = amountRaw.trim() ? parseStrictNumericInput(amountRaw) : null;
  const previewAccountBalance =
    parsed !== null
      ? mode === 'set'
        ? parsed
        : activeBalance + adjustSign * parsed
      : activeBalance;
  const previewTotalBalance = selectedAccount
    ? currentBalance - selectedAccount.balance + previewAccountBalance
    : previewAccountBalance;

  const handleAccountChange = (nextIdStr: string) => {
    setSelectedAccountIdRaw(nextIdStr);
    const acc = safeBankAccounts.find((a) => String(a.id) === nextIdStr);
    if (acc && mode === 'set') {
      setAmountRaw(String(acc.balance));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (safeBankAccounts.length > 0 && !selectedAccount) {
      setError('لطفاً حساب بانکی مورد نظر را انتخاب کنید.');
      return;
    }

    if (parsed === null || !Number.isFinite(parsed)) {
      setError('لطفاً یک مبلغ عددی معتبر وارد کنید.');
      return;
    }

    if (mode === 'adjust' && parsed <= 0) {
      setError('مبلغ واریز یا برداشت در حالت تعدیل باید بزرگ‌تر از صفر باشد.');
      return;
    }

    const finalAmount = mode === 'set' ? parsed : adjustSign * parsed;
    setSaving(true);
    const ok = await onSave(
      mode,
      finalAmount,
      selectedAccount ? selectedAccount.id : null
    );
    setSaving(false);

    if (ok) {
      onClose();
    } else {
      setError('به‌روزرسانی موجودی نقدی انجام نشد.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overflow-hidden bg-slate-900/50 p-2.5 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cash-balance-modal-title"
    >
      <div className="flex max-h-[calc(100dvh-1.25rem)] sm:max-h-[calc(100dvh-2rem)] w-full max-w-md flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-200 px-4 py-3.5 sm:px-6 sm:py-4">
          <div className="flex min-w-0 items-center gap-2">
            <Wallet className="h-5 w-5 shrink-0 text-slate-700" />
            <h2
              id="cash-balance-modal-title"
              className="text-base font-bold text-slate-900"
            >
              تنظیم و تعدیل موجودی حساب
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="بستن فرم موجودی نقدی"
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

          {safeBankAccounts.length > 0 && (
            <div>
              <label
                htmlFor="cash-bank-account-select"
                className="block text-xs font-semibold text-slate-700"
              >
                انتخاب حساب بانکی <span className="text-red-600">*</span>
              </label>
              <select
                id="cash-bank-account-select"
                value={selectedAccountIdRaw}
                onChange={(e) => handleAccountChange(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-sky-700 focus:outline-none"
              >
                {safeBankAccounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {formatBankAccountLabel(acc)} —{' '}
                    {formatCurrencyValue(acc.balance, currency)}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-xs space-y-1">
            <div className="text-slate-500">
              {selectedAccount
                ? `موجودی فعلی «${selectedAccount.title}»`
                : 'موجودی فعلی ثبت‌شده در خزانه'}
            </div>
            <div className="text-base font-extrabold text-slate-900 tabular-nums">
              {formatCurrencyValue(activeBalance, currency)}
            </div>
            {selectedAccount && (
              <div className="text-[11px] text-slate-500 tabular-nums">
                مجموع کل حساب‌ها: {formatCurrencyValue(currentBalance, currency)}
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                setMode('set');
                setAmountRaw(String(activeBalance));
              }}
              className={`rounded-lg border px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                mode === 'set'
                  ? 'border-slate-900 bg-slate-900 text-white'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              تنظیم مستقیم موجودی
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('adjust');
                setAmountRaw('');
              }}
              className={`rounded-lg border px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                mode === 'adjust'
                  ? 'border-slate-900 bg-slate-900 text-white'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              افزایش / کاهش نقدی
            </button>
          </div>

          {mode === 'adjust' && (
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setAdjustSign(1)}
                className={`rounded-lg border px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                  adjustSign === 1
                    ? 'border-emerald-700 bg-emerald-50 text-emerald-900'
                    : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                + واریز / تزریق سرمایه
              </button>
              <button
                type="button"
                onClick={() => setAdjustSign(-1)}
                className={`rounded-lg border px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                  adjustSign === -1
                    ? 'border-red-700 bg-red-50 text-red-900'
                    : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                − برداشت / هزینه متفرقه
              </button>
            </div>
          )}

          <div>
            <label
              htmlFor="cash-amount-input"
              className="block text-sm font-medium text-slate-700"
            >
              {mode === 'set'
                ? 'مبلغ موجودی جدید'
                : adjustSign === 1
                  ? 'مبلغ واریز به حساب'
                  : 'مبلغ برداشت از حساب'}{' '}
              ({currency})
            </label>
            <PriceNumberInput
              id="cash-amount-input"
              allowDecimal
              allowNegative
              value={amountRaw}
              onChange={setAmountRaw}
              currency={currency}
              placeholder="500000000"
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-sky-700 focus:outline-none focus:ring-2 focus:ring-sky-700/20"
            />
          </div>

          <div className="rounded-lg border border-sky-200 bg-sky-50/70 px-4 py-2.5 text-xs space-y-1 tabular-nums">
            <div className="flex items-center justify-between">
              <span className="font-medium text-sky-900">
                {selectedAccount ? 'موجودی جدید این حساب:' : 'موجودی پس از ثبت:'}
              </span>
              <span className="text-sm font-extrabold text-sky-950">
                {formatCurrencyValue(previewAccountBalance, currency)}
              </span>
            </div>
            {selectedAccount && (
              <div className="flex items-center justify-between text-[11px] text-sky-900">
                <span>مجموع کل موجودی خزانه:</span>
                <span className="font-bold">
                  {formatCurrencyValue(previewTotalBalance, currency)}
                </span>
              </div>
            )}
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
              {saving ? 'در حال ذخیره...' : 'ثبت موجودی'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
