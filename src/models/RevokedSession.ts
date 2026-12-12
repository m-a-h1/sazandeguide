import mongoose, { Schema, type Model } from 'mongoose';

export interface RevokedSessionDoc {
  tokenKey: string;
  expiresAt: Date;
  createdAt: Date;
}

const RevokedSessionSchema = new Schema<RevokedSessionDoc>(
  {
    tokenKey: { type: String, required: true, unique: true, index: true },
    expiresAt: {
      type: Date,
      required: true,
      index: { expireAfterSeconds: 0 },
    },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false }
);

export const RevokedSessionModel: Model<RevokedSessionDoc> =
  (mongoose.models.RevokedSession as Model<RevokedSessionDoc>) ||
  mongoose.model<RevokedSessionDoc>('RevokedSession', RevokedSessionSchema);
