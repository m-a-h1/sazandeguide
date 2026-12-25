import { connectToDatabase, DatabaseConfigError } from '../lib/mongodb';
import { getNextSequence, getNextSequenceRange } from '../models/Counter';
import {
  PricingVersionModel,
  type PricingVersionDoc,
} from '../models/PricingVersion';
import { ProjectModel, type ProjectDoc } from '../models/Project';
import {
  ProjectBuyerAccountModel,
  type ProjectBuyerAccountDoc,
} from '../models/ProjectBuyerAccount';
import {
  ProjectSaleConfigModel,
  type ProjectSaleConfigDoc,
} from '../models/ProjectSaleConfig';
import {
  ProjectSaleUnitModel,
  type ProjectSaleUnitDoc,
} from '../models/ProjectSaleUnit';
import {
  ProjectShareOrderModel,
  type ProjectShareOrderDoc,
} from '../models/ProjectShareOrder';
import {
  CounterpartyModel,
  type CounterpartyDoc,
} from '../models/Counterparty';
import {
  CounterpartyCategoryModel,
  type CounterpartyCategoryDoc,
} from '../models/CounterpartyCategory';
import { DEFAULT_BUYER_CATEGORY_NAME } from '../utils/counterparties';
import { ensureDefaultBuyerCategory } from './counterpartiesRepo';
import {
  createTreasuryCheck,
  deleteTreasuryCheck,
  reverseAllTreasuryTransactionsForOrder,
  syncProjectSaleTreasuryDelta,
  TreasuryValidationError,
  updateTreasuryCheck,
} from './treasuryRepo';
import { closeCheckConfirmationMessagesForAll } from '../lib/treasuryCheckAlerts';
import { findRemovedLinkedCheckIds } from '../utils/treasury';
import { BankAccountModel } from '../models/BankAccount';
import { TreasuryCheckModel } from '../models/TreasuryCheck';
import {
  ProjectWaitlistEntryModel,
  type ProjectWaitlistEntryDoc,
} from '../models/ProjectWaitlistEntry';
import {
  ProjectSellQueueEntryModel,
  type ProjectSellQueueEntryDoc,
} from '../models/ProjectSellQueueEntry';
import type {
  Counterparty,
  CounterpartyCategory,
  PricingVersion,
  Project,
  ProjectBuyerAccount,
  ProjectSaleConfig,
  ProjectSaleOrder,
  ProjectSalePaymentStatus,
  ProjectSalePaymentStep,
  ProjectSaleUnit,
  ProjectSalesWorkspacePayload,
  ProjectSellQueueEntry,
  ProjectSellQueueStatus,
  ProjectWaitlistEntry,
  ProjectWaitlistStatus,
} from '../types/app';
import { getTodayJalali, parseJalaliDate } from '../utils/jalali';
import {
  applyInterestPercent,
  checkUnitSaleEligibility,
  checkUnitShareOrderCapacity,
  computeOrderPaymentSummaryFromSteps,
  computeProjectSalesSummary,
  DEFAULT_BUYBACK_ALARM_DAYS,
  generateScaffoldUnitsForProject,
  getUnitEffectivePrice,
  normalizePhoneNumber,
  resolveEffectiveProjectSaleConfig,
  validateBulkUnitsInput,
  validateBuybackFields,
  validateBuyerInput,
  validatePaymentStepsInput,
  validateSaleConfigInput,
  validateSaleOrderInput,
  validateSaleUnitInput,
  validateSellQueueInput,
  validateWaitlistInput,
} from '../utils/projectSales';

export class SalesValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SalesValidationError';
  }
}

export class SalesConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SalesConflictError';
  }
}

export class SalesNotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SalesNotFoundError';
  }
}

function serializeProjectFromDoc(doc: ProjectDoc): Project {
  return {
    id: doc.id,
    name: doc.name,
    address: doc.address ?? '',
    description: doc.description ?? '',
    areaSqm: typeof doc.areaSqm === 'number' ? doc.areaSqm : null,
    usefulAreaSqm:
      typeof doc.usefulAreaSqm === 'number' ? doc.usefulAreaSqm : null,
    floors: typeof doc.floors === 'number' ? doc.floors : null,
    units: typeof doc.units === 'number' ? doc.units : null,
    startDateJalali: doc.startDateJalali ?? '',
    endDateJalali: doc.endDateJalali ?? '',
    status: (doc.status as Project['status']) ?? 'در حال ساخت',
    currency: (doc.currency as Project['currency']) ?? 'تعیین‌نشده',
    taxPercent: typeof doc.taxPercent === 'number' ? doc.taxPercent : 0,
    landPrice: typeof doc.landPrice === 'number' ? doc.landPrice : 0,
    partnershipPercent:
      typeof doc.partnershipPercent === 'number' ? doc.partnershipPercent : null,
    pdfAuditNote: doc.pdfAuditNote ?? '',
    draftCategoryRates: doc.draftCategoryRates ?? {},
  };
}

function serializeVersionSummary(doc: PricingVersionDoc): PricingVersion {
  return {
    id: doc.id,
    projectId: doc.projectId,
    name: doc.name,
    versionDateJalali: doc.versionDateJalali,
    description: doc.description ?? '',
    baseReferenceType: doc.baseReferenceType === 'VERSION' ? 'VERSION' : 'BASE',
    parentVersionId:
      typeof doc.parentVersionId === 'number' ? doc.parentVersionId : null,
    parentVersionName: doc.parentVersionName ?? null,
    categoryRatesSnapshot:
      doc.categoryRatesSnapshot && typeof doc.categoryRatesSnapshot === 'object'
        ? doc.categoryRatesSnapshot
        : {},
    taxPercentSnapshot:
      typeof doc.taxPercentSnapshot === 'number' ? doc.taxPercentSnapshot : 0,
    landPriceSnapshot:
      typeof doc.landPriceSnapshot === 'number' ? doc.landPriceSnapshot : 0,
    partnershipPercentSnapshot:
      typeof doc.partnershipPercentSnapshot === 'number'
        ? doc.partnershipPercentSnapshot
        : null,
    totalBaseAmount: doc.totalBaseAmount ?? 0,
    totalReferenceAmount: doc.totalReferenceAmount ?? 0,
    totalEstimatedAmount: doc.totalEstimatedAmount ?? 0,
    diffFromBaseAmount: doc.diffFromBaseAmount ?? 0,
    diffFromBasePercent: doc.diffFromBasePercent ?? 0,
    itemsSnapshot: [],
    createdAt: doc.createdAt ? new Date(doc.createdAt).toISOString() : undefined,
  };
}

async function getLatestPricingVersionsByProjectIds(
  projectIds: number[]
): Promise<Map<number, PricingVersion>> {
  const result = new Map<number, PricingVersion>();
  if (projectIds.length === 0) return result;
  const docs = await PricingVersionModel.find({
    projectId: { $in: projectIds },
  })
    .select('-itemsSnapshot')
    .sort({ id: -1 })
    .lean();
  for (const doc of docs) {
    if (!result.has(doc.projectId)) {
      result.set(doc.projectId, serializeVersionSummary(doc));
    }
  }
  return result;
}

export function serializeSaleConfig(
  doc: ProjectSaleConfigDoc
): ProjectSaleConfig {
  return {
    id: doc.id,
    builderId: doc.builderId,
    projectId: doc.projectId,
    salesEnabled: doc.salesEnabled !== false,
    totalShares: doc.totalShares,
    shareUnitPrice: doc.shareUnitPrice ?? 0,
    interestPercent:
      typeof doc.interestPercent === 'number' &&
      Number.isFinite(doc.interestPercent)
        ? doc.interestPercent
        : 0,
    followLatestVersion: doc.followLatestVersion !== false,
    defaultUnitAreaSqm: doc.defaultUnitAreaSqm ?? 100,
    floorPrices: Array.isArray(doc.floorPrices)
      ? doc.floorPrices.map((f) => ({
          floorNumber: f.floorNumber,
          label: f.label,
          pricePerSqm: f.pricePerSqm ?? 0,
          isCustomPrice: Boolean(f.isCustomPrice),
          notes: f.notes ?? '',
        }))
      : [],
    notes: doc.notes ?? '',
    createdAt: doc.createdAt ? new Date(doc.createdAt).toISOString() : undefined,
    updatedAt: doc.updatedAt ? new Date(doc.updatedAt).toISOString() : undefined,
  };
}

export function serializeSaleUnit(doc: ProjectSaleUnitDoc): ProjectSaleUnit {
  return {
    id: doc.id,
    builderId: doc.builderId,
    projectId: doc.projectId,
    unitCode: doc.unitCode ?? '',
    title: doc.title,
    floorNumber: doc.floorNumber,
    areaSqm: doc.areaSqm,
    shareEquivalent: doc.shareEquivalent,
    fixedPrice: doc.fixedPrice ?? 0,
    autoPriceFromVersion: Boolean(doc.autoPriceFromVersion),
    status: doc.status,
    buyerId: typeof doc.buyerId === 'number' ? doc.buyerId : null,
    soldDateJalali: doc.soldDateJalali ?? '',
    notes: doc.notes ?? '',
    createdAt: doc.createdAt ? new Date(doc.createdAt).toISOString() : undefined,
    updatedAt: doc.updatedAt ? new Date(doc.updatedAt).toISOString() : undefined,
  };
}

export function serializeBuyerAccount(
  doc: ProjectBuyerAccountDoc,
  linkedCounterparty?: CounterpartyDoc | null
): ProjectBuyerAccount {
  return {
    id: doc.id,
    builderId: doc.builderId,
    counterpartyId:
      typeof doc.counterpartyId === 'number'
        ? doc.counterpartyId
        : linkedCounterparty?.id ?? null,
    fullName: doc.fullName,
    phone: doc.phone,
    birthdayJalali: doc.birthdayJalali ?? linkedCounterparty?.birthdayJalali ?? '',
    address: doc.address ?? linkedCounterparty?.address ?? '',
    nationalId: doc.nationalId ?? linkedCounterparty?.nationalId ?? '',
    notes: doc.notes ?? '',
    categoryId:
      typeof linkedCounterparty?.categoryId === 'number'
        ? linkedCounterparty.categoryId
        : null,
    categoryName: linkedCounterparty?.categoryName ?? '',
    createdAt: doc.createdAt ? new Date(doc.createdAt).toISOString() : undefined,
    updatedAt: doc.updatedAt ? new Date(doc.updatedAt).toISOString() : undefined,
  };
}

function serializeCounterpartyForSales(doc: CounterpartyDoc): Counterparty {
  return {
    id: doc.id,
    userId: doc.userId,
    fullName: doc.fullName,
    phone: doc.phone ?? '',
    birthdayJalali: doc.birthdayJalali ?? '',
    address: doc.address ?? '',
    nationalId: doc.nationalId ?? '',
    description: doc.description ?? '',
    categoryId: typeof doc.categoryId === 'number' ? doc.categoryId : null,
    categoryName: doc.categoryName ?? '',
    createdAt: doc.createdAt ? new Date(doc.createdAt).toISOString() : undefined,
    updatedAt: doc.updatedAt ? new Date(doc.updatedAt).toISOString() : undefined,
  };
}

function serializeCounterpartyCategoryForSales(
  doc: CounterpartyCategoryDoc
): CounterpartyCategory {
  return {
    id: doc.id,
    userId: doc.userId,
    name: doc.name,
    description: doc.description ?? '',
    createdAt: doc.createdAt ? new Date(doc.createdAt).toISOString() : undefined,
    updatedAt: doc.updatedAt ? new Date(doc.updatedAt).toISOString() : undefined,
  };
}

export function serializeShareOrder(
  doc: ProjectShareOrderDoc
): ProjectSaleOrder {
  return {
    id: doc.id,
    builderId: doc.builderId,
    projectId: doc.projectId,
    buyerId: doc.buyerId,
    buyerName: doc.buyerName,
    buyerPhone: doc.buyerPhone,
    saleType: doc.saleType,
    sharesCount: doc.sharesCount,
    unitId: typeof doc.unitId === 'number' ? doc.unitId : null,
    unitTitle: doc.unitTitle ?? '',
    floorNumber: typeof doc.floorNumber === 'number' ? doc.floorNumber : null,
    unitPriceApplied: doc.unitPriceApplied ?? 0,
    totalAmount: doc.totalAmount ?? 0,
    paidAmount: doc.paidAmount ?? 0,
    paymentStatus: doc.paymentStatus ?? 'pending',
    paymentSteps: Array.isArray(doc.paymentSteps)
      ? doc.paymentSteps.map((s, idx) => ({
          id: typeof s.id === 'number' ? s.id : idx + 1,
          stepNumber: typeof s.stepNumber === 'number' ? s.stepNumber : idx + 1,
          title: s.title ?? `مرحله ${idx + 1}`,
          amount: typeof s.amount === 'number' ? s.amount : 0,
          dueDateJalali: s.dueDateJalali ?? '',
          status: s.status === 'paid' ? 'paid' : 'pending',
          paidDateJalali: s.paidDateJalali ?? '',
          paidAmount: typeof s.paidAmount === 'number' ? s.paidAmount : 0,
          notes: s.notes ?? '',
          bankAccountId: typeof s.bankAccountId === 'number' ? s.bankAccountId : null,
          bankAccountName: s.bankAccountName ?? '',
          treasuryTransactionId:
            typeof s.treasuryTransactionId === 'number' ? s.treasuryTransactionId : null,
          treasurySyncedAmount:
            typeof s.treasurySyncedAmount === 'number' ? s.treasurySyncedAmount : 0,
          paymentMethod:
            s.paymentMethod === 'cash' ||
            s.paymentMethod === 'bank_transfer' ||
            s.paymentMethod === 'check'
              ? s.paymentMethod
              : s.status === 'pending'
                ? 'check'
                : 'bank_transfer',
          checkNumber: typeof s.checkNumber === 'string' ? s.checkNumber : '',
          linkedCheckId:
            typeof s.linkedCheckId === 'number' ? s.linkedCheckId : null,
        }))
      : [],
    bankAccountId: typeof doc.bankAccountId === 'number' ? doc.bankAccountId : null,
    bankAccountName: doc.bankAccountName ?? '',
    treasurySyncedAmount:
      typeof doc.treasurySyncedAmount === 'number' ? doc.treasurySyncedAmount : 0,
    treasuryTransactionId:
      typeof doc.treasuryTransactionId === 'number' ? doc.treasuryTransactionId : null,
    saleDateJalali: doc.saleDateJalali,
    buybackCommitmentDateJalali: doc.buybackCommitmentDateJalali ?? '',
    buybackAlarmDaysBefore:
      typeof doc.buybackAlarmDaysBefore === 'number' &&
      Number.isFinite(doc.buybackAlarmDaysBefore)
        ? doc.buybackAlarmDaysBefore
        : DEFAULT_BUYBACK_ALARM_DAYS,
    status: doc.status ?? 'active',
    notes: doc.notes ?? '',
    createdAt: doc.createdAt ? new Date(doc.createdAt).toISOString() : undefined,
    updatedAt: doc.updatedAt ? new Date(doc.updatedAt).toISOString() : undefined,
  };
}

export function serializeSellQueueEntry(
  doc: ProjectSellQueueEntryDoc
): ProjectSellQueueEntry {
  return {
    id: doc.id,
    builderId: doc.builderId,
    projectId: doc.projectId,
    sellerId: doc.sellerId,
    sellerName: doc.sellerName,
    sellerPhone: doc.sellerPhone ?? '',
    sourceOrderId:
      typeof doc.sourceOrderId === 'number' ? doc.sourceOrderId : null,
    unitId: typeof doc.unitId === 'number' ? doc.unitId : null,
    unitTitle: doc.unitTitle ?? '',
    sharesCount: doc.sharesCount ?? 0,
    askingPricePerSqm: doc.askingPricePerSqm ?? 0,
    askingTotalPrice: doc.askingTotalPrice ?? 0,
    commitmentDateJalali: doc.commitmentDateJalali ?? '',
    alarmDaysBefore:
      typeof doc.alarmDaysBefore === 'number' &&
      Number.isFinite(doc.alarmDaysBefore)
        ? doc.alarmDaysBefore
        : DEFAULT_BUYBACK_ALARM_DAYS,
    status: doc.status ?? 'waiting',
    requestedDateJalali: doc.requestedDateJalali,
    notes: doc.notes ?? '',
    createdAt: doc.createdAt ? new Date(doc.createdAt).toISOString() : undefined,
    updatedAt: doc.updatedAt ? new Date(doc.updatedAt).toISOString() : undefined,
  };
}

export function serializeWaitlistEntry(
  doc: ProjectWaitlistEntryDoc
): ProjectWaitlistEntry {
  return {
    id: doc.id,
    builderId: doc.builderId,
    projectId: doc.projectId,
    buyerId: doc.buyerId,
    buyerName: doc.buyerName,
    buyerPhone: doc.buyerPhone,
    interestType: doc.interestType ?? 'share',
    requestedShares:
      typeof doc.requestedShares === 'number' ? doc.requestedShares : null,
    preferredFloor:
      typeof doc.preferredFloor === 'number' ? doc.preferredFloor : null,
    preferredUnitId:
      typeof doc.preferredUnitId === 'number' ? doc.preferredUnitId : null,
    preferredUnitTitle: doc.preferredUnitTitle ?? '',
    maxBudget: typeof doc.maxBudget === 'number' ? doc.maxBudget : null,
    status: doc.status ?? 'waiting',
    convertedOrderId:
      typeof doc.convertedOrderId === 'number' ? doc.convertedOrderId : null,
    requestedDateJalali: doc.requestedDateJalali,
    notes: doc.notes ?? '',
    createdAt: doc.createdAt ? new Date(doc.createdAt).toISOString() : undefined,
    updatedAt: doc.updatedAt ? new Date(doc.updatedAt).toISOString() : undefined,
  };
}

