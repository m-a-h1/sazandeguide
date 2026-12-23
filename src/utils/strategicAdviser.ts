import type {
  AdviserStrategySettings,
  DecisionTargetType,
  ProjectCurrency,
  SeasonalSalesAdapterResult,
} from '../types/app';
import { addDaysToJalali, diffJalaliDays, parseJalaliDate } from './jalali';
import {
  deduplicateCashFlowEntries,
  type CashFlowEntryInput,
  type ShortfallInfo,
} from './propertyDecision';
import {
  computeAlarmDateJalali,
  evaluateRequirementAlarm,
  type MaterialAlarmSeverity,
  type MaterialRequirementStatus,
} from './warehousing';

export const DEFAULT_STRATEGY_SETTINGS: Omit<
  AdviserStrategySettings,
  'id' | 'builderId' | 'updatedBy'
> = {
  currency: 'تومان',
  planningHorizonMonths: 6,
  cashSafetyBufferAmount: 0,
  maxIdleCashAmount: 0,
  annualInflationAssumptionPercent: 40,
  hedgingNotes:
    'اولویت اول تبدیل نقدینگی مازاد: خرید مصالح ضروری مراحل پیش‌رو از انبارداری؛ اولویت دوم: زمین و دارایی‌های واقعی ضدتورم.',
};

export interface StrategySettingsPatchInput {
  currency?: ProjectCurrency;
  planningHorizonMonths?: number;
  cashSafetyBufferAmount?: number;
  maxIdleCashAmount?: number;
  annualInflationAssumptionPercent?: number;
  hedgingNotes?: string;
}

export function validateStrategySettingsPatch(
  raw: Record<string, unknown>
): { valid: boolean; data?: StrategySettingsPatchInput; error?: string } {
  const out: StrategySettingsPatchInput = {};

  if (raw.currency !== undefined) {
    if (
      raw.currency === 'تومان' ||
      raw.currency === 'ریال' ||
      raw.currency === 'تعیین‌نشده'
    ) {
      out.currency = raw.currency;
    } else {
      return { valid: false, error: 'واحد پول انتخاب‌شده معتبر نیست.' };
    }
  }

  if (raw.planningHorizonMonths !== undefined) {
    const n = Number(raw.planningHorizonMonths);
    if (!Number.isFinite(n) || n < 1 || n > 60) {
      return {
        valid: false,
        error: 'افق برنامه‌ریزی باید عددی بین ۱ تا ۶۰ ماه باشد.',
      };
    }
    out.planningHorizonMonths = Math.round(n);
  }

  if (raw.cashSafetyBufferAmount !== undefined) {
    const n = Number(raw.cashSafetyBufferAmount);
    if (!Number.isFinite(n) || n < 0) {
      return { valid: false, error: 'ذخیره احتیاطی نقدینگی نمی‌تواند منفی باشد.' };
    }
    out.cashSafetyBufferAmount = Math.round(n);
  }

  if (raw.maxIdleCashAmount !== undefined) {
    const n = Number(raw.maxIdleCashAmount);
    if (!Number.isFinite(n) || n < 0) {
      return { valid: false, error: 'سقف نگهداری نقدینگی راکد نمی‌تواند منفی باشد.' };
    }
    out.maxIdleCashAmount = Math.round(n);
  }

  if (raw.annualInflationAssumptionPercent !== undefined) {
    const n = Number(raw.annualInflationAssumptionPercent);
    if (!Number.isFinite(n) || n < 0 || n > 300) {
      return {
        valid: false,
        error: 'فرض نرخ تورم سالانه باید بین ۰ تا ۳۰۰ درصد باشد.',
      };
    }
    out.annualInflationAssumptionPercent = Math.round(n * 100) / 100;
  }

  if (raw.hedgingNotes !== undefined) {
    out.hedgingNotes =
      typeof raw.hedgingNotes === 'string'
        ? raw.hedgingNotes.trim().slice(0, 600)
        : '';
  }

  if (Object.keys(out).length === 0) {
    return { valid: false, error: 'هیچ فیلد معتبری برای به‌روزرسانی ارسال نشد.' };
  }

  return { valid: true, data: out };
}

