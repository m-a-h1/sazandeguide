import mongoose, { Schema, type Model } from 'mongoose';
import type {
  ProjectSaleOrderStatus,
  ProjectSaleOrderType,
  ProjectSalePaymentStatus,
  ProjectSalePaymentStep,
} from '../types/app';

export interface ProjectShareOrderDoc {
  id: number;
  builderId: number;
  projectId: number;
  buyerId: number;
  buyerName: string;
  buyerPhone: string;
  saleType: ProjectSaleOrderType;
  sharesCount: number;
  unitId: number | null;
  unitTitle: string;
  floorNumber: number | null;
  unitPriceApplied: number;
  totalAmount: number;
  paidAmount: number;
  paymentStatus: ProjectSalePaymentStatus;
  paymentSteps: ProjectSalePaymentStep[];
  bankAccountId?: number | null;
  bankAccountName?: string;
  treasurySyncedAmount?: number;
  treasuryTransactionId?: number | null;
  saleDateJalali: string;
  buybackCommitmentDateJalali?: string;
  buybackAlarmDaysBefore?: number;
  status: ProjectSaleOrderStatus;
  notes: string;
  createdAt: Date;
  updatedAt: Date;
}

const PaymentStepSubSchema = new Schema<ProjectSalePaymentStep>(
  {
    id: { type: Number, required: true },
    stepNumber: { type: Number, required: true },
    title: { type: String, required: true },
    amount: { type: Number, required: true, default: 0 },
    dueDateJalali: { type: String, default: '' },
    status: { type: String, enum: ['pending', 'paid'], default: 'pending' },
    paidDateJalali: { type: String, default: '' },
    paidAmount: { type: Number, default: 0 },
    notes: { type: String, default: '' },
    bankAccountId: { type: Number, default: null },
    bankAccountName: { type: String, default: '' },
    treasuryTransactionId: { type: Number, default: null },
    treasurySyncedAmount: { type: Number, default: 0 },
    paymentMethod: {
      type: String,
      enum: ['cash', 'bank_transfer', 'check'],
      default: 'bank_transfer',
    },
    checkNumber: { type: String, default: '' },
    linkedCheckId: { type: Number, default: null },
  },
  { _id: false }
);

const ProjectShareOrderSchema = new Schema<ProjectShareOrderDoc>(
  {
    id: { type: Number, required: true, unique: true, index: true },
    builderId: { type: Number, required: true, index: true },
    projectId: { type: Number, required: true, index: true },
    buyerId: { type: Number, required: true, index: true },
    buyerName: { type: String, required: true },
    buyerPhone: { type: String, default: '' },
    saleType: { type: String, enum: ['share', 'unit'], required: true },
    sharesCount: { type: Number, required: true },
    unitId: { type: Number, default: null },
    unitTitle: { type: String, default: '' },
    floorNumber: { type: Number, default: null },
    unitPriceApplied: { type: Number, default: 0 },
    totalAmount: { type: Number, required: true, default: 0 },
    paidAmount: { type: Number, default: 0 },
    paymentStatus: {
      type: String,
      enum: ['paid', 'partial', 'pending'],
      default: 'pending',
    },
    paymentSteps: { type: [PaymentStepSubSchema], default: [] },
    bankAccountId: { type: Number, default: null },
    bankAccountName: { type: String, default: '' },
    treasurySyncedAmount: { type: Number, default: 0 },
    treasuryTransactionId: { type: Number, default: null },
    saleDateJalali: { type: String, required: true },
    buybackCommitmentDateJalali: { type: String, default: '' },
    buybackAlarmDaysBefore: { type: Number, default: 14 },
    status: {
      type: String,
      enum: ['active', 'canceled'],
      default: 'active',
    },
    notes: { type: String, default: '' },
  },
  { timestamps: true, versionKey: false }
);

ProjectShareOrderSchema.index({ builderId: 1, projectId: 1, id: -1 });

export const ProjectShareOrderModel: Model<ProjectShareOrderDoc> =
  (mongoose.models.ProjectShareOrder as Model<ProjectShareOrderDoc>) ||
  mongoose.model<ProjectShareOrderDoc>(
    'ProjectShareOrder',
    ProjectShareOrderSchema
  );
