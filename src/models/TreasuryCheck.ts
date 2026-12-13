import mongoose, { Schema, type Model } from 'mongoose';
import type { CheckDirection, CheckStatus } from '../types/app';

export interface TreasuryCheckDoc {
  id: number;
  userId: number;
  direction: CheckDirection;
  checkNumber: string;
  sayadId: string;
  bankName: string;
  branch: string;
  bankAccountId: number | null;
  bankAccountName: string;
  amount: number;
  issueDateJalali: string;
  dueDateJalali: string;
  settlementDateJalali: string;
  partyId: number | null;
  partyName: string;
  projectId: number | null;
  projectName: string;
  categoryName: string;
  status: CheckStatus;
  transferredTo: string;
  description: string;
  createdAt: Date;
  updatedAt: Date;
}

const TreasuryCheckSchema = new Schema<TreasuryCheckDoc>(
  {
    id: { type: Number, required: true, unique: true, index: true },
    userId: { type: Number, required: true, index: true },
    direction: {
      type: String,
      required: true,
      enum: ['issued', 'received'],
    },
    checkNumber: { type: String, required: true, trim: true },
    sayadId: { type: String, default: '', trim: true },
    bankName: { type: String, required: true, trim: true },
    branch: { type: String, default: '', trim: true },
    bankAccountId: { type: Number, default: null, index: true },
    bankAccountName: { type: String, default: '', trim: true },
    amount: { type: Number, required: true },
    issueDateJalali: { type: String, required: true },
    dueDateJalali: { type: String, required: true, index: true },
    settlementDateJalali: { type: String, default: '' },
    partyId: { type: Number, default: null, index: true },
    partyName: { type: String, required: true, trim: true },
    projectId: { type: Number, default: null, index: true },
    projectName: { type: String, default: '' },
    categoryName: { type: String, default: '' },
    status: {
      type: String,
      required: true,
      enum: ['pending', 'cleared', 'bounced', 'transferred', 'canceled'],
      default: 'pending',
    },
    transferredTo: { type: String, default: '', trim: true },
    description: { type: String, default: '', trim: true },
  },
  { timestamps: true, versionKey: false }
);

TreasuryCheckSchema.index({ userId: 1, dueDateJalali: 1 });
TreasuryCheckSchema.index({ userId: 1, status: 1 });

export const TreasuryCheckModel: Model<TreasuryCheckDoc> =
  (mongoose.models.TreasuryCheck as Model<TreasuryCheckDoc>) ||
  mongoose.model<TreasuryCheckDoc>('TreasuryCheck', TreasuryCheckSchema);