export function authorizeAdviserScope(input: {
  actorType: string;
  builderId: number;
  vaultUnlocked: boolean;
  targetType: DecisionTargetType;
  targetId: number;
  recordOwnerBuilderId: number | null;
}): { allowed: boolean; reason?: string; status?: 403 | 404 } {
  if (input.actorType !== 'builder_admin') {
    return {
      allowed: false,
      status: 403,
      reason:
        'دسترسی به مشاوره نقدینگی، زمان فروش و تورم فقط برای مدیر اصلی مجموعه مجاز است.',
    };
  }
  if (input.targetType === 'portfolio') {
    if (input.targetId !== 0) {
      return {
        allowed: false,
        status: 404,
        reason: 'شناسه تحلیل یکپارچه مجموعه معتبر نیست.',
      };
    }
    return { allowed: true };
  }
  if (!Number.isInteger(input.targetId) || input.targetId <= 0) {
    return {
      allowed: false,
      status: 404,
      reason: 'شناسه پروژه یا ملک انتخاب‌شده معتبر نیست.',
    };
  }
  if (input.targetType === 'property_asset' && !input.vaultUnlocked) {
    return {
      allowed: false,
      status: 403,
      reason:
        'برای تمرکز روی املاک خزانه، ابتدا باید رمز عبور اختصاصی املاک را وارد کنید.',
    };
  }
  if (
    input.recordOwnerBuilderId === null ||
    input.recordOwnerBuilderId !== input.builderId
  ) {
    return {
      allowed: false,
      status: 404,
      reason: 'پروژه یا ملک انتخاب‌شده متعلق به حساب شما نیست یا یافت نشد.',
    };
  }
  return { allowed: true };
}

export type LiquidityStatus = 'surplus' | 'tight' | 'shortfall';

export interface DelaySensitivityItem {
  label: string;
  delayDays: number;
  earliestShortfall: ShortfallInfo | null;
  endingBalanceAfterBuffer: number;
}

export interface PortfolioCashTimelineResult {
  asOfDateJalali: string;
  horizonMonths: number;
  horizonEndDateJalali: string;
  availableCash: number;
  safetyBufferAmount: number;
  spendableOpeningCash: number;
  totalConfirmedOutflows: number;
  totalExpectedInflows: number;
  totalConfirmedInflows: number;
  undatedOutflows: number;
  undatedInflows: number;
  remainingConstructionEstimate: number;
  netHorizonBalanceAfterBuffer: number;
  earliestShortfall: ShortfallInfo | null;
  liquidityStatus: LiquidityStatus;
  cashNeededToAvoidShortfall: number;
  delaySensitivity: DelaySensitivityItem[];
  excludedDuplicatesCount: number;
  warnings: string[];
  monthlyBuckets: Array<{
    monthKey: string;
    inflows: number;
    outflows: number;
    net: number;
  }>;
}

function getEffectiveMonthKey(dateJalali: string, fallbackMonth: string): string {
  const parsed = parseJalaliDate(dateJalali);
  if (!parsed.valid || !parsed.normalized) return fallbackMonth;
  return parsed.normalized.slice(0, 7);
}

