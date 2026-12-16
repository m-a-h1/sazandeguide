import type {
  PropertyAsset,
  PropertyAssetType,
  PropertyPortfolioBreakdownItem,
  PropertyPortfolioSummary,
} from '../types/app';
import { parseJalaliDate, toPersianDigits } from './jalali';

export interface PropertyTypeDefinition {
  id: PropertyAssetType;
  label: string;
  categoryGroup: 'real_estate' | 'precious' | 'currency' | 'other';
  primaryMetricLabel: string;
  primaryMetricUnit: string;
}

export const PROPERTY_TYPE_DEFINITIONS: PropertyTypeDefinition[] = [
  {
    id: 'land',
    label: 'زمین',
    categoryGroup: 'real_estate',
    primaryMetricLabel: 'متراژ زمین',
    primaryMetricUnit: 'متر مربع',
  },
  {
    id: 'building',
    label: 'ساختمان',
    categoryGroup: 'real_estate',
    primaryMetricLabel: 'متراژ کل بنا',
    primaryMetricUnit: 'متر مربع',
  },
  {
    id: 'unit',
    label: 'واحد',
    categoryGroup: 'real_estate',
    primaryMetricLabel: 'متراژ واحد',
    primaryMetricUnit: 'متر مربع',
  },
  {
    id: 'commercial',
    label: 'ملک تجاری',
    categoryGroup: 'real_estate',
    primaryMetricLabel: 'متراژ ملک تجاری',
    primaryMetricUnit: 'متر مربع',
  },
  {
    id: 'gold',
    label: 'طلا',
    categoryGroup: 'precious',
    primaryMetricLabel: 'وزن طلا',
    primaryMetricUnit: 'گرم',
  },
  {
    id: 'dollar',
    label: 'دلار',
    categoryGroup: 'currency',
    primaryMetricLabel: 'مقدار دلار',
    primaryMetricUnit: 'دلار',
  },
  {
    id: 'other',
    label: 'سایر دارایی‌ها',
    categoryGroup: 'other',
    primaryMetricLabel: 'تعداد / مقدار',
    primaryMetricUnit: 'واحد',
  },
];

const PROPERTY_TYPE_SET = new Set<PropertyAssetType>(
  PROPERTY_TYPE_DEFINITIONS.map((item) => item.id)
);

export function isValidPropertyAssetType(
  raw: unknown
): raw is PropertyAssetType {
  return (
    typeof raw === 'string' && PROPERTY_TYPE_SET.has(raw as PropertyAssetType)
  );
}

export function isRealEstatePropertyType(type: PropertyAssetType): boolean {
  return (
    type === 'land' ||
    type === 'building' ||
    type === 'unit' ||
    type === 'commercial'
  );
}

export function getPropertyTypeDefinition(
  type: PropertyAssetType
): PropertyTypeDefinition {
  return (
    PROPERTY_TYPE_DEFINITIONS.find((item) => item.id === type) ??
    PROPERTY_TYPE_DEFINITIONS[PROPERTY_TYPE_DEFINITIONS.length - 1]
  );
}

export function getPropertyTypeLabel(type: PropertyAssetType): string {
  return getPropertyTypeDefinition(type).label;
}

function parseOptionalPositiveNumber(
  raw: unknown
): { valid: boolean; value: number | null } {
  if (raw === undefined || raw === null || raw === '') {
    return { valid: true, value: null };
  }
  const num = Number(raw);
  if (!Number.isFinite(num) || num < 0) {
    return { valid: false, value: null };
  }
  return { valid: true, value: Math.round(num * 1000) / 1000 };
}

export interface ValidatedPropertyAssetInput {
  type: PropertyAssetType;
  title: string;
  estimatedTotalValue: number;
  purchaseValue: number | null;
  areaSqm: number | null;
  usefulAreaSqm: number | null;
  weightGrams: number | null;
  karat: number | null;
  coinCount: number | null;
  currencyAmount: number | null;
  quantity: number | null;
  unitLabel: string;
  unitPrice: number | null;
  floorsOrUnitNo: string;
  documentStatus: string;
  locationOrHolder: string;
  acquisitionDateJalali: string;
  notes: string;
}

