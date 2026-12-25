import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALL_BUILDER_SECTIONS,
  ASSIGNABLE_SECTION_IDS,
  getDefaultLandingSection,
  hasAnySectionAccess,
  isActorAdminOrAccountant,
  resolveEffectiveSections,
  sanitizeAllowedSections,
  validatePasswordChangeInput,
  validateRoleInput,
  validateTeamUserInput,
} from './rbac';

test('sanitizeAllowedSections excludes invalid keys and admin-only sections unless explicitly enabled', () => {
  const subUserSections = sanitizeAllowedSections([
    'treasury',
    'team',
    'admin_reports',
    'reports',
    'dashboard',
    'treasury',
    'unknown_section',
  ]);
  assert.deepEqual(subUserSections, ['dashboard', 'treasury', 'reports']);
  assert.equal(subUserSections.includes('team'), false);
  assert.equal(subUserSections.includes('admin_reports'), false);

  const adminSections = sanitizeAllowedSections(['team', 'admin_reports', 'dashboard'], {
    allowAdminSections: true,
  });
  assert.deepEqual(adminSections, ['dashboard', 'admin_reports', 'team']);
});

test('resolveEffectiveSections grants full access to workspace admin and enforces role or custom permissions for team users', () => {
  const adminResult = resolveEffectiveSections({
    isWorkspaceAdmin: true,
    useRolePermissions: false,
    customSections: ['detailed'],
  });
  assert.deepEqual(adminResult, ALL_BUILDER_SECTIONS);
  assert.equal(adminResult.includes('team'), true);

  const roleBased = resolveEffectiveSections({
    isWorkspaceAdmin: false,
    useRolePermissions: true,
    roleSections: ['treasury', 'expenses', 'team' as never],
    customSections: ['projects'],
  });
  assert.deepEqual(roleBased, ['expenses', 'treasury']);

  const customBased = resolveEffectiveSections({
    isWorkspaceAdmin: false,
    useRolePermissions: false,
    roleSections: ['treasury'],
    customSections: ['detailed', 'categories'],
  });
  assert.deepEqual(customBased, ['detailed', 'categories']);
});

test('hasAnySectionAccess and getDefaultLandingSection handle partial and empty permissions safely', () => {
  assert.equal(hasAnySectionAccess(['treasury'], ['treasury', 'expenses']), true);
  assert.equal(hasAnySectionAccess(['detailed'], ['treasury']), false);

  assert.equal(
    getDefaultLandingSection(['detailed', 'treasury'], 'dashboard'),
    'detailed'
  );
  assert.equal(
    getDefaultLandingSection(['dashboard', 'treasury'], 'treasury'),
    'treasury'
  );
  assert.equal(getDefaultLandingSection([]), null);
  assert.equal(ASSIGNABLE_SECTION_IDS.includes('team'), false);
  assert.equal(ASSIGNABLE_SECTION_IDS.includes('counterparties'), true);
});

test('validateRoleInput and validateTeamUserInput enforce required fields, password policy, and section selection', () => {
  const badRole = validateRoleInput({ name: 'ح', allowedSections: [] });
  assert.equal(badRole.valid, false);

  const goodRole = validateRoleInput({
    name: 'حسابدار ارشد',
    description: 'مسئول چک‌ها و فاکتورها',
    allowedSections: ['treasury', 'dashboard', 'team'],
  });
  assert.equal(goodRole.valid, true);
  assert.deepEqual(goodRole.data?.allowedSections, ['dashboard', 'treasury']);

  const missingPassOnCreate = validateTeamUserInput(
    {
      displayName: 'رضا محمدی',
      username: 'Reza_M',
      password: '123',
      roleId: 2,
      useRolePermissions: true,
      customSections: [],
    },
    { isEdit: false }
  );
  assert.equal(missingPassOnCreate.valid, false);

  const validCreate = validateTeamUserInput(
    {
      displayName: 'رضا محمدی',
      username: 'Reza_M',
      password: 'password123',
      roleId: 2,
      useRolePermissions: true,
      customSections: [],
    },
    { isEdit: false }
  );
  assert.equal(validCreate.valid, true);
  assert.equal(validCreate.data?.username, 'reza_m');
  assert.equal(validCreate.data?.useRolePermissions, true);

  const validEditWithoutPassword = validateTeamUserInput(
    {
      displayName: 'رضا محمدی',
      username: 'reza_m',
      password: '',
      roleId: null,
      useRolePermissions: false,
      customSections: ['detailed', 'categories'],
      isActive: false,
    },
    { isEdit: true }
  );
  assert.equal(validEditWithoutPassword.valid, true);
  assert.equal(validEditWithoutPassword.data?.password, undefined);
  assert.equal(validEditWithoutPassword.data?.isActive, false);
  assert.deepEqual(validEditWithoutPassword.data?.customSections, [
    'detailed',
    'categories',
  ]);
});

test('validatePasswordChangeInput enforces current password, length, confirmation, and inequality', () => {
  const missingCurrent = validatePasswordChangeInput({
    currentPassword: '',
    newPassword: 'newsecret1',
    confirmPassword: 'newsecret1',
  });
  assert.equal(missingCurrent.valid, false);

  const tooShort = validatePasswordChangeInput({
    currentPassword: 'oldsecret',
    newPassword: '123',
    confirmPassword: '123',
  });
  assert.equal(tooShort.valid, false);

  const mismatch = validatePasswordChangeInput({
    currentPassword: 'oldsecret',
    newPassword: 'newsecret1',
    confirmPassword: 'newsecret2',
  });
  assert.equal(mismatch.valid, false);

  const sameAsOld = validatePasswordChangeInput({
    currentPassword: 'oldsecret',
    newPassword: 'oldsecret',
    confirmPassword: 'oldsecret',
  });
  assert.equal(sameAsOld.valid, false);

  const valid = validatePasswordChangeInput({
    currentPassword: 'oldsecret',
    newPassword: 'newsecret1',
    confirmPassword: 'newsecret1',
  });
  assert.equal(valid.valid, true);
  assert.deepEqual(valid.data, {
    currentPassword: 'oldsecret',
    newPassword: 'newsecret1',
  });
});

test('isActorAdminOrAccountant allows only builder admins and accountant/treasury roles', () => {
  assert.equal(isActorAdminOrAccountant({ actorType: 'builder_admin' }), true);
  assert.equal(isActorAdminOrAccountant({ actorType: 'team_user', isWorkspaceAdmin: true }), true);
  assert.equal(
    isActorAdminOrAccountant({
      actorType: 'team_user',
      allowedSections: ['treasury'],
    }),
    true
  );
  assert.equal(
    isActorAdminOrAccountant({
      actorType: 'team_user',
      allowedSections: ['dashboard'],
      roleName: 'حسابدار ارشد',
    }),
    true
  );
  assert.equal(
    isActorAdminOrAccountant({
      actorType: 'team_user',
      allowedSections: ['dashboard'],
      jobTitle: 'Finance Officer',
    }),
    true
  );
  assert.equal(
    isActorAdminOrAccountant({
      actorType: 'team_user',
      allowedSections: ['build_process', 'projects'],
      roleName: 'سرپرست کارگاه',
    }),
    false
  );
  assert.equal(
    isActorAdminOrAccountant({
      actorType: 'superadmin',
      allowedSections: ['treasury'],
    }),
    false
  );
});

