'use client';

import React, { useEffect, useState } from 'react';
import { Landmark, X } from 'lucide-react';
import type { BankAccountFormPayload } from '../context/WorkspaceContext';
import type { BankAccount, ProjectCurrency } from '../types/app';
import { validateBankAccountInput } from '../utils/counterparties';
import { normalizeDigits } from '../utils/jalali';
import { formatCurrencyValue, parseStrictNumericInput } from '../utils/pricing';

interface BankAccountFormModalProps {
  open: boolean;
  currency: ProjectCurrency;
  initialAccount?: BankAccount | null;
  onClose: () => void;
  onSave: (payload: BankAccountFormPayload) => Promise<boolean>;
}

export function BankAccountFormModal({
  open,
  currency,
  initialAccount,
  onClose,
  onSave,
}: BankAccountFormModalProps) {
  const [title, setTitle] = useState('');
  const [bankName, setBankName] = useState('');
  const [branch, setBranch] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [cardNumber, setCardNumber] = useState('');
  const [sheba, setSheba] = useState('');
  const [balanceRaw, setBalanceRaw] = useState('');
  const [description, setDescription] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (initialAccount) {
      setTitle(initialAccount.title);
      setBankName(initialAccount.bankName);
      setBranch(initialAccount.branch);
      setAccountNumber(initialAccount.accountNumber);
      setCardNumber(initialAccount.cardNumber);
      setSheba(initialAccount.sheba);
      setBalanceRaw(String(initialAccount.balance));
      setDescription(initialAccount.description);
    } else {
      setTitle('');
      setBankName('');
      setBranch('');
      setAccountNumber('');
      setCardNumber('');
      setSheba('');
      setBalanceRaw('0');
      setDescription('');
    }
  }, [open, initialAccount]);

  if (!open) return null;

  const parsedBalance = balanceRaw.trim()
    ? parseStrictNumericInput(balanceRaw)
    : null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (parsedBalance === null || !Number.isFinite(parsedBalance)) {
      setError('موجودی فعلی حساب را به‌صورت عددی معتبر وارد کنید.');
      return;
    }

    const validation = validateBankAccountInput({
      title,
      bankName,
      branch,
      accountNumber,
      cardNumber,
      sheba,
      balance: parsedBalance,
      description,
    });

    if (!validation.valid || !validation.data) {
      setError(validation.error || 'اطلاعات حساب بانکی معتبر نیست.');
      return;
    }

    setSaving(true);
    const ok = await onSave(validation.data);
    setSaving(false);

    if (ok) {
      onClose();
    } else {
      setError('ذخیرهٔ حساب بانکی انجام نشد.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-900/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="bank-account-modal-title"
    >
      <div className="my-6 w-full max-w-xl rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 pb-4">
          <div className="flex items-center gap-2">
            <Landmark className="h-5 w-5 text-slate-700" />
            <div>
              <h2
                id="bank-account-modal-title"
                className="text-base font-bold text-slate-900"
              >
                {initialAccount ? 'ویرایش حساب بانکی' : 'تعریف حساب بانکی جدید'}
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                مجموع موجودی همهٔ حساب‌های بانکی، موجودی کل خزانه را تشکیل می‌دهد.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="بستن فرم حساب بانکی"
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

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="bank-acc-title"
                className="block text-xs font-semibold text-slate-700"
              >
                عنوان حساب <span className="text-red-600">*</span>
              </label>
              <input
                id="bank-acc-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="مثال: حساب جاری اصلی، صندوق تنخواه"
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-sky-700 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="bank-acc-bank"
                className="block text-xs font-semibold text-slate-700"
              >
                نام بانک <span className="text-red-600">*</span>
              </label>
              <input
                id="bank-acc-bank"
                type="text"
                value={bankName}
                onChange={(e) => setBankName(e.target.value)}
                placeholder="مثال: بانک ملت، بانک سامان"
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-sky-700 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="bank-acc-balance"
                className="block text-xs font-semibold text-slate-700"
              >
                موجودی فعلی ({currency}){' '}
                <span className="text-red-600">*</span>
              </label>
              <input
                id="bank-acc-balance"
                type="text"
                inputMode="decimal"
                value={balanceRaw}
                onChange={(e) => setBalanceRaw(normalizeDigits(e.target.value))}
                placeholder="مثال: 500000000"
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 tabular-nums focus:border-sky-700 focus:outline-none"
              />
              {parsedBalance !== null && (
                <p className="mt-1 text-[11px] text-slate-500 tabular-nums">
                  {formatCurrencyValue(parsedBalance, currency)}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="bank-acc-branch"
                className="block text-xs font-semibold text-slate-700"
              >
                نام / کد شعبه
              </label>
              <input
                id="bank-acc-branch"
                type="text"
                value={branch}
                onChange={(e) => setBranch(e.target.value)}
                placeholder="اختیاری (مثال: شعبه ونک)"
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-sky-700 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label
                htmlFor="bank-acc-number"
                className="block text-xs font-semibold text-slate-700"
              >
                شماره حساب
              </label>
              <input
                id="bank-acc-number"
                type="text"
                value={accountNumber}
                onChange={(e) =>
                  setAccountNumber(normalizeDigits(e.target.value))
                }
                placeholder="اختیاری"
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 tabular-nums focus:border-sky-700 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="bank-acc-card"
                className="block text-xs font-semibold text-slate-700"
              >
                شماره کارت (۱۶ رقم)
              </label>
              <input
                id="bank-acc-card"
                type="text"
                value={cardNumber}
                onChange={(e) => setCardNumber(normalizeDigits(e.target.value))}
                placeholder="اختیاری"
                maxLength={19}
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 tabular-nums focus:border-sky-700 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="bank-acc-sheba"
                className="block text-xs font-semibold text-slate-700"
              >
                شماره شبا
              </label>
              <input
                id="bank-acc-sheba"
                type="text"
                value={sheba}
                onChange={(e) => setSheba(normalizeDigits(e.target.value))}
                placeholder="IR..."
                maxLength={30}
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 tabular-nums focus:border-sky-700 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="bank-acc-desc"
              className="block text-xs font-semibold text-slate-700"
            >
              توضیحات
            </label>
            <textarea
              id="bank-acc-desc"
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="صاحب حساب، کاربرد این حساب یا یادداشت تکمیلی..."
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
                : initialAccount
                  ? 'ذخیره تغییرات حساب'
                  : 'ثبت حساب بانکی'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
