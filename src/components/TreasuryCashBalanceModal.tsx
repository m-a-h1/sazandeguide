'use client';

import React, { useEffect, useState } from 'react';
import { Wallet, X } from 'lucide-react';
import type { ProjectCurrency } from '../types/app';
import { normalizeDigits } from '../utils/jalali';
import { formatCurrencyValue, parseStrictNumericInput } from '../utils/pricing';

interface TreasuryCashBalanceModalProps {
  open: boolean;
  currentBalance: number;
  currency: ProjectCurrency;
  onClose: () => void;
  onSave: (mode: 'set' | 'adjust', amount: number) => Promise<boolean>;
}

export function TreasuryCashBalanceModal({
  open,
  currentBalance,
  currency,
  onClose,
  onSave,
}: TreasuryCashBalanceModalProps) {
  const [mode, setMode] = useState<'set' | 'adjust'>('set');
  const [adjustSign, setAdjustSign] = useState<1 | -1>(1);
  const [amountRaw, setAmountRaw] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setMode('set');
    setAdjustSign(1);
    setAmountRaw(currentBalance !== 0 ? String(currentBalance) : '');
    setError(null);
  }, [open, currentBalance]);

  if (!open) return null;

  const parsed = amountRaw.trim() ? parseStrictNumericInput(amountRaw) : null;
  const previewBalance =
    parsed !== null
      ? mode === 'set'
        ? parsed
        : currentBalance + adjustSign * parsed
      : currentBalance;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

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
    const ok = await onSave(mode, finalAmount);
    setSaving(false);

    if (ok) {
      onClose();
    } else {
      setError('به‌روزرسانی موجودی نقدی انجام نشد.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-900/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cash-balance-modal-title"
    >
      <div className="my-6 w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 pb-4">
          <div className="flex items-center gap-2">
            <Wallet className="h-5 w-5 text-slate-700" />
            <h2
              id="cash-balance-modal-title"
              className="text-base font-bold text-slate-900"
            >
              تنظیم و تعدیل موجودی نقدی سازنده
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="بستن فرم موجودی نقدی"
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

          <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-xs">
            <div className="text-slate-500">موجودی فعلی ثبت‌شده در خزانه</div>
            <div className="mt-1 text-base font-extrabold text-slate-900 tabular-nums">
              {formatCurrencyValue(currentBalance, currency)}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                setMode('set');
                setAmountRaw(String(currentBalance));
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
                  ? 'مبلغ واریز به صندوق'
                  : 'مبلغ برداشت از صندوق'}{' '}
              ({currency})
            </label>
            <input
              id="cash-amount-input"
              type="text"
              inputMode="decimal"
              value={amountRaw}
              onChange={(e) => setAmountRaw(normalizeDigits(e.target.value))}
              placeholder="مثال: ۵۰۰۰۰۰۰۰۰"
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 tabular-nums focus:border-sky-700 focus:outline-none focus:ring-2 focus:ring-sky-700/20"
            />
          </div>

          <div className="flex items-center justify-between rounded-lg border border-sky-200 bg-sky-50/70 px-4 py-2.5 text-xs tabular-nums">
            <span className="font-medium text-sky-900">موجودی پس از ثبت:</span>
            <span className="text-sm font-extrabold text-sky-950">
              {formatCurrencyValue(previewBalance, currency)}
            </span>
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
              {saving ? 'در حال ذخیره...' : 'ثبت موجودی نقدی'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
