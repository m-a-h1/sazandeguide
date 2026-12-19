import mongoose, { Schema, type Model } from 'mongoose';
import type {
  AlternativeOpportunityInput,
  DecisionTargetType,
  ProjectCurrency,
} from '../types/app';

export interface PropertyDecisionProfileDoc {
  id: number;
  builderId: number;
  targetType: DecisionTargetType;
  targetId: number;
  currency: ProjectCurrency;
  ownershipSharePercent: number | null;
  monthlyRentIncome: number | null;
  monthlyHoldingCost: number | null;
  remainingConstructionCost: number | null;
  committedCashAmount: number | null;
  annualDiscountRatePercent: number | null;
  sellingCostPercent: number | null;
  holdingHorizonMonths: number | null;
  expectedAnnualAppreciationPercent: number | null;
  currentEstimatedValue: number | null;
  alternativeOpportunity: AlternativeOpportunityInput | null;
  notes: string;
  updatedBy: string;
  createdAt: Date;
  updatedAt: Date;
}

const AlternativeOpportunitySubSchema = new Schema<AlternativeOpportunityInput>(
  {
    title: { type: String, default: '', trim: true },
    capitalRequired: { type: Number, default: null },
    expectedAnnualReturnPercent: { type: Number, default: null },
    liquidityMonths: { type: Number, default: null },
    notes: { type: String, default: '', trim: true },
  },
  { _id: false }
);

const PropertyDecisionProfileSchema = new Schema<PropertyDecisionProfileDoc>(
  {
    id: { type: Number, required: true, unique: true, index: true },
    builderId: { type: Number, required: true, index: true },
    targetType: {
      type: String,
      required: true,
      enum: ['project', 'property_asset'],
    },
    targetId: { type: Number, required: true },
    currency: {
      type: String,
      enum: ['تعیین‌نشده', 'تومان', 'ریال'],
      default: 'تعیین‌نشده',
    },
    ownershipSharePercent: { type: Number, default: null },
    monthlyRentIncome: { type: Number, default: null },
    monthlyHoldingCost: { type: Number, default: null },
    remainingConstructionCost: { type: Number, default: null },
    committedCashAmount: { type: Number, default: null },
    annualDiscountRatePercent: { type: Number, default: null },
    sellingCostPercent: { type: Number, default: null },
    holdingHorizonMonths: { type: Number, default: null },
    expectedAnnualAppreciationPercent: { type: Number, default: null },
    currentEstimatedValue: { type: Number, default: null },
    alternativeOpportunity: {
      type: AlternativeOpportunitySubSchema,
      default: null,
    },
    notes: { type: String, default: '', trim: true },
    updatedBy: { type: String, default: '', trim: true },
  },
  { timestamps: true, versionKey: false }
);

PropertyDecisionProfileSchema.index(
  { builderId: 1, targetType: 1, targetId: 1 },
  { unique: true }
);

export const PropertyDecisionProfileModel: Model<PropertyDecisionProfileDoc> =
  (mongoose.models
    .PropertyDecisionProfile as Model<PropertyDecisionProfileDoc>) ||
  mongoose.model<PropertyDecisionProfileDoc>(
    'PropertyDecisionProfile',
    PropertyDecisionProfileSchema
  );
