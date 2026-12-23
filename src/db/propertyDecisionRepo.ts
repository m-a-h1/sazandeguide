import { connectToDatabase } from '../lib/mongodb';
import { getNextSequence } from '../models/Counter';
import { ProjectModel } from '../models/Project';
import { PropertyAssetModel } from '../models/PropertyAsset';
import {
  PropertyDecisionChatModel,
  type PropertyDecisionChatDoc,
} from '../models/PropertyDecisionChat';
import {
  PropertyDecisionProfileModel,
  type PropertyDecisionProfileDoc,
} from '../models/PropertyDecisionProfile';
import {
  PropertyMarketEvidenceModel,
  type PropertyMarketEvidenceDoc,
} from '../models/PropertyMarketEvidence';
import type {
  DecisionChatMessage,
  DecisionChatThread,
  DecisionTargetType,
  ProjectCurrency,
  PropertyDecisionProfile,
  PropertyMarketEvidence,
} from '../types/app';

function serializeProfile(
  doc: PropertyDecisionProfileDoc
): PropertyDecisionProfile {
  return {
    id: doc.id,
    builderId: doc.builderId,
    targetType: doc.targetType,
    targetId: doc.targetId,
    currency: (doc.currency as ProjectCurrency) ?? 'تعیین‌نشده',
    ownershipSharePercent:
      typeof doc.ownershipSharePercent === 'number'
        ? doc.ownershipSharePercent
        : null,
    monthlyRentIncome:
      typeof doc.monthlyRentIncome === 'number' ? doc.monthlyRentIncome : null,
    monthlyHoldingCost:
      typeof doc.monthlyHoldingCost === 'number' ? doc.monthlyHoldingCost : null,
    remainingConstructionCost:
      typeof doc.remainingConstructionCost === 'number'
        ? doc.remainingConstructionCost
        : null,
    committedCashAmount:
      typeof doc.committedCashAmount === 'number' ? doc.committedCashAmount : null,
    annualDiscountRatePercent:
      typeof doc.annualDiscountRatePercent === 'number'
        ? doc.annualDiscountRatePercent
        : null,
    sellingCostPercent:
      typeof doc.sellingCostPercent === 'number' ? doc.sellingCostPercent : null,
    holdingHorizonMonths:
      typeof doc.holdingHorizonMonths === 'number'
        ? doc.holdingHorizonMonths
        : null,
    expectedAnnualAppreciationPercent:
      typeof doc.expectedAnnualAppreciationPercent === 'number'
        ? doc.expectedAnnualAppreciationPercent
        : null,
    currentEstimatedValue:
      typeof doc.currentEstimatedValue === 'number'
        ? doc.currentEstimatedValue
        : null,
    alternativeOpportunity: doc.alternativeOpportunity ?? null,
    notes: doc.notes ?? '',
    updatedBy: doc.updatedBy ?? '',
    createdAt: doc.createdAt ? new Date(doc.createdAt).toISOString() : undefined,
    updatedAt: doc.updatedAt ? new Date(doc.updatedAt).toISOString() : undefined,
  };
}

function serializeEvidence(
  doc: PropertyMarketEvidenceDoc
): PropertyMarketEvidence {
  return {
    id: doc.id,
    builderId: doc.builderId,
    targetType: doc.targetType,
    targetId: doc.targetId,
    kind: doc.kind,
    title: doc.title,
    priceTotal: typeof doc.priceTotal === 'number' ? doc.priceTotal : null,
    pricePerSqm: typeof doc.pricePerSqm === 'number' ? doc.pricePerSqm : null,
    areaSqm: typeof doc.areaSqm === 'number' ? doc.areaSqm : null,
    floorNumber: typeof doc.floorNumber === 'number' ? doc.floorNumber : null,
    locationText: doc.locationText ?? '',
    currency: (doc.currency as ProjectCurrency) ?? 'تعیین‌نشده',
    evidenceDateJalali: doc.evidenceDateJalali ?? '',
    paymentTerms: doc.paymentTerms ?? '',
    paymentSteps: Array.isArray(doc.paymentSteps) ? doc.paymentSteps : [],
    sourceName: doc.sourceName ?? '',
    confidence: doc.confidence ?? 'medium',
    notes: doc.notes ?? '',
    createdAt: doc.createdAt ? new Date(doc.createdAt).toISOString() : undefined,
    updatedAt: doc.updatedAt ? new Date(doc.updatedAt).toISOString() : undefined,
  };
}