async function requireBuilderProject(
  builderId: number,
  projectId: number
): Promise<Project> {
  const doc = await ProjectModel.findOne({
    userId: builderId,
    id: projectId,
  }).lean();
  if (!doc) {
    throw new SalesNotFoundError('پروژه موردنظر یافت نشد.');
  }
  return serializeProjectFromDoc(doc);
}

export async function getProjectSalesWorkspaceData(
  builderId: number
): Promise<ProjectSalesWorkspacePayload> {
  await connectToDatabase();
  const [ownedProjects, defaultBuyerCat] = await Promise.all([
    ProjectModel.find({ userId: builderId }).select('id').lean(),
    ensureDefaultBuyerCategory(builderId),
  ]);
  const ownedProjectIds = ownedProjects.map((p) => p.id);

  const [
    configDocs,
    unitDocs,
    buyerDocs,
    counterpartyDocs,
    counterpartyCategoryDocs,
    orderDocs,
    waitlistDocs,
    sellQueueDocs,
    latestVersionsMap,
  ] = await Promise.all([
    ProjectSaleConfigModel.find({ builderId }).sort({ projectId: 1 }).lean(),
    ProjectSaleUnitModel.find({ builderId })
      .sort({ floorNumber: 1, id: 1 })
      .lean(),
    ProjectBuyerAccountModel.find({ builderId }).sort({ id: -1 }).lean(),
    CounterpartyModel.find({ userId: builderId })
      .sort({ fullName: 1, id: -1 })
      .lean(),
    CounterpartyCategoryModel.find({ userId: builderId })
      .sort({ id: 1 })
      .lean(),
    ProjectShareOrderModel.find({ builderId }).sort({ id: -1 }).lean(),
    ProjectWaitlistEntryModel.find({ builderId }).sort({ id: -1 }).lean(),
    ProjectSellQueueEntryModel.find({ builderId }).sort({ id: -1 }).lean(),
    getLatestPricingVersionsByProjectIds(ownedProjectIds),
  ]);

  // Ensure any legacy ProjectBuyerAccount is linked to a Counterparty record
  const allCounterpartyDocs: CounterpartyDoc[] = [...counterpartyDocs];
  const cpById = new Map<number, CounterpartyDoc>();
  const cpByPhone = new Map<string, CounterpartyDoc>();
  const cpByName = new Map<string, CounterpartyDoc>();
  for (const cp of allCounterpartyDocs) {
    cpById.set(cp.id, cp);
    if (cp.phone) cpByPhone.set(normalizePhoneNumber(cp.phone), cp);
    cpByName.set(cp.fullName.trim().toLowerCase(), cp);
  }

  let backfilledAnyCounterparty = false;
  for (const buyer of buyerDocs) {
    let linked =
      typeof buyer.counterpartyId === 'number'
        ? cpById.get(buyer.counterpartyId) ?? null
        : null;
    if (!linked && buyer.phone) {
      linked = cpByPhone.get(normalizePhoneNumber(buyer.phone)) ?? null;
    }
    if (!linked) {
      linked = cpByName.get(buyer.fullName.trim().toLowerCase()) ?? null;
    }
    if (!linked) {
      const cpSeq = await getNextSequence('counterparties');
      const createdCp = await CounterpartyModel.create({
        id: cpSeq,
        userId: builderId,
        fullName: buyer.fullName,
        phone: buyer.phone,
        birthdayJalali: buyer.birthdayJalali ?? '',
        address: buyer.address ?? '',
        nationalId: buyer.nationalId ?? '',
        description: buyer.notes ?? '',
        categoryId: defaultBuyerCat.id,
        categoryName: defaultBuyerCat.name,
      });
      linked = createdCp.toObject();
      cpById.set(linked.id, linked);
      if (linked.phone) cpByPhone.set(normalizePhoneNumber(linked.phone), linked);
      cpByName.set(linked.fullName.trim().toLowerCase(), linked);
      allCounterpartyDocs.push(linked);
      backfilledAnyCounterparty = true;
    }
    if (buyer.counterpartyId !== linked.id) {
      buyer.counterpartyId = linked.id;
      await ProjectBuyerAccountModel.updateOne(
        { builderId, id: buyer.id },
        { $set: { counterpartyId: linked.id } }
      ).catch(() => {});
    }
  }

  if (backfilledAnyCounterparty) {
    allCounterpartyDocs.sort((a, b) =>
      a.fullName.localeCompare(b.fullName, 'fa')
    );
  }

  return {
    configs: configDocs.map(serializeSaleConfig),
    units: unitDocs.map(serializeSaleUnit),
    buyers: buyerDocs.map((doc) =>
      serializeBuyerAccount(
        doc,
        typeof doc.counterpartyId === 'number'
          ? cpById.get(doc.counterpartyId) ?? null
          : null
      )
    ),
    counterparties: allCounterpartyDocs.map(serializeCounterpartyForSales),
    counterpartyCategories: counterpartyCategoryDocs.map(
      serializeCounterpartyCategoryForSales
    ),
    orders: orderDocs.map(serializeShareOrder),
    waitlist: waitlistDocs.map(serializeWaitlistEntry),
    sellQueue: sellQueueDocs.map(serializeSellQueueEntry),
    latestVersions: Array.from(latestVersionsMap.values()),
  };
}

export async function updateProjectSaleInterestSettings(params: {
  builderId: number;
  projectId: number;
  interestPercent: number;
  followLatestVersion?: boolean;
}): Promise<ProjectSaleConfig> {
  await connectToDatabase();
  const project = await requireBuilderProject(params.builderId, params.projectId);

  if (
    typeof params.interestPercent !== 'number' ||
    !Number.isFinite(params.interestPercent) ||
    params.interestPercent < 0 ||
    params.interestPercent > 1000
  ) {
    throw new SalesValidationError(
      'درصد سود مورد نظر باید عددی بین ۰ تا ۱۰۰۰ درصد باشد.'
    );
  }
  const cleanInterest = Math.round(params.interestPercent * 100) / 100;

  const [existing, latestMap] = await Promise.all([
    ProjectSaleConfigModel.findOne({
      builderId: params.builderId,
      projectId: params.projectId,
    }).lean(),
    getLatestPricingVersionsByProjectIds([params.projectId]),
  ]);

  const latestVersion = latestMap.get(params.projectId) ?? null;

  if (existing) {
    const updateSet: Record<string, unknown> = {
      interestPercent: cleanInterest,
    };
    if (typeof params.followLatestVersion === 'boolean') {
      updateSet.followLatestVersion = params.followLatestVersion;
      if (params.followLatestVersion && latestVersion) {
        const synced = resolveEffectiveProjectSaleConfig(
          project,
          {
            ...serializeSaleConfig(existing),
            interestPercent: cleanInterest,
            followLatestVersion: true,
          },
          params.builderId,
          latestVersion
        );
        updateSet.shareUnitPrice = synced.shareUnitPrice;
        updateSet.floorPrices = synced.floorPrices;
      }
    }
    const updated = await ProjectSaleConfigModel.findOneAndUpdate(
      { builderId: params.builderId, projectId: params.projectId },
      { $set: updateSet },
      { returnDocument: 'after' }
    ).lean();
    if (!updated) {
      throw new Error('به‌روزرسانی درصد سود انجام نشد.');
    }
    return serializeSaleConfig(updated);
  }

  const effective = resolveEffectiveProjectSaleConfig(
    project,
    null,
    params.builderId,
    latestVersion
  );
  const id = await getNextSequence('project_sale_configs');
  const created = await ProjectSaleConfigModel.create({
    id,
    builderId: params.builderId,
    projectId: params.projectId,
    salesEnabled: effective.salesEnabled,
    totalShares: effective.totalShares,
    shareUnitPrice: effective.shareUnitPrice,
    interestPercent: cleanInterest,
    followLatestVersion:
      typeof params.followLatestVersion === 'boolean'
        ? params.followLatestVersion
        : true,
    defaultUnitAreaSqm: effective.defaultUnitAreaSqm,
    floorPrices: effective.floorPrices,
    notes: '',
  });
  return serializeSaleConfig(created.toObject());
}

export async function upsertProjectSaleConfig(params: {
  builderId: number;
  projectId: number;
  rawInput: Record<string, unknown>;
  syncAvailableUnitsFromFloorPrices?: boolean;
}): Promise<{ config: ProjectSaleConfig; updatedUnitsCount: number }> {
  await connectToDatabase();
  const project = await requireBuilderProject(params.builderId, params.projectId);

  const validated = validateSaleConfigInput(params.rawInput);
  if (!validated.valid || !validated.data) {
    throw new SalesValidationError(
      validated.error ?? 'تنظیمات فروش پروژه معتبر نیست.'
    );
  }

  const [unitsDocs, ordersDocs, latestVersionsMap] = await Promise.all([
    ProjectSaleUnitModel.find({
      builderId: params.builderId,
      projectId: params.projectId,
    }).lean(),
    ProjectShareOrderModel.find({
      builderId: params.builderId,
      projectId: params.projectId,
    }).lean(),
    getLatestPricingVersionsByProjectIds([params.projectId]),
  ]);

  const latestVersion = latestVersionsMap.get(params.projectId) ?? null;

  const currentSummary = computeProjectSalesSummary({
    project,
    config: null,
    units: unitsDocs.map(serializeSaleUnit),
    orders: ordersDocs.map(serializeShareOrder),
    waitlist: [],
    buyers: [],
    latestVersion,
  });

  if (validated.data.totalShares < currentSummary.totalSharesSold) {
    throw new SalesConflictError(
      `کل سهام نمی‌تواند کمتر از سهام فروخته‌شده فعلی (${currentSummary.totalSharesSold}) باشد.`
    );
  }

  const effectiveConfig = resolveEffectiveProjectSaleConfig(
    project,
    {
      ...validated.data,
      builderId: params.builderId,
      projectId: params.projectId,
    },
    params.builderId,
    latestVersion
  );

  const dataToSave = {
    salesEnabled: effectiveConfig.salesEnabled,
    totalShares: effectiveConfig.totalShares,
    shareUnitPrice: effectiveConfig.shareUnitPrice,
    interestPercent: effectiveConfig.interestPercent,
    followLatestVersion: effectiveConfig.followLatestVersion !== false,
    defaultUnitAreaSqm: effectiveConfig.defaultUnitAreaSqm,
    floorPrices: effectiveConfig.floorPrices,
    notes: validated.data.notes,
  };

  const existing = await ProjectSaleConfigModel.findOne({
    builderId: params.builderId,
    projectId: params.projectId,
  }).lean();

  let savedDoc: ProjectSaleConfigDoc | null = null;
  if (existing) {
    savedDoc = await ProjectSaleConfigModel.findOneAndUpdate(
      { builderId: params.builderId, projectId: params.projectId },
      { $set: dataToSave },
      { returnDocument: 'after' }
    ).lean();
  } else {
    const id = await getNextSequence('project_sale_configs');
    const created = await ProjectSaleConfigModel.create({
      id,
      builderId: params.builderId,
      projectId: params.projectId,
      ...dataToSave,
    });
    savedDoc = created.toObject();
  }

  let updatedUnitsCount = 0;
  if (
    params.syncAvailableUnitsFromFloorPrices &&
    dataToSave.floorPrices.length > 0
  ) {
    const floorRateMap = new Map<number, number>();
    for (const fp of dataToSave.floorPrices) {
      if (fp.pricePerSqm > 0) {
        floorRateMap.set(fp.floorNumber, fp.pricePerSqm);
      }
    }
    for (const unit of unitsDocs) {
      if (unit.status !== 'available') continue;
      const rate = floorRateMap.get(unit.floorNumber);
      if (rate && rate > 0) {
        const nextPrice = Math.round(unit.areaSqm * rate);
        await ProjectSaleUnitModel.updateOne(
          { builderId: params.builderId, id: unit.id, status: 'available' },
          { $set: { fixedPrice: nextPrice } }
        );
        updatedUnitsCount += 1;
      }
    }
  }

  if (!savedDoc) {
    throw new Error('ذخیره تنظیمات فروش پروژه انجام نشد.');
  }

  return {
    config: serializeSaleConfig(savedDoc),
    updatedUnitsCount,
  };
}

export async function generateProjectUnitsFromSpecs(
  builderId: number,
  projectId: number,
  options?: {
    customUnits?: unknown;
    syncTotalShares?: boolean;
  }
): Promise<ProjectSaleUnit[]> {
  await connectToDatabase();
  const project = await requireBuilderProject(builderId, projectId);

  const existingUnits = await ProjectSaleUnitModel.find({
    builderId,
    projectId,
  })
    .sort({ floorNumber: 1, id: 1 })
    .lean();

  if (existingUnits.length > 0) {
    throw new SalesConflictError(
      'برای این پروژه از قبل واحد تعریف شده است. می‌توانید از دکمه تنظیم متراژ واحدها استفاده کنید.'
    );
  }

  const [configDoc, latestVersionsMap] = await Promise.all([
    ProjectSaleConfigModel.findOne({
      builderId,
      projectId,
    }).lean(),
    getLatestPricingVersionsByProjectIds([projectId]),
  ]);
  const latestVersion = latestVersionsMap.get(projectId) ?? null;

  const effectiveConfig = resolveEffectiveProjectSaleConfig(
    project,
    configDoc ? serializeSaleConfig(configDoc) : null,
    builderId,
    latestVersion
  );

  let unitsToInsert: Array<
    Omit<ProjectSaleUnit, 'id' | 'createdAt' | 'updatedAt'>
  > = [];
  let sumShareEquivalent = effectiveConfig.totalShares;

  if (options?.customUnits !== undefined && options.customUnits !== null) {
    const validatedBulk = validateBulkUnitsInput(options.customUnits);
    if (!validatedBulk.valid || !validatedBulk.items) {
      throw new SalesValidationError(
        validatedBulk.error ?? 'اطلاعات متراژ واحدها معتبر نیست.'
      );
    }
    sumShareEquivalent =
      validatedBulk.totalShareEquivalent ?? effectiveConfig.totalShares;
    unitsToInsert = validatedBulk.items.map((item) => ({
      builderId,
      projectId,
      unitCode: item.unitCode,
      title: item.title,
      floorNumber: item.floorNumber,
      areaSqm: item.areaSqm,
      shareEquivalent: item.shareEquivalent,
      fixedPrice:
        item.fixedPrice > 0
          ? item.fixedPrice
          : getUnitEffectivePrice(
              {
                fixedPrice: 0,
                areaSqm: item.areaSqm,
                floorNumber: item.floorNumber,
                autoPriceFromVersion: true,
                status: 'available',
              },
              effectiveConfig
            ),
      autoPriceFromVersion:
        typeof item.autoPriceFromVersion === 'boolean'
          ? item.autoPriceFromVersion
          : item.fixedPrice <= 0,
      status: item.status === 'reserved' ? 'reserved' : 'available',
      buyerId: null,
      soldDateJalali: '',
      notes: item.notes,
    }));
  } else {
    unitsToInsert = generateScaffoldUnitsForProject({
      project,
      config: effectiveConfig,
      builderId,
    });
    sumShareEquivalent = unitsToInsert.reduce(
      (acc, u) => acc + u.shareEquivalent,
      0
    );
  }

  const targetTotalShares = options?.syncTotalShares
    ? Math.max(1, sumShareEquivalent)
    : effectiveConfig.totalShares;

  if (!configDoc) {
    const cfgId = await getNextSequence('project_sale_configs');
    await ProjectSaleConfigModel.create({
      id: cfgId,
      builderId,
      projectId,
      salesEnabled: effectiveConfig.salesEnabled,
      totalShares: targetTotalShares,
      shareUnitPrice: effectiveConfig.shareUnitPrice,
      interestPercent: effectiveConfig.interestPercent,
      followLatestVersion: effectiveConfig.followLatestVersion !== false,
      defaultUnitAreaSqm: effectiveConfig.defaultUnitAreaSqm,
      floorPrices: effectiveConfig.floorPrices,
      notes: '',
    });
  } else if (options?.syncTotalShares) {
    const orderDocs = await ProjectShareOrderModel.find({
      builderId,
      projectId,
      status: 'active',
    }).lean();
    const soldShares = orderDocs.reduce((acc, o) => acc + o.sharesCount, 0);
    if (targetTotalShares < soldShares) {
      throw new SalesConflictError(
        `مجموع سهام واحدها (${targetTotalShares}) نمی‌تواند کمتر از سهام فروخته‌شده فعلی (${soldShares}) باشد.`
      );
    }
    await ProjectSaleConfigModel.updateOne(
      { builderId, projectId },
      { $set: { totalShares: targetTotalShares } }
    );
  }

  if (unitsToInsert.length === 0) return [];

  const firstId = await getNextSequenceRange(
    'project_sale_units',
    unitsToInsert.length
  );

  const docsToInsert = unitsToInsert.map((item, idx) => ({
    ...item,
    id: firstId + idx,
  }));

  const inserted = await ProjectSaleUnitModel.insertMany(docsToInsert);
  return inserted.map((doc) => serializeSaleUnit(doc.toObject()));
}

