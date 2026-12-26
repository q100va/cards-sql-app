import { randomBytes } from 'node:crypto';
import { jest } from '@jest/globals';
import { volunteersImportCommitResponseSchema, volunteersImportReceiptResponseSchema }
  from '../../../shared/dist/schemas/volunteers-import-commit.schema.js';
import { createOutdatedSearchStringFor, createSearchStringFor } from '../../controllers/ctrl-search-string.js';
import sequelize from '../../database.js';
import { confirmationContext, digest, issueConfirmation, verifyConfirmation } from '../../import/confirmation.js';
import { volunteersImportBinding, volunteersImportOperations } from '../../import/volunteers-access.js';
import logger from '../../logging/logger.js';
import { AuditLog, ImportReceipt, RolePermission, User, Volunteer, VolunteerAddress, VolunteerContact, VolunteerCooperation,
  VolunteerInstitute, VolunteerOutdatedName, VolunteerSearch, VolunteerSubscription } from '../../models/index.js';
import { resetKey, volunteersImportActorLimiter, volunteersImportIpLimiter } from '../../security/rate-limit.js';
import { makeAccessToken } from './factories/access-token.js';
import { createAdministrator } from './factories/role.js';
import { createLocation } from './factories/toponym.js';

const actorId = 42;
const key = 'synthetic-volunteer-import-key';
const otherKey = 'another-volunteer-import-key';
const enabled = 'VOLUNTEERS_IMPORT_ENABLED';
const maintenance = 'VOLUNTEERS_IMPORT_MAINTENANCE';
const signingKey = 'VOLUNTEERS_IMPORT_CONFIRMATION_KEY';
const deployment = 'VOLUNTEERS_IMPORT_DEPLOYMENT_ID';
const savedEnv = Object.fromEntries([enabled, maintenance, signingKey, deployment].map(name => [name, process.env[name]]));
const counterModels = [Volunteer, VolunteerAddress, VolunteerContact, VolunteerOutdatedName, VolunteerInstitute,
  VolunteerCooperation, VolunteerSubscription, VolunteerSearch, ImportReceipt, AuditLog];
const state = () => Promise.all(counterModels.map(model => model.count()));
const row = (sourceRow, fields = {}) => ({
  sourceRow, firstName: 'Synthetic', patronymic: null, lastName: 'Fixture', dateOfStart: '2020-01-01T00:00:00.123Z',
  comment: null, isRestricted: false, causeOfRestriction: null, dateOfRestriction: null, address: null,
  contacts: [{ type: 'email', content: `fixture-${sourceRow}@example.test`, isRestricted: false }],
  outdatedNames: [], institutes: [], coordinators: ['fixture_coord'], publishers: [], ...fields,
});
const institute = (instituteName, isRestricted) => ({ instituteName, category: 1, isRestricted, isDeletable: !isRestricted });
const upload = (...rows) => '\uFEFF' + JSON.stringify(rows, null, 2);

beforeEach(() => {
  process.env[enabled] = 'true';
  process.env[maintenance] = 'true';
  process.env[signingKey] = randomBytes(32).toString('base64url');
  process.env[deployment] = 'volunteers-commit-fixture';
});

