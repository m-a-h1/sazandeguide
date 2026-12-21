import mongoose, { Schema, type Model } from 'mongoose';
import {
  DEFAULT_GAPGPT_API_VERSION,
  DEFAULT_GAPGPT_BASE_URL,
  DEFAULT_GAPGPT_MODEL,
  type AiProvider,
  type GapgptTaskModels,
} from '../utils/aiConfig';

export interface AiConfigDoc {
  key: string;
  provider: AiProvider;
  gapgptApiKey: string;
  gapgptBaseUrl: string;
  gapgptApiVersion: string;
  gapgptModel: string;
  gapgptTaskModels: GapgptTaskModels;
  updatedBy: string;
  createdAt: Date;
  updatedAt: Date;
}

const AiConfigSchema = new Schema<AiConfigDoc>(
  {
    key: {
      type: String,
      required: true,
      unique: true,
      default: 'default',
    },
    provider: {
      type: String,
      enum: ['gemini', 'gapgpt'],
      default: 'gemini',
    },
    gapgptApiKey: {
      type: String,
      default: '',
    },
    gapgptBaseUrl: {
      type: String,
      default: DEFAULT_GAPGPT_BASE_URL,
    },
    gapgptApiVersion: {
      type: String,
      default: DEFAULT_GAPGPT_API_VERSION,
    },
    gapgptModel: {
      type: String,
      default: DEFAULT_GAPGPT_MODEL,
    },
    gapgptTaskModels: {
      analyzeProject: { type: String, default: '' },
      suggestCategory: { type: String, default: '' },
      summarizeReport: { type: String, default: '' },
      transcribeAudio: { type: String, default: '' },
      propertyDecisionChat: { type: String, default: '' },
      executiveAssistant: { type: String, default: '' },
    },
    updatedBy: {
      type: String,
      default: '',
    },
  },
  { timestamps: true, versionKey: false }
);

export const AiConfigModel: Model<AiConfigDoc> =
  (mongoose.models.AiConfig as Model<AiConfigDoc>) ||
  mongoose.model<AiConfigDoc>('AiConfig', AiConfigSchema);
