import mongoose, { Schema, type Model } from 'mongoose';
import type { ReportTranscriptionStatus } from '../types/app';

export interface DailyReportDoc {
  id: number;
  builderId: number;
  authorActorType: 'builder_admin' | 'team_user';
  authorActorId: number;
  authorKey: string;
  authorName: string;
  authorUsername: string;
  authorJobTitle: string;
  title: string;
  reportDateJalali: string;
  notes: string;
  hasAudio: boolean;
  audioStorage: 'none' | 's3' | 'db';
  audioKey: string;
  audioMimeType: string;
  audioDurationSec: number | null;
  transcript: string;
  summary: string;
  transcriptionStatus: ReportTranscriptionStatus;
  transcriptionError: string;
  isRead: boolean;
  readAt: Date | null;
  readByName: string;
  projectId: number | null;
  projectName: string;
  createdAt?: Date;
  updatedAt?: Date;
}

const DailyReportSchema = new Schema<DailyReportDoc>(
  {
    id: { type: Number, required: true, unique: true },
    builderId: { type: Number, required: true },
    authorActorType: {
      type: String,
      enum: ['builder_admin', 'team_user'],
      required: true,
    },
    authorActorId: { type: Number, required: true },
    authorKey: { type: String, required: true },
    authorName: { type: String, required: true, trim: true },
    authorUsername: { type: String, required: true, trim: true },
    authorJobTitle: { type: String, default: '' },
    title: { type: String, required: true, trim: true, default: 'گزارش روزانه' },
    reportDateJalali: { type: String, required: true, trim: true },
    notes: { type: String, default: '' },
    hasAudio: { type: Boolean, default: false },
    audioStorage: {
      type: String,
      enum: ['none', 's3', 'db'],
      default: 'none',
    },
    audioKey: { type: String, default: '' },
    audioMimeType: { type: String, default: '' },
    audioDurationSec: { type: Number, default: null },
    transcript: { type: String, default: '' },
    summary: { type: String, default: '' },
    transcriptionStatus: {
      type: String,
      enum: ['none', 'pending', 'processing', 'completed', 'failed'],
      default: 'none',
    },
    transcriptionError: { type: String, default: '' },
    isRead: { type: Boolean, default: false },
    readAt: { type: Date, default: null },
    readByName: { type: String, default: '' },
    projectId: { type: Number, default: null },
    projectName: { type: String, default: '' },
  },
  { timestamps: true, versionKey: false }
);

DailyReportSchema.index({ builderId: 1, reportDateJalali: -1, id: -1 });
DailyReportSchema.index({ builderId: 1, authorKey: 1, reportDateJalali: -1, id: -1 });
DailyReportSchema.index({ builderId: 1, isRead: 1 });

export const DailyReportModel: Model<DailyReportDoc> =
  (mongoose.models.DailyReport as Model<DailyReportDoc>) ||
  mongoose.model<DailyReportDoc>('DailyReport', DailyReportSchema);
