import mongoose, { Schema, type Model } from 'mongoose';

export interface WarehouseMaterialDoc {
  id: number;
  builderId: number;
  name: string;
  category: string;
  unit: string;
  totalQuantity: number;
  location: string;
  unitEstimatedPrice: number | null;
  notes: string;
  source: 'manual' | 'ai';
  updatedByName: string;
  createdAt: Date;
  updatedAt: Date;
}

const WarehouseMaterialSchema = new Schema<WarehouseMaterialDoc>(
  {
    id: { type: Number, required: true, unique: true, index: true },
    builderId: { type: Number, required: true, index: true },
    name: { type: String, required: true, trim: true },
    category: { type: String, default: 'سایر مصالح', trim: true },
    unit: { type: String, default: 'عدد', trim: true },
    totalQuantity: { type: Number, required: true, min: 0, default: 0 },
    location: { type: String, default: 'انبار مرکزی', trim: true },
    unitEstimatedPrice: { type: Number, default: null },
    notes: { type: String, default: '', trim: true },
    source: { type: String, enum: ['manual', 'ai'], default: 'manual' },
    updatedByName: { type: String, default: '', trim: true },
  },
  { timestamps: true, versionKey: false }
);

WarehouseMaterialSchema.index({ builderId: 1, name: 1 });

export const WarehouseMaterialModel: Model<WarehouseMaterialDoc> =
  (mongoose.models.WarehouseMaterial as Model<WarehouseMaterialDoc>) ||
  mongoose.model<WarehouseMaterialDoc>(
    'WarehouseMaterial',
    WarehouseMaterialSchema
  );
