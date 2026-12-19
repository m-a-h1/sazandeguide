import mongoose, { Schema, type Model } from 'mongoose';
import type {
  DecisionTargetType,
  MarketEvidenceConfidence,
  MarketEvidenceKind,
  MarketEvidencePaymentStep,
  ProjectCurrency,
} from '../types/app';

export interface PropertyMarketEvidenceDoc {
  id: number;
  builderId: number;
  targetType: DecisionTargetType;
  targetId: number;
  kind: MarketEvidenceKind;
  title: string;
  priceTotal: number | null;
  pricePerSqm: number | null;
  areaSqm: number | null;
  floorNumber: number | null;
  locationText: string;
  currency: ProjectCurrency;
  evidenceDateJalali: string;
  paymentTerms: string;
  paymentSteps: MarketEvidencePaymentStep[];
  sourceName: string;
  confidence: MarketEvidenceConfidence;
  notes: string;
  createdAt: Date;
  updatedAt: Date;
}

const EvidencePaymentStepSubSchema = new Schema<MarketEvidencePaymentStep>(
  {
    title: { type: String, required: true, trim: true },
    amount: { type: Number, required: true, min: 0 },
    dueDateJalali: { type: String, default: '', trim: true },
    confirmed: { type: Boolean, default: false },
  },
  { _id: false }
);

const PropertyMarketEvidenceSchema = new Schema<PropertyMarketEvidenceDoc>(
  {
    id: { type: Number, required: true, unique: true, index: true },
    builderId: { type: Number, required: true, index: true },
    targetType: {
      type: String,
      required: true,
      enum: ['project', 'property_asset'],
    },
    targetId: { type: Number, required: true },
    kind: {
      type: String,
      required: true,
      enum: ['asking_listing', 'actual_transaction', 'formal_offer'],
      index: true,
    },
    title: { type: String, required: true, trim: true },
    priceTotal: { type: Number, default: null },
    pricePerSqm: { type: Number, default: null },
    areaSqm: { type: Number, default: null },
    floorNumber: { type: Number, default: null },
    locationText: { type: String, default: '', trim: true },
    currency: {
      type: String,
      enum: ['تعیین‌نشده', 'تومان', 'ریال'],
      default: 'تعیین‌نشده',
    },
    evidenceDateJalali: { type: String, default: '', trim: true },
    paymentTerms: { type: String, default: '', trim: true },
    paymentSteps: { type: [EvidencePaymentStepSubSchema], default: [] },
    sourceName: { type: String, default: '', trim: true },
    confidence: {
      type: String,
      enum: ['high', 'medium', 'low'],
      default: 'medium',
    },
    notes: { type: String, default: '', trim: true },
  },
  { timestamps: true, versionKey: false }
);

PropertyMarketEvidenceSchema.index({
  builderId: 1,
  targetType: 1,
  targetId: 1,
  kind: 1,
  id: -1,
});

export const PropertyMarketEvidenceModel: Model<PropertyMarketEvidenceDoc> =
  (mongoose.models
    .PropertyMarketEvidence as Model<PropertyMarketEvidenceDoc>) ||
  mongoose.model<PropertyMarketEvidenceDoc>(
    'PropertyMarketEvidence',
    PropertyMarketEvidenceSchema
  );