function serializeThread(doc: PropertyDecisionChatDoc): DecisionChatThread {
  return {
    id: doc.id,
    builderId: doc.builderId,
    actorId: doc.actorId,
    targetType: doc.targetType,
    targetId: doc.targetId,
    targetTitle: doc.targetTitle ?? '',
    title: doc.title,
    messages: Array.isArray(doc.messages) ? doc.messages : [],
    createdAt: doc.createdAt ? new Date(doc.createdAt).toISOString() : new Date().toISOString(),
    updatedAt: doc.updatedAt ? new Date(doc.updatedAt).toISOString() : new Date().toISOString(),
  };
}

export async function verifyDecisionTargetOwnership(
  builderId: number,
  targetType: DecisionTargetType,
  targetId: number
): Promise<{
  exists: boolean;
  ownerBuilderId: number | null;
  title: string;
  currency: ProjectCurrency;
}> {
  await connectToDatabase();
  if (targetType === 'portfolio') {
    return {
      exists: targetId === 0,
      ownerBuilderId: targetId === 0 ? builderId : null,
      title: 'کل مجموعه (تحلیل یکپارچه)',
      currency: 'تومان',
    };
  }
  if (targetType === 'project') {
    const project = await ProjectModel.findOne({ id: targetId, userId: builderId })
      .select({ id: 1, userId: 1, name: 1, currency: 1 })
      .lean();
    if (!project) {
      return { exists: false, ownerBuilderId: null, title: '', currency: 'تعیین‌نشده' };
    }
    return {
      exists: true,
      ownerBuilderId: project.userId,
      title: project.name,
      currency: (project.currency as ProjectCurrency) ?? 'تعیین‌نشده',
    };
  }

  const asset = await PropertyAssetModel.findOne({ id: targetId, builderId })
    .select({ id: 1, builderId: 1, title: 1 })
    .lean();
  if (!asset) {
    return { exists: false, ownerBuilderId: null, title: '', currency: 'تعیین‌نشده' };
  }
  const profile = await PropertyDecisionProfileModel.findOne({
    builderId,
    targetType: 'property_asset',
    targetId,
  })
    .select({ currency: 1 })
    .lean();

  return {
    exists: true,
    ownerBuilderId: asset.builderId,
    title: asset.title,
    currency: (profile?.currency as ProjectCurrency) ?? 'تومان',
  };
}

export async function getDecisionProfile(
  builderId: number,
  targetType: DecisionTargetType,
  targetId: number
): Promise<PropertyDecisionProfile | null> {
  await connectToDatabase();
  const doc = await PropertyDecisionProfileModel.findOne({
    builderId,
    targetType,
    targetId,
  }).lean();
  return doc ? serializeProfile(doc) : null;
}

export async function upsertDecisionProfile(params: {
  builderId: number;
  targetType: DecisionTargetType;
  targetId: number;
  patch: Record<string, unknown>;
  updatedBy: string;
}): Promise<PropertyDecisionProfile> {
  await connectToDatabase();
  const existing = await PropertyDecisionProfileModel.findOne({
    builderId: params.builderId,
    targetType: params.targetType,
    targetId: params.targetId,
  }).lean();

  if (existing) {
    const updated = await PropertyDecisionProfileModel.findOneAndUpdate(
      {
        builderId: params.builderId,
        targetType: params.targetType,
        targetId: params.targetId,
      },
      {
        $set: {
          ...params.patch,
          updatedBy: params.updatedBy,
        },
      },
      { returnDocument: 'after' }
    ).lean();
    return serializeProfile(updated ?? existing);
  }

  const id = await getNextSequence('propertyDecisionProfiles');
  const created = await PropertyDecisionProfileModel.create({
    id,
    builderId: params.builderId,
    targetType: params.targetType,
    targetId: params.targetId,
    currency: 'تومان',
    ...params.patch,
    updatedBy: params.updatedBy,
  });
  return serializeProfile(created.toObject());
}

export async function listMarketEvidence(
  builderId: number,
  targetType: DecisionTargetType,
  targetId: number
): Promise<PropertyMarketEvidence[]> {
  await connectToDatabase();
  const docs = await PropertyMarketEvidenceModel.find({
    builderId,
    targetType,
    targetId,
  })
    .sort({ id: -1 })
    .lean();
  return docs.map(serializeEvidence);
}

export async function createMarketEvidence(params: {
  builderId: number;
  targetType: DecisionTargetType;
  targetId: number;
  data: Omit<
    PropertyMarketEvidence,
    'id' | 'builderId' | 'targetType' | 'targetId' | 'createdAt' | 'updatedAt'
  >;
}): Promise<PropertyMarketEvidence> {
  await connectToDatabase();
  const id = await getNextSequence('propertyMarketEvidence');
  const created = await PropertyMarketEvidenceModel.create({
    id,
    builderId: params.builderId,
    targetType: params.targetType,
    targetId: params.targetId,
    ...params.data,
  });
  return serializeEvidence(created.toObject());
}

