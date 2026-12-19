import mongoose, { Schema, type Model } from 'mongoose';

export interface CounterpartyDoc {
  id: number;
  userId: number;
  fullName: string;
  phone: string;
  birthdayJalali: string;
  address: string;
  nationalId: string;
  description: string;
  categoryId: number | null;
  categoryName: string;
  createdAt: Date;
  updatedAt: Date;
}

const CounterpartySchema = new Schema<CounterpartyDoc>(
  {
    id: { type: Number, required: true, unique: true, index: true },
    userId: { type: Number, required: true, index: true },
    fullName: { type: String, required: true, trim: true },
    phone: { type: String, default: '', trim: true },
    birthdayJalali: { type: String, default: '', trim: true },
    address: { type: String, default: '', trim: true },
    nationalId: { type: String, default: '', trim: true },
    description: { type: String, default: '', trim: true },
    categoryId: { type: Number, default: null, index: true },
    categoryName: { type: String, default: '', trim: true },
  },
  { timestamps: true, versionKey: false }
);

CounterpartySchema.index({ userId: 1, fullName: 1 });
CounterpartySchema.index({ userId: 1, phone: 1 });

export const CounterpartyModel: Model<CounterpartyDoc> =
  (mongoose.models.Counterparty as Model<CounterpartyDoc>) ||
  mongoose.model<CounterpartyDoc>('Counterparty', CounterpartySchema);
