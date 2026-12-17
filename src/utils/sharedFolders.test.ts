import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ALL_BUILDER_SECTIONS,
  ASSIGNABLE_SECTION_IDS,
  sanitizeAllowedSections,
} from './rbac';
import {
  buildActorKey,
  collectSharedSubtreeItems,
  filterSharedFolders,
  getActorSharePermission,
  isInsideShareSubtree,
  normalizeShareRecipientInputs,
} from './sharedFolders';
import type { ProjectMediaItem, SharedFolderSummary } from '../types/app';

function makeNode(
  id: number,
  kind: 'folder' | 'file',
  parentFolderId: number | null
): Pick<ProjectMediaItem, 'id' | 'kind' | 'parentFolderId'> {
  return { id, kind, parentFolderId };
}

test('isInsideShareSubtree strictly confines access to shared folder subtree', () => {
  const tree = [
    makeNode(1, 'folder', null), // Outside root folder
    makeNode(2, 'file', 1), // Sibling file outside share
    makeNode(10, 'folder', null), // Shared root folder
    makeNode(11, 'folder', 10), // Direct child folder
    makeNode(12, 'file', 11), // Nested grandchild file
    makeNode(13, 'file', 10), // Direct child file
  ];

  // allowRoot = true allows targeting root itself as parentFolderId
  assert.equal(
    isInsideShareSubtree(tree, 10, 10, { allowRoot: true }),
    true
  );
  // allowRoot = false rejects modifying/deleting the shared root folder itself
  assert.equal(
    isInsideShareSubtree(tree, 10, 10, { allowRoot: false }),
    false
  );

  // Strict descendants allowed under both modes
  assert.equal(
    isInsideShareSubtree(tree, 11, 10, { allowRoot: false }),
    true
  );
  assert.equal(
    isInsideShareSubtree(tree, 12, 10, { allowRoot: false }),
    true
  );
  assert.equal(
    isInsideShareSubtree(tree, 13, 10, { allowRoot: true }),
    true
  );

  // Outside items & null & unknown IDs rejected
  assert.equal(isInsideShareSubtree(tree, 1, 10, { allowRoot: true }), false);
  assert.equal(isInsideShareSubtree(tree, 2, 10, { allowRoot: true }), false);
  assert.equal(isInsideShareSubtree(tree, null, 10, { allowRoot: true }), false);
  assert.equal(isInsideShareSubtree(tree, 999, 10, { allowRoot: true }), false);
});

test('isInsideShareSubtree terminates safely on cyclic parent references', () => {
  const cyclic = [
    makeNode(50, 'folder', 51),
    makeNode(51, 'folder', 50),
    makeNode(10, 'folder', null),
  ];
  assert.equal(isInsideShareSubtree(cyclic, 50, 10, { allowRoot: true }), false);
});

test('collectSharedSubtreeItems excludes root and unrelated branches', () => {
  const tree = [
    makeNode(1, 'folder', null),
    makeNode(2, 'file', 1),
    makeNode(10, 'folder', null), // Shared root
    makeNode(11, 'folder', 10),
    makeNode(12, 'file', 11),
    makeNode(13, 'file', 10),
    makeNode(20, 'file', null),
  ];

  const inside = collectSharedSubtreeItems(tree, 10).map((i) => i.id);
  assert.deepEqual(inside.sort((a, b) => a - b), [11, 12, 13]);
});

test('getActorSharePermission resolves owner, recipient, and unauthorized actors', () => {
  const share = {
    ownerBuilderId: 100,
    createdByActorType: 'team_user',
    createdByActorId: 7,
    shares: [
      { actorType: 'team_user', actorId: 8, permission: 'edit' as const },
      { actorType: 'builder_admin', actorId: 200, permission: 'view' as const },
    ],
  };

  // Workspace admin of same workspace is owner
  assert.equal(
    getActorSharePermission(share, {
      actorType: 'builder_admin',
      actorId: 100,
      dbUserId: 100,
      isWorkspaceAdmin: true,
    }),
    'owner'
  );

  // Creator team_user is owner
  assert.equal(
    getActorSharePermission(share, {
      actorType: 'team_user',
      actorId: 7,
      dbUserId: 100,
      isWorkspaceAdmin: false,
    }),
    'owner'
  );

  // Edit recipient
  assert.equal(
    getActorSharePermission(share, {
      actorType: 'team_user',
      actorId: 8,
      dbUserId: 100,
      isWorkspaceAdmin: false,
    }),
    'edit'
  );

  // External builder view recipient
  assert.equal(
    getActorSharePermission(share, {
      actorType: 'builder_admin',
      actorId: 200,
      dbUserId: 200,
      isWorkspaceAdmin: true,
    }),
    'view'
  );

  // Unrelated builder admin is rejected
  assert.equal(
    getActorSharePermission(share, {
      actorType: 'builder_admin',
      actorId: 300,
      dbUserId: 300,
      isWorkspaceAdmin: true,
    }),
    null
  );
});

