import mongoose, { Schema, type Model } from 'mongoose';
import type { MaterialRequirementStatus, MaterialSource } from '../utils/warehousing';

export interface ProjectMaterialRequirementDoc {
  id: number;
  builderId: number;
  projectId: number;
  projectName: string;
  materialId: number | null;
  materialName: string;
  category: string;
  unit: string;
  requiredQuantity: number;
  allocatedQuantity: number;
  processStepKey: string | null;
  processStepTitle: string;
  neededByDateJalali: string;
  alarmLeadDays: number;
  alarmDateJalali: string;
  status: MaterialRequirementStatus;
  source: MaterialSource;
  aiSuggestionNote: string;
  lastAlarmSentDateJalali: string;
  notes: string;
  createdByName: string;
  createdAt: Date;
  updatedAt: Date;
}

const ProjectMaterialRequirementSchema = new Schema<ProjectMaterialRequirementDoc>(
  {
    id: { type: Number, required: true, unique: true, index: true },
    builderId: { type: Number, required: true, index: true },
    projectId: { type: Number, required: true, index: true },
    projectName: { type: String, default: '', trim: true },
    materialId: { type: Number, default: null, index: true },
    materialName: { type: String, required: true, trim: true },
    category: { type: String, default: 'سایر مصالح', trim: true },
    unit: { type: String, default: 'عدد', trim: true },
    requiredQuantity: { type: Number, required: true, min: 0.001 },
    allocatedQuantity: { type: Number, required: true, min: 0, default: 0 },
    processStepKey: { type: String, default: null, trim: true, index: true },
    processStepTitle: { type: String, default: '', trim: true },
    neededByDateJalali: { type: String, default: '', trim: true },
    alarmLeadDays: { type: Number, default: 5, min: 0, max: 180 },
    alarmDateJalali: { type: String, default: '', trim: true },
    status: {
      type: String,
      enum: [
        'needed',
        'partially_allocated',
        'allocated',
        'ordered',
        'consumed',
        'cancelled',
      ],
      default: 'needed',
      index: true,
    },
    source: { type: String, enum: ['manual', 'ai'], default: 'manual' },
    aiSuggestionNote: { type: String, default: '', trim: true },
    lastAlarmSentDateJalali: { type: String, default: '', trim: true },
    notes: { type: String, default: '', trim: true },
    createdByName: { type: String, default: '', trim: true },
  },
  { timestamps: true, versionKey: false }
);

ProjectMaterialRequirementSchema.index({ builderId: 1, projectId: 1, status: 1 });
ProjectMaterialRequirementSchema.index({ builderId: 1, materialId: 1, status: 1 });

export const ProjectMaterialRequirementModel: Model<ProjectMaterialRequirementDoc> =
  (mongoose.models.ProjectMaterialRequirement as Model<ProjectMaterialRequirementDoc>) ||
  mongoose.model<ProjectMaterialRequirementDoc>(
    'ProjectMaterialRequirement',
    ProjectMaterialRequirementSchema
  );
