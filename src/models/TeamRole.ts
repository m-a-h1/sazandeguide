import mongoose, { Schema, type Model } from 'mongoose';
import type { AppSection } from '../types/app';

export interface TeamRoleDoc {
  id: number;
  builderId: number;
  name: string;
  description: string;
  allowedSections: AppSection[];
  createdAt: Date;
  updatedAt: Date;
}

const TeamRoleSchema = new Schema<TeamRoleDoc>(
  {
    id: { type: Number, required: true, unique: true, index: true },
    builderId: { type: Number, required: true, index: true },
    name: { type: String, required: true, trim: true },
    description: { type: String, default: '', trim: true },
    allowedSections: { type: [String], default: [] },
  },
  { timestamps: true, versionKey: false }
);

TeamRoleSchema.index({ builderId: 1, name: 1 });

export const TeamRoleModel: Model<TeamRoleDoc> =
  (mongoose.models.TeamRole as Model<TeamRoleDoc>) ||
  mongoose.model<TeamRoleDoc>('TeamRole', TeamRoleSchema);
