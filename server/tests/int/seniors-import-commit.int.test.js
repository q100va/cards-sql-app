import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { jest } from '@jest/globals';
import { seniorsImportCommitResponseSchema, seniorsImportReceiptResponseSchema } from '../../../shared/dist/schemas/seniors-import-commit.schema.js';
import { createSearchStringFor } from '../../controllers/ctrl-search-string.js';
import sequelize from '../../database.js';
import { confirmationContext, digest, issueConfirmation, verifyConfirmation } from '../../import/confirmation.js';
import { seniorsImportBinding, seniorsImportOperations } from '../../import/seniors-access.js';
import { AuditLog, HomeAddress, ImportReceipt, Region, RolePermission, Senior, SeniorImportMapping, SeniorSearch, User } from '../../models/index.js';
import { INCLUDES } from '../../routes/seniors-api.js';
import { resetKey, seniorsImportActorLimiter, seniorsImportIpLimiter } from '../../security/rate-limit.js';
import { makeAccessToken } from './factories/access-token.js';
import { createHome } from './factories/home.js';
import { createAdministrator, createRoleWithOperations } from './factories/role.js';
import { createCountry, createRegion } from './factories/toponym.js';

const actorId = 42;
const otherActorId = 43;
const key = 'fixture-seniors-commit-key';
const otherKey = 'fixture-seniors-another-key';
const flags = ['SENIORS_IMPORT_ENABLED', 'SENIORS_IMPORT_MAINTENANCE'];
const keyEnv = 'SENIORS_IMPORT_CONFIRMATION_KEY';
const deploymentEnv = 'SENIORS_IMPORT_DEPLOYMENT_ID';
const savedEnv = Object.fromEntries([...flags, keyEnv, deploymentEnv].map(name => [name, process.env[name]]));
const oid = number => number.toString(16).padStart(24, '0');
const row = (number, fields = {}) => ({
  legacyIds: [oid(number)], homeName: 'Fixture Home', region: 'Fixture Region',
  firstName: 'Synthetic', lastName: 'Resident', birthDate: '1944-02-29', gender: 'female',
  dateOfStart: '2020-01-01T08:00:00.123Z', isRestricted: false, spouseId: null, ...fields,
});
const source = (...rows) => JSON.stringify(rows, null, 2);
const counts = () => Promise.all([Senior, SeniorImportMapping, SeniorSearch, ImportReceipt, AuditLog].map(model => model.count()));

beforeEach(() => {
  for (const flag of flags) process.env[flag] = 'true';
  process.env[keyEnv] = randomBytes(32).toString('base64url');
  process.env[deploymentEnv] = 'synthetic-seniors-commit';
});