export async function bulkUpdateProjectSaleUnits(params: {
  builderId: number;
  projectId: number;
  rawUnits: unknown;
  syncTotalShares?: boolean;
}): Promise<{ units: ProjectSaleUnit[]; totalShares: number }> {
  await connectToDatabase();
  const project = await requireBuilderProject(params.builderId, params.projectId);

  const validated = validateBulkUnitsInput(params.rawUnits);
  if (!validated.valid || !validated.items) {
    throw new SalesValidationError(
      validated.error ?? 'اطلاعات واحدها معتبر نیست.'
    );
  }

  const [existingDocs, configDoc, orderDocs, latestVersionsMap] = await Promise.all([
    ProjectSaleUnitModel.find({
      builderId: params.builderId,
      projectId: params.projectId,
    }).lean(),
    ProjectSaleConfigModel.findOne({
      builderId: params.builderId,
      projectId: params.projectId,
    }).lean(),
    ProjectShareOrderModel.find({
      builderId: params.builderId,
      projectId: params.projectId,
    }).lean(),
    getLatestPricingVersionsByProjectIds([params.projectId]),
  ]);

  const latestVersion = latestVersionsMap.get(params.projectId) ?? null;

  const effectiveConfig = resolveEffectiveProjectSaleConfig(
    project,
    configDoc ? serializeSaleConfig(configDoc) : null,
    params.builderId,
    latestVersion
  );

  const existingById = new Map<number, ProjectSaleUnitDoc>();
  for (const doc of existingDocs) {
    existingById.set(doc.id, doc);
  }

  const newItems = validated.items.filter((i) => i.id === null);
  const firstNewId =
    newItems.length > 0
      ? await getNextSequenceRange('project_sale_units', newItems.length)
      : 0;
  let newIdCursor = firstNewId;

  const updatedUnitShareMap = new Map<number, number>();
  for (const doc of existingDocs) {
    updatedUnitShareMap.set(doc.id, doc.shareEquivalent);
  }

  let newAddedShares = 0;
  const ops: Promise<unknown>[] = [];

  const activeShareSoldByUnit = new Map<number, number>();
  for (const ord of orderDocs) {
    if (ord.status !== 'canceled' && ord.saleType === 'share' && typeof ord.unitId === 'number') {
      activeShareSoldByUnit.set(
        ord.unitId,
        (activeShareSoldByUnit.get(ord.unitId) ?? 0) + (ord.sharesCount || 0)
      );
    }
  }

  for (const item of validated.items) {
    if (item.id !== null) {
      const existing = existingById.get(item.id);
      if (!existing) {
        throw new SalesNotFoundError(`واحد با شناسه ${item.id} یافت نشد.`);
      }
      if (existing.status === 'sold') {
        // Keep sold units immutable
        continue;
      }
      const soldSharesOnUnit = activeShareSoldByUnit.get(item.id) ?? 0;
      if (soldSharesOnUnit > 0 && item.shareEquivalent < soldSharesOnUnit) {
        throw new SalesConflictError(
          `سهام معادل «${existing.title}» نمی‌تواند کمتر از سهام فروخته‌شده فعلی آن (${soldSharesOnUnit} سهم) باشد.`
        );
      }
      const nextStatus = item.status === 'reserved' ? 'reserved' : 'available';
      updatedUnitShareMap.set(item.id, item.shareEquivalent);
      const isAuto =
        typeof item.autoPriceFromVersion === 'boolean'
          ? item.autoPriceFromVersion
          : item.fixedPrice <= 0;
      const computedPrice =
        item.fixedPrice > 0
          ? item.fixedPrice
          : getUnitEffectivePrice(
              {
                fixedPrice: 0,
                areaSqm: item.areaSqm,
                floorNumber: item.floorNumber,
                autoPriceFromVersion: true,
                status: nextStatus,
              },
              effectiveConfig
            );
      ops.push(
        ProjectSaleUnitModel.updateOne(
          {
            builderId: params.builderId,
            projectId: params.projectId,
            id: item.id,
            status: { $ne: 'sold' },
          },
          {
            $set: {
              unitCode: item.unitCode,
              title: item.title,
              floorNumber: item.floorNumber,
              areaSqm: item.areaSqm,
              shareEquivalent: item.shareEquivalent,
              fixedPrice: computedPrice,
              autoPriceFromVersion: isAuto,
              status: nextStatus,
              notes: item.notes,
            },
          }
        )
      );
    } else {
      const id = newIdCursor++;
      newAddedShares += item.shareEquivalent;
      const isAuto =
        typeof item.autoPriceFromVersion === 'boolean'
          ? item.autoPriceFromVersion
          : item.fixedPrice <= 0;
      const computedPrice =
        item.fixedPrice > 0
          ? item.fixedPrice
          : getUnitEffectivePrice(
              {
                fixedPrice: 0,
                areaSqm: item.areaSqm,
                floorNumber: item.floorNumber,
                autoPriceFromVersion: true,
                status: 'available',
              },
              effectiveConfig
            );
      ops.push(
        ProjectSaleUnitModel.create({
          id,
          builderId: params.builderId,
          projectId: params.projectId,
          unitCode: item.unitCode,
          title: item.title,
          floorNumber: item.floorNumber,
          areaSqm: item.areaSqm,
          shareEquivalent: item.shareEquivalent,
          fixedPrice: computedPrice,
          autoPriceFromVersion: isAuto,
          status: item.status === 'reserved' ? 'reserved' : 'available',
          buyerId: null,
          soldDateJalali: '',
          notes: item.notes,
        })
      );
    }
  }

  let nextTotalShares = effectiveConfig.totalShares;
  if (params.syncTotalShares) {
    const sumFromAllUnits =
      Array.from(updatedUnitShareMap.values()).reduce((a, b) => a + b, 0) +
      newAddedShares;
    const activeOrders = orderDocs.map(serializeShareOrder);
    const currentSummary = computeProjectSalesSummary({
      project,
      config: effectiveConfig,
      units: existingDocs.map(serializeSaleUnit),
      orders: activeOrders,
      waitlist: [],
      buyers: [],
      latestVersion,
    });
    if (sumFromAllUnits < currentSummary.totalSharesSold) {
      throw new SalesConflictError(
        `مجموع سهام واحدها (${sumFromAllUnits}) نمی‌تواند کمتر از سهام فروخته‌شده فعلی (${currentSummary.totalSharesSold}) باشد.`
      );
    }
    nextTotalShares = Math.max(1, sumFromAllUnits);
  }

  await Promise.all(ops);

  if (params.syncTotalShares) {
    if (configDoc) {
      await ProjectSaleConfigModel.updateOne(
        { builderId: params.builderId, projectId: params.projectId },
        { $set: { totalShares: nextTotalShares } }
      );
    } else {
      const cfgId = await getNextSequence('project_sale_configs');
      await ProjectSaleConfigModel.create({
        id: cfgId,
        builderId: params.builderId,
        projectId: params.projectId,
        salesEnabled: effectiveConfig.salesEnabled,
        totalShares: nextTotalShares,
        shareUnitPrice: effectiveConfig.shareUnitPrice,
        interestPercent: effectiveConfig.interestPercent,
        followLatestVersion: effectiveConfig.followLatestVersion !== false,
        defaultUnitAreaSqm: effectiveConfig.defaultUnitAreaSqm,
        floorPrices: effectiveConfig.floorPrices,
        notes: '',
      });
    }
  }

  const freshUnits = await ProjectSaleUnitModel.find({
    builderId: params.builderId,
    projectId: params.projectId,
  })
    .sort({ floorNumber: 1, id: 1 })
    .lean();

  return {
    units: freshUnits.map(serializeSaleUnit),
    totalShares: nextTotalShares,
  };
}

export async function createProjectSaleUnit(params: {
  builderId: number;
  projectId: number;
  rawInput: Record<string, unknown>;
}): Promise<ProjectSaleUnit> {
  await connectToDatabase();
  const project = await requireBuilderProject(params.builderId, params.projectId);
  const validated = validateSaleUnitInput(params.rawInput);
  if (!validated.valid || !validated.data) {
    throw new SalesValidationError(
      validated.error ?? 'اطلاعات واحد معتبر نیست.'
    );
  }

  const [configDoc, latestVersionsMap] = await Promise.all([
    ProjectSaleConfigModel.findOne({
      builderId: params.builderId,
      projectId: params.projectId,
    }).lean(),
    getLatestPricingVersionsByProjectIds([params.projectId]),
  ]);
  const effectiveConfig = resolveEffectiveProjectSaleConfig(
    project,
    configDoc ? serializeSaleConfig(configDoc) : null,
    params.builderId,
    latestVersionsMap.get(params.projectId) ?? null
  );

  const isAuto =
    typeof validated.data.autoPriceFromVersion === 'boolean'
      ? validated.data.autoPriceFromVersion
      : validated.data.fixedPrice <= 0;

  const computedPrice =
    validated.data.fixedPrice > 0
      ? validated.data.fixedPrice
      : getUnitEffectivePrice(
          {
            fixedPrice: 0,
            areaSqm: validated.data.areaSqm,
            floorNumber: validated.data.floorNumber,
            autoPriceFromVersion: true,
            status: 'available',
          },
          effectiveConfig
        );

  const id = await getNextSequence('project_sale_units');
  const created = await ProjectSaleUnitModel.create({
    id,
    builderId: params.builderId,
    projectId: params.projectId,
    unitCode: validated.data.unitCode,
    title: validated.data.title,
    floorNumber: validated.data.floorNumber,
    areaSqm: validated.data.areaSqm,
    shareEquivalent: validated.data.shareEquivalent,
    fixedPrice: computedPrice,
    autoPriceFromVersion: isAuto,
    status: validated.data.status === 'reserved' ? 'reserved' : 'available',
    buyerId: null,
    soldDateJalali: '',
    notes: validated.data.notes,
  });

  return serializeSaleUnit(created.toObject());
}

export async function updateProjectSaleUnit(params: {
  builderId: number;
  projectId: number;
  unitId: number;
  rawInput: Record<string, unknown>;
}): Promise<ProjectSaleUnit> {
  await connectToDatabase();
  const project = await requireBuilderProject(params.builderId, params.projectId);

  const existing = await ProjectSaleUnitModel.findOne({
    builderId: params.builderId,
    projectId: params.projectId,
    id: params.unitId,
  }).lean();
  if (!existing) {
    throw new SalesNotFoundError('واحد موردنظر یافت نشد.');
  }

  const validated = validateSaleUnitInput(params.rawInput);
  if (!validated.valid || !validated.data) {
    throw new SalesValidationError(
      validated.error ?? 'اطلاعات واحد معتبر نیست.'
    );
  }

  if (existing.status === 'sold') {
    throw new SalesConflictError(
      'واحد فروخته‌شده را نمی‌توان مستقیماً تغییر وضعیت یا متراژ داد؛ ابتدا قرارداد فروش آن را مدیریت کنید.'
    );
  }

  const activeUnitShareOrders = await ProjectShareOrderModel.find({
    builderId: params.builderId,
    projectId: params.projectId,
    unitId: params.unitId,
    saleType: 'share',
    status: 'active',
  }).lean();
  const soldSharesOnUnit = activeUnitShareOrders.reduce(
    (sum, o) => sum + (o.sharesCount || 0),
    0
  );
  if (soldSharesOnUnit > 0 && validated.data.shareEquivalent < soldSharesOnUnit) {
    throw new SalesConflictError(
      `برای «${existing.title}» تاکنون ${soldSharesOnUnit} سهم فروخته شده است؛ سهام معادل نمی‌تواند کمتر از این مقدار باشد.`
    );
  }

  const [configDoc, latestVersionsMap] = await Promise.all([
    ProjectSaleConfigModel.findOne({
      builderId: params.builderId,
      projectId: params.projectId,
    }).lean(),
    getLatestPricingVersionsByProjectIds([params.projectId]),
  ]);
  const effectiveConfig = resolveEffectiveProjectSaleConfig(
    project,
    configDoc ? serializeSaleConfig(configDoc) : null,
    params.builderId,
    latestVersionsMap.get(params.projectId) ?? null
  );

  const nextStatus =
    validated.data.status === 'reserved' ? 'reserved' : 'available';

  const isAuto =
    typeof validated.data.autoPriceFromVersion === 'boolean'
      ? validated.data.autoPriceFromVersion
      : Boolean(existing.autoPriceFromVersion);

  const computedPrice =
    validated.data.fixedPrice > 0
      ? validated.data.fixedPrice
      : getUnitEffectivePrice(
          {
            fixedPrice: 0,
            areaSqm: validated.data.areaSqm,
            floorNumber: validated.data.floorNumber,
            autoPriceFromVersion: true,
            status: nextStatus,
          },
          effectiveConfig
        );

  const updated = await ProjectSaleUnitModel.findOneAndUpdate(
    {
      builderId: params.builderId,
      projectId: params.projectId,
      id: params.unitId,
    },
    {
      $set: {
        unitCode: validated.data.unitCode,
        title: validated.data.title,
        floorNumber: validated.data.floorNumber,
        areaSqm: validated.data.areaSqm,
        shareEquivalent: validated.data.shareEquivalent,
        fixedPrice: computedPrice,
        autoPriceFromVersion: isAuto,
        status: nextStatus,
        notes: validated.data.notes,
      },
    },
    { returnDocument: 'after' }
  ).lean();

  if (!updated) {
    throw new SalesNotFoundError('واحد موردنظر یافت نشد.');
  }
  return serializeSaleUnit(updated);
}

export async function deleteProjectSaleUnit(params: {
  builderId: number;
  projectId: number;
  unitId: number;
}): Promise<void> {
  await connectToDatabase();
  const unit = await ProjectSaleUnitModel.findOne({
    builderId: params.builderId,
    projectId: params.projectId,
    id: params.unitId,
  }).lean();
  if (!unit) {
    throw new SalesNotFoundError('واحد موردنظر یافت نشد.');
  }
  if (unit.status === 'sold') {
    throw new SalesConflictError(
      'واحد فروخته‌شده قابل حذف نیست. ابتدا سفارش فروش مرتبط را لغو کنید.'
    );
  }
  const activeOrder = await ProjectShareOrderModel.findOne({
    builderId: params.builderId,
    projectId: params.projectId,
    unitId: params.unitId,
    status: 'active',
  }).lean();
  if (activeOrder) {
    throw new SalesConflictError('برای این واحد قرارداد فروش فعال ثبت شده است.');
  }

  await ProjectSaleUnitModel.deleteOne({
    builderId: params.builderId,
    projectId: params.projectId,
    id: params.unitId,
  });
}