export async function getMarketEvidenceById(
  builderId: number,
  evidenceId: number
): Promise<PropertyMarketEvidence | null> {
  await connectToDatabase();
  const doc = await PropertyMarketEvidenceModel.findOne({
    id: evidenceId,
    builderId,
  }).lean();
  return doc ? serializeEvidence(doc) : null;
}

export async function deleteMarketEvidence(
  builderId: number,
  evidenceId: number
): Promise<boolean> {
  await connectToDatabase();
  const res = await PropertyMarketEvidenceModel.deleteOne({
    id: evidenceId,
    builderId,
  });
  return res.deletedCount > 0;
}

export async function listDecisionChatThreads(params: {
  builderId: number;
  actorId: number;
  targetType?: DecisionTargetType;
  targetId?: number;
}): Promise<DecisionChatThread[]> {
  await connectToDatabase();
  const filter: Record<string, unknown> = {
    builderId: params.builderId,
    actorId: params.actorId,
  };
  if (params.targetType && typeof params.targetId === 'number') {
    filter.targetType = params.targetType;
    filter.targetId = params.targetId;
  }
  const docs = await PropertyDecisionChatModel.find(filter)
    .sort({ updatedAt: -1, id: -1 })
    .limit(50)
    .lean();
  return docs.map(serializeThread);
}

export async function getDecisionChatThread(params: {
  builderId: number;
  actorId: number;
  threadId: number;
}): Promise<DecisionChatThread | null> {
  await connectToDatabase();
  const doc = await PropertyDecisionChatModel.findOne({
    id: params.threadId,
    builderId: params.builderId,
    actorId: params.actorId,
  }).lean();
  return doc ? serializeThread(doc) : null;
}

export async function createDecisionChatThread(params: {
  builderId: number;
  actorId: number;
  targetType: DecisionTargetType;
  targetId: number;
  targetTitle: string;
  title?: string;
}): Promise<DecisionChatThread> {
  await connectToDatabase();
  const id = await getNextSequence('propertyDecisionChats');
  const created = await PropertyDecisionChatModel.create({
    id,
    builderId: params.builderId,
    actorId: params.actorId,
    targetType: params.targetType,
    targetId: params.targetId,
    targetTitle: params.targetTitle,
    title: params.title?.trim() || `تحلیل ${params.targetTitle}`,
    messages: [],
  });
  return serializeThread(created.toObject());
}

export async function appendDecisionChatMessages(params: {
  builderId: number;
  actorId: number;
  threadId: number;
  messages: DecisionChatMessage[];
  newTitle?: string;
}): Promise<DecisionChatThread | null> {
  await connectToDatabase();
  const update: Record<string, unknown> = {
    $push: { messages: { $each: params.messages } },
  };
  if (params.newTitle) {
    update.$set = { title: params.newTitle.slice(0, 120) };
  }
  const doc = await PropertyDecisionChatModel.findOneAndUpdate(
    {
      id: params.threadId,
      builderId: params.builderId,
      actorId: params.actorId,
    },
    update,
    { returnDocument: 'after' }
  ).lean();
  return doc ? serializeThread(doc) : null;
}

export async function resolvePendingChatUpdate(params: {
  builderId: number;
  actorId: number;
  threadId: number;
  messageId: string;
  status: 'confirmed' | 'rejected';
  appliedAt?: string;
}): Promise<DecisionChatThread | null> {
  await connectToDatabase();
  const doc = await PropertyDecisionChatModel.findOneAndUpdate(
    {
      id: params.threadId,
      builderId: params.builderId,
      actorId: params.actorId,
      'messages.id': params.messageId,
    },
    {
      $set: {
        'messages.$.pendingUpdate.status': params.status,
        'messages.$.pendingUpdate.appliedAt':
          params.status === 'confirmed' ? (params.appliedAt ?? new Date().toISOString()) : null,
      },
    },
    { returnDocument: 'after' }
  ).lean();
  return doc ? serializeThread(doc) : null;
}

export async function deleteDecisionChatThread(params: {
  builderId: number;
  actorId: number;
  threadId: number;
}): Promise<boolean> {
  await connectToDatabase();
  const res = await PropertyDecisionChatModel.deleteOne({
    id: params.threadId,
    builderId: params.builderId,
    actorId: params.actorId,
  });
  return res.deletedCount > 0;
}
