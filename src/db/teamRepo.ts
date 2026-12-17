import { connectToDatabase, DatabaseConfigError } from '../lib/mongodb';
import { hashPassword, verifyPassword } from '../lib/password';
import type { SessionUser } from '../lib/session';
import { BuilderModel } from '../models/Builder';
import { getNextSequence } from '../models/Counter';
import { TeamRoleModel, type TeamRoleDoc } from '../models/TeamRole';
import { TeamUserModel, type TeamUserDoc } from '../models/TeamUser';
import type { ActorType, AppSection, TeamRole, TeamUser } from '../types/app';
import {
  ALL_BUILDER_SECTIONS,
  normalizeAccountUsername,
  resolveEffectiveSections,
  sanitizeAllowedSections,
  validateRoleInput,
  validateTeamUserInput,
} from '../utils/rbac';

export class TeamValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TeamValidationError';
  }
}

export class TeamConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TeamConflictError';
  }
}

export class TeamNotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TeamNotFoundError';
  }
}

function getSuperAdminUsernameLower(): string {
  return (process.env.SUPERADMIN_USERNAME?.trim() || '').toLowerCase();
}

function serializeTeamRole(doc: TeamRoleDoc, userCount = 0): TeamRole {
  return {
    id: doc.id,
    builderId: doc.builderId,
    name: doc.name,
    description: doc.description ?? '',
    allowedSections: sanitizeAllowedSections(doc.allowedSections, {
      allowAdminSections: false,
    }),
    userCount,
    createdAt: doc.createdAt ? new Date(doc.createdAt).toISOString() : undefined,
    updatedAt: doc.updatedAt ? new Date(doc.updatedAt).toISOString() : undefined,
  };
}

function serializeTeamUser(
  doc: Omit<TeamUserDoc, 'passwordHash'>,
  roleMap: Map<number, TeamRoleDoc>
): TeamUser {
  const linkedRole =
    doc.roleId !== null && doc.roleId !== undefined
      ? roleMap.get(doc.roleId) ?? null
      : null;

  const customSections = sanitizeAllowedSections(doc.customSections, {
    allowAdminSections: false,
  });

  const effectiveSections = resolveEffectiveSections({
    isWorkspaceAdmin: false,
    useRolePermissions: Boolean(doc.useRolePermissions) && Boolean(linkedRole),
    roleSections: linkedRole?.allowedSections ?? null,
    customSections,
  });

  return {
    id: doc.id,
    builderId: doc.builderId,
    displayName: doc.displayName,
    username: doc.username,
    roleId: linkedRole ? linkedRole.id : doc.roleId ?? null,
    roleName: linkedRole ? linkedRole.name : doc.roleName ?? '',
    useRolePermissions: Boolean(doc.useRolePermissions) && Boolean(linkedRole),
    customSections,
    effectiveSections,
    isActive: doc.isActive !== false,
    createdAt: doc.createdAt ? new Date(doc.createdAt).toISOString() : undefined,
    updatedAt: doc.updatedAt ? new Date(doc.updatedAt).toISOString() : undefined,
  };
}

async function assertUsernameGloballyAvailable(
  cleanUsername: string,
  excludeTeamUserId?: number
): Promise<void> {
  const superAdminUsername = getSuperAdminUsernameLower();
  if (superAdminUsername && cleanUsername === superAdminUsername) {
    throw new TeamConflictError('این نام کاربری قابل استفاده نیست.');
  }

  const [builderConflict, teamUserConflict] = await Promise.all([
    BuilderModel.findOne({ username: cleanUsername }, { id: 1 }).lean(),
    TeamUserModel.findOne(
      excludeTeamUserId
        ? { username: cleanUsername, id: { $ne: excludeTeamUserId } }
        : { username: cleanUsername },
      { id: 1 }
    ).lean(),
  ]);

  if (builderConflict || teamUserConflict) {
    throw new TeamConflictError(
      'این نام کاربری قبلاً برای کاربر دیگری در سامانه ثبت شده است.'
    );
  }
}

