import mongoose, { Schema, type Model } from 'mongoose';
import type { ProjectCurrency } from '../types/app';

export type TreasuryTransactionDirection = 'inflow' | 'reversal';
export type TreasuryTransactionSourceType =
  | 'project_sale_order'
  | 'project_sale_step';

export interface TreasuryTransactionDoc {
  id: number;
  userId: number;
  sourceType: TreasuryTransactionSourceType;
  sourceKey: string;
  projectId: number | null;
  projectName: string;
  orderId: number;
  stepId: number | null;
  buyerId: number | null;
  buyerName: string;
  bankAccountId: number | null;
  bankAccountName: string;
  direction: TreasuryTransactionDirection;
  amount: number;
  currency: ProjectCurrency;
  dateJalali: string;
  description: string;
  createdAt: Date;
  updatedAt: Date;
}

const TreasuryTransactionSchema = new Schema<TreasuryTransactionDoc>(
  {
    id: { type: Number, required: true, unique: true, index: true },
    userId: { type: Number, required: true, index: true },
    sourceType: {
      type: String,
      required: true,
      enum: ['project_sale_order', 'project_sale_step'],
    },
    sourceKey: { type: String, required: true, trim: true, index: true },
    projectId: { type: Number, default: null, index: true },
    projectName: { type: String, default: '' },
    orderId: { type: Number, required: true, index: true },
    stepId: { type: Number, default: null },
    buyerId: { type: Number, default: null },
    buyerName: { type: String, default: '' },
    bankAccountId: { type: Number, default: null, index: true },
    bankAccountName: { type: String, default: '' },
    direction: {
      type: String,
      required: true,
      enum: ['inflow', 'reversal'],
    },
    amount: { type: Number, required: true, min: 0 },
    currency: {
      type: String,
      enum: ['تعیین‌نشده', 'تومان', 'ریال'],
      default: 'تعیین‌نشده',
    },
    dateJalali: { type: String, required: true },
    description: { type: String, default: '', trim: true },
  },
  { timestamps: true, versionKey: false }
);

TreasuryTransactionSchema.index({ userId: 1, orderId: 1, id: -1 });
TreasuryTransactionSchema.index({ userId: 1, projectId: 1, dateJalali: -1 });

export const TreasuryTransactionModel: Model<TreasuryTransactionDoc> =
  (mongoose.models.TreasuryTransaction as Model<TreasuryTransactionDoc>) ||
  mongoose.model<TreasuryTransactionDoc>(
    'TreasuryTransaction',
    TreasuryTransactionSchema
  );
