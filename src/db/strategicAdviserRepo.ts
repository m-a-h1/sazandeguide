import { connectToDatabase } from '../lib/mongodb';
import {
  AdviserStrategySettingsModel,
  type AdviserStrategySettingsDoc,
} from '../models/AdviserStrategySettings';
import { getNextSequence } from '../models/Counter';
import type { AdviserStrategySettings, ProjectCurrency } from '../types/app';
import {
  DEFAULT_STRATEGY_SETTINGS,
  type StrategySettingsPatchInput,
} from '../utils/strategicAdviser';

function serialize(doc: AdviserStrategySettingsDoc): AdviserStrategySettings {
  return {
    id: doc.id,
    builderId: doc.builderId,
    currency: (doc.currency as ProjectCurrency) ?? 'تومان',
    planningHorizonMonths:
      typeof doc.planningHorizonMonths === 'number'
        ? doc.planningHorizonMonths
        : DEFAULT_STRATEGY_SETTINGS.planningHorizonMonths,
    cashSafetyBufferAmount:
      typeof doc.cashSafetyBufferAmount === 'number'
        ? doc.cashSafetyBufferAmount
        : DEFAULT_STRATEGY_SETTINGS.cashSafetyBufferAmount,
    maxIdleCashAmount:
      typeof doc.maxIdleCashAmount === 'number'
        ? doc.maxIdleCashAmount
        : DEFAULT_STRATEGY_SETTINGS.maxIdleCashAmount,
    annualInflationAssumptionPercent:
      typeof doc.annualInflationAssumptionPercent === 'number'
        ? doc.annualInflationAssumptionPercent
        : DEFAULT_STRATEGY_SETTINGS.annualInflationAssumptionPercent,
    hedgingNotes:
      typeof doc.hedgingNotes === 'string' && doc.hedgingNotes.trim()
        ? doc.hedgingNotes
        : DEFAULT_STRATEGY_SETTINGS.hedgingNotes,
    updatedBy: doc.updatedBy ?? '',
    createdAt: doc.createdAt ? new Date(doc.createdAt).toISOString() : undefined,
    updatedAt: doc.updatedAt ? new Date(doc.updatedAt).toISOString() : undefined,
  };
}

export async function getStrategySettings(
  builderId: number
): Promise<AdviserStrategySettings> {
  await connectToDatabase();
  const doc = await AdviserStrategySettingsModel.findOne({ builderId }).lean();
  if (doc) return serialize(doc);
  return {
    id: 0,
    builderId,
    ...DEFAULT_STRATEGY_SETTINGS,
    updatedBy: '',
  };
}

export async function upsertStrategySettings(params: {
  builderId: number;
  patch: StrategySettingsPatchInput;
  updatedBy: string;
}): Promise<AdviserStrategySettings> {
  await connectToDatabase();
  const existing = await AdviserStrategySettingsModel.findOne({
    builderId: params.builderId,
  }).lean();

  if (existing) {
    const updated = await AdviserStrategySettingsModel.findOneAndUpdate(
      { builderId: params.builderId },
      {
        $set: {
          ...params.patch,
          updatedBy: params.updatedBy,
        },
      },
      { returnDocument: 'after' }
    ).lean();
    return serialize(updated ?? existing);
  }

  const id = await getNextSequence('adviserStrategySettings');
  const created = await AdviserStrategySettingsModel.create({
    id,
    builderId: params.builderId,
    ...DEFAULT_STRATEGY_SETTINGS,
    ...params.patch,
    updatedBy: params.updatedBy,
  });
  return serialize(created.toObject());
}