async function resolveOrCreateBuyer(params: {
  builderId: number;
  buyerId?: number | null;
  counterpartyId?: number | null;
  fallbackPhone?: string | null;
  buyerInput?: Record<string, unknown> | null;
}): Promise<ProjectBuyerAccount> {
  if (typeof params.counterpartyId === 'number' && params.counterpartyId > 0) {
    const cp = await CounterpartyModel.findOne({
      userId: params.builderId,
      id: params.counterpartyId,
    }).lean();
    if (!cp) {
      throw new SalesNotFoundError('طرف‌حساب انتخاب‌شده یافت نشد.');
    }

    const rawPhone =
      (cp.phone && cp.phone.trim()) ||
      (typeof params.fallbackPhone === 'string'
        ? params.fallbackPhone.trim()
        : '');
    const normalizedPhone = normalizePhoneNumber(rawPhone);
    if (!/^\d{8,15}$/.test(normalizedPhone)) {
      throw new SalesValidationError(
        `برای «${cp.fullName}» شماره تماس معتبری ثبت نشده است. لطفاً شماره تماس را وارد کنید.`
      );
    }

    if (!cp.phone || normalizePhoneNumber(cp.phone) !== normalizedPhone) {
      await CounterpartyModel.updateOne(
        { userId: params.builderId, id: cp.id },
        { $set: { phone: normalizedPhone } }
      ).catch(() => {});
      cp.phone = normalizedPhone;
    }

    const existingByCp = await ProjectBuyerAccountModel.findOne({
      builderId: params.builderId,
      counterpartyId: cp.id,
    }).lean();
    if (existingByCp) {
      const updated = await ProjectBuyerAccountModel.findOneAndUpdate(
        { builderId: params.builderId, id: existingByCp.id },
        {
          $set: {
            fullName: cp.fullName,
            phone: normalizedPhone,
            birthdayJalali: cp.birthdayJalali ?? existingByCp.birthdayJalali ?? '',
            address: cp.address ?? existingByCp.address ?? '',
            nationalId: cp.nationalId ?? existingByCp.nationalId ?? '',
            notes: cp.description || existingByCp.notes || '',
          },
        },
        { returnDocument: 'after' }
      ).lean();
      return serializeBuyerAccount(updated ?? existingByCp, cp);
    }

    const existingByPhone = await ProjectBuyerAccountModel.findOne({
      builderId: params.builderId,
      phone: normalizedPhone,
    }).lean();
    if (existingByPhone) {
      const updated = await ProjectBuyerAccountModel.findOneAndUpdate(
        { builderId: params.builderId, id: existingByPhone.id },
        {
          $set: {
            counterpartyId: cp.id,
            fullName: cp.fullName,
            birthdayJalali: cp.birthdayJalali ?? existingByPhone.birthdayJalali ?? '',
            address: cp.address ?? existingByPhone.address ?? '',
            nationalId: cp.nationalId ?? existingByPhone.nationalId ?? '',
            notes: cp.description || existingByPhone.notes || '',
          },
        },
        { returnDocument: 'after' }
      ).lean();
      return serializeBuyerAccount(updated ?? existingByPhone, cp);
    }

    const id = await getNextSequence('project_buyer_accounts');
    const created = await ProjectBuyerAccountModel.create({
      id,
      builderId: params.builderId,
      counterpartyId: cp.id,
      fullName: cp.fullName,
      phone: normalizedPhone,
      birthdayJalali: cp.birthdayJalali ?? '',
      address: cp.address ?? '',
      nationalId: cp.nationalId ?? '',
      notes: cp.description ?? '',
    });
    return serializeBuyerAccount(created.toObject(), cp);
  }

  if (typeof params.buyerId === 'number' && params.buyerId > 0) {
    const existingById = await ProjectBuyerAccountModel.findOne({
      builderId: params.builderId,
      id: params.buyerId,
    }).lean();
    if (!existingById) {
      throw new SalesNotFoundError('حساب خریدار انتخاب‌شده یافت نشد.');
    }
    const linkedCp = existingById.counterpartyId
      ? await CounterpartyModel.findOne({
          userId: params.builderId,
          id: existingById.counterpartyId,
        }).lean()
      : null;
    return serializeBuyerAccount(existingById, linkedCp);
  }

  if (!params.buyerInput) {
    throw new SalesValidationError(
      'انتخاب طرف‌حساب یا وارد کردن نام کامل و شماره تماس الزامی است.'
    );
  }

  const validated = validateBuyerInput(params.buyerInput);
  if (!validated.valid || !validated.data) {
    throw new SalesValidationError(
      validated.error ?? 'اطلاعات خریدار معتبر نیست.'
    );
  }

  const existingByPhone = await ProjectBuyerAccountModel.findOne({
    builderId: params.builderId,
    phone: validated.data.phone,
  }).lean();
  if (existingByPhone) {
    if (
      validated.data.fullName &&
      validated.data.fullName !== existingByPhone.fullName
    ) {
      const updated = await ProjectBuyerAccountModel.findOneAndUpdate(
        { builderId: params.builderId, id: existingByPhone.id },
        {
          $set: {
            fullName: validated.data.fullName,
            birthdayJalali: validated.data.birthdayJalali || existingByPhone.birthdayJalali,
            address: validated.data.address || existingByPhone.address,
            nationalId: validated.data.nationalId || existingByPhone.nationalId,
            notes: validated.data.notes || existingByPhone.notes,
          },
        },
        { returnDocument: 'after' }
      ).lean();
      if (updated) {
        if (updated.counterpartyId) {
          await CounterpartyModel.updateOne(
            { userId: params.builderId, id: updated.counterpartyId },
            {
              $set: {
                fullName: updated.fullName,
                birthdayJalali: updated.birthdayJalali,
                address: updated.address,
                nationalId: updated.nationalId,
                description: updated.notes,
              },
            }
          ).catch(() => {});
        }
        return serializeBuyerAccount(updated);
      }
    }
    return serializeBuyerAccount(existingByPhone);
  }

  // Ensure default [32mخریدار[0m category exists in CounterpartyCategory
  let buyerCategory = await CounterpartyCategoryModel.findOne({
    userId: params.builderId,
    name: DEFAULT_BUYER_CATEGORY_NAME,
  }).lean();

  if (!buyerCategory) {
    const catSeq = await getNextSequence('counterpartyCategories');
    buyerCategory = await CounterpartyCategoryModel.create({
      id: catSeq,
      userId: params.builderId,
      name: DEFAULT_BUYER_CATEGORY_NAME,
      description: 'خریداران و سهامداران پروژه‌های ساختمانی',
    });
  }

  // Check if counterparty with this phone already exists
  let counterparty = await CounterpartyModel.findOne({
    userId: params.builderId,
    phone: validated.data.phone,
  }).lean();

  if (!counterparty) {
    const cpSeq = await getNextSequence('counterparties');
    counterparty = await CounterpartyModel.create({
      id: cpSeq,
      userId: params.builderId,
      fullName: validated.data.fullName,
      phone: validated.data.phone,
      birthdayJalali: validated.data.birthdayJalali,
      address: validated.data.address,
      nationalId: validated.data.nationalId,
      description: validated.data.notes,
      categoryId: buyerCategory.id,
      categoryName: buyerCategory.name,
    });
  }

  const id = await getNextSequence('project_buyer_accounts');
  try {
    const created = await ProjectBuyerAccountModel.create({
      id,
      builderId: params.builderId,
      counterpartyId: counterparty.id,
      fullName: validated.data.fullName,
      phone: validated.data.phone,
      birthdayJalali: validated.data.birthdayJalali,
      address: validated.data.address,
      nationalId: validated.data.nationalId,
      notes: validated.data.notes,
    });
    return serializeBuyerAccount(created.toObject());
  } catch (error: unknown) {
    if (
      error &&
      typeof error === 'object' &&
      'code' in error &&
      (error as { code?: number }).code === 11000
    ) {
      const raceFound = await ProjectBuyerAccountModel.findOne({
        builderId: params.builderId,
        phone: validated.data.phone,
      }).lean();
      if (raceFound) return serializeBuyerAccount(raceFound);
    }
    throw error;
  }
}

export async function createBuyerAccount(
  builderId: number,
  rawInput: Record<string, unknown>
): Promise<ProjectBuyerAccount> {
  await connectToDatabase();
  const validated = validateBuyerInput(rawInput);
  if (!validated.valid || !validated.data) {
    throw new SalesValidationError(
      validated.error ?? 'اطلاعات خریدار معتبر نیست.'
    );
  }

  const conflict = await ProjectBuyerAccountModel.findOne({
    builderId,
    phone: validated.data.phone,
  }).lean();
  if (conflict) {
    throw new SalesConflictError(
      `حساب کاربری با شماره تماس ${validated.data.phone} (${conflict.fullName}) از قبل وجود دارد.`
    );
  }

  let buyerCategory = await CounterpartyCategoryModel.findOne({
    userId: builderId,
    name: DEFAULT_BUYER_CATEGORY_NAME,
  }).lean();

  if (!buyerCategory) {
    const catSeq = await getNextSequence('counterpartyCategories');
    buyerCategory = await CounterpartyCategoryModel.create({
      id: catSeq,
      userId: builderId,
      name: DEFAULT_BUYER_CATEGORY_NAME,
      description: 'خریداران و سهامداران پروژه‌های ساختمانی',
    });
  }

  let counterparty = await CounterpartyModel.findOne({
    userId: builderId,
    phone: validated.data.phone,
  }).lean();

  if (!counterparty) {
    const cpSeq = await getNextSequence('counterparties');
    counterparty = await CounterpartyModel.create({
      id: cpSeq,
      userId: builderId,
      fullName: validated.data.fullName,
      phone: validated.data.phone,
      birthdayJalali: validated.data.birthdayJalali,
      address: validated.data.address,
      nationalId: validated.data.nationalId,
      description: validated.data.notes,
      categoryId: buyerCategory.id,
      categoryName: buyerCategory.name,
    });
  }

  const id = await getNextSequence('project_buyer_accounts');
  const created = await ProjectBuyerAccountModel.create({
    id,
    builderId,
    counterpartyId: counterparty.id,
    fullName: validated.data.fullName,
    phone: validated.data.phone,
    birthdayJalali: validated.data.birthdayJalali,
    address: validated.data.address,
    nationalId: validated.data.nationalId,
    notes: validated.data.notes,
  });
  return serializeBuyerAccount(created.toObject());
}

export async function updateBuyerAccount(
  builderId: number,
  buyerId: number,
  rawInput: Record<string, unknown>
): Promise<ProjectBuyerAccount> {
  await connectToDatabase();
  const validated = validateBuyerInput(rawInput);
  if (!validated.valid || !validated.data) {
    throw new SalesValidationError(
      validated.error ?? 'اطلاعات خریدار معتبر نیست.'
    );
  }

  const conflict = await ProjectBuyerAccountModel.findOne({
    builderId,
    phone: validated.data.phone,
    id: { $ne: buyerId },
  }).lean();
  if (conflict) {
    throw new SalesConflictError(
      `شماره تماس ${validated.data.phone} متعلق به حساب «${conflict.fullName}» است.`
    );
  }

  const existingBuyer = await ProjectBuyerAccountModel.findOne({
    builderId,
    id: buyerId,
  }).lean();

  const updated = await ProjectBuyerAccountModel.findOneAndUpdate(
    { builderId, id: buyerId },
    {
      $set: {
        fullName: validated.data.fullName,
        phone: validated.data.phone,
        birthdayJalali: validated.data.birthdayJalali,
        address: validated.data.address,
        nationalId: validated.data.nationalId,
        notes: validated.data.notes,
      },
    },
    { returnDocument: 'after' }
  ).lean();

  if (!updated) {
    throw new SalesNotFoundError('حساب خریدار یافت نشد.');
  }

  if (updated.counterpartyId) {
    await CounterpartyModel.updateOne(
      { userId: builderId, id: updated.counterpartyId },
      {
        $set: {
          fullName: validated.data.fullName,
          phone: validated.data.phone,
          birthdayJalali: validated.data.birthdayJalali,
          address: validated.data.address,
          nationalId: validated.data.nationalId,
          description: validated.data.notes,
        },
      }
    ).catch(() => {});
  } else if (existingBuyer) {
    let buyerCategory = await CounterpartyCategoryModel.findOne({
      userId: builderId,
      name: DEFAULT_BUYER_CATEGORY_NAME,
    }).lean();
    if (!buyerCategory) {
      const catSeq = await getNextSequence('counterpartyCategories');
      buyerCategory = await CounterpartyCategoryModel.create({
        id: catSeq,
        userId: builderId,
        name: DEFAULT_BUYER_CATEGORY_NAME,
        description: 'خریداران و سهامداران پروژه‌های ساختمانی',
      });
    }
    const cpSeq = await getNextSequence('counterparties');
    const createdCp = await CounterpartyModel.create({
      id: cpSeq,
      userId: builderId,
      fullName: validated.data.fullName,
      phone: validated.data.phone,
      birthdayJalali: validated.data.birthdayJalali,
      address: validated.data.address,
      nationalId: validated.data.nationalId,
      description: validated.data.notes,
      categoryId: buyerCategory.id,
      categoryName: buyerCategory.name,
    });
    await ProjectBuyerAccountModel.updateOne(
      { builderId, id: buyerId },
      { $set: { counterpartyId: createdCp.id } }
    );
  }

  await Promise.all([
    ProjectShareOrderModel.updateMany(
      { builderId, buyerId },
      {
        $set: {
          buyerName: validated.data.fullName,
          buyerPhone: validated.data.phone,
        },
      }
    ),
    ProjectWaitlistEntryModel.updateMany(
      { builderId, buyerId },
      {
        $set: {
          buyerName: validated.data.fullName,
          buyerPhone: validated.data.phone,
        },
      }
    ),
  ]);

  return serializeBuyerAccount(updated);
}

async function resolveDefaultBankAccountForCheck(
  userId: number,
  preferredBankAccountId?: number | null
): Promise<{
  bankAccountId: number | null;
  bankAccountName: string;
  bankName: string;
  branch: string;
}> {
  const query = preferredBankAccountId
    ? { userId, id: preferredBankAccountId }
    : { userId };
  const acc = await BankAccountModel.findOne(query).sort({ id: 1 }).lean();
  if (!acc) {
    return {
      bankAccountId: null,
      bankAccountName: '',
      bankName: '',
      branch: '',
    };
  }
  return {
    bankAccountId: acc.id,
    bankAccountName: acc.title || acc.bankName || '',
    bankName: acc.bankName || acc.title || '',
    branch: acc.branch || '',
  };
}

function isStepCheckMethod(step: ProjectSalePaymentStep): boolean {
  if (step.paymentMethod === 'check') return true;
  if (!step.paymentMethod && step.status === 'pending') return true;
  return false;
}

async function syncSaleStepToTreasuryCheck(params: {
  builderId: number;
  projectId: number;
  projectName: string;
  orderId: number;
  buyerId: number | null;
  buyerName: string;
  saleDateJalali: string;
  bankAccountId?: number | null;
  step: ProjectSalePaymentStep;
}): Promise<{
  linkedCheckId: number | null;
  checkNumber: string;
  bankAccountId: number | null;
  bankAccountName: string;
}> {
  const { step } = params;
  const fallbackNumber = step.checkNumber?.trim() || `S-${params.orderId}-${step.stepNumber}`;
  const dueDate = step.dueDateJalali?.trim() || params.saleDateJalali || getTodayJalali();
  const issueDate = params.saleDateJalali || getTodayJalali();
  const bankRef = await resolveDefaultBankAccountForCheck(
    params.builderId,
    step.bankAccountId ?? params.bankAccountId ?? null
  );
  const desiredStatus = step.status === 'paid' ? ('cleared' as const) : ('pending' as const);
  const description = `قسط/مرحله ${step.stepNumber} (${step.title}) قرارداد فروش #${params.orderId} پروژه ${params.projectName} — ${params.buyerName}`;

  if (typeof step.linkedCheckId === 'number' && step.linkedCheckId > 0) {
    const existingChk = await TreasuryCheckModel.findOne({
      id: step.linkedCheckId,
      userId: params.builderId,
    }).lean();
    if (existingChk) {
      // Only sync editable details if check is still pending or being cleared by step completion
      const nextStatus =
        existingChk.status === 'cleared' || existingChk.status === 'bounced'
          ? existingChk.status
          : desiredStatus;
      const updated = await updateTreasuryCheck(params.builderId, existingChk.id, {
        direction: 'received',
        checkNumber: step.checkNumber?.trim() || existingChk.checkNumber,
        sayadId: existingChk.sayadId ?? '',
        bankName: existingChk.bankName || bankRef.bankName,
        branch: existingChk.branch || bankRef.branch,
        bankAccountId:
          step.bankAccountId ??
          existingChk.bankAccountId ??
          bankRef.bankAccountId,
        bankAccountName:
          step.bankAccountName ||
          existingChk.bankAccountName ||
          bankRef.bankAccountName,
        amount: step.amount > 0 ? step.amount : existingChk.amount,
        issueDateJalali: existingChk.issueDateJalali || issueDate,
        dueDateJalali: dueDate,
        settlementDateJalali:
          nextStatus === 'cleared'
            ? step.paidDateJalali || existingChk.settlementDateJalali || getTodayJalali()
            : '',
        partyId: params.buyerId ?? existingChk.partyId ?? null,
        partyName: params.buyerName || existingChk.partyName,
        projectId: params.projectId,
        categoryName: existingChk.categoryName || 'پیش‌فروش / دریافتی از خریدار',
        status: nextStatus,
        transferredTo: existingChk.transferredTo ?? '',
        description,
        alarmDaysBefore: 0,
        linkedOrderId: params.orderId,
        linkedStepId: step.id,
        sourceType: 'project_sale_step',
      });
      return {
        linkedCheckId: updated.check.id,
        checkNumber: updated.check.checkNumber,
        bankAccountId: updated.check.bankAccountId,
        bankAccountName: updated.check.bankAccountName,
      };
    }
  }

  // Create new linked received TreasuryCheck
  if (step.amount <= 0) {
    return {
      linkedCheckId: null,
      checkNumber: fallbackNumber,
      bankAccountId: bankRef.bankAccountId,
      bankAccountName: bankRef.bankAccountName,
    };
  }

  const created = await createTreasuryCheck(params.builderId, {
    direction: 'received',
    checkNumber: fallbackNumber,
    sayadId: '',
    bankName: bankRef.bankName,
    branch: bankRef.branch,
    bankAccountId: bankRef.bankAccountId,
    bankAccountName: bankRef.bankAccountName,
    amount: step.amount,
    issueDateJalali: issueDate,
    dueDateJalali: dueDate,
    settlementDateJalali:
      desiredStatus === 'cleared' ? step.paidDateJalali || getTodayJalali() : '',
    partyId: params.buyerId,
    partyName: params.buyerName,
    projectId: params.projectId,
    categoryName: 'پیش‌فروش / دریافتی از خریدار',
    status: desiredStatus,
    transferredTo: '',
    description,
    alarmDaysBefore: 0,
    linkedOrderId: params.orderId,
    linkedStepId: step.id,
    sourceType: 'project_sale_step',
  });

  return {
    linkedCheckId: created.check.id,
    checkNumber: created.check.checkNumber,
    bankAccountId: created.check.bankAccountId,
    bankAccountName: created.check.bankAccountName,
  };
}

/**
 * Deletes every TreasuryCheck linked to a sales contract that is not present
 * in `keepCheckIds`, automatically reversing bank/cash balance if cleared and
 * dismissing any open Island Chat confirmation messages for those checks.
 */