export function validatePropertyAssetInput(raw: Record<string, unknown>): {
  valid: boolean;
  data?: ValidatedPropertyAssetInput;
  error?: string;
} {
  if (!isValidPropertyAssetType(raw.type)) {
    return { valid: false, error: 'نوع ملک یا دارایی انتخاب‌شده معتبر نیست.' };
  }
  const type = raw.type;

  const title = typeof raw.title === 'string' ? raw.title.trim().slice(0, 140) : '';
  if (title.length < 2) {
    return { valid: false, error: 'عنوان ملک یا دارایی باید حداقل ۲ کاراکتر باشد.' };
  }

  const totalValNum = Number(raw.estimatedTotalValue);
  if (!Number.isFinite(totalValNum) || totalValNum < 0) {
    return { valid: false, error: 'ارزش کل تخمینی باید یک عدد غیرمنفی معتبر باشد.' };
  }
  const estimatedTotalValue = Math.round(totalValNum);

  const purchaseValParsed = parseOptionalPositiveNumber(raw.purchaseValue);
  if (!purchaseValParsed.valid) {
    return { valid: false, error: 'قیمت خرید یا بهای تمام‌شده معتبر نیست.' };
  }

  const unitPriceParsed = parseOptionalPositiveNumber(raw.unitPrice);
  if (!unitPriceParsed.valid) {
    return { valid: false, error: 'قیمت واحد معتبر نیست.' };
  }

  let areaSqm: number | null = null;
  let usefulAreaSqm: number | null = null;
  let weightGrams: number | null = null;
  let karat: number | null = null;
  let coinCount: number | null = null;
  let currencyAmount: number | null = null;
  let quantity: number | null = null;
  let unitLabel = '';
  let floorsOrUnitNo = '';
  let documentStatus = '';

  if (isRealEstatePropertyType(type)) {
    const areaParsed = parseOptionalPositiveNumber(raw.areaSqm);
    if (!areaParsed.valid || areaParsed.value === null || areaParsed.value <= 0) {
      return {
        valid: false,
        error: `وارد کردن متراژ معتبر (بزرگ‌تر از صفر) برای ${getPropertyTypeLabel(type)} الزامی است.`,
      };
    }
    areaSqm = areaParsed.value;

    const usefulParsed = parseOptionalPositiveNumber(raw.usefulAreaSqm);
    if (!usefulParsed.valid) {
      return { valid: false, error: 'متراژ مفید معتبر نیست.' };
    }
    usefulAreaSqm = usefulParsed.value;

    floorsOrUnitNo =
      typeof raw.floorsOrUnitNo === 'string'
        ? raw.floorsOrUnitNo.trim().slice(0, 80)
        : '';
    documentStatus =
      typeof raw.documentStatus === 'string'
        ? raw.documentStatus.trim().slice(0, 80)
        : '';
  } else if (type === 'gold') {
    const weightParsed = parseOptionalPositiveNumber(raw.weightGrams);
    const coinParsed = parseOptionalPositiveNumber(raw.coinCount);
    if (!weightParsed.valid || !coinParsed.valid) {
      return { valid: false, error: 'وزن یا تعداد سکه برای طلا معتبر نیست.' };
    }
    if (
      (weightParsed.value === null || weightParsed.value <= 0) &&
      (coinParsed.value === null || coinParsed.value <= 0)
    ) {
      return {
        valid: false,
        error: 'برای دارایی طلا، وزن (گرم) یا تعداد سکه را وارد کنید.',
      };
    }
    weightGrams = weightParsed.value;
    coinCount = coinParsed.value;

    const karatParsed = parseOptionalPositiveNumber(raw.karat);
    if (
      !karatParsed.valid ||
      (karatParsed.value !== null && (karatParsed.value <= 0 || karatParsed.value > 24))
    ) {
      return { valid: false, error: 'عیار طلا باید عددی بین ۱ تا ۲۴ باشد.' };
    }
    karat = karatParsed.value;
  } else if (type === 'dollar') {
    const amountParsed = parseOptionalPositiveNumber(raw.currencyAmount);
    if (
      !amountParsed.valid ||
      amountParsed.value === null ||
      amountParsed.value <= 0
    ) {
      return {
        valid: false,
        error: 'وارد کردن مقدار / تعداد دلار (بزرگ‌تر از صفر) الزامی است.',
      };
    }
    currencyAmount = amountParsed.value;
  } else {
    const qtyParsed = parseOptionalPositiveNumber(raw.quantity);
    if (!qtyParsed.valid) {
      return { valid: false, error: 'مقدار / تعداد دارایی معتبر نیست.' };
    }
    quantity = qtyParsed.value;
    unitLabel =
      typeof raw.unitLabel === 'string' ? raw.unitLabel.trim().slice(0, 40) : '';
  }

  let acquisitionDateJalali = '';
  if (
    typeof raw.acquisitionDateJalali === 'string' &&
    raw.acquisitionDateJalali.trim()
  ) {
    const parsedDate = parseJalaliDate(raw.acquisitionDateJalali);
    if (!parsedDate.valid || !parsedDate.normalized) {
      return {
        valid: false,
        error: parsedDate.error ?? 'تاریخ ثبت/تملک معتبر نیست.',
      };
    }
    acquisitionDateJalali = parsedDate.normalized;
  }

  const locationOrHolder =
    typeof raw.locationOrHolder === 'string'
      ? raw.locationOrHolder.trim().slice(0, 200)
      : '';
  const notes =
    typeof raw.notes === 'string' ? raw.notes.trim().slice(0, 2000) : '';

  return {
    valid: true,
    data: {
      type,
      title,
      estimatedTotalValue,
      purchaseValue:
        purchaseValParsed.value !== null ? Math.round(purchaseValParsed.value) : null,
      areaSqm,
      usefulAreaSqm,
      weightGrams,
      karat,
      coinCount,
      currencyAmount,
      quantity,
      unitLabel,
      unitPrice:
        unitPriceParsed.value !== null ? Math.round(unitPriceParsed.value) : null,
      floorsOrUnitNo,
      documentStatus,
      locationOrHolder,
      acquisitionDateJalali,
      notes,
    },
  };
}

