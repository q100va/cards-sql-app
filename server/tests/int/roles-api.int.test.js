import { makeAccessToken } from './factories/access-token.js';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

import { Role, RolePermission } from '../../models/index.js';

import { IMPORT_HOMES_OPERATION, IMPORT_ORDERS_OPERATION, IMPORT_SENIORS_OPERATION, IMPORT_USERS_OPERATION, IMPORT_VOLUNTEERS_OPERATION,
  MANAGED_OPERATIONS as OPERATIONS, OPERATIONS as bootstrapOperations,
  isAdministratorOnlyOperation } from '../../shared/operations.js';
import { syncAllRolesPermissions, syncRolePermissionsFor } from '../../controllers/sync-permissions.js';

import { createAdministrator, createRole, seedOperationsForRole, createRoleWithOperations } from './factories/role.js';
import { isOrdinaryMatrixPermissionLocked } from '../../../shared/dist/constants/administration.js';
import { createUserInstance } from './factories/user.js';

async function createAuthorizedRole(operationNames = []) {
  const role = operationNames.some(isAdministratorOnlyOperation)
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
      (permission) => permission.name === 'VIEW_LIMITED_USERS_LIST',
    );

    expect(fullView.disabled).toBe(true);
    expect(limitedView.disabled).toBe(false);
    const byCode = new Map(permissions.map(permission => [permission.name, permission]));
    for (const operation of OPERATIONS.filter(isOrdinaryMatrixPermissionLocked)) {
      expect(byCode.get(operation.operation)).toMatchObject({ access: false, disabled: true });
    }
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
    await set(target.id, 'ALL_OPS_USERS', true).expect(403);
    await set(target.id, 'ALL_OPS_ROLES', true).expect(403);
    await set(target.id, 'VIEW_LIMITED_USERS_LIST', true).expect(200);
    await set(target.id, 'VIEW_FULL_USERS_LIST', true).expect(200);
    await syncRolePermissionsFor(target.id);
    expect((await grant('VIEW_FULL_USERS_LIST')).access).toBe(true);
    expect((await grant('EDIT_USER')).access).toBe(false);
    expect((await grant('EDIT_ROLE')).access).toBe(false);
    expect((await grant('BLOCK_USER')).access).toBe(true);
    await set(target.id, 'BLOCK_USER', false).expect(200);
    expect((await grant('BLOCK_USER')).access).toBe(false);
    await createRole({ name: 'administrator' });
    await set(role.id, 'IMPORT_USERS', true).expect(403);
    await expect(syncRolePermissionsFor(role.id)).rejects.toMatchObject({ code: 'ERRORS.FORBIDDEN' });
    expect(await RolePermission.findOne({ where: { roleId: role.id, name: 'EDIT_ROLE' } })).toMatchObject({ access: true });
  });

  test.each([IMPORT_USERS_OPERATION, IMPORT_HOMES_OPERATION, IMPORT_SENIORS_OPERATION, IMPORT_VOLUNTEERS_OPERATION, IMPORT_ORDERS_OPERATION])('syncs %s off and requires an explicit Roles UI grant', async code => {
    const target = await createRole();
    const { role: admin, token } = await createAuthorizedRole(['EDIT_ROLE', 'VIEW_LIMITED_ROLES_LIST']);
    const endpoint = '/api/roles/update-role-access';
    const importAccess = () => RolePermission.findOne({ where: { roleId: target.id, name: code } });
    const usersGroup = OPERATIONS.find(operation => operation.operation === 'ALL_OPS_USERS');

    expect(bootstrapOperations.some(operation => operation.operation === code)).toBe(false);
    await syncRolePermissionsFor(target.id);
    expect(await importAccess()).toMatchObject({ access: false, disabled: false });
    const roles = await auth(global.api.get('/api/roles/get-roles'), token).expect(200);
    const importOperation = roles.body.data.operations.find(operation => operation.operation === code);
    expect(importOperation).toMatchObject({ object: 'data-import', accessToAllOps: false });

    await auth(global.api.patch(endpoint), token).send({
      access: true, roleId: target.id, operation: { ...usersGroup, object: importOperation.object, rolesAccesses: [] },
    }).expect(403);
    expect(await importAccess()).toMatchObject({ access: false });

    await auth(global.api.patch(endpoint), token).send({
      access: true, roleId: target.id, operation: importOperation,
    }).expect(403);
    await syncRolePermissionsFor(admin.id);
    expect(await RolePermission.findOne({ where: { roleId: admin.id, name: code } }))
      .toMatchObject({ access: false, disabled: false });
    await auth(global.api.patch(endpoint), token).send({
      access: true, roleId: admin.id, operation: importOperation,
    }).expect(200);
    await syncRolePermissionsFor(admin.id);
    expect(await RolePermission.findOne({ where: { roleId: admin.id, name: code } }))
      .toMatchObject({ access: true });
    await auth(global.api.patch(endpoint), token).send({
      access: false, roleId: admin.id, operation: importOperation,
    }).expect(200);
    expect(await RolePermission.findOne({ where: { roleId: admin.id, name: code } }))
      .toMatchObject({ access: false });
    expect(await importAccess()).toMatchObject({ access: false });
  });

  test('orders bulk access excludes import and two syncs preserve the explicit checkbox and unrelated grants', async () => {
    const { role, token } = await createAuthorizedRole(['EDIT_ROLE', 'VIEW_LIMITED_ROLES_LIST', 'IMPORT_VOLUNTEERS']);
    await syncRolePermissionsFor(role.id);
    const { body } = await auth(global.api.get('/api/roles/get-roles'), token).expect(200);
    const operations = body.data.operations;
    const orders = operations[operations.findIndex(op => op.operation === 'IMPORT_VOLUNTEERS') + 1];
    expect(orders).toMatchObject({ operation: 'IMPORT_ORDERS', operationName: 'OPS.IMPORT_ORDERS.NAME', object: 'data-import' });
    const enable = operation => auth(global.api.patch('/api/roles/update-role-access'), token)
      .send({ roleId: role.id, operation, access: true }).expect(200);
    const grants = () => RolePermission.findAll({ where: { roleId: role.id }, attributes: ['name', 'access', 'disabled'],
      order: [['name', 'ASC']], raw: true });
    await enable(operations.find(op => op.operation === 'ALL_OPS_ORDERS'));
    expect((await grants()).find(op => op.name === 'IMPORT_ORDERS').access).toBe(false);
    await enable(orders);
    const before = await grants();
    expect(before.filter(op => op.access).map(op => op.name)).toEqual(expect.arrayContaining(['IMPORT_VOLUNTEERS', 'IMPORT_ORDERS']));
    await syncAllRolesPermissions();
    await syncAllRolesPermissions();
    expect(await grants()).toEqual(before);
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

  test('preserves individual user views and LIMITED/FULL dependencies without enabling ALL_OPS_USERS', async () => {
    const { token } = await createAuthorizedRole(['EDIT_ROLE']);

    const targetRole = await createRole({ name: 'Access Target Role' });

    await syncRolePermissionsFor(targetRole.id);

    const operation = OPERATIONS.find((item) => item.operation === 'VIEW_LIMITED_USERS_LIST');

    const res = await auth(global.api.patch('/api/roles/update-role-access'), token).send({
      access: true,
      roleId: targetRole.id,
      operation: { ...operation, rolesAccesses: [] },
    });

    expect(res.status).toBe(200);
    expect(res.body.data.object).toBe('users');

    const limited = await RolePermission.findOne({
      where: { roleId: targetRole.id, name: 'VIEW_LIMITED_USERS_LIST' },
      raw: true,
    });

    const full = await RolePermission.findOne({
      where: { roleId: targetRole.id, name: 'VIEW_FULL_USERS_LIST' },
      raw: true,
    });

    expect(limited.access).toBe(true);
    expect(limited.disabled).toBe(false);
    expect(full.access).toBe(false);
    expect(full.disabled).toBe(false);
    const set = (code, access) => auth(global.api.patch('/api/roles/update-role-access'), token).send({
      access, roleId: targetRole.id,
      operation: { ...OPERATIONS.find(item => item.operation === code), rolesAccesses: [] },
    }).expect(200);
    const grant = name => RolePermission.findOne({ where: { roleId: targetRole.id, name }, raw: true });
    await set('VIEW_USER', true);
    await set('VIEW_FULL_USERS_LIST', true);
    expect(await grant('VIEW_LIMITED_USERS_LIST')).toMatchObject({ access: true, disabled: true });
    expect(await grant('ALL_OPS_USERS')).toMatchObject({ access: false, disabled: true });
    await set('VIEW_LIMITED_USERS_LIST', false);
    expect(await grant('VIEW_FULL_USERS_LIST')).toMatchObject({ access: false, disabled: true });
    expect(await grant('VIEW_USER')).toMatchObject({ access: true, disabled: false });
  });

  test('returns roles with their permission mappings', async () => {
    const { role: admin, token } = await createAuthorizedRole(['VIEW_LIMITED_ROLES_LIST']);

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
      expect.arrayContaining([
        expect.objectContaining({ roleId: targetRole.id, access: false, disabled: true }),
        expect.objectContaining({ roleId: admin.id, access: true }),
      ]),
    );
  });

  test('denies stale grants before sync and normalizes only the newly fixed permissions', async () => {
    const fixed = OPERATIONS.filter(isOrdinaryMatrixPermissionLocked);
    const userViews = ['VIEW_USER', 'VIEW_LIMITED_USERS_LIST', 'VIEW_FULL_USERS_LIST'];
    const preserved = [...userViews, 'CHANGE_USER_PASSWORD', 'VIEW_HOME'];
    const { role: admin, token } = await createAuthorizedRole(['VIEW_LIMITED_ROLES_LIST', 'VIEW_AUDIT_LOG', 'IMPORT_USERS']);
    const ordinary = await createRoleWithOperations([...fixed.map(op => op.operation), ...preserved], { name: 'Ordinary stale grant fixture' });
    const ordinaryToken = await makeAccessToken(ordinary.id, 43);
    const stored = async roleId => new Map((await RolePermission.findAll({ where: { roleId }, raw: true })).map(row => [row.name, row]));

    await auth(global.api.get('/api/roles/get-roles'), ordinaryToken).expect(403);
    await auth(global.api.get('/api/audit'), ordinaryToken).expect(403);
    const metadata = await auth(global.api.get('/api/roles/get-roles-names-list'), ordinaryToken).expect(200);
    expect(metadata.body.data).toContainEqual({ id: ordinary.id, name: ordinary.name, passwordResetProtected: true });
    const effective = await auth(global.api.get('/api/auth/permissions'), ordinaryToken).expect(200);
    for (const operation of fixed) {
      expect(effective.body.data.find(row => row.operation === operation.operation)).toMatchObject({ access: false, disabled: true });
      await auth(global.api.patch('/api/roles/update-role-access'), token).send({
        access: true, roleId: ordinary.id, operation: { ...operation, object: 'users', rolesAccesses: [] },
      }).expect(403);
    }
    for (const code of userViews) expect(effective.body.data.find(row => row.operation === code)).toMatchObject({ access: true });

    await promisify(execFile)(process.execPath, ['server/scripts/perms-sync.mjs'], { env: process.env });
    await syncAllRolesPermissions();
    const after = await stored(ordinary.id);
    for (const operation of fixed) {
      expect(after.get(operation.operation)).toMatchObject({ access: false, disabled: true });
    }
    for (const code of preserved) expect(after.get(code)).toMatchObject({ access: true });
    const adminRows = await stored(admin.id);
    for (const code of ['EDIT_ROLE', 'IMPORT_USERS', 'VIEW_AUDIT_LOG', 'VIEW_LIMITED_ROLES_LIST']) {
      expect(adminRows.get(code)).toMatchObject({ access: true });
    }
    await auth(global.api.get('/api/roles/get-roles'), token).expect(200);
    await auth(global.api.get('/api/audit'), token).expect(200);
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
