import mongoose, { Schema, type Model } from 'mongoose';
import type { BalanceLogSource } from '../types/app';

export interface BalanceLogDoc {
  id: number;
  userId: number;
  source: BalanceLogSource;
  delta: number;
  previousBalance: number;
  newBalance: number;
  bankAccountId: number | null;
  bankAccountName: string;
  referenceType: 'order' | 'check' | 'invoice' | 'account' | 'manual' | null;
  referenceId: number | null;
  projectId: number | null;
  projectName: string;
  partyName: string;
  actorName: string;
  description: string;
  dateJalali: string;
  createdAt: Date;
  updatedAt: Date;
}

const BalanceLogSchema = new Schema<BalanceLogDoc>(
  {
    id: { type: Number, required: true, unique: true, index: true },
    userId: { type: Number, required: true, index: true },
    source: {
      type: String,
      required: true,
      enum: [
        'project_sale',
        'project_sale_reversal',
        'check_cleared',
        'check_reversed',
        'invoice_payment',
        'invoice_reversal',
        'manual_set',
        'manual_adjust',
        'bank_account_create',
        'bank_account_update',
        'bank_account_delete',
      ],
      index: true,
    },
    delta: { type: Number, required: true },
    previousBalance: { type: Number, required: true },
    newBalance: { type: Number, required: true },
    bankAccountId: { type: Number, default: null, index: true },
    bankAccountName: { type: String, default: '' },
    referenceType: {
      type: String,
      enum: ['order', 'check', 'invoice', 'account', 'manual', null],
      default: null,
    },
    referenceId: { type: Number, default: null },
    projectId: { type: Number, default: null },
    projectName: { type: String, default: '' },
    partyName: { type: String, default: '' },
    actorName: { type: String, default: '' },
    description: { type: String, default: '', trim: true },
    dateJalali: { type: String, required: true, index: true },
  },
  { timestamps: true, versionKey: false }
);

BalanceLogSchema.index({ userId: 1, id: -1 });
BalanceLogSchema.index({ userId: 1, source: 1, id: -1 });
BalanceLogSchema.index({ userId: 1, bankAccountId: 1, id: -1 });
BalanceLogSchema.index({ userId: 1, dateJalali: -1 });

export const BalanceLogModel: Model<BalanceLogDoc> =
  (mongoose.models.BalanceLog as Model<BalanceLogDoc>) ||
  mongoose.model<BalanceLogDoc>('BalanceLog', BalanceLogSchema);
