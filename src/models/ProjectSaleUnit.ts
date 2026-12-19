import mongoose, { Schema, type Model } from 'mongoose';
import type { ProjectSaleUnitStatus } from '../types/app';

export interface ProjectSaleUnitDoc {
  id: number;
  builderId: number;
  projectId: number;
  unitCode: string;
  title: string;
  floorNumber: number;
  areaSqm: number;
  shareEquivalent: number;
  fixedPrice: number;
  autoPriceFromVersion: boolean;
  status: ProjectSaleUnitStatus;
  buyerId: number | null;
  soldDateJalali: string;
  notes: string;
  createdAt: Date;
  updatedAt: Date;
}

const ProjectSaleUnitSchema = new Schema<ProjectSaleUnitDoc>(
  {
    id: { type: Number, required: true, unique: true, index: true },
    builderId: { type: Number, required: true, index: true },
    projectId: { type: Number, required: true, index: true },
    unitCode: { type: String, default: '' },
    title: { type: String, required: true },
    floorNumber: { type: Number, required: true },
    areaSqm: { type: Number, required: true },
    shareEquivalent: { type: Number, required: true },
    fixedPrice: { type: Number, default: 0 },
    autoPriceFromVersion: { type: Boolean, default: false },
    status: {
      type: String,
      enum: ['available', 'reserved', 'sold'],
      default: 'available',
    },
    buyerId: { type: Number, default: null },
    soldDateJalali: { type: String, default: '' },
    notes: { type: String, default: '' },
  },
  { timestamps: true, versionKey: false }
);

ProjectSaleUnitSchema.index({ builderId: 1, projectId: 1, floorNumber: 1 });

export const ProjectSaleUnitModel: Model<ProjectSaleUnitDoc> =
  (mongoose.models.ProjectSaleUnit as Model<ProjectSaleUnitDoc>) ||
  mongoose.model<ProjectSaleUnitDoc>('ProjectSaleUnit', ProjectSaleUnitSchema);
