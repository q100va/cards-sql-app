import { jest } from '@jest/globals';
import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import {
  usersImportCommitResponseSchema, usersImportPreviewResponseSchema, usersImportReceiptResponseSchema,
} from '../../../shared/dist/schemas/users-import.schema.js';
import sequelize from '../../database.js';
import logger from '../../logging/logger.js';
import { AuditLog, ImportReceipt, RefreshToken, Role, RolePermission, User, UserAddress, UserContact, UserSearch } from '../../models/index.js';
import { verify } from '../../security/passwords.mjs';
import { usersImportActorLimiter, usersImportIpLimiter } from '../../security/rate-limit.js';
import { makeAccessToken } from './factories/access-token.js';
import { createOperation } from './factories/operation.js';
import { createAdministrator, createRole, createRoleWithOperations } from './factories/role.js';
import { withLockGate } from './helpers/credential-lock-gate.js';

const ip = '192.0.2.87';
const prefix = '/api/users/import';
const operations = ['ADD_NEW_USER', 'IMPORT_USERS'];
const start = '2020-02-29T08:12:45.123Z';
const restrictedAt = '2021-03-15T16:00:00+03:00';
const restriction = { isRestricted: true, causeOfRestriction: 'Synthetic fixture restriction', dateOfRestriction: restrictedAt };
const row = (index = 0, overrides = {}) => ({
  userName: `import-fixture-${index}`, firstName: 'Synthetic', lastName: 'Fixture',
  role: 'Distributor', isRestricted: false, date_created: { $date: start },
  phoneNumber: `+12125550${String(100 + index)}`, email: `import${index}@example.test`, telegramId: `#${1234567 + index}`,
  ...overrides,
});
const encode = (...rows) => Buffer.from(JSON.stringify(rows.length ? rows : [row()]));
const counts = () => Promise.all([User, UserAddress, UserContact, UserSearch, RefreshToken, ImportReceipt, AuditLog].map(model => model.count()));
const sideEffects = () => Promise.all([User, UserAddress, UserContact, UserSearch, RefreshToken, ImportReceipt].map(model => model.count()));

function request(path, actor, key) {
  const test = global.api.post(`${prefix}/${path}`).set('X-Forwarded-For', ip).expect('Cache-Control', 'no-store');
  if (actor) test.set('Authorization', `Bearer ${actor}`);
  if (key) test.set('Idempotency-Key', key);
  return test;
}

function upload(path, actor, bytes, key, confirmation) {
  const test = request(path, actor, key).set('Content-Type', 'application/json');
  if (confirmation) test.set('Import-Confirmation', confirmation);
  return test.serialize(value => value).send(bytes);
}

async function preview(actor, bytes) {
  const response = await upload('preview', actor, bytes).expect(200);
  return usersImportPreviewResponseSchema.parse(response.body).data;
}

function commit(actor, bytes, confirmation, key = randomUUID()) {
  return upload('commit', actor, bytes, key, confirmation);
}

function expectError(test, status, error) {
  return test.expect(status).expect(({ body }) => {
    expect(body).toEqual({ code: `ERRORS.${error}`, data: null, ...(body.correlationId && { correlationId: body.correlationId }) });
  });
}

function resign(token, changes) {
  const [format, encoded] = token.split('.');
  const claims = { ...JSON.parse(Buffer.from(encoded, 'base64url')), ...changes };
  const input = `${format}.${Buffer.from(JSON.stringify(claims)).toString('base64url')}`;
  const signature = createHmac('sha256', Buffer.from(process.env.USERS_IMPORT_CONFIRMATION_KEY, 'base64url'))
    .update(input).digest('base64url');
  return `${input}.${signature}`;
}

async function fixture() {
  const role = await createRole({ name: 'Distributor' });
  const administrator = await createAdministrator(operations);
  const actor = await makeAccessToken(administrator.id, 42);
  return { actor, administrator, role };
}