afterEach(async () => {
  for (const [name, value] of Object.entries(savedEnv)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  jest.restoreAllMocks();
  await resetKey(volunteersImportActorLimiter, String(actorId));
  await resetKey(volunteersImportActorLimiter, String(actorId + 1));
  await resetKey(volunteersImportIpLimiter, '::ffff:127.0.0.1');
});

async function fixture() {
  const role = await createAdministrator(volunteersImportOperations);
  const actor = await makeAccessToken(role.id, actorId);
  const relation = { firstName: 'Synthetic', lastName: 'User', roleId: role.id, password: 'unused-fixture' };
  const coordinator = await User.create({ ...relation, userName: 'Fixture_Coord' });
  const publisher = await User.create({ ...relation, userName: 'Fixture_Publisher', isRestricted: true });
  return { actor, role, coordinator, publisher };
}

function post(action, actor, idempotencyKey) {
  const request = global.api.post(`/api/volunteers/import/${action}`).expect('Cache-Control', 'no-store');
  if (actor) request.set('Authorization', `Bearer ${actor}`);
  if (idempotencyKey) request.set('Idempotency-Key', idempotencyKey);
  return request;
}

async function preview(actor, bytes) {
  const { body } = await post('preview', actor).set('Content-Type', 'application/json').send(bytes).expect(200);
  expect(body.data.eligibleForConfirmation).toBe(true);
  return body.data.confirmation.token;
}

function commit(actor, bytes, token, idempotencyKey = key, acknowledge) {
  const request = post('commit', actor, idempotencyKey).set('Content-Type', 'application/json');
  if (token) request.set('Import-Confirmation', token);
  if (acknowledge) request.set('Import-Acknowledge-Manual-Geography', acknowledge);
  return request.send(bytes);
}

const error = code => ({ body }) => expect(body).toMatchObject({ code: `ERRORS.VOLUNTEERS_IMPORT.${code}`, data: null });

test('commits the graph and search projections, and recovers durable mappings with import disabled', async () => {
  const { actor, coordinator, publisher, role } = await fixture();
  const existing = await Volunteer.create({ firstName: 'Existing volunteer' });
  const { country, region, district, locality } = await createLocation({
    country: { name: 'Fixture Country' }, region: { name: 'Fixture Region' },
    district: { name: 'Fixture District' }, locality: { name: 'Fixture Town' },
  });
  const original = row(7, { mergedSourceRows: [7, 11], isRestricted: true, causeOfRestriction: 'Synthetic reason',
    dateOfRestrictionOnImport: true, comment: 'Synthetic private note',
    address: { countryId: country.id, country: null, region: region.name, district: null, locality: locality.name },
    manualGeography: { country: null, region: null, district: null, locality: 'Unmapped Fixture' },
    contacts: [...row(7).contacts, { type: 'email', content: 'hidden@example.test', isRestricted: true }],
    outdatedNames: [{ firstName: 'Historical', patronymic: null, lastName: 'Fixture' }],
    institutes: [institute('First Institute', false), institute('Second Institute', true)], publishers: ['fixture_publisher'],
  });
  const second = row(9, { isRestricted: true, causeOfRestriction: 'Synthetic reason', dateOfRestriction: '2020-01-01' });
  const bytes = upload(original, second);
  const token = await preview(actor, bytes);
  await commit(actor, bytes, token).expect(409).expect(error('MANUAL_GEOGRAPHY_ACKNOWLEDGEMENT_REQUIRED'));
  const started = Date.now();
  const { body, headers } = await commit(actor, bytes, token, key, 'true').expect(201);
  const data = volunteersImportCommitResponseSchema.parse(body).data;
  expect(data).toMatchObject({ replayed: false, counts: { volunteers: 2, addresses: 1, contacts: 3, outdatedNames: 1, institutes: 2,
    coordinations: 2, subscriptions: 1, activeSearches: 2, restrictedSearches: 1, manualGeographies: 1,
    volunteerMappings: 3, instituteMappings: 2 }, receipt: { actorUserId: actorId, recordCount: 2, entityType: 'volunteers',
    correlationId: headers['x-request-id'] } });
  const volunteerId = data.mappings.volunteers[0].volunteerId;
  const secondId = data.mappings.volunteers[2].volunteerId;
  expect(data.mappings.volunteers).toEqual([{ sourceRow: 7, volunteerId }, { sourceRow: 11, volunteerId },
    { sourceRow: 9, volunteerId: secondId }]);
  const volunteer = await Volunteer.findByPk(volunteerId);
  expect(volunteer).toMatchObject({ firstName: original.firstName, comment: original.comment, isRestricted: true,
    causeOfRestriction: original.causeOfRestriction, dateOfStart: new Date(original.dateOfStart) });
  expect(volunteer.dateOfRestriction.getTime()).toBeGreaterThanOrEqual(started);
  expect(volunteer.dateOfRestriction.getTime()).toBeLessThanOrEqual(Date.now());
  expect((await Volunteer.findByPk(secondId)).dateOfRestriction.toISOString()).toBe('2020-01-01T00:00:00.000Z');
  expect(await existing.reload()).toMatchObject({ firstName: 'Existing volunteer' });
  expect(await VolunteerAddress.findOne({ where: { volunteerId } })).toMatchObject({
    countryId: country.id, regionId: region.id, districtId: district.id, localityId: locality.id });
  expect(await VolunteerCooperation.findOne({ where: { volunteerId } })).toMatchObject({ userId: coordinator.id });
  expect(await VolunteerSubscription.findOne({ where: { volunteerId } })).toMatchObject({ userId: publisher.id });
  const institutes = await VolunteerInstitute.findAll({ where: { volunteerId }, order: [['id', 'ASC']], raw: true });
  expect(institutes).toMatchObject(original.institutes);
  expect(data.mappings.institutes).toEqual(institutes.map(({ id }, instituteIndex) => ({ sourceRow: 7, instituteIndex, instituteId: id })));
  const contacts = await VolunteerContact.findAll({ where: { volunteerId }, order: [['id', 'ASC']], raw: true });
  expect(contacts).toMatchObject(original.contacts);
  const outdatedNames = await VolunteerOutdatedName.findAll({ where: { volunteerId }, raw: true });
  expect(outdatedNames).toMatchObject(original.outdatedNames);
  const snapshot = { ...volunteer.get({ plain: true }), institutes, contacts, outdatedNames,
    addresses: [{ country, region, district, locality, isRestricted: false }],
    cooperations: [{ user: coordinator }], subscriptions: [{ user: publisher }] };
  const searches = await VolunteerSearch.findAll({ where: { volunteerId }, order: [['isRestricted', 'ASC']], raw: true });
  expect(searches).toMatchObject([{ isRestricted: false, content: createSearchStringFor('volunteer', snapshot) },
    { isRestricted: true, content: createOutdatedSearchStringFor('volunteer', snapshot) }]);
  expect(searches[0].content).not.toMatch(/hidden@example\.test|Second Institute|Historical/);
  const audit = await AuditLog.findAll({ where: { model: 'import_receipts', entityId: data.receipt.id }, raw: true });
  expect(audit).toMatchObject([{ diff: { event: 'import_completed', recordCount: 2, counts: data.counts } }]);
  expect(JSON.stringify([data, audit])).not.toMatch(/example\.test|Synthetic private|Unmapped Fixture|requestDigest|idempotencyKeyDigest/);

  process.env[enabled] = 'false';
  process.env[maintenance] = 'false';
  delete process.env[signingKey];
  const { replayed, ...receiptData } = data;
  const recovered = await post('receipt', actor, key).expect(200);
  expect(volunteersImportReceiptResponseSchema.parse(recovered.body).data).toEqual(receiptData);
  expect((await commit(actor, bytes).expect(200)).body.data).toEqual({ ...receiptData, replayed: true });
  await commit(actor, bytes + '\n').expect(409).expect(error('IDEMPOTENCY_CONFLICT'));
  const otherActor = await makeAccessToken(role.id, actorId + 1);
  await post('receipt', otherActor, key).expect(404).expect(error('RECEIPT_NOT_FOUND'));
  await RolePermission.update({ access: false }, { where: { roleId: role.id, name: 'IMPORT_VOLUNTEERS' } });
  await post('receipt', actor, key).expect(403);
});

test.each([
  [VolunteerInstitute, 'bulkCreate'], [VolunteerSearch, 'bulkCreate'], [ImportReceipt, 'create'], [AuditLog, 'create'],
])('rolls back the graph and receipt if %p.%s fails', async (model, method) => {
  const { actor } = await fixture();
  const bytes = upload(row(1, { institutes: [institute('Synthetic Institute', false)] }));
  const token = await preview(actor, bytes);
  const before = await state();
  const errors = jest.spyOn(logger, 'error').mockImplementation(() => {});
  const write = jest.spyOn(model, method).mockRejectedValueOnce(new Error('synthetic-private-sql-value'));
  const response = await commit(actor, bytes, token).expect(500).expect(error('COMMIT_FAILED'));
  expect(write).toHaveBeenCalled();
  expect(await state()).toEqual(before);
  expect(JSON.stringify([response.body, errors.mock.calls])).not.toMatch(/synthetic-private-sql-value|example\.test/);
  await post('receipt', actor, key).expect(404).expect(error('RECEIPT_NOT_FOUND'));
  await commit(actor, bytes, token).expect(201);
});

test('checks maintenance, exact bytes, expiration, deployment, live authority and the reviewed user state', async () => {
  const { actor, coordinator, role } = await fixture();
  const bytes = upload(row(1));
  const token = await preview(actor, bytes);
  const before = await state();
  process.env[maintenance] = 'false';
  await commit(actor, bytes, token).expect(403).expect(error('MAINTENANCE_REQUIRED'));
  process.env[maintenance] = 'true';
  await commit(actor, bytes.trimStart(), token).expect(400).expect(error('INVALID_CONFIRMATION'));
  await commit(actor, bytes, token.slice(0, -1) + (token.endsWith('A') ? 'B' : 'A'))
    .expect(400).expect(error('INVALID_CONFIRMATION'));
  const user = await User.findByPk(actorId);
  const binding = volunteersImportBinding(user, digest(bytes));
  const context = confirmationContext(sequelize.config, 'volunteers');
  const { reviewedState } = verifyConfirmation(context, token, binding);
  const now = Date.now();
  const clock = jest.spyOn(Date, 'now').mockReturnValue(now - 16 * 60 * 1000);
  const expired = issueConfirmation(context, binding, reviewedState).token;
  clock.mockRestore();
  await commit(actor, bytes, expired).expect(409).expect(error('CONFIRMATION_EXPIRED'));
  process.env[deployment] = 'different-fixture-deployment';
  await commit(actor, bytes, token).expect(400).expect(error('INVALID_CONFIRMATION'));
  process.env[deployment] = 'volunteers-commit-fixture';
  await RolePermission.update({ access: false }, { where: { roleId: role.id, name: 'ADD_NEW_VOLUNTEER' } });
  await commit(actor, bytes, token).expect(403);
  await RolePermission.update({ access: true }, { where: { roleId: role.id, name: 'ADD_NEW_VOLUNTEER' } });
  await coordinator.update({ isRestricted: true }, { skipAudit: true });
  await commit(actor, bytes, token).expect(409).expect(error('STALE_PREVIEW'));
  await user.update({ credentialVersion: user.credentialVersion + 1 }, { skipAudit: true });
  await commit(actor, bytes, token).expect(401);
  await commit(await makeAccessToken(role.id, actorId), bytes, token).expect(400).expect(error('INVALID_CONFIRMATION'));
  expect(await state()).toEqual(before);
});

test('keeps mappings across insert batches and compares existing contacts by both type and content', async () => {
  const { actor } = await fixture();
  const existing = await Volunteer.create({ firstName: 'Existing volunteer' });
  const phone = '+12025550100';
  await VolunteerContact.create({ volunteerId: existing.id, type: 'whatsApp', content: phone, isRestricted: true });
  const records = Array.from({ length: 501 }, (_, index) => row(index + 1));
  records[500] = row(501, {
    contacts: [{ type: 'phoneNumber', content: phone, isRestricted: false }],
    institutes: [institute('Synthetic Institute', false)],
  });
  const bytes = upload(...records);
  const { body } = await commit(actor, bytes, await preview(actor, bytes)).expect(201);
  const { counts, mappings } = volunteersImportCommitResponseSchema.parse(body).data;
  expect(counts).toMatchObject({ volunteers: 501, institutes: 1, volunteerMappings: 501, instituteMappings: 1 });
  const { sourceRow, volunteerId } = mappings.volunteers[500];
  expect(sourceRow).toBe(501);
  expect(await VolunteerContact.findOne({ where: { volunteerId } })).toMatchObject({ type: 'phoneNumber', content: phone });
  const savedInstitute = await VolunteerInstitute.findOne({ where: { volunteerId } });
  expect(mappings.institutes).toEqual([{ sourceRow: 501, instituteIndex: 0, instituteId: savedInstitute.id }]);
});

test('serializes concurrent imports, rejects exact bytes under a different key, and accepts a later batch', async () => {
  const { actor } = await fixture();
  const bytes = upload(row(1));
  const token = await preview(actor, bytes);
  const responses = await Promise.all([commit(actor, bytes, token), commit(actor, bytes, token)]);
  expect(responses.map(result => result.status).sort()).toEqual([200, 201]);
  expect(responses[0].body.data.mappings).toEqual(responses[1].body.data.mappings);
  await commit(actor, bytes, token, otherKey).expect(409).expect(error('ALREADY_IMPORTED'));
  // The next batch may legitimately reuse its own source row number.
  const nextBytes = upload(row(1, { contacts: row(2).contacts }));
  const next = await commit(actor, nextBytes, await preview(actor, nextBytes), otherKey).expect(201);
  expect(next.body.data.mappings.volunteers[0].volunteerId).not.toBe(responses[0].body.data.mappings.volunteers[0].volunteerId);
  expect(await Volunteer.count()).toBe(2);
  expect(await ImportReceipt.count()).toBe(2);
});

test('waits for an ordinary contact write and revalidates exact stored conflicts after the lock', async () => {
  const { actor } = await fixture();
  const existing = await Volunteer.create({ firstName: 'Existing volunteer' });
  const original = row(1);
  const bytes = upload(original);
  const token = await preview(actor, bytes);
  const writer = await sequelize.transaction();
  try {
    await VolunteerContact.create({ ...original.contacts[0], volunteerId: existing.id, isRestricted: true }, { transaction: writer });
    const sql = sequelize.query.bind(sequelize);
    let reachedLock;
    const locking = new Promise(resolve => { reachedLock = resolve; });
    jest.spyOn(sequelize, 'query').mockImplementation((statement, options) => {
      if (typeof statement === 'string' && statement.startsWith('LOCK TABLE volunteers,')) reachedLock();
      return sql(statement, options);
    });
    const committing = commit(actor, bytes, token).then(result => result);
    await Promise.race([locking, committing.then(() => { throw new Error('Commit finished before locking the contact table'); })]);
    await writer.commit();
    const result = await committing;
    expect(result.status).toBe(409);
    error('STALE_PREVIEW')(result);
  } finally {
    if (!writer.finished) await writer.rollback();
  }
  expect(await Volunteer.count()).toBe(1);
  expect(await ImportReceipt.count()).toBe(0);
});

test('recovers mappings after an uncertain commit acknowledgement', async () => {
  const { actor } = await fixture();
  const bytes = upload(row(1));
  const token = await preview(actor, bytes);
  const queries = sequelize.getQueryInterface();
  const record = ImportReceipt.create.bind(ImportReceipt);
  let committedTransaction;
  jest.spyOn(ImportReceipt, 'create').mockImplementation((data, options) => {
    committedTransaction = options.transaction;
    return record(data, options);
  });
  const finish = queries.commitTransaction.bind(queries);
  jest.spyOn(queries, 'commitTransaction').mockImplementation(async (transaction, options) => {
    await finish(transaction, options);
    if (transaction === committedTransaction) throw new Error('synthetic acknowledgement failure');
  });
  await commit(actor, bytes, token).expect(503).expect(error('OUTCOME_UNCERTAIN'));
  const { body } = await post('receipt', actor, key).expect(200);
  const { mappings } = volunteersImportReceiptResponseSchema.parse(body).data;
  expect(mappings.volunteers).toEqual([{ sourceRow: 1, volunteerId: (await Volunteer.findOne()).id }]);
  expect(await ImportReceipt.count()).toBe(1);
});
