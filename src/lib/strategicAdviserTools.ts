import { getStrategySettings } from '../db/strategicAdviserRepo';
import { BankAccountModel } from '../models/BankAccount';
import { BuilderModel } from '../models/Builder';
import { DailyReportModel } from '../models/DailyReport';
import { ExpenseModel } from '../models/Expense';
import { PricingVersionModel } from '../models/PricingVersion';
import { ProjectMaterialRequirementModel } from '../models/ProjectMaterialRequirement';
import { ProjectModel } from '../models/Project';
import { ProjectSaleUnitModel } from '../models/ProjectSaleUnit';
import { ProjectShareOrderModel } from '../models/ProjectShareOrder';
import { ProjectWaitlistEntryModel } from '../models/ProjectWaitlistEntry';
import { ProjectWorkflowModel } from '../models/ProjectWorkflow';
import { PropertyAssetModel } from '../models/PropertyAsset';
import { TreasuryCheckModel } from '../models/TreasuryCheck';
import { TreasuryInvoiceModel } from '../models/TreasuryInvoice';
import { TreasuryTransactionModel } from '../models/TreasuryTransaction';
import { WarehouseMaterialModel } from '../models/WarehouseMaterial';
import type {
  AdviserStrategySettings,
  DecisionChatPendingUpdate,
  DecisionChatToolCitation,
  DecisionTargetType,
  ProjectCurrency,
} from '../types/app';
import { addDaysToJalali, getTodayJalali } from '../utils/jalali';
import { computeLatestVersionCostBasis } from '../utils/projectSales';
import type { CashFlowEntryInput } from '../utils/propertyDecision';
import {
  buildInflationHedgePlan,
  computePortfolioCashTimeline,
  computeSalesVelocityAnalytics,
  rankWarehouseShortagesForHedging,
  validateStrategySettingsPatch,
  type InflationHedgePlanResult,
  type PortfolioCashTimelineResult,
  type RankedWarehouseShortage,
  type SalesVelocityAnalyticsResult,
} from '../utils/strategicAdviser';
import { computeMaterialAvailability } from '../utils/warehousing';
import { connectToDatabase } from './mongodb';
import type { VerifiedAuthContext } from './serverAuth';

export interface AdviserToolDefinition {
  type: 'function';
  name: string;
  description: string;
  parameters: {
    type: 'object';
    properties: Record<string, unknown>;
    required?: string[];
  };
}

