import { jest } from '@jest/globals';
import { randomBytes } from 'node:crypto';
import {
  defaultUsersImportLimits, USERS_IMPORT_ISSUE as sourceIssue, USERS_IMPORT_PREVIEW_ISSUE as issue,
  usersImportPreviewResponseSchema,
} from '../../../shared/dist/schemas/users-import.schema.js';
import sequelize from '../../database.js';
import logger from '../../logging/logger.js';
import { USERS_IMPORT_PREVIEW_PATH as path } from '../../logging/request-path.js';
import { AuditLog, RefreshToken, Role, RolePermission, User, UserAddress, UserContact, UserSearch } from '../../models/index.js';
import { resetKey, usersImportActorLimiter } from '../../security/rate-limit.js';
import { makeAccessToken } from './factories/access-token.js';
import { createOperation } from './factories/operation.js';
import { createAdministrator, createRole, createRoleWithOperations } from './factories/role.js';

const originalGate = process.env.USERS_IMPORT_ENABLED;
const actorId = 42;
const grants = ['ADD_NEW_USER', 'IMPORT_USERS'];
const row = (overrides = {}) => ({
  userName: 'synthetic-user', firstName: 'Synthetic', lastName: 'Person',
  role: 'Distributor', isRestricted: false, date_created: { $date: '2022-06-13T12:28:01.662Z' },
  phoneNumber: '+12125550101', email: 'synthetic@example.test', telegramId: '#1234567',
  ...overrides,
});

beforeEach(() => {
  process.env.USERS_IMPORT_ENABLED = 'true';
  process.env.USERS_IMPORT_CONFIRMATION_KEY = randomBytes(32).toString('base64url');
  process.env.USERS_IMPORT_DEPLOYMENT_ID = 'synthetic-preview';
});
afterEach(async () => {
  if (originalGate === undefined) delete process.env.USERS_IMPORT_ENABLED;
  else process.env.USERS_IMPORT_ENABLED = originalGate;
  delete process.env.USERS_IMPORT_CONFIRMATION_KEY;
  delete process.env.USERS_IMPORT_DEPLOYMENT_ID;
  jest.restoreAllMocks();
  await resetKey(usersImportActorLimiter, String(actorId));
});

async function actor(operations = grants, fields = {}) {
  const role = await createAdministrator(operations);
  if (!operations.includes('ADD_NEW_USER')) {
    await RolePermission.update({ access: false }, { where: { roleId: role.id, name: 'ADD_NEW_USER' } });
  }
  const token = await makeAccessToken(role.id, actorId);
  if (Object.keys(fields).length) await User.update(fields, { where: { id: actorId } });
  return token;
}

function upload(token, body = JSON.stringify([row()]), type = 'application/json') {
  const request = global.api.post(path).set('Content-Type', type).expect('Cache-Control', 'no-store');
  if (token) request.set('Authorization', 'Bearer ' + token);
  if (Buffer.isBuffer(body)) request.serialize(value => value);
  return request.send(body);
}

async function preview(token, rows) {
  const response = await upload(token, JSON.stringify(rows)).expect(200);
  return usersImportPreviewResponseSchema.parse(response.body).data;
}

test('authenticates and checks both grants before reading an oversized upload', async () => {
  const bytes = String(defaultUsersImportLimits.maxBytes + 1);
  // Send the oversized declaration without streaming a large body into a closing socket.
  await upload(null, '[').set('Content-Length', bytes).expect(401);
  await upload(await actor(['ADD_NEW_USER']), '[').set('Content-Length', bytes).expect(403);
});

test.each([[['IMPORT_USERS']], [['ADD_NEW_USER', 'ALL_OPS_USERS']]])('requires both individual grants with %j', async operations => {
  await upload(await actor(operations)).expect(403);
});

test('denies both stale import grants on an ordinary role', async () => {
  const role = await createRoleWithOperations(grants);
  await upload(await makeAccessToken(role.id, actorId)).expect(403);
});

test('rejects a migration-disabled request before parsing', async () => {
  delete process.env.USERS_IMPORT_ENABLED;
  await upload(await actor(), '[').expect(403).expect(({ body }) => {
    expect(body.code).toBe('ERRORS.USERS_IMPORT.DISABLED');
  });
});

