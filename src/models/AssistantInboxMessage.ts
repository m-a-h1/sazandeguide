import mongoose, { Schema, type Model } from 'mongoose';

export type AssistantInboxKind =
  | 'question'
  | 'reminder'
  | 'activity_added'
  | 'conflict'
  | 'approval_request'
  | 'lesson_learned'
  | 'chat_reply';

export interface AssistantInboxMessageDoc {
  id: number;
  builderId: number;
  recipientActorType: 'builder_admin' | 'team_user';
  recipientActorId: number;
  projectId: number | null;
  projectName: string;
  kind: AssistantInboxKind;
  title: string;
  body: string;
  basisSummary: string;
  dueDateJalali: string;
  dedupeKey: string;
  activityKey: string;
  approvalStatus: 'none' | 'pending' | 'approved' | 'rejected';
  approvalPayload: Record<string, unknown> | null;
  isRead: boolean;
  readAt: Date | null;
  deliveryChannel: 'in_app_badge' | 'web_push' | 'inbox_pending';
  pushAttemptedAt: Date | null;
  pushSentCount: number;
  createdAt: Date;
  updatedAt: Date;
}

const AssistantInboxMessageSchema = new Schema<AssistantInboxMessageDoc>(
  {
    id: { type: Number, required: true, unique: true, index: true },
    builderId: { type: Number, required: true, index: true },
    recipientActorType: {
      type: String,
      enum: ['builder_admin', 'team_user'],
      required: true,
    },
    recipientActorId: { type: Number, required: true, index: true },
    projectId: { type: Number, default: null, index: true },
    projectName: { type: String, default: '' },
    kind: {
      type: String,
      enum: [
        'question',
        'reminder',
        'activity_added',
        'conflict',
        'approval_request',
        'lesson_learned',
        'chat_reply',
      ],
      required: true,
    },
    title: { type: String, required: true, trim: true },
    body: { type: String, required: true, trim: true },
    basisSummary: { type: String, default: '' },
    dueDateJalali: { type: String, default: '' },
    dedupeKey: { type: String, required: true, trim: true },
    activityKey: { type: String, default: '' },
    approvalStatus: {
      type: String,
      enum: ['none', 'pending', 'approved', 'rejected'],
      default: 'none',
    },
    approvalPayload: { type: Schema.Types.Mixed, default: null },
    isRead: { type: Boolean, default: false, index: true },
    readAt: { type: Date, default: null },
    deliveryChannel: {
      type: String,
      enum: ['in_app_badge', 'web_push', 'inbox_pending'],
      default: 'inbox_pending',
    },
    pushAttemptedAt: { type: Date, default: null },
    pushSentCount: { type: Number, default: 0 },
  },
  { timestamps: true, versionKey: false }
);

AssistantInboxMessageSchema.index(
  { builderId: 1, recipientActorType: 1, recipientActorId: 1, dedupeKey: 1 },
  { unique: true }
);
AssistantInboxMessageSchema.index({
  builderId: 1,
  recipientActorType: 1,
  recipientActorId: 1,
  isRead: 1,
  id: -1,
});

export const AssistantInboxMessageModel: Model<AssistantInboxMessageDoc> =
  (mongoose.models.AssistantInboxMessage as Model<AssistantInboxMessageDoc>) ||
  mongoose.model<AssistantInboxMessageDoc>(
    'AssistantInboxMessage',
    AssistantInboxMessageSchema
  );