export const ADVISER_TOOL_DECLARATIONS: AdviserToolDefinition[] = [
  {
    type: 'function',
    name: 'getPortfolioLiquiditySnapshot',
    description:
      'دریافت وضعیت قطعی نقدینگی کل مجموعه (یا پروژه انتخاب‌شده): موجودی حساب‌های بانکی، ذخیره احتیاطی، چک‌ها و فاکتورهای سررسیددار، دریافتی‌های فروش، برآورد باقی‌مانده ساخت، کسری/مازاد افق زمانی و تاریخ اولین کسری بدون شمارش مضاعف.',
    parameters: {
      type: 'object',
      properties: {
        horizonMonths: {
          type: 'number',
          description: 'اختیاری: افق زمانی بررسی به ماه (۱ تا ۶۰).',
        },
      },
    },
  },
  {
    type: 'function',
    name: 'getSalesVelocityAndTiming',
    description:
      'دریافت آمار واقعی سرعت فروش در بازه‌های ماهانه، سهم در برابر واحد، نسبت وصول نقدی، تقاضای لیست انتظار، موجودی فروش‌نرفته و وضعیت اتصال الگوی فصلی (هرگز حدس فصلی نمی‌زند).',
    parameters: {
      type: 'object',
      properties: {},
    },
  },
  {
    type: 'function',
    name: 'getWarehouseShortagesAndProcessLinks',
    description:
      'دریافت فهرست رتبه‌بندی‌شده مصالح کمبود/تخصیص‌نیافته در انبارداری پروژه‌های در دست ساخت، مرتبط با مراحل پیشرفت و هشدارهای موعد نیاز (اولویت اول تبدیل نقدینگی مازاد در برابر تورم).',
    parameters: {
      type: 'object',
      properties: {},
    },
  },
  {
    type: 'function',
    name: 'getOperationalSignalsAndAssets',
    description:
      'دریافت سیگنال‌های عملیاتی از نقشه فرایند ساخت (مراحل در جریان یا تأخیردار)، خلاصه گزارش‌های روزانه اخیر و فهرست دارایی‌های خزانه املاک (فقط در صورت باز بودن قفل خزانه).',
    parameters: {
      type: 'object',
      properties: {},
    },
  },
  {
    type: 'function',
    name: 'evaluateCashAllocationPlan',
    description:
      'ارزیابی قطعی میزان نقدینگی مازاد قابل تبدیل به دارایی (بر اساس ذخیره احتیاطی و سقف نقد راکد)، برآورد افت قدرت خرید ناشی از تورم روی نقد راکد، و اولویت‌بندی تبدیل مازاد: ۱) مصالح انبارداری، ۲) زمین و دارایی‌های واقعی.',
    parameters: {
      type: 'object',
      properties: {
        horizonMonths: {
          type: 'number',
          description: 'اختیاری: افق زمانی بررسی به ماه.',
        },
        annualInflationAssumptionPercent: {
          type: 'number',
          description: 'اختیاری: فرض درصد تورم سالانه برای برآورد افت قدرت خرید نقد راکد.',
        },
      },
    },
  },
  {
    type: 'function',
    name: 'proposeStrategySettingsUpdate',
    description:
      'پیشنهاد به‌روزرسانی تنظیمات راهبردی نقدینگی و تورم (ذخیره احتیاطی، سقف نقد راکد، افق برنامه‌ریزی یا درصد تورم). تغییری در دیتابیس ایجاد نمی‌کند و کارت تأیید برای کاربر نمایش می‌دهد.',
    parameters: {
      type: 'object',
      properties: {
        summary: { type: 'string', description: 'خلاصه فارسی تغییرات پیشنهادی.' },
        planningHorizonMonths: { type: 'number' },
        cashSafetyBufferAmount: { type: 'number' },
        maxIdleCashAmount: { type: 'number' },
        annualInflationAssumptionPercent: { type: 'number' },
        currency: { type: 'string', enum: ['تومان', 'ریال', 'تعیین‌نشده'] },
        hedgingNotes: { type: 'string' },
      },
      required: ['summary'],
    },
  },
];

export interface SectionCoverageItem {
  id: string;
  label: string;
  status: 'connected' | 'locked' | 'future' | 'empty';
  detail: string;
}

export interface StrategicPortfolioBundle {
  asOfDateJalali: string;
  scopeType: DecisionTargetType;
  scopeId: number;
  scopeTitle: string;
  settings: AdviserStrategySettings;
  currency: ProjectCurrency;
  mixedCurrenciesWarning: boolean;
  projectsCount: number;
  ongoingProjectsCount: number;
  projectsSummary: Array<{
    id: number;
    name: string;
    status: string;
    currency: ProjectCurrency;
    recordedExpenses: number;
    latestEstimate: number | null;
    remainingEstimate: number | null;
  }>;
  liquidity: PortfolioCashTimelineResult;
  sales: SalesVelocityAnalyticsResult;
  rankedShortages: RankedWarehouseShortage[];
  hedgePlan: InflationHedgePlanResult;
  processHealth: {
    workflowsCount: number;
    inProgressSteps: number;
    delayedSteps: number;
    completedSteps: number;
    pendingSteps: number;
    delayedTitles: string[];
  };
  recentReports: {
    last14DaysCount: number;
    highlights: Array<{
      dateJalali: string;
      projectName: string;
      summary: string;
    }>;
  };
  vaultAssets: {
    unlocked: boolean;
    assetsCount: number;
    totalEstimatedValue: number;
    byType: Record<string, { count: number; totalValue: number }>;
  };
  sectionCoverage: SectionCoverageItem[];
}

