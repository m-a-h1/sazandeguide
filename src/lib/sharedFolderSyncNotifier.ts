import { publishSharedFolderEvent } from './sharedFolderRealtime';
import { ProjectMediaModel } from '../models/ProjectMedia';
import { SharedFolderModel } from '../models/SharedFolder';
import {
  buildActorKey,
  isInsideShareSubtree,
} from '../utils/sharedFolders';

export async function notifyProjectMediaChanged(params: {
  projectId: number;
  builderId: number;
  affectedItemIds?: number[];
  affectedParentFolderIds?: Array<number | null>;
  deletedIds?: number[];
  renamedFolder?: { id: number; name: string } | null;
  reason: string;
  actorName: string;
  actorKey: string;
}): Promise<void> {
  const nowIso = new Date().toISOString();

  publishSharedFolderEvent({
    type: 'project_media:sync',
    projectId: params.projectId,
    builderId: params.builderId,
    reason: params.reason,
    actorName: params.actorName,
    actorKey: params.actorKey,
    timestamp: nowIso,
  });

  try {
    const activeShares = await SharedFolderModel.find({
      sourceProjectId: params.projectId,
      isActive: true,
    }).lean();

    if (activeShares.length === 0) return;

    const deletedSet = new Set(params.deletedIds ?? []);
    const projectItems = await ProjectMediaModel.find(
      { projectId: params.projectId },
      { id: 1, kind: 1, parentFolderId: 1 }
    ).lean();

    for (const share of activeShares) {
      const recipientKeys = share.shares.map((s) =>
        buildActorKey(s.actorType, s.actorId)
      );

      if (deletedSet.has(share.sourceFolderId)) {
        await SharedFolderModel.updateOne(
          { id: share.id },
          { $set: { isActive: false }, $inc: { syncVersion: 1 } }
        );
        publishSharedFolderEvent({
          type: 'shared_folder:sync',
          shareId: share.id,
          sourceProjectId: params.projectId,
          sourceFolderId: share.sourceFolderId,
          syncVersion: (share.syncVersion ?? 1) + 1,
          reason: 'source_deleted',
          actorName: params.actorName,
          actorKey: params.actorKey,
          timestamp: nowIso,
        });
        publishSharedFolderEvent({
          type: 'shared_list:updated',
          shareId: share.id,
          sourceProjectId: params.projectId,
          sourceFolderId: share.sourceFolderId,
          ownerBuilderId: share.ownerBuilderId,
          recipientKeys,
          reason: 'source_deleted',
          timestamp: nowIso,
        });
        continue;
      }

      const rootWasRenamed =
        params.renamedFolder && params.renamedFolder.id === share.sourceFolderId;

      const touchesSubtree =
        Boolean(rootWasRenamed) ||
        (params.affectedItemIds ?? []).some((id) =>
          isInsideShareSubtree(projectItems, id, share.sourceFolderId, {
            allowRoot: true,
          })
        ) ||
        (params.affectedParentFolderIds ?? []).some(
          (pid) =>
            pid !== null &&
            isInsideShareSubtree(projectItems, pid, share.sourceFolderId, {
              allowRoot: true,
            })
        ) ||
        (params.deletedIds ?? []).length > 0;

      if (!touchesSubtree) continue;

      const updated = await SharedFolderModel.findOneAndUpdate(
        { id: share.id },
        {
          ...(rootWasRenamed && params.renamedFolder
            ? { $set: { title: params.renamedFolder.name } }
            : {}),
          $inc: { syncVersion: 1 },
        },
        { returnDocument: 'after' }
      ).lean();

      publishSharedFolderEvent({
        type: 'shared_folder:sync',
        shareId: share.id,
        sourceProjectId: params.projectId,
        sourceFolderId: share.sourceFolderId,
        syncVersion: updated?.syncVersion ?? (share.syncVersion ?? 1) + 1,
        reason: params.reason,
        actorName: params.actorName,
        actorKey: params.actorKey,
        timestamp: nowIso,
      });

      if (rootWasRenamed) {
        publishSharedFolderEvent({
          type: 'shared_list:updated',
          shareId: share.id,
          sourceProjectId: params.projectId,
          sourceFolderId: share.sourceFolderId,
          ownerBuilderId: share.ownerBuilderId,
          recipientKeys,
          reason: 'renamed',
          timestamp: nowIso,
        });
      }
    }
  } catch (err) {
    console.error('Failed to broadcast shared folder live sync:', err);
  }
}
