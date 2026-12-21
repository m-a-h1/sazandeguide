import mongoose, { Schema, type Model } from 'mongoose';

export interface UserPresenceDoc {
  builderId: number;
  actorType: 'builder_admin' | 'team_user';
  actorId: number;
  deviceTabId: string;
  isVisible: boolean;
  isChatOpen: boolean;
  path: string;
  lastHeartbeatAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const UserPresenceSchema = new Schema<UserPresenceDoc>(
  {
    builderId: { type: Number, required: true, index: true },
    actorType: {
      type: String,
      enum: ['builder_admin', 'team_user'],
      required: true,
    },
    actorId: { type: Number, required: true, index: true },
    deviceTabId: { type: String, required: true, unique: true, index: true },
    isVisible: { type: Boolean, default: false },
    isChatOpen: { type: Boolean, default: false },
    path: { type: String, default: '/dashboard' },
    lastHeartbeatAt: { type: Date, required: true, default: () => new Date(), index: true },
  },
  { timestamps: true, versionKey: false }
);

UserPresenceSchema.index({
  builderId: 1,
  actorType: 1,
  actorId: 1,
  isVisible: 1,
  lastHeartbeatAt: -1,
});

export const UserPresenceModel: Model<UserPresenceDoc> =
  (mongoose.models.UserPresence as Model<UserPresenceDoc>) ||
  mongoose.model<UserPresenceDoc>('UserPresence', UserPresenceSchema);