test.each([
  [{ isRestricted: true }, 401, 'ERRORS.UNAUTHORIZED'],
  [{ mustChangePassword: true }, 403, 'ERRORS.PASSWORD_CHANGE_REQUIRED'],
  [{ credentialVersion: 1 }, 401, 'ERRORS.UNAUTHORIZED'],
])('preserves credential and restriction checks for %j', async (fields, status, code) => {
  await upload(await actor(grants, fields), '[').expect(status).expect(({ body }) => {
    expect(body.code).toBe(code);
  });
});

test('previews allowed roles and duplicate personal data in a read-only snapshot', async () => {
  await createRole({ name: 'Distributor' });
  const coordinator = await createRole({ name: 'Coordinator' });
  await createOperation({ roleId: coordinator.id, name: 'EDIT_ROLE', access: false, disabled: true });
  await createOperation({ roleId: coordinator.id, name: 'ALL_OPS_ROLES', access: true });
  const token = await actor();
  const models = [User, UserContact, UserAddress, UserSearch, Role, RolePermission, RefreshToken, AuditLog];
  const before = await Promise.all(models.map(model => model.count()));
  const findRoles = Role.findAll.bind(Role);
  const lookup = jest.spyOn(Role, 'findAll').mockImplementation(async options => {
    if (options.where?.name) {
      const [[state]] = await sequelize.query("SELECT current_setting('transaction_read_only') AS read_only",
        { transaction: options.transaction });
      expect(state.read_only).toBe('on');
    }
    return findRoles(options);
  });

  const result = await preview(token, [row({ email: ' SYNTHETIC@example.test ' }),
    row({ userName: 'another-user', role: 'Coordinator' })]);
  expect(lookup.mock.calls.filter(([options]) => options.where?.name)).toHaveLength(1);
  expect(result).toEqual({
    sourceValid: true, totalRecords: 2, validRecords: 2, invalidRecords: 0, blockingErrors: [],
    warnings: [{ row: 1, field: 'email', code: sourceIssue.normalized, severity: 'warning' }],
    databaseValidation: 'passed', databaseErrors: [], eligibleForConfirmation: true,
    confirmation: { token: expect.any(String), expiresAt: expect.any(String) },
    roleSummary: [
      { roleName: 'Distributor', records: 1, status: 'allowed' },
      { roleName: 'Coordinator', records: 1, status: 'allowed' },
    ],
  });
  expect(await Promise.all(models.map(model => model.count()))).toEqual(before);
  expect(JSON.stringify(result)).not.toMatch(/synthetic-user|example\.test|password|contact/i);
});

test('reports missing and protected roles using effective individual grants', async () => {
  await createRoleWithOperations(['CHANGE_USER_PASSWORD'], { name: 'Manager' });
  await createOperation({ roleId: (await createRole({ name: 'Coordinator' })).id,
    name: 'EDIT_ROLE', access: true, disabled: true });
  await createRoleWithOperations(['BLOCK_USER'], { name: 'Dobroru' });
  const result = await preview(await actor(), [
    row(), row({ userName: 'synthetic-two', role: 'Manager' }),
    row({ userName: 'synthetic-three', role: 'Coordinator' }),
    row({ userName: 'synthetic-four', role: 'Dobroru' }),
  ]);
  expect(result).toMatchObject({
    sourceValid: true, validRecords: 4, databaseValidation: 'failed', eligibleForConfirmation: false,
    databaseErrors: [issue.missingRole, issue.protectedRole, issue.protectedRole, issue.protectedRole].map((code, index) =>
      ({ row: index + 1, field: 'role', code, severity: 'error' })),
    roleSummary: [
      { roleName: 'Distributor', records: 1, status: 'missing' },
      { roleName: 'Manager', records: 1, status: 'protected' },
      { roleName: 'Coordinator', records: 1, status: 'protected' },
      { roleName: 'Dobroru', records: 1, status: 'protected' },
    ],
  });
});

test('rejects Administrator input without starting database validation', async () => {
  const lookup = jest.spyOn(Role, 'findAll');
  const result = await preview(await actor(), [row({ role: 'Administrator' })]);
  expect(lookup.mock.calls.filter(([options]) => options.where?.name)).toHaveLength(0);
  expect(result).toMatchObject({
    sourceValid: false, databaseValidation: 'not_checked', eligibleForConfirmation: false,
    blockingErrors: [{ code: sourceIssue.administratorExcluded, row: 1, field: 'role', severity: 'error' }],
  });
});