export async function loadStrategicPortfolioBundle(params: {
  builderId: number;
  targetType: DecisionTargetType;
  targetId: number;
  vaultUnlocked: boolean;
  horizonOverrideMonths?: number;
  inflationOverridePercent?: number;
}): Promise<StrategicPortfolioBundle> {
  await connectToDatabase();
  const todayJalali = getTodayJalali();
  const since14Days = addDaysToJalali(todayJalali, -14) ?? todayJalali;

  const isProjectFocus = params.targetType === 'project' && params.targetId > 0;

  const [
    settings,
    projects,
    builder,
    bankAccounts,
    checks,
    invoices,
    transactions,
    pricingVersions,
    expenses,
    saleUnits,
    saleOrders,
    waitlistEntries,
    warehouseStock,
    warehouseReqs,
    workflows,
    dailyReports,
    vaultAssetDocs,
  ] = await Promise.all([
    getStrategySettings(params.builderId),
    ProjectModel.find({
      userId: params.builderId,
      ...(isProjectFocus ? { id: params.targetId } : {}),
    })
      .select({
        id: 1,
        name: 1,
        status: 1,
        currency: 1,
        floors: 1,
        units: 1,
        areaSqm: 1,
        usefulAreaSqm: 1,
      })
      .lean(),
    BuilderModel.findOne({ id: params.builderId })
      .select({ cashBalance: 1 })
      .lean(),
    BankAccountModel.find({ userId: params.builderId })
      .select({ id: 1, title: 1, bankName: 1, balance: 1 })
      .lean(),
    TreasuryCheckModel.find({
      userId: params.builderId,
      ...(isProjectFocus ? { projectId: params.targetId } : {}),
    }).lean(),
    TreasuryInvoiceModel.find({
      userId: params.builderId,
      ...(isProjectFocus ? { projectId: params.targetId } : {}),
    }).lean(),
    TreasuryTransactionModel.find({
      userId: params.builderId,
      ...(isProjectFocus ? { projectId: params.targetId } : {}),
    })
      .select({
        id: 1,
        orderId: 1,
        stepId: 1,
        direction: 1,
        amount: 1,
        projectId: 1,
        dateJalali: 1,
        description: 1,
      })
      .lean(),
    PricingVersionModel.find(
      isProjectFocus ? { projectId: params.targetId } : {}
    )
      .select('-itemsSnapshot')
      .lean(),
    ExpenseModel.find(isProjectFocus ? { projectId: params.targetId } : {})
      .select({ projectId: 1, baseAmount: 1 })
      .lean(),
    ProjectSaleUnitModel.find({
      builderId: params.builderId,
      ...(isProjectFocus ? { projectId: params.targetId } : {}),
    })
      .select({ id: 1, projectId: 1, status: 1 })
      .lean(),
    ProjectShareOrderModel.find({
      builderId: params.builderId,
      ...(isProjectFocus ? { projectId: params.targetId } : {}),
    })
      .select({
        id: 1,
        projectId: 1,
        saleType: 1,
        sharesCount: 1,
        totalAmount: 1,
        paidAmount: 1,
        status: 1,
        saleDateJalali: 1,
        treasurySyncedAmount: 1,
        paymentSteps: 1,
      })
      .lean(),
    ProjectWaitlistEntryModel.find({
      builderId: params.builderId,
      ...(isProjectFocus ? { projectId: params.targetId } : {}),
    })
      .select({
        id: 1,
        projectId: 1,
        interestType: 1,
        requestedShares: 1,
        maxBudget: 1,
        status: 1,
      })
      .lean(),
    WarehouseMaterialModel.find({ builderId: params.builderId }).lean(),
    ProjectMaterialRequirementModel.find({
      builderId: params.builderId,
      ...(isProjectFocus ? { projectId: params.targetId } : {}),
    }).lean(),
    ProjectWorkflowModel.find({
      builderId: params.builderId,
      ...(isProjectFocus ? { projectId: params.targetId } : {}),
    })
      .select({ projectId: 1, activities: 1 })
      .lean(),
    DailyReportModel.find({
      builderId: params.builderId,
      reportDateJalali: { $gte: since14Days },
      ...(isProjectFocus ? { projectId: params.targetId } : {}),
    })
      .sort({ reportDateJalali: -1, id: -1 })
      .limit(12)
      .select({ reportDateJalali: 1, projectName: 1, title: 1, summary: 1, notes: 1 })
      .lean(),
    params.vaultUnlocked
      ? PropertyAssetModel.find({ builderId: params.builderId })
          .select({ id: 1, type: 1, title: 1, estimatedTotalValue: 1 })
          .lean()
      : Promise.resolve([]),
  ]);

  const projectIdsSet = new Set(projects.map((p) => p.id));
  const projectCurrencies = new Set(
    projects
      .map((p) => p.currency as ProjectCurrency)
      .filter((c) => c === 'تومان' || c === 'ریال')
  );
  const mixedCurrenciesWarning = projectCurrencies.size > 1;
  const currency: ProjectCurrency =
    isProjectFocus && projects[0]?.currency
      ? (projects[0].currency as ProjectCurrency)
      : settings.currency !== 'تعیین‌نشده'
        ? settings.currency
        : projectCurrencies.size === 1
          ? Array.from(projectCurrencies)[0]
          : 'تومان';

  const horizonMonths =
    typeof params.horizonOverrideMonths === 'number' &&
    Number.isFinite(params.horizonOverrideMonths)
      ? Math.max(1, Math.min(60, Math.round(params.horizonOverrideMonths)))
      : settings.planningHorizonMonths;

  const inflationPercent =
    typeof params.inflationOverridePercent === 'number' &&
    Number.isFinite(params.inflationOverridePercent)
      ? Math.max(0, Math.min(300, params.inflationOverridePercent))
      : settings.annualInflationAssumptionPercent;

  // Expenses & pricing versions scoped strictly to this builder's projects
  const expensesByProject = new Map<number, number>();
  for (const e of expenses) {
    if (!projectIdsSet.has(e.projectId)) continue;
    const prev = expensesByProject.get(e.projectId) ?? 0;
    expensesByProject.set(
      e.projectId,
      prev + (typeof e.baseAmount === 'number' ? e.baseAmount : 0)
    );
  }

  const latestVersionByProject = new Map<number, (typeof pricingVersions)[number]>();
  for (const v of pricingVersions) {
    if (!projectIdsSet.has(v.projectId)) continue;
    const prev = latestVersionByProject.get(v.projectId);
    if (
      !prev ||
      (v.versionDateJalali ?? '') > (prev.versionDateJalali ?? '') ||
      ((v.versionDateJalali ?? '') === (prev.versionDateJalali ?? '') &&
        v.id > prev.id)
    ) {
      latestVersionByProject.set(v.projectId, v);
    }
  }

  let remainingConstructionEstimate = 0;
  const projectsSummary = projects.map((p) => {
    const recExp = Math.round(expensesByProject.get(p.id) ?? 0);
    const ver = latestVersionByProject.get(p.id);
    const estCost = ver
      ? computeLatestVersionCostBasis(
          {
            floors: p.floors,
            units: p.units,
            areaSqm: p.areaSqm ?? 0,
            usefulAreaSqm: p.usefulAreaSqm ?? 0,
          },
          ver as never
        ).totalCostWithLandAndTax
      : null;
    const remaining =
      estCost !== null && p.status === 'در حال ساخت'
        ? Math.max(0, Math.round(estCost - recExp))
        : null;
    if (remaining !== null) remainingConstructionEstimate += remaining;
    return {
      id: p.id,
      name: p.name,
      status: p.status,
      currency: (p.currency as ProjectCurrency) ?? 'تعیین‌نشده',
      recordedExpenses: recExp,
      latestEstimate: estCost !== null ? Math.round(estCost) : null,
      remainingEstimate: remaining,
    };
  });

  // Available liquid cash across bank accounts (or builder fallback)
  const liquidCashTotal =
    bankAccounts.length > 0
      ? Math.round(
          bankAccounts.reduce(
            (s, a) => s + (Number.isFinite(a.balance) ? a.balance : 0),
            0
          )
        )
      : typeof builder?.cashBalance === 'number' &&
          Number.isFinite(builder.cashBalance)
        ? Math.round(builder.cashBalance)
        : 0;

  // Build raw cash flow entries for deduplication
  const rawEntries: CashFlowEntryInput[] = [];
  for (const chk of checks) {
    if (chk.status !== 'pending') continue;
    rawEntries.push({
      id: `check:${chk.id}`,
      source: 'treasury_check',
      direction: chk.direction === 'received' ? 'inflow' : 'outflow',
      amount: chk.amount,
      dueDateJalali: chk.dueDateJalali,
      confirmed: chk.direction === 'issued',
      description: `چک ${chk.direction === 'issued' ? 'صادره' : 'دریافتی'} #${chk.checkNumber}${chk.projectName ? ` (${chk.projectName})` : ''}`,
      linkedCheckId: chk.id,
      projectId: chk.projectId ?? null,
      currency,
    });
  }
  for (const inv of invoices) {
    const paidSum = (inv.payments ?? []).reduce((s, p) => s + (p.amount || 0), 0);
    const remaining = Math.max(0, Math.round((inv.totalAmount || 0) - paidSum));
    if (remaining <= 0) continue;
    rawEntries.push({
      id: `invoice:${inv.id}`,
      source: 'treasury_invoice',
      direction: 'outflow',
      amount: remaining,
      dueDateJalali: inv.dueDateJalali,
      confirmed: true,
      description: `مانده فاکتور «${inv.title}»`,
      projectId: inv.projectId ?? null,
      currency,
    });
  }
  for (const tx of transactions) {
    if (tx.direction !== 'inflow') continue;
    rawEntries.push({
      id: `tx:${tx.id}`,
      source: 'treasury_transaction',
      direction: 'inflow',
      amount: tx.amount,
      dueDateJalali: tx.dateJalali,
      confirmed: true,
      description: tx.description,
      linkedTransactionId: tx.id,
      projectId: tx.projectId ?? null,
      currency,
    });
  }
  for (const ord of saleOrders) {
    if (ord.status !== 'active') continue;
    const steps = Array.isArray(ord.paymentSteps) ? ord.paymentSteps : [];
    if (steps.length > 0) {
      for (const st of steps) {
        if (st.status === 'paid') continue;
        const rem = Math.max(0, (st.amount || 0) - (st.paidAmount || 0));
        if (rem <= 0) continue;
        rawEntries.push({
          id: `order:${ord.id}:step:${st.id}`,
          source: 'project_sale_step',
          direction: 'inflow',
          amount: rem,
          dueDateJalali: st.dueDateJalali || ord.saleDateJalali,
          confirmed: false,
          description: `قسط ${st.stepNumber} قرارداد فروش #${ord.id} (${st.title})`,
          projectId: ord.projectId,
          currency,
        });
      }
    } else {
      const rem = Math.max(0, (ord.totalAmount || 0) - (ord.paidAmount || 0));
      if (rem > 0) {
        rawEntries.push({
          id: `order:${ord.id}`,
          source: 'project_sale_order',
          direction: 'inflow',
          amount: rem,
          dueDateJalali: ord.saleDateJalali,
          confirmed: false,
          description: `مانده قرارداد فروش #${ord.id}`,
          treasurySyncedAmount: ord.treasurySyncedAmount ?? 0,
          projectId: ord.projectId,
          currency,
        });
      }
    }
  }

  const liquidity = computePortfolioCashTimeline({
    asOfDateJalali: todayJalali,
    availableCash: liquidCashTotal,
    safetyBufferAmount: settings.cashSafetyBufferAmount,
    horizonMonths,
    rawEntries,
    remainingConstructionEstimate,
  });

  // Sales velocity analytics (no fake seasonal guesses!)
  const sales = computeSalesVelocityAnalytics({
    asOfDateJalali: todayJalali,
    orders: saleOrders.map((o) => ({
      id: o.id,
      projectId: o.projectId,
      saleType: o.saleType,
      sharesCount: o.sharesCount,
      totalAmount: o.totalAmount,
      paidAmount: o.paidAmount,
      saleDateJalali: o.saleDateJalali,
      status: o.status,
    })),
    waitlist: waitlistEntries.map((w) => ({
      id: w.id,
      projectId: w.projectId,
      interestType: w.interestType,
      requestedShares: w.requestedShares,
      maxBudget: w.maxBudget,
      status: w.status,
    })),
    units: saleUnits.map((u) => ({ status: u.status })),
  });

  // Warehousing free-stock & ranked shortage priorities
  const stockAvailability = new Map<number, number>();
  for (const s of warehouseStock) {
    const avail = computeMaterialAvailability(s, warehouseReqs);
    stockAvailability.set(s.id, avail.availableQuantity);
  }
  const rankedShortages = rankWarehouseShortagesForHedging(
    warehouseReqs.map((r) => ({
      id: r.id,
      projectId: r.projectId,
      projectName: r.projectName,
      materialId: r.materialId,
      materialName: r.materialName,
      category: r.category,
      unit: r.unit,
      requiredQuantity: r.requiredQuantity,
      allocatedQuantity: r.allocatedQuantity,
      status: r.status,
      processStepKey: r.processStepKey,
      processStepTitle: r.processStepTitle,
      neededByDateJalali: r.neededByDateJalali,
      alarmLeadDays: r.alarmLeadDays,
      freeStockAvailable:
        r.materialId !== null ? stockAvailability.get(r.materialId) ?? 0 : 0,
    })),
    todayJalali
  );

  // Inflation hedge plan (Priority 1: Warehouse materials -> Priority 2: Land/assets)
  const hedgePlan = buildInflationHedgePlan({
    availableCash: liquidCashTotal,
    safetyBufferAmount: settings.cashSafetyBufferAmount,
    maxIdleCashAmount: settings.maxIdleCashAmount,
    horizonMonths,
    annualInflationAssumptionPercent: inflationPercent,
    rankedShortages,
  });

  // Build process health summary
  let inProgressSteps = 0;
  let delayedSteps = 0;
  let completedSteps = 0;
  let pendingSteps = 0;
  const delayedTitles: string[] = [];

  for (const wf of workflows) {
    const acts = Array.isArray(wf.activities) ? wf.activities : [];
    for (const a of acts) {
      if (a.reverted) continue;
      if (a.status === 'completed') completedSteps += 1;
      else if (a.status === 'in_progress') inProgressSteps += 1;
      else if (a.status === 'blocked') {
        delayedSteps += 1;
        if (delayedTitles.length < 6) delayedTitles.push(a.title);
      } else if (a.status === 'pending') pendingSteps += 1;
    }
  }

  // Recent sanitized daily reports (no contact numbers / raw private notes beyond brief snippet)
  const highlights = dailyReports.slice(0, 6).map((r) => ({
    dateJalali: r.reportDateJalali,
    projectName: r.projectName || '',
    summary: (r.summary || r.title || r.notes || '').slice(0, 180),
  }));

  // Vault assets summary (strictly gated by vaultUnlocked)
  const byType: Record<string, { count: number; totalValue: number }> = {};
  let totalEstimatedValue = 0;
  if (params.vaultUnlocked) {
    for (const a of vaultAssetDocs) {
      const val = Number.isFinite(a.estimatedTotalValue)
        ? a.estimatedTotalValue
        : 0;
      totalEstimatedValue += val;
      const prev = byType[a.type] ?? { count: 0, totalValue: 0 };
      prev.count += 1;
      prev.totalValue += val;
      byType[a.type] = prev;
    }
  }

  const ongoingProjectsCount = projects.filter(
    (p) => p.status === 'در حال ساخت'
  ).length;

  const scopeTitle =
    isProjectFocus && projects[0]
      ? `تمرکز: ${projects[0].name}`
      : params.targetType === 'property_asset'
        ? 'تمرکز روی دارایی خزانه'
        : 'کل مجموعه (تحلیل یکپارچه)';

  const sectionCoverage: SectionCoverageItem[] = [
    {
      id: 'treasury',
      label: 'خزانه‌داری و جریان نقد',
      status:
        bankAccounts.length > 0 || checks.length > 0 || invoices.length > 0
          ? 'connected'
          : 'empty',
      detail: `${bankAccounts.length} حساب · ${checks.filter((c) => c.status === 'pending').length} چک باز · ${invoices.length} فاکتور`,
    },
    {
      id: 'projects_expenses',
      label: 'پروژه‌ها، هزینه‌ها و نسخه‌های قیمت‌گذاری',
      status: projects.length > 0 ? 'connected' : 'empty',
      detail: `${projects.length} پروژه (${ongoingProjectsCount} در حال ساخت)`,
    },
    {
      id: 'warehousing',
      label: 'انبارداری و مصالح پروژه‌ها',
      status:
        warehouseReqs.length > 0 || warehouseStock.length > 0
          ? 'connected'
          : 'empty',
      detail: `${rankedShortages.length} قلم کمبود/تخصیص‌نیافته · ${warehouseStock.length} قلم موجودی`,
    },
    {
      id: 'project_sales',
      label: 'فروش پروژه، سهام و لیست انتظار',
      status:
        sales.activeOrdersCount > 0 || sales.waitlist.activeCount > 0
          ? 'connected'
          : 'empty',
      detail: `${sales.activeOrdersCount} قرارداد فعال · ${sales.waitlist.activeCount} متقاضی در انتظار`,
    },
    {
      id: 'build_process',
      label: 'نقشه فرایند ساخت (۰ تا ۱۰۰)',
      status: workflows.length > 0 ? 'connected' : 'empty',
      detail: `${delayedSteps} مرحله تأخیردار · ${inProgressSteps} در جریان`,
    },
    {
      id: 'daily_reports',
      label: 'گزارش‌های روزانه (۱۴ روز اخیر)',
      status: dailyReports.length > 0 ? 'connected' : 'empty',
      detail: `${dailyReports.length} گزارش اخیر`,
    },
    {
      id: 'properties',
      label: 'املاک و دارایی‌های خزانه',
      status: params.vaultUnlocked ? 'connected' : 'locked',
      detail: params.vaultUnlocked
        ? `${vaultAssetDocs.length} دارایی ثبت‌شده`
        : 'برای لحاظ دارایی‌ها، رمز خزانه را باز کنید',
    },
    {
      id: 'seasonal_sales',
      label: 'آمار و الگوی فصلی خریدوفروش',
      status: 'future',
      detail: 'هنوز متصل نشده است (در بخش بعدی اضافه می‌شود)',
    },
  ];

  return {
    asOfDateJalali: todayJalali,
    scopeType: params.targetType,
    scopeId: params.targetId,
    scopeTitle,
    settings,
    currency,
    mixedCurrenciesWarning,
    projectsCount: projects.length,
    ongoingProjectsCount,
    projectsSummary,
    liquidity,
    sales,
    rankedShortages,
    hedgePlan,
    processHealth: {
      workflowsCount: workflows.length,
      inProgressSteps,
      delayedSteps,
      completedSteps,
      pendingSteps,
      delayedTitles,
    },
    recentReports: {
      last14DaysCount: dailyReports.length,
      highlights,
    },
    vaultAssets: {
      unlocked: params.vaultUnlocked,
      assetsCount: vaultAssetDocs.length,
      totalEstimatedValue: Math.round(totalEstimatedValue),
      byType,
    },
    sectionCoverage,
  };
}

