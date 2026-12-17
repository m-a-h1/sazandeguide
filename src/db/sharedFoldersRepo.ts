import { connectToDatabase, DatabaseConfigError } from '../lib/mongodb';
import { isS3Configured } from '../lib/projectImages';
import {
  getObjectBufferFromS3,
  removeManyFilesFromS3,
  uploadBufferToS3,
} from '../lib/s3';
import type { VerifiedAuthContext } from '../lib/serverAuth';
import { publishSharedFolderEvent } from '../lib/sharedFolderRealtime';
import { notifyProjectMediaChanged } from '../lib/sharedFolderSyncNotifier';
import { BuilderModel } from '../models/Builder';
import { getNextSequence } from '../models/Counter';
import { ProjectModel } from '../models/Project';
import {
  ProjectMediaModel,
  type ProjectMediaDoc,
} from '../models/ProjectMedia';
import { ProjectMediaBinaryModel } from '../models/ProjectMediaBinary';
import {
  SharedFolderModel,
  type SharedFolderDoc,
  type SharedFolderRecipientDoc,
} from '../models/SharedFolder';
import { TeamUserModel } from '../models/TeamUser';
import type {
  MediaFileCategory,
  ProjectMediaItem,
  SharedFolderPermission,
  SharedFolderSummary,
  WorkspaceShareCandidate,
} from '../types/app';
import { getTodayJalali } from '../utils/jalali';
import {
  collectSubtreeIds,
  isDescendantOrSelfFolder,
  MAX_PROJECT_MEDIA_BYTES,
  sanitizeMediaFileName,
} from '../utils/projectMedia';
import {
  buildActorKey,
  collectSharedSubtreeItems,
  getActorSharePermission,
  isInsideShareSubtree,
  normalizeShareRecipientInputs,
} from '../utils/sharedFolders';

function sanitizeDbError(context: string, error: unknown): Error {
  if (error instanceof DatabaseConfigError) return error;
  console.error(`Database error in ${context}:`, error);
  return new Error('خطا در ارتباط با پایگاه داده. لطفاً دوباره تلاش کنید.', {
    cause: error,
  });
}

function buildS3FolderPath(builderName: string, projectName: string): string {
  const segment = (name: string) => {
    const clean = name
      .trim()
      .replace(/[/\\\u0000-\u001f\u007f]/g, '_')
      .slice(0, 100);
    return !clean || clean === '.' || clean === '..' ? '_' : clean;
  };
  return `builders/${segment(builderName)}/projects/${segment(projectName)}/media`;
}

function extractBuffer(rawData: unknown): Buffer | null {
  if (!rawData) return null;
  if (Buffer.isBuffer(rawData)) return rawData;
  if (rawData instanceof Uint8Array) return Buffer.from(rawData);
  if (
    typeof rawData === 'object' &&
    'buffer' in rawData &&
    (rawData as { buffer?: unknown }).buffer instanceof Uint8Array
  ) {
    return Buffer.from((rawData as { buffer: Uint8Array }).buffer);
  }
  if (rawData instanceof ArrayBuffer) {
    return Buffer.from(new Uint8Array(rawData));
  }
  return null;
}

function serializeMedia(doc: ProjectMediaDoc): ProjectMediaItem {
  return {
    id: doc.id,
    projectId: doc.projectId,
    userId: doc.userId,
    kind: doc.kind,
    parentFolderId:
      typeof doc.parentFolderId === 'number' ? doc.parentFolderId : null,
    name: doc.name,
    description: doc.description ?? '',
    dateJalali: doc.dateJalali,
    fileName: doc.fileName ?? '',
    mimeType: doc.mimeType ?? '',
    extension: doc.extension ?? '',
    fileCategory: doc.fileCategory,
    sizeBytes: typeof doc.sizeBytes === 'number' ? doc.sizeBytes : 0,
    storage: doc.storage ?? 'none',
    uploadedByName: doc.uploadedByName ?? '',
    createdAt: doc.createdAt
      ? new Date(doc.createdAt).toISOString()
      : new Date().toISOString(),
    updatedAt: doc.updatedAt
      ? new Date(doc.updatedAt).toISOString()
      : new Date().toISOString(),
  };
}

function serializeShare(
  doc: SharedFolderDoc,
  auth: VerifiedAuthContext,
  stats: {
    title?: string;
    description?: string;
    dateJalali?: string;
    projectName?: string;
    itemCount: number;
    totalBytes: number;
  }
): SharedFolderSummary | null {
  const perm = getActorSharePermission(doc, {
    actorType: auth.actorType,
    actorId: auth.actorId,
    dbUserId: auth.dbUserId,
    isWorkspaceAdmin: auth.isWorkspaceAdmin,
  });
  if (!perm) return null;

  return {
    id: doc.id,
    ownerBuilderId: doc.ownerBuilderId,
    sourceProjectId: doc.sourceProjectId,
    sourceProjectName: stats.projectName || doc.sourceProjectName || 'پروژه',
    sourceFolderId: doc.sourceFolderId,
    title: stats.title || doc.title,
    description: stats.description ?? '',
    dateJalali: stats.dateJalali ?? '',
    createdByActorType: doc.createdByActorType,
    createdByActorId: doc.createdByActorId,
    createdByName: doc.createdByName,
    createdByUsername: doc.createdByUsername,
    shares: (doc.shares ?? []).map((r) => ({
      actorType: r.actorType,
      actorId: r.actorId,
      builderId: r.builderId,
      displayName: r.displayName,
      username: r.username,
      permission: r.permission === 'view' ? 'view' : 'edit',
      addedAt: r.addedAt
        ? new Date(r.addedAt).toISOString()
        : new Date().toISOString(),
    })),
    syncVersion: doc.syncVersion ?? 1,
    itemCount: stats.itemCount,
    totalBytes: stats.totalBytes,
    myPermission: perm,
    isOwner: perm === 'owner',
    createdAt: doc.createdAt
      ? new Date(doc.createdAt).toISOString()
      : new Date().toISOString(),
    updatedAt: doc.updatedAt
      ? new Date(doc.updatedAt).toISOString()
      : new Date().toISOString(),
  };
}

async function resolveOwnerBuilderName(builderId: number): Promise<string> {
  const builder = await BuilderModel.findOne(
    { id: builderId },
    { displayName: 1, username: 1 }
  ).lean();
  return builder?.displayName?.trim() || builder?.username || `builder_${builderId}`;
}