async function cleanupRemovedLinkedChecksForOrder(params: {
  builderId: number;
  orderId: number;
  prevSteps?: Array<{ linkedCheckId?: number | null }>;
  keepCheckIds: Iterable<number>;
  actorName?: string;
  reason?: string;
}): Promise<number> {
  const stepCheckIds = (params.prevSteps ?? [])
    .map((s) => (typeof s.linkedCheckId === 'number' ? s.linkedCheckId : 0))
    .filter((id) => id > 0);

  const orClauses: Array<Record<string, unknown>> = [
    { linkedOrderId: params.orderId },
  ];
  if (stepCheckIds.length > 0) {
    orClauses.push({ id: { $in: stepCheckIds } });
  }

  const linkedDocs = await TreasuryCheckModel.find({
    userId: params.builderId,
    $or: orClauses,
  })
    .select({ id: 1 })
    .lean();

  const existingIds = [
    ...linkedDocs.map((d) => d.id),
    ...stepCheckIds,
  ];
  const removedIds = findRemovedLinkedCheckIds(existingIds, params.keepCheckIds);
  if (removedIds.length === 0) return 0;

  let deletedCount = 0;
  for (const checkId of removedIds) {
    try {
      await deleteTreasuryCheck(params.builderId, checkId, {
        actorName: params.actorName,
        reason: params.reason,
      });
      deletedCount += 1;
    } catch {
      // Ignore if check was already removed
    }
    await closeCheckConfirmationMessagesForAll({
      builderId: params.builderId,
      checkId,
      approvalStatus: 'rejected',
      resolutionStatus: 'dismissed',
      note: params.reason
        ? `این پیام بسته شد چون چک مرتبط حذف شد (${params.reason}).`
        : 'این پیام بسته شد چون چک مرتبط با قرارداد فروش حذف شد.',
      actorName: params.actorName || 'سامانه',
    }).catch(() => {});
  }
  return deletedCount;
}

export async function createProjectSaleOrder(params: {
  builderId: number;
  projectId: number;
  rawInput: Record<string, unknown>;
  buyerId?: number | null;
  counterpartyId?: number | null;
  fallbackPhone?: string | null;
  buyerInput?: Record<string, unknown> | null;
  waitlistEntryId?: number | null;
  bankAccountId?: number | null;
}): Promise<{
  order: ProjectSaleOrder;
  buyer: ProjectBuyerAccount;
  unit: ProjectSaleUnit | null;
  waitlistEntry: ProjectWaitlistEntry | null;
  treasurySyncedTotal?: number;
}> {
  await connectToDatabase();
  const project = await requireBuilderProject(params.builderId, params.projectId);

  const validatedOrder = validateSaleOrderInput(params.rawInput);
  if (!validatedOrder.valid || !validatedOrder.data) {
    throw new SalesValidationError(
      validatedOrder.error ?? 'اطلاعات ثبت فروش معتبر نیست.'
    );
  }

  const buyer = await resolveOrCreateBuyer({
    builderId: params.builderId,
    buyerId: params.buyerId,
    counterpartyId: params.counterpartyId,
    fallbackPhone: params.fallbackPhone,
    buyerInput: params.buyerInput,
  });

  const [configDoc, unitDocs, orderDocs, latestVersionsMap] = await Promise.all([
    ProjectSaleConfigModel.findOne({
      builderId: params.builderId,
      projectId: params.projectId,
    }).lean(),
    ProjectSaleUnitModel.find({
      builderId: params.builderId,
      projectId: params.projectId,
    }).lean(),
    ProjectShareOrderModel.find({
      builderId: params.builderId,
      projectId: params.projectId,
    }).lean(),
    getLatestPricingVersionsByProjectIds([params.projectId]),
  ]);

  const latestVersion = latestVersionsMap.get(params.projectId) ?? null;

  const effectiveConfig = resolveEffectiveProjectSaleConfig(
    project,
    configDoc ? serializeSaleConfig(configDoc) : null,
    params.builderId,
    latestVersion
  );

  const summary = computeProjectSalesSummary({
    project,
    config: effectiveConfig,
    units: unitDocs.map(serializeSaleUnit),
    orders: orderDocs.map(serializeShareOrder),
    waitlist: [],
    buyers: [buyer],
    latestVersion,
  });

  const orderData = validatedOrder.data;
  let sharesCount = orderData.sharesCount;
  let unitId: number | null = null;
  let unitTitle = '';
  let floorNumber: number | null = null;
  let unitPriceApplied = 0;
  let totalAmount = 0;
  let updatedUnit: ProjectSaleUnit | null = null;

  let finalPaymentSteps = orderData.paymentSteps;
  let finalPaidAmount = orderData.paidAmount;
  let finalPaymentStatus = orderData.paymentStatus;

  if (orderData.saleType === 'share') {
    const targetUnitDoc =
      orderData.unitId !== null
        ? unitDocs.find((u) => u.id === orderData.unitId)
        : undefined;
    if (orderData.unitId !== null && !targetUnitDoc) {
      throw new SalesNotFoundError('واحد انتخاب‌شده برای فروش سهم یافت نشد.');
    }

    const capCheck = checkUnitShareOrderCapacity({
      requestedShares: orderData.sharesCount,
      unit: targetUnitDoc ? serializeSaleUnit(targetUnitDoc) : null,
      projectUnitsCount: unitDocs.length,
      summary,
    });
    if (!capCheck.ok) {
      throw new SalesConflictError(capCheck.error ?? 'ظرفیت سهام کافی نیست.');
    }

    if (targetUnitDoc) {
      unitId = targetUnitDoc.id;
      unitTitle = targetUnitDoc.title;
      floorNumber = targetUnitDoc.floorNumber;
    }

    const defaultShareSalePrice = applyInterestPercent(
      effectiveConfig.shareUnitPrice,
      effectiveConfig.interestPercent
    );
    unitPriceApplied =
      orderData.unitPriceApplied !== null
        ? orderData.unitPriceApplied
        : defaultShareSalePrice;
    totalAmount = Math.round(sharesCount * unitPriceApplied);

    if (finalPaymentSteps.length > 0) {
      const checkedSteps = validatePaymentStepsInput(
        finalPaymentSteps,
        totalAmount
      );
      if (!checkedSteps.valid || !checkedSteps.steps || !checkedSteps.summary) {
        throw new SalesValidationError(
          checkedSteps.error ?? 'مراحل پرداخت با مبلغ کل قرارداد مطابقت ندارد.'
        );
      }
      finalPaymentSteps = checkedSteps.steps;
      finalPaidAmount = checkedSteps.summary.paidAmount;
      finalPaymentStatus = checkedSteps.summary.paymentStatus;
    } else if (
      finalPaymentStatus === 'paid' &&
      finalPaidAmount <= 0 &&
      totalAmount > 0
    ) {
      finalPaidAmount = totalAmount;
    }
  } else {
    const targetUnitDoc = unitDocs.find((u) => u.id === orderData.unitId);
    if (!targetUnitDoc) {
      throw new SalesNotFoundError('واحد انتخاب‌شده در این پروژه یافت نشد.');
    }
    const targetUnit = serializeSaleUnit(targetUnitDoc);
    const eligibility = checkUnitSaleEligibility({
      unit: targetUnit,
      summary,
    });
    if (!eligibility.ok) {
      throw new SalesConflictError(
        eligibility.error ?? 'امکان فروش این واحد وجود ندارد.'
      );
    }

    const baseUnitCost = getUnitEffectivePrice(targetUnit, effectiveConfig);
    const defaultUnitSalePrice = applyInterestPercent(
      baseUnitCost,
      effectiveConfig.interestPercent
    );
    unitPriceApplied =
      orderData.unitPriceApplied !== null
        ? orderData.unitPriceApplied
        : defaultUnitSalePrice;
    totalAmount = unitPriceApplied;

    if (finalPaymentSteps.length > 0) {
      const checkedSteps = validatePaymentStepsInput(
        finalPaymentSteps,
        totalAmount
      );
      if (!checkedSteps.valid || !checkedSteps.steps || !checkedSteps.summary) {
        throw new SalesValidationError(
          checkedSteps.error ?? 'مراحل پرداخت با مبلغ کل قرارداد مطابقت ندارد.'
        );
      }
      finalPaymentSteps = checkedSteps.steps;
      finalPaidAmount = checkedSteps.summary.paidAmount;
      finalPaymentStatus = checkedSteps.summary.paymentStatus;
    } else if (
      finalPaymentStatus === 'paid' &&
      finalPaidAmount <= 0 &&
      totalAmount > 0
    ) {
      finalPaidAmount = totalAmount;
    }

    const previousUnitStatus = targetUnitDoc.status;
    const lockedUnit = await ProjectSaleUnitModel.findOneAndUpdate(
      {
        builderId: params.builderId,
        projectId: params.projectId,
        id: targetUnit.id,
        status: { $ne: 'sold' },
      },
      {
        $set: {
          status: 'sold',
          buyerId: buyer.id,
          soldDateJalali: orderData.saleDateJalali,
        },
      },
      { returnDocument: 'after' }
    ).lean();

    if (!lockedUnit) {
      throw new SalesConflictError(
        'این واحد هم‌اکنون توسط درخواست دیگری فروخته شده است.'
      );
    }

    const concurrentShareSale = await ProjectShareOrderModel.exists({
      builderId: params.builderId,
      projectId: params.projectId,
      unitId: targetUnit.id,
      saleType: 'share',
      status: 'active',
    });
    if (concurrentShareSale) {
      await ProjectSaleUnitModel.updateOne(
        {
          builderId: params.builderId,
          projectId: params.projectId,
          id: targetUnit.id,
        },
        {
          $set: {
            status: previousUnitStatus,
            buyerId: null,
            soldDateJalali: '',
          },
        }
      );
      throw new SalesConflictError(
        `برای «${targetUnit.title}» قبلاً فروش سهمی ثبت شده است و امکان فروش یکجای آن وجود ندارد.`
      );
    }

    updatedUnit = serializeSaleUnit(lockedUnit);
    sharesCount = targetUnit.shareEquivalent;
    unitId = targetUnit.id;
    unitTitle = targetUnit.title;
    floorNumber = targetUnit.floorNumber;
  }

  const orderId = await getNextSequence('project_share_orders');
  const createdOrder = await ProjectShareOrderModel.create({
    id: orderId,
    builderId: params.builderId,
    projectId: params.projectId,
    buyerId: buyer.id,
    buyerName: buyer.fullName,
    buyerPhone: buyer.phone,
    saleType: orderData.saleType,
    sharesCount,
    unitId,
    unitTitle,
    floorNumber,
    unitPriceApplied,
    totalAmount,
    paidAmount: finalPaidAmount,
    paymentStatus: finalPaymentStatus,
    paymentSteps: finalPaymentSteps,
    saleDateJalali: orderData.saleDateJalali,
    buybackCommitmentDateJalali:
      orderData.saleType === 'share'
        ? orderData.buybackCommitmentDateJalali
        : '',
    buybackAlarmDaysBefore:
      orderData.saleType === 'share'
        ? orderData.buybackAlarmDaysBefore
        : DEFAULT_BUYBACK_ALARM_DAYS,
    status: 'active',
    notes: orderData.notes,
  });

  if (orderData.saleType === 'share' && unitId !== null) {
    const [freshUnit, freshUnitShareOrders] = await Promise.all([
      ProjectSaleUnitModel.findOne({
        builderId: params.builderId,
        projectId: params.projectId,
        id: unitId,
      }).lean(),
      ProjectShareOrderModel.find({
        builderId: params.builderId,
        projectId: params.projectId,
        unitId,
        saleType: 'share',
        status: 'active',
      }).lean(),
    ]);
    const freshUnitSum = freshUnitShareOrders.reduce(
      (sum, o) => sum + (o.sharesCount || 0),
      0
    );
    if (
      freshUnit &&
      (freshUnit.status === 'sold' || freshUnitSum > freshUnit.shareEquivalent)
    ) {
      await ProjectShareOrderModel.deleteOne({ id: orderId });
      throw new SalesConflictError(
        freshUnit.status === 'sold'
          ? `«${freshUnit.title}» هم‌اکنون به‌صورت کامل فروخته شده است.`
          : `ظرفیت سهام باقی‌مانده «${freshUnit.title}» تکمیل شده است.`
      );
    }
  }

  let updatedWaitlistEntry: ProjectWaitlistEntry | null = null;
  if (
    typeof params.waitlistEntryId === 'number' &&
    params.waitlistEntryId > 0
  ) {
    const wlDoc = await ProjectWaitlistEntryModel.findOneAndUpdate(
      {
        builderId: params.builderId,
        projectId: params.projectId,
        id: params.waitlistEntryId,
      },
      {
        $set: {
          status: 'converted',
          convertedOrderId: orderId,
        },
      },
      { returnDocument: 'after' }
    ).lean();
    if (wlDoc) {
      updatedWaitlistEntry = serializeWaitlistEntry(wlDoc);
    }
  }

  // Automatically sync paid receipts to Treasury with traceable ledger records
  let syncedOrderDoc = createdOrder.toObject();
  let treasurySyncedTotal = 0;
  try {
    if (finalPaymentSteps.length > 0) {
      const updatedSteps = [...finalPaymentSteps];
      let resolvedBankId: number | null = params.bankAccountId ?? null;
      let resolvedBankName = '';
      let touchedSteps = false;
      for (let i = 0; i < updatedSteps.length; i++) {
        const step = updatedSteps[i];
        if (isStepCheckMethod(step)) {
          // Auto-create linked received TreasuryCheck; check clearing alone affects balance (no double counting)
          const checkRes = await syncSaleStepToTreasuryCheck({
            builderId: params.builderId,
            projectId: project.id,
            projectName: project.name,
            orderId,
            buyerId: buyer.id,
            buyerName: buyer.fullName,
            saleDateJalali: orderData.saleDateJalali,
            bankAccountId: params.bankAccountId ?? null,
            step: { ...step, paymentMethod: 'check' },
          });
          updatedSteps[i] = {
            ...step,
            paymentMethod: 'check',
            checkNumber: checkRes.checkNumber,
            linkedCheckId: checkRes.linkedCheckId,
            bankAccountId: checkRes.bankAccountId,
            bankAccountName: checkRes.bankAccountName,
            treasurySyncedAmount: 0,
          };
          touchedSteps = true;
          continue;
        }
        const targetPaid =
          step.status === 'paid' ? (step.paidAmount > 0 ? step.paidAmount : step.amount) : 0;
        if (targetPaid > 0) {
          const syncRes = await syncProjectSaleTreasuryDelta({
            userId: params.builderId,
            sourceType: 'project_sale_step',
            sourceKey: `order:${orderId}:step:${step.id}`,
            projectId: project.id,
            projectName: project.name,
            orderId,
            stepId: step.id,
            buyerId: buyer.id,
            buyerName: buyer.fullName,
            bankAccountId: params.bankAccountId ?? null,
            targetPaidAmount: targetPaid,
            previousSyncedAmount: 0,
            currency: project.currency,
            dateJalali: step.paidDateJalali || orderData.saleDateJalali,
            description: `دریافت مرحله ${step.stepNumber} (${step.title}) قرارداد فروش #${orderId} پروژه ${project.name} — ${buyer.fullName}`,
          });
          updatedSteps[i] = {
            ...step,
            bankAccountId: syncRes.bankAccountId,
            bankAccountName: syncRes.bankAccountName,
            treasuryTransactionId: syncRes.transaction?.id ?? null,
            treasurySyncedAmount: syncRes.syncedAmount,
          };
          resolvedBankId = syncRes.bankAccountId;
          resolvedBankName = syncRes.bankAccountName;
          treasurySyncedTotal += syncRes.syncedAmount;
          touchedSteps = true;
        }
      }
      if (touchedSteps || treasurySyncedTotal > 0) {
        const patched = await ProjectShareOrderModel.findOneAndUpdate(
          { builderId: params.builderId, projectId: params.projectId, id: orderId },
          {
            $set: {
              paymentSteps: updatedSteps,
              bankAccountId: resolvedBankId,
              bankAccountName: resolvedBankName,
              treasurySyncedAmount: treasurySyncedTotal,
            },
          },
          { returnDocument: 'after' }
        ).lean();
        if (patched) syncedOrderDoc = patched;
      }
    } else if (finalPaidAmount > 0) {
      const syncRes = await syncProjectSaleTreasuryDelta({
        userId: params.builderId,
        sourceType: 'project_sale_order',
        sourceKey: `order:${orderId}`,
        projectId: project.id,
        projectName: project.name,
        orderId,
        stepId: null,
        buyerId: buyer.id,
        buyerName: buyer.fullName,
        bankAccountId: params.bankAccountId ?? null,
        targetPaidAmount: finalPaidAmount,
        previousSyncedAmount: 0,
        currency: project.currency,
        dateJalali: orderData.saleDateJalali,
        description: `دریافت وجه فروش ${orderData.saleType === 'unit' ? 'واحد' : `${sharesCount} سهم`} قرارداد #${orderId} پروژه ${project.name} — ${buyer.fullName}`,
      });
      treasurySyncedTotal = syncRes.syncedAmount;
      const patched = await ProjectShareOrderModel.findOneAndUpdate(
        { builderId: params.builderId, projectId: params.projectId, id: orderId },
        {
          $set: {
            bankAccountId: syncRes.bankAccountId,
            bankAccountName: syncRes.bankAccountName,
            treasuryTransactionId: syncRes.transaction?.id ?? null,
            treasurySyncedAmount: syncRes.syncedAmount,
          },
        },
        { returnDocument: 'after' }
      ).lean();
      if (patched) syncedOrderDoc = patched;
    }
  } catch (err) {
    if (err instanceof TreasuryValidationError) {
      throw new SalesValidationError(err.message);
    }
    throw err;
  }

  return {
    order: serializeShareOrder(syncedOrderDoc),
    buyer,
    unit: updatedUnit,
    waitlistEntry: updatedWaitlistEntry,
    treasurySyncedTotal,
  };
}

