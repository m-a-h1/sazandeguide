import type {
  CategoryBreakdownItem,
  CategoryItem,
  ExpenseItem,
  PartnershipValuationMetrics,
  PricingVersion,
  ProjectCurrency,
  ProjectValuation,
  VersionItemSnapshot,
} from '../types/app';
import {
  computeCategoryTreeRollup,
  getExpenseCategoryPath,
  resolveHierarchicalCategoryRate,
} from './categoryTree';
import { normalizeDigits, toPersianDigits } from './jalali';

/**
 * Computes effective rate with strict replacement priority:
 * 1. If expense has an independent overridePercent (not null/undefined), ONLY that overridePercent applies.
 * 2. Else if expense has a tag with a non-zero tagRate, that tagRate applies.
 * 3. Otherwise, the category rate applies.
 * Never adds or multiplies rates together.
 */
export function computeEffectiveRate(
  categoryRate: number,
  overridePercent: number | null | undefined,
  tagRate?: number | null
): {
  effectivePercent: number;
  rateSource: 'CATEGORY' | 'TAG' | 'INDEPENDENT';
} {
  if (
    overridePercent !== null &&
    overridePercent !== undefined &&
    Number.isFinite(overridePercent)
  ) {
    return {
      effectivePercent: overridePercent,
      rateSource: 'INDEPENDENT',
    };
  }
  if (
    tagRate !== null &&
    tagRate !== undefined &&
    Number.isFinite(tagRate) &&
    tagRate !== 0
  ) {
    return {
      effectivePercent: tagRate,
      rateSource: 'TAG',
    };
  }
  return {
    effectivePercent: Number.isFinite(categoryRate) ? categoryRate : 0,
    rateSource: 'CATEGORY',
  };
}

/**
 * Exact valuation formula without premature rounding:
 * estimatedAmount = referenceAmount * (1 + effectivePercent / 100)
 */
export function computeEstimatedAmount(
  referenceAmount: number,
  effectivePercent: number
): number {
  return referenceAmount * (1 + effectivePercent / 100);
}

export function computePerSqm(
  amount: number,
  areaSqm: number | null | undefined
): number | null {
  if (
    typeof areaSqm !== 'number' ||
    !Number.isFinite(areaSqm) ||
    areaSqm <= 0
  ) {
    return null;
  }
  return amount / areaSqm;
}

export function computePartnershipMetrics(params: {
  pureBaseAmount: number;
  pureEstimatedAmount: number;
  taxPercent?: number;
  landPrice?: number;
  areaSqm: number | null | undefined;
  usefulAreaSqm: number | null | undefined;
  partnershipPercent: number | null | undefined;
}): PartnershipValuationMetrics {
  const {
    pureBaseAmount,
    pureEstimatedAmount,
    taxPercent = 0,
    landPrice = 0,
    areaSqm,
    usefulAreaSqm,
    partnershipPercent,
  } = params;

  const safeLand =
    typeof landPrice === 'number' && Number.isFinite(landPrice) && landPrice >= 0
      ? landPrice
      : 0;
  const safeTax =
    typeof taxPercent === 'number' && Number.isFinite(taxPercent) && taxPercent >= 0
      ? taxPercent
      : 0;
  const safePartnership =
    typeof partnershipPercent === 'number' &&
    Number.isFinite(partnershipPercent) &&
    partnershipPercent > 0 &&
    partnershipPercent <= 100
      ? partnershipPercent
      : null;

  const validUseful =
    typeof usefulAreaSqm === 'number' &&
    Number.isFinite(usefulAreaSqm) &&
    usefulAreaSqm > 0
      ? usefulAreaSqm
      : null;

  const builderUsefulAreaSqm =
    validUseful !== null && safePartnership !== null
      ? validUseful * (safePartnership / 100)
      : null;

  const totalBaseWithLand = pureBaseAmount + safeLand;
  const totalEstimatedWithLand = pureEstimatedAmount + safeLand;
  const estimatedTaxAmount = pureEstimatedAmount * (safeTax / 100);
  const totalEstimatedWithLandAndTax =
    pureEstimatedAmount + estimatedTaxAmount + safeLand;

  return {
    landPrice: safeLand,
    partnershipPercent: safePartnership,
    builderUsefulAreaSqm,
    totalBaseWithLand,
    totalEstimatedWithLand,
    totalEstimatedWithLandAndTax,
    basePerTotalSqmWithLand: computePerSqm(totalBaseWithLand, areaSqm),
    estimatedPerTotalSqmWithLand: computePerSqm(totalEstimatedWithLand, areaSqm),
    basePerUsefulSqmWithLand: computePerSqm(totalBaseWithLand, usefulAreaSqm),
    estimatedPerUsefulSqmWithLand: computePerSqm(
      totalEstimatedWithLand,
      usefulAreaSqm
    ),
    partnershipCostPerBuilderUsefulSqm: computePerSqm(
      totalEstimatedWithLand,
      builderUsefulAreaSqm
    ),
    partnershipCostWithTaxPerBuilderUsefulSqm: computePerSqm(
      totalEstimatedWithLandAndTax,
      builderUsefulAreaSqm
    ),
    partnershipPureCostPerBuilderUsefulSqm: computePerSqm(
      pureEstimatedAmount,
      builderUsefulAreaSqm
    ),
  };
}