beforeEach(async () => {
  process.env.USERS_IMPORT_ENABLED = 'true';
  process.env.USERS_IMPORT_CONFIRMATION_KEY = randomBytes(32).toString('base64url');
  process.env.USERS_IMPORT_DEPLOYMENT_ID = 'synthetic-import';
  await Promise.all([usersImportActorLimiter.delete('42'), usersImportActorLimiter.delete('43'), usersImportIpLimiter.delete(ip)]);
});

afterEach(() => {
  jest.restoreAllMocks();
  delete process.env.USERS_IMPORT_ENABLED;
  delete process.env.USERS_IMPORT_CONFIRMATION_KEY;
  delete process.env.USERS_IMPORT_DEPLOYMENT_ID;
});

test('imports a 25-user file with mapped contacts, historical state and one-time credentials', async () => {
  const { actor, role } = await fixture();
  const rows = Array.from({ length: 25 }, (_, index) => row(index, index === 24 ? restriction : {}));
  rows[0].telegramNickname = '@fixture_name';
  const bytes = encode(...rows);
  const { confirmation } = await preview(actor, bytes);
  const response = await commit(actor, bytes, confirmation.token).expect(201);
  const { receipt, replayed, credentials } = usersImportCommitResponseSchema.parse(response.body).data;
  expect(replayed).toBe(false);
  expect(receipt).toMatchObject({ actorUserId: 42, entityType: 'users', outcome: 'committed', policyVersion: 1,
    recordCount: 25, correlationId: response.headers['x-request-id'] });
  expect(response.headers['set-cookie']).toBeUndefined();
  expect(credentials.map(item => item.userName)).toEqual(rows.map(item => item.userName));
  expect(new Set(credentials.map(item => item.temporaryPassword)).size).toBe(25);

  const users = await User.findAll({ where: { roleId: role.id } });
  const byName = new Map(users.map(user => [user.userName, user]));
  expect(users).toHaveLength(25);
  for (const [index, { userName, temporaryPassword, isRestricted }] of credentials.entries()) {
    const user = byName.get(userName);
    expect(user.dateOfStart.toISOString()).toBe(start);
    expect(user.isRestricted).toBe(index === 24);
    expect(user.isRestricted).toBe(isRestricted);
    expect(user.causeOfRestriction).toBe(index === 24 ? restriction.causeOfRestriction : null);
    expect(user.dateOfRestriction?.toISOString()).toBe(index === 24 ? '2021-03-15T13:00:00.000Z' : undefined);
    expect(user.mustChangePassword).toBe(true);
    expect(user.credentialVersion).toBe(0);
    expect(user.password.startsWith('$argon2id$') && await verify(user.password, temporaryPassword)).toBe(true);
  }

  const contacts = await UserContact.findAll({ where: { userId: users.map(user => user.id) } });
  expect(contacts).toHaveLength(126);
  expect(contacts.filter(contact => contact.userId === byName.get(rows[0].userName).id).map(({ type }) => type).sort())
    .toEqual(['email', 'phoneNumber', 'telegramId', 'telegramNickname', 'telegramPhoneNumber', 'whatsApp']);
  expect(await UserAddress.count()).toBe(0);
  expect(await RefreshToken.count()).toBe(0);
  expect(await UserSearch.count({ where: { userId: users.map(user => user.id) } })).toBe(25);
  const stored = await ImportReceipt.findAll();
  expect(stored).toHaveLength(1);
  const audit = await AuditLog.findAll({ where: { correlationId: receipt.correlationId } });
  expect(audit).toHaveLength(1);
  expect(audit[0]).toMatchObject({ action: 'create', model: 'import_receipts', entityId: receipt.id, actorUserId: 42,
    diff: { event: 'import_completed', entityType: 'users', recordCount: 25, outcome: 'committed' } });
  const persistedMetadata = JSON.stringify([stored, audit]);
  expect(persistedMetadata.includes('$argon2id$') || persistedMetadata.includes('example.test') ||
    persistedMetadata.includes('import-fixture') || persistedMetadata.includes(confirmation.token) ||
    credentials.some(item => persistedMetadata.includes(item.temporaryPassword))).toBe(false);
});

