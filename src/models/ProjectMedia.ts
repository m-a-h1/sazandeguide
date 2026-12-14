import mongoose, { Schema, type Model } from 'mongoose';
import type { MediaFileCategory, MediaItemKind } from '../types/app';

export interface ProjectMediaDoc {
  id: number;
  projectId: number;
  userId: number;
  kind: MediaItemKind;
  parentFolderId: number | null;
  name: string;
  description: string;
  dateJalali: string;
  fileName: string;
  mimeType: string;
  extension: string;
  fileCategory: MediaFileCategory;
  sizeBytes: number;
  storage: 'none' | 's3' | 'db';
  s3Key: string;
  uploadedByName: string;
  createdAt?: Date;
  updatedAt?: Date;
}

const ProjectMediaSchema = new Schema<ProjectMediaDoc>(
  {
    id: { type: Number, required: true, unique: true },
    projectId: { type: Number, required: true },
    userId: { type: Number, required: true },
    kind: { type: String, enum: ['folder', 'file'], required: true },
    parentFolderId: { type: Number, default: null },
    name: { type: String, required: true },
    description: { type: String, default: '' },
    dateJalali: { type: String, required: true },
    fileName: { type: String, default: '' },
    mimeType: { type: String, default: '' },
    extension: { type: String, default: '' },
    fileCategory: {
      type: String,
      enum: ['folder', 'image', 'pdf', 'spreadsheet', 'document', 'audio', 'video', 'archive', 'other'],
      required: true,
    },
    sizeBytes: { type: Number, default: 0 },
    storage: { type: String, enum: ['none', 's3', 'db'], default: 'none' },
    s3Key: { type: String, default: '' },
    uploadedByName: { type: String, default: '' },
  },
  { timestamps: true, versionKey: false }
);

ProjectMediaSchema.index({ projectId: 1, parentFolderId: 1, kind: 1 });
ProjectMediaSchema.index({ userId: 1, projectId: 1 });

export const ProjectMediaModel: Model<ProjectMediaDoc> =
  (mongoose.models.ProjectMedia as Model<ProjectMediaDoc>) ||
  mongoose.model<ProjectMediaDoc>('ProjectMedia', ProjectMediaSchema);
