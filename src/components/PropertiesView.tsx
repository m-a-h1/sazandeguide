'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Building2,
  Clock,
  Coins,
  DollarSign,
  Edit3,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  Unlock,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useWorkspace } from '../context/WorkspaceContext';
import type {
  PropertyAsset,
  PropertyAssetType,
  PropertyPortfolioSummary,
} from '../types/app';
import { formatJalaliDisplay } from '../utils/jalali';
import { formatCurrencyValue, formatNumberFa } from '../utils/pricing';
import {
  formatVaultCountdown,
  getPropertyTypeLabel,
  isRealEstatePropertyType,
  PROPERTY_TYPE_DEFINITIONS,
} from '../utils/properties';
import { PropertiesVaultPasswordModal } from './PropertiesVaultPasswordModal';
import { PropertyAssetModal } from './PropertyAssetModal';

function renderAssetPrimaryMetric(asset: PropertyAsset): string {
  if (isRealEstatePropertyType(asset.type)) {
    const parts: string[] = [];
    if (asset.areaSqm !== null) {
      parts.push(`${formatNumberFa(asset.areaSqm, { maxDecimals: 2 })} متر مربع`);
    }
    if (asset.usefulAreaSqm !== null) {
      parts.push(`بنا: ${formatNumberFa(asset.usefulAreaSqm, { maxDecimals: 2 })} متر`);
    }
    return parts.join(' · ') || '—';
  }
  if (asset.type === 'gold') {
    const parts: string[] = [];
    if (asset.weightGrams !== null) {
      parts.push(`${formatNumberFa(asset.weightGrams, { maxDecimals: 3 })} گرم`);
    }
    if (asset.karat !== null) {
      parts.push(`عیار ${formatNumberFa(asset.karat, { maxDecimals: 1 })}`);
    }
    if (asset.coinCount !== null && asset.coinCount > 0) {
      parts.push(`${formatNumberFa(asset.coinCount)} سکه`);
    }
    return parts.join(' · ') || '—';
  }
  if (asset.type === 'dollar') {
    return asset.currencyAmount !== null
      ? `${formatNumberFa(asset.currencyAmount, { maxDecimals: 2 })} دلار`
      : '—';
  }
  if (asset.quantity !== null) {
    return `${formatNumberFa(asset.quantity, { maxDecimals: 2 })} ${asset.unitLabel || 'واحد'}`;
  }
  return '—';
}

function getTypeBadgeStyle(type: PropertyAssetType): string {
  switch (type) {
    case 'land':
      return 'border-emerald-200 bg-emerald-50 text-emerald-900';
    case 'building':
      return 'border-sky-200 bg-sky-50 text-sky-900';
    case 'unit':
      return 'border-indigo-200 bg-indigo-50 text-indigo-900';
    case 'commercial':
      return 'border-violet-200 bg-violet-50 text-violet-900';
    case 'gold':
      return 'border-amber-300 bg-amber-50 text-amber-900';
    case 'dollar':
      return 'border-teal-200 bg-teal-50 text-teal-900';
    default:
      return 'border-slate-200 bg-slate-100 text-slate-800';
  }
}

