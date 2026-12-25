import type {
  ComputedProjectSalesSummary,
  PricingVersion,
  Project,
  ProjectBuyerAccount,
  ProjectCurrency,
  ProjectFloorPriceConfig,
  ProjectFloorSalesSummary,
  ProjectSaleConfig,
  ProjectSaleOrder,
  ProjectSalePaymentStatus,
  ProjectSalePaymentStep,
  ProjectSalePaymentStepStatus,
  ProjectSaleUnit,
  ProjectSaleUnitStatus,
  ProjectSellQueueStatus,
  ProjectShareholderHolding,
  ProjectUnitSalesBreakdown,
  ProjectWaitlistEntry,
  ProjectWaitlistInterestType,
  ProjectWaitlistStatus,
} from '../types/app';
import {
  diffJalaliDays,
  getTodayJalali,
  normalizeDigits,
  parseJalaliDate,
  toPersianDigits,
} from './jalali';

export interface VersionCostBasis {
  versionId: number | null;
  versionName: string;
  versionDateJalali: string;
  constructionCost: number;
  landPrice: number;
  taxPercent: number;
  taxAmount: number;
  totalCostWithLand: number;
  totalCostWithLandAndTax: number;
  effectiveAreaSqm: number;
  costPerSqm: number;
  costPerShare: number;
}

export function getLatestPricingVersionForProject(
  projectId: number,
  versions: PricingVersion[] = []
): PricingVersion | null {
  let latest: PricingVersion | null = null;
  for (const v of versions) {
    if (v.projectId !== projectId) continue;
    if (!latest) {
      latest = v;
      continue;
    }
    const vDate = normalizeDigits(v.versionDateJalali ?? '').trim();
    const lDate = normalizeDigits(latest.versionDateJalali ?? '').trim();
    if (vDate > lDate || (vDate === lDate && v.id > latest.id)) {
      latest = v;
    }
  }
  return latest;
}

export function applyInterestPercent(
  costAmount: number,
  interestPercent: number
): number {
  if (!Number.isFinite(costAmount) || costAmount <= 0) return 0;
  const safeInterest =
    typeof interestPercent === 'number' &&
    Number.isFinite(interestPercent) &&
    interestPercent >= 0
      ? interestPercent
      : 0;
  return Math.round(costAmount * (1 + safeInterest / 100));
}

export function computeLatestVersionCostBasis(
  project: Pick<Project, 'floors' | 'units' | 'usefulAreaSqm' | 'areaSqm'>,
  latestVersion: PricingVersion | null | undefined,
  totalSharesOverride?: number | null
): VersionCostBasis {
  const derived = deriveDefaultProjectSalesPlan(project);
  const effectiveAreaSqm = derived.effectiveAreaSqm;
  const sharesDivisor =
    typeof totalSharesOverride === 'number' &&
    Number.isFinite(totalSharesOverride) &&
    totalSharesOverride > 0
      ? totalSharesOverride
      : derived.totalShares;

  if (!latestVersion) {
    return {
      versionId: null,
      versionName: '',
      versionDateJalali: '',
      constructionCost: 0,
      landPrice: 0,
      taxPercent: 0,
      taxAmount: 0,
      totalCostWithLand: 0,
      totalCostWithLandAndTax: 0,
      effectiveAreaSqm,
      costPerSqm: 0,
      costPerShare: 0,
    };
  }

  const constructionCost = Math.max(0, latestVersion.totalEstimatedAmount || 0);
  const landPrice = Math.max(0, latestVersion.landPriceSnapshot || 0);
  const taxPercent = Math.max(0, latestVersion.taxPercentSnapshot || 0);
  const taxAmount = Math.round(constructionCost * (taxPercent / 100));
  const totalCostWithLand = Math.round(constructionCost + landPrice);
  const totalCostWithLandAndTax = Math.round(
    constructionCost + taxAmount + landPrice
  );

  const costPerSqm =
    effectiveAreaSqm > 0
      ? Math.round(totalCostWithLandAndTax / effectiveAreaSqm)
      : 0;
  const costPerShare =
    sharesDivisor > 0
      ? Math.round(totalCostWithLandAndTax / sharesDivisor)
      : costPerSqm;

  return {
    versionId: latestVersion.id,
    versionName: latestVersion.name,
    versionDateJalali: latestVersion.versionDateJalali,
    constructionCost: Math.round(constructionCost),
    landPrice: Math.round(landPrice),
    taxPercent,
    taxAmount,
    totalCostWithLand,
    totalCostWithLandAndTax,
    effectiveAreaSqm,
    costPerSqm,
    costPerShare,
  };
}

export interface DerivedDefaultSalesPlan {
  floors: number;
  plannedUnits: number;
  effectiveAreaSqm: number;
  totalShares: number;
  defaultUnitAreaSqm: number;
  floorPrices: ProjectFloorPriceConfig[];
}

export function normalizePhoneNumber(raw: string): string {
  const digitsAndPlus = normalizeDigits(String(raw ?? '').trim()).replace(
    /[\s\-_().]/g,
    ''
  );
  if (!digitsAndPlus) return '';
  let normalized = digitsAndPlus;
  if (normalized.startsWith('+98')) {
    normalized = `0${normalized.slice(3)}`;
  } else if (normalized.startsWith('0098')) {
    normalized = `0${normalized.slice(4)}`;
  } else if (normalized.startsWith('989') && normalized.length === 12) {
    normalized = `0${normalized.slice(2)}`;
  }
  return normalized;
}

export function validateBuyerInput(raw: Record<string, unknown>): {
  valid: boolean;
  data?: {
    fullName: string;
    phone: string;
    birthdayJalali: string;
    address: string;
    nationalId: string;
    notes: string;
    categoryId: number | null;
  };
  error?: string;
} {
  const fullName =
    typeof raw.fullName === 'string' ? raw.fullName.trim().slice(0, 120) : '';
  if (fullName.length < 2) {
    return {
      valid: false,
      error: 'نام و نام خانوادگی خریدار باید حداقل ۲ کاراکتر باشد.',
    };
  }

  const rawPhone = typeof raw.phone === 'string' ? raw.phone : '';
  const phone = normalizePhoneNumber(rawPhone);
  if (!/^\d{8,15}$/.test(phone)) {
    return {
      valid: false,
      error: 'شماره تماس معتبر نیست (باید شامل ۸ تا ۱۵ رقم باشد، نمونه: ۰۹۱۲۳۴۵۶۷۸۹).',
    };
  }

  const rawBirthday =
    typeof raw.birthdayJalali === 'string' ? raw.birthdayJalali.trim() : '';
  let birthdayJalali = '';
  if (rawBirthday) {
    const parsedBirthday = parseJalaliDate(rawBirthday);
    if (!parsedBirthday.valid || !parsedBirthday.normalized) {
      return {
        valid: false,
        error:
          parsedBirthday.error ||
          'تاریخ تولد واردشده باید در قالب معتبر شمسی YYYY/MM/DD باشد (نمونه: ۱۳۶۸/۰۵/۱۲).',
      };
    }
    birthdayJalali = parsedBirthday.normalized;
  }

  const address =
    typeof raw.address === 'string' ? raw.address.trim().slice(0, 500) : '';

  const nationalId =
    typeof raw.nationalId === 'string'
      ? normalizeDigits(raw.nationalId.trim()).slice(0, 20)
      : '';
  if (nationalId && !/^\d{8,16}$/.test(nationalId)) {
    return {
      valid: false,
      error: 'کد ملی یا شناسه واردشده باید فقط شامل رقم معتبر باشد.',
    };
  }

  let categoryId: number | null = null;
  if (
    raw.categoryId !== undefined &&
    raw.categoryId !== null &&
    raw.categoryId !== ''
  ) {
    const parsedCategoryId = Number(raw.categoryId);
    if (!Number.isInteger(parsedCategoryId) || parsedCategoryId <= 0) {
      return {
        valid: false,
        error: 'دسته‌بندی انتخاب‌شده معتبر نیست.',
      };
    }
    categoryId = parsedCategoryId;
  }

  const notes =
    typeof raw.notes === 'string' ? raw.notes.trim().slice(0, 1000) : '';

  return {
    valid: true,
    data: {
      fullName,
      phone,
      birthdayJalali,
      address,
      nationalId,
      notes,
      categoryId,
    },
  };
}

export function buildDefaultFloorPrices(
  floors: number,
  existing: ProjectFloorPriceConfig[] = [],
  defaultPricePerSqm = 0,
  followLatestVersion = true
): ProjectFloorPriceConfig[] {
  const safeFloors = Math.max(1, Math.min(60, Math.round(floors)));
  const safeDefaultRate =
    typeof defaultPricePerSqm === 'number' &&
    Number.isFinite(defaultPricePerSqm) &&
    defaultPricePerSqm > 0
      ? Math.round(defaultPricePerSqm)
      : 0;
  const existingMap = new Map<number, ProjectFloorPriceConfig>();
  for (const item of existing) {
    if (
      item &&
      typeof item.floorNumber === 'number' &&
      Number.isInteger(item.floorNumber) &&
      item.floorNumber >= 1
    ) {
      existingMap.set(item.floorNumber, item);
    }
  }

  const result: ProjectFloorPriceConfig[] = [];
  for (let floor = 1; floor <= safeFloors; floor++) {
    const prev = existingMap.get(floor);
    const hasPrevPrice =
      typeof prev?.pricePerSqm === 'number' &&
      Number.isFinite(prev.pricePerSqm) &&
      prev.pricePerSqm > 0;
    const isCustom = Boolean(prev?.isCustomPrice);

    let resolvedPricePerSqm = 0;
    if (isCustom) {
      resolvedPricePerSqm =
        typeof prev?.pricePerSqm === 'number' &&
        Number.isFinite(prev.pricePerSqm) &&
        prev.pricePerSqm >= 0
          ? prev.pricePerSqm
          : 0;
    } else if (followLatestVersion && safeDefaultRate > 0) {
      resolvedPricePerSqm = safeDefaultRate;
    } else if (hasPrevPrice && prev) {
      resolvedPricePerSqm = prev.pricePerSqm;
    } else if (safeDefaultRate > 0) {
      resolvedPricePerSqm = safeDefaultRate;
    }

    result.push({
      floorNumber: floor,
      label: prev?.label?.trim() || `طبقه ${toPersianDigits(floor)}`,
      pricePerSqm: resolvedPricePerSqm,
      isCustomPrice: isCustom,
      notes: prev?.notes?.trim() || '',
    });
  }
  return result;
}

