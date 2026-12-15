import { connectToDatabase } from '../lib/mongodb';
import { deleteStoredReportAudio } from '../lib/reportAudio';
import { BuilderModel } from '../models/Builder';
import { getNextSequence } from '../models/Counter';
import { DailyReportModel, type DailyReportDoc } from '../models/DailyReport';
import { ProjectModel } from '../models/Project';
import { TeamUserModel } from '../models/TeamUser';
import type {
  DailyReport,
  ReportAuthorSummary,
  ReportTranscriptionStatus,
} from '../types/app';
import {
  getTodayJalali,
  parseJalaliDate,
  resolveReportDateWindow,
  type ReportRangePreset,
} from '../utils/jalali';

export function serializeDailyReport(doc: DailyReportDoc): DailyReport {
  return {
    id: doc.id,
    builderId: doc.builderId,
    authorActorType: doc.authorActorType,
    authorActorId: doc.authorActorId,
    authorKey: doc.authorKey,
    authorName: doc.authorName,
    authorUsername: doc.authorUsername,
    authorJobTitle: doc.authorJobTitle ?? '',
    title: doc.title,
    reportDateJalali: doc.reportDateJalali,
    notes: doc.notes ?? '',
    hasAudio: Boolean(doc.hasAudio),
    audioStorage: doc.audioStorage ?? 'none',
    audioKey: doc.audioKey ?? '',
    audioUrl: doc.hasAudio ? `/api/reports/audio?reportId=${doc.id}` : '',
    audioMimeType: doc.audioMimeType ?? '',
    audioDurationSec:
      typeof doc.audioDurationSec === 'number' ? doc.audioDurationSec : null,
    transcript: doc.transcript ?? '',
    summary: doc.summary ?? '',
    transcriptionStatus: doc.transcriptionStatus ?? 'none',
    transcriptionError: doc.transcriptionError ?? '',
    isRead: Boolean(doc.isRead),
    readAt: doc.readAt ? new Date(doc.readAt).toISOString() : null,
    readByName: doc.readByName ?? '',
    projectId: typeof doc.projectId === 'number' ? doc.projectId : null,
    projectName: doc.projectName ?? '',
    createdAt: doc.createdAt
      ? new Date(doc.createdAt).toISOString()
      : new Date().toISOString(),
    updatedAt: doc.updatedAt
      ? new Date(doc.updatedAt).toISOString()
      : new Date().toISOString(),
  };
}

export async function getUnreadReportsCount(builderId: number): Promise<number> {
  await connectToDatabase();
  return DailyReportModel.countDocuments({ builderId, isRead: false });
}

export async function listUserDailyReports(params: {
  builderId: number;
  authorActorType: 'builder_admin' | 'team_user';
  authorActorId: number;
  dateJalali?: string;
}): Promise<{
  dateJalali: string;
  reports: DailyReport[];
}> {
  await connectToDatabase();
  const parsed = parseJalaliDate(params.dateJalali ?? '');
  const targetDate =
    parsed.valid && parsed.normalized ? parsed.normalized : getTodayJalali();

  const authorKey = `${params.authorActorType}:${params.authorActorId}`;
  const docs = await DailyReportModel.find({
    builderId: params.builderId,
    authorKey,
    reportDateJalali: targetDate,
  })
    .sort({ createdAt: -1, id: -1 })
    .lean();

  return {
    dateJalali: targetDate,
    reports: docs.map(serializeDailyReport),
  };
}

export async function getDailyReportById(
  builderId: number,
  reportId: number
): Promise<DailyReportDoc | null> {
  await connectToDatabase();
  return DailyReportModel.findOne({ builderId, id: reportId }).lean();
}

export async function allocateDailyReportId(): Promise<number> {
  await connectToDatabase();
  return getNextSequence('daily_reports');
}

