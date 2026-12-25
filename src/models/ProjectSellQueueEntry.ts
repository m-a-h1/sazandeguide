import mongoose, { Schema, type Model } from 'mongoose';
import type { ProjectSellQueueStatus } from '../types/app';

export interface ProjectSellQueueEntryDoc {
  id: number;
  builderId: number;
  projectId: number;
  sellerId: number;
  sellerName: string;
  sellerPhone: string;
  sourceOrderId: number | null;
  unitId: number | null;
  unitTitle: string;
  sharesCount: number;
  askingPricePerSqm: number;
  askingTotalPrice: number;
  commitmentDateJalali: string;
  alarmDaysBefore: number;
  status: ProjectSellQueueStatus;
  requestedDateJalali: string;
  notes: string;
  createdAt: Date;
  updatedAt: Date;
}

const ProjectSellQueueEntrySchema = new Schema<ProjectSellQueueEntryDoc>(
  {
    id: { type: Number, required: true, unique: true, index: true },
    builderId: { type: Number, required: true, index: true },
    projectId: { type: Number, required: true, index: true },
    sellerId: { type: Number, required: true, index: true },
    sellerName: { type: String, required: true },
    sellerPhone: { type: String, default: '' },
    sourceOrderId: { type: Number, default: null },
    unitId: { type: Number, default: null },
    unitTitle: { type: String, default: '' },
    sharesCount: { type: Number, required: true },
    askingPricePerSqm: { type: Number, default: 0 },
    askingTotalPrice: { type: Number, default: 0 },
    commitmentDateJalali: { type: String, default: '' },
    alarmDaysBefore: { type: Number, default: 14 },
    status: {
      type: String,
      enum: ['waiting', 'matched', 'sold', 'canceled'],
      default: 'waiting',
    },
    requestedDateJalali: { type: String, required: true },
    notes: { type: String, default: '' },
  },
  { timestamps: true, versionKey: false }
);

ProjectSellQueueEntrySchema.index({ builderId: 1, projectId: 1, status: 1 });

export const ProjectSellQueueEntryModel: Model<ProjectSellQueueEntryDoc> =
  (mongoose.models.ProjectSellQueueEntry as Model<ProjectSellQueueEntryDoc>) ||
  mongoose.model<ProjectSellQueueEntryDoc>(
    'ProjectSellQueueEntry',
    ProjectSellQueueEntrySchema
  );