test('enforces restricted sign-in, mandatory replacement and existing ordinary password reset', async () => {
  const { actor, role } = await fixture();
  const bytes = encode(row(), row(1, restriction));
  const { confirmation } = await preview(actor, bytes);
  const { credentials } = usersImportCommitResponseSchema.parse((await commit(actor, bytes, confirmation.token).expect(201)).body).data;
  const signIn = ({ userName, temporaryPassword }) => global.api.post('/api/session/sign-in')
    .set('X-Forwarded-For', '192.0.2.115').send({ userName, password: temporaryPassword });
  await signIn(credentials[1]).expect(423);
  const session = (await signIn(credentials[0]).expect(200)).body.data;
  expect(session.user.mustChangePassword).toBe(true);
  await global.api.get('/api/auth/permissions').set('Authorization', `Bearer ${session.token}`).expect(403);
  await global.api.patch('/api/session/password').set('Authorization', `Bearer ${session.token}`).send({
    currentPassword: credentials[0].temporaryPassword, newPassword: 'SyntheticReplacement22',
  }).expect(200);
  await signIn(credentials[0]).expect(401);
  const normal = (await signIn({ ...credentials[0], temporaryPassword: 'SyntheticReplacement22' }).expect(200)).body.data;
  expect(normal.user.mustChangePassword).toBe(false);
  await global.api.get('/api/auth/permissions').set('Authorization', `Bearer ${normal.token}`).expect(200);
  const restricted = await User.findOne({ where: { userName: credentials[1].userName, roleId: role.id } });
  await global.api.patch('/api/users/reset-password').set('Authorization', `Bearer ${actor}`)
    .set('X-Forwarded-For', '192.0.2.116').send({ userId: restricted.id }).expect(200);
  expect((await restricted.reload()).isRestricted).toBe(true);
});

test('checks live authentication, both grants, credential state and the feature gate before uploads', async () => {
  const { administrator, actor } = await fixture();
  const regular = await createRoleWithOperations(operations, { name: 'Stale fixture role' });
  const ordinary = await makeAccessToken(regular.id, 43);
  const rejectUpload = (caller, status, code) => expectError(
    commit(caller, Buffer.from('['), 'invalid').set('Content-Length', '1048577'), status, code,
  );
  await rejectUpload(null, 401, 'UNAUTHORIZED');
  await rejectUpload(ordinary, 403, 'FORBIDDEN');
  for (const name of operations) {
    const where = { roleId: administrator.id, name };
    await RolePermission.update({ access: false }, { where });
    await rejectUpload(actor, 403, 'FORBIDDEN');
    await RolePermission.update({ access: true }, { where });
  }
  const user = await User.findByPk(42);
  await user.update({ mustChangePassword: true });
  await rejectUpload(actor, 403, 'PASSWORD_CHANGE_REQUIRED');
  await user.update({ mustChangePassword: false, isRestricted: true });
  await rejectUpload(actor, 401, 'UNAUTHORIZED');
  await user.update({ isRestricted: false, credentialVersion: 1 });
  await rejectUpload(actor, 401, 'UNAUTHORIZED');
  delete process.env.USERS_IMPORT_ENABLED;
  await rejectUpload(await makeAccessToken(administrator.id, 42), 403, 'USERS_IMPORT.DISABLED');
});