export function deriveDefaultProjectSalesPlan(
  project: Pick<Project, 'floors' | 'units' | 'usefulAreaSqm' | 'areaSqm'>
): DerivedDefaultSalesPlan {
  const floors =
    typeof project.floors === 'number' &&
    Number.isInteger(project.floors) &&
    project.floors > 0
      ? Math.min(project.floors, 60)
      : 4;

  const plannedUnits =
    typeof project.units === 'number' &&
    Number.isInteger(project.units) &&
    project.units > 0
      ? Math.min(project.units, 300)
      : floors * 2;

  const effectiveAreaSqm =
    typeof project.usefulAreaSqm === 'number' &&
    Number.isFinite(project.usefulAreaSqm) &&
    project.usefulAreaSqm > 0
      ? project.usefulAreaSqm
      : typeof project.areaSqm === 'number' &&
          Number.isFinite(project.areaSqm) &&
          project.areaSqm > 0
        ? project.areaSqm
        : plannedUnits * 100;

  const totalShares = Math.max(1, Math.round(effectiveAreaSqm));
  const defaultUnitAreaSqm =
    Math.round((effectiveAreaSqm / plannedUnits) * 100) / 100;

  return {
    floors,
    plannedUnits,
    effectiveAreaSqm,
    totalShares,
    defaultUnitAreaSqm,
    floorPrices: buildDefaultFloorPrices(floors),
  };
}

export function resolveEffectiveProjectSaleConfig(
  project: Project,
  existingConfig: ProjectSaleConfig | null | undefined,
  builderId: number,
  latestVersion?: PricingVersion | null
): ProjectSaleConfig {
  const derived = deriveDefaultProjectSalesPlan(project);
  const resolvedTotalShares =
    existingConfig && existingConfig.totalShares > 0
      ? existingConfig.totalShares
      : derived.totalShares;
  const versionCost = computeLatestVersionCostBasis(
    project,
    latestVersion,
    resolvedTotalShares
  );

  if (!existingConfig) {
    return {
      builderId,
      projectId: project.id,
      salesEnabled: true,
      totalShares: derived.totalShares,
      shareUnitPrice: versionCost.costPerShare,
      interestPercent: 0,
      followLatestVersion: true,
      defaultUnitAreaSqm: derived.defaultUnitAreaSqm,
      floorPrices: buildDefaultFloorPrices(
        derived.floors,
        [],
        versionCost.costPerSqm,
        true
      ),
      notes: '',
    };
  }

  const followLatestVersion = existingConfig.followLatestVersion !== false;
  const interestPercent =
    typeof existingConfig.interestPercent === 'number' &&
    Number.isFinite(existingConfig.interestPercent) &&
    existingConfig.interestPercent >= 0
      ? Math.round(existingConfig.interestPercent * 100) / 100
      : 0;

  let resolvedSharePrice =
    existingConfig.shareUnitPrice >= 0 ? existingConfig.shareUnitPrice : 0;
  if (followLatestVersion && versionCost.costPerShare > 0) {
    resolvedSharePrice = versionCost.costPerShare;
  } else if (resolvedSharePrice <= 0 && versionCost.costPerShare > 0) {
    resolvedSharePrice = versionCost.costPerShare;
  }

  return {
    ...existingConfig,
    builderId,
    projectId: project.id,
    totalShares: resolvedTotalShares,
    shareUnitPrice: resolvedSharePrice,
    interestPercent,
    followLatestVersion,
    defaultUnitAreaSqm:
      existingConfig.defaultUnitAreaSqm > 0
        ? existingConfig.defaultUnitAreaSqm
        : derived.defaultUnitAreaSqm,
    floorPrices: buildDefaultFloorPrices(
      Math.max(
        derived.floors,
        existingConfig.floorPrices.reduce(
          (max, f) => Math.max(max, f.floorNumber || 0),
          0
        )
      ),
      existingConfig.floorPrices,
      versionCost.costPerSqm,
      followLatestVersion
    ),
  };
}

export function generateScaffoldUnitsForProject(params: {
  project: Project;
  config: ProjectSaleConfig;
  builderId: number;
}): Array<
  Omit<ProjectSaleUnit, 'id' | 'createdAt' | 'updatedAt'>
> {
  const { project, config, builderId } = params;
  const derived = deriveDefaultProjectSalesPlan(project);
  const floors = Math.max(1, config.floorPrices.length || derived.floors);
  const totalUnits = derived.plannedUnits;
  const totalShares = Math.max(totalUnits, Math.round(config.totalShares || derived.totalShares));

  const floorPriceMap = new Map<number, number>();
  for (const fp of config.floorPrices) {
    floorPriceMap.set(fp.floorNumber, fp.pricePerSqm);
  }

  const baseSharePerUnit = Math.floor(totalShares / totalUnits);
  let remainderShares = totalShares - baseSharePerUnit * totalUnits;

  const baseAreaPerUnit =
    config.defaultUnitAreaSqm > 0
      ? config.defaultUnitAreaSqm
      : derived.defaultUnitAreaSqm;

  const scaffold: Array<Omit<ProjectSaleUnit, 'id' | 'createdAt' | 'updatedAt'>> = [];

  for (let idx = 0; idx < totalUnits; idx++) {
    const floorNumber = Math.min(
      floors,
      Math.floor((idx * floors) / totalUnits) + 1
    );
    const floorOrder =
      scaffold.filter((u) => u.floorNumber === floorNumber).length + 1;
    const shareEquivalent = baseSharePerUnit + (remainderShares > 0 ? 1 : 0);
    if (remainderShares > 0) remainderShares -= 1;

    const areaSqm =
      Math.round(
        (baseAreaPerUnit > 0 ? baseAreaPerUnit : shareEquivalent) * 100
      ) / 100;
    const floorPricePerSqm = floorPriceMap.get(floorNumber) ?? 0;
    const fixedPrice =
      floorPricePerSqm > 0 ? Math.round(areaSqm * floorPricePerSqm) : 0;

    scaffold.push({
      builderId,
      projectId: project.id,
      unitCode: `F${floorNumber}-U${floorOrder}`,
      title: `واحد ${toPersianDigits(idx + 1)} (طبقه ${toPersianDigits(floorNumber)})`,
      floorNumber,
      areaSqm,
      shareEquivalent,
      fixedPrice,
      autoPriceFromVersion: true,
      status: 'available',
      buyerId: null,
      soldDateJalali: '',
      notes: '',
    });
  }

  return scaffold;
}

export function validateSaleConfigInput(raw: Record<string, unknown>): {
  valid: boolean;
  data?: {
    salesEnabled: boolean;
    totalShares: number;
    shareUnitPrice: number;
    interestPercent: number;
    followLatestVersion: boolean;
    defaultUnitAreaSqm: number;
    floorPrices: ProjectFloorPriceConfig[];
    notes: string;
  };
  error?: string;
} {
  const totalShares = Number(raw.totalShares);
  if (!Number.isInteger(totalShares) || totalShares < 1 || totalShares > 1_000_000) {
    return {
      valid: false,
      error: 'تعداد کل سهام پروژه باید یک عدد صحیح بین ۱ تا ۱٬۰۰۰٬۰۰۰ باشد.',
    };
  }

  const shareUnitPrice =
    raw.shareUnitPrice === undefined ||
    raw.shareUnitPrice === null ||
    raw.shareUnitPrice === ''
      ? 0
      : Number(raw.shareUnitPrice);
  if (!Number.isFinite(shareUnitPrice) || shareUnitPrice < 0) {
    return {
      valid: false,
      error: 'قیمت ثابت هر سهم نمی‌تواند منفی یا نامعتبر باشد.',
    };
  }

  const interestPercent =
    raw.interestPercent === undefined ||
    raw.interestPercent === null ||
    raw.interestPercent === ''
      ? 0
      : Number(raw.interestPercent);
  if (!Number.isFinite(interestPercent) || interestPercent < 0 || interestPercent > 1000) {
    return {
      valid: false,
      error: 'درصد سود مورد نظر باید عددی بین ۰ تا ۱۰۰۰ درصد باشد.',
    };
  }

  const defaultUnitAreaSqm =
    raw.defaultUnitAreaSqm === undefined ||
    raw.defaultUnitAreaSqm === null ||
    raw.defaultUnitAreaSqm === ''
      ? 100
      : Number(raw.defaultUnitAreaSqm);
  if (!Number.isFinite(defaultUnitAreaSqm) || defaultUnitAreaSqm <= 0) {
    return {
      valid: false,
      error: 'متراژ پایه هر واحد باید عددی مثبت باشد.',
    };
  }

  const floorPricesRaw = Array.isArray(raw.floorPrices) ? raw.floorPrices : [];
  const floorPrices: ProjectFloorPriceConfig[] = [];
  const seenFloors = new Set<number>();

  for (const entry of floorPricesRaw) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      return { valid: false, error: 'اطلاعات قیمت طبقات معتبر نیست.' };
    }
    const obj = entry as Record<string, unknown>;
    const floorNumber = Number(obj.floorNumber);
    if (!Number.isInteger(floorNumber) || floorNumber < 1 || floorNumber > 100) {
      return { valid: false, error: 'شماره طبقه باید عدد صحیح مثبت باشد.' };
    }
    if (seenFloors.has(floorNumber)) continue;
    seenFloors.add(floorNumber);

    const pricePerSqm = Number(obj.pricePerSqm ?? 0);
    if (!Number.isFinite(pricePerSqm) || pricePerSqm < 0) {
      return {
        valid: false,
        error: `قیمت طبقه ${toPersianDigits(floorNumber)} نمی‌تواند منفی باشد.`,
      };
    }

    const label =
      typeof obj.label === 'string' && obj.label.trim()
        ? obj.label.trim().slice(0, 60)
        : `طبقه ${toPersianDigits(floorNumber)}`;
    const notes =
      typeof obj.notes === 'string' ? obj.notes.trim().slice(0, 200) : '';

    floorPrices.push({
      floorNumber,
      label,
      pricePerSqm: Math.round(pricePerSqm),
      isCustomPrice: Boolean(obj.isCustomPrice),
      notes,
    });
  }

  floorPrices.sort((a, b) => a.floorNumber - b.floorNumber);

  return {
    valid: true,
    data: {
      salesEnabled: raw.salesEnabled !== false,
      totalShares,
      shareUnitPrice: Math.round(shareUnitPrice),
      interestPercent: Math.round(interestPercent * 100) / 100,
      followLatestVersion: raw.followLatestVersion !== false,
      defaultUnitAreaSqm: Math.round(defaultUnitAreaSqm * 100) / 100,
      floorPrices,
      notes: typeof raw.notes === 'string' ? raw.notes.trim().slice(0, 500) : '',
    },
  };
}