export function summarizePropertiesPortfolio(
  assets: ReadonlyArray<PropertyAsset>
): PropertyPortfolioSummary {
  let totalValue = 0;
  let totalPurchaseValue = 0;
  let totalRealEstateSqm = 0;
  let totalGoldGrams = 0;
  let totalDollarAmount = 0;

  const grouped = new Map<PropertyAssetType, PropertyPortfolioBreakdownItem>();
  for (const def of PROPERTY_TYPE_DEFINITIONS) {
    grouped.set(def.id, {
      type: def.id,
      label: def.label,
      count: 0,
      totalValue: 0,
      sharePercent: 0,
      totalAreaSqm: 0,
      totalWeightGrams: 0,
      totalCurrencyAmount: 0,
    });
  }

  for (const asset of assets) {
    const val = Number.isFinite(asset.estimatedTotalValue)
      ? Math.max(0, asset.estimatedTotalValue)
      : 0;
    totalValue += val;
    if (
      typeof asset.purchaseValue === 'number' &&
      Number.isFinite(asset.purchaseValue)
    ) {
      totalPurchaseValue += Math.max(0, asset.purchaseValue);
    }

    const bucket = grouped.get(asset.type);
    if (bucket) {
      bucket.count += 1;
      bucket.totalValue += val;

      if (
        isRealEstatePropertyType(asset.type) &&
        typeof asset.areaSqm === 'number' &&
        Number.isFinite(asset.areaSqm)
      ) {
        bucket.totalAreaSqm += asset.areaSqm;
        totalRealEstateSqm += asset.areaSqm;
      }
      if (
        asset.type === 'gold' &&
        typeof asset.weightGrams === 'number' &&
        Number.isFinite(asset.weightGrams)
      ) {
        bucket.totalWeightGrams += asset.weightGrams;
        totalGoldGrams += asset.weightGrams;
      }
      if (
        asset.type === 'dollar' &&
        typeof asset.currencyAmount === 'number' &&
        Number.isFinite(asset.currencyAmount)
      ) {
        bucket.totalCurrencyAmount += asset.currencyAmount;
        totalDollarAmount += asset.currencyAmount;
      }
    }
  }

  const breakdownByType = Array.from(grouped.values()).map((item) => ({
    ...item,
    sharePercent:
      totalValue > 0
        ? Math.round((item.totalValue / totalValue) * 1000) / 10
        : 0,
    totalAreaSqm: Math.round(item.totalAreaSqm * 100) / 100,
    totalWeightGrams: Math.round(item.totalWeightGrams * 1000) / 1000,
    totalCurrencyAmount: Math.round(item.totalCurrencyAmount * 100) / 100,
  }));

  return {
    totalValue,
    totalPurchaseValue,
    totalCount: assets.length,
    totalRealEstateSqm: Math.round(totalRealEstateSqm * 100) / 100,
    totalGoldGrams: Math.round(totalGoldGrams * 1000) / 1000,
    totalDollarAmount: Math.round(totalDollarAmount * 100) / 100,
    breakdownByType,
  };
}

export function formatVaultCountdown(remainingMs: number): string {
  const safeSeconds = Math.max(0, Math.ceil(remainingMs / 1000));
  const mins = Math.floor(safeSeconds / 60);
  const secs = safeSeconds % 60;
  return toPersianDigits(
    `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
  );
}
