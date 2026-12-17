import { connectToDatabase, DatabaseConfigError } from '../lib/mongodb';
import { isS3Configured } from '../lib/projectImages';
import {
  getObjectBufferFromS3,
  removeManyFilesFromS3,
  uploadBufferToS3,
} from '../lib/s3';
import { getNextSequence } from '../models/Counter';
import { notifyProjectMediaChanged } from '../lib/sharedFolderSyncNotifier';
import { ProjectModel } from '../models/Project';
import {
  ProjectMediaModel,
  type ProjectMediaDoc,
} from '../models/ProjectMedia';
import { ProjectMediaBinaryModel } from '../models/ProjectMediaBinary';
import type { MediaFileCategory, ProjectMediaItem } from '../types/app';
import {
  collectSubtreeIds,
  isDescendantOrSelfFolder,
  MAX_PROJECT_MEDIA_BYTES,
} from '../utils/projectMedia';

function sanitizeDbError(context: string, error: unknown): Error {
  if (error instanceof DatabaseConfigError) return error;
  console.error(`Database error in ${context}:`, error);
  return new Error('خطا در ارتباط با پایگاه داده. لطفاً دوباره تلاش کنید.', {
    cause: error,
  });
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

export function buildMediaS3Path(builderName: string, projectName: string): string {
  const segment = (name: string) => {
    const clean = name.trim().replace(/[/\\\u0000-\u001f\u007f]/g, '_').slice(0, 100);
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

async function assertProjectOwned(userId: number, projectId: number) {
  return ProjectModel.findOne({ id: projectId, userId }).lean();
}

async function validateParentFolder(
  projectId: number,
  parentFolderId: number | null
): Promise<boolean> {
  if (parentFolderId === null) return true;
  if (!Number.isInteger(parentFolderId) || parentFolderId <= 0) return false;
  const folder = await ProjectMediaModel.findOne({
    id: parentFolderId,
    projectId,
    kind: 'folder',
  })
    .select({ id: 1 })
    .lean();
  return Boolean(folder);
}

export async function listProjectMedia(
  userId: number,
  projectId: number
): Promise<ProjectMediaItem[] | null> {
  try {
    await connectToDatabase();
    const owned = await assertProjectOwned(userId, projectId);
    if (!owned) return null;

    const docs = await ProjectMediaModel.find({ projectId, userId })
      .sort({ id: -1 })
      .lean();
    return docs.map(serializeMedia);
  } catch (error) {
    throw sanitizeDbError('listProjectMedia', error);
  }
}

export async function createProjectFolder(
  userId: number,
  projectId: number,
  input: {
    parentFolderId: number | null;
    name: string;
    description: string;
    dateJalali: string;
    uploadedByName: string;
    actorKey?: string;
  }
): Promise<{ item?: ProjectMediaItem; error?: string } | null> {
  try {
    await connectToDatabase();
    const owned = await assertProjectOwned(userId, projectId);
    if (!owned) return null;

    const parentValid = await validateParentFolder(
      projectId,
      input.parentFolderId
    );
    if (!parentValid) {
      return { error: 'پوشهٔ والد انتخاب‌شده یافت نشد.' };
    }

    const id = await getNextSequence('projectMedia');
    const created = await ProjectMediaModel.create({
      id,
      projectId,
      userId,
      kind: 'folder',
      parentFolderId: input.parentFolderId,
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
      uploadedByName: input.uploadedByName,
    });

    await notifyProjectMediaChanged({
      projectId,
      builderId: userId,
      affectedItemIds: [id],
      affectedParentFolderIds: [input.parentFolderId],
      reason: 'folder_created',
      actorName: input.uploadedByName,
      actorKey: input.actorKey ?? `builder:${userId}`,
    });

    return { item: serializeMedia(created.toObject()) };
  } catch (error) {
    throw sanitizeDbError('createProjectFolder', error);
  }
}

export async function createProjectMediaFile(
  userId: number,
  projectId: number,
  input: {
    parentFolderId: number | null;
    name: string;
    description: string;
    dateJalali: string;
    fileName: string;
    mimeType: string;
    extension: string;
    fileCategory: Exclude<MediaFileCategory, 'folder'>;
    buffer: Buffer;
    builderName: string;
    uploadedByName: string;
    actorKey?: string;
  }
): Promise<{ item?: ProjectMediaItem; error?: string } | null> {
  try {
    await connectToDatabase();
    const owned = await assertProjectOwned(userId, projectId);
    if (!owned) return null;

    const parentValid = await validateParentFolder(
      projectId,
      input.parentFolderId
    );
    if (!parentValid) {
      return { error: 'پوشهٔ مقصد یافت نشد.' };
    }

    if (input.buffer.length === 0 || input.buffer.length > MAX_PROJECT_MEDIA_BYTES) {
      return { error: 'حجم فایل باید بین ۱ بایت تا ۱۲ مگابایت باشد.' };
    }

    const id = await getNextSequence('projectMedia');
    let storage: 's3' | 'db' = 'db';
    let s3Key = '';

    if (isS3Configured()) {
      const uploaded = await uploadBufferToS3({
        fileBuffer: input.buffer,
        s3Path: buildMediaS3Path(input.builderName, owned.name),
        contentType: input.mimeType,
        extension: input.extension,
        filenamePrefix: `m${id}-`,
      });
      storage = 's3';
      s3Key = uploaded.path;
    } else {
      await ProjectMediaBinaryModel.create({
        mediaId: id,
        projectId,
        userId,
        mimeType: input.mimeType,
        sizeBytes: input.buffer.length,
        data: input.buffer,
      });
      storage = 'db';
    }

    try {
      const created = await ProjectMediaModel.create({
        id,
        projectId,
        userId,
        kind: 'file',
        parentFolderId: input.parentFolderId,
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
        uploadedByName: input.uploadedByName,
      });

      await notifyProjectMediaChanged({
        projectId,
        builderId: userId,
        affectedItemIds: [id],
        affectedParentFolderIds: [input.parentFolderId],
        reason: 'file_created',
        actorName: input.uploadedByName,
        actorKey: input.actorKey ?? `builder:${userId}`,
      });

      return { item: serializeMedia(created.toObject()) };
    } catch (createErr) {
      if (storage === 's3' && s3Key) {
        await removeManyFilesFromS3([s3Key]).catch(() => {});
      } else {
        await ProjectMediaBinaryModel.deleteOne({ mediaId: id }).catch(() => {});
      }
      throw createErr;
    }
  } catch (error) {
    throw sanitizeDbError('createProjectMediaFile', error);
  }
}

export async function updateProjectMediaItem(
  userId: number,
  projectId: number,
  mediaId: number,
  input: {
    name?: string;
    description?: string;
    dateJalali?: string;
    parentFolderId?: number | null;
    textContent?: string;
    builderName?: string;
    actorName?: string;
    actorKey?: string;
  }
): Promise<{ item?: ProjectMediaItem; error?: string } | null> {
  try {
    await connectToDatabase();
    const owned = await assertProjectOwned(userId, projectId);
    if (!owned) return null;

    const existing = await ProjectMediaModel.findOne({
      id: mediaId,
      projectId,
      userId,
    }).lean();
    if (!existing) return null;

    const updates: Record<string, unknown> = {};
    if (input.name !== undefined) updates.name = input.name;
    if (input.description !== undefined) updates.description = input.description;
    if (input.dateJalali !== undefined) updates.dateJalali = input.dateJalali;

    if (input.parentFolderId !== undefined) {
      const parentValid = await validateParentFolder(
        projectId,
        input.parentFolderId
      );
      if (!parentValid) {
        return { error: 'پوشهٔ مقصد معتبر نیست.' };
      }

      if (existing.kind === 'folder') {
        const allItems = await ProjectMediaModel.find({ projectId, userId }).lean();
        const serialized = allItems.map(serializeMedia);
        if (
          isDescendantOrSelfFolder(serialized, input.parentFolderId, existing.id)
        ) {
          return { error: 'نمی‌توانید یک پوشه را به داخل خودش یا زیرپوشه‌هایش منتقل کنید.' };
        }
      }
      updates.parentFolderId = input.parentFolderId;
    }

    if (input.textContent !== undefined) {
      if (existing.kind !== 'file' || existing.extension !== 'txt') {
        return { error: 'ویرایش محتوای متنی فقط برای فایل‌های با فرمت TXT مجاز است.' };
      }
      const nextBuffer = Buffer.from(input.textContent, 'utf-8');
      if (nextBuffer.length > MAX_PROJECT_MEDIA_BYTES) {
        return { error: 'حجم متن نباید بیشتر از ۱۲ مگابایت باشد.' };
      }
      if (existing.storage === 's3' && isS3Configured()) {
        const uploaded = await uploadBufferToS3({
          fileBuffer: nextBuffer,
          s3Path: buildMediaS3Path(input.builderName || 'builder', owned.name),
          contentType: 'text/plain',
          extension: 'txt',
          filenamePrefix: `m${existing.id}-`,
        });
        const oldS3Key = existing.s3Key;
        updates.s3Key = uploaded.path;
        updates.sizeBytes = nextBuffer.length;
        if (oldS3Key) {
          await removeManyFilesFromS3([oldS3Key]).catch(() => {});
        }
      } else {
        await ProjectMediaBinaryModel.findOneAndUpdate(
          { mediaId: existing.id, projectId },
          {
            $set: {
              mediaId: existing.id,
              projectId,
              userId,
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
      { id: mediaId, projectId, userId },
      { $set: updates },
      { returnDocument: 'after' }
    ).lean();

    if (updated) {
      await notifyProjectMediaChanged({
        projectId,
        builderId: userId,
        affectedItemIds: [mediaId],
        affectedParentFolderIds: [
          existing.parentFolderId ?? null,
          updated.parentFolderId ?? null,
        ],
        renamedFolder:
          existing.kind === 'folder' &&
          typeof updates.name === 'string' &&
          updates.name !== existing.name
            ? { id: existing.id, name: updates.name }
            : null,
        reason: 'item_updated',
        actorName: input.actorName || input.builderName || 'کاربر',
        actorKey: input.actorKey ?? `builder:${userId}`,
      });
    }

    return updated ? { item: serializeMedia(updated) } : null;
  } catch (error) {
    throw sanitizeDbError('updateProjectMediaItem', error);
  }
}

export async function deleteProjectMediaItems(
  userId: number,
  projectId: number,
  targetIds: number[],
  actor?: { actorName?: string; actorKey?: string }
): Promise<{ deletedIds: number[] } | null> {
  try {
    await connectToDatabase();
    const owned = await assertProjectOwned(userId, projectId);
    if (!owned) return null;

    const allDocs = await ProjectMediaModel.find({ projectId, userId }).lean();
    const serialized = allDocs.map(serializeMedia);
    const existingSet = new Set(serialized.map((i) => i.id));
    const validRoots = targetIds.filter((id) => existingSet.has(id));
    if (validRoots.length === 0) {
      return { deletedIds: [] };
    }

    const subtreeIds = collectSubtreeIds(serialized, validRoots);
    const docsToDelete = allDocs.filter((d) => subtreeIds.includes(d.id));
    const s3Keys = docsToDelete
      .filter((d) => d.kind === 'file' && d.storage === 's3' && d.s3Key)
      .map((d) => d.s3Key);

    await Promise.all([
      ProjectMediaModel.deleteMany({
        projectId,
        userId,
        id: { $in: subtreeIds },
      }),
      ProjectMediaBinaryModel.deleteMany({
        projectId,
        userId,
        mediaId: { $in: subtreeIds },
      }),
    ]);

    if (s3Keys.length > 0 && isS3Configured()) {
      await removeManyFilesFromS3(s3Keys).catch((err) => {
        console.error('Failed to delete project media from S3:', err);
      });
    }

    if (subtreeIds.length > 0) {
      await notifyProjectMediaChanged({
        projectId,
        builderId: userId,
        deletedIds: subtreeIds,
        reason: 'items_deleted',
        actorName: actor?.actorName || 'کاربر',
        actorKey: actor?.actorKey ?? `builder:${userId}`,
      });
    }

    return { deletedIds: subtreeIds };
  } catch (error) {
    throw sanitizeDbError('deleteProjectMediaItems', error);
  }
}

export async function getProjectMediaFileContent(
  userId: number,
  projectId: number,
  mediaId: number
): Promise<{ item: ProjectMediaItem; buffer: Buffer } | null> {
  try {
    await connectToDatabase();
    const owned = await assertProjectOwned(userId, projectId);
    if (!owned) return null;

    const doc = await ProjectMediaModel.findOne({
      id: mediaId,
      projectId,
      userId,
      kind: 'file',
    }).lean();
    if (!doc) return null;

    let buffer: Buffer | null = null;
    if (doc.storage === 's3' && doc.s3Key && isS3Configured()) {
      buffer = await getObjectBufferFromS3(doc.s3Key);
    } else if (doc.storage === 'db') {
      const bin = await ProjectMediaBinaryModel.findOne({
        mediaId: doc.id,
        projectId,
        userId,
      }).lean();
      buffer = extractBuffer(bin?.data);
    }

    if (!buffer) return null;
    return { item: serializeMedia(doc), buffer };
  } catch (error) {
    throw sanitizeDbError('getProjectMediaFileContent', error);
  }
}

export async function deleteAllMediaForProject(projectId: number): Promise<void> {
  try {
    await connectToDatabase();
    const docs = await ProjectMediaModel.find({ projectId })
      .select({ storage: 1, s3Key: 1, kind: 1 })
      .lean();
    const s3Keys = docs
      .filter((d) => d.kind === 'file' && d.storage === 's3' && d.s3Key)
      .map((d) => d.s3Key);

    await Promise.all([
      ProjectMediaModel.deleteMany({ projectId }),
      ProjectMediaBinaryModel.deleteMany({ projectId }),
    ]);

    if (s3Keys.length > 0 && isS3Configured()) {
      await removeManyFilesFromS3(s3Keys).catch((err) => {
        console.error('Failed to remove project media S3 files:', err);
      });
    }
  } catch (error) {
    console.error('Failed to cleanup project media:', error);
  }
}

export async function deleteAllMediaForBuilder(userId: number): Promise<void> {
  try {
    await connectToDatabase();
    const docs = await ProjectMediaModel.find({ userId })
      .select({ storage: 1, s3Key: 1, kind: 1 })
      .lean();
    const s3Keys = docs
      .filter((d) => d.kind === 'file' && d.storage === 's3' && d.s3Key)
      .map((d) => d.s3Key);

    await Promise.all([
      ProjectMediaModel.deleteMany({ userId }),
      ProjectMediaBinaryModel.deleteMany({ userId }),
    ]);

    if (s3Keys.length > 0 && isS3Configured()) {
      await removeManyFilesFromS3(s3Keys).catch((err) => {
        console.error('Failed to remove builder media S3 files:', err);
      });
    }
  } catch (error) {
    console.error('Failed to cleanup builder media:', error);
  }
}