export function validateSaleUnitInput(raw: Record<string, unknown>): {
  valid: boolean;
  data?: {
    unitCode: string;
    title: string;
    floorNumber: number;
    areaSqm: number;
    shareEquivalent: number;
    fixedPrice: number;
    autoPriceFromVersion?: boolean;
    status?: ProjectSaleUnitStatus;
    notes: string;
  };
  error?: string;
} {
  const title =
    typeof raw.title === 'string' ? raw.title.trim().slice(0, 120) : '';
  if (title.length < 2) {
    return { valid: false, error: 'عنوان واحد باید حداقل ۲ کاراکتر باشد.' };
  }

  const floorNumber = Number(raw.floorNumber);
  if (!Number.isInteger(floorNumber) || floorNumber < 1 || floorNumber > 100) {
    return { valid: false, error: 'شماره طبقه واحد باید عدد صحیح مثبت باشد.' };
  }

  const areaSqm = Number(raw.areaSqm);
  if (!Number.isFinite(areaSqm) || areaSqm <= 0) {
    return { valid: false, error: 'متراژ واحد باید عددی مثبت باشد.' };
  }

  const shareEquivalentRaw =
    raw.shareEquivalent === undefined ||
    raw.shareEquivalent === null ||
    raw.shareEquivalent === ''
      ? Math.round(areaSqm)
      : Number(raw.shareEquivalent);
  if (!Number.isInteger(shareEquivalentRaw) || shareEquivalentRaw < 1) {
    return {
      valid: false,
      error: 'تعداد سهم معادل واحد باید عدد صحیح بزرگ‌تر از صفر باشد.',
    };
  }

  const fixedPrice = Number(raw.fixedPrice ?? 0);
  if (!Number.isFinite(fixedPrice) || fixedPrice < 0) {
    return { valid: false, error: 'قیمت ثابت واحد نمی‌تواند منفی باشد.' };
  }

  let status: ProjectSaleUnitStatus | undefined;
  if (
    raw.status === 'available' ||
    raw.status === 'reserved' ||
    raw.status === 'sold'
  ) {
    status = raw.status;
  }

  const unitCode =
    typeof raw.unitCode === 'string' && raw.unitCode.trim()
      ? raw.unitCode.trim().slice(0, 40)
      : `F${floorNumber}-${title.slice(0, 16)}`;

  return {
    valid: true,
    data: {
      unitCode,
      title,
      floorNumber,
      areaSqm: Math.round(areaSqm * 100) / 100,
      shareEquivalent: shareEquivalentRaw,
      fixedPrice: Math.round(fixedPrice),
      autoPriceFromVersion:
        typeof raw.autoPriceFromVersion === 'boolean'
          ? raw.autoPriceFromVersion
          : undefined,
      status,
      notes: typeof raw.notes === 'string' ? raw.notes.trim().slice(0, 300) : '',
    },
  };
}

export function addJalaliMonths(
  jalaliDate: string,
  monthsToAdd: number
): string {
  const parsed = parseJalaliDate(jalaliDate);
  const base =
    parsed.valid && parsed.normalized
      ? parsed.normalized
      : getTodayJalali();
  const [yStr, mStr, dStr] = base.split('/');
  const year = Number(yStr) || 1405;
  const month = Number(mStr) || 1;
  const day = Number(dStr) || 1;

  const totalMonths = year * 12 + (month - 1) + Math.max(0, Math.round(monthsToAdd));
  const nextYear = Math.floor(totalMonths / 12);
  const nextMonth = (totalMonths % 12) + 1;
  const maxDay = nextMonth <= 6 ? 31 : nextMonth <= 11 ? 30 : 29;
  const nextDay = Math.min(day, maxDay);

  return `${String(nextYear).padStart(4, '0')}/${String(nextMonth).padStart(2, '0')}/${String(nextDay).padStart(2, '0')}`;
}

export function buildEvenPaymentSteps(params: {
  totalAmount: number;
  stepCount: number;
  startDateJalali?: string;
  downPaymentAmount?: number;
  firstStepPaid?: boolean;
}): ProjectSalePaymentStep[] {
  const safeTotal = Math.max(0, Math.round(params.totalAmount || 0));
  const count = Math.max(1, Math.min(36, Math.round(params.stepCount || 1)));
  const baseDate = params.startDateJalali?.trim() || getTodayJalali();
  const parsedDown = Math.max(0, Math.round(params.downPaymentAmount || 0));
  const useDownPayment =
    count >= 2 && parsedDown > 0 && parsedDown < safeTotal;

  const steps: ProjectSalePaymentStep[] = [];

  if (useDownPayment) {
    const remaining = safeTotal - parsedDown;
    const restCount = count - 1;
    const perRest = Math.floor(remaining / restCount);
    const remainder = remaining - perRest * restCount;

    steps.push({
      id: 1,
      stepNumber: 1,
      title: 'پیش‌پرداخت قرارداد',
      amount: parsedDown,
      dueDateJalali: baseDate,
      status: params.firstStepPaid ? 'paid' : 'pending',
      paidDateJalali: params.firstStepPaid ? baseDate : '',
      paidAmount: params.firstStepPaid ? parsedDown : 0,
      notes: '',
      paymentMethod: params.firstStepPaid ? 'bank_transfer' : 'check',
      checkNumber: '',
      linkedCheckId: null,
    });

    for (let i = 1; i < count; i++) {
      const amt = perRest + (i === count - 1 ? remainder : 0);
      steps.push({
        id: i + 1,
        stepNumber: i + 1,
        title: `قسط ${toPersianDigits(i)}`,
        amount: amt,
        dueDateJalali: addJalaliMonths(baseDate, i),
        status: 'pending',
        paidDateJalali: '',
        paidAmount: 0,
        notes: '',
        paymentMethod: 'check',
        checkNumber: '',
        linkedCheckId: null,
      });
    }
    return steps;
  }

  const perStep = Math.floor(safeTotal / count);
  const remainder = safeTotal - perStep * count;

  for (let i = 0; i < count; i++) {
    const amt = perStep + (i === count - 1 ? remainder : 0);
    const isPaid = Boolean(params.firstStepPaid && i === 0);
    steps.push({
      id: i + 1,
      stepNumber: i + 1,
      title:
        i === 0 && count > 1
          ? 'مرحله ۱ (پیش‌پرداخت)'
          : `مرحله ${toPersianDigits(i + 1)}`,
      amount: amt,
      dueDateJalali: addJalaliMonths(baseDate, i),
      status: isPaid ? 'paid' : 'pending',
      paidDateJalali: isPaid ? baseDate : '',
      paidAmount: isPaid ? amt : 0,
      notes: '',
      paymentMethod: isPaid ? 'bank_transfer' : 'check',
      checkNumber: '',
      linkedCheckId: null,
    });
  }

  return steps;
}

export function computeOrderPaymentSummaryFromSteps(
  steps: ProjectSalePaymentStep[],
  orderTotalAmount: number
): {
  totalPlannedAmount: number;
  paidAmount: number;
  remainingAmount: number;
  completedStepsCount: number;
  totalStepsCount: number;
  paymentStatus: ProjectSalePaymentStatus;
} {
  let totalPlannedAmount = 0;
  let paidAmount = 0;
  let completedStepsCount = 0;

  for (const step of steps) {
    const stepAmt = Math.max(0, Math.round(step.amount || 0));
    totalPlannedAmount += stepAmt;
    if (step.status === 'paid') {
      completedStepsCount += 1;
      const actualPaid =
        typeof step.paidAmount === 'number' &&
        Number.isFinite(step.paidAmount) &&
        step.paidAmount >= 0
          ? Math.round(step.paidAmount)
          : stepAmt;
      paidAmount += actualPaid;
    }
  }

  const effectiveTotal = Math.max(0, Math.round(orderTotalAmount || totalPlannedAmount));
  const remainingAmount = Math.max(0, effectiveTotal - paidAmount);

  let paymentStatus: ProjectSalePaymentStatus = 'pending';
  if (steps.length > 0) {
    if (
      completedStepsCount === steps.length &&
      (paidAmount >= effectiveTotal || effectiveTotal === 0)
    ) {
      paymentStatus = 'paid';
    } else if (completedStepsCount > 0 || paidAmount > 0) {
      paymentStatus = 'partial';
    }
  }

  return {
    totalPlannedAmount,
    paidAmount,
    remainingAmount,
    completedStepsCount,
    totalStepsCount: steps.length,
    paymentStatus,
  };
}