export async function createDailyReportRecord(input: {
  id: number;
  builderId: number;
  authorActorType: 'builder_admin' | 'team_user';
  authorActorId: number;
  authorName: string;
  authorUsername: string;
  authorJobTitle: string;
  title: string;
  reportDateJalali: string;
  notes: string;
  hasAudio: boolean;
  audioStorage: 'none' | 's3' | 'db';
  audioKey: string;
  audioMimeType: string;
  audioDurationSec: number | null;
  transcript: string;
  summary: string;
  transcriptionStatus: ReportTranscriptionStatus;
  transcriptionError: string;
  projectId: number | null;
}): Promise<DailyReport> {
  await connectToDatabase();

  let projectName = '';
  if (input.projectId) {
    const proj = await ProjectModel.findOne(
      { id: input.projectId, userId: input.builderId },
      { name: 1 }
    ).lean();
    projectName = proj?.name ?? '';
  }

  const authorKey = `${input.authorActorType}:${input.authorActorId}`;
  const isSelfAdmin = input.authorActorType === 'builder_admin';
  const created = await DailyReportModel.create({
    id: input.id,
    builderId: input.builderId,
    authorActorType: input.authorActorType,
    authorActorId: input.authorActorId,
    authorKey,
    authorName: input.authorName,
    authorUsername: input.authorUsername,
    authorJobTitle: input.authorJobTitle,
    title: input.title,
    reportDateJalali: input.reportDateJalali,
    notes: input.notes,
    hasAudio: input.hasAudio,
    audioStorage: input.audioStorage,
    audioKey: input.audioKey,
    audioMimeType: input.audioMimeType,
    audioDurationSec: input.audioDurationSec,
    transcript: input.transcript,
    summary: input.summary,
    transcriptionStatus: input.transcriptionStatus,
    transcriptionError: input.transcriptionError,
    isRead: isSelfAdmin,
    readAt: isSelfAdmin ? new Date() : null,
    readByName: isSelfAdmin ? input.authorName : '',
    projectId: projectName ? input.projectId : null,
    projectName,
  });

  return serializeDailyReport(created.toObject());
}

export async function updateDailyReportRecord(
  builderId: number,
  reportId: number,
  updates: Partial<{
    title: string;
    reportDateJalali: string;
    notes: string;
    projectId: number | null;
    projectName: string;
    transcript: string;
    summary: string;
    transcriptionStatus: ReportTranscriptionStatus;
    transcriptionError: string;
  }>
): Promise<DailyReport | null> {
  await connectToDatabase();
  const updated = await DailyReportModel.findOneAndUpdate(
    { builderId, id: reportId },
    { $set: updates },
    { returnDocument: 'after' }
  ).lean();
  return updated ? serializeDailyReport(updated) : null;
}

export async function setDailyReportReadStatus(params: {
  builderId: number;
  reportId: number;
  isRead: boolean;
  readByName: string;
}): Promise<{ report: DailyReport | null; totalUnreadCount: number }> {
  await connectToDatabase();
  const updated = await DailyReportModel.findOneAndUpdate(
    { builderId: params.builderId, id: params.reportId },
    {
      $set: {
        isRead: params.isRead,
        readAt: params.isRead ? new Date() : null,
        readByName: params.isRead ? params.readByName : '',
      },
    },
    { returnDocument: 'after' }
  ).lean();

  const totalUnreadCount = await DailyReportModel.countDocuments({
    builderId: params.builderId,
    isRead: false,
  });

  return {
    report: updated ? serializeDailyReport(updated) : null,
    totalUnreadCount,
  };
}

export async function markFilteredReportsRead(params: {
  builderId: number;
  startDateJalali: string;
  endDateJalali: string;
  authorKey?: string;
  readByName: string;
}): Promise<{ modifiedCount: number; totalUnreadCount: number }> {
  await connectToDatabase();
  const filter: Record<string, unknown> = {
    builderId: params.builderId,
    isRead: false,
    reportDateJalali: {
      $gte: params.startDateJalali,
      $lte: params.endDateJalali,
    },
  };
  if (params.authorKey) {
    filter.authorKey = params.authorKey;
  }

  const res = await DailyReportModel.updateMany(filter, {
    $set: {
      isRead: true,
      readAt: new Date(),
      readByName: params.readByName,
    },
  });

  const totalUnreadCount = await DailyReportModel.countDocuments({
    builderId: params.builderId,
    isRead: false,
  });

  return {
    modifiedCount: res.modifiedCount ?? 0,
    totalUnreadCount,
  };
}