function simulateTimeline(params: {
  entries: CashFlowEntryInput[];
  asOfDateJalali: string;
  horizonDays: number;
  openingBalance: number;
  receiptDelayDays: number;
}): {
  earliestShortfall: ShortfallInfo | null;
  endingBalance: number;
  totalOutflows: number;
  totalInflows: number;
  totalConfirmedInflows: number;
  undatedOutflows: number;
  undatedInflows: number;
  monthlyBuckets: Array<{
    monthKey: string;
    inflows: number;
    outflows: number;
    net: number;
  }>;
} {
  const datedEvents: Array<{
    days: number;
    dateJalali: string;
    amount: number;
    direction: 'inflow' | 'outflow';
    description: string;
    confirmed: boolean;
  }> = [];

  let undatedOutflows = 0;
  let undatedInflows = 0;
  let totalOutflows = 0;
  let totalInflows = 0;
  let totalConfirmedInflows = 0;
  const bucketMap = new Map<string, { inflows: number; outflows: number }>();
  const fallbackMonth = params.asOfDateJalali.slice(0, 7);

  for (const e of params.entries) {
    if (!Number.isFinite(e.amount) || e.amount <= 0) continue;
    const isDelayedReceipt =
      e.direction === 'inflow' && !e.confirmed && params.receiptDelayDays > 0;
    const rawDate =
      isDelayedReceipt && e.dueDateJalali
        ? addDaysToJalali(e.dueDateJalali, params.receiptDelayDays) ??
          e.dueDateJalali
        : e.dueDateJalali;

    const diff = rawDate ? diffJalaliDays(params.asOfDateJalali, rawDate) : null;
    if (diff === null) {
      if (e.direction === 'outflow') {
        undatedOutflows += e.amount;
        totalOutflows += e.amount;
      } else {
        undatedInflows += e.amount;
        totalInflows += e.amount;
        if (e.confirmed) totalConfirmedInflows += e.amount;
      }
      continue;
    }

    if (diff > params.horizonDays) continue;

    const effectiveDate = diff < 0 ? params.asOfDateJalali : rawDate;
    const effectiveDays = Math.max(0, diff);

    datedEvents.push({
      days: effectiveDays,
      dateJalali: effectiveDate,
      amount: e.amount,
      direction: e.direction,
      description: e.description,
      confirmed: e.confirmed,
    });

    if (e.direction === 'outflow') {
      totalOutflows += e.amount;
    } else {
      totalInflows += e.amount;
      if (e.confirmed) totalConfirmedInflows += e.amount;
    }

    const mKey = getEffectiveMonthKey(effectiveDate, fallbackMonth);
    const prev = bucketMap.get(mKey) ?? { inflows: 0, outflows: 0 };
    if (e.direction === 'inflow') prev.inflows += e.amount;
    else prev.outflows += e.amount;
    bucketMap.set(mKey, prev);
  }

  // Sort chronologically; on the same day process outflows first (conservative cash safety check)
  datedEvents.sort((a, b) => {
    if (a.days !== b.days) return a.days - b.days;
    if (a.direction !== b.direction) return a.direction === 'outflow' ? -1 : 1;
    return 0;
  });

  let balance = params.openingBalance;
  let earliestShortfall: ShortfallInfo | null = null;

  for (const ev of datedEvents) {
    balance += ev.direction === 'inflow' ? ev.amount : -ev.amount;
    if (balance < 0 && !earliestShortfall) {
      earliestShortfall = {
        dateJalali: ev.dateJalali,
        daysFromBase: ev.days,
        amount: Math.round(Math.abs(balance)),
        trigger: ev.description,
      };
    }
  }

  // Undated obligations count conservatively at end of horizon
  const endingBalance = balance - undatedOutflows + undatedInflows;
  if (endingBalance < 0 && !earliestShortfall) {
    earliestShortfall = {
      dateJalali:
        addDaysToJalali(params.asOfDateJalali, params.horizonDays) ??
        params.asOfDateJalali,
      daysFromBase: params.horizonDays,
      amount: Math.round(Math.abs(endingBalance)),
      trigger: 'تعهدات و هزینه‌های بدون تاریخ سررسید دقیق',
    };
  }

  const monthlyBuckets = Array.from(bucketMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([monthKey, v]) => ({
      monthKey,
      inflows: Math.round(v.inflows),
      outflows: Math.round(v.outflows),
      net: Math.round(v.inflows - v.outflows),
    }));

  return {
    earliestShortfall,
    endingBalance: Math.round(endingBalance),
    totalOutflows: Math.round(totalOutflows),
    totalInflows: Math.round(totalInflows),
    totalConfirmedInflows: Math.round(totalConfirmedInflows),
    undatedOutflows: Math.round(undatedOutflows),
    undatedInflows: Math.round(undatedInflows),
    monthlyBuckets,
  };
}

