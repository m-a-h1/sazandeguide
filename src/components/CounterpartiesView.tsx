'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  Contact,
  Edit3,
  FolderPlus,
  Layers,
  Plus,
  Search,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import type { Counterparty, CounterpartyCategory } from '../types/app';
import {
  DEFAULT_BUYER_CATEGORY_NAME,
  validateCounterpartyCategoryInput,
  validateCounterpartyInput,
} from '../utils/counterparties';
import { formatJalaliDisplay, toPersianDigits } from '../utils/jalali';
import { formatNumberFa } from '../utils/pricing';

interface CounterpartiesViewProps {
  externalCreateNonce?: number;
}

export function CounterpartiesView({
  externalCreateNonce = 0,
}: CounterpartiesViewProps) {
  const {
    counterparties,
    counterpartyCategories,
    checks,
    invoices,
    storageError,
    createCounterpartyCategory,
    updateCounterpartyCategory,
    deleteCounterpartyCategory,
    createCounterparty,
    updateCounterparty,
    deleteCounterparty,
  } = useWorkspace();

  const [activeTab, setActiveTab] = useState<'counterparties' | 'categories'>(
    'counterparties'
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');

  // Counterparty form modal
  const [cpModalOpen, setCpModalOpen] = useState(false);
  const [editingCp, setEditingCp] = useState<Counterparty | null>(null);
  const [cpFullName, setCpFullName] = useState('');
  const [cpPhone, setCpPhone] = useState('');
  const [cpBirthdayJalali, setCpBirthdayJalali] = useState('');
  const [cpAddress, setCpAddress] = useState('');
  const [cpNationalId, setCpNationalId] = useState('');
  const [cpCategoryIdRaw, setCpCategoryIdRaw] = useState('');
  const [cpDescription, setCpDescription] = useState('');
  const [cpError, setCpError] = useState<string | null>(null);
  const [cpSaving, setCpSaving] = useState(false);

  // Quick category inline creator inside Counterparty modal
  const [inlineCatOpen, setInlineCatOpen] = useState(false);
  const [inlineCatName, setInlineCatName] = useState('');
  const [inlineCatSaving, setInlineCatSaving] = useState(false);

  // Category form modal
  const [catModalOpen, setCatModalOpen] = useState(false);
  const [editingCat, setEditingCat] = useState<CounterpartyCategory | null>(
    null
  );
  const [catName, setCatName] = useState('');
  const [catDescription, setCatDescription] = useState('');
  const [catError, setCatError] = useState<string | null>(null);
  const [catSaving, setCatSaving] = useState(false);

  // Inline delete confirm (no window.confirm)
  const [pendingDeleteCp, setPendingDeleteCp] = useState<Counterparty | null>(
    null
  );
  const [pendingDeleteCat, setPendingDeleteCat] =
    useState<CounterpartyCategory | null>(null);
  const [reassignCategoryIdRaw, setReassignCategoryIdRaw] = useState('');
  const [deletingBusy, setDeletingBusy] = useState(false);

  const defaultCategoryId = useMemo(
    () =>
      counterpartyCategories.find(
        (c) => c.name.trim() === DEFAULT_BUYER_CATEGORY_NAME
      )?.id ??
      counterpartyCategories[0]?.id ??
      null,
    [counterpartyCategories]
  );

  useEffect(() => {
    if (cpModalOpen && !editingCp && !cpCategoryIdRaw && defaultCategoryId !== null) {
      setCpCategoryIdRaw(String(defaultCategoryId));
      setInlineCatOpen(false);
    }
  }, [cpModalOpen, editingCp, cpCategoryIdRaw, defaultCategoryId]);

  const openCreateCounterparty = () => {
    setEditingCp(null);
    setCpFullName('');
    setCpPhone('');
    setCpBirthdayJalali('');
    setCpAddress('');
    setCpNationalId('');
    setCpCategoryIdRaw(defaultCategoryId !== null ? String(defaultCategoryId) : '');
    setCpDescription('');
    setCpError(null);
    setInlineCatOpen(defaultCategoryId === null);
    setInlineCatName('');
    setCpModalOpen(true);
  };

  const lastNonceRef = React.useRef(externalCreateNonce);
  useEffect(() => {
    if (externalCreateNonce !== lastNonceRef.current) {
      lastNonceRef.current = externalCreateNonce;
      setEditingCp(null);
      setCpFullName('');
      setCpPhone('');
      setCpBirthdayJalali('');
      setCpAddress('');
      setCpNationalId('');
      setCpCategoryIdRaw(defaultCategoryId !== null ? String(defaultCategoryId) : '');
      setCpDescription('');
      setCpError(null);
      setInlineCatOpen(defaultCategoryId === null);
      setInlineCatName('');
      setCpModalOpen(true);
    }
  }, [externalCreateNonce, defaultCategoryId]);

  const openEditCounterparty = (cp: Counterparty) => {
    setEditingCp(cp);
    setCpFullName(cp.fullName);
    setCpPhone(cp.phone ?? '');
    setCpBirthdayJalali(cp.birthdayJalali ?? '');
    setCpAddress(cp.address ?? '');
    setCpNationalId(cp.nationalId ?? '');
    setCpCategoryIdRaw(cp.categoryId !== null ? String(cp.categoryId) : '');
    setCpDescription(cp.description);
    setCpError(null);
    setInlineCatOpen(false);
    setInlineCatName('');
    setCpModalOpen(true);
  };

  const openCreateCategory = () => {
    setEditingCat(null);
    setCatName('');
    setCatDescription('');
    setCatError(null);
    setCatModalOpen(true);
  };

  const openEditCategory = (cat: CounterpartyCategory) => {
    setEditingCat(cat);
    setCatName(cat.name);
    setCatDescription(cat.description);
    setCatError(null);
    setCatModalOpen(true);
  };

  // Activity count per counterparty from Treasury checks & invoices
  const activityCountByPartyId = useMemo(() => {
    const map = new Map<number, { checks: number; invoices: number }>();
    for (const chk of checks) {
      if (typeof chk.partyId === 'number') {
        const cur = map.get(chk.partyId) ?? { checks: 0, invoices: 0 };
        cur.checks += 1;
        map.set(chk.partyId, cur);
      }
    }
    for (const inv of invoices) {
      if (typeof inv.supplierId === 'number') {
        const cur = map.get(inv.supplierId) ?? { checks: 0, invoices: 0 };
        cur.invoices += 1;
        map.set(inv.supplierId, cur);
      }
    }
    return map;
  }, [checks, invoices]);

  const activeCounterpartiesCount = useMemo(
    () =>
      counterparties.filter((cp) => {
        const stats = activityCountByPartyId.get(cp.id);
        return Boolean(stats && (stats.checks > 0 || stats.invoices > 0));
      }).length,
    [counterparties, activityCountByPartyId]
  );

  const filteredCounterparties = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return counterparties.filter((cp) => {
      if (
        categoryFilter !== 'all' &&
        String(cp.categoryId ?? '') !== categoryFilter
      ) {
        return false;
      }
      if (!q) return true;
      return (
        cp.fullName.toLowerCase().includes(q) ||
        (cp.phone ?? '').toLowerCase().includes(q) ||
        (cp.address ?? '').toLowerCase().includes(q) ||
        (cp.nationalId ?? '').toLowerCase().includes(q) ||
        cp.categoryName.toLowerCase().includes(q) ||
        cp.description.toLowerCase().includes(q)
      );
    });
  }, [counterparties, categoryFilter, searchQuery]);

  const handleSaveInlineCategory = async () => {
    setCpError(null);
    const check = validateCounterpartyCategoryInput({
      name: inlineCatName,
      description: '',
    });
    if (!check.valid || !check.data) {
      setCpError(check.error || 'نام دسته‌بندی معتبر نیست.');
      return;
    }
    setInlineCatSaving(true);
    const created = await createCounterpartyCategory(check.data);
    setInlineCatSaving(false);
    if (created) {
      setCpCategoryIdRaw(String(created.id));
      setInlineCatName('');
      setInlineCatOpen(false);
    } else {
      setCpError('ایجاد دسته‌بندی با خطا روبه‌رو شد.');
    }
  };

  const handleSubmitCounterparty = async (e: React.FormEvent) => {
    e.preventDefault();
    setCpError(null);

    const validation = validateCounterpartyInput({
      fullName: cpFullName,
      categoryId: cpCategoryIdRaw ? Number(cpCategoryIdRaw) : 0,
      phone: cpPhone,
      birthdayJalali: cpBirthdayJalali,
      address: cpAddress,
      nationalId: cpNationalId,
      description: cpDescription,
    });
    if (!validation.valid || !validation.data) {
      setCpError(validation.error || 'اطلاعات طرف‌حساب معتبر نیست.');
      return;
    }

    setCpSaving(true);
    const ok = editingCp
      ? await updateCounterparty(editingCp.id, validation.data)
      : Boolean(await createCounterparty(validation.data));
    setCpSaving(false);

    if (ok) {
      setCpModalOpen(false);
      setEditingCp(null);
    } else {
      setCpError(storageError || 'ذخیرهٔ اطلاعات طرف‌حساب انجام نشد.');
    }
  };

  const handleSubmitCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    setCatError(null);

    const validation = validateCounterpartyCategoryInput({
      name: catName,
      description: catDescription,
    });
    if (!validation.valid || !validation.data) {
      setCatError(validation.error || 'اطلاعات دسته‌بندی معتبر نیست.');
      return;
    }

    setCatSaving(true);
    const ok = editingCat
      ? await updateCounterpartyCategory(editingCat.id, validation.data)
      : Boolean(await createCounterpartyCategory(validation.data));
    setCatSaving(false);

    if (ok) {
      setCatModalOpen(false);
      setEditingCat(null);
    } else {
      setCatError('ذخیرهٔ دسته‌بندی انجام نشد.');
    }
  };

  const handleConfirmDeleteCounterparty = async () => {
    if (!pendingDeleteCp) return;
    setDeletingBusy(true);
    await deleteCounterparty(pendingDeleteCp.id);
    setDeletingBusy(false);
    setPendingDeleteCp(null);
  };

  const handleConfirmDeleteCategory = async () => {
    if (!pendingDeleteCat) return;
    const count = pendingDeleteCat.counterpartyCount ?? 0;
    const targetId = reassignCategoryIdRaw
      ? Number(reassignCategoryIdRaw)
      : null;
    if (count > 0 && !targetId) return;

    setDeletingBusy(true);
    const ok = await deleteCounterpartyCategory(pendingDeleteCat.id, targetId);
    setDeletingBusy(false);
    if (ok) {
      setPendingDeleteCat(null);
      setReassignCategoryIdRaw('');
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5">
        <div>
          <h1 className="text-lg font-extrabold text-slate-900">
            طرف‌حساب‌ها، پیمانکاران و همکاران
          </h1>
          <p className="mt-1 text-xs leading-5 text-slate-500">
            ابتدا دسته‌بندی‌های دلخواه خود را بسازید و سپس اشخاص و شرکت‌هایی که با آن‌ها کار می‌کنید را ثبت کنید تا در چک‌ها و فاکتورهای خزانه‌داری انتخاب شوند.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={openCreateCategory}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <FolderPlus className="h-4 w-4 text-slate-600" />
            ساخت دسته‌بندی جدید
          </button>
          <button
            type="button"
            onClick={openCreateCounterparty}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            <UserPlus className="h-4 w-4" />
            ثبت طرف‌حساب جدید
          </button>
        </div>
      </div>

      {/* Inline Delete Confirmations */}
      {pendingDeleteCp && (
        <div
          role="alertdialog"
          aria-label="تأیید حذف طرف‌حساب"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 text-xs text-rose-950"
        >
          <div className="font-semibold">
            آیا از حذف «{pendingDeleteCp.fullName}» مطمئن هستید؟ سوابق چک‌ها و فاکتورهای قبلی این نام حفظ می‌شوند.
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={deletingBusy}
              onClick={() => setPendingDeleteCp(null)}
              className="rounded-lg border border-rose-300 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              انصراف
            </button>
            <button
              type="button"
              disabled={deletingBusy}
              onClick={handleConfirmDeleteCounterparty}
              className="rounded-lg bg-rose-800 px-3.5 py-1.5 font-semibold text-white hover:bg-rose-900 disabled:opacity-50 whitespace-nowrap"
            >
              {deletingBusy ? 'در حال حذف...' : 'تأیید و حذف'}
            </button>
          </div>
        </div>
      )}

      {pendingDeleteCat && (
        <div
          role="alertdialog"
          aria-label="تأیید حذف دسته‌بندی"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 text-xs text-rose-950"
        >
          <div className="space-y-1.5">
            <div className="font-semibold">
              آیا از حذف دسته‌بندی «{pendingDeleteCat.name}» مطمئن هستید؟
            </div>
            {(pendingDeleteCat.counterpartyCount ?? 0) > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <span>
                  این دسته‌بندی دارای{' '}
                  {formatNumberFa(pendingDeleteCat.counterpartyCount ?? 0)}{' '}
                  طرف‌حساب است؛ دسته‌بندی مقصد را انتخاب کنید:
                </span>
                <select
                  aria-label="انتخاب دسته‌بندی مقصد"
                  value={reassignCategoryIdRaw}
                  onChange={(e) => setReassignCategoryIdRaw(e.target.value)}
                  className="rounded-lg border border-rose-300 bg-white px-2.5 py-1 text-xs text-slate-900"
                >
                  <option value="">انتخاب کنید...</option>
                  {counterpartyCategories
                    .filter((c) => c.id !== pendingDeleteCat.id)
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                </select>
              </div>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={deletingBusy}
              onClick={() => {
                setPendingDeleteCat(null);
                setReassignCategoryIdRaw('');
              }}
              className="rounded-lg border border-rose-300 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              انصراف
            </button>
            <button
              type="button"
              disabled={
                deletingBusy ||
                ((pendingDeleteCat.counterpartyCount ?? 0) > 0 &&
                  !reassignCategoryIdRaw)
              }
              onClick={handleConfirmDeleteCategory}
              className="rounded-lg bg-rose-800 px-3.5 py-1.5 font-semibold text-white hover:bg-rose-900 disabled:opacity-50 whitespace-nowrap"
            >
              {deletingBusy ? 'در حال حذف...' : 'تأیید و حذف'}
            </button>
          </div>
        </div>
      )}

      {/* 3 Summary KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>کل طرف‌حساب‌ها و همکاران</span>
            <Contact className="h-4 w-4 text-slate-400" />
          </div>
          <div className="mt-2 text-2xl font-extrabold text-slate-900 tabular-nums">
            {formatNumberFa(counterparties.length)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            آماده انتخاب در چک‌ها و فاکتورها
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>دسته‌بندی‌های تعریف‌شده</span>
            <Layers className="h-4 w-4 text-slate-400" />
          </div>
          <div className="mt-2 text-2xl font-extrabold text-sky-900 tabular-nums">
            {formatNumberFa(counterpartyCategories.length)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            ساخته‌شده توسط شما برای تفکیک همکاری‌ها
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>طرف‌حساب‌های دارای تراکنش مالی</span>
            <UserPlus className="h-4 w-4 text-slate-400" />
          </div>
          <div className="mt-2 text-2xl font-extrabold text-emerald-900 tabular-nums">
            {formatNumberFa(activeCounterpartiesCount)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            متصل به چک یا فاکتور در خزانه‌داری
          </div>
        </div>
      </div>

      {/* Main Tabbed Panel */}
      <div className="rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveTab('counterparties')}
              className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-bold transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'counterparties'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <Contact className="h-4 w-4" />
              طرف‌حساب‌ها ({formatNumberFa(counterparties.length)})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('categories')}
              className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-bold transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'categories'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <Layers className="h-4 w-4" />
              دسته‌بندی‌ها ({formatNumberFa(counterpartyCategories.length)})
            </button>
          </div>
        </div>

        {activeTab === 'counterparties' ? (
          <div className="p-5 space-y-4">
            {/* Search & Category Filter */}
            <div className="flex flex-wrap items-center gap-3">
              <div className="relative flex-1 min-w-[220px]">
                <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  aria-label="جستجوی طرف‌حساب"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="جستجو بر اساس نام، شماره تماس، کد ملی، آدرس یا دسته‌بندی..."
                  className="w-full rounded-lg border border-slate-300 py-2 pl-3 pr-9 text-xs text-slate-900 focus:border-sky-700 focus:outline-none"
                />
              </div>

              <div className="w-full sm:w-56">
                <select
                  aria-label="فیلتر دسته‌بندی"
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-sky-700 focus:outline-none"
                >
                  <option value="all">همه دسته‌بندی‌ها</option>
                  {counterpartyCategories.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {counterparties.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/70 px-6 py-10 text-center space-y-3">
                <Contact className="mx-auto h-9 w-9 text-slate-400" />
                <div className="text-sm font-bold text-slate-800">
                  هنوز هیچ طرف‌حساب یا همکاری ثبت نشده است
                </div>
                <p className="mx-auto max-w-md text-xs leading-5 text-slate-500">
                  ابتدا یک دسته‌بندی (مانند پیمانکار، تأمین‌کننده مصالح، مهندس ناظر یا خریدار) بسازید و سپس طرف‌حساب‌ها را اضافه کنید.
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={openCreateCategory}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap"
                  >
                    <FolderPlus className="h-4 w-4" />
                    ۱. ساخت دسته‌بندی
                  </button>
                  <button
                    type="button"
                    onClick={openCreateCounterparty}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap"
                  >
                    <UserPlus className="h-4 w-4" />
                    ۲. ثبت اولین طرف‌حساب
                  </button>
                </div>
              </div>
            ) : filteredCounterparties.length === 0 ? (
              <div className="rounded-lg border border-slate-200 px-6 py-8 text-center text-xs text-slate-500">
                هیچ طرف‌حسابی مطابق جستجو یا فیلتر دسته‌بندی یافت نشد.
              </div>
            ) : (
              <>
                {/* Desktop Table */}
                <div className="hidden md:block overflow-x-auto rounded-lg border border-slate-200">
                  <table className="w-full text-right text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                      <tr>
                        <th className="px-4 py-2.5">نام کامل</th>
                        <th className="px-4 py-2.5">شماره تماس</th>
                        <th className="px-4 py-2.5">دسته‌بندی</th>
                        <th className="px-4 py-2.5">تولد / آدرس / توضیحات</th>
                        <th className="px-4 py-2.5">گردش در خزانه‌داری</th>
                        <th className="px-4 py-2.5 text-left">عملیات</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredCounterparties.map((cp) => {
                        const stats = activityCountByPartyId.get(cp.id);
                        return (
                          <tr key={cp.id} className="hover:bg-slate-50/70">
                            <td className="px-4 py-3">
                              <div className="font-bold text-slate-900">
                                {cp.fullName}
                              </div>
                              {cp.nationalId && (
                                <div className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
                                  کد ملی: {toPersianDigits(cp.nationalId)}
                                </div>
                              )}
                            </td>
                            <td className="px-4 py-3 font-semibold text-slate-800 tabular-nums" dir="ltr">
                              {cp.phone ? toPersianDigits(cp.phone) : '—'}
                            </td>
                            <td className="px-4 py-3 font-medium text-sky-900">
                              {cp.categoryName || '—'}
                            </td>
                            <td className="px-4 py-3 text-slate-600 max-w-md space-y-0.5">
                              {cp.birthdayJalali && (
                                <div className="text-[11px] text-slate-700 tabular-nums">
                                  تاریخ تولد: {formatJalaliDisplay(cp.birthdayJalali)}
                                </div>
                              )}
                              {cp.address && (
                                <div className="text-[11px] text-slate-600">
                                  آدرس: {cp.address}
                                </div>
                              )}
                              {cp.description && (
                                <div className="text-[11px] text-slate-500">
                                  {cp.description}
                                </div>
                              )}
                              {!cp.birthdayJalali && !cp.address && !cp.description && '—'}
                            </td>
                            <td className="px-4 py-3 text-[11px] text-slate-600 tabular-nums">
                              {stats
                                ? `${formatNumberFa(stats.checks)} چک · ${formatNumberFa(stats.invoices)} فاکتور`
                                : 'بدون تراکنش'}
                            </td>
                            <td className="px-4 py-3 text-left">
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => openEditCounterparty(cp)}
                                  aria-label={`ویرایش ${cp.fullName}`}
                                  className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                                >
                                  <Edit3 className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setPendingDeleteCp(cp)}
                                  aria-label={`حذف ${cp.fullName}`}
                                  className="rounded-lg p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-700"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Mobile Cards */}
                <div className="space-y-3 md:hidden">
                  {filteredCounterparties.map((cp) => {
                    const stats = activityCountByPartyId.get(cp.id);
                    return (
                      <div
                        key={cp.id}
                        className="rounded-lg border border-slate-200 bg-white p-3.5 space-y-1.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-sm font-bold text-slate-900">
                              {cp.fullName}
                            </div>
                            <div className="mt-0.5 text-xs text-sky-900 font-medium">
                              {cp.categoryName || 'بدون دسته‌بندی'}
                              <span aria-hidden="true" className="mx-1.5 text-slate-300">
                                ·
                              </span>
                              <span className="text-slate-500 tabular-nums">
                                {stats
                                  ? `${formatNumberFa(stats.checks)} چک · ${formatNumberFa(stats.invoices)} فاکتور`
                                  : 'بدون تراکنش'}
                              </span>
                            </div>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => openEditCounterparty(cp)}
                              aria-label={`ویرایش ${cp.fullName}`}
                              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
                            >
                              <Edit3 className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setPendingDeleteCp(cp)}
                              aria-label={`حذف ${cp.fullName}`}
                              className="rounded-lg p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-700"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </div>
                        <div className="mt-0.5 text-xs text-slate-700 font-semibold tabular-nums" dir="ltr">
                          {cp.phone ? toPersianDigits(cp.phone) : 'شماره تماس ثبت نشده'}
                        </div>
                        {cp.birthdayJalali && (
                          <div className="text-[11px] text-slate-600 tabular-nums">
                            تاریخ تولد: {formatJalaliDisplay(cp.birthdayJalali)}
                          </div>
                        )}
                        {cp.address && (
                          <p className="text-xs leading-5 text-slate-600">
                            آدرس: {cp.address}
                          </p>
                        )}
                        {cp.description && (
                          <p className="text-xs leading-5 text-slate-500">
                            {cp.description}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        ) : (
          <div className="p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-slate-600">
                دسته‌بندی‌های ایجادشده در این بخش هنگام ثبت طرف‌حساب‌های جدید قابل انتخاب خواهند بود.
              </p>
              <button
                type="button"
                onClick={openCreateCategory}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap shrink-0"
              >
                <Plus className="h-3.5 w-3.5" />
                ایجاد دسته‌بندی جدید
              </button>
            </div>

            {counterpartyCategories.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/70 px-6 py-10 text-center space-y-3">
                <Layers className="mx-auto h-9 w-9 text-slate-400" />
                <div className="text-sm font-bold text-slate-800">
                  هنوز هیچ دسته‌بندی‌ای ایجاد نشده است
                </div>
                <p className="text-xs text-slate-500">
                  برای گروه‌بندی همکاران (مثلاً «پیمانکاران»، «تأمین‌کنندگان»، «خریداران») یک دسته‌بندی جدید بسازید.
                </p>
                <button
                  type="button"
                  onClick={openCreateCategory}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap"
                >
                  <Plus className="h-4 w-4" />
                  ایجاد اولین دسته‌بندی
                </button>
              </div>
            ) : (
              <div className="overflow-x-auto rounded-lg border border-slate-200">
                <table className="w-full text-right text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                    <tr>
                      <th className="px-4 py-2.5">نام دسته‌بندی</th>
                      <th className="px-4 py-2.5">توضیحات</th>
                      <th className="px-4 py-2.5">تعداد طرف‌حساب</th>
                      <th className="px-4 py-2.5 text-left">عملیات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {counterpartyCategories.map((cat) => (
                      <tr key={cat.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3 font-bold text-slate-900">
                          {cat.name}
                        </td>
                        <td className="px-4 py-3 text-slate-600">
                          {cat.description || '—'}
                        </td>
                        <td className="px-4 py-3 tabular-nums text-slate-700 font-semibold">
                          {formatNumberFa(cat.counterpartyCount ?? 0)} مورد
                        </td>
                        <td className="px-4 py-3 text-left">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openEditCategory(cat)}
                              aria-label={`ویرایش دسته‌بندی ${cat.name}`}
                              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setPendingDeleteCat(cat);
                                const firstOther = counterpartyCategories.find(
                                  (c) => c.id !== cat.id
                                );
                                setReassignCategoryIdRaw(
                                  firstOther ? String(firstOther.id) : ''
                                );
                              }}
                              aria-label={`حذف دسته‌بندی ${cat.name}`}
                              className="rounded-lg p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-700"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Counterparty Create / Edit Modal */}
      {cpModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center overflow-hidden bg-slate-900/50 p-2.5 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="counterparty-modal-title"
        >
          <div className="flex max-h-[calc(100dvh-1.25rem)] sm:max-h-[calc(100dvh-2rem)] w-full max-w-xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-200 px-4 py-3.5 sm:px-6 sm:py-4">
              <h2
                id="counterparty-modal-title"
                className="text-base font-bold text-slate-900"
              >
                {editingCp ? 'ویرایش طرف‌حساب' : 'ثبت طرف‌حساب / همکار جدید'}
              </h2>
              <button
                type="button"
                onClick={() => setCpModalOpen(false)}
                aria-label="بستن فرم طرف‌حساب"
                className="shrink-0 rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSubmitCounterparty} className="flex-1 min-h-0 overflow-y-auto overscroll-contain space-y-4 p-4 sm:p-6">
              {cpError && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800">
                  {cpError}
                </div>
              )}

              <div>
                <label
                  htmlFor="cp-fullname"
                  className="block text-xs font-semibold text-slate-700"
                >
                  نام کامل / عنوان شخص یا شرکت{' '}
                  <span className="text-red-600">*</span>
                </label>
                <input
                  id="cp-fullname"
                  type="text"
                  value={cpFullName}
                  onChange={(e) => setCpFullName(e.target.value)}
                  placeholder="مثال: شرکت بتن شرق، مهندس محمد رضایی"
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-sky-700 focus:outline-none focus:ring-2 focus:ring-sky-700/20"
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="cp-phone"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    شماره تماس <span className="text-red-600">*</span>
                  </label>
                  <input
                    id="cp-phone"
                    type="tel"
                    dir="ltr"
                    value={cpPhone}
                    onChange={(e) => setCpPhone(e.target.value)}
                    placeholder="09123456789"
                    className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 tabular-nums focus:border-sky-700 focus:outline-none focus:ring-2 focus:ring-sky-700/20"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="cp-category"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      دسته‌بندی <span className="text-red-600">*</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => setInlineCatOpen((v) => !v)}
                      className="text-[11px] font-semibold text-sky-800 hover:underline whitespace-nowrap"
                    >
                      {inlineCatOpen
                        ? 'بستن'
                        : '+ دسته‌بندی جدید'}
                    </button>
                  </div>

                  <select
                    id="cp-category"
                    value={cpCategoryIdRaw}
                    onChange={(e) => setCpCategoryIdRaw(e.target.value)}
                    className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-sky-700 focus:outline-none"
                  >
                    <option value="">
                      {counterpartyCategories.length === 0
                        ? 'ابتدا یک دسته‌بندی بسازید...'
                        : 'دسته‌بندی را انتخاب کنید...'}
                    </option>
                    {counterpartyCategories.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {inlineCatOpen && (
                <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                  <input
                    type="text"
                    aria-label="نام دسته‌بندی جدید"
                    value={inlineCatName}
                    onChange={(e) => setInlineCatName(e.target.value)}
                    placeholder="نام دسته‌بندی جدید (مثال: تأمین‌کننده مصالح)"
                    className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-sky-700 focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={inlineCatSaving}
                    onClick={handleSaveInlineCategory}
                    className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    {inlineCatSaving ? 'در حال ثبت...' : 'ایجاد دسته'}
                  </button>
                </div>
              )}

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="cp-birthday"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    تاریخ تولد (اختیاری)
                  </label>
                  <input
                    id="cp-birthday"
                    type="text"
                    dir="ltr"
                    value={cpBirthdayJalali}
                    onChange={(e) => setCpBirthdayJalali(e.target.value)}
                    placeholder="1368/05/12"
                    className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 tabular-nums focus:border-sky-700 focus:outline-none focus:ring-2 focus:ring-sky-700/20"
                  />
                  <span className="mt-1 block text-[11px] text-slate-500">
                    قالب شمسی: سال/ماه/روز (مثال: ۱۳۶۸/۰۵/۱۲)
                  </span>
                </div>

                <div>
                  <label
                    htmlFor="cp-national-id"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    کد ملی / شناسه (اختیاری)
                  </label>
                  <input
                    id="cp-national-id"
                    type="text"
                    dir="ltr"
                    inputMode="numeric"
                    value={cpNationalId}
                    onChange={(e) => setCpNationalId(e.target.value)}
                    placeholder="0012345678"
                    className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 tabular-nums focus:border-sky-700 focus:outline-none focus:ring-2 focus:ring-sky-700/20"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="cp-address"
                  className="block text-xs font-semibold text-slate-700"
                >
                  آدرس (اختیاری)
                </label>
                <textarea
                  id="cp-address"
                  rows={2}
                  value={cpAddress}
                  onChange={(e) => setCpAddress(e.target.value)}
                  placeholder="نشانی کامل محل سکونت یا شرکت..."
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-sky-700 focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="cp-description"
                  className="block text-xs font-semibold text-slate-700"
                >
                  توضیحات (حوزه همکاری، شماره حساب یا یادداشت)
                </label>
                <textarea
                  id="cp-description"
                  rows={2}
                  value={cpDescription}
                  onChange={(e) => setCpDescription(e.target.value)}
                  placeholder="نوع قرارداد، توضیحات تکمیلی یا یادداشت..."
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-sky-700 focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2.5 border-t border-slate-200 pt-4">
                <button
                  type="button"
                  onClick={() => setCpModalOpen(false)}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  disabled={cpSaving}
                  className="rounded-lg bg-slate-900 px-5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  {cpSaving
                    ? 'در حال ذخیره...'
                    : editingCp
                      ? 'ذخیره تغییرات'
                      : 'ثبت طرف‌حساب'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Category Create / Edit Modal */}
      {catModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center overflow-hidden bg-slate-900/50 p-2.5 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="cp-category-modal-title"
        >
          <div className="flex max-h-[calc(100dvh-1.25rem)] sm:max-h-[calc(100dvh-2rem)] w-full max-w-md flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-200 px-4 py-3.5 sm:px-6 sm:py-4">
              <h2
                id="cp-category-modal-title"
                className="text-base font-bold text-slate-900"
              >
                {editingCat ? 'ویرایش دسته‌بندی' : 'ساخت دسته‌بندی جدید'}
              </h2>
              <button
                type="button"
                onClick={() => setCatModalOpen(false)}
                aria-label="بستن فرم دسته‌بندی"
                className="shrink-0 rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSubmitCategory} className="flex-1 min-h-0 overflow-y-auto overscroll-contain space-y-4 p-4 sm:p-6">
              {catError && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800">
                  {catError}
                </div>
              )}

              <div>
                <label
                  htmlFor="cp-cat-name"
                  className="block text-xs font-semibold text-slate-700"
                >
                  نام دسته‌بندی <span className="text-red-600">*</span>
                </label>
                <input
                  id="cp-cat-name"
                  type="text"
                  value={catName}
                  onChange={(e) => setCatName(e.target.value)}
                  placeholder="مثال: پیمانکار اجرایی، تأمین‌کننده، خریدار"
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-sky-700 focus:outline-none focus:ring-2 focus:ring-sky-700/20"
                />
              </div>

              <div>
                <label
                  htmlFor="cp-cat-desc"
                  className="block text-xs font-semibold text-slate-700"
                >
                  توضیحات دسته‌بندی
                </label>
                <textarea
                  id="cp-cat-desc"
                  rows={2}
                  value={catDescription}
                  onChange={(e) => setCatDescription(e.target.value)}
                  placeholder="شرح مختصر درباره این گروه همکاری..."
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-sky-700 focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2.5 border-t border-slate-200 pt-4">
                <button
                  type="button"
                  onClick={() => setCatModalOpen(false)}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  disabled={catSaving}
                  className="rounded-lg bg-slate-900 px-5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  {catSaving
                    ? 'در حال ذخیره...'
                    : editingCat
                      ? 'ذخیره تغییرات'
                      : 'ساخت دسته‌بندی'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
