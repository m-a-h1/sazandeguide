import mongoose, { Schema, type Model } from 'mongoose';

export interface CounterpartyCategoryDoc {
  id: number;
  userId: number;
  name: string;
  description: string;
  createdAt: Date;
  updatedAt: Date;
}

const CounterpartyCategorySchema = new Schema<CounterpartyCategoryDoc>(
  {
    id: { type: Number, required: true, unique: true, index: true },
    userId: { type: Number, required: true, index: true },
    name: { type: String, required: true, trim: true },
    description: { type: String, default: '', trim: true },
  },
  { timestamps: true, versionKey: false }
);

CounterpartyCategorySchema.index({ userId: 1, name: 1 });

export const CounterpartyCategoryModel: Model<CounterpartyCategoryDoc> =
  (mongoose.models.CounterpartyCategory as Model<CounterpartyCategoryDoc>) ||
  mongoose.model<CounterpartyCategoryDoc>(
    'CounterpartyCategory',
    CounterpartyCategorySchema
  );