export async function markReportIdsRead(params: {
  builderId: number;
  reportIds: number[];
  readByName: string;
}): Promise<{
  modifiedIds: number[];
  modifiedCount: number;
  totalUnreadCount: number;
}> {
  await connectToDatabase();
  const uniqueIds = Array.from(
    new Set(
      params.reportIds.filter((id) => Number.isInteger(id) && id > 0)
    )
  ).slice(0, 100);

  if (uniqueIds.length === 0) {
    const totalUnreadCount = await DailyReportModel.countDocuments({
      builderId: params.builderId,
      isRead: false,
    });
    return { modifiedIds: [], modifiedCount: 0, totalUnreadCount };
  }

  const unreadDocs = await DailyReportModel.find(
    {
      builderId: params.builderId,
      id: { $in: uniqueIds },
      isRead: false,
    },
    { id: 1 }
  ).lean();

  const modifiedIds = unreadDocs.map((doc) => doc.id);
  if (modifiedIds.length > 0) {
    await DailyReportModel.updateMany(
      {
        builderId: params.builderId,
        id: { $in: modifiedIds },
        isRead: false,
      },
      {
        $set: {
          isRead: true,
          readAt: new Date(),
          readByName: params.readByName,
        },
      }
    );
  }

  const totalUnreadCount = await DailyReportModel.countDocuments({
    builderId: params.builderId,
    isRead: false,
  });

  return {
    modifiedIds,
    modifiedCount: modifiedIds.length,
    totalUnreadCount,
  };
}

export async function deleteDailyReportRecord(
  builderId: number,
  reportId: number
): Promise<boolean> {
  await connectToDatabase();
  const existing = await DailyReportModel.findOne({
    builderId,
    id: reportId,
  }).lean();
  if (!existing) return false;

  await deleteStoredReportAudio(existing);
  const res = await DailyReportModel.deleteOne({ builderId, id: reportId });
  return res.deletedCount > 0;
}