export async function listWorkspaceShareCandidates(
  auth: VerifiedAuthContext
): Promise<WorkspaceShareCandidate[]> {
  await connectToDatabase();
  const [builder, teamUsers] = await Promise.all([
    BuilderModel.findOne(
      { id: auth.dbUserId, isActive: { $ne: false } },
      { id: 1, displayName: 1, username: 1 }
    ).lean(),
    TeamUserModel.find(
      { builderId: auth.dbUserId, isActive: true },
      { id: 1, builderId: 1, displayName: 1, username: 1, roleName: 1 }
    )
      .sort({ id: 1 })
      .lean(),
  ]);

  const results: WorkspaceShareCandidate[] = [];
  if (
    builder &&
    !(auth.actorType === 'builder_admin' && auth.actorId === builder.id)
  ) {
    results.push({
      actorType: 'builder_admin',
      actorId: builder.id,
      builderId: builder.id,
      displayName: builder.displayName,
      username: builder.username,
      roleName: 'مدیر مجموعه',
    });
  }

  for (const tu of teamUsers) {
    if (auth.actorType === 'team_user' && auth.actorId === tu.id) continue;
    results.push({
      actorType: 'team_user',
      actorId: tu.id,
      builderId: tu.builderId,
      displayName: tu.displayName,
      username: tu.username,
      roleName: tu.roleName || 'کاربر تیم',
    });
  }

  return results;
}

export async function lookupShareUserByUsername(
  auth: VerifiedAuthContext,
  rawUsername: string
): Promise<WorkspaceShareCandidate | null> {
  const clean = String(rawUsername ?? '').trim().toLowerCase();
  if (!clean) return null;

  await connectToDatabase();
  const builder = await BuilderModel.findOne(
    { username: clean, isActive: { $ne: false } },
    { id: 1, displayName: 1, username: 1 }
  ).lean();

  if (builder) {
    if (auth.actorType === 'builder_admin' && auth.actorId === builder.id) {
      return null;
    }
    return {
      actorType: 'builder_admin',
      actorId: builder.id,
      builderId: builder.id,
      displayName: builder.displayName,
      username: builder.username,
      roleName: 'حساب سازنده',
    };
  }

  const tu = await TeamUserModel.findOne(
    { username: clean, isActive: true },
    { id: 1, builderId: 1, displayName: 1, username: 1, roleName: 1 }
  ).lean();

  if (tu) {
    if (auth.actorType === 'team_user' && auth.actorId === tu.id) {
      return null;
    }
    return {
      actorType: 'team_user',
      actorId: tu.id,
      builderId: tu.builderId,
      displayName: tu.displayName,
      username: tu.username,
      roleName: tu.roleName || 'کاربر تیم',
    };
  }

  return null;
}

export async function listSharedFoldersForActor(auth: VerifiedAuthContext): Promise<{
  myShares: SharedFolderSummary[];
  sharedWithMe: SharedFolderSummary[];
  workspaceCandidates: WorkspaceShareCandidate[];
}> {
  try {
    await connectToDatabase();

    const [docs, workspaceCandidates] = await Promise.all([
      SharedFolderModel.find({
        isActive: true,
        $or: [
          { ownerBuilderId: auth.dbUserId },
          {
            shares: {
              $elemMatch: {
                actorType: auth.actorType,
                actorId: auth.actorId,
              },
            },
          },
        ],
      })
        .sort({ updatedAt: -1, id: -1 })
        .lean(),
      listWorkspaceShareCandidates(auth),
    ]);

    if (docs.length === 0) {
      return { myShares: [], sharedWithMe: [], workspaceCandidates };
    }

    const projectIds = Array.from(new Set(docs.map((d) => d.sourceProjectId)));
    const [projects, allMediaDocs] = await Promise.all([
      ProjectModel.find({ id: { $in: projectIds } }, { id: 1, name: 1 }).lean(),
      ProjectMediaModel.find({ projectId: { $in: projectIds } })
        .select({
          id: 1,
          projectId: 1,
          kind: 1,
          parentFolderId: 1,
          name: 1,
          description: 1,
          dateJalali: 1,
          sizeBytes: 1,
        })
        .lean(),
    ]);

    const projectNameMap = new Map(projects.map((p) => [p.id, p.name]));
    const mediaByProject = new Map<number, ProjectMediaDoc[]>();
    for (const m of allMediaDocs) {
      const list = mediaByProject.get(m.projectId) ?? [];
      list.push(m as ProjectMediaDoc);
      mediaByProject.set(m.projectId, list);
    }

    const myShares: SharedFolderSummary[] = [];
    const sharedWithMe: SharedFolderSummary[] = [];

    for (const doc of docs) {
      const projMedia = mediaByProject.get(doc.sourceProjectId) ?? [];
      const rootDoc = projMedia.find(
        (m) => m.id === doc.sourceFolderId && m.kind === 'folder'
      );
      if (!rootDoc) continue;

      const subtree = collectSharedSubtreeItems(projMedia, doc.sourceFolderId);
      const totalBytes = subtree.reduce(
        (sum, item) => sum + (item.kind === 'file' ? item.sizeBytes || 0 : 0),
        0
      );

      const serialized = serializeShare(doc, auth, {
        title: rootDoc.name,
        description: rootDoc.description ?? '',
        dateJalali: rootDoc.dateJalali,
        projectName: projectNameMap.get(doc.sourceProjectId) ?? doc.sourceProjectName,
        itemCount: subtree.length,
        totalBytes,
      });
      if (!serialized) continue;

      if (serialized.isOwner) {
        myShares.push(serialized);
      } else {
        sharedWithMe.push(serialized);
      }
    }

    return { myShares, sharedWithMe, workspaceCandidates };
  } catch (error) {
    throw sanitizeDbError('listSharedFoldersForActor', error);
  }
}