afterEach(async () => {
  for (const [name, value] of Object.entries(savedEnv)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  jest.restoreAllMocks();
  await resetKey(seniorsImportActorLimiter, String(actorId));
  await resetKey(seniorsImportActorLimiter, String(otherActorId));
  await resetKey(seniorsImportIpLimiter, '::ffff:127.0.0.1');
});

async function fixture() {
  const role = await createAdministrator(seniorsImportOperations);
  const actor = await makeAccessToken(role.id, actorId);
  const country = await createCountry({ name: 'Fixture Country' });
  const region = await createRegion({ name: 'Fixture Region', shortName: 'Fixture Region', countryId: country.id });
  const home = await createHome({ homeName: 'Fixture Home' });
  await HomeAddress.create({ homeId: home.id, countryId: country.id, regionId: region.id, isRestricted: false,
    postalCode: '123456', postalName: home.homeName, fullPostalAddress: 'Fixture address' });
  return { role, actor, home, region };
}

function post(action, actor, idempotencyKey) {
  const request = global.api.post(`/api/seniors/import/${action}`).expect('Cache-Control', 'no-store');
  if (actor) request.set('Authorization', `Bearer ${actor}`);
  if (idempotencyKey) request.set('Idempotency-Key', idempotencyKey);
  return request;
}

async function preview(actor, bytes) {
  const { body } = await post('preview', actor).set('Content-Type', 'application/json').send(bytes).expect(200);
  expect(body.data.eligibleForConfirmation).toBe(true);
  return body.data.confirmation.token;
}

function commit(actor, bytes, token, idempotencyKey = key) {
  const request = post('commit', actor, idempotencyKey).set('Content-Type', 'application/json');
  if (token) request.set('Import-Confirmation', token);
  return request.send(bytes);
}

function error(code) {
  return ({ body }) => expect(body).toMatchObject({ code: `ERRORS.SENIORS_IMPORT.${code}`, data: null });
}

test('persists prepared fields, exact legacy associations, normal search rows and a sanitized audit receipt', async () => {
  const { actor, home } = await fixture();
  const existing = await Senior.create({ homeId: home.id, firstName: 'Existing', gender: 'male' });
  const before = existing.get({ plain: true });
  const bytes = source(row(1, { legacyIds: [oid(1), oid(26).toUpperCase()], confirmedBirthDate: true, personalNoAddr: true,
    photoLink: 'https://vk.com/photo/1?size=large#fixture', dateOfConsent: '2021-04-30', dateOfExit: '2024-02-01T00:00:00.567Z',
    isRestricted: true, causeOfRestriction: 'Fixture restriction', dateOfRestriction: '2024-02-03T01:02:03.890Z',
    comment: 'Fixture private note', teacher: 'Fixture subject' }), row(2, { firstName: 'Another', birthDate: null }));
  const token = await preview(actor, bytes);
  const { body, headers } = await commit(actor, bytes, token).expect(201);
  const data = seniorsImportCommitResponseSchema.parse(body).data;
  expect(data).toMatchObject({ replayed: false, counts: { seniors: 2, mappings: 3 },
    receipt: { actorUserId: actorId, recordCount: 2, entityType: 'seniors', correlationId: headers['x-request-id'] } });

  const snapshots = await Senior.findAll({ where: { firstName: ['Synthetic', 'Another'] }, include: INCLUDES });
  const first = snapshots.find(senior => senior.firstName === 'Synthetic');
  const second = snapshots.find(senior => senior.firstName === 'Another');
  expect(first).toMatchObject({ homeId: home.id, spouseId: null, birthDate: '1944-02-29', dateOfConsent: '2021-04-30',
    dateOfStart: new Date('2020-01-01T08:00:00.123Z'), dateOfExit: new Date('2024-02-01T00:00:00.567Z'),
    dateOfRestriction: new Date('2024-02-03T01:02:03.890Z'), causeOfRestriction: 'Fixture restriction',
    confirmedBirthDate: true, personalNoAddr: true, isRestricted: true, teacher: 'Fixture subject',
    comment: 'Fixture private note', photoLink: 'https://vk.ru/photo/1?size=large#fixture' });
  expect(second).toMatchObject({ homeId: home.id, birthDate: null, dateOfExit: null, spouseId: null });
  expect((await existing.reload()).get({ plain: true })).toEqual(before);
  expect(await SeniorImportMapping.findAll({ order: [['legacyObjectId', 'ASC']], raw: true })).toEqual([
    { legacyObjectId: oid(1), seniorId: first.id }, { legacyObjectId: oid(2), seniorId: second.id },
    { legacyObjectId: oid(26), seniorId: first.id },
  ]);
  const searches = await SeniorSearch.findAll({ raw: true });
  expect(searches).toHaveLength(2);
  for (const senior of snapshots) {
    expect(searches).toContainEqual(expect.objectContaining({ seniorId: senior.id, isRestricted: false,
      content: createSearchStringFor('senior', senior) }));
  }
  const audit = await AuditLog.findAll({ where: { model: 'import_receipts', entityId: data.receipt.id } });
  expect(audit).toHaveLength(1);
  expect(audit[0]).toMatchObject({ actorUserId: actorId, correlationId: data.receipt.correlationId,
    diff: { event: 'import_completed', entityType: 'seniors', recordCount: 2, outcome: 'committed',
      policyVersion: data.receipt.policyVersion, counts: data.counts } });
  expect(JSON.stringify([data, audit])).not.toMatch(/Fixture private note|vk\.ru|legacyObjectId|idempotencyKeyDigest|requestDigest/);
});

test.each([
  [SeniorImportMapping, 'bulkCreate'], [SeniorSearch, 'bulkCreate'], [ImportReceipt, 'create'], [AuditLog, 'create'],
])('rolls back all rows when %p.%s fails', async (model, method) => {
  const { actor } = await fixture();
  const bytes = source(row(1));
  const token = await preview(actor, bytes);
  const baseline = await counts();
  const write = jest.spyOn(model, method).mockRejectedValueOnce(new Error('Synthetic persistence failure'));
  await commit(actor, bytes, token).expect(500).expect(error('COMMIT_FAILED'));
  expect(write).toHaveBeenCalled();
  expect(await counts()).toEqual(baseline);
  await post('receipt', actor, key).expect(404).expect(error('RECEIPT_NOT_FOUND'));
  await commit(actor, bytes, token).expect(201);
});

test('rejects modified bytes, stale references, tampered and expired confirmation, and missing maintenance', async () => {
  const { actor, region } = await fixture();
  const bytes = source(row(1));
  const token = await preview(actor, bytes);
  const baseline = await counts();
  await commit(actor, bytes, token, 'short').expect(400).expect(error('INVALID_IDEMPOTENCY_KEY'));
  await commit(actor, bytes + '\n', token).expect(400).expect(error('INVALID_CONFIRMATION'));
  await commit(actor, bytes, token + 'x').expect(400).expect(error('INVALID_CONFIRMATION'));
  const binding = seniorsImportBinding({ id: actorId, credentialVersion: 0 }, digest(bytes));
  const context = confirmationContext(sequelize.config, 'seniors');
  const { reviewedState } = verifyConfirmation(context, token, binding);
  const now = jest.spyOn(Date, 'now').mockReturnValue(Date.now() - 16 * 60_000);
  const expired = issueConfirmation(context, binding, reviewedState).token;
  now.mockRestore();
  await commit(actor, bytes, expired).expect(409).expect(error('CONFIRMATION_EXPIRED'));
  process.env.SENIORS_IMPORT_MAINTENANCE = 'false';
  await commit(actor, bytes, token).expect(403).expect(error('MAINTENANCE_REQUIRED'));
  process.env.SENIORS_IMPORT_MAINTENANCE = 'true';
  await Region.update({ name: 'Renamed Fixture Region' }, { where: { id: region.id } });
  await commit(actor, bytes, token).expect(409).expect(error('STALE_PREVIEW'));
  expect((await counts()).slice(0, 4)).toEqual(baseline.slice(0, 4));
});

test('requires live canonical Administrator grants and the current credential version', async () => {
  const { actor, role } = await fixture();
  const bytes = source(row(1));
  const confirmation = await preview(actor, bytes);
  const alternativeRole = await createRoleWithOperations(seniorsImportOperations, { name: 'Fixture Alternate Role' });
  const other = await makeAccessToken(alternativeRole.id, otherActorId);
  await commit(other, bytes, confirmation).expect(403);
  await post('receipt', other, key).expect(403);
  const grant = { where: { roleId: role.id, name: 'ADD_NEW_SENIOR' } };
  await RolePermission.update({ access: false }, grant);
  await commit(actor, bytes, confirmation).expect(403);
  await post('receipt', actor, key).expect(403);
  await RolePermission.update({ access: true }, grant);
  await User.update({ credentialVersion: 1 }, { where: { id: actorId } });
  await commit(actor, bytes, confirmation).expect(401);
  const current = await makeAccessToken(role.id, actorId);
  await commit(current, bytes, confirmation).expect(400).expect(error('INVALID_CONFIRMATION'));
  expect(await Senior.count()).toBe(0);
});

test('deduplicates concurrent commits, recovers with flags and signing key closed, and scopes receipts to their actor', async () => {
  const { actor, role } = await fixture();
  const otherActor = await makeAccessToken(role.id, otherActorId);
  const bytes = source(row(1));
  const [confirmation, otherConfirmation] = await Promise.all([preview(actor, bytes), preview(otherActor, bytes)]);
  const outcomes = await Promise.all([commit(actor, bytes, confirmation), commit(actor, bytes, confirmation),
    commit(otherActor, bytes, otherConfirmation, otherKey), commit(otherActor, bytes, otherConfirmation, otherKey)]);
  expect(outcomes.filter(result => result.status === 201)).toHaveLength(1);
  const winner = outcomes.findIndex(result => result.status === 201);
  const owner = winner >= 2 ? otherActor : actor;
  const nonOwner = winner >= 2 ? actor : otherActor;
  const receiptKey = winner >= 2 ? otherKey : key;
  expect(outcomes.map(result => result.status).sort()).toEqual([200, 201, 409, 409]);
  for (const result of outcomes.filter(result => result.status === 409)) error('ALREADY_IMPORTED')(result);
  const { replayed, ...saved } = seniorsImportCommitResponseSchema.parse(outcomes[winner].body).data;
  expect(replayed).toBe(false);
  expect(seniorsImportCommitResponseSchema.parse(outcomes.find(result => result.status === 200).body).data)
    .toEqual({ ...saved, replayed: true });
  for (const flag of flags) process.env[flag] = 'false';
  delete process.env[keyEnv];
  await commit(owner, bytes, undefined, receiptKey).expect(200).expect(({ body }) =>
    expect(seniorsImportCommitResponseSchema.parse(body).data).toEqual({ ...saved, replayed: true }));
  await post('receipt', owner, receiptKey).expect(200).expect(({ body }) =>
    expect(seniorsImportReceiptResponseSchema.parse(body).data).toEqual(saved));
  await post('receipt', nonOwner, receiptKey).expect(404);
  await post('receipt', owner, receiptKey).send({ unexpected: true }).expect(400).expect(error('INVALID_UPLOAD'));
  await commit(owner, bytes + '\n', undefined, receiptKey).expect(409).expect(error('IDEMPOTENCY_CONFLICT'));
  await commit(owner, bytes, undefined, 'new-fixture-senior-key').expect(403).expect(error('DISABLED'));
  process.env[deploymentEnv] = 'another-fixture-deployment';
  await post('receipt', owner, receiptKey).expect(503).expect(error('RECEIPT_NOT_VERIFIED'));
  expect((await counts()).slice(0, 4)).toEqual([1, 1, 1, 1]);
});

test('waits for a concurrent ordinary write and detects the conflicting identity after locking', async () => {
  const { actor, home } = await fixture();
  const bytes = source(row(1));
  const confirmation = await preview(actor, bytes);
  const ordinary = await sequelize.transaction();
  let pending;
  let waiting = false;
  try {
    await Senior.create({ homeId: home.id, firstName: 'Synthetic', lastName: 'Resident', birthDate: '1944-02-29',
      gender: 'female' }, { transaction: ordinary });
    pending = commit(actor, bytes, confirmation).then(result => result);
    for (let attempt = 0; attempt < 50 && !waiting; attempt++) {
      const [[result]] = await sequelize.query(`SELECT EXISTS (SELECT FROM pg_stat_activity
        WHERE datname = current_database() AND wait_event_type = 'Lock' AND query LIKE 'LOCK TABLE seniors,%') AS waiting`);
      waiting = result.waiting;
      if (!waiting) await sleep(25);
    }
  } finally {
    await ordinary.commit();
  }
  const response = await pending;
  expect(waiting).toBe(true);
  expect(response.status).toBe(409);
  error('STALE_PREVIEW')(response);
  expect((await counts()).slice(0, 4)).toEqual([1, 0, 0, 0]);
});

test('recovers an acknowledged database commit when the transaction acknowledgement is lost', async () => {
  const { actor } = await fixture();
  const bytes = source(row(1));
  const confirmation = await preview(actor, bytes);
  const create = ImportReceipt.create.bind(ImportReceipt);
  let writingTransaction;
  jest.spyOn(ImportReceipt, 'create').mockImplementation((values, options) => {
    writingTransaction = options.transaction;
    return create(values, options);
  });
  const queries = sequelize.getQueryInterface();
  const commitTransaction = queries.commitTransaction.bind(queries);
  jest.spyOn(queries, 'commitTransaction').mockImplementation(async (transaction, options) => {
    await commitTransaction(transaction, options);
    if (transaction === writingTransaction) throw new Error('Synthetic missing acknowledgement');
  });
  await commit(actor, bytes, confirmation).expect(503).expect(error('OUTCOME_UNCERTAIN'));
  await post('receipt', actor, key).expect(200).expect(({ body }) =>
    expect(seniorsImportReceiptResponseSchema.parse(body).data.counts).toEqual({ seniors: 1, mappings: 1 }));
  expect((await counts()).slice(0, 4)).toEqual([1, 1, 1, 1]);
});

test('applies the receipt migration twice against the existing receipt schema', async () => {
  const migration = await readFile(new URL('../../migrations/009d3-seniors-import-receipts.sql', import.meta.url), 'utf8');
  await sequelize.transaction(async transaction => {
    await sequelize.query(`DROP INDEX uq_import_receipts_seniors_source;
      ALTER TABLE import_receipts DROP COLUMN "seniorsEnvironment", DROP COLUMN "seniorsCounts"`, { transaction });
    for (let pass = 0; pass < 2; pass++) await sequelize.query(migration, { transaction });
    const [[result]] = await sequelize.query(`SELECT to_regclass('uq_import_receipts_seniors_source') IS NOT NULL AS present,
      to_regclass('uq_import_receipts_homes_source') IS NOT NULL AS "homesPresent"`, { transaction });
    expect(result).toEqual({ present: true, homesPresent: true });
    await expect(ImportReceipt.findAll({ transaction })).resolves.toEqual([]);
  });
});
