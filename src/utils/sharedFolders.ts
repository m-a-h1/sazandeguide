import type {
  ActorType,
  ProjectMediaItem,
  SharedFolderPermission,
  SharedFolderSummary,
} from '../types/app';
import { normalizeMediaSearchText } from './projectMedia';

export function buildActorKey(
  actorType: ActorType | 'builder_admin' | 'team_user',
  actorId: number
): string {
  return `${actorType}:${actorId}`;
}

export function isValidSharePermission(
  raw: unknown
): raw is SharedFolderPermission {
  return raw === 'edit' || raw === 'view';
}

export interface ShareActorIdentity {
  actorType: ActorType;
  actorId: number;
  dbUserId: number;
  isWorkspaceAdmin: boolean;
}

export function isActorShareOwner(
  share: {
    ownerBuilderId: number;
    createdByActorType: string;
    createdByActorId: number;
  },
  actor: ShareActorIdentity
): boolean {
  if (actor.isWorkspaceAdmin && share.ownerBuilderId === actor.dbUserId) {
    return true;
  }
  return (
    share.createdByActorType === actor.actorType &&
    share.createdByActorId === actor.actorId &&
    share.ownerBuilderId === actor.dbUserId
  );
}

export function getActorSharePermission(
  share: {
    ownerBuilderId: number;
    createdByActorType: string;
    createdByActorId: number;
    shares: Array<{
      actorType: string;
      actorId: number;
      permission: SharedFolderPermission;
    }>;
  },
  actor: ShareActorIdentity
): 'owner' | SharedFolderPermission | null {
  if (isActorShareOwner(share, actor)) {
    return 'owner';
  }
  const match = share.shares.find(
    (r) => r.actorType === actor.actorType && r.actorId === actor.actorId
  );
  if (!match) return null;
  return match.permission === 'view' ? 'view' : 'edit';
}

/**
 * Checks whether a candidate folder/item ID resides strictly within the shared folder's subtree.
 * If allowRoot is true, candidateId === rootSharedFolderId returns true (used when targeting the root as parentFolderId).
 * If allowRoot is false, returns true ONLY for strict descendants (used when deleting/renaming/moving items inside the share).
 */
export function isInsideShareSubtree(
  projectItems: ReadonlyArray<
    Pick<ProjectMediaItem, 'id' | 'kind' | 'parentFolderId'>
  >,
  candidateId: number | null,
  rootSharedFolderId: number,
  options: { allowRoot: boolean } = { allowRoot: true }
): boolean {
  if (candidateId === null) return false;
  if (candidateId === rootSharedFolderId) {
    return options.allowRoot;
  }

  const byId = new Map(projectItems.map((item) => [item.id, item]));
  const start = byId.get(candidateId);
  if (!start) return false;

  const visited = new Set<number>();
  let cursor: number | null = start.parentFolderId;
  while (cursor !== null && !visited.has(cursor)) {
    if (cursor === rootSharedFolderId) return true;
    visited.add(cursor);
    cursor = byId.get(cursor)?.parentFolderId ?? null;
  }

  return false;
}

/**
 * Extracts strictly the items strictly inside `rootSharedFolderId` (excluding the root folder itself
 * and excluding any items outside that subtree).
 */
export function collectSharedSubtreeItems<
  T extends Pick<ProjectMediaItem, 'id' | 'kind' | 'parentFolderId'>
>(projectItems: ReadonlyArray<T>, rootSharedFolderId: number): T[] {
  const byId = new Map(projectItems.map((item) => [item.id, item]));
  const memo = new Map<number, boolean>();

  const isDescendant = (itemId: number): boolean => {
    const cached = memo.get(itemId);
    if (cached !== undefined) return cached;

    const stack: number[] = [];
    const visited = new Set<number>();
    let cur: number | null = itemId;
    let found = false;

    while (cur !== null && !visited.has(cur)) {
      if (memo.has(cur)) {
        found = memo.get(cur)!;
        break;
      }
      visited.add(cur);
      const node = byId.get(cur);
      if (!node) {
        found = false;
        break;
      }
      if (node.id === rootSharedFolderId) {
        // Root itself is excluded from strict descendants
        found = false;
        break;
      }
      stack.push(node.id);
      if (node.parentFolderId === rootSharedFolderId) {
        found = true;
        break;
      }
      cur = node.parentFolderId;
    }

    for (const visitedId of stack) {
      memo.set(visitedId, found);
    }
    return found;
  };

  return projectItems.filter((item) => isDescendant(item.id));
}

export function normalizeShareRecipientInputs(
  rawRecipients: unknown,
  creator: { actorType: string; actorId: number }
): Array<{
  actorType: 'builder_admin' | 'team_user';
  actorId: number;
  permission: SharedFolderPermission;
}> {
  if (!Array.isArray(rawRecipients)) return [];
  const seen = new Set<string>();
  const normalized: Array<{
    actorType: 'builder_admin' | 'team_user';
    actorId: number;
    permission: SharedFolderPermission;
  }> = [];

  for (const raw of rawRecipients) {
    if (!raw || typeof raw !== 'object') continue;
    const rec = raw as Record<string, unknown>;
    const actorType =
      rec.actorType === 'builder_admin' || rec.actorType === 'team_user'
        ? rec.actorType
        : null;
    const actorId = Number(rec.actorId);
    if (!actorType || !Number.isInteger(actorId) || actorId <= 0) continue;

    // Skip self
    if (actorType === creator.actorType && actorId === creator.actorId) {
      continue;
    }

    const key = buildActorKey(actorType, actorId);
    if (seen.has(key)) continue;
    seen.add(key);

    normalized.push({
      actorType,
      actorId,
      permission: isValidSharePermission(rec.permission)
        ? rec.permission
        : 'edit',
    });
  }

  return normalized;
}

export function filterSharedFolders(
  shares: ReadonlyArray<SharedFolderSummary>,
  tab: 'mine' | 'with_me',
  query: string
): SharedFolderSummary[] {
  const q = normalizeMediaSearchText(query);
  return shares.filter((share) => {
    if (tab === 'mine' && !share.isOwner) return false;
    if (tab === 'with_me' && share.isOwner) return false;
    if (!q) return true;
    const hayTitle = normalizeMediaSearchText(share.title);
    const hayProject = normalizeMediaSearchText(share.sourceProjectName);
    const hayOwner = normalizeMediaSearchText(
      `${share.createdByName} ${share.createdByUsername}`
    );
    const hayRecipients = normalizeMediaSearchText(
      share.shares.map((s) => `${s.displayName} ${s.username}`).join(' ')
    );
    return (
      hayTitle.includes(q) ||
      hayProject.includes(q) ||
      hayOwner.includes(q) ||
      hayRecipients.includes(q)
    );
  });
}
