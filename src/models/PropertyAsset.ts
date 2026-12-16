import mongoose, { Schema, type Model } from 'mongoose';
import type { PropertyAssetType } from '../types/app';

export interface PropertyAssetDoc {
  id: number;
  builderId: number;
  type: PropertyAssetType;
  title: string;
  estimatedTotalValue: number;
  purchaseValue: number | null;
  areaSqm: number | null;
  usefulAreaSqm: number | null;
  weightGrams: number | null;
  karat: number | null;
  coinCount: number | null;
  currencyAmount: number | null;
  quantity: number | null;
  unitLabel: string;
  unitPrice: number | null;
  floorsOrUnitNo: string;
  documentStatus: string;
  locationOrHolder: string;
  acquisitionDateJalali: string;
  notes: string;
  createdAt: Date;
  updatedAt: Date;
}

const PropertyAssetSchema = new Schema<PropertyAssetDoc>(
  {
    id: { type: Number, required: true, unique: true, index: true },
    builderId: { type: Number, required: true, index: true },
    type: {
      type: String,
      required: true,
      enum: ['land', 'building', 'unit', 'commercial', 'gold', 'dollar', 'other'],
      index: true,
    },
    title: { type: String, required: true, trim: true },
    estimatedTotalValue: { type: Number, required: true, min: 0 },
    purchaseValue: { type: Number, default: null },
    areaSqm: { type: Number, default: null },
    usefulAreaSqm: { type: Number, default: null },
    weightGrams: { type: Number, default: null },
    karat: { type: Number, default: null },
    coinCount: { type: Number, default: null },
    currencyAmount: { type: Number, default: null },
    quantity: { type: Number, default: null },
    unitLabel: { type: String, default: '' },
    unitPrice: { type: Number, default: null },
    floorsOrUnitNo: { type: String, default: '' },
    documentStatus: { type: String, default: '' },
    locationOrHolder: { type: String, default: '' },
    acquisitionDateJalali: { type: String, default: '' },
    notes: { type: String, default: '' },
  },
  { timestamps: true, versionKey: false }
);

PropertyAssetSchema.index({ builderId: 1, type: 1, id: -1 });

export const PropertyAssetModel: Model<PropertyAssetDoc> =
  (mongoose.models.PropertyAsset as Model<PropertyAssetDoc>) ||
  mongoose.model<PropertyAssetDoc>('PropertyAsset', PropertyAssetSchema);
