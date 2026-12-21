import mongoose, { Schema, type Model } from 'mongoose';
import {
  DEFAULT_WORK_WEEKDAYS,
  type ProjectWorkflowContext,
  type WorkflowActivity,
} from '../utils/executiveAssistant';

export interface WorkflowAuditEntry {
  id: string;
  action:
    | 'workflow_initialized'
    | 'activity_added'
    | 'activity_reverted'
    | 'activity_deleted'
    | 'activity_updated'
    | 'report_progress_updated'
    | 'schedule_recalculated'
    | 'context_updated'
    | 'approval_recorded'
    | 'template_learned';
  actorName: string;
  reason: string;
  activityKey: string;
  sourceReportId: number | null;
  previousValue: unknown;
  newValue: unknown;
  createdAt: string;
  revertedAt: string;
  revertedByName: string;
}

export interface ProjectWorkflowDoc {
  id: number;
  builderId: number;
  projectId: number;
  sourceTemplateId: number | null;
  sourceTemplateVersion: number;
  sourceTemplateScope: 'base' | 'learned';
  workWeekdays: number[];
  holidayDatesJalali: string[];
  context: ProjectWorkflowContext;
  activities: WorkflowActivity[];
  auditLog: WorkflowAuditEntry[];
  lastReviewedDateJalali: string;
  lastReviewedReportId: number | null;
  lastReviewSummary: string;
  createdAt: Date;
  updatedAt: Date;
}

const ReminderRuleSchema = new Schema(
  {
    enabled: { type: Boolean, default: false },
    leadDaysBeforeEnd: { type: Number, default: 0 },
    reminderDateJalali: { type: String, default: '' },
    label: { type: String, default: '' },
    status: {
      type: String,
      enum: ['open', 'superseded', 'sent', 'resolved'],
      default: 'open',
    },
    supersededReason: { type: String, default: '' },
    previousReminderDates: { type: [String], default: [] },
  },
  { _id: false }
);

const SensitiveGateSchema = new Schema(
  {
    required: { type: Boolean, default: false },
    type: {
      type: String,
      enum: ['safety', 'firm_date', 'financial', 'external_reservation', 'completion', null],
      default: null,
    },
    approved: { type: Boolean, default: false },
    approvedByName: { type: String, default: '' },
    approvedAt: { type: String, default: '' },
    evidenceNote: { type: String, default: '' },
  },
  { _id: false }
);

const WorkflowActivitySchema = new Schema<WorkflowActivity>(
  {
    key: { type: String, required: true, trim: true },
    title: { type: String, required: true, trim: true },
    phaseLabel: { type: String, default: '' },
    status: {
      type: String,
      enum: ['pending', 'awaiting_approval', 'in_progress', 'blocked', 'completed', 'skipped'],
      default: 'pending',
    },
    ownerName: { type: String, default: '' },
    defaultDurationDays: { type: Number, default: null },
    estimatedDurationDays: { type: Number, default: null },
    durationBasis: { type: String, default: '' },
    durationConfidence: {
      type: String,
      enum: ['unknown', 'low', 'medium', 'high'],
      default: 'unknown',
    },
    estimatedCost: { type: Number, default: null },
    costBasis: { type: String, default: '' },
    plannedStartDateJalali: { type: String, default: '' },
    plannedEndDateJalali: { type: String, default: '' },
    actualStartDateJalali: { type: String, default: '' },
    actualEndDateJalali: { type: String, default: '' },
    forecastEndDateJalali: { type: String, default: '' },
    dependencies: { type: [String], default: [] },
    conditionTag: { type: String, default: 'always' },
    conditionRule: { type: String, default: '' },
    reminderRule: { type: ReminderRuleSchema, default: () => ({}) },
    sensitiveGate: { type: SensitiveGateSchema, default: () => ({}) },
    origin: {
      type: String,
      enum: ['base_template', 'learned_template', 'assistant_added', 'manager_added'],
      default: 'base_template',
    },
    addedReason: { type: String, default: '' },
    sourceReportId: { type: Number, default: null },
    isSafetyMandatory: { type: Boolean, default: false },
    suggestedFromExperienceOnly: { type: Boolean, default: false },
    reverted: { type: Boolean, default: false },
  },
  { _id: false }
);

const AuditEntrySchema = new Schema<WorkflowAuditEntry>(
  {
    id: { type: String, required: true },
    action: {
      type: String,
      enum: [
        'workflow_initialized',
        'activity_added',
        'activity_reverted',
        'activity_deleted',
        'activity_updated',
        'report_progress_updated',
        'schedule_recalculated',
        'context_updated',
        'approval_recorded',
        'template_learned',
      ],
      required: true,
    },
    actorName: { type: String, default: '' },
    reason: { type: String, default: '' },
    activityKey: { type: String, default: '' },
    sourceReportId: { type: Number, default: null },
    previousValue: { type: Schema.Types.Mixed, default: null },
    newValue: { type: Schema.Types.Mixed, default: null },
    createdAt: { type: String, default: '' },
    revertedAt: { type: String, default: '' },
    revertedByName: { type: String, default: '' },
  },
  { _id: false }
);

const ProjectWorkflowSchema = new Schema<ProjectWorkflowDoc>(
  {
    id: { type: Number, required: true, unique: true, index: true },
    builderId: { type: Number, required: true, index: true },
    projectId: { type: Number, required: true, index: true },
    sourceTemplateId: { type: Number, default: null },
    sourceTemplateVersion: { type: Number, default: 1 },
    sourceTemplateScope: { type: String, enum: ['base', 'learned'], default: 'base' },
    workWeekdays: { type: [Number], default: () => [...DEFAULT_WORK_WEEKDAYS] },
    holidayDatesJalali: { type: [String], default: [] },
    context: {
      demolitionRequired: { type: Boolean, default: null },
      plannedStartDateJalali: { type: String, default: '' },
      durationEstimateReliable: { type: Boolean, default: null },
      accessConstraintNotes: { type: String, default: '' },
      excavationContractorReservedDateJalali: { type: String, default: '' },
      excavationContractorName: { type: String, default: '' },
    },
    activities: { type: [WorkflowActivitySchema], default: [] },
    auditLog: { type: [AuditEntrySchema], default: [] },
    lastReviewedDateJalali: { type: String, default: '' },
    lastReviewedReportId: { type: Number, default: null },
    lastReviewSummary: { type: String, default: '' },
  },
  { timestamps: true, versionKey: false }
);

ProjectWorkflowSchema.index({ builderId: 1, projectId: 1 }, { unique: true });

export const ProjectWorkflowModel: Model<ProjectWorkflowDoc> =
  (mongoose.models.ProjectWorkflow as Model<ProjectWorkflowDoc>) ||
  mongoose.model<ProjectWorkflowDoc>('ProjectWorkflow', ProjectWorkflowSchema);