test('rejects invalid, altered, stale, expired and incorrectly bound confirmations', async () => {
  const { actor, administrator } = await fixture();
  const bytes = encode();
  const { confirmation: { token } } = await preview(actor, bytes);
  const secondActor = await makeAccessToken(administrator.id, 43);
  const before = await counts();
  const altered = token.slice(0, -1) + (token.endsWith('A') ? 'B' : 'A');
  await expectError(commit(actor, bytes), 400, 'USERS_IMPORT.INVALID_CONFIRMATION');
  await expectError(commit(actor, bytes, altered), 400, 'USERS_IMPORT.INVALID_CONFIRMATION');
  await expectError(commit(actor, Buffer.concat([Buffer.from('\ufeff'), bytes]), token), 400, 'USERS_IMPORT.INVALID_CONFIRMATION');
  await expectError(commit(secondActor, bytes, token), 400, 'USERS_IMPORT.INVALID_CONFIRMATION');
  await expectError(commit(actor, bytes, resign(token, { policyVersion: 2 })), 409, 'USERS_IMPORT.STALE_PREVIEW');
  await expectError(commit(actor, bytes, resign(token, { expiresAt: Date.now() - 1 })), 409, 'USERS_IMPORT.CONFIRMATION_EXPIRED');
  process.env.USERS_IMPORT_DEPLOYMENT_ID = 'other-synthetic-import';
  await expectError(commit(actor, bytes, token), 400, 'USERS_IMPORT.INVALID_CONFIRMATION');
  process.env.USERS_IMPORT_DEPLOYMENT_ID = 'synthetic-import';
  await User.update({ credentialVersion: 1 }, { where: { id: 42 } });
  const latest = await makeAccessToken(administrator.id, 42);
  await expectError(commit(latest, bytes, token), 400, 'USERS_IMPORT.INVALID_CONFIRMATION');
  expect(await sideEffects()).toEqual(before.slice(0, -1));
});

test('requires a fresh preview after role identity or effective grant changes and always excludes protected roles', async () => {
  const { actor, role } = await fixture();
  const bytes = encode();
  const review = await preview(actor, bytes);
  await createOperation({ roleId: role.id, name: 'VIEW_USERS_LIST', access: true });
  await expectError(commit(actor, bytes, review.confirmation.token), 409, 'USERS_IMPORT.STALE_PREVIEW');
  const next = await preview(actor, bytes);
  await Role.destroy({ where: { id: role.id } });
  const newRole = await createRole({ name: 'Distributor' });
  await expectError(commit(actor, bytes, next.confirmation.token), 409, 'USERS_IMPORT.STALE_PREVIEW');
  const third = await preview(actor, bytes);
  await createOperation({ roleId: newRole.id, name: 'BLOCK_USER', access: true });
  await expectError(commit(actor, bytes, third.confirmation.token), 409, 'USERS_IMPORT.STALE_PREVIEW');
  expect((await preview(actor, bytes)).confirmation).toBeUndefined();
  expect((await preview(actor, encode(row(0, { role: 'Administrator' })))).confirmation).toBeUndefined();
});

test.each([
  ['user', User, 'create'], ['contact', UserContact, 'bulkCreate'], ['search', UserSearch, 'create'],
  ['receipt', ImportReceipt, 'create'], ['audit', AuditLog, 'create'],
])('rolls back every write when %s persistence fails', async (label, model, method) => {
  const { actor } = await fixture();
  const bytes = encode(row(), row(1));
  const { confirmation } = await preview(actor, bytes);
  const before = await counts();
  const operation = model[method].bind(model);
  let calls = 0;
  const marker = 'synthetic-secret-error-marker';
  jest.spyOn(model, method).mockImplementation((...args) => {
    calls += 1;
    if (calls === (['receipt', 'audit'].includes(label) ? 1 : 2)) return Promise.reject(new Error(marker));
    return operation(...args);
  });
  const errorLog = jest.spyOn(logger, 'error');
  const key = randomUUID();
  const failure = await expectError(commit(actor, bytes, confirmation.token, key).set('X-Request-Id', key)
    .query({ ignored: marker }).set('Content-Disposition', `attachment; filename=${marker}`), 500, 'USERS_IMPORT.COMMIT_FAILED');
  expect(failure.headers['x-request-id']).not.toBe(key);
  expect(await counts()).toEqual(before);
  await expectError(request('receipt', actor, key), 404, 'USERS_IMPORT.RECEIPT_NOT_FOUND');
  const diagnostics = JSON.stringify([failure.body, errorLog.mock.calls]);
  expect([marker, key, confirmation.token, 'example.test', '$argon2id$'].some(value => diagnostics.includes(value))).toBe(false);
});