export function computePortfolioCashTimeline(params: {
  asOfDateJalali: string;
  availableCash: number;
  safetyBufferAmount: number;
  horizonMonths: number;
  rawEntries: CashFlowEntryInput[];
  remainingConstructionEstimate?: number;
}): PortfolioCashTimelineResult {
  const safeHorizonMonths = Math.max(1, Math.min(60, Math.round(params.horizonMonths || 6)));
  const horizonDays = safeHorizonMonths * 30;
  const horizonEndDateJalali =
    addDaysToJalali(params.asOfDateJalali, horizonDays) ?? params.asOfDateJalali;

  const availableCash = Math.max(0, Math.round(params.availableCash || 0));
  const safetyBufferAmount = Math.max(0, Math.round(params.safetyBufferAmount || 0));
  const spendableOpeningCash = availableCash - safetyBufferAmount;
  const remainingConstructionEstimate = Math.max(
    0,
    Math.round(params.remainingConstructionEstimate || 0)
  );

  const deduped = deduplicateCashFlowEntries(params.rawEntries, {
    liquidCashAlreadyIncludesSyncedSales: true,
    liquidCashAlreadyIncludesClearedChecks: true,
  });

  const base = simulateTimeline({
    entries: deduped.entries,
    asOfDateJalali: params.asOfDateJalali,
    horizonDays,
    openingBalance: spendableOpeningCash,
    receiptDelayDays: 0,
  });

  const delay30 = simulateTimeline({
    entries: deduped.entries,
    asOfDateJalali: params.asOfDateJalali,
    horizonDays,
    openingBalance: spendableOpeningCash,
    receiptDelayDays: 30,
  });

  const delay60 = simulateTimeline({
    entries: deduped.entries,
    asOfDateJalali: params.asOfDateJalali,
    horizonDays,
    openingBalance: spendableOpeningCash,
    receiptDelayDays: 60,
  });

  const warnings = [...deduped.warnings];
  if (remainingConstructionEstimate > 0) {
    warnings.push(
      'برآورد باقی‌مانده ساخت پروژه‌ها از اختلاف آخرین نسخه قیمت‌گذاری و هزینه‌های ثبت‌شده استخراج شده و ممکن است تاریخ سررسید قطعی نداشته باشد.'
    );
  }
  if (spendableOpeningCash < 0) {
    warnings.push(
      'موجودی نقد فعلی حساب‌ها کمتر از ذخیره احتیاطی تعیین‌شده است.'
    );
  }

  let liquidityStatus: LiquidityStatus = 'surplus';
  if (base.earliestShortfall !== null || base.endingBalance < 0) {
    liquidityStatus = 'shortfall';
  } else if (
    remainingConstructionEstimate > 0 &&
    base.endingBalance < remainingConstructionEstimate
  ) {
    liquidityStatus = 'tight';
  } else if (
    base.totalOutflows > 0 &&
    base.endingBalance < base.totalOutflows * 0.2
  ) {
    liquidityStatus = 'tight';
  }

  const cashNeededToAvoidShortfall =
    base.earliestShortfall !== null
      ? Math.max(base.earliestShortfall.amount, Math.max(0, -base.endingBalance))
      : base.endingBalance < 0
        ? Math.abs(base.endingBalance)
        : remainingConstructionEstimate > base.endingBalance
          ? remainingConstructionEstimate - base.endingBalance
          : 0;

  return {
    asOfDateJalali: params.asOfDateJalali,
    horizonMonths: safeHorizonMonths,
    horizonEndDateJalali,
    availableCash,
    safetyBufferAmount,
    spendableOpeningCash,
    totalConfirmedOutflows: base.totalOutflows,
    totalExpectedInflows: base.totalInflows,
    totalConfirmedInflows: base.totalConfirmedInflows,
    undatedOutflows: base.undatedOutflows,
    undatedInflows: base.undatedInflows,
    remainingConstructionEstimate,
    netHorizonBalanceAfterBuffer: base.endingBalance,
    earliestShortfall: base.earliestShortfall,
    liquidityStatus,
    cashNeededToAvoidShortfall: Math.round(cashNeededToAvoidShortfall),
    delaySensitivity: [
      {
        label: 'تأخیر ۳۰ روزه در دریافتی‌های قطعی‌نشده',
        delayDays: 30,
        earliestShortfall: delay30.earliestShortfall,
        endingBalanceAfterBuffer: delay30.endingBalance,
      },
      {
        label: 'تأخیر ۶۰ روزه در دریافتی‌های قطعی‌نشده',
        delayDays: 60,
        earliestShortfall: delay60.earliestShortfall,
        endingBalanceAfterBuffer: delay60.endingBalance,
      },
    ],
    excludedDuplicatesCount: deduped.excludedDuplicates.length,
    warnings,
    monthlyBuckets: base.monthlyBuckets,
  };
}

export interface SalesOrderSummaryInput {
  id: number;
  projectId: number;
  saleType: 'share' | 'unit';
  sharesCount: number;
  totalAmount: number;
  paidAmount: number;
  saleDateJalali: string;
  status: string;
}

export interface WaitlistSummaryInput {
  id: number;
  projectId: number;
  interestType: 'share' | 'unit' | 'either';
  requestedShares: number | null;
  maxBudget: number | null;
  status: string;
}

