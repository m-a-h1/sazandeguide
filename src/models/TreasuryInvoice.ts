import mongoose, { Schema, type Model } from 'mongoose';
import type { PaymentMethod } from '../types/app';
import type { ExpenseImageSubdoc } from './Expense';

export interface InvoicePaymentSubdoc {
  id: number;
  dateJalali: string;
  amount: number;
  method: PaymentMethod;
  checkId: number | null;
  bankAccountId: number | null;
  bankAccountName: string;
  referenceNumber: string;
  note: string;
  deductedFromCash: boolean;
  createdAt: string;
}

export interface TreasuryInvoiceDoc {
  id: number;
  userId: number;
  invoiceNumber: string;
  title: string;
  supplierId: number | null;
  supplierName: string;
  totalAmount: number;
  issueDateJalali: string;
  dueDateJalali: string;
  projectId: number | null;
  projectName: string;
  constructionStage: string;
  description: string;
  images: ExpenseImageSubdoc[];
  payments: InvoicePaymentSubdoc[];
  createdAt: Date;
  updatedAt: Date;
}

const InvoiceAttachmentSchema = new Schema<ExpenseImageSubdoc>(
  {
    key: { type: String, required: true },
    url: { type: String, required: true },
    fileName: { type: String, default: 'image' },
    contentType: { type: String, default: 'image/jpeg' },
    size: { type: Number, default: 0 },
    uploadedAt: { type: String, default: '' },
  },
  { _id: false }
);

const InvoicePaymentSchema = new Schema<InvoicePaymentSubdoc>(
  {
    id: { type: Number, required: true },
    dateJalali: { type: String, required: true },
    amount: { type: Number, required: true },
    method: {
      type: String,
      required: true,
      enum: ['cash', 'bank_transfer', 'check'],
    },
    checkId: { type: Number, default: null },
    bankAccountId: { type: Number, default: null },
    bankAccountName: { type: String, default: '', trim: true },
    referenceNumber: { type: String, default: '', trim: true },
    note: { type: String, default: '', trim: true },
    deductedFromCash: { type: Boolean, default: false },
    createdAt: { type: String, default: '' },
  },
  { _id: false }
);

const TreasuryInvoiceSchema = new Schema<TreasuryInvoiceDoc>(
  {
    id: { type: Number, required: true, unique: true, index: true },
    userId: { type: Number, required: true, index: true },
    invoiceNumber: { type: String, default: '', trim: true },
    title: { type: String, required: true, trim: true },
    supplierId: { type: Number, default: null, index: true },
    supplierName: { type: String, required: true, trim: true },
    totalAmount: { type: Number, required: true },
    issueDateJalali: { type: String, required: true },
    dueDateJalali: { type: String, required: true, index: true },
    projectId: { type: Number, default: null, index: true },
    projectName: { type: String, default: '' },
    constructionStage: { type: String, default: '', trim: true },
    description: { type: String, default: '', trim: true },
    images: { type: [InvoiceAttachmentSchema], default: [] },
    payments: { type: [InvoicePaymentSchema], default: [] },
  },
  { timestamps: true, versionKey: false }
);

TreasuryInvoiceSchema.index({ userId: 1, dueDateJalali: 1 });
TreasuryInvoiceSchema.index({ userId: 1, supplierName: 1 });

export const TreasuryInvoiceModel: Model<TreasuryInvoiceDoc> =
  (mongoose.models.TreasuryInvoice as Model<TreasuryInvoiceDoc>) ||
  mongoose.model<TreasuryInvoiceDoc>('TreasuryInvoice', TreasuryInvoiceSchema);
