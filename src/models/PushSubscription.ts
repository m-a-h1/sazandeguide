import mongoose, { Schema, type Model } from 'mongoose';

export interface PushSubscriptionDoc {
  builderId: number;
  actorId: number;
  actorType: 'builder_admin' | 'team_user';
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
  userAgent: string;
  createdAt: Date;
  updatedAt: Date;
}

const PushSubscriptionSchema = new Schema<PushSubscriptionDoc>(
  {
    builderId: { type: Number, required: true, index: true },
    actorId: { type: Number, required: true, index: true },
    actorType: {
      type: String,
      enum: ['builder_admin', 'team_user'],
      required: true,
      index: true,
    },
    endpoint: { type: String, required: true, unique: true, index: true },
    keys: {
      p256dh: { type: String, required: true },
      auth: { type: String, required: true },
    },
    userAgent: { type: String, default: '' },
  },
  { timestamps: true, versionKey: false }
);

PushSubscriptionSchema.index({ builderId: 1, actorType: 1 });

export const PushSubscriptionModel: Model<PushSubscriptionDoc> =
  (mongoose.models.PushSubscription as Model<PushSubscriptionDoc>) ||
  mongoose.model<PushSubscriptionDoc>(
    'PushSubscription',
    PushSubscriptionSchema
  );