export function PropertiesView() {
  const { user, getAuthHeaders } = useAuth();
  const { builderCurrency, isWorkspaceAdmin } = useWorkspace();

  const [checkingStatus, setCheckingStatus] = useState(true);
  const [configured, setConfigured] = useState(true);
  const [unlocked, setUnlocked] = useState(false);
  const [expiresAt, setExpiresAt] = useState<number | null>(null);
  const [remainingMs, setRemainingMs] = useState<number>(0);
  const [expiredNotice, setExpiredNotice] = useState(false);

  const vaultTokenRef = useRef<string | null>(null);

  // Setup / Unlock form state
  const [unlockPassword, setUnlockPassword] = useState('');
  const [showUnlockPassword, setShowUnlockPassword] = useState(false);
  const [setupPassword, setSetupPassword] = useState('');
  const [setupConfirmPassword, setSetupConfirmPassword] = useState('');
  const [showSetupPassword, setShowSetupPassword] = useState(false);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // Unlocked data state (strictly wiped on lock/expiry)
  const [assets, setAssets] = useState<PropertyAsset[]>([]);
  const [summary, setSummary] = useState<PropertyPortfolioSummary | null>(null);
  const [loadingAssets, setLoadingAssets] = useState(false);
  const [dataError, setDataError] = useState<string | null>(null);

  const [typeFilter, setTypeFilter] = useState<'all' | PropertyAssetType>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Modals
  const [assetModalOpen, setAssetModalOpen] = useState(false);
  const [editingAsset, setEditingAsset] = useState<PropertyAsset | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [passwordModalOpen, setPasswordModalOpen] = useState(false);

  const buildVaultHeaders = useCallback(
    (includeJson = false): Record<string, string> => {
      const headers: Record<string, string> = { ...getAuthHeaders() };
      if (includeJson) headers['Content-Type'] = 'application/json';
      if (vaultTokenRef.current) {
        headers['x-properties-token'] = vaultTokenRef.current;
      }
      return headers;
    },
    [getAuthHeaders]
  );

  const wipeUnlockedState = useCallback((opts?: { expired?: boolean }) => {
    vaultTokenRef.current = null;
    setUnlocked(false);
    setExpiresAt(null);
    setRemainingMs(0);
    setAssets([]);
    setSummary(null);
    setAssetModalOpen(false);
    setEditingAsset(null);
    setConfirmDeleteId(null);
    if (opts?.expired) {
      setExpiredNotice(true);
    }
  }, []);

  const loadPropertyData = useCallback(async () => {
    setLoadingAssets(true);
    setDataError(null);
    try {
      const res = await fetch('/api/properties', {
        credentials: 'include',
        cache: 'no-store',
        headers: buildVaultHeaders(),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 403 && data?.locked) {
        if (data.configured === false) setConfigured(false);
        wipeUnlockedState({ expired: Boolean(data.expired) });
        return;
      }
      if (!res.ok) {
        throw new Error(data?.error || 'دریافت فهرست املاک انجام نشد.');
      }
      setAssets(Array.isArray(data.assets) ? data.assets : []);
      setSummary(data.summary ?? null);
      if (typeof data.expiresAt === 'number') {
        setExpiresAt(data.expiresAt);
        setRemainingMs(Math.max(0, data.expiresAt - Date.now()));
      }
    } catch (err: unknown) {
      setDataError(
        err instanceof Error ? err.message : 'خطا در بارگذاری دارایی‌ها.'
      );
    } finally {
      setLoadingAssets(false);
    }
  }, [buildVaultHeaders, wipeUnlockedState]);

  const checkVaultStatus = useCallback(async () => {
    setCheckingStatus(true);
    setAuthError(null);
    try {
      const res = await fetch('/api/properties/status', {
        credentials: 'include',
        cache: 'no-store',
        headers: buildVaultHeaders(),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setAuthError(data?.error || 'بررسی وضعیت بخش املاک انجام نشد.');
        return;
      }

      const isConfigured = data.configured !== false;
      setConfigured(isConfigured);
      if (isConfigured && data.unlocked && typeof data.expiresAt === 'number') {
        setUnlocked(true);
        setExpiresAt(data.expiresAt);
        setRemainingMs(Math.max(0, data.expiresAt - Date.now()));
        setExpiredNotice(false);
        await loadPropertyData();
      } else {
        wipeUnlockedState({ expired: Boolean(data.expired) });
      }
    } catch {
      setAuthError('خطا در برقراری ارتباط با سرور.');
    } finally {
      setCheckingStatus(false);
    }
  }, [buildVaultHeaders, loadPropertyData, wipeUnlockedState]);

  useEffect(() => {
    void checkVaultStatus();
  }, [checkVaultStatus]);

  // Strict 10-minute session countdown timer
  useEffect(() => {
    if (!unlocked || !expiresAt) return;
    const updateTick = () => {
      const diff = expiresAt - Date.now();
      if (diff <= 0) {
        wipeUnlockedState({ expired: true });
      } else {
        setRemainingMs(diff);
      }
    };
    updateTick();
    const timer = setInterval(updateTick, 1000);
    return () => clearInterval(timer);
  }, [unlocked, expiresAt, wipeUnlockedState]);

  const handleSetupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    if (setupPassword.length < 6) {
      setAuthError('رمز عبور بخش املاک باید حداقل ۶ کاراکتر باشد.');
      return;
    }
    if (setupPassword !== setupConfirmPassword) {
      setAuthError('رمز عبور و تکرار آن یکسان نیستند.');
      return;
    }

    setAuthLoading(true);
    try {
      const res = await fetch('/api/properties/password', {
        method: 'POST',
        credentials: 'include',
        headers: buildVaultHeaders(true),
        body: JSON.stringify({
          mode: 'setup',
          newPassword: setupPassword,
          confirmPassword: setupConfirmPassword,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.unlocked) {
        setAuthError(data?.error || 'تنظیم رمز عبور انجام نشد.');
        return;
      }

      if (typeof data.token === 'string' && data.token) {
        vaultTokenRef.current = data.token;
      }
      setConfigured(true);
      setUnlocked(true);
      setExpiredNotice(false);
      setSetupPassword('');
      setSetupConfirmPassword('');
      if (typeof data.expiresAt === 'number') {
        setExpiresAt(data.expiresAt);
        setRemainingMs(Math.max(0, data.expiresAt - Date.now()));
      }
      await loadPropertyData();
    } catch {
      setAuthError('خطا در برقراری ارتباط با سرور.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleUnlockSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    if (!unlockPassword) {
      setAuthError('لطفاً رمز عبور بخش املاک و دارایی‌ها را وارد کنید.');
      return;
    }

    setAuthLoading(true);
    try {
      const res = await fetch('/api/properties/unlock', {
        method: 'POST',
        credentials: 'include',
        headers: buildVaultHeaders(true),
        body: JSON.stringify({ password: unlockPassword }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.unlocked) {
        if (data?.configured === false) setConfigured(false);
        setAuthError(data?.error || 'رمز عبور نادرست است.');
        return;
      }

      if (typeof data.token === 'string' && data.token) {
        vaultTokenRef.current = data.token;
      }
      setUnlocked(true);
      setExpiredNotice(false);
      setUnlockPassword('');
      if (typeof data.expiresAt === 'number') {
        setExpiresAt(data.expiresAt);
        setRemainingMs(Math.max(0, data.expiresAt - Date.now()));
      }
      await loadPropertyData();
    } catch {
      setAuthError('خطا در برقراری ارتباط با سرور.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleManualLock = async () => {
    try {
      await fetch('/api/properties/lock', {
        method: 'POST',
        credentials: 'include',
        headers: buildVaultHeaders(),
      });
    } catch {
      // Wipe client state regardless
    }
    setExpiredNotice(false);
    wipeUnlockedState();
  };

  const handleSaveAsset = async (
    payload: Record<string, unknown>
  ): Promise<string | null> => {
    try {
      const targetUrl = editingAsset
        ? `/api/properties/${editingAsset.id}`
        : '/api/properties';
      const method = editingAsset ? 'PATCH' : 'POST';
      const res = await fetch(targetUrl, {
        method,
        credentials: 'include',
        headers: buildVaultHeaders(true),
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 403 && data?.locked) {
        wipeUnlockedState({ expired: Boolean(data.expired) });
        return data?.error || 'نشست بخش املاک منقضی شده است.';
      }
      if (!res.ok || !data?.asset) {
        return data?.error || 'ذخیره اطلاعات دارایی انجام نشد.';
      }

      const saved = data.asset as PropertyAsset;
      setAssets((prev) =>
        editingAsset
          ? prev.map((item) => (item.id === saved.id ? saved : item))
          : [saved, ...prev]
      );
      if (data.summary) {
        setSummary(data.summary);
      }
      return null;
    } catch {
      return 'خطا در برقراری ارتباط با سرور.';
    }
  };

  const handleDeleteAsset = async (assetId: number) => {
    setDataError(null);
    try {
      const res = await fetch(`/api/properties/${assetId}`, {
        method: 'DELETE',
        credentials: 'include',
        headers: buildVaultHeaders(),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 403 && data?.locked) {
        wipeUnlockedState({ expired: Boolean(data.expired) });
        return;
      }
      if (!res.ok) {
        setDataError(data?.error || 'حذف دارایی انجام نشد.');
        return;
      }

      setAssets((prev) => prev.filter((item) => item.id !== assetId));
      if (data.summary) {
        setSummary(data.summary);
      }
      setConfirmDeleteId(null);
    } catch {
      setDataError('خطا در حذف دارایی.');
    }
  };

  const filteredAssets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return assets.filter((item) => {
      if (typeFilter !== 'all' && item.type !== typeFilter) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        getPropertyTypeLabel(item.type).toLowerCase().includes(q) ||
        item.locationOrHolder.toLowerCase().includes(q) ||
        item.notes.toLowerCase().includes(q)
      );
    });
  }, [assets, typeFilter, searchQuery]);

  if (!isWorkspaceAdmin || user?.actorType !== 'builder_admin') {
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50 p-8 text-center">
        <ShieldCheck className="mx-auto h-9 w-9 text-amber-700" />
        <h2 className="mt-3 text-base font-bold text-slate-900">
          دسترسی محدود به مدیر اصلی مجموعه
        </h2>
        <p className="mt-1 text-xs leading-6 text-slate-600">
          مشاهده و مدیریت املاک و دارایی‌ها فقط برای مدیر مجموعه (ادمین) مجاز است.
        </p>
      </div>
    );
  }

  if (checkingStatus) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-xs font-medium text-slate-600">
        در حال بررسی وضعیت امنیتی بخش املاک و دارایی‌ها...
      </div>
    );
  }

  // State 1 & 2: Unconfigured or Locked (Zero property data loaded or rendered)
  if (!configured || !unlocked) {
    return (
      <div className="mx-auto max-w-md py-6">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-5">
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-slate-900 text-white">
              <Lock className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-extrabold text-slate-900">
                {!configured
                  ? 'تنظیم رمز عبور بخش املاک و دارایی‌ها'
                  : 'بخش محرمانه املاک و دارایی‌ها قفل است'}
              </h1>
              <p className="mt-1 text-xs leading-5 text-slate-500">
                {!configured
                  ? 'برای حفاظت از اطلاعات زمین‌ها، ساختمان‌ها، واحدها، طلا و ارز، یک رمز عبور اختصاصی تعیین کنید.'
                  : 'اطلاعات املاک و دارایی‌ها تا پیش از وارد کردن رمز عبور از سرور بارگذاری نمی‌شوند. پس از ورود، دسترسی به مدت ۱۰ دقیقه فعال می‌ماند.'}
              </p>
            </div>
          </div>

          {expiredNotice && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-medium text-amber-900">
              نشست ۱۰ دقیقه‌ای شما به پایان رسید و اطلاعات برای امنیت بیشتر پاک شد. لطفاً دوباره رمز عبور را وارد کنید.
            </div>
          )}

          {authError && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-800">
              {authError}
            </div>
          )}

          {!configured ? (
            <form onSubmit={handleSetupSubmit} className="space-y-4">
              <div>
                <label
                  htmlFor="vault-setup-password"
                  className="block text-xs font-semibold text-slate-700"
                >
                  رمز عبور اختصاصی بخش املاک *
                </label>
                <div className="relative mt-1.5">
                  <input
                    id="vault-setup-password"
                    type={showSetupPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    dir="ltr"
                    value={setupPassword}
                    onChange={(e) => setSetupPassword(e.target.value)}
                    disabled={authLoading}
                    placeholder="حداقل ۶ کاراکتر"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 pl-9 text-sm text-slate-900 focus:border-sky-700 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowSetupPassword((v) => !v)}
                    aria-label={showSetupPassword ? 'مخفی کردن' : 'نمایش'}
                    className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                  >
                    {showSetupPassword ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>

              <div>
                <label
                  htmlFor="vault-setup-confirm"
                  className="block text-xs font-semibold text-slate-700"
                >
                  تکرار رمز عبور *
                </label>
                <input
                  id="vault-setup-confirm"
                  type={showSetupPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  dir="ltr"
                  value={setupConfirmPassword}
                  onChange={(e) => setSetupConfirmPassword(e.target.value)}
                  disabled={authLoading}
                  placeholder="تکرار رمز عبور"
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 focus:border-sky-700 focus:outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={authLoading}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-60"
              >
                <Unlock className="h-4 w-4" />
                {authLoading ? 'در حال ثبت...' : 'تنظیم رمز و ورود (۱۰ دقیقه)'}
              </button>
            </form>
          ) : (
            <div className="space-y-4">
              <form onSubmit={handleUnlockSubmit} className="space-y-4">
                <div>
                  <label
                    htmlFor="vault-unlock-password"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    رمز عبور اختصاصی بخش املاک
                  </label>
                  <div className="relative mt-1.5">
                    <input
                      id="vault-unlock-password"
                      type={showUnlockPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      dir="ltr"
                      value={unlockPassword}
                      onChange={(e) => setUnlockPassword(e.target.value)}
                      disabled={authLoading}
                      placeholder="رمز عبور بخش را وارد کنید"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 pl-9 text-sm text-slate-900 focus:border-sky-700 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowUnlockPassword((v) => !v)}
                      aria-label={showUnlockPassword ? 'مخفی کردن' : 'نمایش'}
                      className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                    >
                      {showUnlockPassword ? (
                        <EyeOff className="h-4 w-4" />
                      ) : (
                        <Eye className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={authLoading}
                  className="flex w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-60"
                >
                  <Unlock className="h-4 w-4" />
                  {authLoading ? 'در حال بررسی...' : 'مشاهده اطلاعات (۱۰ دقیقه)'}
                </button>
              </form>

              <div className="border-t border-slate-100 pt-3 text-center">
                <button
                  type="button"
                  onClick={() => setPasswordModalOpen(true)}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-800 hover:underline"
                >
                  <KeyRound className="h-3.5 w-3.5" />
                  تغییر رمز عبور اختصاصی این بخش
                </button>
              </div>
            </div>
          )}
        </div>

        <PropertiesVaultPasswordModal
          open={passwordModalOpen}
          vaultToken={vaultTokenRef.current}
          onClose={() => setPasswordModalOpen(false)}
          onPasswordChanged={({ token, expiresAt: nextExp }) => {
            if (token) vaultTokenRef.current = token;
            if (nextExp) {
              setUnlocked(true);
              setExpiredNotice(false);
              setExpiresAt(nextExp);
              setRemainingMs(Math.max(0, nextExp - Date.now()));
              void loadPropertyData();
            }
          }}
        />
      </div>
    );
  }

  const activeBreakdowns =
    summary?.breakdownByType.filter((item) => item.count > 0) ?? [];

  return (
    <div className="space-y-5">
      {/* Top Security & Actions Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4">
        <div>
          <h1 className="text-base font-extrabold text-slate-900">
            مدیریت املاک و دارایی‌ها
          </h1>
          <p className="mt-0.5 text-xs text-slate-500">
            ثبت زمین، ساختمان، واحد، ملک تجاری، طلا و ارز جهت برآورد سرمایه و تصمیم‌گیری آتی
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            aria-label="زمان باقی‌مانده نشست بخش املاک"
            className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-900 tabular-nums"
          >
            <Clock className="h-3.5 w-3.5" />
            <span>قفل خودکار: {formatVaultCountdown(remainingMs)}</span>
          </div>

          <button
            type="button"
            onClick={() => setPasswordModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <KeyRound className="h-3.5 w-3.5" />
            تغییر رمز صفحه
          </button>

          <button
            type="button"
            onClick={handleManualLock}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <Lock className="h-3.5 w-3.5" />
            قفل فوری
          </button>

          <button
            type="button"
            onClick={() => {
              setEditingAsset(null);
              setAssetModalOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4" />
            ثبت ملک / دارایی جدید
          </button>
        </div>
      </div>

      {dataError && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-medium text-red-800">
          {dataError}
        </div>
      )}

      {/* Top Simple Portfolio Value Report */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="lg:col-span-5 rounded-xl border border-slate-200 bg-slate-900 p-5 text-white">
          <div className="text-xs font-semibold text-slate-300">
            گزارش مجموع ارزش کل املاک و دارایی‌ها
          </div>
          <div className="mt-2 text-2xl font-extrabold tabular-nums">
            {formatCurrencyValue(summary?.totalValue ?? 0, builderCurrency)}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-300 tabular-nums">
            <span>تعداد کل اقلام: {formatNumberFa(summary?.totalCount ?? 0)} مورد</span>
            {(summary?.totalPurchaseValue ?? 0) > 0 && (
              <span>
                بهای خرید ثبت‌شده:{' '}
                {formatCurrencyValue(
                  summary?.totalPurchaseValue ?? 0,
                  builderCurrency
                )}
              </span>
            )}
          </div>
        </div>

        <div className="lg:col-span-7 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>مجموع متراژ املاک</span>
              <Building2 className="h-4 w-4 text-sky-700" />
            </div>
            <div className="mt-2 text-lg font-extrabold text-slate-900 tabular-nums">
              {formatNumberFa(summary?.totalRealEstateSqm ?? 0, { maxDecimals: 2 })} متر مربع
            </div>
            <div className="mt-1 text-[11px] text-slate-500">
              زمین، ساختمان، واحد و تجاری
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>مجموع وزن طلا</span>
              <Coins className="h-4 w-4 text-amber-600" />
            </div>
            <div className="mt-2 text-lg font-extrabold text-slate-900 tabular-nums">
              {formatNumberFa(summary?.totalGoldGrams ?? 0, { maxDecimals: 3 })} گرم
            </div>
            <div className="mt-1 text-[11px] text-slate-500">
              طلای آب‌شده، سکه و زینتی
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>مجموع دارایی دلار</span>
              <DollarSign className="h-4 w-4 text-teal-700" />
            </div>
            <div className="mt-2 text-lg font-extrabold text-slate-900 tabular-nums">
              {formatNumberFa(summary?.totalDollarAmount ?? 0, { maxDecimals: 2 })} دلار
            </div>
            <div className="mt-1 text-[11px] text-slate-500">
              ذخیره ارزی ثبت‌شده
            </div>
          </div>
        </div>
      </div>

      {/* Category Breakdown Strip */}
      {activeBreakdowns.length > 0 && (
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="mb-3 text-xs font-bold text-slate-800">
            تفکیک ارزش بر اساس نوع دارایی
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {activeBreakdowns.map((item) => (
              <div
                key={item.type}
                className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 space-y-1.5"
              >
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-slate-900">
                    {item.label} ({formatNumberFa(item.count)})
                  </span>
                  <span className="font-semibold text-slate-600 tabular-nums">
                    {formatNumberFa(item.sharePercent, { maxDecimals: 1 })}٪
                  </span>
                </div>
                <div className="text-xs font-extrabold text-slate-900 tabular-nums">
                  {formatCurrencyValue(item.totalValue, builderCurrency)}
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                  <div
                    className="h-full rounded-full bg-slate-800"
                    style={{ width: `${Math.min(100, item.sharePercent)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Filter & Search Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setTypeFilter('all')}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
              typeFilter === 'all'
                ? 'bg-slate-900 text-white'
                : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
            }`}
          >
            همه ({formatNumberFa(assets.length)})
          </button>
          {PROPERTY_TYPE_DEFINITIONS.map((def) => {
            const count =
              summary?.breakdownByType.find((b) => b.type === def.id)?.count ??
              0;
            return (
              <button
                key={def.id}
                type="button"
                onClick={() => setTypeFilter(def.id)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                  typeFilter === def.id
                    ? 'bg-slate-900 text-white'
                    : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                }`}
              >
                {def.label} ({formatNumberFa(count)})
              </button>
            );
          })}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="جستجو در عنوان، موقعیت یا توضیحات..."
            className="w-full rounded-lg border border-slate-300 bg-white py-1.5 pr-8 pl-3 text-xs text-slate-900 focus:border-sky-700 focus:outline-none"
          />
        </div>
      </div>

      {/* Assets List */}
      {loadingAssets ? (
        <div className="space-y-3">
          {[1, 2, 3].map((n) => (
            <div
              key={n}
              className="h-24 animate-pulse rounded-xl border border-slate-200 bg-white"
            />
          ))}
        </div>
      ) : filteredAssets.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center">
          <p className="text-sm font-bold text-slate-800">
            {assets.length === 0
              ? 'هنوز ملک یا دارایی‌ای ثبت نشده است.'
              : 'موردی مطابق فیلتر انتخاب‌شده یافت نشد.'}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            برای ثبت زمین، ساختمان، واحد، ملک تجاری، طلا یا دلار از دکمهٔ «ثبت ملک / دارایی جدید» استفاده کنید.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredAssets.map((asset) => (
            <article
              key={asset.id}
              data-property-id={asset.id}
              className="rounded-xl border border-slate-200 bg-white p-4"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`rounded-md border px-2 py-0.5 text-[11px] font-bold ${getTypeBadgeStyle(asset.type)}`}
                    >
                      {getPropertyTypeLabel(asset.type)}
                    </span>
                    <h3 className="text-sm font-extrabold text-slate-900">
                      {asset.title}
                    </h3>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600 tabular-nums">
                    <span className="font-semibold text-slate-800">
                      {renderAssetPrimaryMetric(asset)}
                    </span>
                    {asset.floorsOrUnitNo && (
                      <span>· {asset.floorsOrUnitNo}</span>
                    )}
                    {asset.documentStatus && (
                      <span>· {asset.documentStatus}</span>
                    )}
                    {asset.locationOrHolder && (
                      <span>· محل: {asset.locationOrHolder}</span>
                    )}
                    {asset.acquisitionDateJalali && (
                      <span>
                        · تاریخ: {formatJalaliDisplay(asset.acquisitionDateJalali)}
                      </span>
                    )}
                  </div>

                  {asset.notes && (
                    <p className="text-xs leading-5 text-slate-500">
                      {asset.notes}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-3 shrink-0">
                  <div className="text-left tabular-nums">
                    <div className="text-[11px] text-slate-500">
                      ارزش تخمینی
                    </div>
                    <div className="text-sm font-extrabold text-slate-900">
                      {formatCurrencyValue(
                        asset.estimatedTotalValue,
                        builderCurrency
                      )}
                    </div>
                    {asset.purchaseValue !== null && (
                      <div className="text-[11px] text-slate-500">
                        خرید:{' '}
                        {formatCurrencyValue(
                          asset.purchaseValue,
                          builderCurrency
                        )}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingAsset(asset);
                        setAssetModalOpen(true);
                      }}
                      aria-label={`ویرایش ${asset.title}`}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      ویرایش
                    </button>

                    {confirmDeleteId === asset.id ? (
                      <>
                        <button
                          type="button"
                          onClick={() => void handleDeleteAsset(asset.id)}
                          className="rounded-lg bg-red-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-red-700"
                        >
                          تایید حذف
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
                        >
                          انصراف
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(asset.id)}
                        aria-label={`حذف ${asset.title}`}
                        className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        حذف
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      <PropertyAssetModal
        open={assetModalOpen}
        initialAsset={editingAsset}
        currency={builderCurrency}
        onClose={() => {
          setAssetModalOpen(false);
          setEditingAsset(null);
        }}
        onSave={handleSaveAsset}
      />

      <PropertiesVaultPasswordModal
        open={passwordModalOpen}
        vaultToken={vaultTokenRef.current}
        onClose={() => setPasswordModalOpen(false)}
        onPasswordChanged={({ token, expiresAt: nextExp }) => {
          if (token) vaultTokenRef.current = token;
          if (nextExp) {
            setExpiresAt(nextExp);
            setRemainingMs(Math.max(0, nextExp - Date.now()));
          }
        }}
      />
    </div>
  );
}
