import { connectToDatabase } from '../lib/mongodb';
import { hashPassword, verifyPassword } from '../lib/password';
import { getNextSequence } from '../models/Counter';
import {
  PropertyAssetModel,
  type PropertyAssetDoc,
} from '../models/PropertyAsset';
import { PropertyVaultConfigModel } from '../models/PropertyVaultConfig';
import type { PropertyAsset } from '../types/app';
import {
  summarizePropertiesPortfolio,
  type ValidatedPropertyAssetInput,
} from '../utils/properties';

export function serializePropertyAsset(doc: PropertyAssetDoc): PropertyAsset {
  return {
    id: doc.id,
    builderId: doc.builderId,
    type: doc.type,
    title: doc.title,
    estimatedTotalValue: doc.estimatedTotalValue ?? 0,
    purchaseValue:
      typeof doc.purchaseValue === 'number' ? doc.purchaseValue : null,
    areaSqm: typeof doc.areaSqm === 'number' ? doc.areaSqm : null,
    usefulAreaSqm:
      typeof doc.usefulAreaSqm === 'number' ? doc.usefulAreaSqm : null,
    weightGrams: typeof doc.weightGrams === 'number' ? doc.weightGrams : null,
    karat: typeof doc.karat === 'number' ? doc.karat : null,
    coinCount: typeof doc.coinCount === 'number' ? doc.coinCount : null,
    currencyAmount:
      typeof doc.currencyAmount === 'number' ? doc.currencyAmount : null,
    quantity: typeof doc.quantity === 'number' ? doc.quantity : null,
    unitLabel: doc.unitLabel ?? '',
    unitPrice: typeof doc.unitPrice === 'number' ? doc.unitPrice : null,
    floorsOrUnitNo: doc.floorsOrUnitNo ?? '',
    documentStatus: doc.documentStatus ?? '',
    locationOrHolder: doc.locationOrHolder ?? '',
    acquisitionDateJalali: doc.acquisitionDateJalali ?? '',
    notes: doc.notes ?? '',
    createdAt: doc.createdAt
      ? new Date(doc.createdAt).toISOString()
      : new Date().toISOString(),
    updatedAt: doc.updatedAt
      ? new Date(doc.updatedAt).toISOString()
      : new Date().toISOString(),
  };
}

export async function getPropertyVaultStatus(builderId: number): Promise<{
  configured: boolean;
  passwordVersion: number;
}> {
  await connectToDatabase();
  const cfg = await PropertyVaultConfigModel.findOne(
    { builderId },
    { passwordVersion: 1 }
  ).lean();
  if (!cfg) {
    return { configured: false, passwordVersion: 0 };
  }
  return {
    configured: true,
    passwordVersion:
      typeof cfg.passwordVersion === 'number' ? cfg.passwordVersion : 1,
  };
}

export async function setupPropertyVaultPassword(
  builderId: number,
  newPassword: string
): Promise<
  | { ok: true; passwordVersion: number }
  | { ok: false; reason: 'already_configured' }
> {
  await connectToDatabase();
  const existing = await PropertyVaultConfigModel.findOne(
    { builderId },
    { _id: 1 }
  ).lean();
  if (existing) {
    return { ok: false, reason: 'already_configured' };
  }

  const passwordHash = await hashPassword(newPassword);
  try {
    const created = await PropertyVaultConfigModel.create({
      builderId,
      passwordHash,
      passwordVersion: 1,
    });
    return { ok: true, passwordVersion: created.passwordVersion };
  } catch (err: unknown) {
    if (
      err &&
      typeof err === 'object' &&
      'code' in err &&
      (err as { code?: number }).code === 11000
    ) {
      return { ok: false, reason: 'already_configured' };
    }
    throw err;
  }
}

export async function verifyAndUnlockPropertyVault(
  builderId: number,
  password: string
): Promise<
  | { ok: true; passwordVersion: number }
  | { ok: false; reason: 'not_configured' | 'invalid_password' }
> {
  await connectToDatabase();
  const cfg = await PropertyVaultConfigModel.findOne({ builderId }).lean();
  if (!cfg) {
    return { ok: false, reason: 'not_configured' };
  }

  const valid = await verifyPassword(password, cfg.passwordHash);
  if (!valid) {
    return { ok: false, reason: 'invalid_password' };
  }

  return {
    ok: true,
    passwordVersion:
      typeof cfg.passwordVersion === 'number' ? cfg.passwordVersion : 1,
  };
}

export async function changePropertyVaultPassword(params: {
  builderId: number;
  currentPassword: string;
  newPassword: string;
}): Promise<
  | { ok: true; passwordVersion: number }
  | { ok: false; reason: 'not_configured' | 'invalid_current' }
> {
  await connectToDatabase();
  const cfg = await PropertyVaultConfigModel.findOne({
    builderId: params.builderId,
  }).lean();
  if (!cfg) {
    return { ok: false, reason: 'not_configured' };
  }

  const matches = await verifyPassword(params.currentPassword, cfg.passwordHash);
  if (!matches) {
    return { ok: false, reason: 'invalid_current' };
  }

  const nextHash = await hashPassword(params.newPassword);
  const updated = await PropertyVaultConfigModel.findOneAndUpdate(
    { builderId: params.builderId },
    {
      $set: { passwordHash: nextHash },
      $inc: { passwordVersion: 1 },
    },
    { returnDocument: 'after' }
  ).lean();

  return {
    ok: true,
    passwordVersion:
      typeof updated?.passwordVersion === 'number'
        ? updated.passwordVersion
        : (cfg.passwordVersion ?? 1) + 1,
  };
}

export async function listPropertyAssetsWithSummary(builderId: number) {
  await connectToDatabase();
  const docs = await PropertyAssetModel.find({ builderId })
    .sort({ id: -1 })
    .lean();
  const assets = docs.map(serializePropertyAsset);
  return {
    assets,
    summary: summarizePropertiesPortfolio(assets),
  };
}

export async function createPropertyAsset(
  builderId: number,
  input: ValidatedPropertyAssetInput
) {
  await connectToDatabase();
  const id = await getNextSequence('property_assets');
  const created = await PropertyAssetModel.create({
    id,
    builderId,
    ...input,
  });
  const asset = serializePropertyAsset(created.toObject());
  const { summary } = await listPropertyAssetsWithSummary(builderId);
  return { asset, summary };
}

export async function updatePropertyAsset(
  builderId: number,
  assetId: number,
  input: ValidatedPropertyAssetInput
) {
  await connectToDatabase();
  const updated = await PropertyAssetModel.findOneAndUpdate(
    { builderId, id: assetId },
    { $set: input },
    { returnDocument: 'after' }
  ).lean();
  if (!updated) return null;
  const asset = serializePropertyAsset(updated);
  const { summary } = await listPropertyAssetsWithSummary(builderId);
  return { asset, summary };
}

export async function deletePropertyAsset(
  builderId: number,
  assetId: number
): Promise<{ deleted: boolean; summary: ReturnType<typeof summarizePropertiesPortfolio> }> {
  await connectToDatabase();
  const res = await PropertyAssetModel.deleteOne({ builderId, id: assetId });
  const { summary } = await listPropertyAssetsWithSummary(builderId);
  return {
    deleted: res.deletedCount > 0,
    summary,
  };
}