export async function updateProjectSaleOrderPayment(params: {
  builderId: number;
  projectId: number;
  orderId: number;
  paidAmount: number;
  paymentStatus: ProjectSalePaymentStatus;
  paymentSteps?: unknown;
  notes?: string;
  bankAccountId?: number | null;
  actorName?: string;
}): Promise<ProjectSaleOrder> {
  await connectToDatabase();
  const project = await requireBuilderProject(params.builderId, params.projectId);
  const existing = await ProjectShareOrderModel.findOne({
    builderId: params.builderId,
    projectId: params.projectId,
    id: params.orderId,
  }).lean();
  if (!existing) {
    throw new SalesNotFoundError('قرارداد فروش موردنظر یافت نشد.');
  }
  if (existing.status === 'canceled') {
    throw new SalesConflictError('قرارداد لغوشده قابل تغییر نیست.');
  }

  const serializedExisting = serializeShareOrder(existing);
  const prevStepsMap = new Map(
    (serializedExisting.paymentSteps ?? []).map((s) => [s.id, s])
  );
  const updateFields: Record<string, unknown> = {};
  let nextStepsForSync: ProjectSalePaymentStep[] | null = null;
  let nextPaidForOrderSync: number | null = null;

  if (Array.isArray(params.paymentSteps)) {
    if (params.paymentSteps.length > 0) {
      const checked = validatePaymentStepsInput(
        params.paymentSteps,
        existing.totalAmount
      );
      if (!checked.valid || !checked.steps || !checked.summary) {
        throw new SalesValidationError(
          checked.error ?? 'اطلاعات مراحل پرداخت معتبر نیست.'
        );
      }
      nextStepsForSync = checked.steps.map((s) => {
        const prev = prevStepsMap.get(s.id);
        return {
          ...s,
          bankAccountId: prev?.bankAccountId ?? params.bankAccountId ?? serializedExisting.bankAccountId ?? null,
          bankAccountName: prev?.bankAccountName ?? serializedExisting.bankAccountName ?? '',
          treasuryTransactionId: prev?.treasuryTransactionId ?? null,
          treasurySyncedAmount: prev?.treasurySyncedAmount ?? 0,
          checkNumber: s.checkNumber || prev?.checkNumber || '',
          linkedCheckId: s.linkedCheckId ?? prev?.linkedCheckId ?? null,
        };
      });
      updateFields.paymentSteps = nextStepsForSync;
      updateFields.paidAmount = checked.summary.paidAmount;
      updateFields.paymentStatus = checked.summary.paymentStatus;
    } else {
      if (!Number.isFinite(params.paidAmount) || params.paidAmount < 0) {
        throw new SalesValidationError('مبلغ پرداخت‌شده نامعتبر است.');
      }
      updateFields.paymentSteps = [];
      nextPaidForOrderSync = Math.round(params.paidAmount);
      updateFields.paidAmount = nextPaidForOrderSync;
      updateFields.paymentStatus = params.paymentStatus;
    }
  } else {
    if (!Number.isFinite(params.paidAmount) || params.paidAmount < 0) {
      throw new SalesValidationError('مبلغ پرداخت‌شده نامعتبر است.');
    }
    nextPaidForOrderSync = Math.round(params.paidAmount);
    updateFields.paidAmount = nextPaidForOrderSync;
    updateFields.paymentStatus = params.paymentStatus;
  }

  // Sync deltas to Treasury
  try {
    if (nextStepsForSync) {
      let totalSynced = 0;
      const syncedSteps = [...nextStepsForSync];
      const nextStepIds = new Set(syncedSteps.map((s) => s.id));
      for (const prevStep of serializedExisting.paymentSteps ?? []) {
        if (!nextStepIds.has(prevStep.id) && (prevStep.treasurySyncedAmount ?? 0) > 0) {
          await syncProjectSaleTreasuryDelta({
            userId: params.builderId,
            sourceType: 'project_sale_step',
            sourceKey: `order:${existing.id}:step:${prevStep.id}`,
            projectId: project.id,
            projectName: project.name,
            orderId: existing.id,
            stepId: prevStep.id,
            buyerId: existing.buyerId,
            buyerName: existing.buyerName,
            bankAccountId: prevStep.bankAccountId ?? params.bankAccountId ?? null,
            targetPaidAmount: 0,
            previousSyncedAmount: prevStep.treasurySyncedAmount ?? 0,
            currency: project.currency,
            dateJalali: getTodayJalali(),
            description: `اصلاح/حذف مرحله پرداخت ${prevStep.stepNumber} قرارداد فروش #${existing.id}`,
          });
        }
      }

      for (let i = 0; i < syncedSteps.length; i++) {
        const step = syncedSteps[i];
        if (isStepCheckMethod(step)) {
          // If step switched from non-check to check and previously synced directly, reverse direct tx first
          if ((step.treasurySyncedAmount ?? 0) > 0) {
            await syncProjectSaleTreasuryDelta({
              userId: params.builderId,
              sourceType: 'project_sale_step',
              sourceKey: `order:${existing.id}:step:${step.id}`,
              projectId: project.id,
              projectName: project.name,
              orderId: existing.id,
              stepId: step.id,
              buyerId: existing.buyerId,
              buyerName: existing.buyerName,
              bankAccountId: step.bankAccountId ?? params.bankAccountId ?? null,
              targetPaidAmount: 0,
              previousSyncedAmount: step.treasurySyncedAmount ?? 0,
              currency: project.currency,
              dateJalali: getTodayJalali(),
              description: `انتقال مرحله ${step.stepNumber} قرارداد #${existing.id} به چک خزانه‌داری`,
            });
          }
          const checkRes = await syncSaleStepToTreasuryCheck({
            builderId: params.builderId,
            projectId: project.id,
            projectName: project.name,
            orderId: existing.id,
            buyerId: existing.buyerId,
            buyerName: existing.buyerName,
            saleDateJalali: existing.saleDateJalali,
            bankAccountId: params.bankAccountId ?? step.bankAccountId ?? serializedExisting.bankAccountId ?? null,
            step: { ...step, paymentMethod: 'check' },
          });
          syncedSteps[i] = {
            ...step,
            paymentMethod: 'check',
            checkNumber: checkRes.checkNumber,
            linkedCheckId: checkRes.linkedCheckId,
            bankAccountId: checkRes.bankAccountId,
            bankAccountName: checkRes.bankAccountName,
            treasurySyncedAmount: 0,
          };
          continue;
        }
        const targetPaid =
          step.status === 'paid' ? (step.paidAmount > 0 ? step.paidAmount : step.amount) : 0;
        const syncRes = await syncProjectSaleTreasuryDelta({
          userId: params.builderId,
          sourceType: 'project_sale_step',
          sourceKey: `order:${existing.id}:step:${step.id}`,
          projectId: project.id,
          projectName: project.name,
          orderId: existing.id,
          stepId: step.id,
          buyerId: existing.buyerId,
          buyerName: existing.buyerName,
          bankAccountId: params.bankAccountId ?? step.bankAccountId ?? serializedExisting.bankAccountId ?? null,
          targetPaidAmount: targetPaid,
          previousSyncedAmount: step.treasurySyncedAmount ?? 0,
          currency: project.currency,
          dateJalali: step.paidDateJalali || getTodayJalali(),
          description: `به‌روزرسانی مرحله ${step.stepNumber} (${step.title}) قرارداد فروش #${existing.id} — ${existing.buyerName}`,
        });
        syncedSteps[i] = {
          ...step,
          linkedCheckId: null,
          checkNumber: '',
          bankAccountId: syncRes.bankAccountId,
          bankAccountName: syncRes.bankAccountName,
          treasuryTransactionId: syncRes.transaction?.id ?? step.treasuryTransactionId ?? null,
          treasurySyncedAmount: syncRes.syncedAmount,
        };
        totalSynced += syncRes.syncedAmount;
      }
      const keepCheckIds = syncedSteps
        .filter((s) => isStepCheckMethod(s) && typeof s.linkedCheckId === 'number' && s.linkedCheckId > 0)
        .map((s) => s.linkedCheckId as number);
      await cleanupRemovedLinkedChecksForOrder({
        builderId: params.builderId,
        orderId: existing.id,
        prevSteps: serializedExisting.paymentSteps ?? [],
        keepCheckIds,
        actorName: params.actorName,
        reason: `ویرایش پرداخت قرارداد فروش #${existing.id}`,
      });
      updateFields.paymentSteps = syncedSteps;
      updateFields.treasurySyncedAmount = totalSynced;
    } else if (nextPaidForOrderSync !== null) {
      if (Array.isArray(updateFields.paymentSteps)) {
        await cleanupRemovedLinkedChecksForOrder({
          builderId: params.builderId,
          orderId: existing.id,
          prevSteps: serializedExisting.paymentSteps ?? [],
          keepCheckIds: [],
          actorName: params.actorName,
          reason: `تغییر قرارداد فروش #${existing.id} به پرداخت یکجا`,
        });
      }
      const syncRes = await syncProjectSaleTreasuryDelta({
        userId: params.builderId,
        sourceType: 'project_sale_order',
        sourceKey: `order:${existing.id}`,
        projectId: project.id,
        projectName: project.name,
        orderId: existing.id,
        stepId: null,
        buyerId: existing.buyerId,
        buyerName: existing.buyerName,
        bankAccountId: params.bankAccountId ?? serializedExisting.bankAccountId ?? null,
        targetPaidAmount: nextPaidForOrderSync,
        previousSyncedAmount: serializedExisting.treasurySyncedAmount ?? 0,
        currency: project.currency,
        dateJalali: getTodayJalali(),
        description: `به‌روزرسانی دریافتی قرارداد فروش #${existing.id} — ${existing.buyerName}`,
      });
      updateFields.bankAccountId = syncRes.bankAccountId;
      updateFields.bankAccountName = syncRes.bankAccountName;
      updateFields.treasurySyncedAmount = syncRes.syncedAmount;
      if (syncRes.transaction) {
        updateFields.treasuryTransactionId = syncRes.transaction.id;
      }
    }
  } catch (err) {
    if (err instanceof TreasuryValidationError) {
      throw new SalesValidationError(err.message);
    }
    throw err;
  }

  if (typeof params.notes === 'string') {
    updateFields.notes = params.notes.trim().slice(0, 500);
  }
  const updated = await ProjectShareOrderModel.findOneAndUpdate(
    {
      builderId: params.builderId,
      projectId: params.projectId,
      id: params.orderId,
    },
    { $set: updateFields },
    { returnDocument: 'after' }
  ).lean();
  if (!updated) {
    throw new SalesNotFoundError('قرارداد فروش موردنظر یافت نشد.');
  }
  return serializeShareOrder(updated);
}

export async function completeProjectSaleOrderStep(params: {
  builderId: number;
  projectId: number;
  orderId: number;
  stepId: number;
  paidDateJalali?: string;
  bankAccountId?: number | null;
}): Promise<ProjectSaleOrder> {
  await connectToDatabase();
  const project = await requireBuilderProject(params.builderId, params.projectId);
  const existing = await ProjectShareOrderModel.findOne({
    builderId: params.builderId,
    projectId: params.projectId,
    id: params.orderId,
  }).lean();
  if (!existing) {
    throw new SalesNotFoundError('قرارداد فروش موردنظر یافت نشد.');
  }
  if (existing.status === 'canceled') {
    throw new SalesConflictError('قرارداد لغوشده قابل تغییر نیست.');
  }

  const serialized = serializeShareOrder(existing);
  const steps = serialized.paymentSteps ?? [];
  const targetIdx = steps.findIndex((s) => s.id === params.stepId);
  if (targetIdx === -1) {
    throw new SalesNotFoundError('مرحله پرداخت موردنظر یافت نشد.');
  }

  let effectiveDate = getTodayJalali();
  if (params.paidDateJalali && params.paidDateJalali.trim()) {
    const parsedDate = parseJalaliDate(params.paidDateJalali.trim());
    if (!parsedDate.valid || !parsedDate.normalized) {
      throw new SalesValidationError(
        parsedDate.error || 'تاریخ پرداخت معتبر نیست.'
      );
    }
    effectiveDate = parsedDate.normalized;
  }

  const targetStep = steps[targetIdx];
  let nextSteps: ProjectSalePaymentStep[];
  if (isStepCheckMethod(targetStep) && targetStep.linkedCheckId) {
    // Clearing via linked TreasuryCheck keeps balance strictly single-source
    const checkRes = await syncSaleStepToTreasuryCheck({
      builderId: params.builderId,
      projectId: project.id,
      projectName: project.name,
      orderId: serialized.id,
      buyerId: serialized.buyerId,
      buyerName: serialized.buyerName,
      saleDateJalali: serialized.saleDateJalali,
      bankAccountId:
        params.bankAccountId ??
        targetStep.bankAccountId ??
        serialized.bankAccountId ??
        null,
      step: {
        ...targetStep,
        status: 'paid',
        paidAmount: targetStep.amount,
        paidDateJalali: effectiveDate,
      },
    });
    nextSteps = steps.map((step, idx) =>
      idx === targetIdx
        ? {
            ...step,
            status: 'paid' as const,
            paidAmount: step.amount,
            paidDateJalali: effectiveDate,
            bankAccountId: checkRes.bankAccountId,
            bankAccountName: checkRes.bankAccountName,
            linkedCheckId: checkRes.linkedCheckId,
            checkNumber: checkRes.checkNumber,
            treasurySyncedAmount: 0,
          }
        : step
    );
  } else {
    let syncRes;
    try {
      syncRes = await syncProjectSaleTreasuryDelta({
        userId: params.builderId,
        sourceType: 'project_sale_step',
        sourceKey: `order:${serialized.id}:step:${targetStep.id}`,
        projectId: project.id,
        projectName: project.name,
        orderId: serialized.id,
        stepId: targetStep.id,
        buyerId: serialized.buyerId,
        buyerName: serialized.buyerName,
        bankAccountId:
          params.bankAccountId ??
          targetStep.bankAccountId ??
          serialized.bankAccountId ??
          null,
        targetPaidAmount: targetStep.amount,
        previousSyncedAmount: targetStep.treasurySyncedAmount ?? 0,
        currency: project.currency,
        dateJalali: effectiveDate,
        description: `وصول مرحله ${targetStep.stepNumber} (${targetStep.title}) قرارداد فروش #${serialized.id} پروژه ${project.name} — ${serialized.buyerName}`,
      });
    } catch (err) {
      if (err instanceof TreasuryValidationError) {
        throw new SalesValidationError(err.message);
      }
      throw err;
    }

    nextSteps = steps.map((step, idx) =>
      idx === targetIdx
        ? {
            ...step,
            status: 'paid' as const,
            paidAmount: step.amount,
            paidDateJalali: effectiveDate,
            bankAccountId: syncRes.bankAccountId,
            bankAccountName: syncRes.bankAccountName,
            treasuryTransactionId: syncRes.transaction?.id ?? step.treasuryTransactionId ?? null,
            treasurySyncedAmount: syncRes.syncedAmount,
          }
        : step
    );
  }

  const summary = computeOrderPaymentSummaryFromSteps(
    nextSteps,
    serialized.totalAmount
  );
  const totalSynced = nextSteps.reduce(
    (sum, s) => sum + (typeof s.treasurySyncedAmount === 'number' ? s.treasurySyncedAmount : 0),
    0
  );

  const updated = await ProjectShareOrderModel.findOneAndUpdate(
    {
      builderId: params.builderId,
      projectId: params.projectId,
      id: params.orderId,
    },
    {
      $set: {
        paymentSteps: nextSteps,
        paidAmount: summary.paidAmount,
        paymentStatus: summary.paymentStatus,
        treasurySyncedAmount: totalSynced,
      },
    },
    { returnDocument: 'after' }
  ).lean();

  if (!updated) {
    throw new SalesNotFoundError('قرارداد فروش موردنظر یافت نشد.');
  }
  return serializeShareOrder(updated);
}

export async function cancelProjectSaleOrder(params: {
  builderId: number;
  projectId: number;
  orderId: number;
  actorName?: string;
}): Promise<{
  order: ProjectSaleOrder;
  unit: ProjectSaleUnit | null;
  treasuryReversedTotal?: number;
  deletedChecksCount?: number;
}> {
  await connectToDatabase();
  const project = await requireBuilderProject(params.builderId, params.projectId);
  const orderDoc = await ProjectShareOrderModel.findOne({
    builderId: params.builderId,
    projectId: params.projectId,
    id: params.orderId,
  }).lean();

  if (!orderDoc) {
    throw new SalesNotFoundError('قرارداد فروش موردنظر یافت نشد.');
  }
  if (orderDoc.status === 'canceled') {
    const deletedChecksCount = await cleanupRemovedLinkedChecksForOrder({
      builderId: params.builderId,
      orderId: orderDoc.id,
      prevSteps: orderDoc.paymentSteps ?? [],
      keepCheckIds: [],
      actorName: params.actorName,
      reason: `لغو قرارداد فروش #${orderDoc.id}`,
    });
    return {
      order: serializeShareOrder(orderDoc),
      unit: null,
      treasuryReversedTotal: 0,
      deletedChecksCount,
    };
  }

  const reversal = await reverseAllTreasuryTransactionsForOrder({
    userId: params.builderId,
    orderId: orderDoc.id,
    projectId: project.id,
    projectName: project.name,
    buyerId: orderDoc.buyerId,
    buyerName: orderDoc.buyerName,
    currency: project.currency,
    dateJalali: getTodayJalali(),
  });

  // Delete all linked Treasury checks (reversing balance if any were cleared) and close Island Chat messages
  const deletedChecksCount = await cleanupRemovedLinkedChecksForOrder({
    builderId: params.builderId,
    orderId: orderDoc.id,
    prevSteps: orderDoc.paymentSteps ?? [],
    keepCheckIds: [],
    actorName: params.actorName,
    reason: `لغو قرارداد فروش #${orderDoc.id}`,
  });

  const updatedOrder = await ProjectShareOrderModel.findOneAndUpdate(
    {
      builderId: params.builderId,
      projectId: params.projectId,
      id: params.orderId,
    },
    {
      $set: {
        status: 'canceled',
        treasurySyncedAmount: 0,
      },
    },
    { returnDocument: 'after' }
  ).lean();

  let revertedUnit: ProjectSaleUnit | null = null;
  if (orderDoc.saleType === 'unit' && typeof orderDoc.unitId === 'number') {
    const unitDoc = await ProjectSaleUnitModel.findOneAndUpdate(
      {
        builderId: params.builderId,
        projectId: params.projectId,
        id: orderDoc.unitId,
      },
      {
        $set: {
          status: 'available',
          buyerId: null,
          soldDateJalali: '',
        },
      },
      { returnDocument: 'after' }
    ).lean();
    if (unitDoc) {
      revertedUnit = serializeSaleUnit(unitDoc);
    }
  }

  return {
    order: serializeShareOrder(updatedOrder ?? orderDoc),
    unit: revertedUnit,
    treasuryReversedTotal: reversal.reversedTotal,
    deletedChecksCount,
  };
}

