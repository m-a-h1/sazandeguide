import { DailyReportAudioModel } from '../models/DailyReportAudio';
import type { DailyReportDoc } from '../models/DailyReport';
import { isS3Configured } from './projectImages';
import { getObjectBufferFromS3, removeFileFromS3, signKey, uploadFileToS3 } from './s3';
import type { AllowedAudioMime } from '../utils/dailyReport';

const MAX_DB_FALLBACK_AUDIO_BYTES = 12 * 1024 * 1024; // Safe under MongoDB 16MB BSON limit

export function buildReportAudioPath(builderName: string, projectName?: string): string {
  const cleanSegment = (raw: string) => {
    const cleaned = raw.trim().replace(/[/\\\u0000-\u001f\u007f]/g, '_').slice(0, 80);
    return !cleaned || cleaned === '.' || cleaned === '..' ? '_' : cleaned;
  };
  const cleanBuilder = cleanSegment(builderName);
  const cleanProj = projectName ? cleanSegment(projectName) : '';
  if (cleanProj) {
    return `builders/${cleanBuilder}/projects/${cleanProj}/reports`;
  }
  return `builders/${cleanBuilder}/reports`;
}

export async function storeReportAudio(params: {
  reportId: number;
  builderId: number;
  builderName: string;
  authorKey: string;
  buffer: Buffer;
  mimeType: AllowedAudioMime;
  projectName?: string;
}): Promise<{
  audioStorage: 's3' | 'db';
  audioKey: string;
}> {
  if (isS3Configured()) {
    const uploaded = await uploadFileToS3(
      params.buffer,
      buildReportAudioPath(params.builderName, params.projectName),
      params.mimeType,
      `r${params.reportId}-`
    );
    return {
      audioStorage: 's3',
      audioKey: uploaded.path,
    };
  }

  if (params.buffer.length > MAX_DB_FALLBACK_AUDIO_BYTES) {
    throw new Error('حجم فایل صوتی نباید بیشتر از ۱۲ مگابایت باشد.');
  }

  await DailyReportAudioModel.findOneAndUpdate(
    { reportId: params.reportId },
    {
      $set: {
        reportId: params.reportId,
        builderId: params.builderId,
        mimeType: params.mimeType,
        size: params.buffer.length,
        data: params.buffer,
      },
    },
    { upsert: true }
  );

  return {
    audioStorage: 'db',
    audioKey: `db:${params.reportId}`,
  };
}

export async function loadReportAudioBuffer(
  report: Pick<DailyReportDoc, 'id' | 'builderId' | 'audioStorage' | 'audioKey'>
): Promise<{ buffer: Buffer; mimeType?: string } | null> {
  if (report.audioStorage === 's3' && report.audioKey) {
    const buffer = await getObjectBufferFromS3(report.audioKey);
    return { buffer };
  }

  if (report.audioStorage === 'db') {
    const doc = await DailyReportAudioModel.findOne({
      reportId: report.id,
      builderId: report.builderId,
    }).lean();
    if (!doc?.data) return null;
    const rawData: unknown = doc.data;
    let buf: Buffer;
    if (Buffer.isBuffer(rawData)) {
      buf = rawData;
    } else if (rawData instanceof Uint8Array) {
      buf = Buffer.from(rawData);
    } else if (
      rawData &&
      typeof rawData === 'object' &&
      'buffer' in rawData &&
      (rawData as { buffer?: unknown }).buffer instanceof Uint8Array
    ) {
      buf = Buffer.from((rawData as { buffer: Uint8Array }).buffer);
    } else if (rawData instanceof ArrayBuffer) {
      buf = Buffer.from(new Uint8Array(rawData));
    } else {
      return null;
    }
    return { buffer: buf, mimeType: doc.mimeType };
  }

  return null;
}

export async function getSignedReportAudioUrl(
  report: Pick<DailyReportDoc, 'audioStorage' | 'audioKey'>
): Promise<string | null> {
  if (report.audioStorage === 's3' && report.audioKey && isS3Configured()) {
    return signKey(report.audioKey);
  }
  return null;
}

export async function deleteStoredReportAudio(
  report: Pick<DailyReportDoc, 'id' | 'builderId' | 'audioStorage' | 'audioKey'>
): Promise<void> {
  if (report.audioStorage === 's3' && report.audioKey && isS3Configured()) {
    await removeFileFromS3(report.audioKey).catch((err) => {
      console.error('Failed to remove S3 report audio:', err);
    });
  } else if (report.audioStorage === 'db') {
    await DailyReportAudioModel.deleteOne({
      reportId: report.id,
      builderId: report.builderId,
    }).catch((err) => {
      console.error('Failed to remove DB report audio:', err);
    });
  }
}
