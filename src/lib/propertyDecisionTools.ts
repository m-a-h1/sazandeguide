import { getPropertyVaultStatus } from '../db/propertiesRepo';
import {
  getDecisionProfile,
  listMarketEvidence,
  verifyDecisionTargetOwnership,
} from '../db/propertyDecisionRepo';
import { connectToDatabase } from './mongodb';
import {
  extractPropertiesVaultToken,
  verifyPropertiesVaultToken,
} from './propertiesVaultSession';
import type { VerifiedAuthContext } from './serverAuth';
import { BankAccountModel } from '../models/BankAccount';
import { BuilderModel } from '../models/Builder';
import { ExpenseModel } from '../models/Expense';
import { PricingVersionModel } from '../models/PricingVersion';
import { ProjectModel } from '../models/Project';
import { ProjectSaleConfigModel } from '../models/ProjectSaleConfig';
import { ProjectSaleUnitModel } from '../models/ProjectSaleUnit';
import { ProjectShareOrderModel } from '../models/ProjectShareOrder';
import { PropertyAssetModel } from '../models/PropertyAsset';
import { TreasuryCheckModel } from '../models/TreasuryCheck';
import { TreasuryInvoiceModel } from '../models/TreasuryInvoice';
import { TreasuryTransactionModel } from '../models/TreasuryTransaction';
import type {
  AlternativeOpportunityInput,
  DecisionChatPendingUpdate,
  DecisionChatToolCitation,
  DecisionTargetType,
  ProjectCurrency,
} from '../types/app';
import { getTodayJalali } from '../utils/jalali';
import {
  authorizeDecisionToolCall,
  buildSellVsHoldComparison,
  deduplicateCashFlowEntries,
  sanitizePropertyForAi,
  validateDecisionProfilePatch,
  type CashFlowEntryInput,
} from '../utils/propertyDecision';
import { computeLatestVersionCostBasis } from '../utils/projectSales';
import type { NextRequest } from 'next/server';

export interface DecisionToolDefinition {
  type: 'function';
  name: string;
  description: string;
  parameters: {
    type: 'object';
    properties: Record<string, unknown>;
    required?: string[];
  };
}