test('scopes receipts to the submitting actor and replays only the receipt for identical bytes', async () => {
  const { actor, administrator } = await fixture();
  const alternate = await makeAccessToken(administrator.id, 43);
  const bytes = encode();
  const { confirmation: { token } } = await preview(actor, bytes);
  const key = randomUUID();
  const first = usersImportCommitResponseSchema.parse((await commit(actor, bytes, token, key).expect(201)).body).data;
  const replay = await commit(actor, bytes, resign(token, { expiresAt: 1 }), key).expect(200);
  expect(usersImportCommitResponseSchema.parse(replay.body).data).toEqual({ receipt: first.receipt, replayed: true });
  await expectError(commit(actor, encode(row(1)), token, key), 409, 'USERS_IMPORT.IDEMPOTENCY_CONFLICT');
  await expectError(commit(actor, bytes, token), 409, 'USERS_IMPORT.USERNAME_CONFLICT');
  await expectError(request('receipt', alternate, key), 404, 'USERS_IMPORT.RECEIPT_NOT_FOUND');
  await expectError(request('receipt', null, key), 401, 'UNAUTHORIZED');
  delete process.env.USERS_IMPORT_ENABLED;
  delete process.env.USERS_IMPORT_CONFIRMATION_KEY;
  const receipt = await request('receipt', actor, key).expect(200);
  expect(usersImportReceiptResponseSchema.parse(receipt.body).data).toEqual(first.receipt);
  await expectError(commit(actor, bytes, token, key), 403, 'USERS_IMPORT.DISABLED');
  await RolePermission.update({ access: false }, { where: { roleId: administrator.id, name: 'IMPORT_USERS' } });
  await expectError(request('receipt', actor, key), 403, 'FORBIDDEN');
  expect(await ImportReceipt.count()).toBe(1);
});

test('handles concurrent duplicate requests with a single write and a single credential delivery', async () => {
  const { actor } = await fixture();
  const bytes = encode();
  const key = randomUUID();
  const { confirmation: { token } } = await preview(actor, bytes);
  const concurrent = await Promise.all([commit(actor, bytes, token, key), commit(actor, bytes, token, key)]);
  expect(concurrent.map(response => response.status).sort()).toEqual([200, 201]);
  const [first, second] = concurrent.map(response => usersImportCommitResponseSchema.parse(response.body).data);
  expect(first.receipt).toEqual(second.receipt);
  expect(concurrent.filter(response => 'credentials' in response.body.data)).toHaveLength(1);
  expect(await User.count()).toBe(2);
  expect(await ImportReceipt.count()).toBe(1);
  expect(await AuditLog.count({ where: { model: 'import_receipts' } })).toBe(1);
});

test('resolves intersecting files across actors without overwriting or leaving partial users', async () => {
  const { actor, administrator } = await fixture();
  const alternate = await makeAccessToken(administrator.id, 43);
  const left = encode(row(0), row(1), row(2));
  const right = encode(row(1), row(0), row(3));
  const [leftPreview, rightPreview] = await Promise.all([preview(actor, left), preview(alternate, right)]);
  const responses = await Promise.all([commit(actor, left, leftPreview.confirmation.token), commit(alternate, right, rightPreview.confirmation.token)]);
  expect(responses.map(response => response.status).sort()).toEqual([201, 409]);
  expect(responses.find(response => response.status === 409).body.code).toBe('ERRORS.USERS_IMPORT.USERNAME_CONFLICT');
  expect(await User.count()).toBe(5);
  expect(await UserContact.count()).toBe(15);
  expect(await UserSearch.count()).toBe(3);
  expect(await ImportReceipt.count()).toBe(1);
});