export async function upsertFolderShare(
  auth: VerifiedAuthContext,
  input: {
    projectId: number;
    folderId: number;
    recipients: unknown;
  }
): Promise<{ share?: SharedFolderSummary; error?: string }> {
  try {
    await connectToDatabase();

    const [project, folder] = await Promise.all([
      ProjectModel.findOne({ id: input.projectId, userId: auth.dbUserId }).lean(),
      ProjectMediaModel.findOne({
        id: input.folderId,
        projectId: input.projectId,
        userId: auth.dbUserId,
        kind: 'folder',
      }).lean(),
    ]);

    if (!project || !folder) {
      return { error: 'پوشه یا پروژه مورد نظر برای اشتراک‌گذاری یافت نشد.' };
    }

    const normalizedInputs = normalizeShareRecipientInputs(input.recipients, {
      actorType: auth.actorType,
      actorId: auth.actorId,
    });
    if (normalizedInputs.length === 0) {
      return { error: 'حداقل یک کاربر دریافت‌کننده برای اشتراک‌گذاری انتخاب کنید.' };
    }

    const resolvedRecipients: SharedFolderRecipientDoc[] = [];
    for (const rec of normalizedInputs) {
      if (rec.actorType === 'builder_admin') {
        const b = await BuilderModel.findOne(
          { id: rec.actorId, isActive: { $ne: false } },
          { id: 1, displayName: 1, username: 1 }
        ).lean();
        if (b) {
          resolvedRecipients.push({
            actorType: 'builder_admin',
            actorId: b.id,
            builderId: b.id,
            displayName: b.displayName,
            username: b.username,
            permission: rec.permission,
            addedAt: new Date(),
          });
        }
      } else {
        const tu = await TeamUserModel.findOne(
          { id: rec.actorId, isActive: true },
          { id: 1, builderId: 1, displayName: 1, username: 1 }
        ).lean();
        if (tu) {
          resolvedRecipients.push({
            actorType: 'team_user',
            actorId: tu.id,
            builderId: tu.builderId,
            displayName: tu.displayName,
            username: tu.username,
            permission: rec.permission,
            addedAt: new Date(),
          });
        }
      }
    }

    if (resolvedRecipients.length === 0) {
      return { error: 'کاربران انتخاب‌شده معتبر یا فعال نیستند.' };
    }

    const existing = await SharedFolderModel.findOne({
      ownerBuilderId: auth.dbUserId,
      sourceProjectId: project.id,
      sourceFolderId: folder.id,
    }).lean();

    let saved: SharedFolderDoc | null = null;
    if (existing) {
      const prevRecipients = existing.shares ?? [];
      saved = await SharedFolderModel.findOneAndUpdate(
        { id: existing.id },
        {
          $set: {
            sourceProjectName: project.name,
            title: folder.name,
            shares: resolvedRecipients,
            isActive: true,
          },
          $inc: { syncVersion: 1 },
        },
        { returnDocument: 'after' }
      ).lean();

      const notifyRecipientKeys = Array.from(
        new Set([
          ...prevRecipients.map((s) => buildActorKey(s.actorType, s.actorId)),
          ...resolvedRecipients.map((s) => buildActorKey(s.actorType, s.actorId)),
        ])
      );

      if (saved) {
        const nowIso = new Date().toISOString();
        publishSharedFolderEvent({
          type: 'shared_list:updated',
          shareId: saved.id,
          sourceProjectId: project.id,
          sourceFolderId: folder.id,
          ownerBuilderId: auth.dbUserId,
          recipientKeys: notifyRecipientKeys,
          reason: 'share_updated',
          timestamp: nowIso,
        });
        publishSharedFolderEvent({
          type: 'shared_folder:sync',
          shareId: saved.id,
          sourceProjectId: project.id,
          sourceFolderId: folder.id,
          syncVersion: saved.syncVersion,
          reason: 'permissions_updated',
          actorName: auth.displayName || auth.username,
          actorKey: buildActorKey(auth.actorType, auth.actorId),
          timestamp: nowIso,
        });
      }
    } else {
      const creatorActorType: 'builder_admin' | 'team_user' =
        auth.actorType === 'team_user' ? 'team_user' : 'builder_admin';
      const id = await getNextSequence('sharedFolders');
      const created = await SharedFolderModel.create({
        id,
        ownerBuilderId: auth.dbUserId,
        sourceProjectId: project.id,
        sourceProjectName: project.name,
        sourceFolderId: folder.id,
        title: folder.name,
        createdByActorType: creatorActorType,
        createdByActorId: auth.actorId,
        createdByName: auth.displayName || auth.username,
        createdByUsername: auth.username,
        shares: resolvedRecipients,
        syncVersion: 1,
        isActive: true,
      });
      saved = created ? created.toObject() : null;

      const nowIso = new Date().toISOString();
      publishSharedFolderEvent({
        type: 'shared_list:updated',
        shareId: saved.id,
        sourceProjectId: project.id,
        sourceFolderId: folder.id,
        ownerBuilderId: auth.dbUserId,
        recipientKeys: resolvedRecipients.map((s) =>
          buildActorKey(s.actorType, s.actorId)
        ),
        reason: 'share_created',
        timestamp: nowIso,
      });
    }

    if (!saved) {
      return { error: 'ثبت اشتراک‌گذاری با خطا روبه‌رو شد.' };
    }

    const projItems = await ProjectMediaModel.find({ projectId: project.id }).lean();
    const subtree = collectSharedSubtreeItems(projItems, folder.id);
    const totalBytes = subtree.reduce(
      (sum, item) => sum + (item.kind === 'file' ? item.sizeBytes || 0 : 0),
      0
    );

    const summary = serializeShare(saved, auth, {
      title: folder.name,
      description: folder.description ?? '',
      dateJalali: folder.dateJalali,
      projectName: project.name,
      itemCount: subtree.length,
      totalBytes,
    });

    return summary ? { share: summary } : { error: 'خطا در بازیابی اشتراک.' };
  } catch (error) {
    throw sanitizeDbError('upsertFolderShare', error);
  }
}

export async function revokeFolderShare(
  auth: VerifiedAuthContext,
  shareId: number
): Promise<{ ok: boolean; error?: string }> {
  try {
    await connectToDatabase();
    const doc = await SharedFolderModel.findOne({
      id: shareId,
      isActive: true,
    }).lean();
    if (!doc) {
      return { ok: false, error: 'پوشه اشتراکی یافت نشد.' };
    }

    const perm = getActorSharePermission(doc, auth);
    if (perm !== 'owner') {
      return {
        ok: false,
        error: 'فقط مالک پوشه می‌تواند اشتراک‌گذاری را لغو کند.',
      };
    }

    const updated = await SharedFolderModel.findOneAndUpdate(
      { id: shareId },
      { $set: { isActive: false }, $inc: { syncVersion: 1 } },
      { returnDocument: 'after' }
    ).lean();

    const nowIso = new Date().toISOString();
    const recipientKeys = doc.shares.map((s) =>
      buildActorKey(s.actorType, s.actorId)
    );
    publishSharedFolderEvent({
      type: 'shared_folder:sync',
      shareId: doc.id,
      sourceProjectId: doc.sourceProjectId,
      sourceFolderId: doc.sourceFolderId,
      syncVersion: updated?.syncVersion ?? (doc.syncVersion ?? 1) + 1,
      reason: 'unshared',
      actorName: auth.displayName || auth.username,
      actorKey: buildActorKey(auth.actorType, auth.actorId),
      timestamp: nowIso,
    });
    publishSharedFolderEvent({
      type: 'shared_list:updated',
      shareId: doc.id,
      sourceProjectId: doc.sourceProjectId,
      sourceFolderId: doc.sourceFolderId,
      ownerBuilderId: doc.ownerBuilderId,
      recipientKeys,
      reason: 'unshared',
      timestamp: nowIso,
    });

    return { ok: true };
  } catch (error) {
    throw sanitizeDbError('revokeFolderShare', error);
  }
}

