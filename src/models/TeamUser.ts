import mongoose, { Schema, type Model } from 'mongoose';
import type { AppSection } from '../types/app';

export interface TeamUserDoc {
  id: number;
  builderId: number;
  displayName: string;
  username: string;
  passwordHash: string;
  roleId: number | null;
  roleName: string;
  useRolePermissions: boolean;
  customSections: AppSection[];
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const TeamUserSchema = new Schema<TeamUserDoc>(
  {
    id: { type: Number, required: true, unique: true, index: true },
    builderId: { type: Number, required: true, index: true },
    displayName: { type: String, required: true, trim: true },
    username: {
      type: String,
      required: true,
      unique: true,
      index: true,
      lowercase: true,
      trim: true,
    },
    passwordHash: { type: String, required: true },
    roleId: { type: Number, default: null, index: true },
    roleName: { type: String, default: '', trim: true },
    useRolePermissions: { type: Boolean, default: true },
    customSections: { type: [String], default: [] },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true, versionKey: false }
);

TeamUserSchema.index({ builderId: 1, isActive: 1 });

export const TeamUserModel: Model<TeamUserDoc> =
  (mongoose.models.TeamUser as Model<TeamUserDoc>) ||
  mongoose.model<TeamUserDoc>('TeamUser', TeamUserSchema);
