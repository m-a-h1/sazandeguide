import mongoose, { Schema, type Model } from 'mongoose';

export interface DailyReportAudioDoc {
  reportId: number;
  builderId: number;
  mimeType: string;
  size: number;
  data: Buffer;
  createdAt?: Date;
}

const DailyReportAudioSchema = new Schema<DailyReportAudioDoc>(
  {
    reportId: { type: Number, required: true, unique: true },
    builderId: { type: Number, required: true },
    mimeType: { type: String, required: true },
    size: { type: Number, required: true },
    data: { type: Buffer, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false }
);

DailyReportAudioSchema.index({ builderId: 1, reportId: 1 });

export const DailyReportAudioModel: Model<DailyReportAudioDoc> =
  (mongoose.models.DailyReportAudio as Model<DailyReportAudioDoc>) ||
  mongoose.model<DailyReportAudioDoc>('DailyReportAudio', DailyReportAudioSchema);