export async function listTeamData(builderId: number): Promise<{
  roles: TeamRole[];
  users: TeamUser[];
}> {
  await connectToDatabase();

  const [roleDocs, userDocs] = await Promise.all([
    TeamRoleModel.find({ builderId }).sort({ id: -1 }).lean(),
    TeamUserModel.find({ builderId }, { passwordHash: 0 })
      .sort({ id: -1 })
      .lean(),
  ]);

  const roleMap = new Map<number, TeamRoleDoc>(roleDocs.map((r) => [r.id, r]));
  const userCounts = new Map<number, number>();
  for (const user of userDocs) {
    if (typeof user.roleId === 'number') {
      userCounts.set(user.roleId, (userCounts.get(user.roleId) ?? 0) + 1);
    }
  }

  return {
    roles: roleDocs.map((r) => serializeTeamRole(r, userCounts.get(r.id) ?? 0)),
    users: userDocs.map((u) => serializeTeamUser(u, roleMap)),
  };
}

export async function createTeamRole(
  builderId: number,
  rawInput: Record<string, unknown>
): Promise<TeamRole> {
  const validated = validateRoleInput(rawInput);
  if (!validated.valid || !validated.data) {
    throw new TeamValidationError(
      validated.error ?? 'اطلاعات نقش شغلی معتبر نیست.'
    );
  }

  await connectToDatabase();

  const existingRoles = await TeamRoleModel.find(
    { builderId },
    { id: 1, name: 1 }
  ).lean();
  const normalizedName = validated.data.name.toLowerCase();
  if (existingRoles.some((r) => r.name.trim().toLowerCase() === normalizedName)) {
    throw new TeamConflictError('نقشی با این نام از قبل ثبت شده است.');
  }

  const id = await getNextSequence('teamRoles');
  const created = await TeamRoleModel.create({
    id,
    builderId,
    name: validated.data.name,
    description: validated.data.description,
    allowedSections: validated.data.allowedSections,
  });

  return serializeTeamRole(created.toObject(), 0);
}

export async function updateTeamRole(
  builderId: number,
  roleId: number,
  rawInput: Record<string, unknown>
): Promise<TeamRole> {
  const validated = validateRoleInput(rawInput);
  if (!validated.valid || !validated.data) {
    throw new TeamValidationError(
      validated.error ?? 'اطلاعات نقش شغلی معتبر نیست.'
    );
  }

  await connectToDatabase();

  const existing = await TeamRoleModel.findOne({ id: roleId, builderId }).lean();
  if (!existing) {
    throw new TeamNotFoundError('نقش شغلی مورد نظر یافت نشد.');
  }

  const otherRoles = await TeamRoleModel.find(
    { builderId, id: { $ne: roleId } },
    { id: 1, name: 1 }
  ).lean();
  const normalizedName = validated.data.name.toLowerCase();
  if (otherRoles.some((r) => r.name.trim().toLowerCase() === normalizedName)) {
    throw new TeamConflictError('نقش دیگری با این نام از قبل ثبت شده است.');
  }

  const updated = await TeamRoleModel.findOneAndUpdate(
    { id: roleId, builderId },
    {
      $set: {
        name: validated.data.name,
        description: validated.data.description,
        allowedSections: validated.data.allowedSections,
      },
    },
    { returnDocument: 'after' }
  ).lean();

  if (!updated) {
    throw new TeamNotFoundError('نقش شغلی مورد نظر یافت نشد.');
  }

  await TeamUserModel.updateMany(
    { builderId, roleId },
    { $set: { roleName: validated.data.name } }
  );

  const userCount = await TeamUserModel.countDocuments({ builderId, roleId });
  return serializeTeamRole(updated, userCount);
}

export async function deleteTeamRole(
  builderId: number,
  roleId: number
): Promise<void> {
  await connectToDatabase();

  const deleted = await TeamRoleModel.deleteOne({ id: roleId, builderId });
  if (deleted.deletedCount === 0) {
    throw new TeamNotFoundError('نقش شغلی مورد نظر یافت نشد.');
  }

  await Promise.all([
    TeamUserModel.updateMany(
      { builderId, roleId, useRolePermissions: true },
      {
        $set: {
          roleId: null,
          roleName: '',
          useRolePermissions: false,
          customSections: [],
        },
      }
    ),
    TeamUserModel.updateMany(
      { builderId, roleId, useRolePermissions: false },
      { $set: { roleId: null, roleName: '' } }
    ),
  ]);
}