test('normalizeShareRecipientInputs deduplicates, removes self, and validates permissions', () => {
  const normalized = normalizeShareRecipientInputs(
    [
      { actorType: 'builder_admin', actorId: 5, permission: 'edit' }, // self -> skipped
      { actorType: 'team_user', actorId: 9, permission: 'view' },
      { actorType: 'team_user', actorId: 9, permission: 'edit' }, // duplicate -> skipped
      { actorType: 'team_user', actorId: 12, permission: 'invalid' }, // defaults to 'edit'
      { actorType: 'unknown', actorId: 15, permission: 'edit' }, // invalid type -> skipped
      { actorType: 'builder_admin', actorId: -2, permission: 'edit' }, // invalid id -> skipped
    ],
    { actorType: 'builder_admin', actorId: 5 }
  );

  assert.deepEqual(normalized, [
    { actorType: 'team_user', actorId: 9, permission: 'view' },
    { actorType: 'team_user', actorId: 12, permission: 'edit' },
  ]);
});

test('filterSharedFolders splits mine vs with_me and matches Persian/username search', () => {
  const sample: SharedFolderSummary[] = [
    {
      id: 1,
      ownerBuilderId: 10,
      sourceProjectId: 1,
      sourceProjectName: 'برج نگین',
      sourceFolderId: 55,
      title: 'نقشه‌های سازه',
      description: '',
      dateJalali: '1404/01/15',
      createdByActorType: 'builder_admin',
      createdByActorId: 10,
      createdByName: 'علی رضایی',
      createdByUsername: 'ali',
      shares: [
        {
          actorType: 'team_user',
          actorId: 2,
          builderId: 10,
          displayName: 'مهندس سارا',
          username: 'sara_eng',
          permission: 'edit',
          addedAt: '2026-01-01T00:00:00Z',
        },
      ],
      syncVersion: 1,
      itemCount: 4,
      totalBytes: 1024,
      isOwner: true,
      myPermission: 'owner',
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    },
    {
      id: 2,
      ownerBuilderId: 20,
      sourceProjectId: 2,
      sourceProjectName: 'پروژه آسمان',
      sourceFolderId: 90,
      title: 'قراردادهای پیمانکار',
      description: '',
      dateJalali: '1404/01/16',
      createdByActorType: 'builder_admin',
      createdByActorId: 20,
      createdByName: 'حسین کریمی',
      createdByUsername: 'hossein',
      shares: [],
      syncVersion: 1,
      itemCount: 2,
      totalBytes: 2048,
      isOwner: false,
      myPermission: 'view',
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    },
  ];

  assert.equal(filterSharedFolders(sample, 'mine', '').length, 1);
  assert.equal(filterSharedFolders(sample, 'with_me', '').length, 1);
  assert.equal(filterSharedFolders(sample, 'mine', 'sara_eng')[0]?.id, 1);
  assert.equal(filterSharedFolders(sample, 'with_me', 'آسمان')[0]?.id, 2);
  assert.equal(filterSharedFolders(sample, 'with_me', 'برج نگین').length, 0);
  assert.equal(buildActorKey('team_user', 2), 'team_user:2');
});

test('shared_folders section is registered in RBAC assignable and builder sections', () => {
  assert.ok(ALL_BUILDER_SECTIONS.includes('shared_folders'));
  assert.ok(ASSIGNABLE_SECTION_IDS.includes('shared_folders'));
  assert.deepEqual(sanitizeAllowedSections(['media', 'shared_folders']), [
    'media',
    'shared_folders',
  ]);
});