export async function canActorAccessShare(
  auth: VerifiedAuthContext,
  shareId: number
): Promise<{
  doc: SharedFolderDoc;
  permission: 'owner' | SharedFolderPermission;
} | null> {
  await connectToDatabase();
  const doc = await SharedFolderModel.findOne({
    id: shareId,
    isActive: true,
  }).lean();
  if (!doc) return null;

  const permission = getActorSharePermission(doc, auth);
  if (!permission) return null;

  return { doc, permission };
}

export async function getSharedFolderContents(
  auth: VerifiedAuthContext,
  shareId: number
): Promise<{
  share: SharedFolderSummary;
  rootFolderId: number;
  items: ProjectMediaItem[];
  error?: string;
} | null> {
  try {
    const access = await canActorAccessShare(auth, shareId);
    if (!access) return null;
    const { doc, permission } = access;

    const [project, allDocs] = await Promise.all([
      ProjectModel.findOne({ id: doc.sourceProjectId }, { id: 1, name: 1 }).lean(),
      ProjectMediaModel.find({
        projectId: doc.sourceProjectId,
        userId: doc.ownerBuilderId,
      })
        .sort({ id: -1 })
        .lean(),
    ]);

    const rootFolder = allDocs.find(
      (m) => m.id === doc.sourceFolderId && m.kind === 'folder'
    );
    if (!project || !rootFolder) {
      await SharedFolderModel.updateOne(
        { id: doc.id },
        { $set: { isActive: false } }
      );
      return null;
    }

    const subtreeDocs = collectSharedSubtreeItems(allDocs, doc.sourceFolderId);
    const items = subtreeDocs.map(serializeMedia);
    const totalBytes = items.reduce(
      (sum, i) => sum + (i.kind === 'file' ? i.sizeBytes : 0),
      0
    );

    const shareSummary = serializeShare(doc, auth, {
      title: rootFolder.name,
      description: rootFolder.description ?? '',
      dateJalali: rootFolder.dateJalali,
      projectName: project.name,
      itemCount: items.length,
      totalBytes,
    });
    if (!shareSummary) return null;
    shareSummary.myPermission = permission;

    return {
      share: shareSummary,
      rootFolderId: doc.sourceFolderId,
      items,
    };
  } catch (error) {
    throw sanitizeDbError('getSharedFolderContents', error);
  }
}

export async function createFolderInShare(
  auth: VerifiedAuthContext,
  shareId: number,
  input: {
    targetFolderId: number | null;
    name: string;
    description: string;
    dateJalali: string;
  }
): Promise<{ item?: ProjectMediaItem; error?: string; status?: number }> {
  try {
    const access = await canActorAccessShare(auth, shareId);
    if (!access) return { error: 'پوشه اشتراکی یافت نشد.', status: 404 };
    if (access.permission === 'view') {
      return {
        error: 'شما فقط مجوز مشاهده و کپی از این پوشه را دارید.',
        status: 403,
      };
    }

    const { doc } = access;
    const allDocs = await ProjectMediaModel.find({
      projectId: doc.sourceProjectId,
      userId: doc.ownerBuilderId,
    }).lean();

    const destParentId = input.targetFolderId ?? doc.sourceFolderId;
    if (
      !isInsideShareSubtree(allDocs, destParentId, doc.sourceFolderId, {
        allowRoot: true,
      })
    ) {
      return { error: 'پوشهٔ مقصد خارج از محدودهٔ اشتراک‌گذاری است.', status: 403 };
    }
    const parentNode = allDocs.find(
      (i) => i.id === destParentId && i.kind === 'folder'
    );
    if (!parentNode) {
      return { error: 'پوشهٔ مقصد یافت نشد.', status: 404 };
    }

    const id = await getNextSequence('projectMedia');
    const created = await ProjectMediaModel.create({
      id,
      projectId: doc.sourceProjectId,
      userId: doc.ownerBuilderId,
      kind: 'folder',
      parentFolderId: destParentId,
      name: input.name,
      description: input.description,
      dateJalali: input.dateJalali,
      fileName: '',
      mimeType: '',
      extension: '',
      fileCategory: 'folder',
      sizeBytes: 0,
      storage: 'none',
      s3Key: '',
      uploadedByName: auth.displayName || auth.username,
    });

    await notifyProjectMediaChanged({
      projectId: doc.sourceProjectId,
      builderId: doc.ownerBuilderId,
      affectedItemIds: [id],
      affectedParentFolderIds: [destParentId],
      reason: 'folder_created',
      actorName: auth.displayName || auth.username,
      actorKey: buildActorKey(auth.actorType, auth.actorId),
    });

    return { item: serializeMedia(created.toObject()) };
  } catch (error) {
    throw sanitizeDbError('createFolderInShare', error);
  }
}