export function calculateProjectValuation(params: {
  expenses: ExpenseItem[];
  categories?: CategoryItem[];
  categoryRates: Record<string, number>;
  tagRatesById?: Record<number, number>;
  areaSqm: number | null;
  usefulAreaSqm?: number | null;
  taxPercent?: number;
  landPrice?: number;
  partnershipPercent?: number | null;
  referenceVersion?: PricingVersion | null;
}): ProjectValuation {
  const {
    expenses,
    categories = [],
    categoryRates,
    tagRatesById = {},
    areaSqm,
    usefulAreaSqm = null,
    taxPercent = 0,
    landPrice = 0,
    partnershipPercent = null,
    referenceVersion,
  } = params;
  const safeTaxPercent =
    typeof taxPercent === 'number' && Number.isFinite(taxPercent) && taxPercent >= 0
      ? taxPercent
      : 0;

  const refItemsById = new Map<number, VersionItemSnapshot>();
  if (referenceVersion) {
    for (const item of referenceVersion.itemsSnapshot) {
      refItemsById.set(item.expenseId, item);
    }
  }

  let totalBaseAmount = 0;
  let totalReferenceAmount = 0;
  let totalEstimatedAmount = 0;

  const catTotals = new Map<
    string,
    { baseAmount: number; estimatedAmount: number; itemCount: number }
  >();

  const rawItems: VersionItemSnapshot[] = expenses.map((exp) => {
    const categoryPath = getExpenseCategoryPath(exp);
    const categoryRateApplied = resolveHierarchicalCategoryRate(
      categoryPath,
      categoryRates
    ).rate;
    const tagRateApplied =
      typeof exp.tagId === 'number' && Number.isFinite(tagRatesById[exp.tagId])
        ? tagRatesById[exp.tagId]
        : null;
    const { effectivePercent, rateSource } = computeEffectiveRate(
      categoryRateApplied,
      exp.overridePercent,
      tagRateApplied
    );

    const refSnapshot = referenceVersion
      ? refItemsById.get(exp.id)
      : undefined;
    const referenceAmount = refSnapshot
      ? refSnapshot.estimatedAmount
      : exp.baseAmount;

    const estimatedAmount = computeEstimatedAmount(
      referenceAmount,
      effectivePercent
    );
    const diffFromBaseAmount = estimatedAmount - exp.baseAmount;
    const diffFromBasePercent =
      exp.baseAmount > 0 ? (diffFromBaseAmount / exp.baseAmount) * 100 : 0;

    totalBaseAmount += exp.baseAmount;
    totalReferenceAmount += referenceAmount;
    totalEstimatedAmount += estimatedAmount;

    const existingCat = catTotals.get(exp.categoryName) ?? {
      baseAmount: 0,
      estimatedAmount: 0,
      itemCount: 0,
    };
    existingCat.baseAmount += exp.baseAmount;
    existingCat.estimatedAmount += estimatedAmount;
    existingCat.itemCount += 1;
    catTotals.set(exp.categoryName, existingCat);

    return {
      expenseId: exp.id,
      title: exp.title,
      categoryName: exp.categoryName,
      subcategory: exp.subcategory,
      categoryPath,
      dateJalali: exp.dateJalali,
      baseAmount: exp.baseAmount,
      referenceAmount,
      categoryRateApplied,
      overridePercent:
        rateSource === 'INDEPENDENT' ? (exp.overridePercent ?? null) : null,
      effectivePercent,
      rateSource,
      tagId: exp.tagId ?? null,
      tagName: exp.tagName ?? '',
      estimatedAmount,
      diffFromBaseAmount,
      diffFromBasePercent,
    };
  });

  const treeRollup = computeCategoryTreeRollup(categories, rawItems);
  const items: VersionItemSnapshot[] = rawItems.map((item) => {
    const share = treeRollup.itemSharesByExpenseId.get(item.expenseId);
    return {
      ...item,
      shareOfDirectParentBasePercent: share?.shareOfDirectParentBasePercent ?? 0,
      shareOfDirectParentEstimatedPercent:
        share?.shareOfDirectParentEstimatedPercent ?? 0,
      shareOfProjectBasePercent: share?.shareOfProjectBasePercent ?? 0,
      shareOfProjectEstimatedPercent: share?.shareOfProjectEstimatedPercent ?? 0,
    };
  });

  const baseTaxAmount = totalBaseAmount * (safeTaxPercent / 100);
  const totalBaseWithTax = totalBaseAmount + baseTaxAmount;
  const estimatedTaxAmount = totalEstimatedAmount * (safeTaxPercent / 100);
  const totalEstimatedWithTax = totalEstimatedAmount + estimatedTaxAmount;

  const diffFromBaseAmount = totalEstimatedAmount - totalBaseAmount;
  const diffFromBasePercent =
    totalBaseAmount > 0 ? (diffFromBaseAmount / totalBaseAmount) * 100 : 0;

  const basePerSqm = computePerSqm(totalBaseAmount, areaSqm);
  const estimatedPerSqm = computePerSqm(totalEstimatedAmount, areaSqm);
  const basePerUsefulSqm = computePerSqm(totalBaseAmount, usefulAreaSqm);
  const estimatedPerUsefulSqm = computePerSqm(
    totalEstimatedAmount,
    usefulAreaSqm
  );

  const partnership = computePartnershipMetrics({
    pureBaseAmount: totalBaseAmount,
    pureEstimatedAmount: totalEstimatedAmount,
    taxPercent: safeTaxPercent,
    landPrice,
    areaSqm,
    usefulAreaSqm,
    partnershipPercent,
  });

  const categoryBreakdown: CategoryBreakdownItem[] = Array.from(
    catTotals.entries()
  )
    .map(([categoryName, data]) => ({
      categoryName,
      baseAmount: data.baseAmount,
      estimatedAmount: data.estimatedAmount,
      shareOfBasePercent:
        totalBaseAmount > 0 ? (data.baseAmount / totalBaseAmount) * 100 : 0,
      shareOfEstimatedPercent:
        totalEstimatedAmount > 0
          ? (data.estimatedAmount / totalEstimatedAmount) * 100
          : 0,
      itemCount: data.itemCount,
    }))
    .sort((a, b) => b.estimatedAmount - a.estimatedAmount);

  return {
    items,
    totalBaseAmount,
    totalReferenceAmount,
    totalEstimatedAmount,
    taxPercent: safeTaxPercent,
    baseTaxAmount,
    totalBaseWithTax,
    estimatedTaxAmount,
    totalEstimatedWithTax,
    diffFromBaseAmount,
    diffFromBasePercent,
    basePerSqm,
    estimatedPerSqm,
    basePerUsefulSqm,
    estimatedPerUsefulSqm,
    partnership,
    categoryBreakdown,
    categoryTreeBreakdown: treeRollup.tree,
  };
}