export const DECISION_TOOL_DECLARATIONS: DecisionToolDefinition[] = [
  {
    type: 'function',
    name: 'getPropertySummary',
    description:
      'دریافت مشخصات تاییدشده پروژه یا ملک انتخاب‌شده، سهم مالکیت، بهای تمام‌شده آخرین نسخه قیمت‌گذاری، درآمد اجاره، هزینه‌های نگهداری و مفروضات ثبت‌شده.',
    parameters: {
      type: 'object',
      properties: {},
    },
  },
  {
    type: 'function',
    name: 'getCashFlow',
    description:
      'دریافت موجودی نقدی در دسترس، وجوه متعهدشده، چک‌ها و فاکتورهای سررسیددار، دریافتی‌های تاییدشده و اقساط مورد انتظار بدون شمارش مضاعف.',
    parameters: {
      type: 'object',
      properties: {
        horizonMonths: {
          type: 'number',
          description: 'افق زمانی بررسی به ماه (بین ۱ تا ۶۰ ماه).',
        },
      },
    },
  },
  {
    type: 'function',
    name: 'getMarketEvidenceAndOffers',
    description:
      'دریافت شواهد دستی بازار شامل آگهی‌های قیمتی (asking)، معاملات واقعی (actual_transaction) و پیشنهادهای خرید رسمی (formal_offer) به‌صورت تفکیک‌شده.',
    parameters: {
      type: 'object',
      properties: {},
    },
  },
  {
    type: 'function',
    name: 'compareSellVsHold',
    description:
      'محاسبه قطعی (بدون حدس ذهنی) مقایسه فروش فوری در برابر نگهداری، خالص عواید فروش، کسری نقدینگی و تاریخ آن، اثر تأخیر پرداخت‌ها و قیمت فروش سر‌به‌سر در آینده.',
    parameters: {
      type: 'object',
      properties: {
        offerGrossAmount: {
          type: 'number',
          description: 'اختیاری: مبلغ سناریوی فرضی پیشنهاد خرید برای آزمایش «چه می‌شود اگر».',
        },
        holdingHorizonMonths: {
          type: 'number',
          description: 'اختیاری: افق مقایسه به ماه (مثلاً ۶ یا ۱۲).',
        },
        annualDiscountRatePercent: {
          type: 'number',
          description: 'اختیاری: نرخ تنزیل سالانه (درصد) برای محاسبه ارزش فعلی و قیمت سر‌به‌سر.',
        },
        sellingCostPercent: {
          type: 'number',
          description: 'اختیاری: درصد هزینه فروش (کمیسیون/مالیات/کارمزد).',
        },
        expectedAnnualAppreciationPercent: {
          type: 'number',
          description: 'اختیاری: نرخ رشد سالانه فرضی فقط برای سناریوی فرضی کاربر.',
        },
        lateReceiptDelayDays: {
          type: 'number',
          description: 'اختیاری: تأخیر فرضی دریافت‌های تاییدنشده (روز).',
        },
      },
    },
  },
  {
    type: 'function',
    name: 'proposePropertyProfileUpdate',
    description:
      'پیشنهاد ثبت یا به‌روزرسانی مفروضات و اطلاعات تصمیم‌گیری این ملک/پروژه (مثل اجاره ماهانه، هزینه نگهداری، هزینه باقی‌مانده ساخت، نرخ تنزیل، هزینه فروش، افق نگهداری یا فرصت جایگزین). این ابزار تغییری در دیتابیس ایجاد نمی‌کند و فقط یک کارت تأیید برای کاربر نمایش می‌دهد.',
    parameters: {
      type: 'object',
      properties: {
        summary: {
          type: 'string',
          description: 'خلاصه فارسی کوتاه از تغییرات پیشنهادی.',
        },
        currency: { type: 'string', enum: ['تومان', 'ریال', 'تعیین‌نشده'] },
        ownershipSharePercent: { type: 'number' },
        monthlyRentIncome: { type: 'number' },
        monthlyHoldingCost: { type: 'number' },
        remainingConstructionCost: { type: 'number' },
        committedCashAmount: { type: 'number' },
        annualDiscountRatePercent: { type: 'number' },
        sellingCostPercent: { type: 'number' },
        holdingHorizonMonths: { type: 'number' },
        expectedAnnualAppreciationPercent: { type: 'number' },
        currentEstimatedValue: { type: 'number' },
        alternativeOpportunityTitle: { type: 'string' },
        alternativeOpportunityCapital: { type: 'number' },
        alternativeOpportunityAnnualReturnPercent: { type: 'number' },
        alternativeOpportunityLiquidityMonths: { type: 'number' },
        notes: { type: 'string' },
      },
      required: ['summary'],
    },
  },
];

export async function isPropertiesVaultUnlockedForRequest(
  request: NextRequest,
  builderId: number
): Promise<{ unlocked: boolean; configured: boolean }> {
  const status = await getPropertyVaultStatus(builderId);
  if (!status.configured) {
    return { unlocked: false, configured: false };
  }
  const token = extractPropertiesVaultToken(request);
  const verified = verifyPropertiesVaultToken({
    token,
    expectedBuilderId: builderId,
    expectedPasswordVersion: status.passwordVersion,
  });
  return { unlocked: verified.valid === true, configured: true };
}

