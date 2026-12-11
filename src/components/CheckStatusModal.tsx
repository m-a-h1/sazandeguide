'use client';

import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import type { CheckFormPayload } from '../context/WorkspaceContext';
import type { CheckStatus, ProjectCurrency, TreasuryCheck } from '../types/app';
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
  currency,
  onClose,
  onSave,
}: CheckStatusModalProps) {
  const [status, setStatus] = useState<CheckStatus>('pending');
  const [settlementDateJalali, setSettlementDateJalali] = useState('');
  const [transferredTo, setTransferredTo] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open || !check) return;
    setStatus(check.status);
    setSettlementDateJalali(check.settlementDateJalali || getTodayJalali());
    setTransferredTo(check.transferredTo || '');
    setError(null);
  }, [open, check]);

  if (!open || !check) return null;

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
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-900/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="check-status-modal-title"
    >
      <div className="my-6 w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 pb-4">
          <div>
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

          <div className="text-xs text-slate-600 tabular-nums">
            <span>بانک: {check.bankName}</span>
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
                <span>تأثیر بر موجودی نقدی:</span>
                <span className="font-bold">
                  {cashDelta > 0 ? '+' : '−'}
                  {formatCurrencyValue(Math.abs(cashDelta), currency)}
                </span>
              </div>
              <div className="flex items-center justify-between text-sky-950 font-extrabold">
                <span>موجودی نقدی پس از ثبت:</span>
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