export function validatePaymentStepsInput(
  rawSteps: unknown,
  expectedTotalAmount?: number | null
): {
  valid: boolean;
  steps?: ProjectSalePaymentStep[];
  summary?: ReturnType<typeof computeOrderPaymentSummaryFromSteps>;
  error?: string;
} {
  if (!Array.isArray(rawSteps)) {
    return { valid: false, error: 'فرمت مراحل پرداخت معتبر نیست.' };
  }
  if (rawSteps.length === 0) {
    return {
      valid: false,
      error: 'برای پرداخت مرحله‌ای حداقل یک مرحله باید تعریف شود.',
    };
  }
  if (rawSteps.length > 60) {
    return {
      valid: false,
      error: 'حداکثر ۶۰ مرحله پرداخت برای هر قرارداد مجاز است.',
    };
  }

  const steps: ProjectSalePaymentStep[] = [];
  let sumPlanned = 0;

  for (let i = 0; i < rawSteps.length; i++) {
    const raw = rawSteps[i];
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return {
        valid: false,
        error: `اطلاعات مرحله ${toPersianDigits(i + 1)} معتبر نیست.`,
      };
    }
    const obj = raw as Record<string, unknown>;
    const title =
      typeof obj.title === 'string' && obj.title.trim()
        ? obj.title.trim().slice(0, 100)
        : `مرحله ${toPersianDigits(i + 1)}`;

    const amount = Number(obj.amount);
    if (!Number.isFinite(amount) || amount < 0) {
      return {
        valid: false,
        error: `مرحله ${toPersianDigits(i + 1)}: مبلغ مرحله معتبر نیست.`,
      };
    }
    const roundedAmount = Math.round(amount);

    let dueDateJalali = '';
    if (typeof obj.dueDateJalali === 'string' && obj.dueDateJalali.trim()) {
      const parsedDue = parseJalaliDate(obj.dueDateJalali.trim());
      if (!parsedDue.valid || !parsedDue.normalized) {
        return {
          valid: false,
          error: `مرحله ${toPersianDigits(i + 1)}: ${parsedDue.error || 'تاریخ سررسید معتبر نیست.'}`,
        };
      }
      dueDateJalali = parsedDue.normalized;
    }

    const status: ProjectSalePaymentStepStatus =
      obj.status === 'paid' ? 'paid' : 'pending';

    let paidDateJalali = '';
    let paidAmount = 0;
    if (status === 'paid') {
      if (typeof obj.paidDateJalali === 'string' && obj.paidDateJalali.trim()) {
        const parsedPaidDate = parseJalaliDate(obj.paidDateJalali.trim());
        if (!parsedPaidDate.valid || !parsedPaidDate.normalized) {
          return {
            valid: false,
            error: `مرحله ${toPersianDigits(i + 1)}: ${parsedPaidDate.error || 'تاریخ انجام پرداخت معتبر نیست.'}`,
          };
        }
        paidDateJalali = parsedPaidDate.normalized;
      } else {
        paidDateJalali = dueDateJalali || getTodayJalali();
      }

      if (
        obj.paidAmount !== undefined &&
        obj.paidAmount !== null &&
        obj.paidAmount !== ''
      ) {
        const pAmt = Number(obj.paidAmount);
        if (!Number.isFinite(pAmt) || pAmt < 0) {
          return {
            valid: false,
            error: `مرحله ${toPersianDigits(i + 1)}: مبلغ پرداختی معتبر نیست.`,
          };
        }
        paidAmount =
          pAmt === 0 && roundedAmount > 0 ? roundedAmount : Math.round(pAmt);
      } else {
        paidAmount = roundedAmount;
      }
    }

    const rawId = Number(obj.id);
    const id = Number.isInteger(rawId) && rawId > 0 ? rawId : i + 1;

    const paymentMethod =
      obj.paymentMethod === 'cash' ||
      obj.paymentMethod === 'bank_transfer' ||
      obj.paymentMethod === 'check'
        ? obj.paymentMethod
        : status === 'pending'
          ? 'check'
          : 'bank_transfer';

    const checkNumber =
      typeof obj.checkNumber === 'string'
        ? obj.checkNumber.trim().slice(0, 80)
        : '';

    const rawLinkedCheckId = Number(obj.linkedCheckId);
    const linkedCheckId =
      Number.isInteger(rawLinkedCheckId) && rawLinkedCheckId > 0
        ? rawLinkedCheckId
        : null;

    sumPlanned += roundedAmount;
    steps.push({
      id,
      stepNumber: i + 1,
      title,
      amount: roundedAmount,
      dueDateJalali,
      status,
      paidDateJalali,
      paidAmount,
      notes: typeof obj.notes === 'string' ? obj.notes.trim().slice(0, 300) : '',
      paymentMethod,
      checkNumber,
      linkedCheckId,
    });
  }

  if (
    typeof expectedTotalAmount === 'number' &&
    Number.isFinite(expectedTotalAmount) &&
    expectedTotalAmount > 0
  ) {
    const target = Math.round(expectedTotalAmount);
    if (sumPlanned !== target) {
      return {
        valid: false,
        error: `مجموع مبالغ مراحل (${toPersianDigits(sumPlanned.toLocaleString('en-US'))}) باید با مبلغ کل قرارداد (${toPersianDigits(target.toLocaleString('en-US'))}) برابر باشد.`,
      };
    }
  }

  const summary = computeOrderPaymentSummaryFromSteps(
    steps,
    typeof expectedTotalAmount === 'number' ? expectedTotalAmount : sumPlanned
  );

  return { valid: true, steps, summary };
}

export function validateSaleOrderInput(raw: Record<string, unknown>): {
  valid: boolean;
  data?: {
    saleType: 'share' | 'unit';
    sharesCount: number;
    unitId: number | null;
    unitPriceApplied: number | null;
    paidAmount: number;
    paymentStatus: ProjectSalePaymentStatus;
    paymentSteps: ProjectSalePaymentStep[];
    saleDateJalali: string;
    buybackCommitmentDateJalali: string;
    buybackAlarmDaysBefore: number;
    notes: string;
  };
  error?: string;
} {
  const saleType =
    raw.saleType === 'share' || raw.saleType === 'unit' ? raw.saleType : null;
  if (!saleType) {
    return { valid: false, error: 'نوع فروش (سهمی یا واحدی) مشخص نشده است.' };
  }

  let sharesCount = 0;
  let unitId: number | null = null;

  if (saleType === 'share') {
    const parsedShares = Number(raw.sharesCount);
    if (!Number.isInteger(parsedShares) || parsedShares < 1) {
      return {
        valid: false,
        error: 'تعداد سهم درخواستی باید عدد صحیح بزرگ‌تر از صفر باشد.',
      };
    }
    sharesCount = parsedShares;

    if (
      raw.unitId !== undefined &&
      raw.unitId !== null &&
      raw.unitId !== ''
    ) {
      const parsedUnitId = Number(raw.unitId);
      if (!Number.isInteger(parsedUnitId) || parsedUnitId <= 0) {
        return {
          valid: false,
          error: 'واحد انتخاب‌شده برای فروش سهم معتبر نیست.',
        };
      }
      unitId = parsedUnitId;
    }
  } else {
    const parsedUnitId = Number(raw.unitId);
    if (!Number.isInteger(parsedUnitId) || parsedUnitId <= 0) {
      return {
        valid: false,
        error: 'برای فروش واحد کامل، انتخاب واحد معتبر الزامی است.',
      };
    }
    unitId = parsedUnitId;
  }

  let unitPriceApplied: number | null = null;
  if (
    raw.unitPriceApplied !== undefined &&
    raw.unitPriceApplied !== null &&
    raw.unitPriceApplied !== ''
  ) {
    const parsedPrice = Number(raw.unitPriceApplied);
    if (!Number.isFinite(parsedPrice) || parsedPrice < 0) {
      return { valid: false, error: 'مبلغ اعمال‌شده نامعتبر است.' };
    }
    unitPriceApplied = Math.round(parsedPrice);
  }

  let paymentSteps: ProjectSalePaymentStep[] = [];
  if (Array.isArray(raw.paymentSteps) && raw.paymentSteps.length > 0) {
    const validatedSteps = validatePaymentStepsInput(raw.paymentSteps);
    if (!validatedSteps.valid || !validatedSteps.steps) {
      return {
        valid: false,
        error: validatedSteps.error || 'مراحل پرداخت معتبر نیستند.',
      };
    }
    paymentSteps = validatedSteps.steps;
  }

  const paidAmountRaw =
    raw.paidAmount === undefined || raw.paidAmount === null || raw.paidAmount === ''
      ? 0
      : Number(raw.paidAmount);
  if (!Number.isFinite(paidAmountRaw) || paidAmountRaw < 0) {
    return { valid: false, error: 'مبلغ پرداخت‌شده نمی‌تواند منفی باشد.' };
  }

  let paidAmount = Math.round(paidAmountRaw);
  let paymentStatus: ProjectSalePaymentStatus =
    raw.paymentStatus === 'paid' ||
    raw.paymentStatus === 'partial' ||
    raw.paymentStatus === 'pending'
      ? raw.paymentStatus
      : paidAmount > 0
        ? 'partial'
        : 'pending';

  if (paymentSteps.length > 0) {
    const stepSummary = computeOrderPaymentSummaryFromSteps(
      paymentSteps,
      paymentSteps.reduce((acc, s) => acc + s.amount, 0)
    );
    paidAmount = stepSummary.paidAmount;
    paymentStatus = stepSummary.paymentStatus;
  }

  const rawDate =
    typeof raw.saleDateJalali === 'string' && raw.saleDateJalali.trim()
      ? raw.saleDateJalali.trim()
      : getTodayJalali();
  const parsedDate = parseJalaliDate(rawDate);
  if (!parsedDate.valid || !parsedDate.normalized) {
    return {
      valid: false,
      error: parsedDate.error || 'تاریخ فروش معتبر نیست.',
    };
  }

  const buybackCheck = validateBuybackFields(raw);
  if (!buybackCheck.valid || !buybackCheck.data) {
    return { valid: false, error: buybackCheck.error };
  }

  return {
    valid: true,
    data: {
      saleType,
      sharesCount,
      unitId,
      unitPriceApplied,
      paidAmount,
      paymentStatus,
      paymentSteps,
      saleDateJalali: parsedDate.normalized,
      buybackCommitmentDateJalali: buybackCheck.data.buybackCommitmentDateJalali,
      buybackAlarmDaysBefore: buybackCheck.data.buybackAlarmDaysBefore,
      notes: typeof raw.notes === 'string' ? raw.notes.trim().slice(0, 500) : '',
    },
  };
}