export async function loadDecisionDataBundle(params: {
  builderId: number;
  targetType: DecisionTargetType;
  targetId: number;
}) {
  await connectToDatabase();
  const [profile, evidence, builder, bankAccounts, checks, invoices, transactions] =
    await Promise.all([
      getDecisionProfile(params.builderId, params.targetType, params.targetId),
      listMarketEvidence(params.builderId, params.targetType, params.targetId),
      BuilderModel.findOne({ id: params.builderId }).select({ cashBalance: 1 }).lean(),
      BankAccountModel.find({ userId: params.builderId })
        .select({ id: 1, title: 1, bankName: 1, balance: 1 })
        .lean(),
      TreasuryCheckModel.find({ userId: params.builderId }).lean(),
      TreasuryInvoiceModel.find({ userId: params.builderId }).lean(),
      TreasuryTransactionModel.find({ userId: params.builderId })
        .select({ id: 1, orderId: 1, stepId: 1, direction: 1, amount: 1, projectId: 1, dateJalali: 1, description: 1 })
        .lean(),
    ]);

  const liquidCashTotal =
    bankAccounts.length > 0
      ? Math.round(bankAccounts.reduce((s, a) => s + (Number.isFinite(a.balance) ? a.balance : 0), 0))
      : typeof builder?.cashBalance === 'number' && Number.isFinite(builder.cashBalance)
        ? Math.round(builder.cashBalance)
        : 0;

  let projectDoc = null;
  let assetDoc = null;
  let latestVersion = null;
  let saleConfig = null;
  let saleUnits: Array<Record<string, unknown>> = [];
  let saleOrders: Array<{
    id: number;
    saleType: 'share' | 'unit';
    sharesCount: number;
    unitId: number | null;
    unitTitle: string;
    totalAmount: number;
    paidAmount: number;
    paymentStatus: string;
    status: string;
    saleDateJalali: string;
    treasurySyncedAmount?: number;
    paymentSteps?: Array<{
      id: number;
      stepNumber: number;
      title: string;
      amount: number;
      dueDateJalali: string;
      status: string;
      paidAmount: number;
      treasurySyncedAmount?: number;
    }>;
  }> = [];
  let expensesTotal = 0;

  if (params.targetType === 'project') {
    const [proj, versions, cfg, units, orders, expDocs] = await Promise.all([
      ProjectModel.findOne({ id: params.targetId, userId: params.builderId }).lean(),
      PricingVersionModel.find({ projectId: params.targetId })
        .select('-itemsSnapshot')
        .lean(),
      ProjectSaleConfigModel.findOne({
        builderId: params.builderId,
        projectId: params.targetId,
      }).lean(),
      ProjectSaleUnitModel.find({
        builderId: params.builderId,
        projectId: params.targetId,
      })
        .select({ id: 1, title: 1, floorNumber: 1, areaSqm: 1, shareEquivalent: 1, fixedPrice: 1, status: 1 })
        .lean(),
      ProjectShareOrderModel.find({
        builderId: params.builderId,
        projectId: params.targetId,
        status: 'active',
      })
        .select({
          id: 1,
          saleType: 1,
          sharesCount: 1,
          unitId: 1,
          unitTitle: 1,
          totalAmount: 1,
          paidAmount: 1,
          paymentStatus: 1,
          status: 1,
          saleDateJalali: 1,
          treasurySyncedAmount: 1,
          paymentSteps: 1,
        })
        .lean(),
      ExpenseModel.find({ projectId: params.targetId })
        .select({ baseAmount: 1 })
        .lean(),
    ]);
    projectDoc = proj;
    saleConfig = cfg;
    saleUnits = units as unknown as Array<Record<string, unknown>>;
    saleOrders = orders as unknown as typeof saleOrders;
    expensesTotal = expDocs.reduce(
      (s, e) => s + (typeof e.baseAmount === 'number' ? e.baseAmount : 0),
      0
    );
    // Pick latest pricing version by versionDateJalali desc, id desc
    if (versions.length > 0) {
      versions.sort((a, b) => {
        if ((b.versionDateJalali ?? '') !== (a.versionDateJalali ?? '')) {
          return (b.versionDateJalali ?? '').localeCompare(a.versionDateJalali ?? '');
        }
        return b.id - a.id;
      });
      latestVersion = versions[0];
    }
  } else {
    assetDoc = await PropertyAssetModel.findOne({
      id: params.targetId,
      builderId: params.builderId,
    }).lean();
  }

  const currency: ProjectCurrency =
    params.targetType === 'project'
      ? ((projectDoc?.currency as ProjectCurrency) ?? 'تعیین‌نشده')
      : (profile?.currency ?? 'تومان');

  return {
    profile,
    evidence,
    currency,
    liquidCashTotal,
    bankAccountsCount: bankAccounts.length,
    checks,
    invoices,
    transactions,
    projectDoc,
    assetDoc,
    latestVersion,
    saleConfig,
    saleUnits,
    saleOrders,
    expensesTotal: Math.round(expensesTotal),
  };
}