export function buildVersionPayload(params: {
  projectId: number;
  name: string;
  versionDateJalali: string;
  description: string;
  expenses: ExpenseItem[];
  categories?: CategoryItem[];
  categoryRates: Record<string, number>;
  tagRatesById?: Record<number, number>;
  taxPercent?: number;
  landPrice?: number;
  partnershipPercent?: number | null;
  referenceVersion?: PricingVersion | null;
}): Omit<PricingVersion, 'id' | 'createdAt'> {
  const {
    projectId,
    name,
    versionDateJalali,
    description,
    expenses,
    categories = [],
    categoryRates,
    tagRatesById = {},
    taxPercent = 0,
    landPrice = 0,
    partnershipPercent = null,
    referenceVersion,
  } = params;

  const valuation = calculateProjectValuation({
    expenses,
    categories,
    categoryRates,
    tagRatesById,
    areaSqm: null,
    taxPercent,
    landPrice,
    partnershipPercent,
    referenceVersion,
  });

  return {
    projectId,
    name: name.trim(),
    versionDateJalali: normalizeDigits(versionDateJalali.trim()),
    description: description.trim(),
    baseReferenceType: referenceVersion ? 'VERSION' : 'BASE',
    parentVersionId: referenceVersion ? referenceVersion.id : null,
    parentVersionName: referenceVersion ? referenceVersion.name : null,
    categoryRatesSnapshot: { ...categoryRates },
    taxPercentSnapshot: valuation.taxPercent,
    landPriceSnapshot: valuation.partnership.landPrice,
    partnershipPercentSnapshot: valuation.partnership.partnershipPercent,
    totalBaseAmount: valuation.totalBaseAmount,
    totalReferenceAmount: valuation.totalReferenceAmount,
    totalEstimatedAmount: valuation.totalEstimatedAmount,
    diffFromBaseAmount: valuation.diffFromBaseAmount,
    diffFromBasePercent: valuation.diffFromBasePercent,
    itemsSnapshot: valuation.items.map((item) => ({ ...item })),
  };
}