export function validateWaitlistInput(raw: Record<string, unknown>): {
  valid: boolean;
  data?: {
    interestType: ProjectWaitlistInterestType;
    requestedShares: number | null;
    preferredFloor: number | null;
    preferredUnitId: number | null;
    maxBudget: number | null;
    status: ProjectWaitlistStatus;
    requestedDateJalali: string;
    notes: string;
  };
  error?: string;
} {
  const interestType: ProjectWaitlistInterestType =
    raw.interestType === 'share' ||
    raw.interestType === 'unit' ||
    raw.interestType === 'either'
      ? raw.interestType
      : 'share';

  let requestedShares: number | null = null;
  if (
    raw.requestedShares !== undefined &&
    raw.requestedShares !== null &&
    raw.requestedShares !== ''
  ) {
    const num = Number(raw.requestedShares);
    if (!Number.isInteger(num) || num < 1) {
      return {
        valid: false,
        error: 'تعداد سهام درخواستی باید عدد صحیح مثبت باشد.',
      };
    }
    requestedShares = num;
  }

  let preferredFloor: number | null = null;
  if (
    raw.preferredFloor !== undefined &&
    raw.preferredFloor !== null &&
    raw.preferredFloor !== ''
  ) {
    const num = Number(raw.preferredFloor);
    if (!Number.isInteger(num) || num < 1 || num > 100) {
      return { valid: false, error: 'طبقه موردنظر معتبر نیست.' };
    }
    preferredFloor = num;
  }

  let preferredUnitId: number | null = null;
  if (
    raw.preferredUnitId !== undefined &&
    raw.preferredUnitId !== null &&
    raw.preferredUnitId !== ''
  ) {
    const num = Number(raw.preferredUnitId);
    if (!Number.isInteger(num) || num <= 0) {
      return { valid: false, error: 'واحد موردنظر معتبر نیست.' };
    }
    preferredUnitId = num;
  }

  let maxBudget: number | null = null;
  if (
    raw.maxBudget !== undefined &&
    raw.maxBudget !== null &&
    raw.maxBudget !== ''
  ) {
    const num = Number(raw.maxBudget);
    if (!Number.isFinite(num) || num < 0) {
      return { valid: false, error: 'سقف بودجه نمی‌تواند منفی باشد.' };
    }
    maxBudget = Math.round(num);
  }

  const status: ProjectWaitlistStatus =
    raw.status === 'waiting' ||
    raw.status === 'contacted' ||
    raw.status === 'converted' ||
    raw.status === 'canceled'
      ? raw.status
      : 'waiting';

  const rawDate =
    typeof raw.requestedDateJalali === 'string' && raw.requestedDateJalali.trim()
      ? raw.requestedDateJalali.trim()
      : getTodayJalali();
  const parsedDate = parseJalaliDate(rawDate);
  if (!parsedDate.valid || !parsedDate.normalized) {
    return {
      valid: false,
      error: parsedDate.error || 'تاریخ ثبت درخواست معتبر نیست.',
    };
  }

  return {
    valid: true,
    data: {
      interestType,
      requestedShares,
      preferredFloor,
      preferredUnitId,
      maxBudget,
      status,
      requestedDateJalali: parsedDate.normalized,
      notes: typeof raw.notes === 'string' ? raw.notes.trim().slice(0, 500) : '',
    },
  };
}

export function computeProjectSalesSummary(params: {
  project: Project;
  config?: ProjectSaleConfig | null;
  units: ProjectSaleUnit[];
  orders: ProjectSaleOrder[];
  waitlist: ProjectWaitlistEntry[];
  buyers: ProjectBuyerAccount[];
  latestVersion?: PricingVersion | null;
}): ComputedProjectSalesSummary {
  const { project, units, orders, waitlist, buyers } = params;
  const builderId = 0;
  const config = resolveEffectiveProjectSaleConfig(
    project,
    params.config ?? null,
    builderId,
    params.latestVersion ?? null
  );
  const derived = deriveDefaultProjectSalesPlan(project);
  const versionCost = computeLatestVersionCostBasis(
    project,
    params.latestVersion ?? null,
    config.totalShares
  );
  const buyerMap = new Map<number, ProjectBuyerAccount>();
  for (const b of buyers) {
    buyerMap.set(b.id, b);
  }

  const projectUnits = units.filter((u) => u.projectId === project.id);
  const projectOrders = orders.filter((o) => o.projectId === project.id);
  const projectWaitlist = waitlist.filter((w) => w.projectId === project.id);

  let directSharesSold = 0;
  let unallocatedDirectSharesSold = 0;
  let unitSharesSold = 0;
  let directSharesRevenue = 0;
  let unitsRevenue = 0;
  let totalPaidAmount = 0;

  const unitById = new Map<number, ProjectSaleUnit>();
  for (const unit of projectUnits) {
    unitById.set(unit.id, unit);
  }

  const unitDirectSharesMap = new Map<number, number>();
  const unitWholeSharesMap = new Map<number, number>();
  const unitWholeSoldSet = new Set<number>();
  const unitShareholderMap = new Map<
    number,
    Map<number, { buyerId: number; fullName: string; sharesCount: number }>
  >();

  const soldUnitIdsByOrder = new Set<number>();
  const holderMap = new Map<number, ProjectShareholderHolding>();

  const ensureHolder = (
    buyerId: number,
    fallbackName: string,
    fallbackPhone: string
  ): ProjectShareholderHolding => {
    const existing = holderMap.get(buyerId);
    if (existing) return existing;
    const account = buyerMap.get(buyerId);
    const created: ProjectShareholderHolding = {
      buyerId,
      fullName: account?.fullName || fallbackName || 'خریدار بدون نام',
      phone: account?.phone || fallbackPhone || '—',
      directShares: 0,
      unitShares: 0,
      totalEquivalentShares: 0,
      ownershipPercent: 0,
      ownedUnitIds: [],
      ownedUnitTitles: [],
      totalContractValue: 0,
      totalPaidAmount: 0,
      ordersCount: 0,
    };
    holderMap.set(buyerId, created);
    return created;
  };

  for (const order of projectOrders) {
    if (order.status === 'canceled') continue;

    const holder = ensureHolder(order.buyerId, order.buyerName, order.buyerPhone);
    holder.ordersCount += 1;
    holder.totalContractValue += order.totalAmount;
    holder.totalPaidAmount += order.paidAmount;
    totalPaidAmount += order.paidAmount;

    if (order.saleType === 'share') {
      directSharesSold += order.sharesCount;
      directSharesRevenue += order.totalAmount;
      holder.directShares += order.sharesCount;

      if (order.unitId !== null && unitById.has(order.unitId)) {
        unitDirectSharesMap.set(
          order.unitId,
          (unitDirectSharesMap.get(order.unitId) ?? 0) + order.sharesCount
        );
        let buyerSharesInUnit = unitShareholderMap.get(order.unitId);
        if (!buyerSharesInUnit) {
          buyerSharesInUnit = new Map();
          unitShareholderMap.set(order.unitId, buyerSharesInUnit);
        }
        const existingShareholder = buyerSharesInUnit.get(order.buyerId);
        if (existingShareholder) {
          existingShareholder.sharesCount += order.sharesCount;
        } else {
          buyerSharesInUnit.set(order.buyerId, {
            buyerId: order.buyerId,
            fullName: holder.fullName,
            sharesCount: order.sharesCount,
          });
        }
      } else {
        unallocatedDirectSharesSold += order.sharesCount;
      }
    } else {
      unitSharesSold += order.sharesCount;
      unitsRevenue += order.totalAmount;
      holder.unitShares += order.sharesCount;
      if (order.unitId !== null) {
        soldUnitIdsByOrder.add(order.unitId);
        unitWholeSoldSet.add(order.unitId);
        unitWholeSharesMap.set(order.unitId, order.sharesCount);
        if (!holder.ownedUnitIds.includes(order.unitId)) {
          holder.ownedUnitIds.push(order.unitId);
          holder.ownedUnitTitles.push(
            order.unitTitle || `واحد #${order.unitId}`
          );
        }
      }
    }
  }

  for (const unit of projectUnits) {
    if (unit.status === 'sold' && !soldUnitIdsByOrder.has(unit.id)) {
      unitWholeSoldSet.add(unit.id);
      unitWholeSharesMap.set(unit.id, unit.shareEquivalent);
      unitSharesSold += unit.shareEquivalent;
      unitsRevenue += unit.fixedPrice;
      if (unit.buyerId) {
        const holder = ensureHolder(unit.buyerId, '', '');
        holder.unitShares += unit.shareEquivalent;
        holder.totalContractValue += unit.fixedPrice;
        holder.ownedUnitIds.push(unit.id);
        holder.ownedUnitTitles.push(unit.title);
      }
    }
  }

  const totalSharesSold = directSharesSold + unitSharesSold;
  const remainingShares = Math.max(0, config.totalShares - totalSharesSold);
  const soldPercent =
    config.totalShares > 0
      ? Math.min(100, Math.round((totalSharesSold / config.totalShares) * 10000) / 100)
      : 0;

  const unitBreakdowns: Record<number, ProjectUnitSalesBreakdown> = {};
  let soldUnitsCount = 0;
  let partialShareUnitsCount = 0;
  let reservedUnitsCount = 0;
  let availableUnitsCount = 0;

  for (const unit of projectUnits) {
    const isWholeSold = unit.status === 'sold' || unitWholeSoldSet.has(unit.id);
    const directOnUnit = unitDirectSharesMap.get(unit.id) ?? 0;
    const wholeSharesOnUnit = unitWholeSharesMap.get(unit.id) ?? 0;
    const totalOnUnit = isWholeSold
      ? unit.shareEquivalent
      : Math.min(unit.shareEquivalent, directOnUnit);
    const remainingOnUnit = isWholeSold
      ? 0
      : Math.max(0, unit.shareEquivalent - directOnUnit);
    const hasPartialShareSales = !isWholeSold && directOnUnit > 0;
    const isFullySoldByShares = !isWholeSold && directOnUnit >= unit.shareEquivalent;

    if (isWholeSold || isFullySoldByShares) {
      soldUnitsCount += 1;
    } else if (hasPartialShareSales) {
      partialShareUnitsCount += 1;
    } else if (unit.status === 'reserved') {
      reservedUnitsCount += 1;
    } else {
      availableUnitsCount += 1;
    }

    const shareholderNames = Array.from(
      unitShareholderMap.get(unit.id)?.values() ?? []
    ).sort((a, b) => b.sharesCount - a.sharesCount);

    unitBreakdowns[unit.id] = {
      unitId: unit.id,
      directSharesSold: directOnUnit,
      unitOrderSharesSold: wholeSharesOnUnit,
      totalSharesSold: totalOnUnit,
      remainingShares: remainingOnUnit,
      isWholeSold,
      hasPartialShareSales,
      canSellWholeUnit:
        !isWholeSold &&
        directOnUnit === 0 &&
        unit.shareEquivalent <= remainingShares,
      canSellShares:
        !isWholeSold && remainingOnUnit > 0 && remainingShares > 0,
      shareholderNames,
    };
  }

  const shareholders = Array.from(holderMap.values())
    .map((h) => {
      const totalEquivalentShares = h.directShares + h.unitShares;
      return {
        ...h,
        totalEquivalentShares,
        ownershipPercent:
          config.totalShares > 0
            ? Math.round((totalEquivalentShares / config.totalShares) * 10000) /
              100
            : 0,
      };
    })
    .sort((a, b) => b.totalEquivalentShares - a.totalEquivalentShares);

  const floorConfigMap = new Map<number, ProjectFloorPriceConfig>();
  for (const fc of config.floorPrices) {
    floorConfigMap.set(fc.floorNumber, fc);
  }
  const allFloorNumbers = new Set<number>(
    config.floorPrices.map((f) => f.floorNumber)
  );
  for (const unit of projectUnits) {
    allFloorNumbers.add(unit.floorNumber);
  }

  const floorSummaries: ProjectFloorSalesSummary[] = Array.from(allFloorNumbers)
    .sort((a, b) => a - b)
    .map((floorNumber) => {
      const fc = floorConfigMap.get(floorNumber);
      const unitsOnFloor = projectUnits.filter(
        (u) => u.floorNumber === floorNumber
      );
      const costPerSqm = fc?.pricePerSqm ?? 0;
      let floorAvailable = 0;
      let floorPartial = 0;
      let floorSold = 0;
      let floorReserved = 0;
      for (const u of unitsOnFloor) {
        const bd = unitBreakdowns[u.id];
        if (bd?.isWholeSold || (bd && bd.remainingShares === 0)) {
          floorSold += 1;
        } else if (bd?.hasPartialShareSales) {
          floorPartial += 1;
        } else if (u.status === 'reserved') {
          floorReserved += 1;
        } else {
          floorAvailable += 1;
        }
      }
      return {
        floorNumber,
        label: fc?.label || `طبقه ${toPersianDigits(floorNumber)}`,
        pricePerSqm: costPerSqm,
        salePricePerSqm: applyInterestPercent(costPerSqm, config.interestPercent),
        isCustomPrice: Boolean(fc?.isCustomPrice),
        totalUnits: unitsOnFloor.length,
        availableUnits: floorAvailable,
        partialShareUnits: floorPartial,
        soldUnits: floorSold,
        reservedUnits: floorReserved,
        totalAreaSqm: unitsOnFloor.reduce((acc, u) => acc + u.areaSqm, 0),
        totalSharesEquivalent: unitsOnFloor.reduce(
          (acc, u) => acc + u.shareEquivalent,
          0
        ),
      };
    });

  const activeWaitlistEntries = projectWaitlist.filter(
    (w) => w.status === 'waiting' || w.status === 'contacted'
  );
  const totalWaitlistRequestedShares = activeWaitlistEntries.reduce(
    (acc, w) => acc + (w.requestedShares ?? 0),
    0
  );

  return {
    projectId: project.id,
    projectName: project.name,
    currency: project.currency,
    projectFloors: derived.floors,
    projectPlannedUnits: derived.plannedUnits,
    projectAreaSqm: project.areaSqm,
    projectUsefulAreaSqm: project.usefulAreaSqm,
    salesEnabled: config.salesEnabled,
    interestPercent: config.interestPercent,
    followLatestVersion: config.followLatestVersion !== false,
    shareUnitPrice: config.shareUnitPrice,
    shareSaleUnitPrice: applyInterestPercent(
      config.shareUnitPrice,
      config.interestPercent
    ),
    latestVersionId: versionCost.versionId,
    latestVersionName: versionCost.versionName,
    latestVersionDateJalali: versionCost.versionDateJalali,
    versionTotalCost: versionCost.totalCostWithLandAndTax,
    versionCostPerSqm: versionCost.costPerSqm,
    versionCostPerShare: versionCost.costPerShare,
    totalShares: config.totalShares,
    directSharesSold,
    unallocatedDirectSharesSold,
    unitSharesSold,
    totalSharesSold,
    remainingShares,
    soldPercent,
    totalConfiguredUnits: projectUnits.length,
    soldUnitsCount,
    partialShareUnitsCount,
    reservedUnitsCount,
    availableUnitsCount,
    activeWaitlistCount: activeWaitlistEntries.length,
    totalWaitlistRequestedShares,
    shareholdersCount: shareholders.length,
    directSharesRevenue,
    unitsRevenue,
    totalRevenue: directSharesRevenue + unitsRevenue,
    totalPaidAmount,
    shareholders,
    floorSummaries,
    unitBreakdowns,
  };
}