export async function createMediaFileInShare(
  auth: VerifiedAuthContext,
  shareId: number,
  input: {
    targetFolderId: number | null;
    name: string;
    description: string;
    dateJalali: string;
    fileName: string;
    mimeType: string;
    extension: string;
    fileCategory: Exclude<MediaFileCategory, 'folder'>;
    buffer: Buffer;
  }
): Promise<{ item?: ProjectMediaItem; error?: string; status?: number }> {
  try {
    const access = await canActorAccessShare(auth, shareId);
    if (!access) return { error: 'پوشه اشتراکی یافت نشد.', status: 404 };
    if (access.permission === 'view') {
      return {
        error: 'شما فقط مجوز مشاهده و کپی از این پوشه را دارید.',
        status: 403,
      };
    }

    if (input.buffer.length === 0 || input.buffer.length > MAX_PROJECT_MEDIA_BYTES) {
      return { error: 'حجم فایل باید بین ۱ بایت تا ۱۲ مگابایت باشد.', status: 400 };
    }

    const { doc } = access;
    const [project, ownerBuilderName, allDocs] = await Promise.all([
      ProjectModel.findOne({ id: doc.sourceProjectId, userId: doc.ownerBuilderId }).lean(),
      resolveOwnerBuilderName(doc.ownerBuilderId),
      ProjectMediaModel.find({
        projectId: doc.sourceProjectId,
        userId: doc.ownerBuilderId,
      }).lean(),
    ]);

    if (!project) return { error: 'پروژه مبدا یافت نشد.', status: 404 };

    const destParentId = input.targetFolderId ?? doc.sourceFolderId;
    if (
      !isInsideShareSubtree(allDocs, destParentId, doc.sourceFolderId, {
        allowRoot: true,
      })
    ) {
      return { error: 'پوشهٔ مقصد خارج از محدودهٔ اشتراک‌گذاری است.', status: 403 };
    }
    const parentNode = allDocs.find(
      (i) => i.id === destParentId && i.kind === 'folder'
    );
    if (!parentNode) {
      return { error: 'پوشهٔ مقصد یافت نشد.', status: 404 };
    }

    const id = await getNextSequence('projectMedia');
    let storage: 's3' | 'db' = 'db';
    let s3Key = '';

    if (isS3Configured()) {
      const uploaded = await uploadBufferToS3({
        fileBuffer: input.buffer,
        s3Path: buildS3FolderPath(ownerBuilderName, project.name),
        contentType: input.mimeType,
        extension: input.extension,
        filenamePrefix: `m${id}-`,
      });
      storage = 's3';
      s3Key = uploaded.path;
    } else {
      await ProjectMediaBinaryModel.create({
        mediaId: id,
        projectId: doc.sourceProjectId,
        userId: doc.ownerBuilderId,
        mimeType: input.mimeType,
        sizeBytes: input.buffer.length,
        data: input.buffer,
      });
      storage = 'db';
    }

    try {
      const created = await ProjectMediaModel.create({
        id,
        projectId: doc.sourceProjectId,
        userId: doc.ownerBuilderId,
        kind: 'file',
        parentFolderId: destParentId,
        name: input.name,
        description: input.description,
        dateJalali: input.dateJalali,
        fileName: input.fileName,
        mimeType: input.mimeType,
        extension: input.extension,
        fileCategory: input.fileCategory,
        sizeBytes: input.buffer.length,
        storage,
        s3Key,
        uploadedByName: auth.displayName || auth.username,
      });

      await notifyProjectMediaChanged({
        projectId: doc.sourceProjectId,
        builderId: doc.ownerBuilderId,
        affectedItemIds: [id],
        affectedParentFolderIds: [destParentId],
        reason: 'file_created',
        actorName: auth.displayName || auth.username,
        actorKey: buildActorKey(auth.actorType, auth.actorId),
      });

      return { item: serializeMedia(created.toObject()) };
    } catch (err) {
      if (storage === 's3' && s3Key) {
        await removeManyFilesFromS3([s3Key]).catch(() => {});
      } else {
        await ProjectMediaBinaryModel.deleteOne({ mediaId: id }).catch(() => {});
      }
      throw err;
    }
  } catch (error) {
    throw sanitizeDbError('createMediaFileInShare', error);
  }
}

export async function updateItemInShare(
  auth: VerifiedAuthContext,
  shareId: number,
  mediaId: number,
  input: {
    name?: string;
    description?: string;
    dateJalali?: string;
    parentFolderId?: number | null;
    textContent?: string;
  }
): Promise<{ item?: ProjectMediaItem; error?: string; status?: number }> {
  try {
    const access = await canActorAccessShare(auth, shareId);
    if (!access) return { error: 'پوشه اشتراکی یافت نشد.', status: 404 };
    if (access.permission === 'view') {
      return {
        error: 'شما فقط مجوز مشاهده و کپی از این پوشه را دارید.',
        status: 403,
      };
    }

    const { doc } = access;
    const [project, ownerBuilderName, allDocs] = await Promise.all([
      ProjectModel.findOne({ id: doc.sourceProjectId, userId: doc.ownerBuilderId }).lean(),
      resolveOwnerBuilderName(doc.ownerBuilderId),
      ProjectMediaModel.find({
        projectId: doc.sourceProjectId,
        userId: doc.ownerBuilderId,
      }).lean(),
    ]);

    if (!project) return { error: 'پروژه مبدا یافت نشد.', status: 404 };

    // Must be strictly inside the shared folder (cannot alter root folder itself here)
    if (
      !isInsideShareSubtree(allDocs, mediaId, doc.sourceFolderId, {
        allowRoot: false,
      })
    ) {
      return { error: 'فایل یا پوشه در این اشتراک یافت نشد.', status: 404 };
    }

    const existing = allDocs.find((d) => d.id === mediaId);
    if (!existing) return { error: 'آیتم یافت نشد.', status: 404 };

    const updates: Record<string, unknown> = {};
    if (input.name !== undefined) updates.name = input.name;
    if (input.description !== undefined) updates.description = input.description;
    if (input.dateJalali !== undefined) updates.dateJalali = input.dateJalali;

    let newParentId: number | null = existing.parentFolderId ?? null;
    if (input.parentFolderId !== undefined) {
      const targetParent = input.parentFolderId ?? doc.sourceFolderId;
      if (
        !isInsideShareSubtree(allDocs, targetParent, doc.sourceFolderId, {
          allowRoot: true,
        })
      ) {
        return { error: 'پوشهٔ مقصد خارج از محدودهٔ اشتراک است.', status: 403 };
      }
      const targetFolder = allDocs.find(
        (d) => d.id === targetParent && d.kind === 'folder'
      );
      if (!targetFolder) {
        return { error: 'پوشهٔ مقصد یافت نشد.', status: 404 };
      }
      if (existing.kind === 'folder') {
        const serializedAll = allDocs.map(serializeMedia);
        if (isDescendantOrSelfFolder(serializedAll, targetParent, existing.id)) {
          return {
            error: 'نمی‌توانید پوشه را به داخل خودش یا زیرپوشه‌هایش منتقل کنید.',
            status: 400,
          };
        }
      }
      updates.parentFolderId = targetParent;
      newParentId = targetParent;
    }

    if (input.textContent !== undefined) {
      if (existing.kind !== 'file' || existing.extension !== 'txt') {
        return {
          error: 'ویرایش محتوای متنی فقط برای فایل‌های با فرمت TXT مجاز است.',
          status: 400,
        };
      }
      const nextBuffer = Buffer.from(input.textContent, 'utf-8');
      if (nextBuffer.length > MAX_PROJECT_MEDIA_BYTES) {
        return { error: 'حجم متن نباید بیشتر از ۱۲ مگابایت باشد.', status: 400 };
      }

      if (existing.storage === 's3' && isS3Configured()) {
        const uploaded = await uploadBufferToS3({
          fileBuffer: nextBuffer,
          s3Path: buildS3FolderPath(ownerBuilderName, project.name),
          contentType: 'text/plain',
          extension: 'txt',
          filenamePrefix: `m${existing.id}-`,
        });
        const oldKey = existing.s3Key;
        updates.s3Key = uploaded.path;
        updates.sizeBytes = nextBuffer.length;
        if (oldKey) {
          await removeManyFilesFromS3([oldKey]).catch(() => {});
        }
      } else {
        await ProjectMediaBinaryModel.findOneAndUpdate(
          { mediaId: existing.id, projectId: doc.sourceProjectId },
          {
            $set: {
              mediaId: existing.id,
              projectId: doc.sourceProjectId,
              userId: doc.ownerBuilderId,
              mimeType: 'text/plain',
              sizeBytes: nextBuffer.length,
              data: nextBuffer,
            },
          },
          { upsert: true }
        );
        updates.storage = 'db';
        updates.sizeBytes = nextBuffer.length;
      }
    }

    const updated = await ProjectMediaModel.findOneAndUpdate(
      {
        id: mediaId,
        projectId: doc.sourceProjectId,
        userId: doc.ownerBuilderId,
      },
      { $set: updates },
      { returnDocument: 'after' }
    ).lean();

    if (!updated) return { error: 'به‌روزرسانی انجام نشد.', status: 404 };

    await notifyProjectMediaChanged({
      projectId: doc.sourceProjectId,
      builderId: doc.ownerBuilderId,
      affectedItemIds: [mediaId],
      affectedParentFolderIds: [existing.parentFolderId ?? null, newParentId],
      reason: 'item_updated',
      actorName: auth.displayName || auth.username,
      actorKey: buildActorKey(auth.actorType, auth.actorId),
    });

    return { item: serializeMedia(updated) };
  } catch (error) {
    throw sanitizeDbError('updateItemInShare', error);
  }
}