export async function deleteProjectSaleOrder(params: {
  builderId: number;
  projectId: number;
  orderId: number;
  actorName?: string;
}): Promise<{
  deleted: boolean;
  orderId: number;
  unit: ProjectSaleUnit | null;
  treasuryReversedTotal: number;
  deletedChecksCount: number;
}> {
  await connectToDatabase();
  const project = await requireBuilderProject(params.builderId, params.projectId);
  const orderDoc = await ProjectShareOrderModel.findOne({
    builderId: params.builderId,
    projectId: params.projectId,
    id: params.orderId,
  }).lean();

  if (!orderDoc) {
    throw new SalesNotFoundError('قرارداد فروش موردنظر یافت نشد.');
  }

  const reversal = await reverseAllTreasuryTransactionsForOrder({
    userId: params.builderId,
    orderId: orderDoc.id,
    projectId: project.id,
    projectName: project.name,
    buyerId: orderDoc.buyerId,
    buyerName: orderDoc.buyerName,
    currency: project.currency,
    dateJalali: getTodayJalali(),
  });

  const deletedChecksCount = await cleanupRemovedLinkedChecksForOrder({
    builderId: params.builderId,
    orderId: orderDoc.id,
    prevSteps: orderDoc.paymentSteps ?? [],
    keepCheckIds: [],
    actorName: params.actorName,
    reason: `حذف قرارداد فروش #${orderDoc.id}`,
  });

  await ProjectShareOrderModel.deleteOne({
    builderId: params.builderId,
    projectId: params.projectId,
    id: params.orderId,
  });

  let revertedUnit: ProjectSaleUnit | null = null;
  if (
    orderDoc.status === 'active' &&
    orderDoc.saleType === 'unit' &&
    typeof orderDoc.unitId === 'number'
  ) {
    const unitDoc = await ProjectSaleUnitModel.findOneAndUpdate(
      {
        builderId: params.builderId,
        projectId: params.projectId,
        id: orderDoc.unitId,
      },
      {
        $set: {
          status: 'available',
          buyerId: null,
          soldDateJalali: '',
        },
      },
      { returnDocument: 'after' }
    ).lean();
    if (unitDoc) {
      revertedUnit = serializeSaleUnit(unitDoc);
    }
  }

  return {
    deleted: true,
    orderId: orderDoc.id,
    unit: revertedUnit,
    treasuryReversedTotal: reversal.reversedTotal,
    deletedChecksCount,
  };
}

export async function createWaitlistEntry(params: {
  builderId: number;
  projectId: number;
  rawInput: Record<string, unknown>;
  buyerId?: number | null;
  counterpartyId?: number | null;
  fallbackPhone?: string | null;
  buyerInput?: Record<string, unknown> | null;
}): Promise<{ entry: ProjectWaitlistEntry; buyer: ProjectBuyerAccount }> {
  await connectToDatabase();
  await requireBuilderProject(params.builderId, params.projectId);

  const validated = validateWaitlistInput(params.rawInput);
  if (!validated.valid || !validated.data) {
    throw new SalesValidationError(
      validated.error ?? 'اطلاعات لیست انتظار معتبر نیست.'
    );
  }

  const buyer = await resolveOrCreateBuyer({
    builderId: params.builderId,
    buyerId: params.buyerId,
    counterpartyId: params.counterpartyId,
    fallbackPhone: params.fallbackPhone,
    buyerInput: params.buyerInput,
  });

  let preferredUnitTitle = '';
  let preferredFloor = validated.data.preferredFloor;
  if (validated.data.preferredUnitId !== null) {
    const unitDoc = await ProjectSaleUnitModel.findOne({
      builderId: params.builderId,
      projectId: params.projectId,
      id: validated.data.preferredUnitId,
    }).lean();
    if (unitDoc) {
      preferredUnitTitle = unitDoc.title;
      if (preferredFloor === null) {
        preferredFloor = unitDoc.floorNumber;
      }
    }
  }

  const id = await getNextSequence('project_waitlist_entries');
  const created = await ProjectWaitlistEntryModel.create({
    id,
    builderId: params.builderId,
    projectId: params.projectId,
    buyerId: buyer.id,
    buyerName: buyer.fullName,
    buyerPhone: buyer.phone,
    interestType: validated.data.interestType,
    requestedShares: validated.data.requestedShares,
    preferredFloor,
    preferredUnitId: validated.data.preferredUnitId,
    preferredUnitTitle,
    maxBudget: validated.data.maxBudget,
    status: validated.data.status,
    convertedOrderId: null,
    requestedDateJalali: validated.data.requestedDateJalali,
    notes: validated.data.notes,
  });

  return {
    entry: serializeWaitlistEntry(created.toObject()),
    buyer,
  };
}

export async function updateWaitlistEntryStatus(params: {
  builderId: number;
  projectId: number;
  entryId: number;
  status: ProjectWaitlistStatus;
  notes?: string;
}): Promise<ProjectWaitlistEntry> {
  await connectToDatabase();
  const updateSet: Record<string, unknown> = {
    status: params.status,
  };
  if (typeof params.notes === 'string') {
    updateSet.notes = params.notes.trim().slice(0, 500);
  }
  const updated = await ProjectWaitlistEntryModel.findOneAndUpdate(
    {
      builderId: params.builderId,
      projectId: params.projectId,
      id: params.entryId,
    },
    { $set: updateSet },
    { returnDocument: 'after' }
  ).lean();
  if (!updated) {
    throw new SalesNotFoundError('رکورد لیست انتظار یافت نشد.');
  }
  return serializeWaitlistEntry(updated);
}

export async function deleteWaitlistEntry(params: {
  builderId: number;
  projectId: number;
  entryId: number;
}): Promise<boolean> {
  await connectToDatabase();
  const res = await ProjectWaitlistEntryModel.deleteOne({
    builderId: params.builderId,
    projectId: params.projectId,
    id: params.entryId,
  });
  return res.deletedCount > 0;
}

export async function updateProjectSaleOrderContract(params: {
  builderId: number;
  projectId: number;
  orderId: number;
  rawInput: Record<string, unknown>;
  buyerId?: number | null;
  counterpartyId?: number | null;
  fallbackPhone?: string | null;
  bankAccountId?: number | null;
  actorName?: string;
}): Promise<{
  order: ProjectSaleOrder;
  buyer: ProjectBuyerAccount | null;
  unit: ProjectSaleUnit | null;
}> {
  await connectToDatabase();
  const project = await requireBuilderProject(params.builderId, params.projectId);
  const existingDoc = await ProjectShareOrderModel.findOne({
    builderId: params.builderId,
    projectId: params.projectId,
    id: params.orderId,
  }).lean();
  if (!existingDoc) {
    throw new SalesNotFoundError('قرارداد فروش موردنظر یافت نشد.');
  }
  if (existingDoc.status === 'canceled') {
    throw new SalesConflictError('قرارداد لغوشده قابل ویرایش نیست.');
  }

  const existing = serializeShareOrder(existingDoc);
  const raw = params.rawInput;
  const updateFields: Record<string, unknown> = {};

  // Buyer change (optional)
  let updatedBuyer: ProjectBuyerAccount | null = null;
  let nextBuyerId = existing.buyerId;
  let nextBuyerName = existing.buyerName;
  let nextBuyerPhone = existing.buyerPhone;
  if (
    (typeof params.buyerId === 'number' && params.buyerId > 0) ||
    (typeof params.counterpartyId === 'number' && params.counterpartyId > 0)
  ) {
    const resolved = await resolveOrCreateBuyer({
      builderId: params.builderId,
      buyerId: params.buyerId ?? null,
      counterpartyId: params.counterpartyId ?? null,
      fallbackPhone: params.fallbackPhone ?? null,
      buyerInput: null,
    });
    updatedBuyer = resolved;
    nextBuyerId = resolved.id;
    nextBuyerName = resolved.fullName;
    nextBuyerPhone = resolved.phone;
    updateFields.buyerId = nextBuyerId;
    updateFields.buyerName = nextBuyerName;
    updateFields.buyerPhone = nextBuyerPhone;
  }

  // Sale date
  if (typeof raw.saleDateJalali === 'string' && raw.saleDateJalali.trim()) {
    const parsedDate = parseJalaliDate(raw.saleDateJalali.trim());
    if (!parsedDate.valid || !parsedDate.normalized) {
      throw new SalesValidationError(
        parsedDate.error || 'تاریخ قرارداد معتبر نیست.'
      );
    }
    updateFields.saleDateJalali = parsedDate.normalized;
  }

  if (typeof raw.notes === 'string') {
    updateFields.notes = raw.notes.trim().slice(0, 500);
  }

  // Shares / price / buyback updates
  let nextSharesCount = existing.sharesCount;
  let nextUnitPriceApplied = existing.unitPriceApplied;
  let nextTotalAmount = existing.totalAmount;

  if (existing.saleType === 'share') {
    if (
      raw.sharesCount !== undefined &&
      raw.sharesCount !== null &&
      raw.sharesCount !== ''
    ) {
      const parsedShares = Number(raw.sharesCount);
      if (!Number.isInteger(parsedShares) || parsedShares < 1) {
        throw new SalesValidationError(
          'تعداد سهم باید عدد صحیح بزرگ‌تر از صفر باشد.'
        );
      }
      nextSharesCount = parsedShares;
    }

    if (nextSharesCount !== existing.sharesCount) {
      const [configDoc, unitDocs, orderDocs, latestVersionsMap] = await Promise.all([
        ProjectSaleConfigModel.findOne({
          builderId: params.builderId,
          projectId: params.projectId,
        }).lean(),
        ProjectSaleUnitModel.find({
          builderId: params.builderId,
          projectId: params.projectId,
        }).lean(),
        ProjectShareOrderModel.find({
          builderId: params.builderId,
          projectId: params.projectId,
          id: { $ne: existing.id },
        }).lean(),
        getLatestPricingVersionsByProjectIds([params.projectId]),
      ]);
      const latestVersion = latestVersionsMap.get(params.projectId) ?? null;
      const effectiveConfig = resolveEffectiveProjectSaleConfig(
        project,
        configDoc ? serializeSaleConfig(configDoc) : null,
        params.builderId,
        latestVersion
      );
      const summaryExcludingThis = computeProjectSalesSummary({
        project,
        config: effectiveConfig,
        units: unitDocs.map(serializeSaleUnit),
        orders: orderDocs.map(serializeShareOrder),
        waitlist: [],
        buyers: [],
        latestVersion,
      });
      const targetUnitDoc =
        existing.unitId !== null
          ? unitDocs.find((u) => u.id === existing.unitId)
          : undefined;
      const capCheck = checkUnitShareOrderCapacity({
        requestedShares: nextSharesCount,
        unit: targetUnitDoc ? serializeSaleUnit(targetUnitDoc) : null,
        projectUnitsCount: unitDocs.length,
        summary: summaryExcludingThis,
      });
      if (!capCheck.ok) {
        throw new SalesConflictError(
          capCheck.error ?? 'ظرفیت سهام برای ویرایش این قرارداد کافی نیست.'
        );
      }
    }

    if (
      raw.unitPriceApplied !== undefined &&
      raw.unitPriceApplied !== null &&
      raw.unitPriceApplied !== ''
    ) {
      const parsedPrice = Number(raw.unitPriceApplied);
      if (!Number.isFinite(parsedPrice) || parsedPrice < 0) {
        throw new SalesValidationError('نرخ اعمال‌شده معتبر نیست.');
      }
      nextUnitPriceApplied = Math.round(parsedPrice);
    }

    nextTotalAmount = Math.round(nextSharesCount * nextUnitPriceApplied);
    updateFields.sharesCount = nextSharesCount;
    updateFields.unitPriceApplied = nextUnitPriceApplied;
    updateFields.totalAmount = nextTotalAmount;

    if (
      raw.buybackCommitmentDateJalali !== undefined ||
      raw.commitmentDateJalali !== undefined ||
      raw.buybackAlarmDaysBefore !== undefined ||
      raw.alarmDaysBefore !== undefined
    ) {
      const buybackCheck = validateBuybackFields({
        buybackCommitmentDateJalali:
          raw.buybackCommitmentDateJalali !== undefined
            ? raw.buybackCommitmentDateJalali
            : raw.commitmentDateJalali !== undefined
              ? raw.commitmentDateJalali
              : existing.buybackCommitmentDateJalali ?? '',
        buybackAlarmDaysBefore:
          raw.buybackAlarmDaysBefore !== undefined
            ? raw.buybackAlarmDaysBefore
            : raw.alarmDaysBefore !== undefined
              ? raw.alarmDaysBefore
              : existing.buybackAlarmDaysBefore ?? DEFAULT_BUYBACK_ALARM_DAYS,
      });
      if (!buybackCheck.valid || !buybackCheck.data) {
        throw new SalesValidationError(
          buybackCheck.error ?? 'اطلاعات تعهد بازخرید معتبر نیست.'
        );
      }
      updateFields.buybackCommitmentDateJalali =
        buybackCheck.data.buybackCommitmentDateJalali;
      updateFields.buybackAlarmDaysBefore =
        buybackCheck.data.buybackAlarmDaysBefore;
    }
  } else {
    // Whole-unit contract
    if (
      raw.unitPriceApplied !== undefined &&
      raw.unitPriceApplied !== null &&
      raw.unitPriceApplied !== ''
    ) {
      const parsedPrice = Number(raw.unitPriceApplied);
      if (!Number.isFinite(parsedPrice) || parsedPrice < 0) {
        throw new SalesValidationError('قیمت کل واحد معتبر نیست.');
      }
      nextUnitPriceApplied = Math.round(parsedPrice);
      nextTotalAmount = nextUnitPriceApplied;
      updateFields.unitPriceApplied = nextUnitPriceApplied;
      updateFields.totalAmount = nextTotalAmount;
    }
  }

  // Optional payment updates + Treasury sync
  const prevStepsMap = new Map(
    (existing.paymentSteps ?? []).map((s) => [s.id, s])
  );
  let nextStepsForSync: ProjectSalePaymentStep[] | null = null;
  let nextPaidForOrderSync: number | null = null;

  if (Array.isArray(raw.paymentSteps)) {
    if (raw.paymentSteps.length > 0) {
      const checked = validatePaymentStepsInput(
        raw.paymentSteps,
        nextTotalAmount
      );
      if (!checked.valid || !checked.steps || !checked.summary) {
        throw new SalesValidationError(
          checked.error ?? 'مراحل پرداخت با مبلغ کل جدید مطابقت ندارد.'
        );
      }
      nextStepsForSync = checked.steps.map((s) => {
        const prev = prevStepsMap.get(s.id);
        return {
          ...s,
          bankAccountId:
            prev?.bankAccountId ??
            params.bankAccountId ??
            existing.bankAccountId ??
            null,
          bankAccountName:
            prev?.bankAccountName ?? existing.bankAccountName ?? '',
          treasuryTransactionId: prev?.treasuryTransactionId ?? null,
          treasurySyncedAmount: prev?.treasurySyncedAmount ?? 0,
          checkNumber: s.checkNumber || prev?.checkNumber || '',
          linkedCheckId: s.linkedCheckId ?? prev?.linkedCheckId ?? null,
        };
      });
      updateFields.paymentSteps = nextStepsForSync;
      updateFields.paidAmount = checked.summary.paidAmount;
      updateFields.paymentStatus = checked.summary.paymentStatus;
    } else if (
      raw.paidAmount !== undefined &&
      raw.paidAmount !== null &&
      raw.paidAmount !== ''
    ) {
      const p = Number(raw.paidAmount);
      if (!Number.isFinite(p) || p < 0) {
        throw new SalesValidationError('مبلغ پرداخت‌شده نامعتبر است.');
      }
      updateFields.paymentSteps = [];
      nextPaidForOrderSync = Math.round(p);
      updateFields.paidAmount = nextPaidForOrderSync;
      updateFields.paymentStatus =
        raw.paymentStatus === 'paid' ||
        raw.paymentStatus === 'partial' ||
        raw.paymentStatus === 'pending'
          ? raw.paymentStatus
          : nextPaidForOrderSync >= nextTotalAmount && nextTotalAmount > 0
            ? 'paid'
            : nextPaidForOrderSync > 0
              ? 'partial'
              : 'pending';
    }
  } else if (
    raw.paidAmount !== undefined &&
    raw.paidAmount !== null &&
    raw.paidAmount !== ''
  ) {
    const p = Number(raw.paidAmount);
    if (!Number.isFinite(p) || p < 0) {
      throw new SalesValidationError('مبلغ پرداخت‌شده نامعتبر است.');
    }
    nextPaidForOrderSync = Math.round(p);
    updateFields.paidAmount = nextPaidForOrderSync;
    if (
      raw.paymentStatus === 'paid' ||
      raw.paymentStatus === 'partial' ||
      raw.paymentStatus === 'pending'
    ) {
      updateFields.paymentStatus = raw.paymentStatus;
    } else {
      updateFields.paymentStatus =
        nextPaidForOrderSync >= nextTotalAmount && nextTotalAmount > 0
          ? 'paid'
          : nextPaidForOrderSync > 0
            ? 'partial'
            : 'pending';
    }
  } else if (
    raw.paymentStatus === 'paid' ||
    raw.paymentStatus === 'partial' ||
    raw.paymentStatus === 'pending'
  ) {
    updateFields.paymentStatus = raw.paymentStatus;
  }

  try {
    if (nextStepsForSync) {
      let totalSynced = 0;
      const syncedSteps = [...nextStepsForSync];
      const nextStepIds = new Set(syncedSteps.map((s) => s.id));
      for (const prevStep of existing.paymentSteps ?? []) {
        if (
          !nextStepIds.has(prevStep.id) &&
          (prevStep.treasurySyncedAmount ?? 0) > 0
        ) {
          await syncProjectSaleTreasuryDelta({
            userId: params.builderId,
            sourceType: 'project_sale_step',
            sourceKey: `order:${existing.id}:step:${prevStep.id}`,
            projectId: project.id,
            projectName: project.name,
            orderId: existing.id,
            stepId: prevStep.id,
            buyerId: nextBuyerId,
            buyerName: nextBuyerName,
            bankAccountId: prevStep.bankAccountId ?? params.bankAccountId ?? null,
            targetPaidAmount: 0,
            previousSyncedAmount: prevStep.treasurySyncedAmount ?? 0,
            currency: project.currency,
            dateJalali: getTodayJalali(),
            description: `ویرایش/حذف مرحله پرداخت ${prevStep.stepNumber} قرارداد #${existing.id}`,
          });
        }
      }
      for (let i = 0; i < syncedSteps.length; i++) {
        const step = syncedSteps[i];
        if (isStepCheckMethod(step)) {
          if ((step.treasurySyncedAmount ?? 0) > 0) {
            await syncProjectSaleTreasuryDelta({
              userId: params.builderId,
              sourceType: 'project_sale_step',
              sourceKey: `order:${existing.id}:step:${step.id}`,
              projectId: project.id,
              projectName: project.name,
              orderId: existing.id,
              stepId: step.id,
              buyerId: nextBuyerId,
              buyerName: nextBuyerName,
              bankAccountId:
                step.bankAccountId ?? params.bankAccountId ?? null,
              targetPaidAmount: 0,
              previousSyncedAmount: step.treasurySyncedAmount ?? 0,
              currency: project.currency,
              dateJalali: getTodayJalali(),
              description: `انتقال مرحله ${step.stepNumber} قرارداد #${existing.id} به چک خزانه‌داری`,
            });
          }
          const checkRes = await syncSaleStepToTreasuryCheck({
            builderId: params.builderId,
            projectId: project.id,
            projectName: project.name,
            orderId: existing.id,
            buyerId: nextBuyerId,
            buyerName: nextBuyerName,
            saleDateJalali:
              (updateFields.saleDateJalali as string | undefined) ||
              existing.saleDateJalali,
            bankAccountId:
              params.bankAccountId ??
              step.bankAccountId ??
              existing.bankAccountId ??
              null,
            step: { ...step, paymentMethod: 'check' },
          });
          syncedSteps[i] = {
            ...step,
            paymentMethod: 'check',
            checkNumber: checkRes.checkNumber,
            linkedCheckId: checkRes.linkedCheckId,
            bankAccountId: checkRes.bankAccountId,
            bankAccountName: checkRes.bankAccountName,
            treasurySyncedAmount: 0,
          };
          continue;
        }
        const targetPaid =
          step.status === 'paid'
            ? step.paidAmount > 0
              ? step.paidAmount
              : step.amount
            : 0;
        const syncRes = await syncProjectSaleTreasuryDelta({
          userId: params.builderId,
          sourceType: 'project_sale_step',
          sourceKey: `order:${existing.id}:step:${step.id}`,
          projectId: project.id,
          projectName: project.name,
          orderId: existing.id,
          stepId: step.id,
          buyerId: nextBuyerId,
          buyerName: nextBuyerName,
          bankAccountId:
            params.bankAccountId ??
            step.bankAccountId ??
            existing.bankAccountId ??
            null,
          targetPaidAmount: targetPaid,
          previousSyncedAmount: step.treasurySyncedAmount ?? 0,
          currency: project.currency,
          dateJalali: step.paidDateJalali || getTodayJalali(),
          description: `ویرایش مرحله ${step.stepNumber} (${step.title}) قرارداد فروش #${existing.id} — ${nextBuyerName}`,
        });
        syncedSteps[i] = {
          ...step,
          linkedCheckId: null,
          checkNumber: '',
          bankAccountId: syncRes.bankAccountId,
          bankAccountName: syncRes.bankAccountName,
          treasuryTransactionId:
            syncRes.transaction?.id ?? step.treasuryTransactionId ?? null,
          treasurySyncedAmount: syncRes.syncedAmount,
        };
        totalSynced += syncRes.syncedAmount;
      }
      const keepCheckIds = syncedSteps
        .filter((s) => isStepCheckMethod(s) && typeof s.linkedCheckId === 'number' && s.linkedCheckId > 0)
        .map((s) => s.linkedCheckId as number);
      await cleanupRemovedLinkedChecksForOrder({
        builderId: params.builderId,
        orderId: existing.id,
        prevSteps: existing.paymentSteps ?? [],
        keepCheckIds,
        actorName: params.actorName,
        reason: `ویرایش قرارداد فروش #${existing.id}`,
      });
      updateFields.paymentSteps = syncedSteps;
      updateFields.treasurySyncedAmount = totalSynced;
    } else if (nextPaidForOrderSync !== null) {
      if (Array.isArray(updateFields.paymentSteps)) {
        await cleanupRemovedLinkedChecksForOrder({
          builderId: params.builderId,
          orderId: existing.id,
          prevSteps: existing.paymentSteps ?? [],
          keepCheckIds: [],
          actorName: params.actorName,
          reason: `تغییر قرارداد فروش #${existing.id} به پرداخت یکجا`,
        });
      }
      const syncRes = await syncProjectSaleTreasuryDelta({
        userId: params.builderId,
        sourceType: 'project_sale_order',
        sourceKey: `order:${existing.id}`,
        projectId: project.id,
        projectName: project.name,
        orderId: existing.id,
        stepId: null,
        buyerId: nextBuyerId,
        buyerName: nextBuyerName,
        bankAccountId: params.bankAccountId ?? existing.bankAccountId ?? null,
        targetPaidAmount: nextPaidForOrderSync,
        previousSyncedAmount: existing.treasurySyncedAmount ?? 0,
        currency: project.currency,
        dateJalali: getTodayJalali(),
        description: `ویرایش قرارداد فروش #${existing.id} — ${nextBuyerName}`,
      });
      updateFields.bankAccountId = syncRes.bankAccountId;
      updateFields.bankAccountName = syncRes.bankAccountName;
      updateFields.treasurySyncedAmount = syncRes.syncedAmount;
      if (syncRes.transaction) {
        updateFields.treasuryTransactionId = syncRes.transaction.id;
      }
    }
  } catch (err) {
    if (err instanceof TreasuryValidationError) {
      throw new SalesValidationError(err.message);
    }
    throw err;
  }

  const updatedOrderDoc = await ProjectShareOrderModel.findOneAndUpdate(
    {
      builderId: params.builderId,
      projectId: params.projectId,
      id: params.orderId,
    },
    { $set: updateFields },
    { returnDocument: 'after' }
  ).lean();
  if (!updatedOrderDoc) {
    throw new SalesNotFoundError('قرارداد فروش موردنظر یافت نشد.');
  }

  // Keep linked whole-unit buyer & sold date in sync when edited
  let updatedUnit: ProjectSaleUnit | null = null;
  if (
    existing.saleType === 'unit' &&
    typeof existing.unitId === 'number' &&
    (updatedBuyer !== null || updateFields.saleDateJalali !== undefined)
  ) {
    const unitSet: Record<string, unknown> = {};
    if (updatedBuyer !== null) unitSet.buyerId = nextBuyerId;
    if (updateFields.saleDateJalali !== undefined) {
      unitSet.soldDateJalali = updateFields.saleDateJalali;
    }
    const unitDoc = await ProjectSaleUnitModel.findOneAndUpdate(
      {
        builderId: params.builderId,
        projectId: params.projectId,
        id: existing.unitId,
      },
      { $set: unitSet },
      { returnDocument: 'after' }
    ).lean();
    if (unitDoc) {
      updatedUnit = serializeSaleUnit(unitDoc);
    }
  }

  return {
    order: serializeShareOrder(updatedOrderDoc),
    buyer: updatedBuyer,
    unit: updatedUnit,
  };
}