export function checkShareOrderCapacity(params: {
  requestedShares: number;
  summary: Pick<ComputedProjectSalesSummary, 'remainingShares' | 'totalShares'>;
}): { ok: boolean; error?: string } {
  const { requestedShares, summary } = params;
  if (!Number.isInteger(requestedShares) || requestedShares <= 0) {
    return {
      ok: false,
      error: 'تعداد سهم درخواستی باید عدد صحیح بزرگ‌تر از صفر باشد.',
    };
  }
  if (requestedShares > summary.remainingShares) {
    return {
      ok: false,
      error: `ظرفیت سهام باقی‌مانده کافی نیست. حداکثر ${toPersianDigits(summary.remainingShares)} سهم قابل فروش است.`,
    };
  }
  return { ok: true };
}

export function checkUnitShareOrderCapacity(params: {
  requestedShares: number;
  unit: ProjectSaleUnit | null;
  projectUnitsCount: number;
  summary: Pick<
    ComputedProjectSalesSummary,
    'remainingShares' | 'totalShares' | 'unitBreakdowns'
  >;
}): { ok: boolean; error?: string } {
  const baseCheck = checkShareOrderCapacity({
    requestedShares: params.requestedShares,
    summary: params.summary,
  });
  if (!baseCheck.ok) return baseCheck;

  if (params.projectUnitsCount > 0) {
    if (!params.unit) {
      return {
        ok: false,
        error: 'لطفاً مشخص کنید سهام فروخته‌شده متعلق به کدام واحد/خانه است.',
      };
    }
    const breakdown = params.summary.unitBreakdowns?.[params.unit.id];
    if (params.unit.status === 'sold' || breakdown?.isWholeSold) {
      return {
        ok: false,
        error: `«${params.unit.title}» به‌صورت کامل فروخته شده است و نمی‌توان از آن سهم فروخت.`,
      };
    }
    const unitRemaining = breakdown
      ? breakdown.remainingShares
      : params.unit.shareEquivalent;
    if (params.requestedShares > unitRemaining) {
      return {
        ok: false,
        error: `ظرفیت سهام باقی‌مانده «${params.unit.title}» (${toPersianDigits(unitRemaining)} سهم) کمتر از تعداد درخواستی است.`,
      };
    }
  }

  return { ok: true };
}

export function checkUnitSaleEligibility(params: {
  unit: ProjectSaleUnit;
  summary: Pick<
    ComputedProjectSalesSummary,
    'remainingShares' | 'unitBreakdowns'
  >;
}): { ok: boolean; error?: string } {
  const { unit, summary } = params;
  const breakdown = summary.unitBreakdowns?.[unit.id];

  if (unit.status === 'sold' || breakdown?.isWholeSold) {
    return {
      ok: false,
      error: `«${unit.title}» قبلاً فروخته شده است.`,
    };
  }
  if (breakdown && breakdown.directSharesSold > 0) {
    return {
      ok: false,
      error: `برای «${unit.title}» قبلاً ${toPersianDigits(breakdown.directSharesSold)} سهم فروخته شده است و دیگر نمی‌توان این واحد را به‌صورت خانه کامل فروخت.`,
    };
  }
  if (unit.shareEquivalent > summary.remainingShares) {
    return {
      ok: false,
      error: `سهام معادل این واحد (${toPersianDigits(unit.shareEquivalent)} سهم) بیشتر از سهام باقی‌مانده پروژه (${toPersianDigits(summary.remainingShares)} سهم) است.`,
    };
  }
  return { ok: true };
}

export function getUnitEffectivePrice(
  unit: Pick<
    ProjectSaleUnit,
    'fixedPrice' | 'areaSqm' | 'floorNumber' | 'autoPriceFromVersion' | 'status'
  >,
  config: Pick<ProjectSaleConfig, 'floorPrices'>
): number {
  const floorCfg = config.floorPrices.find(
    (f) => f.floorNumber === unit.floorNumber
  );
  if (
    unit.status !== 'sold' &&
    (unit.autoPriceFromVersion === true || unit.fixedPrice <= 0)
  ) {
    if (floorCfg && floorCfg.pricePerSqm > 0) {
      return Math.round(unit.areaSqm * floorCfg.pricePerSqm);
    }
  }
  if (unit.fixedPrice > 0) return unit.fixedPrice;
  if (floorCfg && floorCfg.pricePerSqm > 0) {
    return Math.round(unit.areaSqm * floorCfg.pricePerSqm);
  }
  return 0;
}

export function getUnitSalePrice(
  unit: Pick<
    ProjectSaleUnit,
    'fixedPrice' | 'areaSqm' | 'floorNumber' | 'autoPriceFromVersion' | 'status'
  >,
  config: Pick<ProjectSaleConfig, 'floorPrices' | 'interestPercent'>
): number {
  return applyInterestPercent(
    getUnitEffectivePrice(unit, config),
    config.interestPercent ?? 0
  );
}

export function computeFloorBasedUnitPrice(
  areaSqm: number,
  floorNumber: number,
  config: Pick<ProjectSaleConfig, 'floorPrices'>
): number {
  if (!Number.isFinite(areaSqm) || areaSqm <= 0) return 0;
  const floorCfg = config.floorPrices.find(
    (f) => f.floorNumber === floorNumber
  );
  if (!floorCfg || floorCfg.pricePerSqm <= 0) return 0;
  return Math.round(areaSqm * floorCfg.pricePerSqm);
}

/**
 * Computes area (in sqm) represented by a single share.
 * Prefers the selected unit's areaSqm / shareEquivalent ratio when available.
 */