export async function listAdminDailyReports(params: {
  builderId: number;
  preset: ReportRangePreset;
  dateJalali?: string;
  windowPage?: number;
  authorKey?: string;
  page?: number;
  pageSize?: number;
  search?: string;
}): Promise<{
  reports: DailyReport[];
  totalCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
  windowPage: number;
  preset: ReportRangePreset;
  startDateJalali: string;
  endDateJalali: string;
  totalUnreadCount: number;
  windowUnreadCount: number;
  authors: ReportAuthorSummary[];
}> {
  await connectToDatabase();

  const window = resolveReportDateWindow({
    preset: params.preset,
    selectedDateJalali: params.dateJalali,
    windowPage: params.windowPage,
  });

  const safePageSize = Math.min(Math.max(Math.trunc(params.pageSize ?? 15), 5), 50);
  const requestedPage = Math.max(Math.trunc(params.page ?? 1), 1);

  const query: Record<string, unknown> = {
    builderId: params.builderId,
    reportDateJalali: {
      $gte: window.startDateJalali,
      $lte: window.endDateJalali,
    },
  };

  const cleanAuthorKey = params.authorKey?.trim() || '';
  if (cleanAuthorKey) {
    query.authorKey = cleanAuthorKey;
  }

  const cleanSearch = params.search?.trim() || '';
  if (cleanSearch) {
    const escaped = cleanSearch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(escaped, 'i');
    query.$or = [
      { title: regex },
      { summary: regex },
      { transcript: regex },
      { notes: regex },
      { authorName: regex },
      { authorJobTitle: regex },
    ];
  }

  const [
    totalCount,
    windowUnreadCount,
    totalUnreadCount,
    teamUsers,
    builderDoc,
    authorAgg,
  ] = await Promise.all([
    DailyReportModel.countDocuments(query),
    DailyReportModel.countDocuments({ ...query, isRead: false }),
    DailyReportModel.countDocuments({ builderId: params.builderId, isRead: false }),
    TeamUserModel.find(
      { builderId: params.builderId },
      { id: 1, displayName: 1, username: 1, roleName: 1, isActive: 1 }
    )
      .sort({ id: 1 })
      .lean(),
    BuilderModel.findOne(
      { id: params.builderId },
      { id: 1, displayName: 1, username: 1, isActive: 1 }
    ).lean(),
    DailyReportModel.aggregate<{
      _id: string;
      authorActorType: 'builder_admin' | 'team_user';
      authorActorId: number;
      authorName: string;
      authorUsername: string;
      authorJobTitle: string;
      totalCount: number;
      unreadCount: number;
      latestReportDateJalali: string;
    }>([
      { $match: { builderId: params.builderId } },
      {
        $group: {
          _id: '$authorKey',
          authorActorType: { $first: '$authorActorType' },
          authorActorId: { $first: '$authorActorId' },
          authorName: { $last: '$authorName' },
          authorUsername: { $last: '$authorUsername' },
          authorJobTitle: { $last: '$authorJobTitle' },
          totalCount: { $sum: 1 },
          unreadCount: {
            $sum: { $cond: [{ $eq: ['$isRead', false] }, 1, 0] },
          },
          latestReportDateJalali: { $max: '$reportDateJalali' },
        },
      },
    ]),
  ]);

  const totalPages = Math.max(1, Math.ceil(totalCount / safePageSize));
  const safePage = Math.min(requestedPage, totalPages);

  const docs = await DailyReportModel.find(query)
    .sort({ reportDateJalali: -1, createdAt: -1, id: -1 })
    .skip((safePage - 1) * safePageSize)
    .limit(safePageSize)
    .lean();

  const aggMap = new Map(authorAgg.map((item) => [item._id, item]));
  const authorsMap = new Map<string, ReportAuthorSummary>();

  for (const u of teamUsers) {
    const key = `team_user:${u.id}`;
    const stats = aggMap.get(key);
    authorsMap.set(key, {
      authorKey: key,
      authorActorType: 'team_user',
      authorActorId: u.id,
      authorName: u.displayName,
      authorUsername: u.username,
      authorJobTitle: u.roleName || 'کاربر تیم',
      isActive: u.isActive !== false,
      unreadCount: stats?.unreadCount ?? 0,
      totalCount: stats?.totalCount ?? 0,
      latestReportDateJalali: stats?.latestReportDateJalali ?? '',
    });
  }

  // Include workspace admin if they have written reports (or show at end if present)
  if (builderDoc) {
    const adminKey = `builder_admin:${builderDoc.id}`;
    const stats = aggMap.get(adminKey);
    if (stats && stats.totalCount > 0) {
      authorsMap.set(adminKey, {
        authorKey: adminKey,
        authorActorType: 'builder_admin',
        authorActorId: builderDoc.id,
        authorName: builderDoc.displayName,
        authorUsername: builderDoc.username,
        authorJobTitle: 'مدیر مجموعه (ادمین)',
        isActive: builderDoc.isActive !== false,
        unreadCount: stats.unreadCount,
        totalCount: stats.totalCount,
        latestReportDateJalali: stats.latestReportDateJalali,
      });
    }
  }

  // Include any historical deleted user keys that still have reports
  for (const stats of authorAgg) {
    if (!authorsMap.has(stats._id)) {
      authorsMap.set(stats._id, {
        authorKey: stats._id,
        authorActorType: stats.authorActorType,
        authorActorId: stats.authorActorId,
        authorName: stats.authorName,
        authorUsername: stats.authorUsername,
        authorJobTitle: stats.authorJobTitle || 'کاربر',
        isActive: false,
        unreadCount: stats.unreadCount,
        totalCount: stats.totalCount,
        latestReportDateJalali: stats.latestReportDateJalali,
      });
    }
  }

  const authors = Array.from(authorsMap.values()).sort(
    (a, b) =>
      b.unreadCount - a.unreadCount ||
      b.totalCount - a.totalCount ||
      a.authorName.localeCompare(b.authorName, 'fa')
  );

  return {
    reports: docs.map(serializeDailyReport),
    totalCount,
    page: safePage,
    pageSize: safePageSize,
    totalPages,
    windowPage: window.windowPage,
    preset: window.preset,
    startDateJalali: window.startDateJalali,
    endDateJalali: window.endDateJalali,
    totalUnreadCount,
    windowUnreadCount,
    authors,
  };
}