export function buildRawCashFlowEntriesFromBundle(
  bundle: Awaited<ReturnType<typeof loadDecisionDataBundle>>,
  targetType: DecisionTargetType,
  targetId: number
): CashFlowEntryInput[] {
  const entries: CashFlowEntryInput[] = [];

  // Pending treasury checks (cleared checks are already inside bankAccount/cashBalance)
  for (const chk of bundle.checks) {
    if (chk.status !== 'pending') continue;
    entries.push({
      id: `check:${chk.id}`,
      source: 'treasury_check',
      direction: chk.direction === 'received' ? 'inflow' : 'outflow',
      amount: chk.amount,
      dueDateJalali: chk.dueDateJalali,
      confirmed: chk.direction === 'issued',
      description: `چک ${chk.direction === 'issued' ? 'صادره' : 'دریافتی'} #${chk.checkNumber}${chk.projectName ? ` (${chk.projectName})` : ''}`,
      linkedCheckId: chk.id,
      projectId: chk.projectId ?? null,
      currency: bundle.currency,
    });
  }

  // Unpaid remaining balances of treasury invoices
  for (const inv of bundle.invoices) {
    const paidSum = (inv.payments ?? []).reduce((s, p) => s + (p.amount || 0), 0);
    const remaining = Math.max(0, Math.round((inv.totalAmount || 0) - paidSum));
    if (remaining <= 0) continue;
    entries.push({
      id: `invoice:${inv.id}`,
      source: 'treasury_invoice',
      direction: 'outflow',
      amount: remaining,
      dueDateJalali: inv.dueDateJalali,
      confirmed: true,
      description: `مانده فاکتور «${inv.title}»`,
      projectId: inv.projectId ?? null,
      currency: bundle.currency,
    });
  }

  // Synced transactions ledger entries (marked so deduplicator excludes them from cash total!)
  for (const tx of bundle.transactions) {
    if (tx.direction !== 'inflow') continue;
    entries.push({
      id: `tx:${tx.id}`,
      source: 'treasury_transaction',
      direction: 'inflow',
      amount: tx.amount,
      dueDateJalali: tx.dateJalali,
      confirmed: true,
      description: tx.description,
      linkedTransactionId: tx.id,
      projectId: tx.projectId ?? null,
      currency: bundle.currency,
    });
  }

  // Unpaid expected receipts from project share/unit orders (only for selected project)
  if (targetType === 'project') {
    for (const ord of bundle.saleOrders) {
      const steps = Array.isArray(ord.paymentSteps) ? ord.paymentSteps : [];
      if (steps.length > 0) {
        for (const st of steps) {
          if (st.status === 'paid') continue;
          const rem = Math.max(0, st.amount - (st.paidAmount || 0));
          if (rem <= 0) continue;
          entries.push({
            id: `order:${ord.id}:step:${st.id}`,
            source: 'project_sale_step',
            direction: 'inflow',
            amount: rem,
            dueDateJalali: st.dueDateJalali || ord.saleDateJalali,
            confirmed: false,
            description: `قسط ${st.stepNumber} قرارداد فروش #${ord.id} (${st.title})`,
            projectId: targetId,
            currency: bundle.currency,
          });
        }
      } else {
        const rem = Math.max(0, ord.totalAmount - (ord.paidAmount || 0));
        if (rem > 0) {
          entries.push({
            id: `order:${ord.id}:residual`,
            source: 'project_sale_order',
            direction: 'inflow',
            amount: rem,
            dueDateJalali: ord.saleDateJalali,
            confirmed: false,
            treasurySyncedAmount: 0,
            description: `مانده قرارداد فروش #${ord.id}`,
            projectId: targetId,
            currency: bundle.currency,
          });
        }
      }
    }
  }

  return entries;
}