export function resolveAreaPerShare(params: {
  unit?: Pick<ProjectSaleUnit, 'areaSqm' | 'shareEquivalent'> | null;
  projectAreaSqm?: number;
  projectUsefulAreaSqm?: number;
  totalShares?: number;
}): number {
  const { unit, projectAreaSqm, projectUsefulAreaSqm, totalShares } = params;
  if (
    unit &&
    Number.isFinite(unit.areaSqm) &&
    unit.areaSqm > 0 &&
    Number.isFinite(unit.shareEquivalent) &&
    unit.shareEquivalent > 0
  ) {
    return unit.areaSqm / unit.shareEquivalent;
  }
  const effectiveArea =
    typeof projectUsefulAreaSqm === 'number' &&
    Number.isFinite(projectUsefulAreaSqm) &&
    projectUsefulAreaSqm > 0
      ? projectUsefulAreaSqm
      : typeof projectAreaSqm === 'number' &&
          Number.isFinite(projectAreaSqm) &&
          projectAreaSqm > 0
        ? projectAreaSqm
        : 0;
  if (
    effectiveArea > 0 &&
    typeof totalShares === 'number' &&
    Number.isFinite(totalShares) &&
    totalShares > 0
  ) {
    return effectiveArea / totalShares;
  }
  return 1;
}

export function computePricePerSqmFromTotal(
  totalPrice: number,
  areaSqm: number
): number {
  if (
    !Number.isFinite(totalPrice) ||
    totalPrice <= 0 ||
    !Number.isFinite(areaSqm) ||
    areaSqm <= 0
  ) {
    return 0;
  }
  return Math.round(totalPrice / areaSqm);
}

export function computeTotalPriceFromPerSqm(
  pricePerSqm: number,
  areaSqm: number
): number {
  if (
    !Number.isFinite(pricePerSqm) ||
    pricePerSqm <= 0 ||
    !Number.isFinite(areaSqm) ||
    areaSqm <= 0
  ) {
    return 0;
  }
  return Math.round(pricePerSqm * areaSqm);
}

/**
 * Computes per-share price and total order price from a per-square-meter rate.
 * Rounds per-share price first so totalPrice matches backend sharesCount * unitPriceApplied.
 */
export function computeShareOrderFromPricePerSqm(params: {
  pricePerSqm: number;
  sharesCount: number;
  areaPerShare: number;
}): {
  perSharePrice: number;
  totalAreaSold: number;
  totalPrice: number;
} {
  const safeRate =
    Number.isFinite(params.pricePerSqm) && params.pricePerSqm > 0
      ? params.pricePerSqm
      : 0;
  const safeShares =
    Number.isFinite(params.sharesCount) && params.sharesCount > 0
      ? params.sharesCount
      : 0;
  const safeAreaPerShare =
    Number.isFinite(params.areaPerShare) && params.areaPerShare > 0
      ? params.areaPerShare
      : 1;

  const perSharePrice =
    safeRate > 0 ? Math.round(safeRate * safeAreaPerShare) : 0;
  const totalAreaSold = Math.round(safeShares * safeAreaPerShare * 100) / 100;
  const totalPrice = Math.max(0, Math.round(safeShares * perSharePrice));

  return {
    perSharePrice,
    totalAreaSold,
    totalPrice,
  };
}

export interface ValidatedBulkUnitItem {
  id: number | null;
  unitCode: string;
  title: string;
  floorNumber: number;
  areaSqm: number;
  shareEquivalent: number;
  fixedPrice: number;
  autoPriceFromVersion?: boolean;
  status: ProjectSaleUnitStatus;
  notes: string;
}

export function validateBulkUnitsInput(rawUnits: unknown): {
  valid: boolean;
  items?: ValidatedBulkUnitItem[];
  totalAreaSqm?: number;
  totalShareEquivalent?: number;
  error?: string;
} {
  if (!Array.isArray(rawUnits) || rawUnits.length === 0) {
    return {
      valid: false,
      error: 'فهرست واحدها نمی‌تواند خالی باشد.',
    };
  }
  if (rawUnits.length > 300) {
    return {
      valid: false,
      error: 'تعداد واحدها در هر مرحله حداکثر ۳۰۰ واحد است.',
    };
  }

  const items: ValidatedBulkUnitItem[] = [];
  let totalAreaSqm = 0;
  let totalShareEquivalent = 0;

  for (let i = 0; i < rawUnits.length; i++) {
    const raw = rawUnits[i];
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return {
        valid: false,
        error: `اطلاعات ردیف ${toPersianDigits(i + 1)} معتبر نیست.`,
      };
    }
    const obj = raw as Record<string, unknown>;
    const parsedId =
      obj.id !== undefined && obj.id !== null && obj.id !== ''
        ? Number(obj.id)
        : null;
    if (
      parsedId !== null &&
      (!Number.isInteger(parsedId) || parsedId <= 0)
    ) {
      return {
        valid: false,
        error: `شناسه واحد ردیف ${toPersianDigits(i + 1)} معتبر نیست.`,
      };
    }

    const validated = validateSaleUnitInput(obj);
    if (!validated.valid || !validated.data) {
      return {
        valid: false,
        error: `ردیف ${toPersianDigits(i + 1)}: ${validated.error ?? 'اطلاعات نامعتبر'}`,
      };
    }

    totalAreaSqm += validated.data.areaSqm;
    totalShareEquivalent += validated.data.shareEquivalent;
    items.push({
      id: parsedId,
      unitCode: validated.data.unitCode,
      title: validated.data.title,
      floorNumber: validated.data.floorNumber,
      areaSqm: validated.data.areaSqm,
      shareEquivalent: validated.data.shareEquivalent,
      fixedPrice: validated.data.fixedPrice,
      autoPriceFromVersion: validated.data.autoPriceFromVersion,
      status: validated.data.status ?? 'available',
      notes: validated.data.notes,
    });
  }

  return {
    valid: true,
    items,
    totalAreaSqm: Math.round(totalAreaSqm * 100) / 100,
    totalShareEquivalent,
  };
}

export interface AllProjectsSalesPortfolio {
  summaries: ComputedProjectSalesSummary[];
  totalProjects: number;
  totalShares: number;
  totalSharesSold: number;
  totalRemainingShares: number;
  totalConfiguredUnits: number;
  totalSoldUnits: number;
  totalAvailableUnits: number;
  totalActiveWaitlist: number;
  revenueByCurrency: Array<{ currency: ProjectCurrency; amount: number }>;
}

export function computeAllProjectsSalesOverview(params: {
  projects: Project[];
  configs: ProjectSaleConfig[];
  units: ProjectSaleUnit[];
  orders: ProjectSaleOrder[];
  waitlist: ProjectWaitlistEntry[];
  buyers: ProjectBuyerAccount[];
  versions?: PricingVersion[];
}): AllProjectsSalesPortfolio {
  const { projects, configs, units, orders, waitlist, buyers, versions = [] } = params;
  const configByProjectId = new Map<number, ProjectSaleConfig>();
  for (const cfg of configs) {
    configByProjectId.set(cfg.projectId, cfg);
  }

  const summaries = projects.map((project) =>
    computeProjectSalesSummary({
      project,
      config: configByProjectId.get(project.id) ?? null,
      units,
      orders,
      waitlist,
      buyers,
      latestVersion: getLatestPricingVersionForProject(project.id, versions),
    })
  );

  const revenueMap = new Map<ProjectCurrency, number>();
  let totalShares = 0;
  let totalSharesSold = 0;
  let totalRemainingShares = 0;
  let totalConfiguredUnits = 0;
  let totalSoldUnits = 0;
  let totalAvailableUnits = 0;
  let totalActiveWaitlist = 0;

  for (const s of summaries) {
    totalShares += s.totalShares;
    totalSharesSold += s.totalSharesSold;
    totalRemainingShares += s.remainingShares;
    totalConfiguredUnits += s.totalConfiguredUnits;
    totalSoldUnits += s.soldUnitsCount;
    totalAvailableUnits += s.availableUnitsCount;
    totalActiveWaitlist += s.activeWaitlistCount;
    if (s.totalRevenue > 0) {
      revenueMap.set(
        s.currency,
        (revenueMap.get(s.currency) ?? 0) + s.totalRevenue
      );
    }
  }

  return {
    summaries,
    totalProjects: summaries.length,
    totalShares,
    totalSharesSold,
    totalRemainingShares,
    totalConfiguredUnits,
    totalSoldUnits,
    totalAvailableUnits,
    totalActiveWaitlist,
    revenueByCurrency: Array.from(revenueMap.entries()).map(
      ([currency, amount]) => ({ currency, amount })
    ),
  };
}

export const DEFAULT_BUYBACK_ALARM_DAYS = 14;

export function validateBuybackFields(raw: Record<string, unknown>): {
  valid: boolean;
  data?: {
    buybackCommitmentDateJalali: string;
    buybackAlarmDaysBefore: number;
  };
  error?: string;
} {
  const rawCommitment =
    typeof raw.buybackCommitmentDateJalali === 'string'
      ? raw.buybackCommitmentDateJalali.trim()
      : typeof raw.commitmentDateJalali === 'string'
        ? raw.commitmentDateJalali.trim()
        : '';

  let buybackCommitmentDateJalali = '';
  if (rawCommitment) {
    const parsedCommitment = parseJalaliDate(rawCommitment);
    if (!parsedCommitment.valid || !parsedCommitment.normalized) {
      return {
        valid: false,
        error:
          parsedCommitment.error ||
          'تاریخ تعهد بازخرید باید در قالب معتبر شمسی YYYY/MM/DD باشد.',
      };
    }
    buybackCommitmentDateJalali = parsedCommitment.normalized;
  }

  const rawAlarmDays =
    raw.buybackAlarmDaysBefore !== undefined &&
    raw.buybackAlarmDaysBefore !== null &&
    raw.buybackAlarmDaysBefore !== ''
      ? raw.buybackAlarmDaysBefore
      : raw.alarmDaysBefore;

  let buybackAlarmDaysBefore = DEFAULT_BUYBACK_ALARM_DAYS;
  if (
    rawAlarmDays !== undefined &&
    rawAlarmDays !== null &&
    rawAlarmDays !== ''
  ) {
    const parsedDays = Number(rawAlarmDays);
    if (
      !Number.isFinite(parsedDays) ||
      !Number.isInteger(parsedDays) ||
      parsedDays < 0 ||
      parsedDays > 365
    ) {
      return {
        valid: false,
        error: 'بازه یادآوری تعهد بازخرید باید عددی صحیح بین ۰ تا ۳۶۵ روز باشد.',
      };
    }
    buybackAlarmDaysBefore = parsedDays;
  }

  return {
    valid: true,
    data: {
      buybackCommitmentDateJalali,
      buybackAlarmDaysBefore,
    },
  };
}