export async function createTeamUser(
  builderId: number,
  rawInput: Record<string, unknown>
): Promise<TeamUser> {
  const validated = validateTeamUserInput(rawInput, { isEdit: false });
  if (!validated.valid || !validated.data || !validated.data.password) {
    throw new TeamValidationError(
      validated.error ?? 'اطلاعات کاربر معتبر نیست.'
    );
  }

  await connectToDatabase();

  await assertUsernameGloballyAvailable(validated.data.username);

  let resolvedRole: TeamRoleDoc | null = null;
  if (validated.data.roleId !== null) {
    resolvedRole = await TeamRoleModel.findOne({
      id: validated.data.roleId,
      builderId,
    }).lean();
    if (!resolvedRole) {
      throw new TeamValidationError('نقش شغلی انتخاب‌شده معتبر نیست.');
    }
  }

  const id = await getNextSequence('teamUsers');
  const passwordHash = await hashPassword(validated.data.password);

  try {
    const created = await TeamUserModel.create({
      id,
      builderId,
      displayName: validated.data.displayName,
      username: validated.data.username,
      passwordHash,
      roleId: resolvedRole ? resolvedRole.id : null,
      roleName: resolvedRole ? resolvedRole.name : validated.data.roleName,
      useRolePermissions:
        Boolean(resolvedRole) && validated.data.useRolePermissions,
      customSections: validated.data.customSections,
      isActive: validated.data.isActive,
    });

    const roleMap = new Map<number, TeamRoleDoc>();
    if (resolvedRole) {
      roleMap.set(resolvedRole.id, resolvedRole);
    }
    return serializeTeamUser(created.toObject(), roleMap);
  } catch (err: unknown) {
    if (
      err &&
      typeof err === 'object' &&
      'code' in err &&
      (err as { code?: number }).code === 11000
    ) {
      throw new TeamConflictError(
        'این نام کاربری قبلاً برای کاربر دیگری در سامانه ثبت شده است.'
      );
    }
    throw err;
  }
}

export async function updateTeamUser(
  builderId: number,
  teamUserId: number,
  rawInput: Record<string, unknown>
): Promise<TeamUser> {
  const validated = validateTeamUserInput(rawInput, { isEdit: true });
  if (!validated.valid || !validated.data) {
    throw new TeamValidationError(
      validated.error ?? 'اطلاعات کاربر معتبر نیست.'
    );
  }

  await connectToDatabase();

  const existing = await TeamUserModel.findOne({
    id: teamUserId,
    builderId,
  }).lean();
  if (!existing) {
    throw new TeamNotFoundError('کاربر مورد نظر یافت نشد.');
  }

  await assertUsernameGloballyAvailable(validated.data.username, teamUserId);

  let resolvedRole: TeamRoleDoc | null = null;
  if (validated.data.roleId !== null) {
    resolvedRole = await TeamRoleModel.findOne({
      id: validated.data.roleId,
      builderId,
    }).lean();
    if (!resolvedRole) {
      throw new TeamValidationError('نقش شغلی انتخاب‌شده معتبر نیست.');
    }
  }

  const setFields: Record<string, unknown> = {
    displayName: validated.data.displayName,
    username: validated.data.username,
    roleId: resolvedRole ? resolvedRole.id : null,
    roleName: resolvedRole ? resolvedRole.name : validated.data.roleName,
    useRolePermissions:
      Boolean(resolvedRole) && validated.data.useRolePermissions,
    customSections: validated.data.customSections,
    isActive: validated.data.isActive,
  };

  if (validated.data.password) {
    setFields.passwordHash = await hashPassword(validated.data.password);
  }

  try {
    const updated = await TeamUserModel.findOneAndUpdate(
      { id: teamUserId, builderId },
      { $set: setFields },
      { returnDocument: 'after', projection: { passwordHash: 0 } }
    ).lean();

    if (!updated) {
      throw new TeamNotFoundError('کاربر مورد نظر یافت نشد.');
    }

    const roleMap = new Map<number, TeamRoleDoc>();
    if (resolvedRole) {
      roleMap.set(resolvedRole.id, resolvedRole);
    }
    return serializeTeamUser(updated, roleMap);
  } catch (err: unknown) {
    if (
      err &&
      typeof err === 'object' &&
      'code' in err &&
      (err as { code?: number }).code === 11000
    ) {
      throw new TeamConflictError(
        'این نام کاربری قبلاً برای کاربر دیگری در سامانه ثبت شده است.'
      );
    }
    throw err;
  }
}

