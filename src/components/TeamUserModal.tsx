'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Check, Eye, EyeOff, UserPlus, X } from 'lucide-react';
import type { TeamUserFormPayload } from '../context/WorkspaceContext';
import type { AppSection, TeamRole, TeamUser } from '../types/app';
import {
  ASSIGNABLE_SECTION_IDS,
  ASSIGNABLE_SECTIONS,
  getSectionLabel,
  sanitizeAllowedSections,
  validateTeamUserInput,
} from '../utils/rbac';

interface TeamUserModalProps {
  open: boolean;
  initialUser: TeamUser | null;
  roles: TeamRole[];
  onClose: () => void;
  onSave: (payload: TeamUserFormPayload) => Promise<boolean>;
}

export function TeamUserModal({
  open,
  initialUser,
  roles,
  onClose,
  onSave,
}: TeamUserModalProps) {
  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isActive, setIsActive] = useState(true);
  const [permissionMode, setPermissionMode] = useState<'role' | 'custom'>('role');
  const [selectedRoleId, setSelectedRoleId] = useState<number | ''>('');
  const [customTitle, setCustomTitle] = useState('');
  const [customSections, setCustomSections] = useState<AppSection[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (initialUser) {
      setDisplayName(initialUser.displayName);
      setUsername(initialUser.username);
      setPassword('');
      setShowPassword(false);
      setIsActive(initialUser.isActive);
      if (initialUser.useRolePermissions && initialUser.roleId) {
        setPermissionMode('role');
        setSelectedRoleId(initialUser.roleId);
        setCustomTitle('');
        setCustomSections(initialUser.effectiveSections);
      } else {
        setPermissionMode('custom');
        setSelectedRoleId(initialUser.roleId ?? (roles[0]?.id ?? ''));
        setCustomTitle(initialUser.roleName ?? '');
        setCustomSections(
          sanitizeAllowedSections(
            initialUser.customSections.length > 0
              ? initialUser.customSections
              : initialUser.effectiveSections,
            { allowAdminSections: false }
          )
        );
      }
    } else {
      setDisplayName('');
      setUsername('');
      setPassword('');
      setShowPassword(false);
      setIsActive(true);
      if (roles.length > 0) {
        setPermissionMode('role');
        setSelectedRoleId(roles[0].id);
        setCustomTitle('');
        setCustomSections([...roles[0].allowedSections]);
      } else {
        setPermissionMode('custom');
        setSelectedRoleId('');
        setCustomTitle('');
        setCustomSections(['detailed']);
      }
    }
    setError(null);
    setSaving(false);
  }, [open, initialUser, roles]);

  const selectedRole = useMemo(
    () =>
      selectedRoleId !== ''
        ? roles.find((r) => r.id === selectedRoleId) ?? null
        : null,
    [roles, selectedRoleId]
  );

  if (!open) return null;

  const toggleCustomSection = (sectionId: AppSection) => {
    setCustomSections((prev) =>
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

    const useRole = permissionMode === 'role';
    if (useRole && !selectedRole) {
      setError('لطفاً یک نقش شغلی انتخاب کنید یا حالت انتخاب مستقیم منوها را برگزینید.');
      return;
    }

    const payloadRaw = {
      displayName,
      username,
      password,
      roleId: useRole && selectedRole ? selectedRole.id : null,
      roleName:
        useRole && selectedRole
          ? selectedRole.name
          : customTitle.trim() || 'کاربر تیم',
      useRolePermissions: useRole,
      customSections: useRole ? [] : customSections,
      isActive,
    };

    const validated = validateTeamUserInput(payloadRaw, {
      isEdit: Boolean(initialUser),
    });
    if (!validated.valid || !validated.data) {
      setError(validated.error ?? 'اطلاعات کاربر معتبر نیست.');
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
      aria-labelledby="team-user-modal-title"
    >
      <div className="flex max-h-[calc(100dvh-1.25rem)] sm:max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl">
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-200 px-4 py-3.5 sm:px-6 sm:py-4">
          <div className="flex min-w-0 items-center gap-2.5">
            <UserPlus className="h-5 w-5 shrink-0 text-slate-700" />
            <h2
              id="team-user-modal-title"
              className="text-base font-bold text-slate-900"
            >
              {initialUser ? 'ویرایش کاربر تیم' : 'ایجاد کاربر جدید'}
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

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="team-user-display-name"
                className="block text-xs font-semibold text-slate-700"
              >
                نام و نام خانوادگی <span className="text-red-600">*</span>
              </label>
              <input
                id="team-user-display-name"
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="مثلاً: رضا محمدی"
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-sky-700 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="team-user-username"
                className="block text-xs font-semibold text-slate-700"
              >
                نام کاربری (برای ورود) <span className="text-red-600">*</span>
              </label>
              <input
                id="team-user-username"
                type="text"
                dir="ltr"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="reza_accountant"
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-left text-sm text-slate-900 focus:border-sky-700 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="team-user-password"
                className="block text-xs font-semibold text-slate-700"
              >
                {initialUser
                  ? 'رمز عبور جدید (در صورت نیاز به تغییر)'
                  : 'رمز عبور'}{' '}
                {!initialUser && <span className="text-red-600">*</span>}
              </label>
              <div className="relative mt-1.5">
                <input
                  id="team-user-password"
                  type={showPassword ? 'text' : 'password'}
                  dir="ltr"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={
                    initialUser ? 'خالی بگذارید تا تغییر نکند' : 'حداقل ۶ کاراکتر'
                  }
                  className="w-full rounded-lg border border-slate-300 bg-white py-2 pr-3.5 pl-10 text-left text-sm text-slate-900 focus:border-sky-700 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={
                    showPassword ? 'مخفی‌کردن رمز عبور' : 'نمایش رمز عبور'
                  }
                  className="absolute left-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-700"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>

            <div className="flex flex-col justify-end">
              <div className="block text-xs font-semibold text-slate-700">
                وضعیت حساب کاربری
              </div>
              <div className="mt-1.5 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setIsActive(true)}
                  className={`rounded-lg border px-3 py-2 text-xs font-semibold transition-colors ${
                    isActive
                      ? 'border-emerald-700 bg-emerald-50 text-emerald-900'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  فعال
                </button>
                <button
                  type="button"
                  onClick={() => setIsActive(false)}
                  className={`rounded-lg border px-3 py-2 text-xs font-semibold transition-colors ${
                    !isActive
                      ? 'border-red-700 bg-red-50 text-red-900'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  غیرفعال
                </button>
              </div>
            </div>
          </div>

          <div className="border-t border-slate-200 pt-4">
            <div className="text-xs font-semibold text-slate-700">
              نحوهٔ تعیین دسترسی به منوها و بخش‌ها
            </div>
            <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => setPermissionMode('role')}
                className={`rounded-xl border px-4 py-2.5 text-right transition-colors ${
                  permissionMode === 'role'
                    ? 'border-slate-900 bg-slate-900 text-white'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <div className="text-xs font-bold">بر اساس نقش شغلی</div>
                <div
                  className={`mt-0.5 text-[11px] ${
                    permissionMode === 'role' ? 'text-slate-300' : 'text-slate-500'
                  }`}
                >
                  دسترسی‌ها به‌صورت خودکار از نقش انتخاب‌شده پیروی می‌کنند
                </div>
              </button>

              <button
                type="button"
                onClick={() => setPermissionMode('custom')}
                className={`rounded-xl border px-4 py-2.5 text-right transition-colors ${
                  permissionMode === 'custom'
                    ? 'border-slate-900 bg-slate-900 text-white'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <div className="text-xs font-bold">انتخاب مستقیم منوها (سفارشی)</div>
                <div
                  className={`mt-0.5 text-[11px] ${
                    permissionMode === 'custom' ? 'text-slate-300' : 'text-slate-500'
                  }`}
                >
                  تعیین منوها و بخش‌های مجاز به‌صورت اختصاصی برای این کاربر
                </div>
              </button>
            </div>
          </div>

          {permissionMode === 'role' ? (
            <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
              {roles.length === 0 ? (
                <p className="text-xs leading-6 text-amber-900">
                  هنوز هیچ نقش شغلی تعریف نکرده‌اید. می‌توانید ابتدا از تب «نقش‌های شغلی» نقش بسازید یا همین‌جا گزینهٔ «انتخاب مستقیم منوها» را انتخاب کنید.
                </p>
              ) : (
                <>
                  <div>
                    <label
                      htmlFor="team-user-role-select"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      انتخاب نقش شغلی
                    </label>
                    <select
                      id="team-user-role-select"
                      value={selectedRoleId}
                      onChange={(e) =>
                        setSelectedRoleId(
                          e.target.value ? Number(e.target.value) : ''
                        )
                      }
                      className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-900 focus:border-sky-700 focus:outline-none"
                    >
                      {roles.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name} ({r.allowedSections.length} بخش)
                        </option>
                      ))}
                    </select>
                  </div>

                  {selectedRole && (
                    <div>
                      <div className="text-[11px] font-semibold text-slate-600">
                        منوهای مجاز در این نقش:
                      </div>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {selectedRole.allowedSections.map((sec) => (
                          <span
                            key={sec}
                            className="rounded border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700"
                          >
                            {getSectionLabel(sec)}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              <div>
                <label
                  htmlFor="team-user-custom-title"
                  className="block text-xs font-semibold text-slate-700"
                >
                  عنوان شغلی نمایشی (اختیاری)
                </label>
                <input
                  id="team-user-custom-title"
                  type="text"
                  value={customTitle}
                  onChange={(e) => setCustomTitle(e.target.value)}
                  placeholder="مثلاً: کارشناس خرید مصالح"
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-sky-700 focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-between gap-2">
                <div className="text-xs font-semibold text-slate-700">
                  بخش‌ها و منوهای مجاز برای کاربر{' '}
                  <span className="text-red-600">*</span>
                </div>
                <div className="flex items-center gap-3 text-xs">
                  <button
                    type="button"
                    onClick={() =>
                      setCustomSections([...ASSIGNABLE_SECTION_IDS])
                    }
                    className="font-semibold text-sky-800 hover:underline"
                  >
                    انتخاب همه
                  </button>
                  <span aria-hidden="true" className="text-slate-300">
                    |
                  </span>
                  <button
                    type="button"
                    onClick={() => setCustomSections([])}
                    className="font-semibold text-slate-600 hover:underline"
                  >
                    پاک‌کردن
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {ASSIGNABLE_SECTIONS.map((sec) => {
                  const checked = customSections.includes(sec.id);
                  return (
                    <button
                      key={sec.id}
                      type="button"
                      onClick={() => toggleCustomSection(sec.id)}
                      className={`flex items-start gap-2.5 rounded-xl border p-3 text-right transition-colors ${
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
            </div>
          )}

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
                : initialUser
                  ? 'ذخیرهٔ تغییرات کاربر'
                  : 'ایجاد حساب کاربری'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