export async function executeDecisionTool(params: {
  auth: VerifiedAuthContext;
  vaultUnlocked: boolean;
  targetType: DecisionTargetType;
  targetId: number;
  toolName: string;
  args: Record<string, unknown>;
}): Promise<{
  ok: boolean;
  output: unknown;
  citation?: DecisionChatToolCitation;
  pendingUpdate?: DecisionChatPendingUpdate;
}> {
  const ownership = await verifyDecisionTargetOwnership(
    params.auth.dbUserId,
    params.targetType,
    params.targetId
  );

  const authCheck = authorizeDecisionToolCall({
    actorType: params.auth.actorType,
    builderId: params.auth.dbUserId,
    vaultUnlocked: params.vaultUnlocked,
    targetType: params.targetType,
    targetId: params.targetId,
    recordOwnerBuilderId: ownership.ownerBuilderId,
  });

  if (!authCheck.allowed) {
    return {
      ok: false,
      output: { error: authCheck.reason ?? 'دسترسی مجاز نیست.' },
    };
  }

  const today = getTodayJalali();
  const bundle = await loadDecisionDataBundle({
    builderId: params.auth.dbUserId,
    targetType: params.targetType,
    targetId: params.targetId,
  });

  if (params.toolName === 'getPropertySummary') {
    const versionCost =
      params.targetType === 'project' && bundle.projectDoc
        ? computeLatestVersionCostBasis(
            {
              floors: bundle.projectDoc.floors ?? null,
              units: bundle.projectDoc.units ?? null,
              usefulAreaSqm: bundle.projectDoc.usefulAreaSqm ?? null,
              areaSqm: bundle.projectDoc.areaSqm ?? null,
            },
            bundle.latestVersion as never,
            bundle.saleConfig?.totalShares ?? null
          )
        : null;

    const summary =
      params.targetType === 'project' && bundle.projectDoc
        ? {
            targetType: 'project',
            title: bundle.projectDoc.name,
            status: bundle.projectDoc.status,
            currency: bundle.currency,
            areaSqm: bundle.projectDoc.areaSqm,
            usefulAreaSqm: bundle.projectDoc.usefulAreaSqm,
            floors: bundle.projectDoc.floors,
            unitsCount: bundle.projectDoc.units,
            startDateJalali: bundle.projectDoc.startDateJalali,
            endDateJalali: bundle.projectDoc.endDateJalali,
            landPrice: bundle.projectDoc.landPrice,
            partnershipPercent: bundle.projectDoc.partnershipPercent,
            recordedExpensesBaseTotal: bundle.expensesTotal,
            latestPricingVersion: versionCost?.versionName
              ? {
                  name: versionCost.versionName,
                  dateJalali: versionCost.versionDateJalali,
                  totalCostWithLandAndTax: versionCost.totalCostWithLandAndTax,
                  costPerSqm: versionCost.costPerSqm,
                  costPerShare: versionCost.costPerShare,
                }
              : null,
            salesOverview: {
              configuredTotalShares: bundle.saleConfig?.totalShares ?? null,
              activeOrdersCount: bundle.saleOrders.length,
              totalContractValue: bundle.saleOrders.reduce((s, o) => s + o.totalAmount, 0),
              totalPaidAmount: bundle.saleOrders.reduce((s, o) => s + o.paidAmount, 0),
              totalSyncedToTreasury: bundle.saleOrders.reduce(
                (s, o) => s + (o.treasurySyncedAmount ?? 0),
                0
              ),
              soldUnitsCount: bundle.saleUnits.filter((u) => u.status === 'sold').length,
              availableUnitsCount: bundle.saleUnits.filter((u) => u.status === 'available').length,
            },
            decisionProfileInputs: bundle.profile,
          }
        : {
            targetType: 'property_asset',
            title: bundle.assetDoc?.title ?? '',
            assetType: bundle.assetDoc?.type ?? '',
            currency: bundle.currency,
            estimatedTotalValue: bundle.assetDoc?.estimatedTotalValue ?? null,
            purchaseValue: bundle.assetDoc?.purchaseValue ?? null,
            areaSqm: bundle.assetDoc?.areaSqm ?? null,
            usefulAreaSqm: bundle.assetDoc?.usefulAreaSqm ?? null,
            documentStatus: bundle.assetDoc?.documentStatus ?? '',
            acquisitionDateJalali: bundle.assetDoc?.acquisitionDateJalali ?? '',
            decisionProfileInputs: bundle.profile,
          };

    return {
      ok: true,
      output: sanitizePropertyForAi({
        asOfDateJalali: today,
        sourceLabel:
          params.targetType === 'project'
            ? 'داده‌های ثبت‌شده پروژه، نسخه‌های قیمت‌گذاری و فروش + پروفایل تصمیم‌گیری'
            : 'خزانه محرمانه املاک + پروفایل تصمیم‌گیری',
        summary,
      }),
      citation: {
        toolName: 'getPropertySummary',
        label:
          params.targetType === 'project'
            ? 'مشخصات پروژه، آخرین نسخه قیمت و فروش'
            : 'اطلاعات ملک خزانه',
        sourceType: 'recorded_fact',
        asOfDateJalali: today,
      },
    };
  }

  if (params.toolName === 'getCashFlow') {
    const rawEntries = buildRawCashFlowEntriesFromBundle(
      bundle,
      params.targetType,
      params.targetId
    );
    const dedup = deduplicateCashFlowEntries(rawEntries, {
      liquidCashAlreadyIncludesSyncedSales: true,
    });
    const committed = bundle.profile?.committedCashAmount ?? null;

    return {
      ok: true,
      output: sanitizePropertyForAi({
        asOfDateJalali: today,
        currency: bundle.currency,
        liquidCashBalance: bundle.liquidCashTotal,
        bankAccountsCount: bundle.bankAccountsCount,
        committedCashAmount: committed,
        usableCashBalance:
          committed !== null ? Math.round(bundle.liquidCashTotal - committed) : null,
        pendingObligationsCount: dedup.entries.filter((e) => e.direction === 'outflow').length,
        pendingObligationsTotal: Math.round(
          dedup.entries
            .filter((e) => e.direction === 'outflow')
            .reduce((s, e) => s + e.amount, 0)
        ),
        confirmedInflowsTotal: Math.round(
          dedup.entries
            .filter((e) => e.direction === 'inflow' && e.confirmed)
            .reduce((s, e) => s + e.amount, 0)
        ),
        expectedUnconfirmedInflowsTotal: Math.round(
          dedup.entries
            .filter((e) => e.direction === 'inflow' && !e.confirmed)
            .reduce((s, e) => s + e.amount, 0)
        ),
        entriesSample: dedup.entries.slice(0, 30),
        excludedDuplicatesCount: dedup.excludedDuplicates.length,
        warnings: dedup.warnings,
      }),
      citation: {
        toolName: 'getCashFlow',
        label: 'موجودی نقد، چک‌ها، فاکتورها و اقساط فروش (بدون شمارش مضاعف)',
        sourceType: 'recorded_fact',
        asOfDateJalali: today,
      },
    };
  }

  if (params.toolName === 'getMarketEvidenceAndOffers') {
    const asking = bundle.evidence.filter((e) => e.kind === 'asking_listing');
    const actual = bundle.evidence.filter((e) => e.kind === 'actual_transaction');
    const offers = bundle.evidence.filter((e) => e.kind === 'formal_offer');
    return {
      ok: true,
      output: sanitizePropertyForAi({
        asOfDateJalali: today,
        currency: bundle.currency,
        askingListingsCount: asking.length,
        actualTransactionsCount: actual.length,
        formalOffersCount: offers.length,
        askingListings: asking,
        actualTransactions: actual,
        formalOffers: offers,
        note:
          asking.length === 0 && actual.length === 0 && offers.length === 0
            ? 'هیچ شاهد بازار یا پیشنهاد خرید دستی برای این ملک ثبت نشده است؛ بنابراین روند قیمت بازار، تقاضای خریدار یا ریسک رکود قابل ارزیابی نیست.'
            : 'آگهی‌های پیشنهادی، معاملات واقعی و پیشنهادهای خرید به‌صورت تفکیک‌شده ارائه شده‌اند.',
      }),
      citation: {
        toolName: 'getMarketEvidenceAndOffers',
        label: 'شواهد بازار و پیشنهادهای خرید ثبت‌شده توسط کاربر',
        sourceType: 'user_input',
        asOfDateJalali: today,
      },
    };
  }

  if (params.toolName === 'compareSellVsHold') {
    const rawEntries = buildRawCashFlowEntriesFromBundle(
      bundle,
      params.targetType,
      params.targetId
    );
    const obligations = rawEntries.filter((e) => e.direction === 'outflow');
    const expectedReceipts = rawEntries.filter((e) => e.direction === 'inflow');

    const latestOffer =
      bundle.evidence.find((e) => e.kind === 'formal_offer') ?? null;

    const offerGrossArg =
      typeof params.args.offerGrossAmount === 'number' &&
      Number.isFinite(params.args.offerGrossAmount)
        ? params.args.offerGrossAmount
        : null;
    const offerGrossAmount =
      offerGrossArg ?? latestOffer?.priceTotal ?? null;

    const evidenceCurrency: ProjectCurrency | null =
      offerGrossArg === null && latestOffer ? latestOffer.currency : null;

    const result = buildSellVsHoldComparison({
      asOfDateJalali: today,
      currency: bundle.currency,
      evidenceCurrency,
      availableCash: bundle.liquidCashTotal,
      committedCashAmount: bundle.profile?.committedCashAmount ?? null,
      offerGrossAmount,
      sellingCostPercent:
        typeof params.args.sellingCostPercent === 'number'
          ? params.args.sellingCostPercent
          : (bundle.profile?.sellingCostPercent ?? null),
      offerPaymentSteps:
        offerGrossArg === null && latestOffer?.paymentSteps?.length
          ? latestOffer.paymentSteps
          : undefined,
      monthlyRentIncome: bundle.profile?.monthlyRentIncome ?? null,
      monthlyHoldingCost: bundle.profile?.monthlyHoldingCost ?? null,
      remainingConstructionCost:
        bundle.profile?.remainingConstructionCost ?? null,
      holdingHorizonMonths:
        typeof params.args.holdingHorizonMonths === 'number'
          ? params.args.holdingHorizonMonths
          : (bundle.profile?.holdingHorizonMonths ?? null),
      annualDiscountRatePercent:
        typeof params.args.annualDiscountRatePercent === 'number'
          ? params.args.annualDiscountRatePercent
          : (bundle.profile?.annualDiscountRatePercent ?? null),
      expectedAnnualAppreciationPercent:
        typeof params.args.expectedAnnualAppreciationPercent === 'number'
          ? params.args.expectedAnnualAppreciationPercent
          : (bundle.profile?.expectedAnnualAppreciationPercent ?? null),
      datedObligations: obligations,
      datedExpectedReceipts: expectedReceipts,
      lateReceiptDelayDays:
        typeof params.args.lateReceiptDelayDays === 'number'
          ? params.args.lateReceiptDelayDays
          : 60,
    });

    return {
      ok: true,
      output: sanitizePropertyForAi({
        calculationSource: 'deterministic_backend_engine',
        usedHypotheticalOfferOverride: offerGrossArg !== null,
        latestOfferTitle: offerGrossArg === null ? latestOffer?.title ?? null : null,
        alternativeOpportunity: bundle.profile?.alternativeOpportunity ?? null,
        result,
      }),
      citation: {
        toolName: 'compareSellVsHold',
        label: 'محاسبه قطعی مقایسه فروش فوری و نگهداری',
        sourceType: 'calculation',
        asOfDateJalali: today,
      },
    };
  }

  if (params.toolName === 'proposePropertyProfileUpdate') {
    const rawPatch: Record<string, unknown> = {};
    const copyKeys = [
      'currency',
      'ownershipSharePercent',
      'monthlyRentIncome',
      'monthlyHoldingCost',
      'remainingConstructionCost',
      'committedCashAmount',
      'annualDiscountRatePercent',
      'sellingCostPercent',
      'holdingHorizonMonths',
      'expectedAnnualAppreciationPercent',
      'currentEstimatedValue',
      'notes',
    ];
    for (const k of copyKeys) {
      if (k in params.args) rawPatch[k] = params.args[k];
    }
    if (
      typeof params.args.alternativeOpportunityTitle === 'string' &&
      params.args.alternativeOpportunityTitle.trim()
    ) {
      rawPatch.alternativeOpportunity = {
        title: params.args.alternativeOpportunityTitle.trim(),
        capitalRequired:
          typeof params.args.alternativeOpportunityCapital === 'number'
            ? params.args.alternativeOpportunityCapital
            : null,
        expectedAnnualReturnPercent:
          typeof params.args.alternativeOpportunityAnnualReturnPercent === 'number'
            ? params.args.alternativeOpportunityAnnualReturnPercent
            : null,
        liquidityMonths:
          typeof params.args.alternativeOpportunityLiquidityMonths === 'number'
            ? params.args.alternativeOpportunityLiquidityMonths
            : null,
        notes: '',
      };
    }

    const validated = validateDecisionProfilePatch(rawPatch);
    if (!validated.valid || !validated.data || Object.keys(validated.data).length === 0) {
      return {
        ok: false,
        output: {
          error:
            validated.error ?? 'هیچ فیلد معتبری برای پیشنهاد به‌روزرسانی ارسال نشد.',
        },
      };
    }

    const summary =
      typeof params.args.summary === 'string' && params.args.summary.trim()
        ? params.args.summary.trim().slice(0, 240)
        : 'به‌روزرسانی مفروضات تصمیم‌گیری ملک/پروژه';

    const pendingUpdate: DecisionChatPendingUpdate = {
      id: `upd_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      status: 'pending',
      summary,
      proposedChanges: validated.data as Record<
        string,
        string | number | null | AlternativeOpportunityInput
      >,
      appliedAt: null,
    };

    return {
      ok: true,
      output: {
        status: 'awaiting_user_confirmation',
        message:
          'پیشنهاد تغییر به‌صورت کارت تأیید برای کاربر آماده شد و هنوز در پایگاه داده اعمال نشده است. به کاربر بگو در صورت موافقت روی دکمه «تأیید و ذخیره» کلیک کند.',
        pendingUpdate,
      },
      pendingUpdate,
      citation: {
        toolName: 'proposePropertyProfileUpdate',
        label: 'پیشنهاد به‌روزرسانی پروفایل (منتظر تأیید کاربر)',
        sourceType: 'user_input',
        asOfDateJalali: today,
      },
    };
  }

  return {
    ok: false,
    output: { error: `ابزار ناشناخته: ${params.toolName}` },
  };
}
