'use client';

import React, { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronLeft,
  ClipboardList,
  Download,
  Edit3,
  Filter,
  GitBranch,
  Image as ImageIcon,
  ImageOff,
  LayoutDashboard,
  Layers,
  Plus,
  Search,
  Tag,
  Trash2,
} from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import type {
  AppSection,
  ExpenseImageAttachment,
  ExpenseItem,
  ExpenseUnitType,
} from '../types/app';
import {
  aggregateDetailedCategorySummaries,
  formatAggregatedWeight,
  formatDetailedQuantity,
  getUnitTypeLabel,
  groupDetailedExpensesByTag,
  isDetailedExpense,
  UNIT_TYPE_OPTIONS,
} from '../utils/detailedExpense';
import {
  formatJalaliDisplay,
  isJalaliInRange,
  normalizeDigits,
} from '../utils/jalali';
import {
  formatCurrencyValue,
  formatNumberFa,
  formatPercentFa,
} from '../utils/pricing';
import {
  computeCategoryTreeRollup,
  formatCategoryPathDisplay,
  getExpenseCategoryPath,
} from '../utils/categoryTree';
import {
  hasDistinctExpenseTitle,
  sortExpensesByMode,
  type ExpenseSortMode,
} from '../utils/expenseSorting';
import { createDetailedExpensesExportWorkbook } from '../utils/excelParser';
import { ConfirmModal } from './ConfirmModal';
import { ImageLightboxModal } from './ImageLightboxModal';
import { TagManagerModal } from './TagManagerModal';

interface DetailedExpensesViewProps {
  onOpenDetailedAdd: (defaultTagId?: number | null) => void;
  onOpenDetailedEdit: (expense: ExpenseItem) => void;
  onNavigate: (section: AppSection) => void;
}