export async function createSellQueueEntry(params: {
  builderId: number;
  projectId: number;
  rawInput: Record<string, unknown>;
  sellerId?: number | null;
  counterpartyId?: number | null;
  fallbackPhone?: string | null;
  sellerInput?: Record<string, unknown> | null;
}): Promise<{ entry: ProjectSellQueueEntry; buyer: ProjectBuyerAccount }> {
  await connectToDatabase();
  await requireBuilderProject(params.builderId, params.projectId);

  const validated = validateSellQueueInput(params.rawInput);
  if (!validated.valid || !validated.data) {
    throw new SalesValidationError(
      validated.error ?? 'اطلاعات صف فروش معتبر نیست.'
    );
  }

  const seller = await resolveOrCreateBuyer({
    builderId: params.builderId,
    buyerId: params.sellerId,
    counterpartyId: params.counterpartyId,
    fallbackPhone: params.fallbackPhone,
    buyerInput: params.sellerInput,
  });

  let unitTitle = '';
  let resolvedUnitId = validated.data.unitId;
  let commitmentDateJalali = validated.data.commitmentDateJalali;
  let alarmDaysBefore = validated.data.alarmDaysBefore;

  if (validated.data.sourceOrderId !== null) {
    const orderDoc = await ProjectShareOrderModel.findOne({
      builderId: params.builderId,
      projectId: params.projectId,
      id: validated.data.sourceOrderId,
    }).lean();
    if (orderDoc) {
      if (resolvedUnitId === null && typeof orderDoc.unitId === 'number') {
        resolvedUnitId = orderDoc.unitId;
      }
      if (!unitTitle && orderDoc.unitTitle) {
        unitTitle = orderDoc.unitTitle;
      }
      if (!commitmentDateJalali && orderDoc.buybackCommitmentDateJalali) {
        commitmentDateJalali = orderDoc.buybackCommitmentDateJalali;
      }
      if (
        params.rawInput.alarmDaysBefore === undefined &&
        typeof orderDoc.buybackAlarmDaysBefore === 'number'
      ) {
        alarmDaysBefore = orderDoc.buybackAlarmDaysBefore;
      }
    }
  }

  if (resolvedUnitId !== null && !unitTitle) {
    const unitDoc = await ProjectSaleUnitModel.findOne({
      builderId: params.builderId,
      projectId: params.projectId,
      id: resolvedUnitId,
    }).lean();
    if (unitDoc) {
      unitTitle = unitDoc.title;
    }
  }

  const id = await getNextSequence('project_sell_queue_entries');
  const created = await ProjectSellQueueEntryModel.create({
    id,
    builderId: params.builderId,
    projectId: params.projectId,
    sellerId: seller.id,
    sellerName: seller.fullName,
    sellerPhone: seller.phone,
    sourceOrderId: validated.data.sourceOrderId,
    unitId: resolvedUnitId,
    unitTitle,
    sharesCount: validated.data.sharesCount,
    askingPricePerSqm: validated.data.askingPricePerSqm,
    askingTotalPrice: validated.data.askingTotalPrice,
    commitmentDateJalali,
    alarmDaysBefore,
    status: validated.data.status,
    requestedDateJalali: validated.data.requestedDateJalali,
    notes: validated.data.notes,
  });

  return {
    entry: serializeSellQueueEntry(created.toObject()),
    buyer: seller,
  };
}

export async function updateSellQueueEntry(params: {
  builderId: number;
  projectId: number;
  entryId: number;
  rawInput: Record<string, unknown>;
}): Promise<ProjectSellQueueEntry> {
  await connectToDatabase();
  const existing = await ProjectSellQueueEntryModel.findOne({
    builderId: params.builderId,
    projectId: params.projectId,
    id: params.entryId,
  }).lean();
  if (!existing) {
    throw new SalesNotFoundError('رکورد صف فروش یافت نشد.');
  }

  const raw = params.rawInput;
  const updateSet: Record<string, unknown> = {};

  if (
    raw.status === 'waiting' ||
    raw.status === 'matched' ||
    raw.status === 'sold' ||
    raw.status === 'canceled'
  ) {
    updateSet.status = raw.status as ProjectSellQueueStatus;
  }

  if (typeof raw.notes === 'string') {
    updateSet.notes = raw.notes.trim().slice(0, 500);
  }

  if (
    raw.sharesCount !== undefined ||
    raw.askingPricePerSqm !== undefined ||
    raw.askingTotalPrice !== undefined ||
    raw.commitmentDateJalali !== undefined ||
    raw.alarmDaysBefore !== undefined ||
    raw.requestedDateJalali !== undefined ||
    raw.unitId !== undefined
  ) {
    const merged = {
      sourceOrderId:
        raw.sourceOrderId !== undefined ? raw.sourceOrderId : existing.sourceOrderId,
      unitId: raw.unitId !== undefined ? raw.unitId : existing.unitId,
      sharesCount:
        raw.sharesCount !== undefined ? raw.sharesCount : existing.sharesCount,
      askingPricePerSqm:
        raw.askingPricePerSqm !== undefined
          ? raw.askingPricePerSqm
          : existing.askingPricePerSqm,
      askingTotalPrice:
        raw.askingTotalPrice !== undefined
          ? raw.askingTotalPrice
          : existing.askingTotalPrice,
      commitmentDateJalali:
        raw.commitmentDateJalali !== undefined
          ? raw.commitmentDateJalali
          : existing.commitmentDateJalali,
      alarmDaysBefore:
        raw.alarmDaysBefore !== undefined
          ? raw.alarmDaysBefore
          : existing.alarmDaysBefore,
      status: raw.status !== undefined ? raw.status : existing.status,
      requestedDateJalali:
        raw.requestedDateJalali !== undefined
          ? raw.requestedDateJalali
          : existing.requestedDateJalali,
      notes: raw.notes !== undefined ? raw.notes : existing.notes,
    };
    const validated = validateSellQueueInput(merged);
    if (!validated.valid || !validated.data) {
      throw new SalesValidationError(
        validated.error ?? 'اطلاعات ویرایش صف فروش معتبر نیست.'
      );
    }

    updateSet.sourceOrderId = validated.data.sourceOrderId;
    updateSet.unitId = validated.data.unitId;
    updateSet.sharesCount = validated.data.sharesCount;
    updateSet.askingPricePerSqm = validated.data.askingPricePerSqm;
    updateSet.askingTotalPrice = validated.data.askingTotalPrice;
    updateSet.commitmentDateJalali = validated.data.commitmentDateJalali;
    updateSet.alarmDaysBefore = validated.data.alarmDaysBefore;
    updateSet.status = validated.data.status;
    updateSet.requestedDateJalali = validated.data.requestedDateJalali;
    updateSet.notes = validated.data.notes;

    if (validated.data.unitId !== null) {
      const unitDoc = await ProjectSaleUnitModel.findOne({
        builderId: params.builderId,
        projectId: params.projectId,
        id: validated.data.unitId,
      }).lean();
      updateSet.unitTitle = unitDoc?.title ?? '';
    } else {
      updateSet.unitTitle = '';
    }
  }

  const updated = await ProjectSellQueueEntryModel.findOneAndUpdate(
    {
      builderId: params.builderId,
      projectId: params.projectId,
      id: params.entryId,
    },
    { $set: updateSet },
    { returnDocument: 'after' }
  ).lean();
  if (!updated) {
    throw new SalesNotFoundError('رکورد صف فروش یافت نشد.');
  }
  return serializeSellQueueEntry(updated);
}

export async function deleteSellQueueEntry(params: {
  builderId: number;
  projectId: number;
  entryId: number;
}): Promise<boolean> {
  await connectToDatabase();
  const res = await ProjectSellQueueEntryModel.deleteOne({
    builderId: params.builderId,
    projectId: params.projectId,
    id: params.entryId,
  });
  return res.deletedCount > 0;
}

export function mapSalesRepoError(
  error: unknown
): { status: number; message: string } | null {
  if (error instanceof DatabaseConfigError) {
    return { status: 500, message: error.message };
  }
  if (error instanceof SalesValidationError) {
    return { status: 400, message: error.message };
  }
  if (error instanceof SalesConflictError) {
    return { status: 409, message: error.message };
  }
  if (error instanceof SalesNotFoundError) {
    return { status: 404, message: error.message };
  }
  return null;
}