export async function deleteItemsInShare(
  auth: VerifiedAuthContext,
  shareId: number,
  targetIds: number[]
): Promise<{ deletedIds?: number[]; error?: string; status?: number }> {
  try {
    const access = await canActorAccessShare(auth, shareId);
    if (!access) return { error: 'پوشه اشتراکی یافت نشد.', status: 404 };
    if (access.permission === 'view') {
      return {
        error: 'شما فقط مجوز مشاهده و کپی از این پوشه را دارید.',
        status: 403,
      };
    }

    const { doc } = access;
    const allDocs = await ProjectMediaModel.find({
      projectId: doc.sourceProjectId,
      userId: doc.ownerBuilderId,
    }).lean();

    // Only allow deleting strict descendants inside the shared folder
    const validRoots = targetIds.filter((id) =>
      isInsideShareSubtree(allDocs, id, doc.sourceFolderId, { allowRoot: false })
    );
    if (validRoots.length === 0) {
      return { error: 'آیتم‌های انتخاب‌شده در این پوشه اشتراکی یافت نشد.', status: 404 };
    }

    const serialized = allDocs.map(serializeMedia);
    const subtreeIds = collectSubtreeIds(serialized, validRoots);
    const docsToDelete = allDocs.filter((d) => subtreeIds.includes(d.id));
    const s3Keys = docsToDelete
      .filter((d) => d.kind === 'file' && d.storage === 's3' && d.s3Key)
      .map((d) => d.s3Key);

    await Promise.all([
      ProjectMediaModel.deleteMany({
        projectId: doc.sourceProjectId,
        userId: doc.ownerBuilderId,
        id: { $in: subtreeIds },
      }),
      ProjectMediaBinaryModel.deleteMany({
        projectId: doc.sourceProjectId,
        userId: doc.ownerBuilderId,
        mediaId: { $in: subtreeIds },
      }),
    ]);

    if (s3Keys.length > 0 && isS3Configured()) {
      await removeManyFilesFromS3(s3Keys).catch((err) => {
        console.error('Failed to remove shared folder files from S3:', err);
      });
    }

    await notifyProjectMediaChanged({
      projectId: doc.sourceProjectId,
      builderId: doc.ownerBuilderId,
      deletedIds: subtreeIds,
      reason: 'items_deleted',
      actorName: auth.displayName || auth.username,
      actorKey: buildActorKey(auth.actorType, auth.actorId),
    });

    return { deletedIds: subtreeIds };
  } catch (error) {
    throw sanitizeDbError('deleteItemsInShare', error);
  }
}

export async function getFileContentInShare(
  auth: VerifiedAuthContext,
  shareId: number,
  mediaId: number
): Promise<{ item: ProjectMediaItem; buffer: Buffer } | null> {
  try {
    const access = await canActorAccessShare(auth, shareId);
    if (!access) return null;
    const { doc } = access;

    const allDocs = await ProjectMediaModel.find({
      projectId: doc.sourceProjectId,
      userId: doc.ownerBuilderId,
    })
      .select({ id: 1, kind: 1, parentFolderId: 1 })
      .lean();

    if (
      !isInsideShareSubtree(allDocs, mediaId, doc.sourceFolderId, {
        allowRoot: false,
      })
    ) {
      return null;
    }

    const fileDoc = await ProjectMediaModel.findOne({
      id: mediaId,
      projectId: doc.sourceProjectId,
      userId: doc.ownerBuilderId,
      kind: 'file',
    }).lean();
    if (!fileDoc) return null;

    let buffer: Buffer | null = null;
    if (fileDoc.storage === 's3' && fileDoc.s3Key && isS3Configured()) {
      buffer = await getObjectBufferFromS3(fileDoc.s3Key);
    } else if (fileDoc.storage === 'db') {
      const bin = await ProjectMediaBinaryModel.findOne({
        mediaId: fileDoc.id,
        projectId: doc.sourceProjectId,
        userId: doc.ownerBuilderId,
      }).lean();
      buffer = extractBuffer(bin?.data);
    }

    if (!buffer) return null;
    return { item: serializeMedia(fileDoc), buffer };
  } catch (error) {
    throw sanitizeDbError('getFileContentInShare', error);
  }
}

export interface PasteSourceItemRequest {
  sourceKind: 'project' | 'shared';
  sourceProjectId: number;
  sourceShareId: number | null;
  itemId: number;
}

