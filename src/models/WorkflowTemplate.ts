import mongoose, { Schema, type Model } from 'mongoose';
import type { TemplateActivityDefinition } from '../utils/executiveAssistant';

export type WorkflowTemplateScope = 'base' | 'learned';

export interface WorkflowTemplateDoc {
  id: number;
  builderId: number | null; // null = global seeded base template
  scope: WorkflowTemplateScope;
  key: string;
  version: number;
  parentTemplateId: number | null;
  title: string;
  description: string;
  phaseScope: string;
  activities: TemplateActivityDefinition[];
  sanitizedLessons: string[];
  createdByName: string;
  createdAt: Date;
  updatedAt: Date;
}

const TemplateActivitySchema = new Schema<TemplateActivityDefinition>(
  {
    key: { type: String, required: true, trim: true },
    title: { type: String, required: true, trim: true },
    phaseLabel: { type: String, default: '' },
    defaultDurationDays: { type: Number, default: null },
    dependencyKeys: { type: [String], default: [] },
    conditionTag: { type: String, default: 'always' },
    conditionRule: { type: String, default: '' },
    reminderEnabled: { type: Boolean, default: false },
    reminderLeadDaysBeforeEnd: { type: Number, default: 0 },
    reminderLabel: { type: String, default: '' },
    sensitiveRequired: { type: Boolean, default: false },
    sensitiveType: {
      type: String,
      enum: ['safety', 'firm_date', 'financial', 'external_reservation', 'completion', null],
      default: null,
    },
    isSafetyMandatory: { type: Boolean, default: false },
    suggestedFromExperienceOnly: { type: Boolean, default: false },
    confidenceNote: { type: String, default: '' },
  },
  { _id: false }
);

const WorkflowTemplateSchema = new Schema<WorkflowTemplateDoc>(
  {
    id: { type: Number, required: true, unique: true, index: true },
    builderId: { type: Number, default: null, index: true },
    scope: { type: String, enum: ['base', 'learned'], required: true, index: true },
    key: { type: String, required: true, trim: true, index: true },
    version: { type: Number, required: true, default: 1 },
    parentTemplateId: { type: Number, default: null },
    title: { type: String, required: true, trim: true },
    description: { type: String, default: '' },
    phaseScope: { type: String, default: 'initiation_to_excavation' },
    activities: { type: [TemplateActivitySchema], default: [] },
    sanitizedLessons: { type: [String], default: [] },
    createdByName: { type: String, default: 'دستیار مدیر اجرایی' },
  },
  { timestamps: true, versionKey: false }
);

WorkflowTemplateSchema.index({ builderId: 1, scope: 1, key: 1, version: -1 });

export const WorkflowTemplateModel: Model<WorkflowTemplateDoc> =
  (mongoose.models.WorkflowTemplate as Model<WorkflowTemplateDoc>) ||
  mongoose.model<WorkflowTemplateDoc>('WorkflowTemplate', WorkflowTemplateSchema);
