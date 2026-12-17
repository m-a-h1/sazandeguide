'use client';

import React, { useMemo, useState } from 'react';
import {
  Clipboard,
  Folder,
  FolderOpen,
  Radio,
  RefreshCw,
  Search,
  Settings2,
  Share2,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useSharedFolders } from '../context/SharedFoldersContext';
import type { SharedFolderSummary } from '../types/app';
import { formatNumberFa } from '../utils/pricing';
import { formatFileSizeFa } from '../utils/projectMedia';
import { filterSharedFolders } from '../utils/sharedFolders';
import { ConfirmModal } from './ConfirmModal';
import { ShareFolderModal } from './ShareFolderModal';

export function SharedFoldersView() {
  const { getAuthHeaders } = useAuth();
  const {
    myShares,
    sharedWithMe,
    loadingShares,
    liveConnected,
    refreshShares,
    openShareWindow,
    clipboardItems,
    clearClipboard,
  } = useSharedFolders();

  const [activeTab, setActiveTab] = useState<'with_me' | 'by_me'>(
    sharedWithMe.length > 0 || myShares.length === 0 ? 'with_me' : 'by_me'
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [editingShare, setEditingShare] = useState<SharedFolderSummary | null>(
    null
  );
  const [revokingShare, setRevokingShare] =
    useState<SharedFolderSummary | null>(null);
  const [revokingLoading, setRevokingLoading] = useState(false);

  const visibleList = useMemo(() => {
    const raw = activeTab === 'with_me' ? sharedWithMe : myShares;
    return filterSharedFolders(
      raw,
      activeTab === 'by_me' ? 'mine' : 'with_me',
      searchQuery
    );
  }, [activeTab, sharedWithMe, myShares, searchQuery]);

  const handleConfirmRevoke = async () => {
    if (!revokingShare) return;
    setRevokingLoading(true);
    try {
      const res = await fetch(`/api/shared-folders/${revokingShare.id}`, {
        method: 'DELETE',
        credentials: 'include',
        cache: 'no-store',
        headers: getAuthHeaders(),
      });
      if (res.ok) {
        await refreshShares();
      }
    } finally {
      setRevokingLoading(false);
      setRevokingShare(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header Summary */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-base font-extrabold text-slate-900 sm:text-lg">
              پوشه‌های اشتراکی و همگام‌سازی زنده
            </h2>
            <span
              className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[11px] font-semibold ${
                liveConnected
                  ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                  : 'bg-amber-50 text-amber-800 border border-amber-200'
              }`}
            >
              <Radio className="h-3 w-3" />
              {liveConnected ? 'اتصال زنده برقرار است' : 'در حال اتصال...'}
            </span>
          </div>
          <p className="mt-1 text-xs leading-5 text-slate-500">
            هر پوشه اشتراکی در یک پنجره فایل مستقل باز می‌شود و تمام تغییرات
            به‌صورت لحظه‌ای بین پوشه مبدا و سایر کاربران همگام می‌گردد.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void refreshShares()}
          disabled={loadingShares}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${loadingShares ? 'animate-spin' : ''}`}
          />
          بروزرسانی لیست
        </button>
      </div>

      {/* Active Clipboard Notice */}
      {clipboardItems.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-2.5 text-xs text-indigo-900">
          <div className="flex items-center gap-2 font-semibold">
            <Clipboard className="h-4 w-4 text-indigo-700" />
            <span>
              {formatNumberFa(clipboardItems.length)} فایل یا پوشه در حافظه کپی
              قرار دارد (آماده چسباندن داخل پنجره فایل یا پوشه‌های پروژه).
            </span>
          </div>
          <button
            type="button"
            onClick={clearClipboard}
            className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-indigo-800 hover:bg-indigo-100"
          >
            <X className="h-3.5 w-3.5" />
            پاک کردن حافظه
          </button>
        </div>
      )}

      {/* Tabs + Search */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1">
          <button
            type="button"
            onClick={() => setActiveTab('with_me')}
            className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-bold transition-colors ${
              activeTab === 'with_me'
                ? 'bg-slate-900 text-white'
                : 'text-slate-600 hover:bg-slate-50'
            }`}
          >
            <span>به اشتراک گذاشته شده با من</span>
            <span
              className={`rounded px-1.5 py-0.5 text-[11px] tabular-nums ${
                activeTab === 'with_me'
                  ? 'bg-amber-400 text-slate-950'
                  : 'bg-slate-100 text-slate-700'
              }`}
            >
              {formatNumberFa(sharedWithMe.length)}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('by_me')}
            className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-bold transition-colors ${
              activeTab === 'by_me'
                ? 'bg-slate-900 text-white'
                : 'text-slate-600 hover:bg-slate-50'
            }`}
          >
            <span>پوشه‌هایی که من به اشتراک گذاشتم</span>
            <span
              className={`rounded px-1.5 py-0.5 text-[11px] tabular-nums ${
                activeTab === 'by_me'
                  ? 'bg-amber-400 text-slate-950'
                  : 'bg-slate-100 text-slate-700'
              }`}
            >
              {formatNumberFa(myShares.length)}
            </span>
          </button>
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="جستجو در نام پوشه، پروژه یا کاربر..."
            className="w-full rounded-xl border border-slate-300 bg-white py-2 pr-9 pl-3 text-xs text-slate-900 focus:border-sky-700 focus:outline-none"
          />
        </div>
      </div>

      {/* Shared Folders Grid */}
      {visibleList.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white py-14 px-6 text-center">
          <Share2 className="h-10 w-10 text-slate-300" />
          <div className="mt-3 text-sm font-bold text-slate-800">
            {activeTab === 'with_me'
              ? 'هنوز پوشه‌ای با شما به اشتراک گذاشته نشده است'
              : 'هنوز پوشه‌ای را به اشتراک نگذاشته‌اید'}
          </div>
          <p className="mt-1.5 max-w-md text-xs leading-5 text-slate-500">
            {activeTab === 'with_me'
              ? 'وقتی همکاران یا سایر مدیران پوشه‌ای را با شما به اشتراک بگذارند، به‌صورت زنده در اینجا نمایش داده می‌شود.'
              : 'در بخش «فایل‌ها و رسانه»، روی هر پوشه گزینه «اشتراک‌گذاری پوشه» را بزنید تا اینجا مدیریت شود.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {visibleList.map((share) => {
            const isEditable =
              share.isOwner || share.myPermission === 'edit';
            return (
              <div
                key={share.id}
                onDoubleClick={() => openShareWindow(share.id, share.title)}
                className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-4 shadow-xs transition-all hover:border-slate-300 hover:shadow-md"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-700">
                        <Folder className="h-5 w-5" />
                      </div>
                      <div className="min-w-0">
                        <h3 className="truncate text-sm font-bold text-slate-900">
                          {share.title}
                        </h3>
                        <div className="mt-0.5 truncate text-[11px] text-slate-500">
                          پروژه: {share.sourceProjectName}
                        </div>
                      </div>
                    </div>
                    <span
                      className={`shrink-0 rounded-lg px-2 py-0.5 text-[11px] font-semibold ${
                        share.isOwner
                          ? 'bg-slate-900 text-white'
                          : isEditable
                          ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                          : 'bg-sky-50 text-sky-800 border border-sky-200'
                      }`}
                    >
                      {share.isOwner
                        ? 'اشتراک من'
                        : isEditable
                        ? 'ویرایش و کپی'
                        : 'مشاهده و کپی'}
                    </span>
                  </div>

                  {share.description && (
                    <p className="mt-2.5 line-clamp-2 text-xs leading-5 text-slate-600">
                      {share.description}
                    </p>
                  )}

                  <div className="mt-3 space-y-1.5 rounded-xl bg-slate-50 p-3 text-xs text-slate-600">
                    <div className="flex items-center justify-between">
                      <span>ایجادکننده:</span>
                      <span className="font-semibold text-slate-900">
                        {share.createdByName}
                      </span>
                    </div>
                    <div className="flex items-center justify-between tabular-nums">
                      <span>محتویات زنده:</span>
                      <span className="font-semibold text-slate-900">
                        {formatNumberFa(share.itemCount)} مورد ·{' '}
                        {formatFileSizeFa(share.totalBytes)}
                      </span>
                    </div>
                    <div className="flex items-start justify-between gap-2">
                      <span className="inline-flex items-center gap-1 shrink-0">
                        <Users className="h-3.5 w-3.5 text-slate-400" />
                        افراد ({formatNumberFa(share.shares.length)}):
                      </span>
                      <span className="text-left font-medium text-slate-800 line-clamp-1">
                        {share.shares.map((r) => r.displayName).join('، ')}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => openShareWindow(share.id, share.title)}
                    className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                  >
                    <FolderOpen className="h-4 w-4" />
                    باز کردن در پنجره فایل
                  </button>
                  {share.isOwner && (
                    <>
                      <button
                        type="button"
                        onClick={() => setEditingShare(share)}
                        title="تنظیمات دسترسی"
                        aria-label="تنظیمات دسترسی"
                        className="rounded-xl border border-slate-300 bg-white p-2 text-slate-700 hover:bg-slate-50"
                      >
                        <Settings2 className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setRevokingShare(share)}
                        title="لغو اشتراک‌گذاری"
                        aria-label="لغو اشتراک‌گذاری"
                        className="rounded-xl border border-red-200 bg-white p-2 text-red-600 hover:bg-red-50"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Edit Share Permissions Modal */}
      {editingShare && (
        <ShareFolderModal
          open={Boolean(editingShare)}
          projectId={editingShare.sourceProjectId}
          projectName={editingShare.sourceProjectName}
          folderId={editingShare.sourceFolderId}
          folderName={editingShare.title}
          existingShare={editingShare}
          onClose={() => setEditingShare(null)}
        />
      )}

      {/* Revoke Share Confirmation */}
      <ConfirmModal
        open={Boolean(revokingShare)}
        title="لغو اشتراک‌گذاری پوشه"
        description={
          revokingShare
            ? `آیا مطمئن هستید که می‌خواهید اشتراک پوشه «${revokingShare.title}» را برای همه کاربران لغو کنید؟ فایل‌های اصلی شما در پروژه دست‌نخورده باقی می‌مانند.`
            : ''
        }
        confirmLabel={revokingLoading ? 'در حال لغو...' : 'بله، اشتراک لغو شود'}
        cancelLabel="انصراف"
        tone="danger"
        onCancel={() => setRevokingShare(null)}
        onConfirm={() => void handleConfirmRevoke()}
      />
    </div>
  );
}
