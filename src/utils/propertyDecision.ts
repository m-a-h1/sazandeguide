import type {
  AlternativeOpportunityInput,
  DecisionTargetType,
  MarketEvidenceConfidence,
  MarketEvidenceKind,
  MarketEvidencePaymentStep,
  ProjectCurrency,
  PropertyDecisionProfile,
  PropertyMarketEvidence,
} from '../types/app';
import {
  addDaysToJalali,
  diffJalaliDays,
  getTodayJalali,
  normalizeDigits,
  parseJalaliDate,
} from './jalali';

export interface DecisionToolAuthInput {
  actorType: string;
  builderId: number;
  vaultUnlocked: boolean;
  targetType: DecisionTargetType;
  targetId: number;
  recordOwnerBuilderId: number | null;
}

export interface DecisionAuthResult {
  allowed: boolean;
  reason?: string;
  status?: 403 | 404;
}

/**
 * Pure server-side authorization guard for decision chat tools.
 * Never trusts model-supplied workspace/property IDs.
 */
export function authorizeDecisionToolCall(
  input: DecisionToolAuthInput
): DecisionAuthResult {
  if (input.actorType !== 'builder_admin') {
    return {
      allowed: false,
      status: 403,
      reason: 'دسترسی به مشاوره تصمیم‌گیری فروش یا نگهداری فقط برای مدیر اصلی مجموعه مجاز است.',
    };
  }
  if (!Number.isInteger(input.targetId) || input.targetId <= 0) {
    return {
      allowed: false,
      status: 404,
      reason: 'شناسه پروژه یا ملک معتبر نیست.',
    };
  }
  if (input.targetType === 'property_asset' && !input.vaultUnlocked) {
    return {
      allowed: false,
      status: 403,
      reason: 'برای بررسی املاک خزانه، ابتدا باید رمز عبور اختصاصی املاک را وارد کنید.',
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

export interface CashFlowEntryInput {
  id: string;
  source:
    | 'bank_balance'
    | 'treasury_check'
    | 'treasury_invoice'
    | 'project_sale_step'
    | 'project_sale_order'
    | 'treasury_transaction'
    | 'remaining_construction'
    | 'rent_income'
    | 'holding_cost'
    | 'offer_payment';
  direction: 'inflow' | 'outflow';
  amount: number;
  dueDateJalali: string;
  confirmed: boolean;
  description: string;
  linkedCheckId?: number | null;
  linkedTransactionId?: number | null;
  treasurySyncedAmount?: number;
  projectId?: number | null;
  currency?: ProjectCurrency;
}

export interface DeduplicatedCashFlowResult {
  entries: CashFlowEntryInput[];
  excludedDuplicates: Array<{ id: string; reason: string; amount: number }>;
  warnings: string[];
}

/**
 * Prevents double-counting across synced sales receipts, linked checks,
 * cleared checks, and unpaid invoice balances.
 */
export function deduplicateCashFlowEntries(
  rawEntries: CashFlowEntryInput[],
  options?: {
    liquidCashAlreadyIncludesSyncedSales?: boolean;
    liquidCashAlreadyIncludesClearedChecks?: boolean;
  }
): DeduplicatedCashFlowResult {
  const includeSyncedWarning = options?.liquidCashAlreadyIncludesSyncedSales ?? true;
  const entries: CashFlowEntryInput[] = [];
  const excludedDuplicates: Array<{ id: string; reason: string; amount: number }> = [];
  const warnings: string[] = [];
  const seenKeys = new Set<string>();
  const seenCheckIds = new Set<number>();

  for (const item of rawEntries) {
    if (!Number.isFinite(item.amount) || item.amount <= 0) continue;

    // 1. Synced sales receipts are already inside BankAccount/Builder cash balance.
    if (
      includeSyncedWarning &&
      (item.source === 'treasury_transaction' ||
        (item.source === 'project_sale_order' &&
          (item.treasurySyncedAmount ?? 0) >= item.amount))
    ) {
      excludedDuplicates.push({
        id: item.id,
        reason: 'این دریافتی قبلاً در موجودی نقدی و حساب‌های بانکی خزانه‌داری ثبت شده است.',
        amount: item.amount,
      });
      continue;
    }

    // 2. Deduplicate treasury checks by checkId (e.g., if referenced by an invoice payment).
    if (item.source === 'treasury_check' && typeof item.linkedCheckId === 'number') {
      if (seenCheckIds.has(item.linkedCheckId)) {
        excludedDuplicates.push({
          id: item.id,
          reason: `چک #${item.linkedCheckId} قبلاً در جریان نقد لحاظ شده است.`,
          amount: item.amount,
        });
        continue;
      }
      seenCheckIds.add(item.linkedCheckId);
    }

    // 3. Exact source/id duplicate protection.
    if (seenKeys.has(item.id)) {
      excludedDuplicates.push({
        id: item.id,
        reason: 'ردیف تکراری شناسایی و حذف شد.',
        amount: item.amount,
      });
      continue;
    }
    seenKeys.add(item.id);

    // 4. Partial synced sale order: keep only the unsynced residual amount if positive.
    if (
      includeSyncedWarning &&
      item.source === 'project_sale_order' &&
      (item.treasurySyncedAmount ?? 0) > 0 &&
      (item.treasurySyncedAmount ?? 0) < item.amount
    ) {
      const residual = Math.round((item.amount - (item.treasurySyncedAmount ?? 0)) * 100) / 100;
      excludedDuplicates.push({
        id: `${item.id}:synced`,
        reason: 'بخش همگام‌سازی‌شده قبلاً در موجودی نقدی حساب شده است.',
        amount: item.treasurySyncedAmount ?? 0,
      });
      if (residual > 0) {
        entries.push({ ...item, amount: residual });
      }
      continue;
    }

    entries.push(item);
  }

  // Flag potential unlinked invoice/check overlaps on same date & exact amount (warning only, do not silently drop).
  const checkOutflows = entries.filter(
    (e) => e.source === 'treasury_check' && e.direction === 'outflow'
  );
  const invoiceOutflows = entries.filter(
    (e) => e.source === 'treasury_invoice' && e.direction === 'outflow'
  );
  for (const inv of invoiceOutflows) {
    const match = checkOutflows.find(
      (chk) =>
        chk.dueDateJalali &&
        chk.dueDateJalali === inv.dueDateJalali &&
        Math.abs(chk.amount - inv.amount) < 1 &&
        (chk.projectId ?? null) === (inv.projectId ?? null)
    );
    if (match) {
      warnings.push(
        `احتمال هم‌پوشانی فاکتور «${inv.description}» و چک «${match.description}» با مبلغ و سررسید یکسان وجود دارد؛ لطفاً لینک چک به فاکتور را بررسی کنید.`
      );
    }
  }

  return { entries, excludedDuplicates, warnings };
}

export function discountAmountToPresentValue(
  amount: number,
  daysFromBase: number,
  annualDiscountRatePercent: number
): number {
  if (!Number.isFinite(amount) || amount === 0) return 0;
  const r = Math.max(-99, annualDiscountRatePercent) / 100;
  const years = Math.max(0, daysFromBase) / 365;
  return amount / Math.pow(1 + r, years);
}

export interface TimelinePoint {
  dateJalali: string;
  daysFromBase: number;
  inflows: number;
  outflows: number;
  netChange: number;
  endingBalance: number;
  labels: string[];
}

export interface ShortfallInfo {
  dateJalali: string;
  daysFromBase: number;
  amount: number;
  trigger: string;
}

export interface LateSensitivityScenario {
  label: string;
  delayDays: number;
  affectedType: 'buyer_payments' | 'expected_receipts';
  earliestShortfall: ShortfallInfo | null;
  presentValueImpact: number;
  endingCashBalance: number;
}

export interface SellVsHoldInput {
  asOfDateJalali?: string;
  currency: ProjectCurrency;
  evidenceCurrency?: ProjectCurrency | null;
  availableCash: number | null;
  committedCashAmount: number | null;
  offerGrossAmount: number | null;
  sellingCostPercent: number | null;
  offerPaymentSteps?: Array<{
    title: string;
    amount: number;
    dueDateJalali: string;
    confirmed: boolean;
  }>;
  monthlyRentIncome: number | null;
  monthlyHoldingCost: number | null;
  remainingConstructionCost: number | null;
  holdingHorizonMonths: number | null;
  annualDiscountRatePercent: number | null;
  expectedAnnualAppreciationPercent?: number | null;
  datedObligations?: CashFlowEntryInput[];
  datedExpectedReceipts?: CashFlowEntryInput[];
  buyerDelayScenariosDays?: number[];
  lateReceiptDelayDays?: number;
}

export interface SellVsHoldResult {
  status: 'complete' | 'missing_inputs' | 'currency_mismatch';
  asOfDateJalali: string;
  comparisonDateJalali: string | null;
  currency: ProjectCurrency;
  missingFields: string[];
  warnings: string[];
  usableCashStart: number | null;
  sellNow: {
    grossOffer: number;
    sellingCostPercent: number;
    sellingCosts: number;
    netProceeds: number;
    presentValueNetProceeds: number | null;
    paymentSchedule: Array<{
      title: string;
      grossAmount: number;
      netAmount: number;
      dueDateJalali: string;
      daysFromBase: number;
      confirmed: boolean;
    }>;
  } | null;
  hold: {
    horizonMonths: number;
    totalRentIncome: number;
    totalHoldingCost: number;
    remainingConstructionCost: number;
    otherObligationsTotal: number;
    otherConfirmedReceiptsTotal: number;
    otherExpectedReceiptsTotal: number;
    netOperatingCashFlow: number;
    presentValueOperatingCashFlow: number | null;
    endingCashBalance: number;
    timeline: TimelinePoint[];
    earliestShortfall: ShortfallInfo | null;
    hypotheticalFutureSalePrice: number | null;
    hypotheticalFutureNetProceeds: number | null;
    hypotheticalHoldTotalPV: number | null;
  } | null;
  breakEvenFutureSalePrice: number | null;
  breakEvenUnavailableReason: string | null;
  latePaymentSensitivity: LateSensitivityScenario[];
  decisionSignal: 'sell_favored_by_liquidity' | 'hold_feasible' | 'requires_assumption' | 'currency_blocked';
}

function buildBalanceTimeline(params: {
  startCash: number;
  baseDate: string;
  events: Array<{
    dateJalali: string;
    daysFromBase: number;
    direction: 'inflow' | 'outflow';
    amount: number;
    label: string;
  }>;
}): {
  timeline: TimelinePoint[];
  earliestShortfall: ShortfallInfo | null;
  endingCashBalance: number;
} {
  const byDate = new Map<
    string,
    { days: number; inflows: number; outflows: number; labels: string[] }
  >();
  for (const ev of params.events) {
    if (!Number.isFinite(ev.amount) || ev.amount <= 0) continue;
    const key = ev.dateJalali;
    const cur = byDate.get(key) ?? {
      days: ev.daysFromBase,
      inflows: 0,
      outflows: 0,
      labels: [],
    };
    if (ev.direction === 'inflow') cur.inflows += ev.amount;
    else cur.outflows += ev.amount;
    if (cur.labels.length < 5) cur.labels.push(ev.label);
    byDate.set(key, cur);
  }

  const sortedDates = Array.from(byDate.entries()).sort(
    (a, b) => a[1].days - b[1].days
  );

  let balance = params.startCash;
  let earliestShortfall: ShortfallInfo | null = null;
  const timeline: TimelinePoint[] = [];

  for (const [dateJalali, bucket] of sortedDates) {
    const netChange = Math.round((bucket.inflows - bucket.outflows) * 100) / 100;
    balance = Math.round((balance + netChange) * 100) / 100;
    if (balance < 0 && !earliestShortfall) {
      earliestShortfall = {
        dateJalali,
        daysFromBase: bucket.days,
        amount: Math.round(Math.abs(balance)),
        trigger: bucket.labels.join('، '),
      };
    }
    timeline.push({
      dateJalali,
      daysFromBase: bucket.days,
      inflows: Math.round(bucket.inflows),
      outflows: Math.round(bucket.outflows),
      netChange: Math.round(netChange),
      endingBalance: Math.round(balance),
      labels: bucket.labels,
    });
  }

  return {
    timeline,
    earliestShortfall,
    endingCashBalance: Math.round(balance),
  };
}

/**
 * Deterministic backend sell-vs-hold comparison engine.
 * Never coerces missing required inputs to 0 silently.
 */
export function buildSellVsHoldComparison(
  input: SellVsHoldInput
): SellVsHoldResult {
  const baseDateParsed = parseJalaliDate(input.asOfDateJalali ?? '');
  const asOfDateJalali =
    baseDateParsed.valid && baseDateParsed.normalized
      ? baseDateParsed.normalized
      : getTodayJalali();

  const missingFields: string[] = [];
  const warnings: string[] = [];

  // Currency validation
  if (!input.currency || input.currency === 'تعیین‌نشده') {
    return {
      status: 'currency_mismatch',
      asOfDateJalali,
      comparisonDateJalali: null,
      currency: input.currency || 'تعیین‌نشده',
      missingFields: ['واحد پول پروژه / ملک'],
      warnings: [
        'واحد پول این پروژه/ملک «تعیین‌نشده» است. ابتدا واحد پول (تومان یا ریال) را مشخص کنید تا محاسبات بدون خطا انجام شود.',
      ],
      usableCashStart: null,
      sellNow: null,
      hold: null,
      breakEvenFutureSalePrice: null,
      breakEvenUnavailableReason: 'واحد پول پروژه تعیین نشده است.',
      latePaymentSensitivity: [],
      decisionSignal: 'currency_blocked',
    };
  }

  if (
    input.evidenceCurrency &&
    input.evidenceCurrency !== 'تعیین‌نشده' &&
    input.evidenceCurrency !== input.currency
  ) {
    return {
      status: 'currency_mismatch',
      asOfDateJalali,
      comparisonDateJalali: null,
      currency: input.currency,
      missingFields: [],
      warnings: [
        `عدم تطابق واحد پول: پروژه/ملک به «${input.currency}» است اما پیشنهاد خرید/شواهد بازار به «${input.evidenceCurrency}» ثبت شده‌اند. ترکیب ریال و تومان بدون تبدیل صریح مجاز نیست.`,
      ],
      usableCashStart: null,
      sellNow: null,
      hold: null,
      breakEvenFutureSalePrice: null,
      breakEvenUnavailableReason: 'عدم تطابق واحد پول بین ملک و پیشنهاد فروش.',
      latePaymentSensitivity: [],
      decisionSignal: 'currency_blocked',
    };
  }

  // Strictly track missing inputs (do NOT coerce null to 0!)
  if (input.availableCash === null || !Number.isFinite(input.availableCash)) {
    missingFields.push('موجودی نقدی در دسترس');
  }
  if (
    input.holdingHorizonMonths === null ||
    !Number.isFinite(input.holdingHorizonMonths) ||
    input.holdingHorizonMonths <= 0
  ) {
    missingFields.push('افق مقایسه / مدت نگهداری (ماه)');
  }
  if (
    input.sellingCostPercent === null ||
    !Number.isFinite(input.sellingCostPercent)
  ) {
    missingFields.push('درصد هزینه فروش (کمیسیون، مالیات و کارمزد)');
  }
  if (
    input.annualDiscountRatePercent === null ||
    !Number.isFinite(input.annualDiscountRatePercent)
  ) {
    missingFields.push('نرخ تنزیل سالانه (برای ارزش فعلی و قیمت سر‌به‌سر)');
  }
  if (input.offerGrossAmount === null || !Number.isFinite(input.offerGrossAmount) || input.offerGrossAmount <= 0) {
    missingFields.push('مبلغ پیشنهاد خرید نقدی/قراردادی فعلی');
  }
  if (input.monthlyRentIncome === null || !Number.isFinite(input.monthlyRentIncome)) {
    missingFields.push('درآمد اجاره ماهانه (در صورت نداشتن اجاره عدد ۰ وارد شود)');
  }
  if (input.monthlyHoldingCost === null || !Number.isFinite(input.monthlyHoldingCost)) {
    missingFields.push('هزینه نگهداری ماهانه (شارژ، مالیات، نگهبانی و...)');
  }

  const horizonMonths =
    input.holdingHorizonMonths !== null &&
    Number.isFinite(input.holdingHorizonMonths) &&
    input.holdingHorizonMonths > 0
      ? Math.round(input.holdingHorizonMonths)
      : null;

  const comparisonDateJalali = horizonMonths
    ? (addDaysToJalali(asOfDateJalali, horizonMonths * 30) ?? asOfDateJalali)
    : null;

  const usableCashStart =
    input.availableCash !== null && Number.isFinite(input.availableCash)
      ? Math.round(input.availableCash - Math.max(0, input.committedCashAmount ?? 0))
      : null;

  if (input.committedCashAmount === null) {
    warnings.push(
      'مبلغ نقدینگی متعهدشده/بلوکه‌شده وارد نشده است؛ فعلاً کل موجودی نقدی قابل مصرف فرض نشده مگر اینکه متعهدشده را تأیید کنید.'
    );
  }

  const hasDiscountRate =
    input.annualDiscountRatePercent !== null &&
    Number.isFinite(input.annualDiscountRatePercent);
  const discountRate = hasDiscountRate ? input.annualDiscountRatePercent! : 0;

  // Build sellNow block whenever gross offer & selling cost exist
  let sellNow: SellVsHoldResult['sellNow'] = null;
  if (
    input.offerGrossAmount !== null &&
    Number.isFinite(input.offerGrossAmount) &&
    input.offerGrossAmount > 0 &&
    input.sellingCostPercent !== null &&
    Number.isFinite(input.sellingCostPercent)
  ) {
    const grossOffer = Math.round(input.offerGrossAmount);
    const sellingCostPercent = Math.max(0, Math.min(50, input.sellingCostPercent));
    const sellingCosts = Math.round(grossOffer * (sellingCostPercent / 100));
    const netProceeds = Math.max(0, grossOffer - sellingCosts);

    const rawSteps =
      Array.isArray(input.offerPaymentSteps) && input.offerPaymentSteps.length > 0
        ? input.offerPaymentSteps
        : [
            {
              title: 'دریافت کامل ثمن معامله',
              amount: grossOffer,
              dueDateJalali: asOfDateJalali,
              confirmed: true,
            },
          ];

    const stepGrossTotal = rawSteps.reduce((s, st) => s + Math.max(0, st.amount), 0);
    const ratio = stepGrossTotal > 0 ? netProceeds / stepGrossTotal : 1;

    const paymentSchedule = rawSteps.map((st) => {
      const parsedDue = parseJalaliDate(st.dueDateJalali);
      const dueDate =
        parsedDue.valid && parsedDue.normalized ? parsedDue.normalized : asOfDateJalali;
      const days = Math.max(0, diffJalaliDays(asOfDateJalali, dueDate) ?? 0);
      return {
        title: st.title,
        grossAmount: Math.round(st.amount),
        netAmount: Math.round(st.amount * ratio),
        dueDateJalali: dueDate,
        daysFromBase: days,
        confirmed: Boolean(st.confirmed),
      };
    });

    const presentValueNetProceeds = hasDiscountRate
      ? Math.round(
          paymentSchedule.reduce(
            (sum, st) =>
              sum +
              discountAmountToPresentValue(
                st.netAmount,
                st.daysFromBase,
                discountRate
              ),
            0
          )
        )
      : null;

    sellNow = {
      grossOffer,
      sellingCostPercent,
      sellingCosts,
      netProceeds,
      presentValueNetProceeds,
      paymentSchedule,
    };
  }

  // Deduplicate obligations & expected receipts
  const deduped = deduplicateCashFlowEntries([
    ...(input.datedObligations ?? []),
    ...(input.datedExpectedReceipts ?? []),
  ]);
  warnings.push(...deduped.warnings);

  const horizonDays = horizonMonths ? horizonMonths * 30 : 0;

  let hold: SellVsHoldResult['hold'] = null;
  let breakEvenFutureSalePrice: number | null = null;
  let breakEvenUnavailableReason: string | null = null;
  const latePaymentSensitivity: LateSensitivityScenario[] = [];

  if (horizonMonths !== null && usableCashStart !== null) {
    const monthlyRent =
      input.monthlyRentIncome !== null && Number.isFinite(input.monthlyRentIncome)
        ? Math.max(0, input.monthlyRentIncome)
        : 0;
    const monthlyCost =
      input.monthlyHoldingCost !== null && Number.isFinite(input.monthlyHoldingCost)
        ? Math.max(0, input.monthlyHoldingCost)
        : 0;
    const remainingConstructionCost =
      input.remainingConstructionCost !== null &&
      Number.isFinite(input.remainingConstructionCost)
        ? Math.max(0, input.remainingConstructionCost)
        : 0;

    if (input.remainingConstructionCost === null) {
      warnings.push(
        'هزینه باقی‌مانده ساخت وارد نشده است؛ در صورت ناتمام بودن پروژه، این عدد باید مشخص شود.'
      );
    }

    const baseEvents: Array<{
      dateJalali: string;
      daysFromBase: number;
      direction: 'inflow' | 'outflow';
      amount: number;
      label: string;
    }> = [];

    for (let m = 1; m <= horizonMonths; m++) {
      const mDate = addDaysToJalali(asOfDateJalali, m * 30) ?? asOfDateJalali;
      if (monthlyRent > 0) {
        baseEvents.push({
          dateJalali: mDate,
          daysFromBase: m * 30,
          direction: 'inflow',
          amount: monthlyRent,
          label: `اجاره ماه ${m}`,
        });
      }
      if (monthlyCost > 0) {
        baseEvents.push({
          dateJalali: mDate,
          daysFromBase: m * 30,
          direction: 'outflow',
          amount: monthlyCost,
          label: `هزینه نگهداری ماه ${m}`,
        });
      }
    }

    if (remainingConstructionCost > 0) {
      const midDate =
        addDaysToJalali(asOfDateJalali, Math.max(30, Math.round(horizonDays / 2))) ??
        asOfDateJalali;
      baseEvents.push({
        dateJalali: midDate,
        daysFromBase: Math.max(30, Math.round(horizonDays / 2)),
        direction: 'outflow',
        amount: remainingConstructionCost,
        label: 'هزینه باقی‌مانده ساخت',
      });
    }

    let otherObligationsTotal = 0;
    let otherConfirmedReceiptsTotal = 0;
    let otherExpectedReceiptsTotal = 0;

    for (const entry of deduped.entries) {
      const parsed = parseJalaliDate(entry.dueDateJalali);
      const dueDate =
        parsed.valid && parsed.normalized ? parsed.normalized : asOfDateJalali;
      const days = Math.max(0, diffJalaliDays(asOfDateJalali, dueDate) ?? 0);
      if (days > horizonDays) continue;
      if (entry.direction === 'outflow') {
        otherObligationsTotal += entry.amount;
      } else if (entry.confirmed) {
        otherConfirmedReceiptsTotal += entry.amount;
      } else {
        otherExpectedReceiptsTotal += entry.amount;
      }
      baseEvents.push({
        dateJalali: dueDate,
        daysFromBase: days,
        direction: entry.direction,
        amount: entry.amount,
        label: entry.confirmed
          ? entry.description
          : `${entry.description} (مورد انتظار / غیراضمینی)`,
      });
    }

    const totalRentIncome = Math.round(monthlyRent * horizonMonths);
    const totalHoldingCost = Math.round(monthlyCost * horizonMonths);
    const netOperatingCashFlow = Math.round(
      totalRentIncome +
        otherConfirmedReceiptsTotal +
        otherExpectedReceiptsTotal -
        totalHoldingCost -
        remainingConstructionCost -
        otherObligationsTotal
    );

    const presentValueOperatingCashFlow = hasDiscountRate
      ? Math.round(
          baseEvents.reduce((sum, ev) => {
            const signed = ev.direction === 'inflow' ? ev.amount : -ev.amount;
            return (
              sum +
              discountAmountToPresentValue(signed, ev.daysFromBase, discountRate)
            );
          }, 0)
        )
      : null;

    const tlResult = buildBalanceTimeline({
      startCash: usableCashStart,
      baseDate: asOfDateJalali,
      events: baseEvents,
    });

    // Hypothetical appreciation scenario (strictly labeled user assumption)
    let hypotheticalFutureSalePrice: number | null = null;
    let hypotheticalFutureNetProceeds: number | null = null;
    let hypotheticalHoldTotalPV: number | null = null;
    if (
      sellNow &&
      typeof input.expectedAnnualAppreciationPercent === 'number' &&
      Number.isFinite(input.expectedAnnualAppreciationPercent)
    ) {
      const years = horizonDays / 365;
      hypotheticalFutureSalePrice = Math.round(
        sellNow.grossOffer *
          Math.pow(1 + input.expectedAnnualAppreciationPercent / 100, years)
      );
      hypotheticalFutureNetProceeds = Math.round(
        hypotheticalFutureSalePrice * (1 - sellNow.sellingCostPercent / 100)
      );
      if (hasDiscountRate && presentValueOperatingCashFlow !== null) {
        hypotheticalHoldTotalPV = Math.round(
          presentValueOperatingCashFlow +
            discountAmountToPresentValue(
              hypotheticalFutureNetProceeds,
              horizonDays,
              discountRate
            )
        );
      }
    }

    // Break-even future nominal sale price matching Sell Now PV on the same comparison date
    if (!hasDiscountRate) {
      breakEvenUnavailableReason =
        'برای محاسبه قیمت فروش سر‌به‌سر در آینده، نرخ تنزیل سالانه الزامی است.';
    } else if (!sellNow || sellNow.presentValueNetProceeds === null) {
      breakEvenUnavailableReason =
        'برای محاسبه قیمت فروش سر‌به‌سر، مبلغ پیشنهاد خرید و درصد هزینه فروش الزامی است.';
    } else if (presentValueOperatingCashFlow === null) {
      breakEvenUnavailableReason = 'اطلاعات جریان نقدی نگهداری کامل نیست.';
    } else {
      const neededFuturePV =
        sellNow.presentValueNetProceeds - presentValueOperatingCashFlow;
      const years = horizonDays / 365;
      const neededFutureNet =
        neededFuturePV * Math.pow(1 + discountRate / 100, years);
      const netFactor = 1 - sellNow.sellingCostPercent / 100;
      if (netFactor > 0) {
        breakEvenFutureSalePrice = Math.max(0, Math.round(neededFutureNet / netFactor));
      } else {
        breakEvenUnavailableReason = 'درصد هزینه فروش نامعتبر است.';
      }
    }

    // Late-payment sensitivity for uncertain/expected receipts
    const receiptDelay =
      typeof input.lateReceiptDelayDays === 'number' &&
      input.lateReceiptDelayDays > 0
        ? Math.round(input.lateReceiptDelayDays)
        : 60;
    const delayedEvents = baseEvents.map((ev) => {
      if (ev.direction === 'inflow' && ev.label.includes('مورد انتظار')) {
        const nextDays = ev.daysFromBase + receiptDelay;
        return {
          ...ev,
          daysFromBase: nextDays,
          dateJalali: addDaysToJalali(asOfDateJalali, nextDays) ?? ev.dateJalali,
        };
      }
      return ev;
    });
    const delayedTimeline = buildBalanceTimeline({
      startCash: usableCashStart,
      baseDate: asOfDateJalali,
      events: delayedEvents,
    });
    const delayedPV = hasDiscountRate
      ? Math.round(
          delayedEvents.reduce((sum, ev) => {
            const signed = ev.direction === 'inflow' ? ev.amount : -ev.amount;
            return (
              sum +
              discountAmountToPresentValue(signed, ev.daysFromBase, discountRate)
            );
          }, 0)
        )
      : 0;
    latePaymentSensitivity.push({
      label: `تأخیر ${receiptDelay} روزه در دریافت‌های مورد انتظار/تأییدنشده`,
      delayDays: receiptDelay,
      affectedType: 'expected_receipts',
      earliestShortfall: delayedTimeline.earliestShortfall,
      presentValueImpact:
        hasDiscountRate && presentValueOperatingCashFlow !== null
          ? delayedPV - presentValueOperatingCashFlow
          : 0,
      endingCashBalance: delayedTimeline.endingCashBalance,
    });

    // Late-payment sensitivity for buyer installments in sell-now scenario
    if (sellNow) {
      const delays =
        Array.isArray(input.buyerDelayScenariosDays) &&
        input.buyerDelayScenariosDays.length > 0
          ? input.buyerDelayScenariosDays
          : [30, 90];
      for (const d of delays) {
        if (!Number.isFinite(d) || d <= 0) continue;
        const delayDays = Math.round(d);
        const buyerEvents = sellNow.paymentSchedule.map((st) => {
          const nextDays = st.daysFromBase + delayDays;
          return {
            dateJalali: addDaysToJalali(asOfDateJalali, nextDays) ?? st.dueDateJalali,
            daysFromBase: nextDays,
            direction: 'inflow' as const,
            amount: st.netAmount,
            label: `قسط خریدار: ${st.title} (+${delayDays} روز)`,
          };
        });
        const obligationOnly = baseEvents.filter((e) => e.direction === 'outflow');
        const buyerTl = buildBalanceTimeline({
          startCash: usableCashStart,
          baseDate: asOfDateJalali,
          events: [...buyerEvents, ...obligationOnly],
        });
        const delayedSellPV = hasDiscountRate
          ? Math.round(
              buyerEvents.reduce(
                (s, ev) =>
                  s +
                  discountAmountToPresentValue(
                    ev.amount,
                    ev.daysFromBase,
                    discountRate
                  ),
                0
              )
            )
          : 0;
        latePaymentSensitivity.push({
          label: `تأخیر ${delayDays} روزه در پرداخت اقساط خریدار`,
          delayDays,
          affectedType: 'buyer_payments',
          earliestShortfall: buyerTl.earliestShortfall,
          presentValueImpact:
            hasDiscountRate && sellNow.presentValueNetProceeds !== null
              ? delayedSellPV - sellNow.presentValueNetProceeds
              : 0,
          endingCashBalance: buyerTl.endingCashBalance,
        });
      }
    }

    hold = {
      horizonMonths,
      totalRentIncome,
      totalHoldingCost,
      remainingConstructionCost,
      otherObligationsTotal: Math.round(otherObligationsTotal),
      otherConfirmedReceiptsTotal: Math.round(otherConfirmedReceiptsTotal),
      otherExpectedReceiptsTotal: Math.round(otherExpectedReceiptsTotal),
      netOperatingCashFlow,
      presentValueOperatingCashFlow,
      endingCashBalance: tlResult.endingCashBalance,
      timeline: tlResult.timeline,
      earliestShortfall: tlResult.earliestShortfall,
      hypotheticalFutureSalePrice,
      hypotheticalFutureNetProceeds,
      hypotheticalHoldTotalPV,
    };
  }

  const status: SellVsHoldResult['status'] =
    missingFields.length > 0 ? 'missing_inputs' : 'complete';

  const decisionSignal: SellVsHoldResult['decisionSignal'] =
    status !== 'complete'
      ? 'requires_assumption'
      : hold?.earliestShortfall
        ? 'sell_favored_by_liquidity'
        : 'hold_feasible';

  return {
    status,
    asOfDateJalali,
    comparisonDateJalali,
    currency: input.currency,
    missingFields,
    warnings,
    usableCashStart,
    sellNow,
    hold,
    breakEvenFutureSalePrice,
    breakEvenUnavailableReason,
    latePaymentSensitivity,
    decisionSignal,
  };
}

/**
 * Strips PII, phones, national IDs, addresses, birthdays, and banking identifiers
 * before sending property/project context to an LLM.
 */
const FORBIDDEN_AI_KEYS = new Set([
  'phone',
  'buyerPhone',
  'nationalId',
  'address',
  'birthdayJalali',
  'cardNumber',
  'sheba',
  'accountNumber',
  'password',
  'passwordHash',
  'gapgptApiKey',
]);

export function sanitizePropertyForAi<T>(value: T): T {
  if (value === null || value === undefined) return value;
  if (Array.isArray(value)) {
    return value.map((item) => sanitizePropertyForAi(item)) as unknown as T;
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (FORBIDDEN_AI_KEYS.has(k)) continue;
      out[k] = sanitizePropertyForAi(v);
    }
    return out as T;
  }
  return value;
}

function parseOptionalFiniteNumber(
  raw: unknown,
  min: number,
  max: number
): { valid: boolean; value: number | null } {
  if (raw === undefined || raw === null || raw === '') {
    return { valid: true, value: null };
  }
  const num =
    typeof raw === 'number'
      ? raw
      : Number(normalizeDigits(String(raw)).replace(/,/g, '').trim());
  if (!Number.isFinite(num) || num < min || num > max) {
    return { valid: false, value: null };
  }
  return { valid: true, value: num };
}

export function validateCurrency(raw: unknown): ProjectCurrency | null {
  if (raw === 'تومان' || raw === 'ریال' || raw === 'تعیین‌نشده') return raw;
  return null;
}

export function validateDecisionProfilePatch(raw: Record<string, unknown>): {
  valid: boolean;
  data?: Partial<
    Omit<
      PropertyDecisionProfile,
      'id' | 'builderId' | 'targetType' | 'targetId' | 'updatedBy' | 'createdAt' | 'updatedAt'
    >
  >;
  error?: string;
} {
  const data: Record<string, unknown> = {};

  if ('currency' in raw) {
    const cur = validateCurrency(raw.currency);
    if (!cur) return { valid: false, error: 'واحد پول انتخاب‌شده معتبر نیست.' };
    data.currency = cur;
  }

  const numberSpecs: Array<[string, number, number, string]> = [
    ['ownershipSharePercent', 0, 100, 'درصد مالکیت'],
    ['monthlyRentIncome', 0, 1e15, 'درآمد اجاره ماهانه'],
    ['monthlyHoldingCost', 0, 1e15, 'هزینه نگهداری ماهانه'],
    ['remainingConstructionCost', 0, 1e16, 'هزینه باقی‌مانده ساخت'],
    ['committedCashAmount', 0, 1e16, 'نقدینگی متعهدشده'],
    ['annualDiscountRatePercent', 0, 500, 'نرخ تنزیل سالانه'],
    ['sellingCostPercent', 0, 50, 'درصد هزینه فروش'],
    ['holdingHorizonMonths', 1, 240, 'افق نگهداری (ماه)'],
    ['expectedAnnualAppreciationPercent', -90, 500, 'نرخ رشد سالانه فرضی'],
    ['currentEstimatedValue', 0, 1e17, 'ارزش برآوردی فعلی'],
  ];

  for (const [key, min, max, label] of numberSpecs) {
    if (!(key in raw)) continue;
    const check = parseOptionalFiniteNumber(raw[key], min, max);
    if (!check.valid) {
      return { valid: false, error: `مقدار «${label}» نامعتبر است.` };
    }
    data[key] = check.value;
  }

  if ('alternativeOpportunity' in raw) {
    if (raw.alternativeOpportunity === null) {
      data.alternativeOpportunity = null;
    } else if (
      typeof raw.alternativeOpportunity === 'object' &&
      !Array.isArray(raw.alternativeOpportunity)
    ) {
      const opp = raw.alternativeOpportunity as Record<string, unknown>;
      const cap = parseOptionalFiniteNumber(opp.capitalRequired, 0, 1e17);
      const ret = parseOptionalFiniteNumber(
        opp.expectedAnnualReturnPercent,
        -99,
        500
      );
      const liq = parseOptionalFiniteNumber(opp.liquidityMonths, 0, 240);
      if (!cap.valid || !ret.valid || !liq.valid) {
        return { valid: false, error: 'اعداد فرصت سرمایه‌گذاری جایگزین نامعتبر است.' };
      }
      const nextOpp: AlternativeOpportunityInput = {
        title: typeof opp.title === 'string' ? opp.title.trim().slice(0, 160) : '',
        capitalRequired: cap.value,
        expectedAnnualReturnPercent: ret.value,
        liquidityMonths: liq.value,
        notes: typeof opp.notes === 'string' ? opp.notes.trim().slice(0, 600) : '',
      };
      data.alternativeOpportunity = nextOpp.title ? nextOpp : null;
    } else {
      return { valid: false, error: 'ساختار فرصت جایگزین نامعتبر است.' };
    }
  }

  if ('notes' in raw) {
    data.notes = typeof raw.notes === 'string' ? raw.notes.trim().slice(0, 1000) : '';
  }

  return { valid: true, data };
}

export function validateMarketEvidenceInput(raw: Record<string, unknown>): {
  valid: boolean;
  data?: Omit<
    PropertyMarketEvidence,
    'id' | 'builderId' | 'targetType' | 'targetId' | 'createdAt' | 'updatedAt'
  >;
  error?: string;
} {
  const kindRaw = raw.kind;
  if (
    kindRaw !== 'asking_listing' &&
    kindRaw !== 'actual_transaction' &&
    kindRaw !== 'formal_offer'
  ) {
    return { valid: false, error: 'نوع شاهد بازار نامعتبر است.' };
  }
  const kind = kindRaw as MarketEvidenceKind;

  const title = typeof raw.title === 'string' ? raw.title.trim().slice(0, 160) : '';
  if (title.length < 2) {
    return { valid: false, error: 'عنوان شاهد بازار یا پیشنهاد خرید الزامی است.' };
  }

  const currency = validateCurrency(raw.currency) ?? 'تعیین‌نشده';
  const priceTotal = parseOptionalFiniteNumber(raw.priceTotal, 0, 1e17);
  const pricePerSqm = parseOptionalFiniteNumber(raw.pricePerSqm, 0, 1e15);
  const areaSqm = parseOptionalFiniteNumber(raw.areaSqm, 0, 1e7);
  const floorNumber = parseOptionalFiniteNumber(raw.floorNumber, -5, 200);
  if (!priceTotal.valid || !pricePerSqm.valid || !areaSqm.valid || !floorNumber.valid) {
    return { valid: false, error: 'اعداد قیمت، متراژ یا طبقه نامعتبر است.' };
  }

  let evidenceDateJalali = '';
  if (typeof raw.evidenceDateJalali === 'string' && raw.evidenceDateJalali.trim()) {
    const parsed = parseJalaliDate(raw.evidenceDateJalali.trim());
    if (!parsed.valid || !parsed.normalized) {
      return {
        valid: false,
        error: parsed.error ?? 'تاریخ شاهد بازار باید در قالب YYYY/MM/DD شمسی باشد.',
      };
    }
    evidenceDateJalali = parsed.normalized;
  }

  const confidence: MarketEvidenceConfidence =
    raw.confidence === 'high' || raw.confidence === 'low' ? raw.confidence : 'medium';

  const paymentSteps: MarketEvidencePaymentStep[] = [];
  if (Array.isArray(raw.paymentSteps)) {
    for (const step of raw.paymentSteps.slice(0, 24)) {
      if (!step || typeof step !== 'object' || Array.isArray(step)) continue;
      const s = step as Record<string, unknown>;
      const amt = parseOptionalFiniteNumber(s.amount, 0, 1e17);
      if (!amt.valid || amt.value === null || amt.value <= 0) continue;
      let due = '';
      if (typeof s.dueDateJalali === 'string' && s.dueDateJalali.trim()) {
        const pd = parseJalaliDate(s.dueDateJalali.trim());
        due = pd.valid && pd.normalized ? pd.normalized : '';
      }
      paymentSteps.push({
        title: typeof s.title === 'string' && s.title.trim() ? s.title.trim().slice(0, 100) : 'قسط',
        amount: amt.value,
        dueDateJalali: due,
        confirmed: Boolean(s.confirmed),
      });
    }
  }

  return {
    valid: true,
    data: {
      kind,
      title,
      priceTotal: priceTotal.value,
      pricePerSqm: pricePerSqm.value,
      areaSqm: areaSqm.value,
      floorNumber: floorNumber.value,
      locationText:
        typeof raw.locationText === 'string' ? raw.locationText.trim().slice(0, 180) : '',
      currency,
      evidenceDateJalali,
      paymentTerms:
        typeof raw.paymentTerms === 'string' ? raw.paymentTerms.trim().slice(0, 400) : '',
      paymentSteps,
      sourceName:
        typeof raw.sourceName === 'string' ? raw.sourceName.trim().slice(0, 140) : '',
      confidence,
      notes: typeof raw.notes === 'string' ? raw.notes.trim().slice(0, 600) : '',
    },
  };
}