export async function copyAndPasteMediaItems(
  auth: VerifiedAuthContext,
  input: {
    items: PasteSourceItemRequest[];
    destKind: 'project' | 'shared';
    destProjectId: number | null;
    destShareId: number | null;
    destParentFolderId: number | null;
  }
): Promise<{ createdItems?: ProjectMediaItem[]; error?: string; status?: number }> {
  try {
    await connectToDatabase();

    if (!Array.isArray(input.items) || input.items.length === 0) {
      return { error: 'هیچ فایلی در حافظه کپی وجود ندارد.', status: 400 };
    }
    if (input.items.length > 50) {
      return { error: 'حداکثر ۵۰ مورد هم‌زمان قابل چسباندن است.', status: 400 };
    }

    // 1. Validate & resolve destination context
    let destBuilderId = 0;
    let destProjectId = 0;
    let destParentFolderId: number | null = null;
    let destProjectName = '';

    if (input.destKind === 'project') {
      if (!input.destProjectId) {
        return { error: 'پروژه مقصد مشخص نشده است.', status: 400 };
      }
      const proj = await ProjectModel.findOne({
        id: input.destProjectId,
        userId: auth.dbUserId,
      }).lean();
      if (!proj) return { error: 'پروژه مقصد یافت نشد.', status: 404 };

      if (input.destParentFolderId !== null) {
        const destFolder = await ProjectMediaModel.findOne({
          id: input.destParentFolderId,
          projectId: proj.id,
          userId: auth.dbUserId,
          kind: 'folder',
        }).lean();
        if (!destFolder) return { error: 'پوشهٔ مقصد یافت نشد.', status: 404 };
      }
      destBuilderId = auth.dbUserId;
      destProjectId = proj.id;
      destParentFolderId = input.destParentFolderId;
      destProjectName = proj.name;
    } else {
      if (!input.destShareId) {
        return { error: 'پوشه اشتراکی مقصد مشخص نشده است.', status: 400 };
      }
      const access = await canActorAccessShare(auth, input.destShareId);
      if (!access) return { error: 'پوشه اشتراکی مقصد یافت نشد.', status: 404 };
      if (access.permission === 'view') {
        return {
          error: 'شما مجوز افزودن یا چسباندن فایل در این پوشه اشتراکی را ندارید.',
          status: 403,
        };
      }
      const { doc } = access;
      const [proj, destDocs] = await Promise.all([
        ProjectModel.findOne({
          id: doc.sourceProjectId,
          userId: doc.ownerBuilderId,
        }).lean(),
        ProjectMediaModel.find({
          projectId: doc.sourceProjectId,
          userId: doc.ownerBuilderId,
        }).lean(),
      ]);
      if (!proj) return { error: 'پروژه مبدا یافت نشد.', status: 404 };

      const targetParent = input.destParentFolderId ?? doc.sourceFolderId;
      if (
        !isInsideShareSubtree(destDocs, targetParent, doc.sourceFolderId, {
          allowRoot: true,
        })
      ) {
        return { error: 'پوشهٔ مقصد خارج از محدوده اشتراک است.', status: 403 };
      }
      const destFolder = destDocs.find(
        (d) => d.id === targetParent && d.kind === 'folder'
      );
      if (!destFolder) return { error: 'پوشهٔ مقصد یافت نشد.', status: 404 };

      destBuilderId = doc.ownerBuilderId;
      destProjectId = doc.sourceProjectId;
      destParentFolderId = targetParent;
      destProjectName = proj.name;
    }

    const destBuilderName = await resolveOwnerBuilderName(destBuilderId);

    // 2. Snapshot every source item subtree BEFORE inserting (cycle-safe!)
    interface SnapshotNode {
      doc: ProjectMediaDoc;
      children: SnapshotNode[];
    }

    const rootSnapshots: SnapshotNode[] = [];

    for (const reqItem of input.items) {
      let srcBuilderId = 0;
      let srcProjectId = 0;
      let allowedRootFolderId: number | null = null;

      if (reqItem.sourceKind === 'project') {
        const proj = await ProjectModel.findOne(
          { id: reqItem.sourceProjectId, userId: auth.dbUserId },
          { id: 1 }
        ).lean();
        if (!proj) {
          return { error: 'برخی فایل‌های انتخاب‌شده در دسترس نیستند.', status: 404 };
        }
        srcBuilderId = auth.dbUserId;
        srcProjectId = proj.id;
      } else {
        if (!reqItem.sourceShareId) {
          return { error: 'شناسه اشتراک مبدا نامعتبر است.', status: 400 };
        }
        const srcAccess = await canActorAccessShare(auth, reqItem.sourceShareId);
        if (!srcAccess) {
          return { error: 'دسترسی به پوشه اشتراکی مبدا وجود ندارد.', status: 403 };
        }
        srcBuilderId = srcAccess.doc.ownerBuilderId;
        srcProjectId = srcAccess.doc.sourceProjectId;
        allowedRootFolderId = srcAccess.doc.sourceFolderId;
      }

      const srcAllDocs = await ProjectMediaModel.find({
        projectId: srcProjectId,
        userId: srcBuilderId,
      }).lean();

      if (
        allowedRootFolderId !== null &&
        !isInsideShareSubtree(srcAllDocs, reqItem.itemId, allowedRootFolderId, {
          allowRoot: false,
        })
      ) {
        return {
          error: 'اجازه دسترسی به یکی از فایل‌های مبدا وجود ندارد.',
          status: 403,
        };
      }

      const rootDoc = srcAllDocs.find((d) => d.id === reqItem.itemId);
      if (!rootDoc) continue;

      const buildNode = (node: ProjectMediaDoc): SnapshotNode => {
        if (node.kind !== 'folder') return { doc: node, children: [] };
        const kids = srcAllDocs
          .filter((d) => d.parentFolderId === node.id)
          .map(buildNode);
        return { doc: node, children: kids };
      };

      rootSnapshots.push(buildNode(rootDoc));
    }

    if (rootSnapshots.length === 0) {
      return { error: 'آیتم معتبری برای چسباندن یافت نشد.', status: 404 };
    }

    // Check existing names in destination folder to avoid duplicate visual confusion when pasting in same folder
    const existingDestSiblings = await ProjectMediaModel.find(
      {
        projectId: destProjectId,
        userId: destBuilderId,
        parentFolderId: destParentFolderId,
      },
      { name: 1 }
    ).lean();
    const usedTopNames = new Set(existingDestSiblings.map((d) => d.name));

    const makeUniqueTopName = (baseName: string): string => {
      if (!usedTopNames.has(baseName)) {
        usedTopNames.add(baseName);
        return baseName;
      }
      let candidate = `${baseName} (کپی)`;
      let counter = 2;
      while (usedTopNames.has(candidate)) {
        candidate = `${baseName} (کپی ${counter})`;
        counter += 1;
      }
      usedTopNames.add(candidate);
      return candidate;
    };

    const createdDocs: ProjectMediaDoc[] = [];

    const cloneRecursive = async (
      node: SnapshotNode,
      targetParentId: number | null,
      isTopLevel: boolean
    ): Promise<void> => {
      const src = node.doc;
      const newId = await getNextSequence('projectMedia');
      const finalName = isTopLevel ? makeUniqueTopName(src.name) : src.name;
      const today = getTodayJalali();

      if (src.kind === 'folder') {
        const createdFolder = await ProjectMediaModel.create({
          id: newId,
          projectId: destProjectId,
          userId: destBuilderId,
          kind: 'folder',
          parentFolderId: targetParentId,
          name: finalName,
          description: src.description ?? '',
          dateJalali: src.dateJalali || today,
          fileName: '',
          mimeType: '',
          extension: '',
          fileCategory: 'folder',
          sizeBytes: 0,
          storage: 'none',
          s3Key: '',
          uploadedByName: auth.displayName || auth.username,
        });
        createdDocs.push(createdFolder.toObject());

        for (const child of node.children) {
          await cloneRecursive(child, newId, false);
        }
        return;
      }

      // File: read binary from source S3 or DB
      let buffer: Buffer | null = null;
      if (src.storage === 's3' && src.s3Key && isS3Configured()) {
        buffer = await getObjectBufferFromS3(src.s3Key);
      } else if (src.storage === 'db') {
        const bin = await ProjectMediaBinaryModel.findOne({
          mediaId: src.id,
          projectId: src.projectId,
          userId: src.userId,
        }).lean();
        buffer = extractBuffer(bin?.data);
      }

      if (!buffer) {
        throw new Error(`فایل «${src.name}» در فضای ذخیره‌سازی یافت نشد.`);
      }

      let destStorage: 's3' | 'db' = 'db';
      let destS3Key = '';
      if (isS3Configured()) {
        const uploaded = await uploadBufferToS3({
          fileBuffer: buffer,
          s3Path: buildS3FolderPath(destBuilderName, destProjectName),
          contentType: src.mimeType || 'application/octet-stream',
          extension: src.extension || 'bin',
          filenamePrefix: `m${newId}-`,
        });
        destStorage = 's3';
        destS3Key = uploaded.path;
      } else {
        await ProjectMediaBinaryModel.create({
          mediaId: newId,
          projectId: destProjectId,
          userId: destBuilderId,
          mimeType: src.mimeType || 'application/octet-stream',
          sizeBytes: buffer.length,
          data: buffer,
        });
        destStorage = 'db';
      }

      try {
        const createdFile = await ProjectMediaModel.create({
          id: newId,
          projectId: destProjectId,
          userId: destBuilderId,
          kind: 'file',
          parentFolderId: targetParentId,
          name: finalName,
          description: src.description ?? '',
          dateJalali: src.dateJalali || today,
          fileName: sanitizeMediaFileName(
            src.fileName || `${finalName}.${src.extension || 'bin'}`,
            `file.${src.extension || 'bin'}`
          ),
          mimeType: src.mimeType || 'application/octet-stream',
          extension: src.extension || '',
          fileCategory: src.fileCategory,
          sizeBytes: buffer.length,
          storage: destStorage,
          s3Key: destS3Key,
          uploadedByName: auth.displayName || auth.username,
        });
        createdDocs.push(createdFile.toObject());
      } catch (err) {
        if (destStorage === 's3' && destS3Key) {
          await removeManyFilesFromS3([destS3Key]).catch(() => {});
        } else {
          await ProjectMediaBinaryModel.deleteOne({ mediaId: newId }).catch(() => {});
        }
        throw err;
      }
    };

    for (const snap of rootSnapshots) {
      await cloneRecursive(snap, destParentFolderId, true);
    }

    await notifyProjectMediaChanged({
      projectId: destProjectId,
      builderId: destBuilderId,
      affectedItemIds: createdDocs.map((d) => d.id),
      affectedParentFolderIds: [destParentFolderId],
      reason: 'items_pasted',
      actorName: auth.displayName || auth.username,
      actorKey: buildActorKey(auth.actorType, auth.actorId),
    });

    return {
      createdItems: createdDocs.map(serializeMedia),
    };
  } catch (error) {
    throw sanitizeDbError('copyAndPasteMediaItems', error);
  }
}

