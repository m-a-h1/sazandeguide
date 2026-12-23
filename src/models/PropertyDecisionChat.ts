import mongoose, { Schema, type Model } from 'mongoose';
import type {
  DecisionChatMessage,
  DecisionTargetType,
} from '../types/app';

export interface PropertyDecisionChatDoc {
  id: number;
  builderId: number;
  actorId: number;
  targetType: DecisionTargetType;
  targetId: number;
  targetTitle: string;
  title: string;
  messages: DecisionChatMessage[];
  createdAt: Date;
  updatedAt: Date;
}

const DecisionChatCitationSchema = new Schema(
  {
    toolName: { type: String, required: true },
    label: { type: String, required: true },
    sourceType: {
      type: String,
      enum: ['recorded_fact', 'user_input', 'calculation'],
      required: true,
    },
    asOfDateJalali: { type: String, default: '' },
  },
  { _id: false }
);

const DecisionChatPendingUpdateSchema = new Schema(
  {
    id: { type: String, required: true },
    status: {
      type: String,
      enum: ['pending', 'confirmed', 'rejected'],
      default: 'pending',
    },
    summary: { type: String, required: true },
    proposedChanges: { type: Schema.Types.Mixed, default: {} },
    appliedAt: { type: String, default: null },
  },
  { _id: false }
);

const DecisionChatMessageSchema = new Schema(
  {
    id: { type: String, required: true },
    role: { type: String, enum: ['user', 'assistant'], required: true },
    content: { type: String, required: true },
    createdAt: { type: String, required: true },
    citations: { type: [DecisionChatCitationSchema], default: [] },
    pendingUpdate: { type: DecisionChatPendingUpdateSchema, default: null },
  },
  { _id: false }
);

const PropertyDecisionChatSchema = new Schema<PropertyDecisionChatDoc>(
  {
    id: { type: Number, required: true, unique: true, index: true },
    builderId: { type: Number, required: true, index: true },
    actorId: { type: Number, required: true, index: true },
    targetType: {
      type: String,
      required: true,
      enum: ['portfolio', 'project', 'property_asset'],
    },
    targetId: { type: Number, required: true },
    targetTitle: { type: String, default: '', trim: true },
    title: { type: String, required: true, trim: true },
    messages: { type: [DecisionChatMessageSchema], default: [] },
  },
  { timestamps: true, versionKey: false }
);

PropertyDecisionChatSchema.index({
  builderId: 1,
  actorId: 1,
  targetType: 1,
  targetId: 1,
  updatedAt: -1,
});

export const PropertyDecisionChatModel: Model<PropertyDecisionChatDoc> =
  (mongoose.models.PropertyDecisionChat as Model<PropertyDecisionChatDoc>) ||
  mongoose.model<PropertyDecisionChatDoc>(
    'PropertyDecisionChat',
    PropertyDecisionChatSchema
  );
