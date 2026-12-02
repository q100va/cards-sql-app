import { makeAccessToken } from './factories/access-token.js';

import { Role, RolePermission } from '../../models/index.js';

import { IMPORT_USERS_OPERATION, MANAGED_OPERATIONS as OPERATIONS, OPERATIONS as bootstrapOperations } from '../../shared/operations.js';
import { syncRolePermissionsFor } from '../../controllers/sync-permissions.js';

import { createAdministrator, createRole, seedOperationsForRole, createRoleWithOperations } from './factories/role.js';
import { reservedAdministrativeOperations } from '../../../shared/dist/constants/administration.js';
import { createUserInstance } from './factories/user.js';

async function createAuthorizedRole(operationNames = []) {
  const role = operationNames.some(code => reservedAdministrativeOperations.has(code))
    ? await createAdministrator(operationNames)
    : await createRoleWithOperations(operationNames);

  return { role, token: await makeAccessToken(role.id) };
}

function auth(request, token) {
  return request.set('Authorization', `Bearer ${token}`);
}

describe('roles API', () => {
  test('returns 401 when authentication is missing', async () => {
    const res = await global.api
      .post('/api/roles/create-role')
      .send({ name: 'New Role', description: 'Integration test role' });

    expect(res.status).toBe(401);
    expect(res.body).toEqual({ code: 'ERRORS.UNAUTHORIZED', data: null });
  });

  test('returns 403 when the authenticated role lacks permission', async () => {
    const actorRole = await createRole();
    const token = await makeAccessToken(actorRole.id);

    const res = await auth(global.api.post('/api/roles/create-role'), token).send({
      name: 'Forbidden Role',
      description: 'Integration test role',
    });

    expect(res.status).toBe(403);
  });

  test('checks role names case-insensitively', async () => {
    const { token } = await createAuthorizedRole(['ADD_NEW_ROLE']);

    await createRole({ name: 'Case Test Role', description: 'Existing integration role' });

    const existing = await auth(
      global.api.get('/api/roles/check-role-name/case%20test%20role'),
      token,
    );

    expect(existing.status).toBe(200);
    expect(existing.body).toEqual({ code: 'ERRORS.ROLE.ALREADY_EXISTS', data: true });

    const missing = await auth(global.api.get('/api/roles/check-role-name/another%20role'), token);

    expect(missing.status).toBe(200);
    expect(missing.body).toEqual({ data: false });
  });

  test('creates a role and seeds all default permissions', async () => {
    const { token } = await createAuthorizedRole(['ADD_NEW_ROLE']);

    const res = await auth(global.api.post('/api/roles/create-role'), token).send({
      name: 'Created Role',
      description: 'Created by integration test',
    });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ code: 'SUCCESS.CREATED', data: 'Created Role' });

    const role = await Role.findOne({ where: { name: 'Created Role' }, raw: true });

    expect(role).not.toBeNull();

    const permissions = await RolePermission.findAll({ where: { roleId: role.id }, raw: true });

    expect(permissions).toHaveLength(OPERATIONS.length);
    expect(permissions.every((permission) => permission.access === false)).toBe(true);

    const fullView = permissions.find((permission) => permission.name === 'VIEW_FULL_ROLES_LIST');

    const limitedView = permissions.find(
      (permission) => permission.name === 'VIEW_LIMITED_ROLES_LIST',
    );

    expect(fullView.disabled).toBe(true);
    expect(limitedView.disabled).toBe(false);
  });

  test('protects the canonical role and permits explicit stale grant revocation only', async () => {
    const { role, token } = await createAuthorizedRole(['DELETE_ROLE']);
    const target = await createRole();
    await seedOperationsForRole(target.id);
    await RolePermission.update({ access: true }, { where: { roleId: target.id, name: 'BLOCK_USER' } });
    const set = (roleId, code, access) => auth(global.api.patch('/api/roles/update-role-access'), token).send({
      roleId, access, operation: { ...OPERATIONS.find(op => op.operation === code), rolesAccesses: [] },
    });
    const grant = code => RolePermission.findOne({ where: { roleId: target.id, name: code } });
    await auth(global.api.post('/api/roles/create-role'), token)
      .send({ name: 'ADMINISTRATOR', description: 'Synthetic role' }).expect(409);
    await auth(global.api.patch('/api/roles/update-role'), token)
      .send({ id: target.id, name: 'administrator', description: 'Synthetic role' }).expect(403);
    await auth(global.api.patch('/api/roles/update-role'), token)
      .send({ id: role.id, name: 'Renamed', description: 'Synthetic role' }).expect(403);
    await auth(global.api.delete('/api/roles/delete-role/' + role.id), token).expect(403);
    await set(role.id, 'EDIT_ROLE', false).expect(403);
    await set(target.id, 'EDIT_USER', true).expect(403);
    await set(target.id, 'ALL_OPS_USERS', true).expect(200);
    await set(target.id, 'ALL_OPS_ROLES', true).expect(200);
    await syncRolePermissionsFor(target.id);
    expect((await grant('VIEW_FULL_USERS_LIST')).access).toBe(true);
    expect((await grant('EDIT_USER')).access).toBe(false);
    expect((await grant('EDIT_ROLE')).access).toBe(false);
    expect((await grant('BLOCK_USER')).access).toBe(true);
    await set(target.id, 'BLOCK_USER', false).expect(200);
    expect((await grant('BLOCK_USER')).access).toBe(false);
    await createRole({ name: 'administrator' });
    await set(role.id, 'IMPORT_USERS', true).expect(403);
  });

  test('syncs import access off and requires an explicit Roles UI grant', async () => {
    const target = await createRole();
    const { role: admin, token } = await createAuthorizedRole(['EDIT_ROLE', 'VIEW_LIMITED_ROLES_LIST']);
    const endpoint = '/api/roles/update-role-access';
    const importAccess = () => RolePermission.findOne({ where: { roleId: target.id, name: IMPORT_USERS_OPERATION } });
    const usersGroup = OPERATIONS.find(operation => operation.operation === 'ALL_OPS_USERS');

    expect(bootstrapOperations.some(operation => operation.operation === IMPORT_USERS_OPERATION)).toBe(false);
    await syncRolePermissionsFor(target.id);
    expect(await importAccess()).toMatchObject({ access: false, disabled: false });
    const roles = await auth(global.api.get('/api/roles/get-roles'), token).expect(200);
    const importOperation = roles.body.data.operations.find(operation => operation.operation === IMPORT_USERS_OPERATION);
    expect(importOperation).toMatchObject({ object: 'data-import', accessToAllOps: false });

    await auth(global.api.patch(endpoint), token).send({
      access: true, roleId: target.id, operation: { ...usersGroup, object: importOperation.object, rolesAccesses: [] },
    }).expect(200);
    expect(await importAccess()).toMatchObject({ access: false });

    await auth(global.api.patch(endpoint), token).send({
      access: true, roleId: target.id, operation: importOperation,
    }).expect(403);
    await syncRolePermissionsFor(admin.id);
    await auth(global.api.patch(endpoint), token).send({
      access: true, roleId: admin.id, operation: importOperation,
    }).expect(200);
    await syncRolePermissionsFor(admin.id);
    expect(await RolePermission.findOne({ where: { roleId: admin.id, name: IMPORT_USERS_OPERATION } }))
      .toMatchObject({ access: true });
    await auth(global.api.patch(endpoint), token).send({
      access: false, roleId: admin.id, operation: importOperation,
    }).expect(200);
    expect(await RolePermission.findOne({ where: { roleId: admin.id, name: IMPORT_USERS_OPERATION } }))
      .toMatchObject({ access: false });
    expect(await importAccess()).toMatchObject({ access: false });
  });

  test('updates an existing role', async () => {
    const { token } = await createAuthorizedRole(['EDIT_ROLE']);

    const role = await createRole({ name: 'Old Role Name', description: 'Old description' });

    const res = await auth(global.api.patch('/api/roles/update-role'), token).send({
      id: role.id,
      name: 'Updated Role Name',
      description: 'Updated role description',
    });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      code: 'SUCCESS.UPDATED',
      data: { id: role.id, name: 'Updated Role Name', description: 'Updated role description' },
    });

    const updated = await Role.findByPk(role.id, { raw: true });

    expect(updated.name).toBe('Updated Role Name');
    expect(updated.description).toBe('Updated role description');
  });

  test('updates role access and synchronizes LIMITED/FULL views', async () => {
    const { token } = await createAuthorizedRole(['EDIT_ROLE']);

    const targetRole = await createRole({ name: 'Access Target Role' });

    await seedOperationsForRole(targetRole.id);

    const operation = OPERATIONS.find((item) => item.operation === 'VIEW_LIMITED_ROLES_LIST');

    const res = await auth(global.api.patch('/api/roles/update-role-access'), token).send({
      access: true,
      roleId: targetRole.id,
      operation: { ...operation, rolesAccesses: [] },
    });

    expect(res.status).toBe(200);
    expect(res.body.data.object).toBe('roles');

    const limited = await RolePermission.findOne({
      where: { roleId: targetRole.id, name: 'VIEW_LIMITED_ROLES_LIST' },
      raw: true,
    });

    const full = await RolePermission.findOne({
      where: { roleId: targetRole.id, name: 'VIEW_FULL_ROLES_LIST' },
      raw: true,
    });

    expect(limited.access).toBe(true);
    expect(limited.disabled).toBe(false);
    expect(full.access).toBe(false);
    expect(full.disabled).toBe(false);
  });

  test('returns roles with their permission mappings', async () => {
    const { token } = await createAuthorizedRole(['VIEW_LIMITED_ROLES_LIST']);

    const targetRole = await createRole({
      name: 'Listed Role',
      description: 'Role returned by list endpoint',
    });

    await seedOperationsForRole(targetRole.id);

    await RolePermission.update(
      { access: true },
      { where: { roleId: targetRole.id, name: 'VIEW_LIMITED_ROLES_LIST' } },
    );

    const res = await auth(global.api.get('/api/roles/get-roles'), token);

    expect(res.status).toBe(200);
    expect(res.body.data.roles).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: targetRole.id, name: 'Listed Role' })]),
    );
    expect(res.body.data.operations).toHaveLength(OPERATIONS.length);

    const limitedOperation = res.body.data.operations.find(
      (item) => item.operation === 'VIEW_LIMITED_ROLES_LIST',
    );

    expect(limitedOperation).toBeDefined();
    expect(limitedOperation.rolesAccesses).toEqual(
      expect.arrayContaining([expect.objectContaining({ roleId: targetRole.id, access: true })]),
    );
  });

  test('returns the number of users connected to a role', async () => {
    const { token } = await createAuthorizedRole(['DELETE_ROLE']);

    const targetRole = await createRole({ name: 'Role With User' });

    await createUserInstance({
      userName: 'role_dependency_user',
      password: 'not-used-in-this-test',
      firstName: 'Test',
      lastName: 'User',
      roleId: targetRole.id,
    });

    const res = await auth(
      global.api.get(`/api/roles/check-role-before-delete/${targetRole.id}`),
      token,
    );

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ code: 'ERRORS.ROLE.HAS_DEPENDENCIES', data: 1 });
  });

  test('does not delete a role that still has users', async () => {
    const { token } = await createAuthorizedRole(['DELETE_ROLE']);

    const targetRole = await createRole({ name: 'Protected Role' });

    await createUserInstance({
      userName: 'protected_role_user',
      password: 'not-used-in-this-test',
      firstName: 'Test',
      lastName: 'User',
      roleId: targetRole.id,
    });

    const res = await auth(global.api.delete(`/api/roles/delete-role/${targetRole.id}`), token);

    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: 'ERRORS.ROLE.HAS_DEPENDENCIES' });

    const role = await Role.findByPk(targetRole.id, { raw: true });

    expect(role).not.toBeNull();
  });

  test('deletes an unused role and its permissions', async () => {
    const { token } = await createAuthorizedRole(['DELETE_ROLE']);

    const targetRole = await createRole({ name: 'Deletable Role' });

    await seedOperationsForRole(targetRole.id);

    const res = await auth(global.api.delete(`/api/roles/delete-role/${targetRole.id}`), token);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ code: 'SUCCESS.DELETED', data: null });

    const role = await Role.findByPk(targetRole.id, { raw: true });

    expect(role).toBeNull();

    const permissions = await RolePermission.count({ where: { roleId: targetRole.id } });

    expect(permissions).toBe(0);
  });

  test('returns password reset protection based on actual role permissions', async () => {
    const { token } = await createAuthorizedRole(['EDIT_USER']);

    const protectedRole = await createRoleWithOperations(
      ['CHANGE_USER_PASSWORD'],
      { name: 'Protected Manager' },
    );

    const ordinaryRole = await createRoleWithOperations(
      [],
      { name: 'Ordinary Manager' },
    );

    const res = await auth(
      global.api.get('/api/roles/get-roles-names-list'),
      token,
    );

    expect(res.status).toBe(200);

    expect(res.body.data).toEqual(
      expect.arrayContaining([
        {
          id: protectedRole.id,
          name: protectedRole.name,
          passwordResetProtected: true,
        },
        {
          id: ordinaryRole.id,
          name: ordinaryRole.name,
          passwordResetProtected: false,
        },
      ]),
    );
  });
});
