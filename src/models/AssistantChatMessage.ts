import mongoose, { Schema, type Model } from 'mongoose';

export interface AssistantChatMessageDoc {
  id: number;
  builderId: number;
  actorType: 'builder_admin' | 'team_user';
  actorId: number;
  projectId: number | null;
  role: 'user' | 'assistant';
  content: string;
  toolsUsed: Array<{
    name: string;
    label: string;
    mode: 'read' | 'write';
  }>;
  createdAt: Date;
  updatedAt: Date;
}

const ToolUsedSchema = new Schema(
  {
    name: { type: String, required: true },
    label: { type: String, default: '' },
    mode: { type: String, enum: ['read', 'write'], default: 'read' },
  },
  { _id: false }
);

const AssistantChatMessageSchema = new Schema<AssistantChatMessageDoc>(
  {
    id: { type: Number, required: true, unique: true, index: true },
    builderId: { type: Number, required: true, index: true },
    actorType: {
      type: String,
      enum: ['builder_admin', 'team_user'],
      required: true,
    },
    actorId: { type: Number, required: true, index: true },
    projectId: { type: Number, default: null, index: true },
    role: { type: String, enum: ['user', 'assistant'], required: true },
    content: { type: String, required: true },
    toolsUsed: { type: [ToolUsedSchema], default: [] },
  },
  { timestamps: true, versionKey: false }
);

AssistantChatMessageSchema.index({ builderId: 1, actorId: 1, projectId: 1, id: 1 });

export const AssistantChatMessageModel: Model<AssistantChatMessageDoc> =
  (mongoose.models.AssistantChatMessage as Model<AssistantChatMessageDoc>) ||
  mongoose.model<AssistantChatMessageDoc>(
    'AssistantChatMessage',
    AssistantChatMessageSchema
  );