export async function executeStrategicAdviserTool(params: {
  auth: VerifiedAuthContext;
  vaultUnlocked: boolean;
  targetType: DecisionTargetType;
  targetId: number;
  toolName: string;
  args: Record<string, unknown>;
}): Promise<{
  output: Record<string, unknown>;
  citation?: DecisionChatToolCitation;
  pendingUpdate?: DecisionChatPendingUpdate;
}> {
  const horizonArg =
    typeof params.args.horizonMonths === 'number'
      ? params.args.horizonMonths
      : undefined;
  const inflationArg =
    typeof params.args.annualInflationAssumptionPercent === 'number'
      ? params.args.annualInflationAssumptionPercent
      : undefined;

  if (params.toolName === 'proposeStrategySettingsUpdate') {
    const summary =
      typeof params.args.summary === 'string' && params.args.summary.trim()
        ? params.args.summary.trim().slice(0, 240)
        : 'پیشنهاد به‌روزرسانی تنظیمات راهبردی نقدینگی و تورم';

    const validated = validateStrategySettingsPatch(params.args);
    if (!validated.valid || !validated.data) {
      return {
        output: {
          ok: false,
          error: validated.error ?? 'مقادیر پیشنهادی برای تنظیمات راهبردی نامعتبر است.',
        },
      };
    }

    const pendingUpdate: DecisionChatPendingUpdate = {
      id: `strat_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      status: 'pending',
      summary,
      proposedChanges: validated.data as Record<string, string | number | null>,
    };

    return {
      output: {
        ok: true,
        requiresUserConfirmation: true,
        summary,
        proposedChanges: validated.data,
      },
      pendingUpdate,
    };
  }

  const bundle = await loadStrategicPortfolioBundle({
    builderId: params.auth.dbUserId,
    targetType: params.targetType,
    targetId: params.targetId,
    vaultUnlocked: params.vaultUnlocked,
    horizonOverrideMonths: horizonArg,
    inflationOverridePercent: inflationArg,
  });

  switch (params.toolName) {
    case 'getPortfolioLiquiditySnapshot':
      return {
        output: {
          scopeTitle: bundle.scopeTitle,
          currency: bundle.currency,
          mixedCurrenciesWarning: bundle.mixedCurrenciesWarning,
          asOfDateJalali: bundle.asOfDateJalali,
          settings: bundle.settings,
          liquidity: bundle.liquidity,
          projectsSummary: bundle.projectsSummary.slice(0, 12),
        },
        citation: {
          toolName: 'getPortfolioLiquiditySnapshot',
          label: 'خزانه‌داری، چک‌ها، فاکتورها و برآورد ساخت',
          sourceType: 'calculation',
          asOfDateJalali: bundle.asOfDateJalali,
        },
      };

    case 'getSalesVelocityAndTiming':
      return {
        output: {
          scopeTitle: bundle.scopeTitle,
          currency: bundle.currency,
          sales: bundle.sales,
        },
        citation: {
          toolName: 'getSalesVelocityAndTiming',
          label: 'آمار واقعی فروش پروژه و لیست انتظار',
          sourceType: 'recorded_fact',
          asOfDateJalali: bundle.asOfDateJalali,
        },
      };

    case 'getWarehouseShortagesAndProcessLinks':
      return {
        output: {
          scopeTitle: bundle.scopeTitle,
          totalShortages: bundle.rankedShortages.length,
          topShortages: bundle.rankedShortages.slice(0, 15),
        },
        citation: {
          toolName: 'getWarehouseShortagesAndProcessLinks',
          label: 'کمبودهای انبارداری و مراحل پیشرفت',
          sourceType: 'recorded_fact',
          asOfDateJalali: bundle.asOfDateJalali,
        },
      };

    case 'getOperationalSignalsAndAssets':
      return {
        output: {
          scopeTitle: bundle.scopeTitle,
          processHealth: bundle.processHealth,
          recentReports: bundle.recentReports,
          vaultAssets: bundle.vaultAssets,
          sectionCoverage: bundle.sectionCoverage,
        },
        citation: {
          toolName: 'getOperationalSignalsAndAssets',
          label: 'نقشه فرایند ساخت، گزارش روزانه و املاک',
          sourceType: 'recorded_fact',
          asOfDateJalali: bundle.asOfDateJalali,
        },
      };

    case 'evaluateCashAllocationPlan':
      return {
        output: {
          scopeTitle: bundle.scopeTitle,
          currency: bundle.currency,
          hedgePlan: bundle.hedgePlan,
          liquidityStatus: bundle.liquidity.liquidityStatus,
          cashNeededToAvoidShortfall: bundle.liquidity.cashNeededToAvoidShortfall,
          earliestShortfall: bundle.liquidity.earliestShortfall,
          topPriorityMaterials: bundle.rankedShortages.slice(0, 8),
          vaultUnlocked: bundle.vaultAssets.unlocked,
          seasonalSalesStatus: bundle.sales.seasonalSales.status,
          seasonalSalesNote: bundle.sales.seasonalSales.note,
        },
        citation: {
          toolName: 'evaluateCashAllocationPlan',
          label: 'برنامه تخصیص نقدینگی مازاد و مهار تورم',
          sourceType: 'calculation',
          asOfDateJalali: bundle.asOfDateJalali,
        },
      };

    default:
      return {
        output: {
          error: `ابزار «${params.toolName}» ناشناخته است.`,
        },
      };
  }
}
