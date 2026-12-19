import mongoose, { Schema, type Model } from 'mongoose';
import type {
  ProjectWaitlistInterestType,
  ProjectWaitlistStatus,
} from '../types/app';

export interface ProjectWaitlistEntryDoc {
  id: number;
  builderId: number;
  projectId: number;
  buyerId: number;
  buyerName: string;
  buyerPhone: string;
  interestType: ProjectWaitlistInterestType;
  requestedShares: number | null;
  preferredFloor: number | null;
  preferredUnitId: number | null;
  preferredUnitTitle: string;
  maxBudget: number | null;
  status: ProjectWaitlistStatus;
  convertedOrderId: number | null;
  requestedDateJalali: string;
  notes: string;
  createdAt: Date;
  updatedAt: Date;
}

const ProjectWaitlistEntrySchema = new Schema<ProjectWaitlistEntryDoc>(
  {
    id: { type: Number, required: true, unique: true, index: true },
    builderId: { type: Number, required: true, index: true },
    projectId: { type: Number, required: true, index: true },
    buyerId: { type: Number, required: true, index: true },
    buyerName: { type: String, required: true },
    buyerPhone: { type: String, default: '' },
    interestType: {
      type: String,
      enum: ['share', 'unit', 'either'],
      default: 'share',
    },
    requestedShares: { type: Number, default: null },
    preferredFloor: { type: Number, default: null },
    preferredUnitId: { type: Number, default: null },
    preferredUnitTitle: { type: String, default: '' },
    maxBudget: { type: Number, default: null },
    status: {
      type: String,
      enum: ['waiting', 'contacted', 'converted', 'canceled'],
      default: 'waiting',
    },
    convertedOrderId: { type: Number, default: null },
    requestedDateJalali: { type: String, required: true },
    notes: { type: String, default: '' },
  },
  { timestamps: true, versionKey: false }
);

ProjectWaitlistEntrySchema.index({ builderId: 1, projectId: 1, status: 1 });

export const ProjectWaitlistEntryModel: Model<ProjectWaitlistEntryDoc> =
  (mongoose.models.ProjectWaitlistEntry as Model<ProjectWaitlistEntryDoc>) ||
  mongoose.model<ProjectWaitlistEntryDoc>(
    'ProjectWaitlistEntry',
    ProjectWaitlistEntrySchema
  );