test('rejects existing usernames case-insensitively, including a bootstrap-style Administrator', async () => {
  await createRole({ name: 'Distributor' });
  const token = await actor();
  const role = await Role.findOne({ where: { name: 'Administrator' } });
  await User.create({ userName: 'Bootstrap-Admin', roleId: role.id, password: 'fixture', firstName: 'A', lastName: 'B' });
  const result = await preview(token, [row({ userName: 'bootstrap-admin' })]);
  expect(result).toMatchObject({
    databaseValidation: 'failed', eligibleForConfirmation: false,
    databaseErrors: [{ row: 1, field: 'userName', code: issue.existingUsername, severity: 'error' }],
  });
  expect(await User.findOne({ where: { userName: 'Bootstrap-Admin' } })).toMatchObject({ roleId: role.id, password: 'fixture' });
});

test('uses the indexed userName column collation for PostgreSQL-only equivalence', async () => {
  await sequelize.query('ALTER TABLE users ALTER COLUMN "userName" TYPE varchar(255) COLLATE "tr-x-icu"');
  try {
    const role = await createRole({ name: 'Distributor' });
    await User.create({ userName: 'fixture.I', roleId: role.id, password: 'fixture', firstName: 'A', lastName: 'B' });
    const result = await preview(await actor(), [row({ userName: 'fixture.I' }), row({ userName: 'fixture.ı' })]);
    expect(result.sourceValid).toBe(true);
    expect(result.databaseValidation).toBe('failed');
    expect(result.databaseErrors).toEqual([1, 2].flatMap(number =>
      [issue.existingUsername, issue.equivalentUsername].map(code =>
        ({ row: number, field: 'userName', code, severity: 'error' }))));
  } finally {
    await sequelize.query('ALTER TABLE users ALTER COLUMN "userName" TYPE varchar(255) COLLATE "default"');
  }
});

test('enforces transport limits, strict UTF-8, media type and encoding', async () => {
  const token = await actor();
  await upload(token, 'x'.repeat(defaultUsersImportLimits.maxBytes + 1)).expect(413).expect(({ body }) => {
    expect(body.code).toBe('IMPORT.FILE_TOO_LARGE');
  });
  await upload(token, Buffer.from([0x5b, 0xc3, 0x28, 0x5d])).expect(400).expect(({ body }) => {
    expect(body.code).toBe('ERRORS.USERS_IMPORT.INVALID_UTF8');
  });
  await upload(token, '[]', 'text/plain').expect(415);
  await upload(token, '[]', 'application/json; charset=iso-8859-1').expect(415);
  await upload(token, '[]').set('Content-Encoding', 'gzip').expect(415);
  await createRole({ name: 'Distributor' });
  const bom = await upload(token, '\uFEFF' + JSON.stringify([row()]), 'application/json; charset=UTF-8').expect(200);
  expect(bom.body.data.eligibleForConfirmation).toBe(true);
});

test('sanitizes source and dependency errors, including unexpected contents', async () => {
  const marker = 'synthetic-sensitive-marker';
  const token = await actor();
  const errorLog = jest.spyOn(logger, 'error');
  const malformed = await upload(token, '[ ' + marker).expect(200);
  expect(malformed.body.data.blockingErrors).toEqual([{ code: sourceIssue.invalidJson, severity: 'error' }]);
  const duplicate = await upload(token, `[{"${marker}":1,"${marker}":2}]`).expect(200);
  expect(duplicate.body.data.blockingErrors).toEqual([{ code: sourceIssue.duplicateKey, severity: 'error' }]);
  const findRoles = Role.findAll.bind(Role);
  jest.spyOn(Role, 'findAll').mockImplementation(options =>
    options.where?.name ? Promise.reject(new Error(marker)) : findRoles(options));
  const failure = await upload(token, JSON.stringify([row()])).expect(500);
  expect(failure.body).toMatchObject({ data: null, code: 'ERRORS.USERS_IMPORT.PREVIEW_FAILED' });
  expect(errorLog).toHaveBeenCalledWith(expect.objectContaining({ status: 500 }), 'Users import request failed');
  expect(JSON.stringify([malformed.body, duplicate.body, failure.body, errorLog.mock.calls])).not.toContain(marker);
});
