'use client';

import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  ChevronDown,
  ChevronLeft,
  Download,
  Edit3,
  FileSpreadsheet,
  Filter,
  FolderTree,
  Layers,
  Plus,
  RotateCcw,
  Search,
  Tag,
  Trash2,
} from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import type {
  CategoryTreeSummaryNode,
  ExpenseItem,
  ExpenseTag,
  VersionItemSnapshot,
} from '../types/app';
import {
  computeWeightedTagPriceSummary,
  formatAverageUnitPriceValue,
  formatDetailedCalculationSummary,
  isDetailedExpense,
} from '../utils/detailedExpense';
import { compareJalaliDates, formatJalaliDisplay, isJalaliInRange, normalizeDigits } from '../utils/jalali';
import {
  computePartnershipMetrics,
  computePerSqm,
  formatCurrencyValue,
  formatNumberFa,
  formatPercentFa,
  parseStrictNumericInput,
} from '../utils/pricing';
import {
  flattenCategoryTreePaths,
  formatCategoryPathDisplay,
  formatExpenseCategoryWithSubcategories,
  formatSubcategoryPathString,
  getExpenseCategoryPath,
  resolveHierarchicalCategoryRate,
  splitLegacySubcategoryPath,
} from '../utils/categoryTree';
import {
  buildCategoryOrderMaps,
  compareExpensesByCategory,
  compareExpensesByDate,
  hasDistinctExpenseTitle,
  sortExpensesByMode,
  type ExpenseSortMode,
} from '../utils/expenseSorting';
import { createProjectExportWorkbook } from '../utils/excelParser';
import { ConfirmModal } from './ConfirmModal';
import { TagManagerModal } from './TagManagerModal';

interface ExpensesRatesViewProps {
  onOpenDetailedAdd?: () => void;
  onOpenManualAdd: () => void;
  onOpenManualEdit: (expense: ExpenseItem) => void;
  onOpenExcelImport: () => void;
  onOpenNewVersion: () => void;
}

