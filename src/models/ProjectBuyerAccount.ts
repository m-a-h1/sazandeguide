import mongoose, { Schema, type Model } from 'mongoose';

export interface ProjectBuyerAccountDoc {
  id: number;
  builderId: number;
  counterpartyId?: number | null;
  fullName: string;
  phone: string;
  birthdayJalali?: string;
  address?: string;
  nationalId: string;
  notes: string;
  createdAt: Date;
  updatedAt: Date;
}

const ProjectBuyerAccountSchema = new Schema<ProjectBuyerAccountDoc>(
  {
    id: { type: Number, required: true, unique: true, index: true },
    builderId: { type: Number, required: true, index: true },
    counterpartyId: { type: Number, default: null, index: true },
    fullName: { type: String, required: true },
    phone: { type: String, required: true },
    birthdayJalali: { type: String, default: '' },
    address: { type: String, default: '' },
    nationalId: { type: String, default: '' },
    notes: { type: String, default: '' },
  },
  { timestamps: true, versionKey: false }
);

ProjectBuyerAccountSchema.index(
  { builderId: 1, phone: 1 },
  { unique: true }
);

export const ProjectBuyerAccountModel: Model<ProjectBuyerAccountDoc> =
  (mongoose.models.ProjectBuyerAccount as Model<ProjectBuyerAccountDoc>) ||
  mongoose.model<ProjectBuyerAccountDoc>(
    'ProjectBuyerAccount',
    ProjectBuyerAccountSchema
  );
