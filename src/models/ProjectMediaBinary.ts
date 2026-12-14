import mongoose, { Schema, type Model } from 'mongoose';

export interface ProjectMediaBinaryDoc {
  mediaId: number;
  projectId: number;
  userId: number;
  mimeType: string;
  sizeBytes: number;
  data: Buffer;
  createdAt?: Date;
}

const ProjectMediaBinarySchema = new Schema<ProjectMediaBinaryDoc>(
  {
    mediaId: { type: Number, required: true, unique: true },
    projectId: { type: Number, required: true },
    userId: { type: Number, required: true },
    mimeType: { type: String, required: true },
    sizeBytes: { type: Number, required: true },
    data: { type: Buffer, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false }
);

ProjectMediaBinarySchema.index({ projectId: 1, mediaId: 1 });
ProjectMediaBinarySchema.index({ userId: 1 });

export const ProjectMediaBinaryModel: Model<ProjectMediaBinaryDoc> =
  (mongoose.models.ProjectMediaBinary as Model<ProjectMediaBinaryDoc>) ||
  mongoose.model<ProjectMediaBinaryDoc>('ProjectMediaBinary', ProjectMediaBinarySchema);
