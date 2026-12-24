'use client';

import React, { useEffect, useState } from 'react';
import { Check, Shield, X } from 'lucide-react';
import type { TeamRoleFormPayload } from '../context/WorkspaceContext';
import type { AppSection, TeamRole } from '../types/app';
import {
  ASSIGNABLE_SECTION_IDS,
  ASSIGNABLE_SECTIONS,
  ROLE_PRESET_TEMPLATES,
  sanitizeAllowedSections,
  validateRoleInput,
} from '../utils/rbac';

interface TeamRoleModalProps {
  open: boolean;
  initialRole: TeamRole | null;
  initialPreset?: {
    name: string;
    description: string;
    allowedSections: AppSection[];
  } | null;
  onClose: () => void;
  onSave: (payload: TeamRoleFormPayload) => Promise<boolean>;
}

export function TeamRoleModal({
  open,
  initialRole,
  initialPreset,
  onClose,
  onSave,
}: TeamRoleModalProps) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [allowedSections, setAllowedSections] = useState<AppSection[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (initialRole) {
      setName(initialRole.name);
      setDescription(initialRole.description ?? '');
      setAllowedSections(
        sanitizeAllowedSections(initialRole.allowedSections, {
          allowAdminSections: false,
        })
      );
    } else if (initialPreset) {
      setName(initialPreset.name);
      setDescription(initialPreset.description);
      setAllowedSections(
        sanitizeAllowedSections(initialPreset.allowedSections, {
          allowAdminSections: false,
        })
      );
    } else {
      setName('');
      setDescription('');
      setAllowedSections(['dashboard']);
    }
    setError(null);
    setSaving(false);
  }, [open, initialRole, initialPreset]);

  if (!open) return null;

  const toggleSection = (sectionId: AppSection) => {
    setAllowedSections((prev) =>
      prev.includes(sectionId)
        ? prev.filter((id) => id !== sectionId)
        : sanitizeAllowedSections([...prev, sectionId], {
            allowAdminSections: false,
          })
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const validated = validateRoleInput({
      name,
      description,
      allowedSections,
    });
    if (!validated.valid || !validated.data) {
      setError(validated.error ?? 'اطلاعات نقش شغلی معتبر نیست.');
      return;
    }

    setSaving(true);
    const ok = await onSave(validated.data);
    setSaving(false);
    if (ok) {
      onClose();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overflow-hidden bg-slate-900/50 p-2.5 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="team-role-modal-title"
    >
      <div className="flex max-h-[calc(100dvh-1.25rem)] sm:max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl">
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-200 px-4 py-3.5 sm:px-6 sm:py-4">
          <div className="flex min-w-0 items-center gap-2.5">
            <Shield className="h-5 w-5 shrink-0 text-slate-700" />
            <h2
              id="team-role-modal-title"
              className="text-base font-bold text-slate-900"
            >
              {initialRole ? 'ویرایش نقش شغلی' : 'ایجاد نقش شغلی جدید'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="بستن پنجره"
            className="shrink-0 rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 min-h-0 overflow-y-auto overscroll-contain space-y-5 p-4 sm:p-6">
          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-900">
              {error}
            </div>
          )}

          {!initialRole && (
            <div>
              <div className="text-xs font-semibold text-slate-600">
                الگوهای آماده (پرکردن سریع):
              </div>
              <div className="mt-2 flex flex-wrap gap-2">
                {ROLE_PRESET_TEMPLATES.map((preset) => (
                  <button
                    key={preset.name}
                    type="button"
                    onClick={() => {
                      setName(preset.name);
                      setDescription(preset.description);
                      setAllowedSections([...preset.allowedSections]);
                    }}
                    className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:border-slate-300 hover:bg-slate-100 whitespace-nowrap"
                  >
                    {preset.name}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="role-name-input"
                className="block text-xs font-semibold text-slate-700"
              >
                نام نقش شغلی <span className="text-red-600">*</span>
              </label>
              <input
                id="role-name-input"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="مثلاً: حسابدار، سرپرست کارگاه"
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-sky-700 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="role-desc-input"
                className="block text-xs font-semibold text-slate-700"
              >
                توضیحات نقش (اختیاری)
              </label>
              <input
                id="role-desc-input"
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="شرح کوتاه مسئولیت این نقش"
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-sky-700 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-semibold text-slate-700">
                منوها و بخش‌های مجاز برای این نقش{' '}
                <span className="text-red-600">*</span>
              </div>
              <div className="flex items-center gap-3 text-xs">
                <button
                  type="button"
                  onClick={() => setAllowedSections([...ASSIGNABLE_SECTION_IDS])}
                  className="font-semibold text-sky-800 hover:underline"
                >
                  انتخاب همه
                </button>
                <span aria-hidden="true" className="text-slate-300">
                  |
                </span>
                <button
                  type="button"
                  onClick={() => setAllowedSections([])}
                  className="font-semibold text-slate-600 hover:underline"
                >
                  پاک‌کردن
                </button>
              </div>
            </div>

            <div className="mt-2.5 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {ASSIGNABLE_SECTIONS.map((sec) => {
                const checked = allowedSections.includes(sec.id);
                return (
                  <button
                    key={sec.id}
                    type="button"
                    onClick={() => toggleSection(sec.id)}
                    className={`flex items-start gap-3 rounded-xl border p-3 text-right transition-colors ${
                      checked
                        ? 'border-sky-700 bg-sky-50/60'
                        : 'border-slate-200 bg-white hover:bg-slate-50'
                    }`}
                  >
                    <span
                      className={`mt-0.5 flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded border ${
                        checked
                          ? 'border-sky-700 bg-sky-700 text-white'
                          : 'border-slate-300 bg-white'
                      }`}
                    >
                      {checked && <Check className="h-3 w-3" />}
                    </span>
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-900">
                        {sec.label}
                      </div>
                      <div className="mt-0.5 text-[11px] leading-4 text-slate-500">
                        {sec.description}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
            <p className="mt-2 text-[11px] text-slate-500">
              توجه: بخش «مدیریت کاربران و نقش‌ها» به‌صورت پیش‌فرض فقط در اختیار مدیر اصلی مجموعه است.
            </p>
          </div>

          <div className="flex items-center justify-end gap-2.5 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              انصراف
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-slate-900 px-5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
            >
              {saving
                ? 'در حال ذخیره...'
                : initialRole
                  ? 'ذخیرهٔ تغییرات نقش'
                  : 'ایجاد نقش شغلی'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
