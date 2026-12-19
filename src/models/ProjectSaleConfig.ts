import mongoose, { Schema, type Model } from 'mongoose';
import type { ProjectFloorPriceConfig } from '../types/app';

export interface ProjectSaleConfigDoc {
  id: number;
  builderId: number;
  projectId: number;
  salesEnabled: boolean;
  totalShares: number;
  shareUnitPrice: number;
  interestPercent: number;
  followLatestVersion: boolean;
  defaultUnitAreaSqm: number;
  floorPrices: ProjectFloorPriceConfig[];
  notes: string;
  createdAt: Date;
  updatedAt: Date;
}

const FloorPriceSchema = new Schema<ProjectFloorPriceConfig>(
  {
    floorNumber: { type: Number, required: true },
    label: { type: String, required: true },
    pricePerSqm: { type: Number, default: 0 },
    isCustomPrice: { type: Boolean, default: false },
    notes: { type: String, default: '' },
  },
  { _id: false }
);

const ProjectSaleConfigSchema = new Schema<ProjectSaleConfigDoc>(
  {
    id: { type: Number, required: true, unique: true, index: true },
    builderId: { type: Number, required: true, index: true },
    projectId: { type: Number, required: true, index: true },
    salesEnabled: { type: Boolean, default: true },
    totalShares: { type: Number, required: true, default: 100 },
    shareUnitPrice: { type: Number, default: 0 },
    interestPercent: { type: Number, default: 0 },
    followLatestVersion: { type: Boolean, default: true },
    defaultUnitAreaSqm: { type: Number, default: 100 },
    floorPrices: { type: [FloorPriceSchema], default: [] },
    notes: { type: String, default: '' },
  },
  { timestamps: true, versionKey: false }
);

ProjectSaleConfigSchema.index(
  { builderId: 1, projectId: 1 },
  { unique: true }
);

export const ProjectSaleConfigModel: Model<ProjectSaleConfigDoc> =
  (mongoose.models.ProjectSaleConfig as Model<ProjectSaleConfigDoc>) ||
  mongoose.model<ProjectSaleConfigDoc>(
    'ProjectSaleConfig',
    ProjectSaleConfigSchema
  );