export function DetailedExpensesView({
  onOpenDetailedAdd,
  onOpenDetailedEdit,
  onNavigate,
}: DetailedExpensesViewProps) {
  const {
    activeProject,
    projectCategories,
    projectExpenses,
    projectTags,
    deleteExpense,
    allowedSections,
  } = useWorkspace();

  const canNavigateDashboard = allowedSections.includes('dashboard');
  const canNavigateProjects = allowedSections.includes('projects');

  const [summaryScope, setSummaryScope] = useState<'detailed' | 'all'>(
    'detailed'
  );
  const [viewMode, setViewMode] = useState<'grouped' | 'flat'>('grouped');
  const [sortBy, setSortBy] = useState<ExpenseSortMode>('category');
  const [expandedTagIds, setExpandedTagIds] = useState<Record<number, boolean>>({});
  const [tagManagerOpen, setTagManagerOpen] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [filterCategory, setFilterCategory] = useState<string>('همه');
  const [filterSubcategory, setFilterSubcategory] = useState<string>('همه');
  const [filterTag, setFilterTag] = useState<string>('همه');
  const [filterUnitType, setFilterUnitType] = useState<
    'همه' | ExpenseUnitType
  >('همه');
  const [onlyWithPhotos, setOnlyWithPhotos] = useState(false);
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  const [expenseToDelete, setExpenseToDelete] = useState<ExpenseItem | null>(
    null
  );
  const [lightboxState, setLightboxState] = useState<{
    images: ExpenseImageAttachment[];
    index: number;
    title: string;
    dateJalali: string;
    categoryName: string;
    amount: number;
  } | null>(null);
  const [failedThumbKeys, setFailedThumbKeys] = useState<
    Record<string, boolean>
  >({});

  const detailedExpenses = useMemo(
    () =>
      sortExpensesByMode(
        projectExpenses.filter((e) => isDetailedExpense(e)),
        sortBy,
        projectCategories
      ),
    [projectExpenses, sortBy, projectCategories]
  );

  const categorySummary = useMemo(
    () =>
      aggregateDetailedCategorySummaries(projectExpenses, {
        includeGeneral: summaryScope === 'all',
      }),
    [projectExpenses, summaryScope]
  );

  const detailedParentShareMap = useMemo(() => {
    const scopeExpenses =
      summaryScope === 'all' ? projectExpenses : detailedExpenses;
    const rollup = computeCategoryTreeRollup(
      projectCategories,
      scopeExpenses.map((e) => ({
        expenseId: e.id,
        categoryName: e.categoryName,
        subcategory: e.subcategory,
        categoryPath: getExpenseCategoryPath(e),
        baseAmount: e.baseAmount,
        estimatedAmount: e.baseAmount,
      }))
    );
    return rollup.itemSharesByExpenseId;
  }, [projectCategories, projectExpenses, detailedExpenses, summaryScope]);

  const subcategoriesForFilter = useMemo(() => {
    const subs = new Set<string>();
    for (const item of detailedExpenses) {
      if (filterCategory === 'همه' || item.categoryName === filterCategory) {
        if (item.subcategory) subs.add(item.subcategory);
      }
    }
    return Array.from(subs);
  }, [detailedExpenses, filterCategory]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return detailedExpenses.filter((item) => {
      if (q) {
        const matchTitle = item.title.toLowerCase().includes(q);
        const matchDesc = (item.description ?? '').toLowerCase().includes(q);
        const matchCat = item.categoryName.toLowerCase().includes(q);
        const matchSub = item.subcategory.toLowerCase().includes(q);
        const matchTag = (item.tagName ?? '').toLowerCase().includes(q);
        const matchStep =
          (item.processStepTitle ?? '').toLowerCase().includes(q) ||
          (item.processStepKey ?? '').toLowerCase().includes(q);
        if (
          !matchTitle &&
          !matchDesc &&
          !matchCat &&
          !matchSub &&
          !matchTag &&
          !matchStep
        ) {
          return false;
        }
      }
      if (filterCategory !== 'همه' && item.categoryName !== filterCategory) {
        return false;
      }
      if (
        filterSubcategory !== 'همه' &&
        item.subcategory !== filterSubcategory
      ) {
        return false;
      }
      if (filterTag === 'untagged') {
        if (typeof item.tagId === 'number' && item.tagId > 0) return false;
      } else if (filterTag !== 'همه') {
        if (item.tagId !== Number(filterTag)) return false;
      }
      if (filterUnitType !== 'همه' && item.unitType !== filterUnitType) {
        return false;
      }
      if (
        onlyWithPhotos &&
        (!Array.isArray(item.images) || item.images.length === 0)
      ) {
        return false;
      }
      if (
        (dateFrom.trim() || dateTo.trim()) &&
        !isJalaliInRange(item.dateJalali, dateFrom, dateTo)
      ) {
        return false;
      }
      return true;
    });
  }, [
    detailedExpenses,
    searchQuery,
    filterCategory,
    filterSubcategory,
    filterTag,
    filterUnitType,
    onlyWithPhotos,
    dateFrom,
    dateTo,
  ]);

  const groupedByTag = useMemo(
    () =>
      groupDetailedExpensesByTag(
        filteredItems,
        projectTags,
        activeProject?.currency ?? 'تعیین‌نشده',
        { sortBy, categories: projectCategories }
      ),
    [filteredItems, projectTags, activeProject?.currency, sortBy, projectCategories]
  );

  const filteredTotalAmount = useMemo(
    () => filteredItems.reduce((sum, item) => sum + item.baseAmount, 0),
    [filteredItems]
  );

  const filteredPhotoCount = useMemo(
    () =>
      filteredItems.reduce(
        (sum, item) => sum + (Array.isArray(item.images) ? item.images.length : 0),
        0
      ),
    [filteredItems]
  );

  if (!activeProject) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-10 text-center">
        <ClipboardList className="mx-auto h-10 w-10 text-slate-400" />
        <h2 className="mt-3 text-base font-bold text-slate-900">
          پروژه‌ای انتخاب نشده است
        </h2>
        <p className="mt-1 text-sm text-slate-500">
          برای ثبت جزئیات هزینه‌ها، ابتدا یک پروژه انتخاب یا ایجاد کنید.
        </p>
        {canNavigateProjects && (
          <button
            type="button"
            onClick={() => onNavigate('projects')}
            className="mt-4 rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800"
          >
            مدیریت پروژه‌ها
          </button>
        )}
      </div>
    );
  }

  const hasActiveFilters = Boolean(
    searchQuery ||
      filterCategory !== 'همه' ||
      filterSubcategory !== 'همه' ||
      filterTag !== 'همه' ||
      filterUnitType !== 'همه' ||
      onlyWithPhotos ||
      dateFrom ||
      dateTo
  );

  const resetFilters = () => {
    setSearchQuery('');
    setFilterCategory('همه');
    setFilterSubcategory('همه');
    setFilterTag('همه');
    setFilterUnitType('همه');
    setOnlyWithPhotos(false);
    setDateFrom('');
    setDateTo('');
  };

  const toggleTagExpanded = (tagId: number) => {
    setExpandedTagIds((prev) => ({
      ...prev,
      [tagId]: !prev[tagId],
    }));
  };

  const handleExportExcel = () => {
    if (filteredItems.length === 0) return;
    const filterLabel = hasActiveFilters
      ? `ردیف‌های فیلترشده (${formatNumberFa(filteredItems.length)} از ${formatNumberFa(detailedExpenses.length)} ردیف)`
      : `همهٔ ردیف‌های جزئی (${formatNumberFa(filteredItems.length)} ردیف)`;

    const bytes = createDetailedExpensesExportWorkbook({
      projectName: activeProject.name,
      currency: activeProject.currency,
      areaSqm: activeProject.areaSqm,
      usefulAreaSqm: activeProject.usefulAreaSqm,
      items: filteredItems,
      allProjectExpenses: projectExpenses,
      tags: projectTags,
      filterLabel,
    });
    const blob = new Blob([bytes.buffer as ArrayBuffer], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `جزئیات-هزینه‌ها-${activeProject.name}.xlsx`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const renderExpenseRow = (item: ExpenseItem, indented: boolean) => {
    const imgs = Array.isArray(item.images) ? item.images : [];
    const path = getExpenseCategoryPath(item);
    const hasDistinctTitle = hasDistinctExpenseTitle(
      item.title,
      item.categoryName,
      path[0]
    );
    const displayLabel = hasDistinctTitle
      ? item.title.trim()
      : path[0] || item.categoryName;

    return (
      <tr
        key={item.id}
        className={`transition-colors align-top ${
          indented
            ? 'bg-slate-50/70 hover:bg-slate-100/70'
            : 'hover:bg-slate-50/80'
        }`}
      >
        <td
          className={`min-w-[340px] py-4 ${
            indented
              ? 'pr-9 pl-4 border-r-2 border-r-sky-700'
              : 'px-4'
          }`}
        >
          {/* Full categories first */}
          <div className="font-bold text-slate-900 text-sm whitespace-normal break-words leading-6">
            {path[0] || item.categoryName}
            {path.length > 1 && (
              <span className="font-medium text-slate-600 mr-1.5 text-xs whitespace-normal break-words">
                ({formatCategoryPathDisplay(path.slice(1))})
              </span>
            )}
          </div>

          {/* Description directly underneath category */}
          {item.description && (
            <p className="mt-2 text-xs leading-5 text-slate-600 bg-slate-50/80 rounded-lg p-2.5 border border-slate-200/60">
              {item.description}
            </p>
          )}

          {/* Metadata: distinct name (if present, before date), date, tag */}
          <div className="mt-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-slate-500 tabular-nums">
            {hasDistinctTitle && (
              <>
                <span className="font-semibold text-slate-800">
                  {item.title}
                </span>
                <span aria-hidden="true">·</span>
              </>
            )}
            <span>{formatJalaliDisplay(item.dateJalali)}</span>
            {!indented && item.tagName && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-semibold text-sky-900">
                  برچسب: {item.tagName}
                </span>
              </>
            )}
            {(item.processStepTitle || item.processStepKey) && (
              <>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1 font-semibold text-emerald-800">
                  <GitBranch className="h-3 w-3" />
                  مرحله: {item.processStepTitle || item.processStepKey}
                </span>
              </>
            )}
          </div>
        </td>

        <td className="px-3 py-4 tabular-nums">
          <div className="font-semibold text-slate-900">
            {formatDetailedQuantity(item)}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500">
            {getUnitTypeLabel(item.unitType)}
          </div>
        </td>

        <td className="px-3 py-3 text-slate-700 tabular-nums">
          {item.unitType === 'service' ? (
            <span className="text-slate-500">مبلغ کل خدمت</span>
          ) : typeof item.unitPrice === 'number' ? (
            formatCurrencyValue(item.unitPrice, activeProject.currency)
          ) : (
            '—'
          )}
        </td>

        <td className="px-3 py-3 font-bold text-slate-950 tabular-nums whitespace-nowrap">
          <div>{formatCurrencyValue(item.baseAmount, activeProject.currency)}</div>
          {(() => {
            const share = detailedParentShareMap.get(item.id);
            if (!share) return null;
            return (
              <div className="mt-0.5 text-[11px] font-medium text-sky-800">
                سهم از والد: {formatPercentFa(share.shareOfDirectParentBasePercent)}
              </div>
            );
          })()}
        </td>

        <td className="px-3 py-3">
          {imgs.length === 0 ? (
            <span className="text-slate-400">—</span>
          ) : (
            <div className="flex items-center gap-1.5">
              {imgs.slice(0, 3).map((img, idx) => (
                <button
                  key={img.key}
                  type="button"
                  onClick={() =>
                    setLightboxState({
                      images: imgs,
                      index: idx,
                      title: displayLabel,
                      dateJalali: item.dateJalali,
                      categoryName: item.categoryName,
                      amount: item.baseAmount,
                    })
                  }
                  aria-label={`مشاهده تصویر ${formatNumberFa(idx + 1)} از ${displayLabel}`}
                  className="h-9 w-9 overflow-hidden rounded-md border border-slate-200 bg-slate-100 hover:border-sky-600 shrink-0"
                >
                  {failedThumbKeys[img.key] ? (
                    <div className="flex h-full w-full items-center justify-center text-slate-400">
                      <ImageOff className="h-3.5 w-3.5" />
                    </div>
                  ) : (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={img.url}
                      alt={img.fileName}
                      referrerPolicy="no-referrer"
                      onError={() =>
                        setFailedThumbKeys((prev) => ({
                          ...prev,
                          [img.key]: true,
                        }))
                      }
                      className="h-full w-full object-cover"
                    />
                  )}
                </button>
              ))}
              {imgs.length > 3 && (
                <button
                  type="button"
                  onClick={() =>
                    setLightboxState({
                      images: imgs,
                      index: 3,
                      title: displayLabel,
                      dateJalali: item.dateJalali,
                      categoryName: item.categoryName,
                      amount: item.baseAmount,
                    })
                  }
                  className="text-[11px] font-semibold text-sky-800 hover:underline tabular-nums whitespace-nowrap"
                >
                  +{formatNumberFa(imgs.length - 3)}
                </button>
              )}
            </div>
          )}
        </td>

        <td className="px-3 py-3 text-left">
          <div className="inline-flex items-center gap-1">
            <button
              type="button"
              onClick={() => onOpenDetailedEdit(item)}
              aria-label={`ویرایش هزینه جزئی ${displayLabel}`}
              className="rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
            >
              <Edit3 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setExpenseToDelete(item)}
              aria-label={`حذف هزینه جزئی ${displayLabel}`}
              className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-700"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </td>
      </tr>
    );
  };

  return (
    <div className="space-y-6">
      {/* Header Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5">
        <div>
          <h1 className="text-lg font-bold text-slate-900">
            ثبت و گزارش جزئیات هزینه‌ها
          </h1>
          <p className="mt-0.5 text-xs text-slate-500">
            ثبت خریدها و خدمات بر اساس واحد (وزن، تعداد، متراژ، خدمات) به همراه تصاویر فاکتور و تجمیع اقلام مشابه زیر برچسب‌های قابل باز شدن.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => setTagManagerOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <Tag className="h-4 w-4" />
            مدیریت برچسب‌ها ({formatNumberFa(projectTags.length)})
          </button>

          {canNavigateDashboard && (
            <button
              type="button"
              onClick={() => onNavigate('dashboard')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <LayoutDashboard className="h-4 w-4" />
              گزارش کلی داشبورد
            </button>
          )}

          <button
            type="button"
            onClick={handleExportExcel}
            disabled={filteredItems.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Download className="h-4 w-4" />
            خروجی اکسل
          </button>

          <button
            type="button"
            onClick={() => onOpenDetailedAdd(null)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4" />
            ثبت هزینهٔ جزئی جدید
          </button>
        </div>
      </div>

      {/* Category Summary Roll-Up Section */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3.5">
          <div className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-slate-600" />
            <h2 className="text-sm font-bold text-slate-900">
              گزارش تجمیعی هزینه‌ها بر اساس دسته‌بندی
            </h2>
          </div>

          <div className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setSummaryScope('detailed')}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                summaryScope === 'detailed'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              فقط ثبت‌های جزئی ({formatNumberFa(detailedExpenses.length)})
            </button>
            <button
              type="button"
              onClick={() => setSummaryScope('all')}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                summaryScope === 'all'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              کل پروژه ({formatNumberFa(projectExpenses.length)})
            </button>
          </div>
        </div>

        {/* Top Summary KPI Strip */}
        <div className="flex flex-wrap items-center justify-between gap-4 text-xs tabular-nums">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-slate-600">
            <span>
              جمع کل{' '}
              {summaryScope === 'detailed' ? 'ردیف‌های جزئی' : 'کل پروژه'}:{' '}
              <strong className="text-sm font-extrabold text-slate-950">
                {formatCurrencyValue(
                  categorySummary.totalAmount,
                  activeProject.currency
                )}
              </strong>
            </span>
            <span aria-hidden="true" className="text-slate-300">
              |
            </span>
            <span>
              تعداد اقلام:{' '}
              <strong className="text-slate-900">
                {formatNumberFa(categorySummary.totalEntries)} ردیف
              </strong>
            </span>
            <span aria-hidden="true" className="text-slate-300">
              |
            </span>
            <span>
              تصاویر پیوست‌شده:{' '}
              <strong className="text-slate-900">
                {formatNumberFa(categorySummary.totalPhotos)} تصویر
              </strong>
            </span>
          </div>

          {filterCategory !== 'همه' && (
            <button
              type="button"
              onClick={() => {
                setFilterCategory('همه');
                setFilterSubcategory('همه');
              }}
              className="text-xs font-semibold text-sky-800 hover:underline whitespace-nowrap shrink-0"
            >
              نمایش همهٔ دسته‌ها
            </button>
          )}
        </div>

        {/* Category Cards Grid */}
        {categorySummary.categories.length === 0 ? (
          <div className="py-6 text-center text-xs text-slate-500">
            هنوز ردیفی در این نما ثبت نشده است. با ثبت اولین هزینهٔ جزئی، جمع هر دسته‌بندی به‌طور خودکار اینجا نمایش داده می‌شود.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {categorySummary.categories.map((cat) => {
              const isSelected = filterCategory === cat.categoryName;
              const unitHints: string[] = [];
              if (cat.totalWeightKg > 0) {
                unitHints.push(formatAggregatedWeight(cat.totalWeightKg));
              }
              if (cat.totalMeters > 0) {
                unitHints.push(
                  `${formatNumberFa(cat.totalMeters, { maxDecimals: 2 })} متر`
                );
              }
              if (cat.totalCountItems > 0) {
                unitHints.push(
                  `${formatNumberFa(cat.totalCountItems, { maxDecimals: 2 })} عدد`
                );
              }
              if (cat.serviceCount > 0) {
                unitHints.push(`${formatNumberFa(cat.serviceCount)} خدمت`);
              }

              return (
                <button
                  key={cat.categoryName}
                  type="button"
                  onClick={() => {
                    if (isSelected) {
                      setFilterCategory('همه');
                      setFilterSubcategory('همه');
                    } else {
                      setFilterCategory(cat.categoryName);
                      setFilterSubcategory('همه');
                    }
                  }}
                  className={`flex flex-col justify-between rounded-lg border p-4 text-right transition-colors ${
                    isSelected
                      ? 'border-sky-700 bg-sky-50/70'
                      : 'border-slate-200 bg-slate-50/60 hover:border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  <div className="w-full">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-right whitespace-normal break-words text-xs font-bold text-slate-900 leading-5">
                        {cat.categoryName}
                      </span>
                      <span className="text-xs font-bold text-sky-900 tabular-nums shrink-0">
                        {formatPercentFa(cat.sharePercent)}
                      </span>
                    </div>

                    <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-200/80">
                      <div
                        className="h-full rounded-full bg-sky-800 transition-all"
                        style={{
                          width: `${Math.min(
                            100,
                            Math.max(2, cat.sharePercent)
                          )}%`,
                        }}
                      />
                    </div>

                    <div className="mt-2.5 text-sm font-extrabold text-slate-950 tabular-nums">
                      {formatCurrencyValue(
                        cat.totalAmount,
                        activeProject.currency
                      )}
                    </div>
                  </div>

                  <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-slate-500 tabular-nums">
                    <span>{formatNumberFa(cat.entryCount)} ردیف</span>
                    {unitHints.length > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{unitHints.join(' / ')}</span>
                      </>
                    )}
                    {cat.photoCount > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{formatNumberFa(cat.photoCount)} تصویر</span>
                      </>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* Filter Bar */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Unit Type Segmented Filter */}
          <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setFilterUnitType('همه')}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                filterUnitType === 'همه'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              همهٔ واحدها
            </button>
            {UNIT_TYPE_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setFilterUnitType(opt.value)}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  filterUnitType === opt.value
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt.shortLabel}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* View mode toggle: grouped by tag vs flat */}
            <div className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => setViewMode('grouped')}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  viewMode === 'grouped'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                گروه‌بندی برچسب‌ها
              </button>
              <button
                type="button"
                onClick={() => setViewMode('flat')}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  viewMode === 'flat'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                نمایش فهرست ساده
              </button>
            </div>

            <div className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => setSortBy('category')}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  sortBy === 'category'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                مرتب‌سازی: دسته‌بندی
              </button>
              <button
                type="button"
                onClick={() => setSortBy('date')}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  sortBy === 'date'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                مرتب‌سازی: تاریخ
              </button>
            </div>

            <button
              type="button"
              onClick={() => setOnlyWithPhotos((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                onlyWithPhotos
                  ? 'border-sky-700 bg-sky-50 text-sky-900'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <ImageIcon className="h-3.5 w-3.5" />
              فقط دارای تصویر
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-[200px] flex-1">
            <label
              htmlFor="det-search"
              className="block text-[11px] font-medium text-slate-600"
            >
              جست‌وجو در عنوان، توضیحات یا دسته
            </label>
            <div className="relative mt-1">
              <Search className="pointer-events-none absolute right-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                id="det-search"
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="جست‌وجو در هزینه‌های جزئی..."
                className="w-full rounded-lg border border-slate-300 py-1.5 pr-9 pl-3 text-xs text-slate-900 focus:border-sky-700 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="det-filter-cat"
              className="block text-[11px] font-medium text-slate-600"
            >
              دسته اصلی
            </label>
            <select
              id="det-filter-cat"
              value={filterCategory}
              onChange={(e) => {
                setFilterCategory(e.target.value);
                setFilterSubcategory('همه');
              }}
              className="mt-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900"
            >
              <option value="همه">همهٔ دسته‌ها</option>
              {projectCategories.map((c) => (
                <option key={c.id} value={c.name}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="det-filter-sub"
              className="block text-[11px] font-medium text-slate-600"
            >
              زیردسته
            </label>
            <select
              id="det-filter-sub"
              value={filterSubcategory}
              onChange={(e) => setFilterSubcategory(e.target.value)}
              className="mt-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900"
            >
              <option value="همه">همهٔ زیردسته‌ها</option>
              {subcategoriesForFilter.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="det-filter-tag"
              className="block text-[11px] font-medium text-slate-600"
            >
              برچسب
            </label>
            <select
              id="det-filter-tag"
              value={filterTag}
              onChange={(e) => setFilterTag(e.target.value)}
              className="mt-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900"
            >
              <option value="همه">همهٔ برچسب‌ها</option>
              <option value="untagged">بدون برچسب</option>
              {projectTags.map((t) => (
                <option key={t.id} value={String(t.id)}>
                  {t.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="det-date-from"
              className="block text-[11px] font-medium text-slate-600"
            >
              از تاریخ شمسی
            </label>
            <input
              id="det-date-from"
              type="text"
              value={dateFrom}
              onChange={(e) => setDateFrom(normalizeDigits(e.target.value))}
              placeholder="۱۴۰۵/۰۱/۰۱"
              className="mt-1 w-28 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-slate-900 tabular-nums"
            />
          </div>

          <div>
            <label
              htmlFor="det-date-to"
              className="block text-[11px] font-medium text-slate-600"
            >
              تا تاریخ شمسی
            </label>
            <input
              id="det-date-to"
              type="text"
              value={dateTo}
              onChange={(e) => setDateTo(normalizeDigits(e.target.value))}
              placeholder="۱۴۰۵/۱۲/۲۹"
              className="mt-1 w-28 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-slate-900 tabular-nums"
            />
          </div>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap shrink-0"
            >
              <Filter className="h-3.5 w-3.5" />
              پاک‌کردن فیلترها
            </button>
          )}
        </div>

        {/* Filtered Subtotal Line */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3 text-xs tabular-nums text-slate-600">
          <span>
            نمایش{' '}
            <strong className="text-slate-900">
              {formatNumberFa(filteredItems.length)}
            </strong>{' '}
            ردیف از {formatNumberFa(detailedExpenses.length)} هزینهٔ جزئی
            {viewMode === 'grouped' && groupedByTag.tagGroups.length > 0 && (
              <>
                {' · '}
                <strong className="text-slate-900">
                  {formatNumberFa(groupedByTag.tagGroups.length)}
                </strong>{' '}
                گروه برچسب
              </>
            )}
            {filteredPhotoCount > 0 && (
              <>
                {' · '}
                {formatNumberFa(filteredPhotoCount)} تصویر
              </>
            )}
          </span>
          <span>
            جمع ردیف‌های فیلترشده:{' '}
            <strong className="text-sky-900">
              {formatCurrencyValue(filteredTotalAmount, activeProject.currency)}
            </strong>
          </span>
        </div>
      </section>

      {/* Detailed Ledger Table */}
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        {detailedExpenses.length === 0 ? (
          <div className="p-12 text-center">
            <ClipboardList className="mx-auto h-10 w-10 text-slate-400" />
            <h2 className="mt-3 text-base font-bold text-slate-900">
              هنوز هزینهٔ جزئی برای این پروژه ثبت نشده است
            </h2>
            <p className="mx-auto mt-1.5 max-w-md text-xs leading-6 text-slate-500">
              می‌توانید خرید مصالح (وزنی بر حسب کیلوگرم یا تن، تعدادی، متراژ) و هزینه‌های خدمات را به همراه توضیحات و تصاویر فاکتور ثبت کنید تا به‌صورت خودکار در گزارش کلی دسته‌بندی‌ها و داشبورد پروژه محاسبه شوند.
            </p>
            <button
              type="button"
              onClick={() => onOpenDetailedAdd(null)}
              className="mt-5 inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              <Plus className="h-4 w-4" />
              ثبت اولین هزینهٔ جزئی
            </button>
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-medium text-slate-700">
              هیچ هزینهٔ جزئی با فیلترهای انتخاب‌شده یافت نشد.
            </p>
            <button
              type="button"
              onClick={resetFilters}
              className="mt-3 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
            >
              پاک‌کردن فیلترها
            </button>
          </div>
        ) : (
          <table className="w-full min-w-[980px] text-right text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-4 py-3 font-semibold">
                  دسته‌بندی، عنوان و توضیحات
                </th>
                <th className="px-3 py-3 font-semibold">واحد و مقدار</th>
                <th className="px-3 py-3 font-semibold">قیمت واحد</th>
                <th className="px-3 py-3 font-semibold">مبلغ کل</th>
                <th className="px-3 py-3 font-semibold">تصاویر</th>
                <th className="px-3 py-3 font-semibold text-left">عملیات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {viewMode === 'flat' ? (
                filteredItems.map((item) => renderExpenseRow(item, false))
              ) : (
                <>
                  {groupedByTag.tagGroups.map((group) => {
                    const isExpanded = Boolean(expandedTagIds[group.tagId]);

                    return (
                      <React.Fragment key={`tag-group-${group.tagId}`}>
                        <tr className="bg-white transition-colors hover:bg-slate-50 align-top">
                          <td className="min-w-[340px] px-4 py-3.5">
                            <button
                              type="button"
                              aria-expanded={isExpanded}
                              aria-label={`${isExpanded ? 'بستن' : 'باز کردن'} جزئیات برچسب ${group.tagName}`}
                              onClick={() => toggleTagExpanded(group.tagId)}
                              className="flex items-start gap-2 text-right font-bold text-slate-900 hover:text-sky-900"
                            >
                              {isExpanded ? (
                                <ChevronDown className="mt-0.5 h-4 w-4 shrink-0 text-sky-800" />
                              ) : (
                                <ChevronLeft className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />
                              )}
                              <span className="inline-flex items-center gap-1.5">
                                <Tag className="h-3.5 w-3.5 shrink-0 text-sky-800" />
                                <span>{group.tagName}</span>
                              </span>
                            </button>
                            <div className="mt-1 pr-6 text-[11px] text-slate-500 tabular-nums whitespace-normal break-words leading-5">
                              {group.categoriesLabel && group.categoriesLabel !== '—' && (
                                <>
                                  <span className="font-semibold text-slate-700 whitespace-normal break-words">
                                    {group.categoriesLabel}
                                  </span>
                                  {' · '}
                                </>
                              )}
                              {formatNumberFa(group.entryCount)} ردیف ثبت‌شده
                              {group.latestDateJalali && (
                                <>
                                  {' · '}
                                  آخرین ثبت:{' '}
                                  {formatJalaliDisplay(group.latestDateJalali)}
                                </>
                              )}
                            </div>
                          </td>

                          <td className="px-3 py-3.5 font-semibold text-slate-900 tabular-nums">
                            {group.quantitySummary}
                          </td>

                          <td className="px-3 py-3.5 text-slate-700 tabular-nums">
                            <div className="font-semibold text-slate-900">
                              {group.unitPriceSummary}
                            </div>
                            {group.entryCount > 1 &&
                              group.weightedPrice.averageBasePrice !== null && (
                                <div className="mt-0.5 text-[11px] text-slate-500">
                                  {group.weightedPrice.isQuantityWeighted
                                    ? 'میانگین وزنی بر اساس مقدار'
                                    : `میانگین ${formatNumberFa(group.entryCount)} ردیف`}
                                </div>
                              )}
                          </td>

                          <td className="px-3 py-3.5 font-extrabold text-slate-950 tabular-nums whitespace-nowrap">
                            {formatCurrencyValue(
                              group.totalBaseAmount,
                              activeProject.currency
                            )}
                          </td>

                          <td className="px-3 py-3.5 text-slate-600 tabular-nums">
                            {group.photoCount > 0
                              ? `${formatNumberFa(group.photoCount)} تصویر`
                              : '—'}
                          </td>

                          <td className="px-3 py-3.5 text-left whitespace-nowrap">
                            <div className="inline-flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => onOpenDetailedAdd(group.tagId)}
                                className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-800 hover:bg-slate-50"
                              >
                                <Plus className="h-3 w-3" />
                                افزودن ردیف
                              </button>
                              <button
                                type="button"
                                onClick={() => toggleTagExpanded(group.tagId)}
                                className="text-[11px] font-semibold text-sky-800 hover:underline"
                              >
                                {isExpanded ? 'بستن' : 'مشاهده اقلام'}
                              </button>
                            </div>
                          </td>
                        </tr>

                        {isExpanded &&
                          group.items.map((child) =>
                            renderExpenseRow(child, true)
                          )}
                      </React.Fragment>
                    );
                  })}

                  {groupedByTag.untaggedItems.length > 0 &&
                    groupedByTag.tagGroups.length > 0 && (
                      <tr className="bg-slate-50">
                        <td
                          colSpan={6}
                          className="px-4 py-2 text-[11px] font-bold text-slate-600 tabular-nums"
                        >
                          ردیف‌های بدون برچسب (
                          {formatNumberFa(groupedByTag.untaggedItems.length)}{' '}
                          ردیف)
                        </td>
                      </tr>
                    )}

                  {groupedByTag.untaggedItems.map((item) =>
                    renderExpenseRow(item, false)
                  )}
                </>
              )}
            </tbody>
          </table>
        )}
      </div>

      <TagManagerModal
        open={tagManagerOpen}
        onClose={() => setTagManagerOpen(false)}
      />

      <ConfirmModal
        open={Boolean(expenseToDelete)}
        title="تأیید حذف هزینهٔ جزئی"
        description={
          expenseToDelete
            ? `آیا از حذف «${
                hasDistinctExpenseTitle(
                  expenseToDelete.title,
                  expenseToDelete.categoryName
                )
                  ? expenseToDelete.title
                  : expenseToDelete.categoryName
              }» و تصاویر پیوست آن مطمئن هستید؟ مبلغ این ردیف از گزارش کلی پروژه نیز کسر خواهد شد.`
            : ''
        }
        confirmLabel="حذف هزینه"
        onCancel={() => setExpenseToDelete(null)}
        onConfirm={async () => {
          if (!expenseToDelete) return;
          await deleteExpense(expenseToDelete.id);
          setExpenseToDelete(null);
        }}
      />

      <ImageLightboxModal
        open={Boolean(lightboxState)}
        images={lightboxState?.images ?? []}
        initialIndex={lightboxState?.index ?? 0}
        title={lightboxState?.title ?? ''}
        dateJalali={lightboxState?.dateJalali}
        categoryName={lightboxState?.categoryName}
        amount={lightboxState?.amount}
        currency={activeProject.currency}
        onClose={() => setLightboxState(null)}
      />
    </div>
  );
}
