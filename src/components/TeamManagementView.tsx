'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  KeyRound,
  Pencil,
  Plus,
  Search,
  Shield,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  UserX,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useWorkspace } from '../context/WorkspaceContext';
import type { AppSection, TeamRole, TeamUser } from '../types/app';
import { formatNumberFa } from '../utils/pricing';
import { getSectionLabel, ROLE_PRESET_TEMPLATES } from '../utils/rbac';
import { ChangePasswordModal } from './ChangePasswordModal';
import { TeamRoleModal } from './TeamRoleModal';
import { TeamUserModal } from './TeamUserModal';

interface TeamManagementViewProps {
  externalUserModalNonce?: number;
}

export function TeamManagementView({
  externalUserModalNonce = 0,
}: TeamManagementViewProps) {
  const { user } = useAuth();
  const {
    teamRoles,
    teamUsers,
    isWorkspaceAdmin,
    createTeamRole,
    updateTeamRole,
    deleteTeamRole,
    createTeamUser,
    updateTeamUser,
    deleteTeamUser,
  } = useWorkspace();

  const [activeTab, setActiveTab] = useState<'users' | 'roles'>('users');
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');

  const [userModalOpen, setUserModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<TeamUser | null>(null);
  const [confirmDeleteUserId, setConfirmDeleteUserId] = useState<number | null>(null);

  const [roleModalOpen, setRoleModalOpen] = useState(false);
  const [editingRole, setEditingRole] = useState<TeamRole | null>(null);
  const [presetDraft, setPresetDraft] = useState<{
    name: string;
    description: string;
    allowedSections: AppSection[];
  } | null>(null);
  const [confirmDeleteRoleId, setConfirmDeleteRoleId] = useState<number | null>(null);
  const [adminPasswordModalOpen, setAdminPasswordModalOpen] = useState(false);

  useEffect(() => {
    if (externalUserModalNonce > 0) {
      setActiveTab('users');
      setEditingUser(null);
      setUserModalOpen(true);
    }
  }, [externalUserModalNonce]);

  const activeUsersCount = useMemo(
    () => teamUsers.filter((u) => u.isActive).length,
    [teamUsers]
  );
  const inactiveUsersCount = teamUsers.length - activeUsersCount;

  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return teamUsers.filter((u) => {
      if (statusFilter === 'active' && !u.isActive) return false;
      if (statusFilter === 'inactive' && u.isActive) return false;
      if (roleFilter === 'custom' && u.useRolePermissions) return false;
      if (
        roleFilter !== 'all' &&
        roleFilter !== 'custom' &&
        String(u.roleId ?? '') !== roleFilter
      ) {
        return false;
      }
      if (!q) return true;
      return (
        u.displayName.toLowerCase().includes(q) ||
        u.username.toLowerCase().includes(q) ||
        (u.roleName || '').toLowerCase().includes(q)
      );
    });
  }, [teamUsers, searchQuery, roleFilter, statusFilter]);

  const existingRoleNamesLower = useMemo(
    () => new Set(teamRoles.map((r) => r.name.trim().toLowerCase())),
    [teamRoles]
  );

  const missingPresets = useMemo(
    () =>
      ROLE_PRESET_TEMPLATES.filter(
        (preset) => !existingRoleNamesLower.has(preset.name.trim().toLowerCase())
      ),
    [existingRoleNamesLower]
  );

  if (!isWorkspaceAdmin) {
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50 p-8 text-center">
        <ShieldCheck className="mx-auto h-9 w-9 text-amber-700" />
        <h2 className="mt-3 text-base font-bold text-slate-900">
          دسترسی محدود به مدیر اصلی مجموعه
        </h2>
        <p className="mt-1 text-xs leading-6 text-slate-600">
          تعریف نقش‌های شغلی و ایجاد یا مدیریت حساب‌های کاربران فقط توسط مدیر مجموعه (ادمین) امکان‌پذیر است.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5">
        <div>
          <h1 className="text-lg font-extrabold text-slate-900">
            مدیریت کاربران و نقش‌های شغلی
          </h1>
          <p className="mt-1 text-xs leading-5 text-slate-500">
            برای هر همکار نام کاربری و رمز عبور اختصاصی بسازید و دقیقاً مشخص کنید به کدام بخش‌ها و منوها دسترسی داشته باشد.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setEditingRole(null);
              setPresetDraft(null);
              setRoleModalOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4" />
            تعریف نقش جدید
          </button>
          <button
            type="button"
            onClick={() => {
              setEditingUser(null);
              setUserModalOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            <UserPlus className="h-4 w-4" />
            ایجاد کاربر جدید
          </button>
        </div>
      </div>

      {/* 4-column Summary Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>کل کاربران تیم</span>
            <Users className="h-4 w-4 text-slate-400" />
          </div>
          <div className="mt-2 text-2xl font-extrabold text-slate-900 tabular-nums">
            {formatNumberFa(teamUsers.length)}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            {formatNumberFa(activeUsersCount)} کاربر فعال
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>نقش‌های شغلی تعریف‌شده</span>
            <Shield className="h-4 w-4 text-slate-400" />
          </div>
          <div className="mt-2 text-2xl font-extrabold text-sky-900 tabular-nums">
            {formatNumberFa(teamRoles.length)}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            قالب‌های دسترسی بخش‌ها
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>حساب‌های غیرفعال</span>
            <UserX className="h-4 w-4 text-slate-400" />
          </div>
          <div className="mt-2 text-2xl font-extrabold text-slate-900 tabular-nums">
            {formatNumberFa(inactiveUsersCount)}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            امکان ورود مسدود است
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>مدیر اصلی مجموعه (ادمین)</span>
            <ShieldCheck className="h-4 w-4 text-emerald-700" />
          </div>
          <div className="mt-2 truncate text-base font-bold text-slate-900">
            {user?.displayName || 'مدیر مجموعه'}
          </div>
          <div className="mt-1 flex items-center justify-between gap-2">
            <span className="truncate text-xs text-emerald-800">
              دسترسی کامل ({user?.username})
            </span>
            {user?.actorType === 'builder_admin' && (
              <button
                type="button"
                onClick={() => setAdminPasswordModalOpen(true)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-800 hover:bg-slate-100 whitespace-nowrap shrink-0"
              >
                <KeyRound className="h-3 w-3" />
                تغییر رمز عبور
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveTab('users')}
              className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-bold transition-colors ${
                activeTab === 'users'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <Users className="h-4 w-4" />
              کاربران و دسترسی‌ها ({formatNumberFa(teamUsers.length)})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('roles')}
              className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-bold transition-colors ${
                activeTab === 'roles'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <Shield className="h-4 w-4" />
              نقش‌های شغلی ({formatNumberFa(teamRoles.length)})
            </button>
          </div>
        </div>

        {activeTab === 'users' ? (
          <div className="p-5 space-y-4">
            {/* Filters */}
            <div className="flex flex-wrap items-center gap-3">
              <div className="relative flex-1 min-w-[220px]">
                <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="جستجوی نام همکار، نام کاربری یا نقش..."
                  className="w-full rounded-lg border border-slate-300 bg-white py-2 pr-9 pl-3.5 text-xs text-slate-900 focus:border-sky-700 focus:outline-none"
                />
              </div>

              <select
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value)}
                aria-label="فیلتر بر اساس نقش"
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 focus:border-sky-700 focus:outline-none"
              >
                <option value="all">همهٔ نقش‌ها</option>
                <option value="custom">دسترسی سفارشی (بدون نقش)</option>
                {teamRoles.map((r) => (
                  <option key={r.id} value={String(r.id)}>
                    {r.name}
                  </option>
                ))}
              </select>

              <select
                value={statusFilter}
                onChange={(e) =>
                  setStatusFilter(
                    e.target.value as 'all' | 'active' | 'inactive'
                  )
                }
                aria-label="فیلتر وضعیت حساب"
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 focus:border-sky-700 focus:outline-none"
              >
                <option value="all">همهٔ وضعیت‌ها</option>
                <option value="active">فقط فعال</option>
                <option value="inactive">فقط غیرفعال</option>
              </select>
            </div>

            {filteredUsers.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/70 px-6 py-12 text-center">
                <Users className="mx-auto h-9 w-9 text-slate-400" />
                <h3 className="mt-3 text-sm font-bold text-slate-900">
                  {teamUsers.length === 0
                    ? 'هنوز کاربری برای تیم تعریف نشده است'
                    : 'کاربری با این مشخصات یافت نشد'}
                </h3>
                <p className="mt-1 text-xs text-slate-500">
                  {teamUsers.length === 0
                    ? 'با زدن دکمهٔ «ایجاد کاربر جدید» برای همکاران خود حساب کاربری بسازید و منوهای مجاز هر نفر را مشخص کنید.'
                    : 'عبارت جستجو یا فیلترها را تغییر دهید.'}
                </p>
                {teamUsers.length === 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingUser(null);
                      setUserModalOpen(true);
                    }}
                    className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                  >
                    <UserPlus className="h-4 w-4" />
                    ایجاد اولین کاربر
                  </button>
                )}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-right text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                      <th className="px-4 py-3 font-semibold">نام همکار</th>
                      <th className="px-4 py-3 font-semibold">نام کاربری</th>
                      <th className="px-4 py-3 font-semibold">نقش / نوع دسترسی</th>
                      <th className="px-4 py-3 font-semibold">بخش‌ها و منوهای مجاز</th>
                      <th className="px-4 py-3 font-semibold">وضعیت</th>
                      <th className="px-4 py-3 font-semibold text-left">عملیات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredUsers.map((u) => (
                      <tr key={u.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3.5 font-bold text-slate-900 whitespace-nowrap">
                          {u.displayName}
                        </td>
                        <td
                          dir="ltr"
                          className="px-4 py-3.5 text-right font-mono text-xs text-slate-700 whitespace-nowrap"
                        >
                          {u.username}
                        </td>
                        <td className="px-4 py-3.5 whitespace-nowrap">
                          <div className="font-semibold text-slate-800">
                            {u.roleName || 'کاربر تیم'}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {u.useRolePermissions ? 'پیرو نقش شغلی' : 'انتخاب مستقیم منوها'}
                          </div>
                        </td>
                        <td className="px-4 py-3.5">
                          {u.effectiveSections.length === 0 ? (
                            <span className="text-red-700 font-medium">
                              بدون دسترسی فعال
                            </span>
                          ) : (
                            <div className="flex flex-wrap gap-1.5 max-w-md">
                              {u.effectiveSections.map((sec) => (
                                <span
                                  key={sec}
                                  className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-700 whitespace-nowrap"
                                >
                                  {getSectionLabel(sec)}
                                </span>
                              ))}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3.5 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() =>
                              updateTeamUser(u.id, {
                                displayName: u.displayName,
                                username: u.username,
                                roleId: u.roleId,
                                roleName: u.roleName,
                                useRolePermissions: u.useRolePermissions,
                                customSections: u.customSections,
                                isActive: !u.isActive,
                              })
                            }
                            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                              u.isActive
                                ? 'border-emerald-200 bg-emerald-50 text-emerald-900 hover:bg-emerald-100'
                                : 'border-red-200 bg-red-50 text-red-900 hover:bg-red-100'
                            }`}
                          >
                            {u.isActive ? (
                              <>
                                <UserCheck className="h-3.5 w-3.5" />
                                فعال
                              </>
                            ) : (
                              <>
                                <UserX className="h-3.5 w-3.5" />
                                غیرفعال
                              </>
                            )}
                          </button>
                        </td>
                        <td className="px-4 py-3.5 whitespace-nowrap text-left">
                          {confirmDeleteUserId === u.id ? (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={async () => {
                                  await deleteTeamUser(u.id);
                                  setConfirmDeleteUserId(null);
                                }}
                                className="rounded-lg bg-red-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-red-800"
                              >
                                تأیید حذف
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteUserId(null)}
                                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                              >
                                انصراف
                              </button>
                            </div>
                          ) : (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingUser(u);
                                  setUserModalOpen(true);
                                }}
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                              >
                                <Pencil className="h-3 w-3" />
                                ویرایش
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteUserId(u.id)}
                                className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-50"
                              >
                                <Trash2 className="h-3 w-3" />
                                حذف
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : (
          <div className="p-5 space-y-5">
            {missingPresets.length > 0 && (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                <div className="text-xs font-bold text-slate-800">
                  الگوهای پیشنهادی نقش‌های کارگاهی و مالی:
                </div>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  با یک کلیک می‌توانید نقش‌های رایج را ایجاد کنید و در صورت نیاز بخش‌های مجاز آن‌ها را تغییر دهید.
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {missingPresets.map((preset) => (
                    <button
                      key={preset.name}
                      type="button"
                      onClick={() => {
                        setEditingRole(null);
                        setPresetDraft(preset);
                        setRoleModalOpen(true);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 whitespace-nowrap"
                    >
                      <Plus className="h-3.5 w-3.5 text-sky-800" />
                      ساخت نقش «{preset.name}»
                    </button>
                  ))}
                </div>
              </div>
            )}

            {teamRoles.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/70 px-6 py-12 text-center">
                <Shield className="mx-auto h-9 w-9 text-slate-400" />
                <h3 className="mt-3 text-sm font-bold text-slate-900">
                  هنوز نقشی تعریف نشده است
                </h3>
                <p className="mt-1 text-xs text-slate-500">
                  با تعریف نقش‌های شغلی (مثل حسابدار، سرپرست کارگاه، مهندس دفتر فنی) می‌توانید به‌راحتی دسترسی گروهی کاربران را مدیریت کنید.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setEditingRole(null);
                    setPresetDraft(null);
                    setRoleModalOpen(true);
                  }}
                  className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  <Plus className="h-4 w-4" />
                  تعریف اولین نقش شغلی
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {teamRoles.map((role) => (
                  <div
                    key={role.id}
                    className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <h3 className="text-sm font-bold text-slate-900">
                            {role.name}
                          </h3>
                          {role.description && (
                            <p className="mt-1 text-xs leading-5 text-slate-500">
                              {role.description}
                            </p>
                          )}
                        </div>
                        <span className="text-xs font-semibold text-slate-600 tabular-nums whitespace-nowrap">
                          {formatNumberFa(role.userCount ?? 0)} کاربر
                        </span>
                      </div>

                      <div className="mt-4">
                        <div className="text-[11px] font-semibold text-slate-500">
                          بخش‌ها و منوهای مجاز:
                        </div>
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {role.allowedSections.map((sec) => (
                            <span
                              key={sec}
                              className="rounded border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-700 whitespace-nowrap"
                            >
                              {getSectionLabel(sec)}
                            </span>
                          ))}
                        </div>
                      </div>
                    </div>

                    <div className="mt-5 flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
                      {confirmDeleteRoleId === role.id ? (
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          {(role.userCount ?? 0) > 0 && (
                            <span className="text-[11px] text-red-700">
                              دسترسی {formatNumberFa(role.userCount ?? 0)} کاربر مرتبط حذف می‌شود:
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={async () => {
                              await deleteTeamRole(role.id);
                              setConfirmDeleteRoleId(null);
                            }}
                            className="rounded-lg bg-red-700 px-3 py-1 text-[11px] font-semibold text-white hover:bg-red-800"
                          >
                            تأیید حذف
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteRoleId(null)}
                            className="rounded-lg border border-slate-300 bg-white px-3 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            انصراف
                          </button>
                        </div>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingRole(role);
                              setPresetDraft(null);
                              setRoleModalOpen(true);
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            ویرایش
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteRoleId(role.id)}
                            className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            حذف
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      <TeamRoleModal
        open={roleModalOpen}
        initialRole={editingRole}
        initialPreset={presetDraft}
        onClose={() => {
          setRoleModalOpen(false);
          setEditingRole(null);
          setPresetDraft(null);
        }}
        onSave={async (payload) => {
          if (editingRole) {
            return updateTeamRole(editingRole.id, payload);
          }
          const created = await createTeamRole(payload);
          return Boolean(created);
        }}
      />

      <TeamUserModal
        open={userModalOpen}
        initialUser={editingUser}
        roles={teamRoles}
        onClose={() => {
          setUserModalOpen(false);
          setEditingUser(null);
        }}
        onSave={async (payload) => {
          if (editingUser) {
            return updateTeamUser(editingUser.id, payload);
          }
          const created = await createTeamUser(payload);
          return Boolean(created);
        }}
      />

      <ChangePasswordModal
        open={adminPasswordModalOpen}
        username={user?.username}
        displayName={user?.displayName}
        onClose={() => setAdminPasswordModalOpen(false)}
      />
    </div>
  );
}