export function ExpensesRatesView({
  onOpenDetailedAdd,
  onOpenManualAdd,
  onOpenManualEdit,
  onOpenExcelImport,
  onOpenNewVersion,
}: ExpensesRatesViewProps) {
  const {
    activeProject,
    projectCategories,
    projectExpenses,
    projectTags,
    projectVersions,
    selectedVersionId,
    setSelectedVersionId,
    activeVersion,
    displayedValuation,
    updateDraftCategoryRate,
    updateTag,
    updateExpense,
    setSubcategoryOverride,
    deleteExpense,
  } = useWorkspace();

  const [searchQuery, setSearchQuery] = useState('');
  const [filterCategory, setFilterCategory] = useState<string>('همه');
  const [filterSubcategory, setFilterSubcategory] = useState<string>('همه');
  const [filterTag, setFilterTag] = useState<string>('همه');
  const [filterRateType, setFilterRateType] = useState<
    'همه' | 'CATEGORY' | 'TAG' | 'INDEPENDENT'
  >('همه');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  // Tag grouping & manager state
  const [viewMode, setViewMode] = useState<'grouped' | 'flat'>('grouped');
  const [sortBy, setSortBy] = useState<ExpenseSortMode>('category');
  const [expandedTagIds, setExpandedTagIds] = useState<Record<number, boolean>>({});
  const [tagManagerOpen, setTagManagerOpen] = useState(false);
  const [tagDraftRates, setTagDraftRates] = useState<Record<number, string>>({});
  const [editingTagRateId, setEditingTagRateId] = useState<number | null>(null);
  const [tagRateInputRaw, setTagRateInputRaw] = useState<string>('');
  const [tagRatesExpanded, setTagRatesExpanded] = useState(false);

  // Drill-down category rate adjuster state
  const [rateDrillPath, setRateDrillPath] = useState<string[]>([]);
  const [catRateDrafts, setCatRateDrafts] = useState<Record<string, string>>({});

  // Subcategory bulk rate state
  const [bulkCat, setBulkCat] = useState<string>('');
  const [bulkSub, setBulkSub] = useState<string>('');
  const [bulkPercentRaw, setBulkPercentRaw] = useState<string>('');

  // Inline item override editor
  const [editingOverrideId, setEditingOverrideId] = useState<number | null>(null);
  const [overrideInputRaw, setOverrideInputRaw] = useState<string>('');

  // Delete expense confirmation
  const [expenseToDelete, setExpenseToDelete] = useState<ExpenseItem | null>(null);

  const isReadOnlyVersion = Boolean(activeVersion);

  const drillContext = useMemo(() => {
    const roots = displayedValuation.categoryTreeBreakdown ?? [];
    const breadcrumbNodes: CategoryTreeSummaryNode[] = [];
    let currentParent: CategoryTreeSummaryNode | null = null;
    let currentList = roots;

    for (const seg of rateDrillPath) {
      const found = currentList.find((n) => n.name === seg) ?? null;
      if (!found) {
        break;
      }
      breadcrumbNodes.push(found);
      currentParent = found;
      currentList = found.children;
    }

    return {
      roots,
      breadcrumbNodes,
      currentParent,
      visibleNodes: currentList,
      effectivePath: breadcrumbNodes.map((n) => n.name),
    };
  }, [displayedValuation.categoryTreeBreakdown, rateDrillPath]);

  const allSubcategoriesForFilter = useMemo(() => {
    const subs = new Set<string>();
    for (const item of displayedValuation.items) {
      if (filterCategory === 'همه' || item.categoryName === filterCategory) {
        if (item.subcategory) subs.add(item.subcategory);
      }
    }
    return Array.from(subs);
  }, [displayedValuation.items, filterCategory]);

  const subcategoriesForBulk = useMemo(() => {
    const targetCat = bulkCat || projectCategories[0]?.name || '';
    const subs = new Set<string>();
    const catObj = projectCategories.find((c) => c.name === targetCat);
    if (catObj) {
      for (const path of flattenCategoryTreePaths([catObj])) {
        if (path.length > 1) {
          subs.add(formatSubcategoryPathString(path.slice(1)));
        }
      }
    }
    projectExpenses
      .filter((e) => e.categoryName === targetCat && e.subcategory)
      .forEach((e) => subs.add(e.subcategory));
    return Array.from(subs);
  }, [bulkCat, projectCategories, projectExpenses]);

  const tagBaseStats = useMemo(() => {
    const map = new Map<
      number,
      { count: number; baseSum: number; items: ExpenseItem[] }
    >();
    for (const exp of projectExpenses) {
      if (typeof exp.tagId === 'number' && exp.tagId > 0) {
        const cur = map.get(exp.tagId) ?? { count: 0, baseSum: 0, items: [] };
        cur.count += 1;
        cur.baseSum += exp.baseAmount;
        cur.items.push(exp);
        map.set(exp.tagId, cur);
      }
    }
    return map;
  }, [projectExpenses]);

  const filterTagOptions = useMemo(() => {
    const map = new Map<number, string>();
    for (const t of projectTags) {
      map.set(t.id, t.name);
    }
    for (const item of displayedValuation.items) {
      if (typeof item.tagId === 'number' && item.tagId > 0 && !map.has(item.tagId)) {
        map.set(item.tagId, item.tagName || `برچسب #${item.tagId}`);
      }
    }
    return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
  }, [projectTags, displayedValuation.items]);

  const rawExpById = useMemo(() => {
    const map = new Map<number, ExpenseItem>();
    for (const exp of projectExpenses) {
      map.set(exp.id, exp);
    }
    return map;
  }, [projectExpenses]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = displayedValuation.items.filter((item) => {
      if (q) {
        const rawExp = rawExpById.get(item.expenseId);
        const matchTitle = item.title.toLowerCase().includes(q);
        const matchDesc = (rawExp?.description ?? '').toLowerCase().includes(q);
        const matchCat = item.categoryName.toLowerCase().includes(q);
        const matchSub = item.subcategory.toLowerCase().includes(q);
        const matchTag = (item.tagName ?? '').toLowerCase().includes(q);
        if (!matchTitle && !matchDesc && !matchCat && !matchSub && !matchTag) {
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
      if (filterRateType !== 'همه' && item.rateSource !== filterRateType) {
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
    return sortExpensesByMode(filtered, sortBy, projectCategories);
  }, [
    displayedValuation.items,
    rawExpById,
    searchQuery,
    filterCategory,
    filterSubcategory,
    filterTag,
    filterRateType,
    dateFrom,
    dateTo,
    sortBy,
    projectCategories,
  ]);

  const groupedTableData = useMemo(() => {
    const currency = activeProject?.currency ?? 'تعیین‌نشده';
    const orderMaps =
      sortBy === 'category' ? buildCategoryOrderMaps(projectCategories) : null;
    const tagMap = new Map<number, ExpenseTag>();
    for (const t of projectTags) {
      tagMap.set(t.id, t);
    }

    const bucketMap = new Map<
      number,
      {
        tagId: number;
        tagName: string;
        tagPercent: number;
        items: VersionItemSnapshot[];
      }
    >();
    const untaggedItems: VersionItemSnapshot[] = [];

    for (const item of filteredItems) {
      if (typeof item.tagId === 'number' && item.tagId > 0) {
        const existingTag = tagMap.get(item.tagId);
        let bucket = bucketMap.get(item.tagId);
        if (!bucket) {
          bucket = {
            tagId: item.tagId,
            tagName: existingTag?.name ?? item.tagName ?? `برچسب #${item.tagId}`,
            tagPercent:
              !isReadOnlyVersion && existingTag
                ? existingTag.percentAdjustment
                : item.rateSource === 'TAG'
                  ? item.effectivePercent
                  : existingTag?.percentAdjustment ?? 0,
            items: [],
          };
          bucketMap.set(item.tagId, bucket);
        }
        if (isReadOnlyVersion && item.rateSource === 'TAG') {
          bucket.tagPercent = item.effectivePercent;
        }
        bucket.items.push(item);
      } else {
        untaggedItems.push(item);
      }
    }

    const tagGroups = Array.from(bucketMap.values()).map((bucket) => {
      const sortedBucketItems = sortExpensesByMode(
        bucket.items,
        sortBy,
        projectCategories
      );
      let totalBaseAmount = 0;
      let totalEstimatedAmount = 0;
      const categories = new Set<string>();
      const sources = new Set<'CATEGORY' | 'TAG' | 'INDEPENDENT'>();
      const weightedInputs: Array<
        Pick<
          ExpenseItem,
          'baseAmount' | 'unitType' | 'quantity' | 'weightUnit'
        >
      > = [];
      let latestDateJalali = sortedBucketItems[0]?.dateJalali ?? '';

      for (const it of sortedBucketItems) {
        totalBaseAmount += it.baseAmount;
        totalEstimatedAmount += it.estimatedAmount;
        const fullCatLabel = formatExpenseCategoryWithSubcategories(it);
        if (fullCatLabel) categories.add(fullCatLabel);
        sources.add(it.rateSource);
        if (
          it.dateJalali &&
          (!latestDateJalali ||
            compareJalaliDates(it.dateJalali, latestDateJalali) > 0)
        ) {
          latestDateJalali = it.dateJalali;
        }

        const raw = rawExpById.get(it.expenseId);
        weightedInputs.push({
          baseAmount: it.baseAmount,
          unitType: raw?.unitType ?? null,
          quantity: raw?.quantity ?? null,
          weightUnit: raw?.weightUnit ?? null,
        });
      }

      const totalDiffAmount = totalEstimatedAmount - totalBaseAmount;
      const blendedPercent =
        totalBaseAmount > 0
          ? (totalDiffAmount / totalBaseAmount) * 100
          : bucket.tagPercent;
      const rateSummary: 'TAG' | 'CATEGORY' | 'INDEPENDENT' | 'MIXED' =
        sources.size === 1 ? Array.from(sources)[0] : 'MIXED';

      const weightedPrice = computeWeightedTagPriceSummary(
        weightedInputs,
        currency,
        bucket.tagPercent
      );

      const effectiveAveragePrice =
        weightedPrice.totalNormalizedQuantity &&
        weightedPrice.totalNormalizedQuantity > 0
          ? totalEstimatedAmount / weightedPrice.totalNormalizedQuantity
          : sortedBucketItems.length > 0
            ? totalEstimatedAmount / sortedBucketItems.length
            : null;

      const effectiveAverageLabel =
        effectiveAveragePrice !== null
          ? `${formatAverageUnitPriceValue(effectiveAveragePrice, currency)}${
              weightedPrice.unitLabel ? ` / ${weightedPrice.unitLabel}` : ''
            }`
          : '—';

      const quantitySummaryLabel =
        weightedPrice.totalNormalizedQuantity && weightedPrice.unitLabel
          ? `${formatNumberFa(weightedPrice.totalNormalizedQuantity, {
              maxDecimals: 2,
            })} ${weightedPrice.unitLabel}`
          : null;

      return {
        ...bucket,
        items: sortedBucketItems,
        totalBaseAmount,
        totalEstimatedAmount,
        totalDiffAmount,
        blendedPercent,
        categoriesLabel: Array.from(categories).join('، '),
        latestDateJalali,
        rateSummary,
        weightedPrice,
        effectiveAverageLabel,
        quantitySummaryLabel,
      };
    });

    if (sortBy === 'category' && orderMaps) {
      tagGroups.sort((a, b) => {
        if (a.items[0] && b.items[0]) {
          const cmp = compareExpensesByCategory(a.items[0], b.items[0], orderMaps);
          if (cmp !== 0) return cmp;
        }
        return b.totalBaseAmount - a.totalBaseAmount;
      });
    } else {
      tagGroups.sort((a, b) => {
        const dateCmp = compareJalaliDates(
          b.latestDateJalali ?? '',
          a.latestDateJalali ?? ''
        );
        if (dateCmp !== 0) return dateCmp;
        if (a.items[0] && b.items[0]) {
          return compareExpensesByDate(a.items[0], b.items[0]);
        }
        return b.totalBaseAmount - a.totalBaseAmount;
      });
    }

    const sortedUntagged = sortExpensesByMode(
      untaggedItems,
      sortBy,
      projectCategories
    );

    return { tagGroups, untaggedItems: sortedUntagged };
  }, [
    filteredItems,
    projectTags,
    rawExpById,
    activeProject?.currency,
    isReadOnlyVersion,
    sortBy,
    projectCategories,
  ]);

  const displayedTaxPercent = displayedValuation.taxPercent;
  const displayedLandPrice = displayedValuation.partnership.landPrice;
  const displayedPartnershipPercent =
    displayedValuation.partnership.partnershipPercent;

  const filteredTotals = useMemo(() => {
    let base = 0;
    let est = 0;
    for (const item of filteredItems) {
      base += item.baseAmount;
      est += item.estimatedAmount;
    }
    const taxAmount = est * (displayedTaxPercent / 100);
    const estWithTax = est + taxAmount;
    return {
      base,
      est,
      taxAmount,
      estWithTax,
      diff: est - base,
      pct: base > 0 ? ((est - base) / base) * 100 : 0,
    };
  }, [filteredItems, displayedTaxPercent]);

  const filteredPartnership = useMemo(
    () =>
      computePartnershipMetrics({
        pureBaseAmount: filteredTotals.base,
        pureEstimatedAmount: filteredTotals.est,
        taxPercent: displayedTaxPercent,
        landPrice: displayedLandPrice,
        areaSqm: activeProject?.areaSqm,
        usefulAreaSqm: activeProject?.usefulAreaSqm,
        partnershipPercent: displayedPartnershipPercent,
      }),
    [
      filteredTotals.base,
      filteredTotals.est,
      displayedTaxPercent,
      displayedLandPrice,
      activeProject?.areaSqm,
      activeProject?.usefulAreaSqm,
      displayedPartnershipPercent,
    ]
  );

  if (!activeProject) return null;

  const handleSaveTagRateInline = async (tagId: number) => {
    const parsed = parseStrictNumericInput(tagRateInputRaw);
    if (parsed === null) return;
    await updateTag(tagId, { percentAdjustment: parsed });
    setEditingTagRateId(null);
    setTagRateInputRaw('');
  };

  const handleTagCardRateChange = (tagId: number, rawValue: string) => {
    const normalized = normalizeDigits(rawValue);
    setTagDraftRates((prev) => ({ ...prev, [tagId]: normalized }));
    const trimmed = normalized.trim();
    if (
      trimmed === '' ||
      trimmed === '-' ||
      trimmed === '+' ||
      trimmed.endsWith('.')
    ) {
      return;
    }
    const parsed = parseStrictNumericInput(trimmed);
    if (parsed !== null) {
      void updateTag(tagId, { percentAdjustment: parsed });
    }
  };

  const handleTagCardRateBlur = (tagId: number) => {
    setTagDraftRates((prev) => {
      if (!(tagId in prev)) return prev;
      const next = { ...prev };
      delete next[tagId];
      return next;
    });
  };

  const handleSaveOverride = async (expenseId: number) => {
    const parsed = parseStrictNumericInput(overrideInputRaw);
    if (parsed === null) return;
    await updateExpense(expenseId, { overridePercent: parsed });
    setEditingOverrideId(null);
    setOverrideInputRaw('');
  };

  const handleClearOverride = async (expenseId: number) => {
    await updateExpense(expenseId, { overridePercent: null });
    if (editingOverrideId === expenseId) {
      setEditingOverrideId(null);
    }
  };

  const handleCategoryRateInput = (rateKey: string, rawValue: string) => {
    const normalized = normalizeDigits(rawValue);
    setCatRateDrafts((prev) => ({ ...prev, [rateKey]: normalized }));
    const trimmed = normalized.trim();
    if (
      trimmed === '' ||
      trimmed === '-' ||
      trimmed === '+' ||
      trimmed.endsWith('.')
    ) {
      return;
    }
    const parsed = parseStrictNumericInput(trimmed);
    if (parsed !== null) {
      void updateDraftCategoryRate(rateKey, parsed);
    }
  };

  const handleCategoryRateBlur = (rateKey: string) => {
    setCatRateDrafts((prev) => {
      if (!(rateKey in prev)) return prev;
      const next = { ...prev };
      delete next[rateKey];
      return next;
    });
  };

  const handleClearCategoryNodeRate = (rateKey: string) => {
    handleCategoryRateBlur(rateKey);
    void updateDraftCategoryRate(rateKey, null);
  };

  const handleApplySubcategoryRate = async (clear: boolean) => {
    const cat = bulkCat || projectCategories[0]?.name || '';
    const sub = bulkSub || subcategoriesForBulk[0] || '';
    if (!cat || !sub) return;
    const categoryPath = [cat, ...splitLegacySubcategoryPath(sub)];
    if (clear) {
      await setSubcategoryOverride(cat, sub, null, categoryPath);
      setBulkPercentRaw('');
      return;
    }
    const parsed = parseStrictNumericInput(bulkPercentRaw);
    if (parsed === null) return;
    await setSubcategoryOverride(cat, sub, parsed, categoryPath);
  };

  const handleExportFiltered = () => {
    const bytes = createProjectExportWorkbook({
      projectName: activeProject.name,
      currency: activeProject.currency,
      versionName: activeVersion ? activeVersion.name : 'پیش‌نویس کاری فعلی',
      versionDateJalali: activeVersion
        ? activeVersion.versionDateJalali
        : activeProject.startDateJalali || '—',
      taxPercent: displayedTaxPercent,
      areaSqm: activeProject.areaSqm,
      usefulAreaSqm: activeProject.usefulAreaSqm,
      landPrice: displayedLandPrice,
      partnershipPercent: displayedPartnershipPercent,
      items: filteredItems,
      versions: projectVersions,
      expenses: projectExpenses,
    });
    const blob = new Blob([bytes.buffer as ArrayBuffer], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `هزینه‌ها-${activeProject.name}.xlsx`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* Top toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5">
        <div>
          <h1 className="text-lg font-bold text-slate-900">
            جدول هزینه‌ها و تنظیم نرخ‌های تعدیل
          </h1>
          <p className="mt-0.5 text-xs text-slate-500">
            قانون اولویت نرخ: درصد مستقل هزینه بر درصد برچسب و درصد دسته ارجح است و این درصدها با هم جمع نمی‌شوند.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            aria-label="انتخاب نسخه نمایش در جدول هزینه‌ها"
            value={selectedVersionId === 'draft' ? 'draft' : String(selectedVersionId)}
            onChange={(e) =>
              setSelectedVersionId(
                e.target.value === 'draft' ? 'draft' : Number(e.target.value)
              )
            }
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-900"
          >
            <option value="draft">پیش‌نویس کاری فعلی (قابل ویرایش)</option>
            {projectVersions.map((v) => (
              <option key={v.id} value={v.id}>
                نسخه: {v.name} ({formatJalaliDisplay(v.versionDateJalali)})
              </option>
            ))}
          </select>

          {!isReadOnlyVersion && (
            <button
              type="button"
              onClick={() => setTagManagerOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <Tag className="h-4 w-4 text-slate-600" />
              مدیریت برچسب‌ها ({formatNumberFa(projectTags.length)})
            </button>
          )}

          <button
            type="button"
            onClick={onOpenExcelImport}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <FileSpreadsheet className="h-4 w-4" />
            ورود از اکسل
          </button>

          {onOpenDetailedAdd && (
            <button
              type="button"
              onClick={onOpenDetailedAdd}
              className="inline-flex items-center gap-1.5 rounded-lg border border-sky-300 bg-sky-50 px-3.5 py-2 text-xs font-semibold text-sky-900 hover:bg-sky-100 whitespace-nowrap shrink-0"
            >
              <Plus className="h-4 w-4" />
              ثبت هزینهٔ جزئی
            </button>
          )}

          <button
            type="button"
            onClick={onOpenManualAdd}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4" />
            ثبت دستی هزینه
          </button>

          <button
            type="button"
            onClick={handleExportFiltered}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <Download className="h-4 w-4" />
            خروجی اکسل
          </button>

          {!isReadOnlyVersion && (
            <button
              type="button"
              onClick={onOpenNewVersion}
              className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              ذخیره به‌عنوان نسخهٔ جدید
            </button>
          )}
        </div>
      </div>

      {/* Read-only notice when inspecting a saved version */}
      {isReadOnlyVersion && activeVersion && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-sky-200 bg-sky-50 px-5 py-3.5 text-sm text-sky-950">
          <span>
            در حال مشاهدهٔ تصویر ثابت نسخهٔ «{activeVersion.name}» ({formatJalaliDisplay(activeVersion.versionDateJalali)}) هستید. نسخه‌های ذخیره‌شده با تغییر نرخ‌های جدید تغییر نمی‌کنند.
          </span>
          <button
            type="button"
            onClick={() => setSelectedVersionId('draft')}
            className="rounded-lg border border-sky-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-sky-900 hover:bg-sky-100 whitespace-nowrap shrink-0"
          >
            بازگشت به پیش‌نویس کاری
          </button>
        </div>
      )}

      {/* Category & Subcategory Drill-Down Rate Adjuster (Draft mode only) */}
      {!isReadOnlyVersion && (
        <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-5">
          <div className="space-y-3.5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                  <FolderTree className="h-4 w-4 text-sky-800" />
                  درصد تعدیل دسته‌های اصلی و زیرمجموعه‌ها (درصد منفی برای کاهش مجاز است)
                </h2>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  در حالت پایه فقط دسته‌های اصلی نمایش داده می‌شوند. برای ورود به زیرمجموعه‌ها و تنظیم درصد در عمق دلخواه روی شاخه کلیک کنید؛ هر زیردسته در صورت نداشتن درصد مستقل، نرخ والد خود را به ارث می‌برد.
                </p>
              </div>

              {drillContext.effectivePath.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    setRateDrillPath(drillContext.effectivePath.slice(0, -1))
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
                >
                  <ArrowRight className="h-3.5 w-3.5" />
                  بازگشت به سطح قبلی
                </button>
              )}
            </div>

            {/* Drill-down Breadcrumb */}
            {drillContext.breadcrumbNodes.length > 0 && (
              <nav
                aria-label="مسیر دسته‌بندی نرخ"
                className="flex flex-wrap items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
              >
                <button
                  type="button"
                  onClick={() => setRateDrillPath([])}
                  className="font-semibold text-sky-800 hover:underline"
                >
                  همهٔ دسته‌های اصلی
                </button>
                {drillContext.breadcrumbNodes.map((crumb, idx) => {
                  const isLast = idx === drillContext.breadcrumbNodes.length - 1;
                  return (
                    <React.Fragment key={crumb.rateKey}>
                      <ChevronLeft className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                      {isLast ? (
                        <span className="font-bold text-slate-900">
                          {crumb.name}
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setRateDrillPath(crumb.path)}
                          className="font-semibold text-sky-800 hover:underline"
                        >
                          {crumb.name}
                        </button>
                      )}
                    </React.Fragment>
                  );
                })}
              </nav>
            )}

            {/* Active Drilled Parent Card */}
            {drillContext.currentParent && (() => {
              const parentNode = drillContext.currentParent;
              const parentResolved = resolveHierarchicalCategoryRate(
                parentNode.path,
                activeProject.draftCategoryRates ?? {}
              );
              const parentInputVal =
                catRateDrafts[parentNode.rateKey] ??
                String(parentResolved.rate);
              const isRootParent = parentNode.path.length === 1;
              const directShareOfBranch =
                parentNode.totalEstimatedAmount > 0
                  ? (parentNode.directEstimatedAmount /
                      parentNode.totalEstimatedAmount) *
                    100
                  : 0;

              return (
                <div className="rounded-lg border border-sky-200 bg-sky-50/60 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-slate-900">
                          شاخهٔ فعلی: {parentNode.name}
                        </span>
                        <span className="rounded bg-white px-2 py-0.5 text-[11px] font-bold text-sky-900 border border-sky-200 tabular-nums">
                          {isRootParent
                            ? `سهم از کل پروژه: ${formatPercentFa(parentNode.shareOfProjectEstimatedPercent)}`
                            : `سهم از والد: ${formatPercentFa(parentNode.shareOfParentEstimatedPercent)}`}
                        </span>
                        {!isRootParent && (
                          <span className="text-[11px] text-slate-600 tabular-nums">
                            (سهم از کل پروژه:{' '}
                            {formatPercentFa(
                              parentNode.shareOfProjectEstimatedPercent
                            )}
                            )
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-600 tabular-nums">
                        {formatNumberFa(parentNode.totalItemCount)} ردیف · برآورد کل شاخه:{' '}
                        <strong className="text-slate-900">
                          {formatCurrencyValue(
                            parentNode.totalEstimatedAmount,
                            activeProject.currency
                          )}
                        </strong>
                        {parentNode.directItemCount > 0 &&
                          parentNode.children.length > 0 && (
                            <>
                              {' · '}
                              <span>
                                اقلام ثبت‌شده مستقیماً در این سطح:{' '}
                                {formatNumberFa(parentNode.directItemCount)} ردیف (
                                {formatPercentFa(directShareOfBranch)})
                              </span>
                            </>
                          )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <label
                        htmlFor={`cat-rate-${parentNode.rateKey}`}
                        className="text-xs font-semibold text-slate-800"
                      >
                        نرخ این شاخه:
                      </label>
                      <input
                        id={`cat-rate-${parentNode.rateKey}`}
                        type="text"
                        inputMode="decimal"
                        value={parentInputVal}
                        onChange={(e) =>
                          handleCategoryRateInput(
                            parentNode.rateKey,
                            e.target.value
                          )
                        }
                        onBlur={() => handleCategoryRateBlur(parentNode.rateKey)}
                        className="w-20 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-900 tabular-nums focus:border-sky-700 focus:outline-none"
                      />
                      <span className="text-xs font-semibold text-slate-500">
                        ٪
                      </span>
                      {!isRootParent && parentResolved.isExplicitAtTarget && (
                        <button
                          type="button"
                          onClick={() =>
                            handleClearCategoryNodeRate(parentNode.rateKey)
                          }
                          className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                        >
                          <RotateCcw className="h-3 w-3" />
                          بازگشت به ارث‌بری
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* Cards for Current Level (Roots initially, or Children of drilled parent) */}
            {drillContext.visibleNodes.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50 p-4 text-xs text-slate-500">
                این شاخه زیرمجموعه‌ای ندارد.
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-5">
                {drillContext.visibleNodes.map((node) => {
                  const isRoot = node.path.length === 1;
                  const resolved = resolveHierarchicalCategoryRate(
                    node.path,
                    activeProject.draftCategoryRates ?? {}
                  );
                  const inputValue =
                    catRateDrafts[node.rateKey] ?? String(resolved.rate);
                  const shareValue = isRoot
                    ? node.shareOfProjectEstimatedPercent
                    : node.shareOfParentEstimatedPercent;

                  return (
                    <div
                      key={node.rateKey}
                      className="flex flex-col justify-between rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2.5"
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <label
                            htmlFor={`cat-rate-${node.rateKey}`}
                            className="block text-xs font-bold text-slate-900 leading-5"
                            title={node.name}
                          >
                            {node.name}
                          </label>
                          <span className="rounded bg-white px-1.5 py-0.5 text-[11px] font-bold text-sky-900 border border-slate-200 tabular-nums shrink-0">
                            {isRoot ? 'سهم از کل:' : 'سهم از والد:'}{' '}
                            {formatPercentFa(shareValue)}
                          </span>
                        </div>

                        <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
                          {formatNumberFa(node.totalItemCount)} ردیف ·{' '}
                          {formatCurrencyValue(
                            node.totalEstimatedAmount,
                            activeProject.currency
                          )}
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <div className="flex items-center gap-1.5">
                          <input
                            id={`cat-rate-${node.rateKey}`}
                            type="text"
                            inputMode="decimal"
                            value={inputValue}
                            onChange={(e) =>
                              handleCategoryRateInput(
                                node.rateKey,
                                e.target.value
                              )
                            }
                            onBlur={() => handleCategoryRateBlur(node.rateKey)}
                            className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-900 tabular-nums focus:border-sky-700 focus:outline-none"
                          />
                          <span className="text-xs font-semibold text-slate-500">
                            ٪
                          </span>
                        </div>

                        {!isRoot && (
                          <div className="flex items-center justify-between gap-1 text-[10px]">
                            {resolved.isExplicitAtTarget ? (
                              <>
                                <span className="font-semibold text-amber-800">
                                  نرخ مستقل
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleClearCategoryNodeRate(node.rateKey)
                                  }
                                  className="text-sky-800 hover:underline"
                                >
                                  حذف (ارث‌بری)
                                </button>
                              </>
                            ) : (
                              <span className="text-slate-500 whitespace-normal break-words leading-4">
                                ارث‌بری از «
                                {resolved.inheritedFromPath?.at(-1) ??
                                  node.path[0]}
                                »
                              </span>
                            )}
                          </div>
                        )}

                        {node.children.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setRateDrillPath(node.path)}
                            className="inline-flex w-full items-center justify-between rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-sky-900 hover:bg-sky-50"
                          >
                            <span>
                              زیرمجموعه‌ها ({formatNumberFa(node.children.length)})
                            </span>
                            <ChevronLeft className="h-3.5 w-3.5 shrink-0" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Tag Rate Adjuster (Collapsible Dropdown) */}
          <div className="border-t border-slate-100 pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setTagRatesExpanded((prev) => !prev)}
                aria-expanded={tagRatesExpanded}
                aria-controls="tag-rates-adjuster-panel"
                className="flex min-w-0 flex-1 items-center justify-between gap-3 rounded-lg px-2 py-1.5 text-right transition-colors hover:bg-slate-50"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-sm font-bold text-slate-900">
                      درصد تعدیل برچسب‌ها (تگ‌ها)
                    </h2>
                    <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600 tabular-nums">
                      {formatNumberFa(projectTags.length)} برچسب
                    </span>
                    {projectTags.some((t) => t.percentAdjustment !== 0) && (
                      <span className="rounded bg-sky-50 px-2 py-0.5 text-[11px] font-semibold text-sky-900 tabular-nums">
                        {formatNumberFa(
                          projectTags.filter((t) => t.percentAdjustment !== 0).length
                        )}{' '}
                        نرخ فعال
                      </span>
                    )}
                  </div>
                  {tagRatesExpanded && (
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      درصد غیرصفر هر برچسب، جایگزین نرخ دسته اصلی برای همهٔ ردیف‌های آن برچسب می‌شود (درصد مستقل ردیف همچنان اولویت بالاتری دارد).
                    </p>
                  )}
                </div>
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 shrink-0">
                  <span>{tagRatesExpanded ? 'بستن' : 'نمایش'}</span>
                  <ChevronDown
                    className={`h-4 w-4 transition-transform duration-150 ${
                      tagRatesExpanded ? 'rotate-180' : ''
                    }`}
                  />
                </span>
              </button>

              <button
                type="button"
                onClick={() => setTagManagerOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                <Tag className="h-3.5 w-3.5 text-slate-600" />
                افزودن یا ویرایش برچسب
              </button>
            </div>

            {tagRatesExpanded && (
              <div id="tag-rates-adjuster-panel" className="mt-3">
                {projectTags.length === 0 ? (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-dashed border-slate-200 bg-slate-50/70 px-4 py-3 text-xs text-slate-600">
                    <span>
                      هنوز برچسبی برای این پروژه تعریف نشده است. برچسب‌ها امکان تجمیع خریدهای تکراری و تنظیم درصد مشترک را می‌دهند.
                    </span>
                    <button
                      type="button"
                      onClick={() => setTagManagerOpen(true)}
                      className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap shrink-0"
                    >
                      ایجاد اولین برچسب
                    </button>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-4 xl:grid-cols-6">
                    {projectTags.map((tag) => {
                      const stats = tagBaseStats.get(tag.id) ?? {
                        count: 0,
                        baseSum: 0,
                        items: [],
                      };
                      const weighted = computeWeightedTagPriceSummary(
                        stats.items,
                        activeProject.currency,
                        tag.percentAdjustment
                      );
                      const inputValue =
                        tagDraftRates[tag.id] ?? String(tag.percentAdjustment);

                      return (
                        <div
                          key={tag.id}
                          className="rounded-lg border border-slate-200 bg-slate-50 p-3"
                        >
                          <div className="flex items-center justify-between gap-1.5">
                            <label
                              htmlFor={`tag-rate-${tag.id}`}
                              className="block truncate text-xs font-semibold text-slate-800"
                              title={tag.name}
                            >
                              {tag.name}
                            </label>
                            {tag.percentAdjustment !== 0 && (
                              <button
                                type="button"
                                onClick={() => {
                                  handleTagCardRateBlur(tag.id);
                                  void updateTag(tag.id, { percentAdjustment: 0 });
                                }}
                                title="بازنشانی درصد برچسب به صفر"
                                className="text-[11px] font-medium text-sky-800 hover:underline shrink-0"
                              >
                                ۰٪
                              </button>
                            )}
                          </div>

                          <div className="mt-0.5 truncate text-[11px] text-slate-500 tabular-nums">
                            {formatNumberFa(stats.count)} ردیف ·{' '}
                            {formatCurrencyValue(
                              stats.baseSum,
                              activeProject.currency
                            )}
                          </div>

                          {stats.count > 0 && weighted.averageBasePrice !== null && (
                            <div className="mt-1 truncate text-[11px] text-slate-600 tabular-nums">
                              میانگین: {weighted.averageBaseLabel}
                            </div>
                          )}

                          <div className="mt-2 flex items-center gap-1.5">
                            <input
                              id={`tag-rate-${tag.id}`}
                              type="text"
                              inputMode="decimal"
                              value={inputValue}
                              onChange={(e) =>
                                handleTagCardRateChange(tag.id, e.target.value)
                              }
                              onBlur={() => handleTagCardRateBlur(tag.id)}
                              className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-900 tabular-nums focus:border-sky-700 focus:outline-none"
                            />
                            <span className="text-xs font-semibold text-slate-500">
                              ٪
                            </span>
                          </div>

                          {stats.count > 0 &&
                            weighted.averageAdjustedPrice !== null && (
                              <div
                                className={`mt-1.5 truncate text-[11px] tabular-nums ${
                                  tag.percentAdjustment !== 0
                                    ? 'font-semibold text-sky-900'
                                    : 'text-slate-500'
                                }`}
                              >
                                با درصد: {weighted.averageAdjustedLabel}
                              </div>
                            )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Subcategory bulk independent rate setter */}
          <div className="border-t border-slate-100 pt-4">
            <h3 className="text-xs font-bold text-slate-800">
              اعمال یا حذف درصد مستقل برای یک زیردسته / بخش
            </h3>
            <div className="mt-2.5 flex flex-wrap items-end gap-3">
              <div>
                <label
                  htmlFor="bulk-cat"
                  className="block text-[11px] font-medium text-slate-600"
                >
                  دسته اصلی
                </label>
                <select
                  id="bulk-cat"
                  value={bulkCat || projectCategories[0]?.name || ''}
                  onChange={(e) => {
                    setBulkCat(e.target.value);
                    setBulkSub('');
                  }}
                  className="mt-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900"
                >
                  {projectCategories.map((c) => (
                    <option key={c.id} value={c.name}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="bulk-sub"
                  className="block text-[11px] font-medium text-slate-600"
                >
                  زیردسته / بخش
                </label>
                <select
                  id="bulk-sub"
                  value={bulkSub || subcategoriesForBulk[0] || ''}
                  onChange={(e) => setBulkSub(e.target.value)}
                  className="mt-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900"
                >
                  {subcategoriesForBulk.length === 0 ? (
                    <option value="">بدون زیردسته</option>
                  ) : (
                    subcategoriesForBulk.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))
                  )}
                </select>
              </div>

              <div>
                <label
                  htmlFor="bulk-percent"
                  className="block text-[11px] font-medium text-slate-600"
                >
                  درصد مستقل (٪)
                </label>
                <input
                  id="bulk-percent"
                  type="text"
                  inputMode="decimal"
                  value={bulkPercentRaw}
                  onChange={(e) =>
                    setBulkPercentRaw(normalizeDigits(e.target.value))
                  }
                  placeholder="مثال: ۱۲"
                  className="mt-1 w-24 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 tabular-nums"
                />
              </div>

              <button
                type="button"
                disabled={subcategoriesForBulk.length === 0}
                onClick={() => handleApplySubcategoryRate(false)}
                className="rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
              >
                اعمال درصد مستقل به زیردسته
              </button>

              <button
                type="button"
                disabled={subcategoriesForBulk.length === 0}
                onClick={() => handleApplySubcategoryRate(true)}
                className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
              >
                بازگرداندن زیردسته به نرخ دسته
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Filter Bar */}
      <section className="rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-[200px] flex-1">
            <label
              htmlFor="exp-search"
              className="block text-[11px] font-medium text-slate-600"
            >
              جست‌وجو در نام هزینه یا دسته
            </label>
            <div className="relative mt-1">
              <Search className="pointer-events-none absolute right-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                id="exp-search"
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="جست‌وجوی هزینه..."
                className="w-full rounded-lg border border-slate-300 py-1.5 pr-9 pl-3 text-xs text-slate-900 focus:border-sky-700 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="filter-cat"
              className="block text-[11px] font-medium text-slate-600"
            >
              دسته اصلی
            </label>
            <select
              id="filter-cat"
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
              htmlFor="filter-sub"
              className="block text-[11px] font-medium text-slate-600"
            >
              زیردسته
            </label>
            <select
              id="filter-sub"
              value={filterSubcategory}
              onChange={(e) => setFilterSubcategory(e.target.value)}
              className="mt-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900"
            >
              <option value="همه">همهٔ زیردسته‌ها</option>
              {allSubcategoriesForFilter.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="filter-tag"
              className="block text-[11px] font-medium text-slate-600"
            >
              برچسب (تگ)
            </label>
            <select
              id="filter-tag"
              value={filterTag}
              onChange={(e) => setFilterTag(e.target.value)}
              className="mt-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900"
            >
              <option value="همه">همهٔ برچسب‌ها</option>
              <option value="untagged">بدون برچسب</option>
              {filterTagOptions.map((t) => (
                <option key={t.id} value={String(t.id)}>
                  {t.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="filter-rate-type"
              className="block text-[11px] font-medium text-slate-600"
            >
              نوع نرخ
            </label>
            <select
              id="filter-rate-type"
              value={filterRateType}
              onChange={(e) =>
                setFilterRateType(
                  e.target.value as 'همه' | 'CATEGORY' | 'TAG' | 'INDEPENDENT'
                )
              }
              className="mt-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900"
            >
              <option value="همه">همهٔ نرخ‌ها</option>
              <option value="CATEGORY">پیروی از دسته</option>
              <option value="TAG">نرخ برچسب</option>
              <option value="INDEPENDENT">درصد مستقل</option>
            </select>
          </div>

          <div>
            <label
              htmlFor="filter-date-from"
              className="block text-[11px] font-medium text-slate-600"
            >
              از تاریخ شمسی
            </label>
            <input
              id="filter-date-from"
              type="text"
              value={dateFrom}
              onChange={(e) => setDateFrom(normalizeDigits(e.target.value))}
              placeholder="۱۴۰۵/۰۱/۰۱"
              className="mt-1 w-28 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-slate-900 tabular-nums"
            />
          </div>

          <div>
            <label
              htmlFor="filter-date-to"
              className="block text-[11px] font-medium text-slate-600"
            >
              تا تاریخ شمسی
            </label>
            <input
              id="filter-date-to"
              type="text"
              value={dateTo}
              onChange={(e) => setDateTo(normalizeDigits(e.target.value))}
              placeholder="۱۴۰۵/۱۲/۲۹"
              className="mt-1 w-28 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-slate-900 tabular-nums"
            />
          </div>

          {(searchQuery ||
            filterCategory !== 'همه' ||
            filterSubcategory !== 'همه' ||
            filterTag !== 'همه' ||
            filterRateType !== 'همه' ||
            dateFrom ||
            dateTo) && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setFilterCategory('همه');
                setFilterSubcategory('همه');
                setFilterTag('همه');
                setFilterRateType('همه');
                setDateFrom('');
                setDateTo('');
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
            >
              <Filter className="h-3.5 w-3.5" />
              پاک‌کردن فیلترها
            </button>
          )}
        </div>

        {/* Section 1: Pure Construction Costs (without land) */}
        <div className="mt-4 border-t border-slate-100 pt-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-4 text-xs tabular-nums">
            <div className="flex items-center gap-2 text-slate-600">
              <span className="font-bold text-slate-800">
                هزینه‌های خالص ساخت (بدون قیمت زمین)
              </span>
              <span aria-hidden="true" className="text-slate-300">
                |
              </span>
              <span>
                نمایش{' '}
                <span className="font-bold text-slate-900">
                  {formatNumberFa(filteredItems.length)}
                </span>{' '}
                ردیف از {formatNumberFa(displayedValuation.items.length)} هزینه
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
              <span>
                جمع پایه:{' '}
                <strong className="text-slate-900">
                  {formatCurrencyValue(filteredTotals.base, activeProject.currency)}
                </strong>
              </span>
              <span>
                جمع برآوردی:{' '}
                <strong className="text-sky-900">
                  {formatCurrencyValue(filteredTotals.est, activeProject.currency)}
                </strong>
              </span>
              <span>
                مالیات ({formatPercentFa(displayedTaxPercent)}):{' '}
                <strong className="text-slate-900">
                  {formatCurrencyValue(
                    filteredTotals.taxAmount,
                    activeProject.currency
                  )}
                </strong>
              </span>
              <span>
                جمع کل با مالیات:{' '}
                <strong className="text-slate-950">
                  {formatCurrencyValue(
                    filteredTotals.estWithTax,
                    activeProject.currency
                  )}
                </strong>
              </span>
              <span
                className={
                  filteredTotals.diff > 0
                    ? 'font-semibold text-red-700'
                    : filteredTotals.diff < 0
                      ? 'font-semibold text-emerald-700'
                      : 'font-semibold text-slate-700'
                }
              >
                اختلاف:{' '}
                {formatNumberFa(filteredTotals.diff, { showPlus: true })} (
                {formatPercentFa(filteredTotals.pct, { showPlus: true })})
              </span>
            </div>
          </div>

          {/* Pure Per-square-meter prices: Total Area & Useful Area */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 text-xs tabular-nums">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5">
              <div>
                <span className="font-semibold text-slate-800">
                  قیمت هر مترمربع زیربنای کل (خالص)
                </span>
                {activeProject.areaSqm && activeProject.areaSqm > 0 ? (
                  <span className="mr-1.5 text-[11px] text-slate-500">
                    ({formatNumberFa(activeProject.areaSqm)} مترمربع)
                  </span>
                ) : null}
              </div>
              {(() => {
                const estTotalSqm = computePerSqm(
                  filteredTotals.est,
                  activeProject.areaSqm
                );
                const baseTotalSqm = computePerSqm(
                  filteredTotals.base,
                  activeProject.areaSqm
                );
                const taxTotalSqm = computePerSqm(
                  filteredTotals.estWithTax,
                  activeProject.areaSqm
                );
                if (estTotalSqm === null || baseTotalSqm === null) {
                  return (
                    <span className="text-slate-500">
                      زیربنای کل در مشخصات پروژه ثبت نشده است
                    </span>
                  );
                }
                return (
                  <div className="text-left">
                    <div className="font-bold text-sky-900">
                      {formatCurrencyValue(estTotalSqm, activeProject.currency)}
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-500">
                      پایه:{' '}
                      {formatCurrencyValue(baseTotalSqm, activeProject.currency)}
                      {displayedTaxPercent > 0 && taxTotalSqm !== null ? (
                        <>
                          {' · '}
                          با مالیات:{' '}
                          <span className="font-semibold text-slate-800">
                            {formatCurrencyValue(
                              taxTotalSqm,
                              activeProject.currency
                            )}
                          </span>
                        </>
                      ) : null}
                    </div>
                  </div>
                );
              })()}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5">
              <div>
                <span className="font-semibold text-slate-800">
                  قیمت هر مترمربع زیربنای مفید (خالص)
                </span>
                {activeProject.usefulAreaSqm &&
                activeProject.usefulAreaSqm > 0 ? (
                  <span className="mr-1.5 text-[11px] text-slate-500">
                    ({formatNumberFa(activeProject.usefulAreaSqm)} مترمربع)
                  </span>
                ) : null}
              </div>
              {(() => {
                const estUsefulSqm = computePerSqm(
                  filteredTotals.est,
                  activeProject.usefulAreaSqm
                );
                const baseUsefulSqm = computePerSqm(
                  filteredTotals.base,
                  activeProject.usefulAreaSqm
                );
                const taxUsefulSqm = computePerSqm(
                  filteredTotals.estWithTax,
                  activeProject.usefulAreaSqm
                );
                if (estUsefulSqm === null || baseUsefulSqm === null) {
                  return (
                    <span className="text-slate-500">
                      زیربنای مفید در مشخصات پروژه ثبت نشده است
                    </span>
                  );
                }
                return (
                  <div className="text-left">
                    <div className="font-bold text-sky-900">
                      {formatCurrencyValue(estUsefulSqm, activeProject.currency)}
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-500">
                      پایه:{' '}
                      {formatCurrencyValue(baseUsefulSqm, activeProject.currency)}
                      {displayedTaxPercent > 0 && taxUsefulSqm !== null ? (
                        <>
                          {' · '}
                          با مالیات:{' '}
                          <span className="font-semibold text-slate-800">
                            {formatCurrencyValue(
                              taxUsefulSqm,
                              activeProject.currency
                            )}
                          </span>
                        </>
                      ) : null}
                    </div>
                  </div>
                );
              })()}
            </div>
          </div>
        </div>

        {/* Section 2: Land-Inclusive & Partnership Share Metrics */}
        <div className="mt-3.5 border-t border-slate-200 pt-3.5 space-y-3 text-xs tabular-nums">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="font-bold text-slate-900">
              هزینه‌ها با احتساب قیمت زمین و مشارکت
            </div>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-slate-700">
              <span>
                قیمت زمین:{' '}
                <strong className="text-slate-900">
                  {formatCurrencyValue(
                    filteredPartnership.landPrice,
                    activeProject.currency
                  )}
                </strong>
              </span>
              <span>
                جمع کل با زمین:{' '}
                <strong className="text-sky-900">
                  {formatCurrencyValue(
                    filteredPartnership.totalEstimatedWithLand,
                    activeProject.currency
                  )}
                </strong>
              </span>
              {displayedTaxPercent > 0 && (
                <span>
                  جمع کل با زمین و مالیات:{' '}
                  <strong className="text-slate-950">
                    {formatCurrencyValue(
                      filteredPartnership.totalEstimatedWithLandAndTax,
                      activeProject.currency
                    )}
                  </strong>
                </span>
              )}
              <span>
                سهم سازنده از زیربنای مفید:{' '}
                <strong className="text-slate-900">
                  {filteredPartnership.builderUsefulAreaSqm !== null &&
                  filteredPartnership.partnershipPercent !== null
                    ? `${formatNumberFa(filteredPartnership.builderUsefulAreaSqm, { maxDecimals: 2 })} مترمربع (${formatPercentFa(filteredPartnership.partnershipPercent)})`
                    : 'تنظیم‌نشده'}
                </strong>
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5">
              <div>
                <span className="font-semibold text-slate-800">
                  مترمربع زیربنای کل (با زمین)
                </span>
                {activeProject.areaSqm && activeProject.areaSqm > 0 ? (
                  <span className="mr-1.5 text-[11px] text-slate-500">
                    ({formatNumberFa(activeProject.areaSqm)} مترمربع)
                  </span>
                ) : null}
              </div>
              {filteredPartnership.estimatedPerTotalSqmWithLand !== null &&
              filteredPartnership.basePerTotalSqmWithLand !== null ? (
                <div className="text-left">
                  <div className="font-bold text-slate-900">
                    {formatCurrencyValue(
                      filteredPartnership.estimatedPerTotalSqmWithLand,
                      activeProject.currency
                    )}
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-500">
                    پایه + زمین:{' '}
                    {formatCurrencyValue(
                      filteredPartnership.basePerTotalSqmWithLand,
                      activeProject.currency
                    )}
                  </div>
                </div>
              ) : (
                <span className="text-slate-500">زیربنای کل ثبت نشده است</span>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5">
              <div>
                <span className="font-semibold text-slate-800">
                  مترمربع زیربنای مفید (با زمین)
                </span>
                {activeProject.usefulAreaSqm &&
                activeProject.usefulAreaSqm > 0 ? (
                  <span className="mr-1.5 text-[11px] text-slate-500">
                    ({formatNumberFa(activeProject.usefulAreaSqm)} مترمربع)
                  </span>
                ) : null}
              </div>
              {filteredPartnership.estimatedPerUsefulSqmWithLand !== null &&
              filteredPartnership.basePerUsefulSqmWithLand !== null ? (
                <div className="text-left">
                  <div className="font-bold text-slate-900">
                    {formatCurrencyValue(
                      filteredPartnership.estimatedPerUsefulSqmWithLand,
                      activeProject.currency
                    )}
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-500">
                    پایه + زمین:{' '}
                    {formatCurrencyValue(
                      filteredPartnership.basePerUsefulSqmWithLand,
                      activeProject.currency
                    )}
                  </div>
                </div>
              ) : (
                <span className="text-slate-500">زیربنای مفید ثبت نشده است</span>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-sky-300 bg-sky-50/70 px-3.5 py-2.5">
              <div>
                <span className="font-bold text-sky-950">
                  سود مشارکت (هزینهٔ هر مترمربع سهم سازنده)
                </span>
                <div className="mt-0.5 text-[11px] text-sky-800">
                  {filteredPartnership.builderUsefulAreaSqm !== null
                    ? `(هزینه ساخت + قیمت زمین) ÷ ${formatNumberFa(filteredPartnership.builderUsefulAreaSqm, { maxDecimals: 2 })} مترمربع سهم سازنده`
                    : 'نیازمند ثبت زیربنای مفید و درصد مشارکت در مشخصات پروژه'}
                </div>
              </div>
              {filteredPartnership.partnershipCostPerBuilderUsefulSqm !== null ? (
                <div className="text-left">
                  <div className="text-sm font-extrabold text-sky-950">
                    {formatCurrencyValue(
                      filteredPartnership.partnershipCostPerBuilderUsefulSqm,
                      activeProject.currency
                    )}
                  </div>
                  <div className="mt-0.5 text-[11px] text-sky-900">
                    {displayedTaxPercent > 0 &&
                    filteredPartnership.partnershipCostWithTaxPerBuilderUsefulSqm !==
                      null ? (
                      <>
                        با مالیات:{' '}
                        <span className="font-semibold">
                          {formatCurrencyValue(
                            filteredPartnership.partnershipCostWithTaxPerBuilderUsefulSqm,
                            activeProject.currency
                          )}
                        </span>
                      </>
                    ) : null}
                    {displayedTaxPercent > 0 &&
                    filteredPartnership.landPrice > 0
                      ? ' · '
                      : null}
                    {filteredPartnership.landPrice > 0 &&
                    filteredPartnership.partnershipPureCostPerBuilderUsefulSqm !==
                      null ? (
                      <>
                        خالص ساخت:{' '}
                        {formatCurrencyValue(
                          filteredPartnership.partnershipPureCostPerBuilderUsefulSqm,
                          activeProject.currency
                        )}
                      </>
                    ) : null}
                  </div>
                </div>
              ) : (
                <span className="text-[11px] font-medium text-sky-800">
                  تنظیم‌نشده
                </span>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Main Expenses Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        {filteredItems.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50/70 px-4 py-2.5">
            <div className="flex items-center gap-2 text-xs text-slate-600 tabular-nums">
              <Layers className="h-4 w-4 text-slate-500" />
              <span>
                {groupedTableData.tagGroups.length > 0 ? (
                  <>
                    {formatNumberFa(groupedTableData.tagGroups.length)} گروه برچسب
                    {groupedTableData.untaggedItems.length > 0
                      ? ` · ${formatNumberFa(groupedTableData.untaggedItems.length)} ردیف بدون برچسب`
                      : ''}
                  </>
                ) : (
                  `${formatNumberFa(filteredItems.length)} ردیف هزینه`
                )}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-lg border border-slate-300 bg-white p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setSortBy('category')}
                  className={`rounded-md px-3 py-1 font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    sortBy === 'category'
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  مرتب‌سازی: دسته‌بندی
                </button>
                <button
                  type="button"
                  onClick={() => setSortBy('date')}
                  className={`rounded-md px-3 py-1 font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    sortBy === 'date'
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  مرتب‌سازی: تاریخ
                </button>
              </div>

              {groupedTableData.tagGroups.length > 0 && (
                <div className="inline-flex rounded-lg border border-slate-300 bg-white p-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setViewMode('grouped')}
                    className={`rounded-md px-3 py-1 font-semibold transition-colors whitespace-nowrap shrink-0 ${
                      viewMode === 'grouped'
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    گروه‌بندی برچسب‌ها
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode('flat')}
                    className={`rounded-md px-3 py-1 font-semibold transition-colors whitespace-nowrap shrink-0 ${
                      viewMode === 'flat'
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    نمایش فهرست ساده
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {filteredItems.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-medium text-slate-700">
              موردی با فیلترهای فعلی یافت نشد.
            </p>
            {!isReadOnlyVersion && (
              <div className="mt-4 flex items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={onOpenManualAdd}
                  className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  ثبت اولین هزینه
                </button>
                <button
                  type="button"
                  onClick={onOpenExcelImport}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  ورود از اکسل
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[920px] text-right text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-4 py-3 font-semibold">
                    دسته‌بندی، عنوان و توضیحات
                  </th>
                  <th className="px-3 py-3 font-semibold">مبلغ پایه</th>
                  <th className="px-3 py-3 font-semibold">درصد مؤثر</th>
                  <th className="px-3 py-3 font-semibold">مبلغ برآوردی</th>
                  <th className="px-3 py-3 font-semibold">اختلاف مبلغی</th>
                  <th className="px-3 py-3 font-semibold">نوع نرخ</th>
                  {!isReadOnlyVersion && (
                    <th className="px-3 py-3 font-semibold text-left">عملیات</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(() => {
                  const renderExpenseRow = (
                    item: VersionItemSnapshot,
                    nested: boolean
                  ) => {
                    const rawExp = rawExpById.get(item.expenseId);
                    const isEditingRate = editingOverrideId === item.expenseId;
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
                        key={item.expenseId}
                        className={`align-top transition-colors ${
                          nested
                            ? 'bg-slate-50/70 hover:bg-slate-100/70'
                            : 'hover:bg-slate-50/80'
                        }`}
                      >
                        <td
                          className={`min-w-[340px] py-4 ${
                            nested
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
                          {rawExp?.description && (
                            <p className="mt-2 text-xs leading-5 text-slate-600 bg-slate-50/80 rounded-lg p-2.5 border border-slate-200/60">
                              {rawExp.description}
                            </p>
                          )}

                          {/* Metadata: distinct name (if present, before date), date, tag, calculation */}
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
                            {!nested && item.tagName && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-semibold text-sky-900">
                                  برچسب: {item.tagName}
                                </span>
                              </>
                            )}
                            {rawExp && isDetailedExpense(rawExp) && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="text-sky-800">
                                  {formatDetailedCalculationSummary(
                                    rawExp,
                                    activeProject.currency
                                  )}
                                </span>
                                {Array.isArray(rawExp.images) &&
                                  rawExp.images.length > 0 && (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span>
                                        {formatNumberFa(rawExp.images.length)}{' '}
                                        تصویر
                                      </span>
                                    </>
                                  )}
                              </>
                            )}
                          </div>
                        </td>

                        <td className="px-3 py-3 font-medium text-slate-900 tabular-nums">
                          {formatCurrencyValue(
                            item.baseAmount,
                            activeProject.currency
                          )}
                        </td>

                        <td className="px-3 py-3 tabular-nums">
                          {isEditingRate && !isReadOnlyVersion ? (
                            <div className="flex items-center gap-1.5">
                              <input
                                type="text"
                                inputMode="decimal"
                                value={overrideInputRaw}
                                onChange={(e) =>
                                  setOverrideInputRaw(
                                    normalizeDigits(e.target.value)
                                  )
                                }
                                aria-label={`درصد مستقل برای ${displayLabel}`}
                                className="w-16 rounded border border-sky-700 px-2 py-1 text-xs font-bold tabular-nums"
                              />
                              <button
                                type="button"
                                onClick={() => handleSaveOverride(item.expenseId)}
                                className="rounded bg-slate-900 px-2 py-1 text-[11px] font-semibold text-white"
                              >
                                ثبت
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingOverrideId(null)}
                                className="rounded border border-slate-300 px-2 py-1 text-[11px] text-slate-600"
                              >
                                لغو
                              </button>
                            </div>
                          ) : (
                            <div className="flex items-center gap-2">
                              <span
                                className={`font-bold ${
                                  item.effectivePercent > 0
                                    ? 'text-red-700'
                                    : item.effectivePercent < 0
                                      ? 'text-emerald-700'
                                      : 'text-slate-700'
                                }`}
                              >
                                {formatPercentFa(item.effectivePercent, {
                                  showPlus: true,
                                })}
                              </span>
                              {!isReadOnlyVersion && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingOverrideId(item.expenseId);
                                    setOverrideInputRaw(
                                      item.rateSource === 'INDEPENDENT' &&
                                        item.overridePercent !== null
                                        ? String(item.overridePercent)
                                        : String(item.effectivePercent)
                                    );
                                  }}
                                  aria-label={`تنظیم درصد مستقل برای ${displayLabel}`}
                                  className="text-[11px] font-medium text-sky-800 hover:underline"
                                >
                                  تغییر
                                </button>
                              )}
                            </div>
                          )}
                        </td>

                        <td className="px-3 py-3 font-bold text-slate-900 tabular-nums">
                          <div>
                            {formatCurrencyValue(
                              item.estimatedAmount,
                              activeProject.currency
                            )}
                          </div>
                          {typeof item.shareOfDirectParentEstimatedPercent ===
                            'number' && (
                            <div className="mt-0.5 text-[11px] font-medium text-sky-800">
                              سهم از والد:{' '}
                              {formatPercentFa(
                                item.shareOfDirectParentEstimatedPercent
                              )}
                            </div>
                          )}
                        </td>

                        <td
                          className={`px-3 py-3 font-medium tabular-nums ${
                            item.diffFromBaseAmount > 0
                              ? 'text-red-700'
                              : item.diffFromBaseAmount < 0
                                ? 'text-emerald-700'
                                : 'text-slate-500'
                          }`}
                        >
                          {formatNumberFa(item.diffFromBaseAmount, {
                            showPlus: true,
                          })}
                        </td>

                        <td className="px-3 py-3">
                          {item.rateSource === 'INDEPENDENT' ? (
                            <div className="flex items-center gap-2">
                              <span className="font-semibold text-amber-800">
                                درصد مستقل
                              </span>
                              {!isReadOnlyVersion && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleClearOverride(item.expenseId)
                                  }
                                  aria-label={`حذف درصد مستقل ${displayLabel} و بازگشت به نرخ برچسب یا دسته`}
                                  title="حذف درصد مستقل و بازگشت به نرخ برچسب یا دسته"
                                  className="inline-flex items-center gap-1 text-[11px] text-slate-600 hover:text-slate-950 underline"
                                >
                                  <RotateCcw className="h-3 w-3" />
                                  حذف مستقل
                                </button>
                              )}
                            </div>
                          ) : item.rateSource === 'TAG' ? (
                            <span className="font-semibold text-sky-900">
                              نرخ برچسب
                              {!nested && item.tagName
                                ? ` (${item.tagName})`
                                : ''}
                            </span>
                          ) : (
                            <span className="text-slate-600">پیروی از دسته</span>
                          )}
                        </td>

                        {!isReadOnlyVersion && (
                          <td className="px-3 py-3 text-left">
                            <div className="inline-flex items-center gap-1">
                              {rawExp && (
                                <button
                                  type="button"
                                  onClick={() => onOpenManualEdit(rawExp)}
                                  aria-label={`ویرایش هزینه ${displayLabel}`}
                                  className="rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                                >
                                  <Edit3 className="h-3.5 w-3.5" />
                                </button>
                              )}
                              {rawExp && (
                                <button
                                  type="button"
                                  onClick={() => setExpenseToDelete(rawExp)}
                                  aria-label={`حذف هزینه ${displayLabel}`}
                                  className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-700"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          </td>
                        )}
                      </tr>
                    );
                  };

                  if (
                    viewMode === 'flat' ||
                    groupedTableData.tagGroups.length === 0
                  ) {
                    return filteredItems.map((item) =>
                      renderExpenseRow(item, false)
                    );
                  }

                  return (
                    <>
                      {groupedTableData.tagGroups.map((group) => {
                        const isExpanded = Boolean(expandedTagIds[group.tagId]);
                        const isEditingTagRate =
                          editingTagRateId === group.tagId;
                        const canEditTagRate =
                          !isReadOnlyVersion &&
                          projectTags.some((t) => t.id === group.tagId);

                        return (
                          <React.Fragment key={`tag-group-${group.tagId}`}>
                            <tr className="bg-white hover:bg-slate-50/90 transition-colors align-top">
                              <td className="min-w-[340px] px-4 py-3.5">
                                <button
                                  type="button"
                                  aria-expanded={isExpanded}
                                  onClick={() =>
                                    setExpandedTagIds((prev) => ({
                                      ...prev,
                                      [group.tagId]: !prev[group.tagId],
                                    }))
                                  }
                                  className="flex items-center gap-2 text-right font-bold text-slate-900 hover:text-sky-900"
                                >
                                  {isExpanded ? (
                                    <ChevronDown className="h-4 w-4 text-slate-600 shrink-0" />
                                  ) : (
                                    <ChevronLeft className="h-4 w-4 text-slate-500 shrink-0" />
                                  )}
                                  <Tag className="h-3.5 w-3.5 text-sky-800 shrink-0" />
                                  <span>{group.tagName}</span>
                                  <span className="text-[11px] font-medium text-slate-500 tabular-nums">
                                    ({formatNumberFa(group.items.length)} ردیف)
                                  </span>
                                </button>
                                {(group.categoriesLabel ||
                                  group.latestDateJalali ||
                                  group.quantitySummaryLabel ||
                                  group.weightedPrice.averageBasePrice !==
                                    null) && (
                                  <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 pr-6 text-[11px] text-slate-500 tabular-nums whitespace-normal break-words leading-5">
                                    {group.categoriesLabel && (
                                      <span className="font-semibold text-slate-700 whitespace-normal break-words">
                                        {group.categoriesLabel}
                                      </span>
                                    )}
                                    {group.categoriesLabel &&
                                      group.latestDateJalali && (
                                        <span aria-hidden="true">·</span>
                                      )}
                                    {group.latestDateJalali && (
                                      <span>
                                        آخرین ثبت:{' '}
                                        {formatJalaliDisplay(
                                          group.latestDateJalali
                                        )}
                                      </span>
                                    )}
                                    {group.quantitySummaryLabel && (
                                      <>
                                        {(group.categoriesLabel ||
                                          group.latestDateJalali) && (
                                          <span aria-hidden="true">·</span>
                                        )}
                                        <span>
                                          مقدار کل: {group.quantitySummaryLabel}
                                        </span>
                                      </>
                                    )}
                                    {group.weightedPrice.averageBasePrice !==
                                      null && (
                                      <>
                                        {(group.categoriesLabel ||
                                          group.latestDateJalali ||
                                          group.quantitySummaryLabel) && (
                                          <span aria-hidden="true">·</span>
                                        )}
                                        <span>
                                          میانگین قیمت:{' '}
                                          {group.weightedPrice.averageBaseLabel}
                                        </span>
                                      </>
                                    )}
                                  </div>
                                )}
                              </td>

                              <td className="px-3 py-3 font-semibold text-slate-900 tabular-nums">
                                <div>
                                  {formatCurrencyValue(
                                    group.totalBaseAmount,
                                    activeProject.currency
                                  )}
                                </div>
                                {group.weightedPrice.averageBasePrice !==
                                  null && (
                                  <div className="mt-0.5 text-[11px] font-normal text-slate-500">
                                    میانگین:{' '}
                                    {group.weightedPrice.averageBaseLabel}
                                  </div>
                                )}
                              </td>

                              <td className="px-3 py-3 tabular-nums">
                                {isEditingTagRate && canEditTagRate ? (
                                  <div className="flex items-center gap-1.5">
                                    <input
                                      type="text"
                                      inputMode="decimal"
                                      value={tagRateInputRaw}
                                      onChange={(e) =>
                                        setTagRateInputRaw(
                                          normalizeDigits(e.target.value)
                                        )
                                      }
                                      aria-label={`درصد تعدیل برچسب ${group.tagName}`}
                                      className="w-16 rounded border border-sky-700 px-2 py-1 text-xs font-bold tabular-nums"
                                    />
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleSaveTagRateInline(group.tagId)
                                      }
                                      className="rounded bg-slate-900 px-2 py-1 text-[11px] font-semibold text-white"
                                    >
                                      ثبت
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setEditingTagRateId(null)}
                                      className="rounded border border-slate-300 px-2 py-1 text-[11px] text-slate-600"
                                    >
                                      لغو
                                    </button>
                                  </div>
                                ) : (
                                  <div>
                                    <div className="flex items-center gap-2">
                                      <span
                                        className={`font-bold ${
                                          group.tagPercent > 0
                                            ? 'text-red-700'
                                            : group.tagPercent < 0
                                              ? 'text-emerald-700'
                                              : 'text-slate-700'
                                        }`}
                                      >
                                        {formatPercentFa(group.tagPercent, {
                                          showPlus: true,
                                        })}
                                      </span>
                                      {canEditTagRate && (
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setEditingTagRateId(group.tagId);
                                            setTagRateInputRaw(
                                              String(group.tagPercent)
                                            );
                                          }}
                                          aria-label={`تغییر درصد برچسب ${group.tagName}`}
                                          className="text-[11px] font-medium text-sky-800 hover:underline"
                                        >
                                          تغییر
                                        </button>
                                      )}
                                    </div>
                                    {Math.abs(
                                      group.blendedPercent - group.tagPercent
                                    ) > 0.01 && (
                                      <div className="mt-0.5 text-[11px] text-slate-500">
                                        میانگین ردیف‌ها:{' '}
                                        {formatPercentFa(group.blendedPercent, {
                                          showPlus: true,
                                        })}
                                      </div>
                                    )}
                                  </div>
                                )}
                              </td>

                              <td className="px-3 py-3 font-bold text-slate-900 tabular-nums">
                                <div>
                                  {formatCurrencyValue(
                                    group.totalEstimatedAmount,
                                    activeProject.currency
                                  )}
                                </div>
                                {group.weightedPrice.averageBasePrice !==
                                  null && (
                                  <div className="mt-0.5 text-[11px] font-semibold text-sky-900">
                                    میانگین تعدیل‌شده:{' '}
                                    {group.effectiveAverageLabel}
                                  </div>
                                )}
                                {group.tagPercent !== 0 &&
                                  group.rateSummary === 'MIXED' &&
                                  group.weightedPrice.averageAdjustedLabel !==
                                    group.effectiveAverageLabel && (
                                    <div className="mt-0.5 text-[11px] font-normal text-slate-500">
                                      با نرخ برچسب:{' '}
                                      {group.weightedPrice.averageAdjustedLabel}
                                    </div>
                                  )}
                              </td>

                              <td
                                className={`px-3 py-3 font-semibold tabular-nums ${
                                  group.totalDiffAmount > 0
                                    ? 'text-red-700'
                                    : group.totalDiffAmount < 0
                                      ? 'text-emerald-700'
                                      : 'text-slate-500'
                                }`}
                              >
                                {formatNumberFa(group.totalDiffAmount, {
                                  showPlus: true,
                                })}
                              </td>

                              <td className="px-3 py-3">
                                {group.rateSummary === 'TAG' ? (
                                  <span className="font-semibold text-sky-900">
                                    نرخ برچسب
                                  </span>
                                ) : group.rateSummary === 'INDEPENDENT' ? (
                                  <span className="font-semibold text-amber-800">
                                    همه مستقل
                                  </span>
                                ) : group.rateSummary === 'MIXED' ? (
                                  <span className="font-medium text-slate-700">
                                    ترکیبی (برچسب / مستقل / دسته)
                                  </span>
                                ) : (
                                  <span className="text-slate-600">
                                    پیروی از دسته
                                  </span>
                                )}
                              </td>

                              {!isReadOnlyVersion && (
                                <td className="px-3 py-3 text-left">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setExpandedTagIds((prev) => ({
                                        ...prev,
                                        [group.tagId]: !prev[group.tagId],
                                      }))
                                    }
                                    className="text-[11px] font-medium text-sky-800 hover:underline whitespace-nowrap"
                                  >
                                    {isExpanded ? 'بستن' : 'مشاهده اقلام'}
                                  </button>
                                </td>
                              )}
                            </tr>

                            {isExpanded &&
                              group.items.map((item) =>
                                renderExpenseRow(item, true)
                              )}
                          </React.Fragment>
                        );
                      })}

                      {groupedTableData.untaggedItems.length > 0 && (
                        <>
                          <tr className="bg-slate-50/70">
                            <td
                              colSpan={isReadOnlyVersion ? 6 : 7}
                              className="px-4 py-2 text-[11px] font-bold text-slate-600"
                            >
                              ردیف‌های بدون برچسب (
                              {formatNumberFa(
                                groupedTableData.untaggedItems.length
                              )}
                              )
                            </td>
                          </tr>
                          {groupedTableData.untaggedItems.map((item) =>
                            renderExpenseRow(item, false)
                          )}
                        </>
                      )}
                    </>
                  );
                })()}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <TagManagerModal
        open={tagManagerOpen}
        onClose={() => setTagManagerOpen(false)}
      />

      <ConfirmModal
        open={Boolean(expenseToDelete)}
        title="تأیید حذف هزینه"
        description={
          expenseToDelete
            ? `آیا از حذف هزینهٔ «${
                hasDistinctExpenseTitle(
                  expenseToDelete.title,
                  expenseToDelete.categoryName
                )
                  ? expenseToDelete.title
                  : expenseToDelete.categoryName
              }» از هزینه‌های پایهٔ این پروژه مطمئن هستید؟ نسخه‌های قیمت‌گذاری ذخیره‌شدهٔ قبلی دست‌نخورده باقی می‌مانند.`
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
    </div>
  );
}