export function formatNumberFa(
  value: number,
  options?: { maxDecimals?: number; showPlus?: boolean }
): string {
  if (!Number.isFinite(value)) return '۰';
  const maxDecimals = options?.maxDecimals ?? 0;
  const rounded =
    maxDecimals === 0
      ? Math.round(value)
      : Number(value.toFixed(maxDecimals));
  const isNeg = rounded < 0;
  const absVal = Math.abs(rounded);

  const [intPart, fracPart] = String(absVal).split('.');
  const formattedInt = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, '٬');
  const combined = fracPart ? `${formattedInt}٫${fracPart}` : formattedInt;

  const sign = isNeg ? '−' : options?.showPlus && rounded > 0 ? '+' : '';
  return toPersianDigits(`${sign}${combined}`);
}

export function formatCurrencyValue(
  value: number,
  currency: ProjectCurrency
): string {
  const numStr = formatNumberFa(value, { maxDecimals: 0 });
  if (currency === 'تعیین‌نشده') {
    return numStr;
  }
  return `${numStr} ${currency}`;
}

export function formatPercentFa(
  value: number,
  options?: { showPlus?: boolean }
): string {
  if (!Number.isFinite(value)) return '۰٪';
  const rounded = Math.round(value * 100) / 100;
  const numStr = formatNumberFa(rounded, {
    maxDecimals: Number.isInteger(rounded) ? 0 : 2,
    showPlus: options?.showPlus,
  });
  return `${numStr}٪`;
}

export function parseStrictNumericInput(raw: string): number | null {
  const normalized = normalizeDigits(String(raw ?? '').trim());
  if (!normalized) return null;
  // Disallow commas, currency words, or letters if strict mode, or strip ASCII commas for manual entry helper
  const cleaned = normalized.replace(/٬|,/g, '').replace(/٫/g, '.');
  if (!/^-?\d+(\.\d+)?$/.test(cleaned)) return null;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : null;
}

export function formatNumericInputWithCommas(
  raw: string,
  options?: { allowDecimal?: boolean; allowNegative?: boolean }
): string {
  const allowDecimal = options?.allowDecimal ?? false;
  const allowNegative = options?.allowNegative ?? false;

  let text = normalizeDigits(String(raw ?? ''))
    .replace(/٬|,/g, '')
    .replace(/٫/g, '.')
    .trim();

  if (!text) return '';

  let sign = '';
  if (allowNegative && text.startsWith('-')) {
    sign = '-';
    text = text.slice(1);
  }
  text = text.replace(/-/g, '');

  if (!allowDecimal) {
    const digitsOnly = text.replace(/[^\d]/g, '');
    if (!digitsOnly) return sign;
    return `${sign}${digitsOnly.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}`;
  }

  let hasDot = false;
  let intPart = '';
  let fracPart = '';
  for (const ch of text) {
    if (ch >= '0' && ch <= '9') {
      if (hasDot) {
        fracPart += ch;
      } else {
        intPart += ch;
      }
    } else if (ch === '.' && !hasDot) {
      hasDot = true;
    }
  }

  if (!intPart && !hasDot) return sign;
  const formattedInt = (intPart || '0').replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return hasDot ? `${sign}${formattedInt}.${fracPart}` : `${sign}${formattedInt}`;
}
