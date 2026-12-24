'use client';

import React, { useEffect, useState } from 'react';
import { CheckCircle2, Eye, EyeOff, KeyRound, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { validatePasswordChangeInput } from '../utils/rbac';

interface ChangePasswordModalProps {
  open: boolean;
  username?: string;
  displayName?: string;
  onClose: () => void;
}

export function ChangePasswordModal({
  open,
  username,
  displayName,
  onClose,
}: ChangePasswordModalProps) {
  const { getAuthHeaders } = useAuth();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setShowCurrent(false);
    setShowNew(false);
    setShowConfirm(false);
    setSaving(false);
    setError(null);
    setSuccessMessage(null);
  }, [open]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMessage(null);

    const validated = validatePasswordChangeInput({
      currentPassword,
      newPassword,
      confirmPassword,
    });
    if (!validated.valid || !validated.data) {
      setError(validated.error ?? 'اطلاعات واردشده معتبر نیست.');
      return;
    }

    setSaving(true);
    try {
      const res = await fetch('/api/auth/change-password', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...getAuthHeaders(),
        },
        body: JSON.stringify({
          currentPassword: validated.data.currentPassword,
          newPassword: validated.data.newPassword,
          confirmPassword,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        setError(data?.error || 'تغییر رمز عبور انجام نشد.');
        return;
      }

      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setSuccessMessage(
        data?.message || 'رمز عبور مدیر مجموعه با موفقیت تغییر یافت.'
      );
    } catch {
      setError('خطا در برقراری ارتباط با سرور.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overflow-hidden bg-slate-900/50 p-2.5 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="change-password-modal-title"
    >
      <div className="flex max-h-[calc(100dvh-1.25rem)] sm:max-h-[calc(100dvh-2rem)] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl">
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-200 px-4 py-3.5 sm:px-5 sm:py-4">
          <div className="flex min-w-0 items-center gap-2.5">
            <KeyRound className="h-5 w-5 shrink-0 text-slate-700" />
            <div className="min-w-0">
              <h2
                id="change-password-modal-title"
                className="text-sm font-bold text-slate-900"
              >
                تغییر رمز عبور مدیر مجموعه
              </h2>
              {(displayName || username) && (
                <p className="mt-0.5 text-[11px] text-slate-500">
                  {displayName} {username ? `(${username})` : ''}
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="بستن پنجره تغییر رمز عبور"
            className="shrink-0 rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 min-h-0 overflow-y-auto overscroll-contain space-y-4 p-4 sm:p-5">
          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-800">
              {error}
            </div>
          )}

          {successMessage && (
            <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-semibold text-emerald-900">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" />
              <span>{successMessage}</span>
            </div>
          )}

          <div>
            <label
              htmlFor="admin-current-password"
              className="block text-xs font-semibold text-slate-700"
            >
              رمز عبور فعلی
            </label>
            <div className="relative mt-1.5">
              <input
                id="admin-current-password"
                type={showCurrent ? 'text' : 'password'}
                autoComplete="current-password"
                dir="ltr"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                disabled={saving}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 pl-9 text-sm text-slate-900 focus:border-sky-700 focus:outline-none disabled:bg-slate-50"
                placeholder="رمز عبور فعلی را وارد کنید"
              />
              <button
                type="button"
                onClick={() => setShowCurrent((v) => !v)}
                aria-label={showCurrent ? 'مخفی کردن رمز فعلی' : 'نمایش رمز فعلی'}
                className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
              >
                {showCurrent ? (
                  <EyeOff className="h-4 w-4" />
                ) : (
                  <Eye className="h-4 w-4" />
                )}
              </button>
            </div>
          </div>

          <div>
            <label
              htmlFor="admin-new-password"
              className="block text-xs font-semibold text-slate-700"
            >
              رمز عبور جدید
            </label>
            <div className="relative mt-1.5">
              <input
                id="admin-new-password"
                type={showNew ? 'text' : 'password'}
                autoComplete="new-password"
                dir="ltr"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                disabled={saving}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 pl-9 text-sm text-slate-900 focus:border-sky-700 focus:outline-none disabled:bg-slate-50"
                placeholder="حداقل ۶ کاراکتر"
              />
              <button
                type="button"
                onClick={() => setShowNew((v) => !v)}
                aria-label={showNew ? 'مخفی کردن رمز جدید' : 'نمایش رمز جدید'}
                className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
              >
                {showNew ? (
                  <EyeOff className="h-4 w-4" />
                ) : (
                  <Eye className="h-4 w-4" />
                )}
              </button>
            </div>
          </div>

          <div>
            <label
              htmlFor="admin-confirm-password"
              className="block text-xs font-semibold text-slate-700"
            >
              تکرار رمز عبور جدید
            </label>
            <div className="relative mt-1.5">
              <input
                id="admin-confirm-password"
                type={showConfirm ? 'text' : 'password'}
                autoComplete="new-password"
                dir="ltr"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                disabled={saving}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 pl-9 text-sm text-slate-900 focus:border-sky-700 focus:outline-none disabled:bg-slate-50"
                placeholder="رمز عبور جدید را دوباره وارد کنید"
              />
              <button
                type="button"
                onClick={() => setShowConfirm((v) => !v)}
                aria-label={showConfirm ? 'مخفی کردن تکرار رمز' : 'نمایش تکرار رمز'}
                className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
              >
                {showConfirm ? (
                  <EyeOff className="h-4 w-4" />
                ) : (
                  <Eye className="h-4 w-4" />
                )}
              </button>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              {successMessage ? 'بستن' : 'انصراف'}
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
            >
              {saving ? 'در حال ذخیره...' : 'ذخیره رمز جدید'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
