import mongoose, { Schema, type Model } from 'mongoose';

export interface PropertyVaultConfigDoc {
  builderId: number;
  passwordHash: string;
  passwordVersion: number;
  createdAt: Date;
  updatedAt: Date;
}

const PropertyVaultConfigSchema = new Schema<PropertyVaultConfigDoc>(
  {
    builderId: { type: Number, required: true, unique: true, index: true },
    passwordHash: { type: String, required: true },
    passwordVersion: { type: Number, required: true, default: 1 },
  },
  { timestamps: true, versionKey: false }
);

export const PropertyVaultConfigModel: Model<PropertyVaultConfigDoc> =
  (mongoose.models.PropertyVaultConfig as Model<PropertyVaultConfigDoc>) ||
  mongoose.model<PropertyVaultConfigDoc>(
    'PropertyVaultConfig',
    PropertyVaultConfigSchema
  );
