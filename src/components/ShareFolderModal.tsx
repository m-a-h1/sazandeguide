'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Folder,
  Loader2,
  Search,
  Share2,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useSharedFolders } from '../context/SharedFoldersContext';
import type {
  SharedFolderPermission,
  SharedFolderSummary,
} from '../types/app';
import { buildActorKey } from '../utils/sharedFolders';

interface SelectedRecipient {
  actorType: 'builder_admin' | 'team_user';
  actorId: number;
  builderId: number;
  displayName: string;
  username: string;
  roleName?: string;
  permission: SharedFolderPermission;
}

interface ShareFolderModalProps {
  open: boolean;
  projectId: number | null;
  projectName?: string;
  folderId: number | null;
  folderName: string;
  existingShare?: SharedFolderSummary | null;
  onClose: () => void;
  onSaved?: (share: SharedFolderSummary | null) => void;
}

export function ShareFolderModal({
  open,
  projectId,
  projectName,
  folderId,
  folderName,
  existingShare = null,
  onClose,
  onSaved,
}: ShareFolderModalProps) {
  const { getAuthHeaders } = useAuth();
  const { workspaceCandidates, refreshShares } = useSharedFolders();

  const [recipients, setRecipients] = useState<SelectedRecipient[]>([]);
  const [lookupUsername, setLookupUsername] = useState('');
  const [lookingUp, setLookingUp] = useState(false);
  const [saving, setSaving] = useState(false);
  const [revoking, setRevoking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setSuccessMsg(null);
    setLookupUsername('');
    if (existingShare) {
      setRecipients(
        existingShare.shares.map((s) => ({
          actorType: s.actorType,
          actorId: s.actorId,
          builderId: s.builderId,
          displayName: s.displayName,
          username: s.username,
          permission: s.permission,
        }))
      );
    } else {
      setRecipients([]);
    }
  }, [open, existingShare, folderId, projectId]);

  const recipientKeys = useMemo(
    () => new Set(recipients.map((r) => buildActorKey(r.actorType, r.actorId))),
    [recipients]
  );

  if (!open || !projectId || !folderId) return null;

  const toggleCandidate = (cand: (typeof workspaceCandidates)[number]) => {
    const key = buildActorKey(cand.actorType, cand.actorId);
    setError(null);
    if (recipientKeys.has(key)) {
      setRecipients((prev) =>
        prev.filter((r) => buildActorKey(r.actorType, r.actorId) !== key)
      );
    } else {
      setRecipients((prev) => [
        ...prev,
        {
          actorType: cand.actorType,
          actorId: cand.actorId,
          builderId: cand.builderId,
          displayName: cand.displayName,
          username: cand.username,
          roleName: cand.roleName,
          permission: 'edit',
        },
      ]);
    }
  };

  const updatePermission = (
    actorType: 'builder_admin' | 'team_user',
    actorId: number,
    permission: SharedFolderPermission
  ) => {
    const key = buildActorKey(actorType, actorId);
    setRecipients((prev) =>
      prev.map((r) =>
        buildActorKey(r.actorType, r.actorId) === key ? { ...r, permission } : r
      )
    );
  };

  const removeRecipient = (
    actorType: 'builder_admin' | 'team_user',
    actorId: number
  ) => {
    const key = buildActorKey(actorType, actorId);
    setRecipients((prev) =>
      prev.filter((r) => buildActorKey(r.actorType, r.actorId) !== key)
    );
  };

  const handleLookupByUsername = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = lookupUsername.trim();
    if (!clean) return;
    setLookingUp(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await fetch(
        `/api/shared-folders/lookup-user?username=${encodeURIComponent(clean)}`,
        {
          credentials: 'include',
          cache: 'no-store',
          headers: getAuthHeaders(),
        }
      );
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.user) {
        setError(data?.error || 'کاربری با این نام کاربری یافت نشد.');
        return;
      }
      const u = data.user as SelectedRecipient;
      const key = buildActorKey(u.actorType, u.actorId);
      if (recipientKeys.has(key)) {
        setError('این کاربر قبلاً به لیست دریافت‌کنندگان اضافه شده است.');
        return;
      }
      setRecipients((prev) => [
        ...prev,
        {
          actorType: u.actorType,
          actorId: u.actorId,
          builderId: u.builderId,
          displayName: u.displayName,
          username: u.username,
          roleName: u.roleName,
          permission: 'edit',
        },
      ]);
      setLookupUsername('');
      setSuccessMsg(`کاربر «${u.displayName}» به لیست اشتراک اضافه شد.`);
    } catch {
      setError('خطا در ارتباط با سرور هنگام جستجوی کاربر.');
    } finally {
      setLookingUp(false);
    }
  };

  const handleSave = async () => {
    if (recipients.length === 0) {
      setError(
        'حداقل یک کاربر انتخاب کنید یا در صورت انصراف، دکمه لغو اشتراک را بزنید.'
      );
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const res = await fetch('/api/shared-folders', {
        method: 'POST',
        credentials: 'include',
        cache: 'no-store',
        headers: {
          'Content-Type': 'application/json',
          ...getAuthHeaders(),
        },
        body: JSON.stringify({
          projectId,
          folderId,
          recipients: recipients.map((r) => ({
            actorType: r.actorType,
            actorId: r.actorId,
            permission: r.permission,
          })),
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.share) {
        setError(data?.error || 'ذخیره اشتراک‌گذاری با خطا روبه‌رو شد.');
        return;
      }
      await refreshShares();
      onSaved?.(data.share as SharedFolderSummary);
      onClose();
    } catch {
      setError('خطا در ارتباط با سرور.');
    } finally {
      setSaving(false);
    }
  };

  const handleRevoke = async () => {
    if (!existingShare) return;
    setRevoking(true);
    setError(null);
    try {
      const res = await fetch(`/api/shared-folders/${existingShare.id}`, {
        method: 'DELETE',
        credentials: 'include',
        cache: 'no-store',
        headers: getAuthHeaders(),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(data?.error || 'لغو اشتراک‌گذاری با خطا روبه‌رو شد.');
        return;
      }
      await refreshShares();
      onSaved?.(null);
      onClose();
    } catch {
      setError('خطا در ارتباط با سرور.');
    } finally {
      setRevoking(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center overflow-hidden bg-slate-950/60 p-2.5 sm:p-3"
      role="dialog"
      aria-modal="true"
      aria-labelledby="share-folder-modal-title"
      onClick={onClose}
    >
      <div
        className="flex max-h-[calc(100dvh-1.25rem)] sm:max-h-[90dvh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-200 px-4 py-3.5 sm:px-5 sm:py-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-700">
              <Share2 className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h3
                id="share-folder-modal-title"
                className="truncate text-sm font-bold text-slate-900"
              >
                اشتراک‌گذاری زنده پوشه
              </h3>
              <div className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-500 truncate">
                <Folder className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                <span className="truncate font-semibold text-slate-700">
                  {folderName}
                </span>
                {projectName && (
                  <span className="text-slate-400">({projectName})</span>
                )}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="بستن"
            className="shrink-0 rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain space-y-5 p-4 sm:p-5">
          <div className="rounded-xl border border-sky-200 bg-sky-50/70 px-3.5 py-2.5 text-xs leading-5 text-sky-900">
            هر تغییری که شما یا کاربران دارای مجوز ویرایش در فایل‌ها و زیرپوشه‌ها
            انجام دهید، به‌صورت زنده و هم‌زمان به منبع اصلی و پنجره‌های باز دیگران
            منتقل می‌شود.
          </div>

          {error && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">
              {error}
            </div>
          )}
          {successMsg && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-700">
              {successMsg}
            </div>
          )}

          {/* Workspace Members Quick Selection */}
          <div>
            <div className="mb-2 flex items-center gap-1.5 text-xs font-bold text-slate-800">
              <Users className="h-4 w-4 text-slate-500" />
              <span>اعضای تیم و مدیر مجموعه</span>
            </div>
            {workspaceCandidates.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 px-3 py-4 text-center text-xs text-slate-500">
                کاربر دیگری در تیم فعلی ثبت نشده است؛ می‌توانید از بخش زیر با
                نام کاربری اضافه کنید.
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {workspaceCandidates.map((cand) => {
                  const key = buildActorKey(cand.actorType, cand.actorId);
                  const selected = recipientKeys.has(key);
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => toggleCandidate(cand)}
                      className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-right transition-colors ${
                        selected
                          ? 'border-slate-900 bg-slate-900 text-white'
                          : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="truncate text-xs font-bold">
                          {cand.displayName}
                        </div>
                        <div
                          className={`truncate text-[11px] ${
                            selected ? 'text-slate-300' : 'text-slate-500'
                          }`}
                        >
                          {cand.roleName} · @{cand.username}
                        </div>
                      </div>
                      <span
                        className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border ${
                          selected
                            ? 'border-white bg-white text-slate-900'
                            : 'border-slate-300'
                        }`}
                      >
                        {selected && <Check className="h-3.5 w-3.5" />}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Add Any External Account by Exact Username */}
          <form onSubmit={handleLookupByUsername} className="space-y-2">
            <label
              htmlFor="share-lookup-username"
              className="flex items-center gap-1.5 text-xs font-bold text-slate-800"
            >
              <UserPlus className="h-4 w-4 text-slate-500" />
              <span>افزودن با نام کاربری دقیق (داخل یا خارج مجموعه)</span>
            </label>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  id="share-lookup-username"
                  type="text"
                  dir="ltr"
                  value={lookupUsername}
                  onChange={(e) => setLookupUsername(e.target.value)}
                  placeholder="username"
                  className="w-full rounded-xl border border-slate-300 py-2 pr-9 pl-3 text-left text-xs text-slate-900 focus:border-sky-700 focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={lookingUp || !lookupUsername.trim()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-100 px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-200 disabled:opacity-50 whitespace-nowrap"
              >
                {lookingUp ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <UserPlus className="h-3.5 w-3.5" />
                )}
                افزودن
              </button>
            </div>
          </form>

          {/* Selected Recipients & Permissions */}
          <div>
            <div className="mb-2 flex items-center justify-between text-xs font-bold text-slate-800">
              <span>کاربران دارای دسترسی ({recipients.length})</span>
              <span className="text-[11px] font-normal text-slate-500">
                تعیین سطح دسترسی برای هر کاربر
              </span>
            </div>
            {recipients.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 px-3 py-5 text-center text-xs text-slate-500">
                هنوز کاربری برای دریافت این پوشه انتخاب نشده است.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-slate-50/40">
                {recipients.map((rec) => {
                  const key = buildActorKey(rec.actorType, rec.actorId);
                  return (
                    <div
                      key={key}
                      className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-xs font-bold text-slate-900">
                          {rec.displayName}
                        </div>
                        <div className="truncate text-[11px] text-slate-500">
                          @{rec.username}
                          {rec.roleName ? ` · ${rec.roleName}` : ''}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <select
                          value={rec.permission}
                          aria-label={`سطح دسترسی ${rec.displayName}`}
                          onChange={(e) =>
                            updatePermission(
                              rec.actorType,
                              rec.actorId,
                              e.target.value === 'view' ? 'view' : 'edit'
                            )
                          }
                          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 focus:border-sky-700 focus:outline-none"
                        >
                          <option value="edit">ویرایش، کپی و حذف کامل</option>
                          <option value="view">فقط مشاهده و کپی از پوشه</option>
                        </select>
                        <button
                          type="button"
                          onClick={() =>
                            removeRecipient(rec.actorType, rec.actorId)
                          }
                          aria-label={`حذف ${rec.displayName}`}
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3.5">
          <div>
            {existingShare && (
              <button
                type="button"
                disabled={revoking || saving}
                onClick={handleRevoke}
                className="inline-flex items-center gap-1.5 rounded-xl border border-red-200 bg-white px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-60"
              >
                <Trash2 className="h-3.5 w-3.5" />
                {revoking ? 'در حال لغو...' : 'لغو اشتراک کامل'}
              </button>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              انصراف
            </button>
            <button
              type="button"
              disabled={saving || revoking || recipients.length === 0}
              onClick={handleSave}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              {saving ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Share2 className="h-3.5 w-3.5" />
              )}
              {saving ? 'در حال ثبت...' : 'ذخیره اشتراک‌گذاری'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
