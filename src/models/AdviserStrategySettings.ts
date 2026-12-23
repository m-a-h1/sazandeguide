import mongoose, { Schema, type Model } from 'mongoose';
import type { ProjectCurrency } from '../types/app';

export interface AdviserStrategySettingsDoc {
  id: number;
  builderId: number;
  currency: ProjectCurrency;
  planningHorizonMonths: number;
  cashSafetyBufferAmount: number;
  maxIdleCashAmount: number;
  annualInflationAssumptionPercent: number;
  hedgingNotes: string;
  updatedBy: string;
  createdAt: Date;
  updatedAt: Date;
}

const AdviserStrategySettingsSchema = new Schema<AdviserStrategySettingsDoc>(
  {
    id: { type: Number, required: true, unique: true, index: true },
    builderId: { type: Number, required: true, unique: true, index: true },
    currency: {
      type: String,
      enum: ['تعیین‌نشده', 'تومان', 'ریال'],
      default: 'تومان',
    },
    planningHorizonMonths: { type: Number, default: 6, min: 1, max: 60 },
    cashSafetyBufferAmount: { type: Number, default: 0, min: 0 },
    maxIdleCashAmount: { type: Number, default: 0, min: 0 },
    annualInflationAssumptionPercent: { type: Number, default: 40, min: 0, max: 300 },
    hedgingNotes: { type: String, default: '', trim: true },
    updatedBy: { type: String, default: '', trim: true },
  },
  { timestamps: true, versionKey: false }
);

export const AdviserStrategySettingsModel: Model<AdviserStrategySettingsDoc> =
  (mongoose.models
    .AdviserStrategySettings as Model<AdviserStrategySettingsDoc>) ||
  mongoose.model<AdviserStrategySettingsDoc>(
    'AdviserStrategySettings',
    AdviserStrategySettingsSchema
  );