export async function cleanupSharedFoldersForProject(
  projectId: number
): Promise<void> {
  try {
    await connectToDatabase();
    const docs = await SharedFolderModel.find({
      sourceProjectId: projectId,
      isActive: true,
    }).lean();
    if (docs.length === 0) return;

    await SharedFolderModel.deleteMany({ sourceProjectId: projectId });
    const nowIso = new Date().toISOString();
    for (const doc of docs) {
      publishSharedFolderEvent({
        type: 'shared_list:updated',
        shareId: doc.id,
        sourceProjectId: doc.sourceProjectId,
        sourceFolderId: doc.sourceFolderId,
        ownerBuilderId: doc.ownerBuilderId,
        recipientKeys: doc.shares.map((s) =>
          buildActorKey(s.actorType, s.actorId)
        ),
        reason: 'project_deleted',
        timestamp: nowIso,
      });
    }
  } catch (err) {
    console.error('Failed to cleanup shared folders for project:', err);
  }
}

export async function cleanupSharedFoldersForBuilder(
  builderId: number
): Promise<void> {
  try {
    await connectToDatabase();
    await Promise.all([
      SharedFolderModel.deleteMany({ ownerBuilderId: builderId }),
      SharedFolderModel.updateMany(
        { 'shares.builderId': builderId },
        { $pull: { shares: { builderId } } }
      ),
    ]);
  } catch (err) {
    console.error('Failed to cleanup shared folders for builder:', err);
  }
}

export async function cleanupSharedFoldersForTeamUser(
  teamUserId: number
): Promise<void> {
  try {
    await connectToDatabase();
    await SharedFolderModel.updateMany(
      { 'shares.actorType': 'team_user', 'shares.actorId': teamUserId },
      {
        $pull: {
          shares: { actorType: 'team_user', actorId: teamUserId },
        },
      }
    );
  } catch (err) {
    console.error('Failed to cleanup shared folders for team user:', err);
  }
}