export type BuybackAlarmState = 'none' | 'upcoming' | 'alarm' | 'due' | 'overdue';

export interface BuybackAlarmStatus {
  hasCommitment: boolean;
  state: BuybackAlarmState;
  daysRemaining: number | null;
  alarmDaysBefore: number;
  commitmentDateJalali: string;
  label: string;
  isUrgent: boolean;
}

export function computeBuybackAlarmStatus(params: {
  commitmentDateJalali?: string | null;
  alarmDaysBefore?: number | null;
  todayJalali?: string;
}): BuybackAlarmStatus {
  const safeAlarmDays =
    typeof params.alarmDaysBefore === 'number' &&
    Number.isFinite(params.alarmDaysBefore) &&
    params.alarmDaysBefore >= 0
      ? Math.round(params.alarmDaysBefore)
      : DEFAULT_BUYBACK_ALARM_DAYS;

  const rawDate = (params.commitmentDateJalali ?? '').trim();
  if (!rawDate) {
    return {
      hasCommitment: false,
      state: 'none',
      daysRemaining: null,
      alarmDaysBefore: safeAlarmDays,
      commitmentDateJalali: '',
      label: 'بدون تاریخ تعهد',
      isUrgent: false,
    };
  }

  const parsedTarget = parseJalaliDate(rawDate);
  if (!parsedTarget.valid || !parsedTarget.normalized) {
    return {
      hasCommitment: false,
      state: 'none',
      daysRemaining: null,
      alarmDaysBefore: safeAlarmDays,
      commitmentDateJalali: '',
      label: 'تاریخ تعهد نامعتبر',
      isUrgent: false,
    };
  }

  const today = params.todayJalali?.trim() || getTodayJalali();
  const daysRemaining = diffJalaliDays(today, parsedTarget.normalized);
  if (daysRemaining === null) {
    return {
      hasCommitment: true,
      state: 'upcoming',
      daysRemaining: null,
      alarmDaysBefore: safeAlarmDays,
      commitmentDateJalali: parsedTarget.normalized,
      label: `تعهد: ${toPersianDigits(parsedTarget.normalized)}`,
      isUrgent: false,
    };
  }

  if (daysRemaining < 0) {
    return {
      hasCommitment: true,
      state: 'overdue',
      daysRemaining,
      alarmDaysBefore: safeAlarmDays,
      commitmentDateJalali: parsedTarget.normalized,
      label: `سررسید تعهد گذشته (${toPersianDigits(Math.abs(daysRemaining))} روز)`,
      isUrgent: true,
    };
  }
  if (daysRemaining === 0) {
    return {
      hasCommitment: true,
      state: 'due',
      daysRemaining: 0,
      alarmDaysBefore: safeAlarmDays,
      commitmentDateJalali: parsedTarget.normalized,
      label: 'امروز سررسید تعهد بازخرید',
      isUrgent: true,
    };
  }
  if (daysRemaining <= safeAlarmDays) {
    return {
      hasCommitment: true,
      state: 'alarm',
      daysRemaining,
      alarmDaysBefore: safeAlarmDays,
      commitmentDateJalali: parsedTarget.normalized,
      label: `هشدار بازخرید (${toPersianDigits(daysRemaining)} روز مانده)`,
      isUrgent: true,
    };
  }

  return {
    hasCommitment: true,
    state: 'upcoming',
    daysRemaining,
    alarmDaysBefore: safeAlarmDays,
    commitmentDateJalali: parsedTarget.normalized,
    label: `${toPersianDigits(daysRemaining)} روز تا تعهد بازخرید`,
    isUrgent: false,
  };
}

export interface UnitSoldPriceSummary {
  hasActiveSales: boolean;
  isWholeSold: boolean;
  soldAmount: number;
  soldSharesCount: number;
  soldOrdersCount: number;
  soldPricePerSqm: number;
  latestSaleDateJalali: string;
}

export function computeUnitSoldSummary(
  unit: Pick<ProjectSaleUnit, 'id' | 'areaSqm' | 'shareEquivalent'>,
  orders: ProjectSaleOrder[]
): UnitSoldPriceSummary {
  const activeForUnit = orders.filter(
    (o) => o.status === 'active' && o.unitId === unit.id
  );
  if (activeForUnit.length === 0) {
    return {
      hasActiveSales: false,
      isWholeSold: false,
      soldAmount: 0,
      soldSharesCount: 0,
      soldOrdersCount: 0,
      soldPricePerSqm: 0,
      latestSaleDateJalali: '',
    };
  }

  const wholeOrder = activeForUnit.find((o) => o.saleType === 'unit') ?? null;
  if (wholeOrder) {
    const soldAmount = Math.max(0, Math.round(wholeOrder.totalAmount || 0));
    const soldPricePerSqm =
      unit.areaSqm > 0 ? Math.round(soldAmount / unit.areaSqm) : 0;
    return {
      hasActiveSales: true,
      isWholeSold: true,
      soldAmount,
      soldSharesCount: wholeOrder.sharesCount || unit.shareEquivalent,
      soldOrdersCount: activeForUnit.length,
      soldPricePerSqm,
      latestSaleDateJalali: wholeOrder.saleDateJalali || '',
    };
  }

  let soldAmount = 0;
  let soldSharesCount = 0;
  let latestSaleDateJalali = '';
  for (const o of activeForUnit) {
    soldAmount += Math.max(0, Math.round(o.totalAmount || 0));
    soldSharesCount += Math.max(0, o.sharesCount || 0);
    if (
      o.saleDateJalali &&
      (!latestSaleDateJalali || o.saleDateJalali > latestSaleDateJalali)
    ) {
      latestSaleDateJalali = o.saleDateJalali;
    }
  }

  const areaPerShare =
    unit.areaSqm > 0 && unit.shareEquivalent > 0
      ? unit.areaSqm / unit.shareEquivalent
      : 1;
  const soldArea = soldSharesCount * areaPerShare;
  const soldPricePerSqm =
    soldArea > 0 ? Math.round(soldAmount / soldArea) : 0;

  return {
    hasActiveSales: true,
    isWholeSold: false,
    soldAmount,
    soldSharesCount,
    soldOrdersCount: activeForUnit.length,
    soldPricePerSqm,
    latestSaleDateJalali,
  };
}

export function validateSellQueueInput(raw: Record<string, unknown>): {
  valid: boolean;
  data?: {
    sourceOrderId: number | null;
    unitId: number | null;
    sharesCount: number;
    askingPricePerSqm: number;
    askingTotalPrice: number;
    commitmentDateJalali: string;
    alarmDaysBefore: number;
    status: ProjectSellQueueStatus;
    requestedDateJalali: string;
    notes: string;
  };
  error?: string;
} {
  const sharesCount = Number(raw.sharesCount);
  if (!Number.isInteger(sharesCount) || sharesCount < 1) {
    return {
      valid: false,
      error: 'تعداد سهم برای فروش باید عدد صحیح بزرگ‌تر از صفر باشد.',
    };
  }

  let sourceOrderId: number | null = null;
  if (
    raw.sourceOrderId !== undefined &&
    raw.sourceOrderId !== null &&
    raw.sourceOrderId !== ''
  ) {
    const parsed = Number(raw.sourceOrderId);
    if (!Number.isInteger(parsed) || parsed <= 0) {
      return { valid: false, error: 'قرارداد مرجع معتبر نیست.' };
    }
    sourceOrderId = parsed;
  }

  let unitId: number | null = null;
  if (raw.unitId !== undefined && raw.unitId !== null && raw.unitId !== '') {
    const parsed = Number(raw.unitId);
    if (!Number.isInteger(parsed) || parsed <= 0) {
      return { valid: false, error: 'واحد انتخاب‌شده معتبر نیست.' };
    }
    unitId = parsed;
  }

  const askingPricePerSqm =
    raw.askingPricePerSqm !== undefined &&
    raw.askingPricePerSqm !== null &&
    raw.askingPricePerSqm !== ''
      ? Number(raw.askingPricePerSqm)
      : 0;
  if (!Number.isFinite(askingPricePerSqm) || askingPricePerSqm < 0) {
    return { valid: false, error: 'قیمت پیشنهادی هر متر معتبر نیست.' };
  }

  const askingTotalPrice =
    raw.askingTotalPrice !== undefined &&
    raw.askingTotalPrice !== null &&
    raw.askingTotalPrice !== ''
      ? Number(raw.askingTotalPrice)
      : 0;
  if (!Number.isFinite(askingTotalPrice) || askingTotalPrice < 0) {
    return { valid: false, error: 'مبلغ کل پیشنهادی معتبر نیست.' };
  }

  const buybackCheck = validateBuybackFields({
    commitmentDateJalali: raw.commitmentDateJalali,
    alarmDaysBefore: raw.alarmDaysBefore,
  });
  if (!buybackCheck.valid || !buybackCheck.data) {
    return { valid: false, error: buybackCheck.error };
  }

  const rawDate =
    typeof raw.requestedDateJalali === 'string' && raw.requestedDateJalali.trim()
      ? raw.requestedDateJalali.trim()
      : getTodayJalali();
  const parsedDate = parseJalaliDate(rawDate);
  if (!parsedDate.valid || !parsedDate.normalized) {
    return {
      valid: false,
      error: parsedDate.error || 'تاریخ ثبت درخواست فروش معتبر نیست.',
    };
  }

  const status: ProjectSellQueueStatus =
    raw.status === 'waiting' ||
    raw.status === 'matched' ||
    raw.status === 'sold' ||
    raw.status === 'canceled'
      ? raw.status
      : 'waiting';

  return {
    valid: true,
    data: {
      sourceOrderId,
      unitId,
      sharesCount,
      askingPricePerSqm: Math.round(askingPricePerSqm),
      askingTotalPrice: Math.round(askingTotalPrice),
      commitmentDateJalali: buybackCheck.data.buybackCommitmentDateJalali,
      alarmDaysBefore: buybackCheck.data.buybackAlarmDaysBefore,
      status,
      requestedDateJalali: parsedDate.normalized,
      notes: typeof raw.notes === 'string' ? raw.notes.trim().slice(0, 500) : '',
    },
  };
}