test('reconciles a commit when database acknowledgment was lost without disclosing credentials', async () => {
  const { actor } = await fixture();
  const bytes = encode();
  const key = randomUUID();
  const { confirmation: { token } } = await preview(actor, bytes);
  const qi = sequelize.getQueryInterface();
  const original = qi.commitTransaction.bind(qi);
  const audit = AuditLog.create.bind(AuditLog);
  let writeId;
  jest.spyOn(AuditLog, 'create').mockImplementation((data, options) => {
    if (data.diff.event === 'import_completed') writeId = options.transaction.id;
    return audit(data, options);
  });
  jest.spyOn(qi, 'commitTransaction').mockImplementation(async (transaction, options) => {
    await original(transaction, options);
    if (transaction.id === writeId) throw new Error('Synthetic commit acknowledgment lost');
  });
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  await expectError(commit(actor, bytes, token, key), 503, 'USERS_IMPORT.OUTCOME_UNCERTAIN');
  const lookup = await request('receipt', actor, key).expect(200);
  const replay = await commit(actor, bytes, undefined, key).expect(200);
  expect(replay.body.data).toEqual({ replayed: true, receipt: lookup.body.data });
  expect(await User.count()).toBe(2);
  expect(await ImportReceipt.count()).toBe(1);
});

test('requires dedicated configuration and rechecks malformed transport and source', async () => {
  const { actor } = await fixture();
  const bytes = encode();
  const signingKey = process.env.USERS_IMPORT_CONFIRMATION_KEY;
  process.env.USERS_IMPORT_CONFIRMATION_KEY = 'invalid';
  await expectError(upload('preview', actor, bytes), 503, 'USERS_IMPORT.CONFIRMATION_UNAVAILABLE');
  process.env.USERS_IMPORT_CONFIRMATION_KEY = signingKey;
  const emptyUpload = await request('preview', actor).set('Content-Type', 'application/json').expect(200);
  expect(emptyUpload.body.data).toMatchObject({ sourceValid: false, eligibleForConfirmation: false });
  const { confirmation: { token } } = await preview(actor, bytes);
  await expectError(commit(actor, bytes, token, 'too-short'), 400, 'USERS_IMPORT.INVALID_IDEMPOTENCY_KEY');
  await expectError(commit(actor, bytes, token).set('Content-Type', 'text/plain'), 415, 'USERS_IMPORT.UNSUPPORTED_MEDIA');
  await expectError(commit(actor, Buffer.from([0x5b, 0xc3, 0x28, 0x5d]), token), 400, 'USERS_IMPORT.INVALID_UTF8');
  const duplicateKeys = Buffer.from('[{"duplicate":0,"duplicate":1}]');
  const forInvalidBytes = resign(token, { requestDigest: createHash('sha256').update(duplicateKeys).digest('hex') });
  await expectError(commit(actor, duplicateKeys, forInvalidBytes), 422, 'USERS_IMPORT.INVALID_SOURCE');
  const badRole = encode(row(0, { role: 'Administrator' }));
  const forBadRole = resign(token, { requestDigest: createHash('sha256').update(badRole).digest('hex') });
  await expectError(commit(actor, badRole, forBadRole), 422, 'USERS_IMPORT.INVALID_SOURCE');
  await usersImportActorLimiter.delete('42');
  for (let attempt = 0; attempt < 12; attempt += 1) await usersImportActorLimiter.consume('42');
  await expectError(commit(actor, bytes, token), 429, 'TOO_MANY_ATTEMPTS').expect('Retry-After', /^\d+$/);
  expect(await User.count()).toBe(1);
  expect(await ImportReceipt.count()).toBe(0);
});

test('rechecks live grants after admission and honors a concurrently committed revocation', async () => {
  const { actor, administrator } = await fixture();
  const bytes = encode();
  const { confirmation: { token } } = await preview(actor, bytes);
  const before = await counts();
  await withLockGate(() => true, 1, async (ready, release) => {
    const response = Promise.resolve(commit(actor, bytes, token));
    try {
      await ready;
      await sequelize.transaction(transaction => RolePermission.update({ access: false }, {
        where: { roleId: administrator.id, name: 'IMPORT_USERS' }, transaction,
      }));
    } finally {
      release();
    }
    expect((await response).status).toBe(403);
  });
  expect(await sideEffects()).toEqual(before.slice(0, -1));
});

