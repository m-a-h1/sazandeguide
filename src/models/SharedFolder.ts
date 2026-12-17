import mongoose, { Schema, type Model } from 'mongoose';
import type { SharedFolderPermission } from '../types/app';

export interface SharedFolderRecipientDoc {
  actorType: 'builder_admin' | 'team_user';
  actorId: number;
  builderId: number;
  displayName: string;
  username: string;
  permission: SharedFolderPermission;
  addedAt: Date;
}

export interface SharedFolderDoc {
  id: number;
  ownerBuilderId: number;
  sourceProjectId: number;
  sourceProjectName: string;
  sourceFolderId: number;
  title: string;
  createdByActorType: 'builder_admin' | 'team_user';
  createdByActorId: number;
  createdByName: string;
  createdByUsername: string;
  shares: SharedFolderRecipientDoc[];
  syncVersion: number;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const SharedFolderRecipientSchema = new Schema<SharedFolderRecipientDoc>(
  {
    actorType: {
      type: String,
      enum: ['builder_admin', 'team_user'],
      required: true,
    },
    actorId: { type: Number, required: true },
    builderId: { type: Number, required: true },
    displayName: { type: String, required: true, trim: true },
    username: { type: String, required: true, lowercase: true, trim: true },
    permission: {
      type: String,
      enum: ['edit', 'view'],
      default: 'edit',
    },
    addedAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const SharedFolderSchema = new Schema<SharedFolderDoc>(
  {
    id: { type: Number, required: true, unique: true, index: true },
    ownerBuilderId: { type: Number, required: true, index: true },
    sourceProjectId: { type: Number, required: true, index: true },
    sourceProjectName: { type: String, default: '' },
    sourceFolderId: { type: Number, required: true, index: true },
    title: { type: String, required: true, trim: true },
    createdByActorType: {
      type: String,
      enum: ['builder_admin', 'team_user'],
      required: true,
    },
    createdByActorId: { type: Number, required: true },
    createdByName: { type: String, required: true, trim: true },
    createdByUsername: { type: String, required: true, lowercase: true, trim: true },
    shares: { type: [SharedFolderRecipientSchema], default: [] },
    syncVersion: { type: Number, default: 1 },
    isActive: { type: Boolean, default: true, index: true },
  },
  { timestamps: true, versionKey: false }
);

SharedFolderSchema.index({
  ownerBuilderId: 1,
  sourceProjectId: 1,
  sourceFolderId: 1,
});
SharedFolderSchema.index({
  'shares.actorType': 1,
  'shares.actorId': 1,
  isActive: 1,
});

export const SharedFolderModel: Model<SharedFolderDoc> =
  (mongoose.models.SharedFolder as Model<SharedFolderDoc>) ||
  mongoose.model<SharedFolderDoc>('SharedFolder', SharedFolderSchema);