export async function deleteTeamUser(
  builderId: number,
  teamUserId: number
): Promise<void> {
  await connectToDatabase();

  const deleted = await TeamUserModel.deleteOne({ id: teamUserId, builderId });
  if (deleted.deletedCount === 0) {
    throw new TeamNotFoundError('کاربر مورد نظر یافت نشد.');
  }
  await import('./sharedFoldersRepo').then((m) =>
    m.cleanupSharedFoldersForTeamUser(teamUserId)
  );
}

export async function authenticateTeamUser(
  rawUsername: string,
  password: string
): Promise<{
  user: TeamUser | null;
  effectiveSections: AppSection[];
  jobTitle: string;
  reason: 'invalid' | 'disabled' | 'parent_disabled' | null;
}> {
  try {
    await connectToDatabase();
  } catch (err) {
    if (err instanceof DatabaseConfigError) throw err;
    throw new Error('خطا در اتصال به پایگاه داده.', { cause: err });
  }

  const username = normalizeAccountUsername(rawUsername);
  const teamUser = await TeamUserModel.findOne({ username }).lean();
  if (!teamUser) {
    return {
      user: null,
      effectiveSections: [],
      jobTitle: '',
      reason: 'invalid',
    };
  }

  const matches = await verifyPassword(password, teamUser.passwordHash);
  if (!matches) {
    return {
      user: null,
      effectiveSections: [],
      jobTitle: '',
      reason: 'invalid',
    };
  }

  if (teamUser.isActive === false) {
    return {
      user: null,
      effectiveSections: [],
      jobTitle: '',
      reason: 'disabled',
    };
  }

  const parentBuilder = await BuilderModel.findOne(
    { id: teamUser.builderId },
    { id: 1, isActive: 1 }
  ).lean();
  if (!parentBuilder || parentBuilder.isActive === false) {
    return {
      user: null,
      effectiveSections: [],
      jobTitle: '',
      reason: 'parent_disabled',
    };
  }

  const roleMap = new Map<number, TeamRoleDoc>();
  if (typeof teamUser.roleId === 'number') {
    const role = await TeamRoleModel.findOne({
      id: teamUser.roleId,
      builderId: teamUser.builderId,
    }).lean();
    if (role) {
      roleMap.set(role.id, role);
    }
  }

  const serialized = serializeTeamUser(teamUser, roleMap);
  return {
    user: serialized,
    effectiveSections: serialized.effectiveSections,
    jobTitle: serialized.roleName || 'کاربر تیم',
    reason: null,
  };
}

export interface ActiveActorAuthContext {
  role: 'builder';
  actorType: ActorType;
  actorId: number;
  dbUserId: number;
  isWorkspaceAdmin: boolean;
  username: string;
  displayName: string;
  jobTitle: string;
  allowedSections: AppSection[];
}

export async function getActiveActorAuthContext(
  session: SessionUser
): Promise<ActiveActorAuthContext | null> {
  if (session.role !== 'builder') return null;

  await connectToDatabase();

  const builder = await BuilderModel.findOne(
    { id: session.userId, isActive: true },
    { passwordHash: 0 }
  ).lean();
  if (!builder) return null;

  const actorType = session.actorType ?? 'builder_admin';
  if (actorType === 'team_user') {
    const targetActorId = session.actorId ?? 0;
    const teamUser = await TeamUserModel.findOne(
      { id: targetActorId, builderId: builder.id, isActive: true },
      { passwordHash: 0 }
    ).lean();
    if (!teamUser) return null;

    const roleMap = new Map<number, TeamRoleDoc>();
    if (typeof teamUser.roleId === 'number') {
      const role = await TeamRoleModel.findOne({
        id: teamUser.roleId,
        builderId: builder.id,
      }).lean();
      if (role) {
        roleMap.set(role.id, role);
      }
    }

    const serialized = serializeTeamUser(teamUser, roleMap);
    return {
      role: 'builder',
      actorType: 'team_user',
      actorId: serialized.id,
      dbUserId: builder.id,
      isWorkspaceAdmin: false,
      username: serialized.username,
      displayName: serialized.displayName,
      jobTitle: serialized.roleName || 'کاربر تیم',
      allowedSections: serialized.effectiveSections,
    };
  }

  return {
    role: 'builder',
    actorType: 'builder_admin',
    actorId: builder.id,
    dbUserId: builder.id,
    isWorkspaceAdmin: true,
    username: builder.username,
    displayName: builder.displayName,
    jobTitle: 'مدیر مجموعه (ادمین)',
    allowedSections: [...ALL_BUILDER_SECTIONS],
  };
}
