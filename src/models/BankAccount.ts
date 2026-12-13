import mongoose, { Schema, type Model } from 'mongoose';

export interface BankAccountDoc {
  id: number;
  userId: number;
  title: string;
  bankName: string;
  branch: string;
  accountNumber: string;
  cardNumber: string;
  sheba: string;
  balance: number;
  description: string;
  createdAt: Date;
  updatedAt: Date;
}

const BankAccountSchema = new Schema<BankAccountDoc>(
  {
    id: { type: Number, required: true, unique: true, index: true },
    userId: { type: Number, required: true, index: true },
    title: { type: String, required: true, trim: true },
    bankName: { type: String, required: true, trim: true },
    branch: { type: String, default: '', trim: true },
    accountNumber: { type: String, default: '', trim: true },
    cardNumber: { type: String, default: '', trim: true },
    sheba: { type: String, default: '', trim: true },
    balance: { type: Number, required: true, default: 0 },
    description: { type: String, default: '', trim: true },
  },
  { timestamps: true, versionKey: false }
);

BankAccountSchema.index({ userId: 1, id: 1 });

export const BankAccountModel: Model<BankAccountDoc> =
  (mongoose.models.BankAccount as Model<BankAccountDoc>) ||
  mongoose.model<BankAccountDoc>('BankAccount', BankAccountSchema);