export interface SalesVelocityAnalyticsResult {
  activeOrdersCount: number;
  shareOrdersCount: number;
  unitOrdersCount: number;
  totalContractValue: number;
  totalCollectedAmount: number;
  unpaidReceivableAmount: number;
  collectionRatioPercent: number | null;
  distinctActiveMonths: number;
  avgOrdersPerActiveMonth: number;
  avgContractValuePerActiveMonth: number;
  recent90DaysOrdersCount: number;
  recent90DaysContractValue: number;
  monthlyHistory: Array<{
    monthKey: string;
    ordersCount: number;
    totalAmount: number;
    collectedAmount: number;
  }>;
  waitlist: {
    activeCount: number;
    waitingCount: number;
    contactedCount: number;
    requestedSharesTotal: number;
    recordedBudgetTotal: number;
  };
  inventory: {
    availableUnitsCount: number;
    reservedUnitsCount: number;
    soldUnitsCount: number;
  };
  seasonalSales: SeasonalSalesAdapterResult;
}

export function buildNotConnectedSeasonalAdapter(): SeasonalSalesAdapterResult {
  return {
    status: 'not_connected',
    seasonalSummary: null,
    note: 'بخش آمار و الگوی فصلی خریدوفروش (مثل رکود عید یا اوج فصول مختلف) هنوز در سامانه ایجاد نشده است؛ بنابراین مشاور هیچ فرض فصلی ساختگی ارائه نمی‌دهد و فقط بر اساس آمار واقعی فروش و لیست انتظار ثبت‌شده تحلیل می‌کند.',
  };
}

export function computeSalesVelocityAnalytics(params: {
  asOfDateJalali: string;
  orders: SalesOrderSummaryInput[];
  waitlist: WaitlistSummaryInput[];
  units: Array<{ status: string }>;
  seasonalAdapter?: SeasonalSalesAdapterResult;
}): SalesVelocityAnalyticsResult {
  const activeOrders = params.orders.filter((o) => o.status === 'active');
  let shareOrdersCount = 0;
  let unitOrdersCount = 0;
  let totalContractValue = 0;
  let totalCollectedAmount = 0;
  let recent90DaysOrdersCount = 0;
  let recent90DaysContractValue = 0;

  const monthMap = new Map<
    string,
    { ordersCount: number; totalAmount: number; collectedAmount: number }
  >();

  for (const ord of activeOrders) {
    if (ord.saleType === 'share') shareOrdersCount += 1;
    else unitOrdersCount += 1;

    const amount = Number.isFinite(ord.totalAmount) ? Math.max(0, ord.totalAmount) : 0;
    const paid = Number.isFinite(ord.paidAmount) ? Math.max(0, Math.min(amount, ord.paidAmount)) : 0;
    totalContractValue += amount;
    totalCollectedAmount += paid;

    const parsedDate = parseJalaliDate(ord.saleDateJalali);
    if (parsedDate.valid && parsedDate.normalized) {
      const mKey = parsedDate.normalized.slice(0, 7);
      const prev = monthMap.get(mKey) ?? {
        ordersCount: 0,
        totalAmount: 0,
        collectedAmount: 0,
      };
      prev.ordersCount += 1;
      prev.totalAmount += amount;
      prev.collectedAmount += paid;
      monthMap.set(mKey, prev);

      const ageDays = diffJalaliDays(parsedDate.normalized, params.asOfDateJalali);
      if (ageDays !== null && ageDays >= 0 && ageDays <= 90) {
        recent90DaysOrdersCount += 1;
        recent90DaysContractValue += amount;
      }
    }
  }

  const monthlyHistory = Array.from(monthMap.entries())
    .sort(([a], [b]) => b.localeCompare(a))
    .slice(0, 12)
    .map(([monthKey, stats]) => ({
      monthKey,
      ordersCount: stats.ordersCount,
      totalAmount: Math.round(stats.totalAmount),
      collectedAmount: Math.round(stats.collectedAmount),
    }));

  const distinctActiveMonths = monthMap.size;
  const unpaidReceivableAmount = Math.max(0, Math.round(totalContractValue - totalCollectedAmount));
  const collectionRatioPercent =
    totalContractValue > 0
      ? Math.round((totalCollectedAmount / totalContractValue) * 1000) / 10
      : null;

  const waitingEntries = params.waitlist.filter(
    (w) => w.status === 'waiting' || w.status === 'contacted'
  );
  const waitingCount = waitingEntries.filter((w) => w.status === 'waiting').length;
  const contactedCount = waitingEntries.filter((w) => w.status === 'contacted').length;
  const requestedSharesTotal = waitingEntries.reduce(
    (s, w) => s + (typeof w.requestedShares === 'number' && w.requestedShares > 0 ? w.requestedShares : 0),
    0
  );
  const recordedBudgetTotal = waitingEntries.reduce(
    (s, w) => s + (typeof w.maxBudget === 'number' && w.maxBudget > 0 ? w.maxBudget : 0),
    0
  );

  let availableUnitsCount = 0;
  let reservedUnitsCount = 0;
  let soldUnitsCount = 0;
  for (const u of params.units) {
    if (u.status === 'sold') soldUnitsCount += 1;
    else if (u.status === 'reserved') reservedUnitsCount += 1;
    else availableUnitsCount += 1;
  }

  return {
    activeOrdersCount: activeOrders.length,
    shareOrdersCount,
    unitOrdersCount,
    totalContractValue: Math.round(totalContractValue),
    totalCollectedAmount: Math.round(totalCollectedAmount),
    unpaidReceivableAmount,
    collectionRatioPercent,
    distinctActiveMonths,
    avgOrdersPerActiveMonth:
      distinctActiveMonths > 0
        ? Math.round((activeOrders.length / distinctActiveMonths) * 10) / 10
        : 0,
    avgContractValuePerActiveMonth:
      distinctActiveMonths > 0
        ? Math.round(totalContractValue / distinctActiveMonths)
        : 0,
    recent90DaysOrdersCount,
    recent90DaysContractValue: Math.round(recent90DaysContractValue),
    monthlyHistory,
    waitlist: {
      activeCount: waitingEntries.length,
      waitingCount,
      contactedCount,
      requestedSharesTotal,
      recordedBudgetTotal: Math.round(recordedBudgetTotal),
    },
    inventory: {
      availableUnitsCount,
      reservedUnitsCount,
      soldUnitsCount,
    },
    seasonalSales: params.seasonalAdapter ?? buildNotConnectedSeasonalAdapter(),
  };
}