test('rolls back if the feature closes while the transaction is writing accounts', async () => {
  const { actor } = await fixture();
  const bytes = encode();
  const { confirmation: { token } } = await preview(actor, bytes);
  const before = await counts();
  const createSearch = UserSearch.create.bind(UserSearch);
  jest.spyOn(UserSearch, 'create').mockImplementation(async (...args) => {
    const search = await createSearch(...args);
    delete process.env.USERS_IMPORT_ENABLED;
    return search;
  });
  await expectError(commit(actor, bytes, token), 403, 'USERS_IMPORT.DISABLED');
  expect(await counts()).toEqual(before);
});

test('the username index resolves a create-user race after the import conflict check', async () => {
  const { actor, administrator, role } = await fixture();
  const alternate = await makeAccessToken(administrator.id, 43);
  const bytes = encode(row(0), row(1));
  const { confirmation: { token } } = await preview(actor, bytes);
  const queued = Promise.withResolvers();
  const proceed = Promise.withResolvers();
  const create = User.create.bind(User);
  jest.spyOn(User, 'create').mockImplementation(async (values, options) => {
    if (options.skipAudit && values.userName === row(1).userName) {
      queued.resolve();
      await proceed.promise;
    }
    return create(values, options);
  });
  const importing = Promise.resolve(commit(actor, bytes, token));
  let timer;
  try {
    await Promise.race([queued.promise, new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('Import did not reach the insertion boundary')), 8000);
    })]);
    await global.api.post('/api/users/create-user').set('Authorization', `Bearer ${alternate}`).send({
      id: null, userName: row(1).userName.toUpperCase(), password: 'SyntheticOriginal33', firstName: 'Ordinary',
      lastName: 'Create', patronymic: null, comment: null, roleId: role.id, isRestricted: false,
      causeOfRestriction: null, dateOfRestriction: null,
      draftAddress: { countryId: null, regionId: null, districtId: null, localityId: null },
      draftContacts: { phoneNumber: ['+12125550199'], email: ['ordinary@example.test'], whatsApp: [],
        telegramPhoneNumber: ['+12125550199'], telegramId: ['#1234567'],
        telegramNickname: [], vKontakte: [], instagram: [], facebook: [], website: [], otherContact: [] },
    }).expect(201);
  } finally {
    clearTimeout(timer);
    proceed.resolve();
  }
  const failed = await importing;
  expect(failed.status).toBe(409);
  expect(failed.body.code).toBe('ERRORS.USERS_IMPORT.USERNAME_CONFLICT');
  const users = await User.findAll({ where: { roleId: role.id } });
  expect(users.map(({ firstName }) => firstName)).toEqual(['Ordinary']);
  expect(await UserSearch.count()).toBe(1);
  expect(await ImportReceipt.count()).toBe(0);
});

test('the receipt migration creates the model structure and is rerunnable', async () => {
  const migrations = await Promise.all([
    '009b4-import-receipts.sql', '009c6-homes-import-receipts.sql', '009d3-seniors-import-receipts.sql',
    '009e3-volunteers-import-receipts.sql',
  ].map(name => readFile(new URL(`../../migrations/${name}`, import.meta.url), 'utf8')));
  const transaction = await sequelize.transaction();
  try {
    await ImportReceipt.drop({ transaction });
    for (const migration of [...migrations, ...migrations]) await sequelize.query(migration, { transaction });
    expect(await ImportReceipt.findAll({ transaction })).toEqual([]);
    const [indexes] = await sequelize.query(`SELECT indexrelid::regclass::text AS name, indisunique AS unique_key FROM pg_index
      WHERE indexrelid IN ('uq_import_receipts_entity_actor_key'::regclass, 'uq_import_receipts_homes_source'::regclass,
        'uq_import_receipts_seniors_source'::regclass, 'uq_import_receipts_volunteers_source'::regclass)
      ORDER BY name`, { transaction });
    expect(indexes).toEqual([
      'uq_import_receipts_entity_actor_key', 'uq_import_receipts_homes_source', 'uq_import_receipts_seniors_source',
      'uq_import_receipts_volunteers_source',
    ].map(name => ({ name, unique_key: true })));
  } finally {
    await transaction.rollback();
  }
});