export interface RawShortageRequirement {
  id: number;
  projectId: number;
  projectName: string;
  materialId: number | null;
  materialName: string;
  category: string;
  unit: string;
  requiredQuantity: number;
  allocatedQuantity: number;
  status: string;
  processStepKey?: string;
  processStepTitle?: string;
  neededByDateJalali: string;
  alarmLeadDays: number;
  alarmDateJalali?: string;
  freeStockAvailable?: number;
}

export interface RankedWarehouseShortage {
  id: number;
  projectId: number;
  projectName: string;
  materialName: string;
  category: string;
  unit: string;
  shortageQuantity: number;
  freeStockAvailable: number;
  processStepTitle: string;
  neededByDateJalali: string;
  daysUntilNeeded: number | null;
  severity: MaterialAlarmSeverity;
  isAlarmDue: boolean;
  headline: string;
}

const SEVERITY_RANK: Record<MaterialAlarmSeverity, number> = {
  overdue: 0,
  urgent: 1,
  soon: 2,
  ok: 3,
};

export function rankWarehouseShortagesForHedging(
  requirements: RawShortageRequirement[],
  todayJalali: string
): RankedWarehouseShortage[] {
  const ranked: RankedWarehouseShortage[] = [];

  for (const req of requirements) {
    if (req.status === 'cancelled' || req.status === 'consumed' || req.status === 'allocated') {
      continue;
    }
    const alarm = evaluateRequirementAlarm(
      {
        materialName: req.materialName,
        unit: req.unit,
        requiredQuantity: req.requiredQuantity,
        allocatedQuantity: req.allocatedQuantity,
        neededByDateJalali: req.neededByDateJalali,
        alarmLeadDays: req.alarmLeadDays,
        alarmDateJalali:
          req.alarmDateJalali ||
          computeAlarmDateJalali(req.neededByDateJalali, req.alarmLeadDays),
        status: req.status as MaterialRequirementStatus,
      },
      todayJalali
    );
    if (alarm.shortageQuantity <= 0) continue;

    ranked.push({
      id: req.id,
      projectId: req.projectId,
      projectName: req.projectName,
      materialName: req.materialName,
      category: req.category,
      unit: req.unit,
      shortageQuantity: alarm.shortageQuantity,
      freeStockAvailable: Math.max(0, req.freeStockAvailable ?? 0),
      processStepTitle: req.processStepTitle ?? '',
      neededByDateJalali: req.neededByDateJalali ?? '',
      daysUntilNeeded: alarm.daysUntilNeeded,
      severity: alarm.severity,
      isAlarmDue: alarm.isAlarmDue,
      headline: alarm.headline,
    });
  }

  ranked.sort((a, b) => {
    const sDiff = SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity];
    if (sDiff !== 0) return sDiff;
    const da = a.daysUntilNeeded ?? 9999;
    const db = b.daysUntilNeeded ?? 9999;
    if (da !== db) return da - db;
    return b.shortageQuantity - a.shortageQuantity;
  });

  return ranked;
}

export interface InflationHedgePlanResult {
  availableCash: number;
  safetyBufferAmount: number;
  maxIdleCashAmount: number;
  horizonMonths: number;
  annualInflationAssumptionPercent: number;
  effectiveIdleThreshold: number;
  excessCashToConvert: number;
  estimatedPurchasingPowerLossIfHeld: number;
  priorities: Array<{
    rank: number;
    category: 'warehouse_materials' | 'land_and_real_assets';
    title: string;
    description: string;
    itemCount?: number;
  }>;
  urgentShortagesCount: number;
  totalShortagesCount: number;
}

export function buildInflationHedgePlan(params: {
  availableCash: number;
  safetyBufferAmount: number;
  maxIdleCashAmount: number;
  horizonMonths: number;
  annualInflationAssumptionPercent: number;
  rankedShortages: RankedWarehouseShortage[];
}): InflationHedgePlanResult {
  const availableCash = Math.max(0, Math.round(params.availableCash || 0));
  const safetyBufferAmount = Math.max(0, Math.round(params.safetyBufferAmount || 0));
  const maxIdleCashAmount = Math.max(0, Math.round(params.maxIdleCashAmount || 0));
  const effectiveIdleThreshold = Math.max(safetyBufferAmount, maxIdleCashAmount);

  const excessCashToConvert = Math.max(0, availableCash - effectiveIdleThreshold);
  const horizonYears = Math.max(1, params.horizonMonths) / 12;
  const inflationRate = Math.max(0, params.annualInflationAssumptionPercent) / 100;

  // Purchasing power erosion strictly on idle excess cash: E * (1 - 1 / (1 + r)^t)
  const estimatedPurchasingPowerLossIfHeld =
    excessCashToConvert > 0 && inflationRate > 0
      ? Math.round(
          excessCashToConvert * (1 - 1 / Math.pow(1 + inflationRate, horizonYears))
        )
      : 0;

  const urgentShortagesCount = params.rankedShortages.filter(
    (s) => s.severity === 'overdue' || s.severity === 'urgent'
  ).length;

  const priorities: InflationHedgePlanResult['priorities'] = [
    {
      rank: 1,
      category: 'warehouse_materials',
      title: 'اولویت اول: خرید و تأمین مصالح ضروری انبارداری',
      description:
        params.rankedShortages.length > 0
          ? `${params.rankedShortages.length} قلم کسری یا تخصیص‌نیافته در پروژه‌های در دست ساخت شناسایی شده (${urgentShortagesCount} قلم فوری/نزدیک به موعد). قبل از خرید دارایی‌های دیگر، نقدینگی مازاد را صرف قفل‌کردن نیاز مراحل پیش‌رو کنید.`
          : 'در حال حاضر کسری تخصیص‌نیافته‌ای در انبارداری ثبت نشده است؛ پس از تأمین نیازهای جدید، به اولویت دوم بروید.',
      itemCount: params.rankedShortages.length,
    },
    {
      rank: 2,
      category: 'land_and_real_assets',
      title: 'اولویت دوم: تبدیل باقی‌مانده مازاد به زمین و دارایی‌های واقعی',
      description:
        'پس از پوشش ذخیره احتیاطی نقدینگی و خرید مصالح پیش‌رو، مبلغ مازاد باقی‌مانده را برای حفظ قدرت خرید در زمین یا دارایی‌های واقعی/ضدتورم به کار بگیرید.',
    },
  ];

  return {
    availableCash,
    safetyBufferAmount,
    maxIdleCashAmount,
    horizonMonths: params.horizonMonths,
    annualInflationAssumptionPercent: params.annualInflationAssumptionPercent,
    effectiveIdleThreshold,
    excessCashToConvert,
    estimatedPurchasingPowerLossIfHeld,
    priorities,
    urgentShortagesCount,
    totalShortagesCount: params.rankedShortages.length,
  };
}
