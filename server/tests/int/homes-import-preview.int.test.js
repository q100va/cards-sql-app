import { jest } from '@jest/globals';
import { randomBytes, randomUUID } from 'node:crypto';
import { defaultHomesImportLimits } from '../../../shared/dist/schemas/homes-import.schema.js';
import { homesImportCommitResponseSchema, homesImportReceiptResponseSchema } from '../../../shared/dist/schemas/homes-import-commit.schema.js';
import { homesImportPreviewResponseSchema } from '../../../shared/dist/schemas/homes-import-preview.schema.js';
import sequelize from '../../database.js';
import { normalizeToponymName } from '../../controllers/correct-toponym-name.js';
import { confirmationContext, digest, issueConfirmation, verifyConfirmation } from '../../import/confirmation.js';
import { homesImportBinding, homesImportOperations } from '../../import/homes-access.js';
import { withCatalogueWrite } from '../../import/catalogue-write-fence.js';
import logger from '../../logging/logger.js';
import { HOMES_IMPORT_PREVIEW_PATH as path } from '../../logging/request-path.js';
import {
  AuditLog, Country, District, Home, HomeAddress, HomeContact, HomeCoordination, HomeOutdatedName, HomeSearch, HomeUpdateDate,
  ImportReceipt, Locality, Partner, PartnerContact, PartnerOutdatedName, PartnerSearch,
  Region, RolePermission, User,
} from '../../models/index.js';
import { homesImportActorLimiter, homesImportIpLimiter, resetKey } from '../../security/rate-limit.js';
import { makeAccessToken } from './factories/access-token.js';
import { createAdministrator, createRoleWithOperations } from './factories/role.js';

const actorId = 42;
const watchedModels = [Home, HomeAddress, HomeContact, HomeCoordination, HomeOutdatedName, HomeSearch, HomeUpdateDate,
  Partner, PartnerContact, PartnerSearch, ImportReceipt, AuditLog];
const envKeys = ['HOMES_IMPORT_ENABLED', 'HOMES_IMPORT_MAINTENANCE', 'HOMES_IMPORT_CONFIRMATION_KEY',
  'HOMES_IMPORT_DEPLOYMENT_ID'];
const originalEnv = Object.fromEntries(envKeys.map(key => [key, process.env[key]]));
const oid = number => number.toString(16).padStart(24, '0');
const partnerEmail = 'private-partner@example.test';

function row(number = 1, extra = {}) {
  const { address, ...fields } = extra;
  return {
    id: oid(number), homeName: `HOME_${number}`, officialName: 'Synthetic facility',
    noAddress: false, specialHome: false, acceptableForSchool: false, isActive: true,
    updateDates: ['2025-03-13T00:00:00.000Z'], ...fields,
    address: { countryId: 143, region: 'Region', district: 'District', locality: 'Locality', postalCode: '012345',
      postalAddressPart: 'Building 4', postalName: 'Synthetic facility', ...address },
  };
}

function partner(id = 'one', extra = {}) {
  return { id, firstName: 'Anna', position: 'Director', affiliation: 2, dateOfStart: '2025-03-13T00:00:00.000Z',
    contacts: [{ type: 'email', content: partnerEmail }], ...extra };
}

const relationship = (number, partnerId = 'one') => ({ homeId: oid(number), partnerId });
const source = (homes = [row()], partners = [], relationships = []) => JSON.stringify({ version: 1, homes, partners, relationships });

beforeEach(() => {
  process.env.HOMES_IMPORT_ENABLED = 'true';
  delete process.env.HOMES_IMPORT_MAINTENANCE;
  process.env.HOMES_IMPORT_CONFIRMATION_KEY = randomBytes(32).toString('base64url');
  process.env.HOMES_IMPORT_DEPLOYMENT_ID = 'synthetic-homes-preview';
});

afterEach(async () => {
  for (const key of envKeys) {
    if (originalEnv[key] === undefined) delete process.env[key];
    else process.env[key] = originalEnv[key];
  }
  jest.restoreAllMocks();
  await resetKey(homesImportActorLimiter, String(actorId));
  await resetKey(homesImportIpLimiter, '::ffff:127.0.0.1');
});

async function administrator(permissions = homesImportOperations, { author = true } = {}) {
  const role = await createAdministrator(permissions);
  if (author) await makeAccessToken(role.id, 1);
  return { token: await makeAccessToken(role.id, actorId), role };
}

async function geography() {
  await Country.create({ id: 143, name: 'Россия' });
  const region = await Region.create({ name: 'Region', shortName: 'Region', countryId: 143 });
  const district = await District.create({ name: 'District', shortName: 'District', postName: 'Postal District',
    shortPostName: 'Postal District', regionId: region.id });
  const locality = await Locality.create({ name: 'Locality', shortName: 'Postal Locality', districtId: district.id });
  return { region, district, locality };
}

function upload(token, bytes = '[]', suffix = '', type = 'application/json', encoding) {
  const request = global.api.post(path + suffix).set('Content-Type', type).expect('Cache-Control', 'no-store');
  if (token) request.set('Authorization', 'Bearer ' + token);
  if (encoding) request.set('Content-Encoding', encoding);
  if (Buffer.isBuffer(bytes)) request.serialize(value => value);
  return request.send(bytes);
}

async function preview(token, bytes, suffix = '', language = 'en') {
  const response = await upload(token, bytes, suffix).set('x-lang', language).expect(200);
  return homesImportPreviewResponseSchema.parse(response.body).data;
}

function commit(token, bytes, confirmation, key = importKey) {
  const request = recovery('commit', token, key).set('Content-Type', 'application/json');
  if (confirmation) request.set('Import-Confirmation', confirmation);
  if (Buffer.isBuffer(bytes)) request.serialize(value => value);
  return request.send(bytes);
}

const importKey = 'test_idempotency_key_01';
const otherKey = 'test_idempotency_key_02';
function recovery(action, token, key = importKey) {
  const request = global.api.post('/api/homes/import/' + action).set('Idempotency-Key', key).expect('Cache-Control', 'no-store');
  if (token) request.set('Authorization', 'Bearer ' + token);
  return request;
}

function expectCode(request, status, code) {
  return request.expect(status).expect(({ body }) => {
    expect(body).toMatchObject({ code, data: null });
  });
}

function claims(data, bytes) {
  return verifyConfirmation(confirmationContext(sequelize.config, 'homes'), data.confirmation.token,
    homesImportBinding({ id: actorId, credentialVersion: 0 }, digest(bytes)));
}

test('requires authentication before processing an oversized upload', async () => {
  const oversize = String(defaultHomesImportLimits.maxBytes + 1);
  await upload(null, '[').set('Content-Length', oversize).expect(401);
  const { token } = await administrator(['ADD_NEW_HOME']);
  await upload(token, '[').set('Content-Length', oversize).expect(403);
});

test.each(homesImportOperations)('denies a canonical Administrator missing %s', async omitted => {
  const { token } = await administrator(homesImportOperations.filter(code => code !== omitted));
  await upload(token, '[').expect(403).expect(({ body }) => expect(body.code).toBe('ERRORS.FORBIDDEN'));
});

test('denies stale grants held by a non-Administrator', async () => {
  const role = await createRoleWithOperations(homesImportOperations);
  await upload(await makeAccessToken(role.id, actorId), source()).expect(403);
});

test('rechecks grants in the snapshot even if preflight returned them', async () => {
  const { token, role } = await administrator();
  const bytes = source();
  const find = RolePermission.findAll.bind(RolePermission);
  let revoked = false;
  jest.spyOn(RolePermission, 'findAll').mockImplementation(async options => {
    const found = await find(options);
    if (!options.transaction && options.attributes?.length === 1 && options.attributes[0] === 'name' && !revoked) {
      revoked = true;
      await RolePermission.update({ access: false }, { where: { roleId: role.id, name: 'EDIT_PARTNER' } });
    }
    return found;
  });
  await upload(token, bytes).expect(403).expect(({ body }) => expect(body.code).toBe('ERRORS.FORBIDDEN'));
  expect(revoked).toBe(true);
});

test.each([
  [{ isRestricted: true }, 401, 'ERRORS.UNAUTHORIZED'],
  [{ credentialVersion: 1 }, 401, 'ERRORS.UNAUTHORIZED'],
  [{ mustChangePassword: true }, 403, 'ERRORS.PASSWORD_CHANGE_REQUIRED'],
])('rechecks current identity and password state for %j', async (fields, status, code) => {
  const { token } = await administrator();
  await User.update(fields, { where: { id: actorId } });
  await upload(token).expect(status).expect(({ body }) => expect(body).toMatchObject({ code, data: null }));
});

test('keeps the preview gated and rejects unknown Homes import routes', async () => {
  const { token } = await administrator();
  delete process.env.HOMES_IMPORT_ENABLED;
  await upload(token, '[').expect(403).expect(({ body }) => expect(body.code).toBe('ERRORS.HOMES_IMPORT.DISABLED'));
  for (const action of ['unknown', 'preview/extra']) {
    await global.api.post(`/api/homes/import/${action}`).set('Authorization', 'Bearer ' + token)
      .set('Content-Type', 'application/json').send('[').expect(404).expect('Cache-Control', 'no-store');
  }
});

test('enforces transport and pagination limits and keeps transport errors private', async () => {
  const { token } = await administrator();
  await upload(token, '[]', '', 'text/plain').expect(415);
  await upload(token, '[]', '', 'application/json', 'gzip').expect(415);
  await upload(token, Buffer.from([0xff, 0xfe])).expect(400).expect(({ body }) => {
    expect(body).toMatchObject({ code: 'ERRORS.HOMES_IMPORT.INVALID_UTF8', data: null });
  });
  await upload(token, 'x'.repeat(defaultHomesImportLimits.maxBytes + 1)).expect(413);
  await upload(token, '[]', '?homeOffset=-1').expect(422).expect(({ body }) => expect(body.data).toBeNull());
  await upload(token, '[]', '?homeOffset=0&homeOffset=2').expect(422);
  await upload(token, '[]', '?resolutionFile=do-not-log@example.test').expect(422);
});

test.each([
  ['[', 'IMPORT.INVALID_JSON'], ['{}', 'HOMES_IMPORT.INVALID_PACKAGE'], [source([]), 'IMPORT.EMPTY_ARRAY'],
  ['[{"homeName":"a","homeName":"b"}]', 'IMPORT.DUPLICATE_KEY'],
  ['['.repeat(17) + '0' + ']'.repeat(17), 'IMPORT.NESTING_LIMIT'],
  [source(Array.from({ length: 1001 }, () => ({}))), 'IMPORT.RECORD_LIMIT'],
])('reports a whole-file failure for %s', async (bytes, code) => {
  const { token } = await administrator();
  const result = await preview(token, bytes);
  expect(result.databaseValidation).toBe('not_checked');
  expect(result.blockingIssues).toContainEqual(expect.objectContaining({ code, field: null, members: [] }));
  expect(result.confirmation).toBeUndefined();
});

test('checks all models in one bounded read-only snapshot and returns accurate counts and masked occurrences', async () => {
  const { token } = await administrator();
  const { region, district, locality } = await geography();
  const bytes = source([
    row(1, { contacts: [{ type: 'website', content: 'https://private.example.test/path' },
      { type: 'email', content: 'office@example.test' }, { type: 'email', content: 'OFFICE@example.test' }],
      outdatedNames: ['Historic facility'], updateDates: ['2024-02-01T00:00:00.000Z', '2025-03-13T00:00:00.000Z'] }),
    row(2, { isActive: false }), row(3, { homeName: 'ВИШНЕВКА' }),
  ], [partner()], [relationship(1), relationship(2)]);
  const before = await Promise.all(watchedModels.map(model => model.count()));
  const find = Home.findAll.bind(Home);
  let snapshot;
  jest.spyOn(Home, 'findAll').mockImplementation(async options => {
    snapshot = options.transaction;
    const [[state]] = await sequelize.query(`SELECT current_setting('transaction_read_only') AS "readOnly",
      current_setting('transaction_isolation') AS isolation, current_setting('statement_timeout') AS timeout`, { transaction: snapshot });
    expect(state).toEqual({ readOnly: 'on', isolation: 'repeatable read', timeout: '5s' });
    return find(options);
  });
  const reads = [Country, Region, District, Locality, Partner, PartnerContact].map(model => jest.spyOn(model, 'findAll'));
  reads.push(jest.spyOn(ImportReceipt, 'findOne'));
  const result = await preview(token, bytes);
  for (const read of reads) {
    expect(read).toHaveBeenCalledTimes(1);
    expect(read.mock.calls[0][0].transaction).toBe(snapshot);
  }
  expect(result.source).toMatchObject({ sourceValid: true, totalRecords: 3, eligibleRecords: 3,
    eligibleForWriteRecords: 3, validRecords: 3, invalidRecords: 0, activeHomes: 2, restrictedHomes: 1, exclusions: [] });
  expect(result.counts).toEqual({ homes: 3, addresses: 3, homeContacts: 2, outdatedNames: 1, updateDates: 4,
    partners: 1, newPartners: 1, reusedPartners: 0, partnerContacts: 1, coordinations: 2 });
  expect(result.homes[0]).toMatchObject({ source: { row: 1, legacyOid: oid(1) }, geography: { status: 'resolved',
    references: { countryId: 143, regionId: region.id, districtId: district.id, localityId: locality.id },
    fullPostalAddress: '012345, Region, Postal District, Postal Locality, Building 4, Synthetic facility' },
    contacts: [{ type: 'website', field: 'contacts.0', masked: '••••' }, { type: 'email', field: 'contacts.1', masked: '••••' }],
  });
  expect(result.homes[0].outdatedNames).toEqual(['Historic facility']);
  expect(result.homes[0].updateDates.map(({ isLatest }) => isLatest)).toEqual([false, true]);
  expect(result.partners[0]).toMatchObject({ decision: 'new', existingPartnerId: null,
    contacts: [{ type: 'email', masked: '••••' }], homeLinks: [{ legacyOid: oid(1), slots: [] }, { legacyOid: oid(2), slots: [] }] });
  expect(result.warnings.map(entry => entry.code)).toEqual(expect.arrayContaining([
    'HOMES_IMPORT.DUPLICATE_CONTACT',
  ]));
  expect(claims(result, bytes).reviewedState).toMatch(/^[a-f0-9]{64}$/);
  expect(JSON.stringify(result)).not.toMatch(/@example\.test|https:\/\/private|Анна/);
  expect(await Promise.all(watchedModels.map(model => model.count()))).toEqual(before);
});

test('keeps the review hash stable across pages and language and invalidates it for changed live references or exact upload bytes', async () => {
  const { token } = await administrator();
  const { district } = await geography();
  const bytes = source(Array.from({ length: 51 }, (_, index) => row(index + 1, index === 0 ? {
    contacts: [{ type: 'email', content: 'office@example.test' }, { type: 'email', content: 'OFFICE@example.test' }],
  } : {})));
  const first = await preview(token, bytes);
  const second = await preview(token, bytes, '?homeOffset=50&issueOffset=0', 'ru');
  expect(first.pagination.homes).toEqual({ offset: 0, limit: 50, total: 51 });
  expect(second.homes.map(home => home.source.row)).toEqual([51]);
  expect(second.counts).toEqual(first.counts);
  expect(second.warnings[0].message).not.toEqual(first.warnings[0].message);
  expect(claims(second, bytes).reviewedState).toBe(claims(first, bytes).reviewedState);
  await district.update({ shortPostName: 'Changed postal rendering' });
  const changed = await preview(token, bytes);
  expect(claims(changed, bytes).reviewedState).not.toBe(claims(first, bytes).reviewedState);
  const otherBytes = bytes + '\n';
  const stale = await preview(token, otherBytes);
  expect(claims(stale, otherBytes).reviewedState).not.toBe(claims(changed, bytes).reviewedState);
  expect(() => claims(first, otherBytes)).toThrow();
});

test('requires explicit partner reuse and rechecks existing partners and restricted home names dynamically', async () => {
  const { token } = await administrator();
  await geography();
  const incoming = partner('one', { firstName: 'Anna', lastName: 'Kim', contacts: [
    { type: 'email', content: partnerEmail }, { type: 'whatsApp', content: '+79001234567' },
  ] });
  const createBytes = source([row()], [incoming], [relationship(1)]);
  expect((await preview(token, createBytes)).counts).toMatchObject({ newPartners: 1, reusedPartners: 0, partnerContacts: 2 });
  const stored = await Partner.create({ firstName: 'Anna', lastName: 'Kim', affiliation: 3, position: 'Existing position',
    dateOfStart: '2001-01-01T00:00:00Z' });
  await PartnerContact.create({ partnerId: stored.id, type: 'email', content: partnerEmail });
  const conflict = await preview(token, createBytes);
  expect(conflict.eligibleForConfirmation).toBe(false);
  expect(conflict.blockingIssues).toContainEqual(expect.objectContaining({ code: 'HOMES_PARTNERS.IDENTITY_REVIEW_REQUIRED' }));
  const bytes = source([row()], [{ ...incoming, existingPartnerId: stored.id }], [relationship(1)]);
  const reuse = await preview(token, bytes);
  expect(reuse.counts).toMatchObject({ newPartners: 0, reusedPartners: 1, partnerContacts: 1 });
  expect(reuse.partners[0]).toMatchObject({ existingPartnerId: stored.id, position: 'Existing position', contacts: [{ type: 'whatsApp' }] });
  await Home.create({ homeName: 'HOMEA1', officialName: 'Underscore is literal' });
  expect((await preview(token, bytes)).eligibleForConfirmation).toBe(true);
  const collision = await Home.create({ homeName: ' home_1 ', officialName: 'Restricted facility', isRestricted: true });
  const blocked = await preview(token, bytes);
  expect(blocked.blockingIssues).toContainEqual(expect.objectContaining({ code: 'HOMES_PREVIEW.HOME_NAME_EXISTS', existingHomeIds: [collision.id] }));
  expect(blocked.confirmation).toBeUndefined();
});

test('keeps independent geography visible for invalid rows and reports skipped geographic steps', async () => {
  const { token } = await administrator();
  await geography();
  const bytes = source([
    row(1, { contact: 'ORPHAN_PRIVATE@example.test', note: 'IGNORED_PRIVATE' }),
    row(2, { address: { district: 'Missing District' } }), row(3, { address: { locality: undefined } }),
  ]);
  const result = await preview(token, bytes);
  expect(result.confirmation).toBeUndefined();
  expect(result.source).toMatchObject({ sourceValid: false, eligibleForWriteRecords: 0, unresolvedRecords: 3 });
  expect(result.homes.map(home => home.geography.status)).toEqual(['resolved', 'unresolved', 'skipped']);
  expect(result.homes[1].geography.checks.locality).toBe('skipped');
  expect(result.blockingIssues).toContainEqual(expect.objectContaining({ code: 'IMPORT.UNSUPPORTED_FIELD',
    members: [{ row: 1, homeName: 'HOME_1', legacyOid: oid(1) }] }));
  expect(result.blockingIssues).toContainEqual(expect.objectContaining({ code: 'HOMES_GEOGRAPHY.MISSING_DISTRICT' }));
  expect(JSON.stringify(result)).not.toMatch(/ORPHAN_PRIVATE|IGNORED_PRIVATE/);
});

test('reports a missing historical update author and blocks a committed source digest', async () => {
  const { token } = await administrator(homesImportOperations, { author: false });
  await geography();
  const bytes = source();
  await ImportReceipt.bulkCreate([digest(bytes), 'b'.repeat(64)].map((requestDigest, index) => ({
    id: randomUUID(), entityType: 'homes', actorUserId: actorId, idempotencyKeyDigest: String(index).repeat(64),
    requestDigest, completedAt: new Date(), policyVersion: 1, recordCount: 1, correlationId: randomUUID(),
  })));
  const blocked = await preview(token, bytes);
  expect(blocked.blockingIssues.map(entry => entry.code)).toEqual([
    'HOMES_PREVIEW.SOURCE_ALREADY_IMPORTED', 'HOMES_PREVIEW.UPDATE_AUTHOR_MISSING',
  ]);
  expect(blocked.confirmation).toBeUndefined();
});

test('accepts only the supported package version and blocks invalid relationship targets', async () => {
  const { token } = await administrator();
  await geography();
  const wrongVersion = { ...JSON.parse(source()), version: 2 };
  const unsupported = await preview(token, JSON.stringify(wrongVersion));
  expect(unsupported.blockingIssues).toContainEqual(expect.objectContaining({ code: 'HOMES_IMPORT.INVALID_PACKAGE' }));
  const missing = await preview(token, source([row()], [], [relationship(1)]));
  expect(missing.blockingIssues).toContainEqual(expect.objectContaining({ code: 'HOMES_PARTNERS.INVALID_RELATIONSHIP' }));
  expect(missing.confirmation).toBeUndefined();
});

test('rate limits the actor independently of upload validation', async () => {
  const { token } = await administrator();
  for (let index = 0; index < 12; index++) await upload(token, '[]', '?invalid=1').expect(422);
  await upload(token).expect(429).expect('Retry-After', /\d/);
});

test('sanitizes a database exception, request metadata and correlation headers', async () => {
  const { token } = await administrator();
  const bytes = source();
  jest.spyOn(Country, 'findAll').mockRejectedValue(new Error('PRIVATE_SQL with ' + partnerEmail));
  const log = jest.spyOn(logger, 'error').mockImplementation(() => {});
  await upload(token, bytes).set('X-Correlation-Id', 'PRIVATE_CORRELATION').expect(500).expect(({ body }) => {
    expect(body).toMatchObject({ code: 'ERRORS.HOMES_IMPORT.PREVIEW_FAILED', data: null });
    expect(body.correlationId).not.toBe('PRIVATE_CORRELATION');
  });
  expect(JSON.stringify(log.mock.calls)).not.toMatch(/PRIVATE_SQL|PRIVATE_CORRELATION|private-partner|000000000000000000000001/);
});

async function prepareCommit(bytes = source([row()], [partner()], [relationship(1)]), permissions = homesImportOperations) {
  const actor = await administrator(permissions);
  const refs = await geography();
  return {
    ...actor, ...refs, bytes,
    async confirmation() {
      const proposal = await preview(actor.token, bytes);
      expect(proposal.blockingIssues).toEqual([]);
      return proposal.confirmation.token;
    },
  };
}

function rowCounts() {
  return Promise.all(watchedModels.map(model => model.count()));
}

test('commits the graph, preserves reused Partner scalars, refreshes searches and recovers the receipt', async () => {
  const reused = await Partner.create({ firstName: 'Анна', lastName: 'Ким', affiliation: 3, position: 'Existing position',
    comment: 'Existing note', dateOfStart: '2001-01-01T00:00:00Z' });
  const fixture = await prepareCommit(source([
    row(7, { isActive: false, noAddress: true, specialHome: true, acceptableForSchool: true, outdatedNames: ['Historical seven'],
      officialName: 'Current seven', contacts: [{ type: 'email', content: 'home-seven@example.test' }],
      address: { postalAddressPart: null }, updateDates: ['2020-04-09T00:00:00.000Z', '2025-02-02T01:23:45.789Z'] }), row(3),
  ], [partner('one', { firstName: 'Анна', lastName: 'Ким', existingPartnerId: reused.id, contacts: [
    { type: 'email', content: partnerEmail }, { type: 'whatsApp', content: '+79001234567' },
  ] }), partner('two', { firstName: 'Борис', dateOfStart: '2020-04-09T00:00:00.000Z',
    contacts: [{ type: 'email', content: 'boris@example.test' }] })],
  [relationship(7), relationship(7, 'two'), relationship(3, 'two')]));
  await PartnerContact.create({ partnerId: reused.id, type: 'email', content: partnerEmail });
  await PartnerOutdatedName.create({ partnerId: reused.id, firstName: 'Former partner name' });
  const existing = await Home.create({ homeName: 'Existing home', officialName: 'Existing facility' });
  await HomeCoordination.create({ homeId: existing.id, partnerId: reused.id, isRestricted: true });
  const original = await Partner.findByPk(reused.id, { raw: true });
  const auditBefore = await AuditLog.count();
  const confirmation = await fixture.confirmation();
  const result = homesImportCommitResponseSchema.parse((await commit(fixture.token, fixture.bytes, confirmation).expect(201)).body).data;
  expect(result).toMatchObject({ replayed: false, counts: { homes: 2, addresses: 2, homeContacts: 1, outdatedNames: 1, updateDates: 3,
    newPartners: 1, reusedPartners: 1, partnerContacts: 2, coordinations: 3, homeSearchRows: 5, partnerSearchRows: 3, exclusions: 0 } });
  expect(JSON.stringify(result)).not.toMatch(/example\.test|legacyOid|sourceSha256|homesEnvironment/);
  const storedReceipt = await ImportReceipt.findByPk(result.receipt.id, { raw: true });
  expect(storedReceipt).toMatchObject({ requestDigest: digest(fixture.bytes), homesCounts: result.counts });
  expect(JSON.stringify(storedReceipt)).not.toMatch(/example\.test|legacyOid|HOME_7|homeId/);
  expect(await Partner.findByPk(reused.id, { raw: true })).toEqual(original);

  delete process.env.HOMES_IMPORT_ENABLED;
  delete process.env.HOMES_IMPORT_MAINTENANCE;
  delete process.env.HOMES_IMPORT_CONFIRMATION_KEY;
  expect(homesImportCommitResponseSchema.parse((await commit(fixture.token, fixture.bytes).expect(200)).body).data)
    .toEqual({ ...result, replayed: true });
  expect(homesImportReceiptResponseSchema.parse((await recovery('receipt', fixture.token).expect(200)).body).data)
    .toEqual({ receipt: result.receipt, counts: result.counts });
  await expectCode(commit(fixture.token, fixture.bytes + '\n'), 409, 'ERRORS.HOMES_IMPORT.IDEMPOTENCY_CONFLICT');
  const home = await Home.findOne({ where: { homeName: 'HOME_7' }, raw: true });
  expect(await Home.count({ where: { homeName: 'HOME_3' } })).toBe(1);
  expect(home).toMatchObject({ officialName: 'Current seven', noAddress: true, specialHome: true, acceptableForSchool: true,
    isRestricted: true, isClose: false, dateOfClose: null, causeOfRestriction: 'прекратили обновлять списки',
    dateOfStart: new Date('2020-04-09T00:00:00Z'), dateOfRestriction: new Date('2025-12-31T00:00:00Z') });
  expect(await HomeAddress.findOne({ where: { homeId: home.id }, raw: true })).toMatchObject({
    postalCode: '012345', postalAddressPart: null, isRestricted: false, isRecoverable: true, countryId: 143,
    regionId: fixture.region.id, districtId: fixture.district.id, localityId: fixture.locality.id,
  });
  expect(await HomeContact.findOne({ where: { homeId: home.id }, raw: true }))
    .toMatchObject({ type: 'email', content: 'home-seven@example.test', isRestricted: false });
  expect(await HomeOutdatedName.findOne({ where: { homeId: home.id }, raw: true })).toMatchObject({ officialName: 'Historical seven' });
  expect(await HomeUpdateDate.findAll({ where: { homeId: home.id }, attributes: ['date', 'userId', 'isLatest'], order: [['date', 'ASC']], raw: true }))
    .toEqual([{ date: new Date('2020-04-09T00:00:00Z'), userId: 1, isLatest: false },
      { date: new Date('2025-02-02T01:23:45.789Z'), userId: 1, isLatest: true }]);
  const createdPartner = await Partner.findOne({ where: { firstName: 'Борис' }, raw: true });
  expect(createdPartner.dateOfStart).toEqual(new Date('2020-04-09T00:00:00Z'));
  expect(await HomeCoordination.findAll({ where: { homeId: home.id }, attributes: ['partnerId', 'isRestricted', 'isRecoverable'],
    order: [['partnerId', 'ASC']], raw: true })).toEqual([reused.id, createdPartner.id].map(partnerId => ({ partnerId, isRestricted: false, isRecoverable: true })));
  expect(await PartnerContact.findAll({ where: { partnerId: reused.id }, attributes: ['type', 'content'], order: [['id', 'ASC']], raw: true }))
    .toEqual([{ type: 'email', content: partnerEmail }, { type: 'whatsApp', content: '+79001234567' }]);
  const search = (model, where) => model.findOne({ where, raw: true }).then(result => result.content);
  expect(await search(HomeSearch, { homeId: home.id, isRestricted: false })).toMatch(/HOME_7.*2025-02-02.*home-seven@example\.test/);
  expect(await search(HomeSearch, { homeId: home.id, isRestricted: true })).toContain('Historical seven');
  expect(await search(HomeSearch, { homeId: existing.id, isRestricted: true })).toContain('+79001234567');
  expect(await search(PartnerSearch, { partnerId: createdPartner.id, isRestricted: false })).toMatch(/boris@example\.test.*HOME_3 Region.*HOME_7 Region/);
  expect(await search(PartnerSearch, { partnerId: reused.id, isRestricted: true })).toMatch(/Former partner name.*Existing home/);
  const audit = await AuditLog.findOne({ where: { entityId: result.receipt.id }, raw: true });
  expect(await AuditLog.count()).toBe(auditBefore + 1);
  expect(audit).toMatchObject({ actorUserId: actorId, correlationId: result.receipt.correlationId, diff: { event: 'import_completed',
    entityType: 'homes', outcome: 'committed', recordCount: 2, counts: result.counts, policyVersion: result.receipt.policyVersion } });
  expect(JSON.stringify(audit)).not.toMatch(/example\.test|HOME_7|79001234567|legacyOid|sourceSha256/);

  const otherActor = await makeAccessToken(fixture.role.id, 43);
  await expectCode(recovery('receipt', otherActor), 404, 'ERRORS.HOMES_IMPORT.RECEIPT_NOT_FOUND');
  await expectCode(recovery('receipt', null), 401, 'ERRORS.UNAUTHORIZED');
  await RolePermission.update({ access: false }, { where: { roleId: fixture.role.id, name: 'EDIT_PARTNER' } });
  await expectCode(recovery('receipt', fixture.token), 403, 'ERRORS.FORBIDDEN');
});

test('rejects changed bytes, tampering, expired claims, policy or environment drift and a different actor', async () => {
  const fixture = await prepareCommit();
  const token = await fixture.confirmation();
  const baseline = await rowCounts();
  const context = confirmationContext(sequelize.config, 'homes');
  const binding = homesImportBinding({ id: actorId, credentialVersion: 0 }, digest(fixture.bytes));
  const { reviewedState } = verifyConfirmation(context, token, binding);
  const tampered = token.slice(0, -1) + (token.endsWith('A') ? 'B' : 'A');
  await expectCode(commit(fixture.token, fixture.bytes, tampered), 400, 'ERRORS.HOMES_IMPORT.INVALID_CONFIRMATION');
  await expectCode(commit(fixture.token, fixture.bytes + '\n', token), 400, 'ERRORS.HOMES_IMPORT.INVALID_CONFIRMATION');
  const oldPolicy = issueConfirmation(context, { ...binding, policyVersion: binding.policyVersion - 1 }, reviewedState);
  await expectCode(commit(fixture.token, fixture.bytes, oldPolicy.token), 409, 'ERRORS.HOMES_IMPORT.STALE_PREVIEW');
  const clock = jest.spyOn(Date, 'now').mockReturnValue(Date.now() - 16 * 60 * 1000);
  const expired = issueConfirmation(context, binding, reviewedState);
  clock.mockRestore();
  await expectCode(commit(fixture.token, fixture.bytes, expired.token), 409, 'ERRORS.HOMES_IMPORT.CONFIRMATION_EXPIRED');
  const otherActor = await makeAccessToken(fixture.role.id, 43);
  const beforeWrongActor = await rowCounts();
  await expectCode(commit(otherActor, fixture.bytes, token), 400, 'ERRORS.HOMES_IMPORT.INVALID_CONFIRMATION');
  process.env.HOMES_IMPORT_DEPLOYMENT_ID = 'different-deployment';
  await expectCode(commit(fixture.token, fixture.bytes, token), 400, 'ERRORS.HOMES_IMPORT.INVALID_CONFIRMATION');
  expect(await rowCounts()).toEqual(beforeWrongActor);
  expect((await rowCounts()).slice(0, -1)).toEqual(baseline.slice(0, -1));
});

test.each([
  ['historical author', () => User.destroy({ where: { id: 1 } })],
  ['geographic rendering', fixture => fixture.district.update({ shortPostName: 'Changed district' })],
  ['ordinary Home collision', () => Home.create({ homeName: ' home_1 ', officialName: 'Conflicting existing home' })],
])('rejects stale review after a change to %s', async (_name, change) => {
  const fixture = await prepareCommit();
  const token = await fixture.confirmation();
  await change(fixture);
  const baseline = await rowCounts();
  await expectCode(commit(fixture.token, fixture.bytes, token), 409, 'ERRORS.HOMES_IMPORT.STALE_PREVIEW');
  expect(await rowCounts()).toEqual(baseline);
});

test.each([
  ['revoked grant', 403, 'ERRORS.FORBIDDEN', fixture => RolePermission.update({ access: false },
    { where: { roleId: fixture.role.id, name: 'EDIT_PARTNER' } })],
  ['credential version', 401, 'ERRORS.UNAUTHORIZED', () => User.update({ credentialVersion: 1 }, { where: { id: actorId } })],
])('revalidates %s inside the protected transaction', async (_name, status, code, change) => {
  const fixture = await prepareCommit();
  const token = await fixture.confirmation();
  const query = sequelize.query.bind(sequelize);
  let changed = false;
  jest.spyOn(sequelize, 'query').mockImplementation(async (sql, ...rest) => {
    if (typeof sql === 'string' && sql.startsWith('SET LOCAL lock_timeout') && !changed) {
      changed = true;
      await change(fixture);
    }
    return query(sql, ...rest);
  });
  await expectCode(commit(fixture.token, fixture.bytes, token), status, code);
  expect(changed).toBe(true);
  expect(await Home.count()).toBe(0);
  expect(await ImportReceipt.count()).toBe(0);
  if (status === 401) {
    const freshAccess = await makeAccessToken(fixture.role.id, actorId);
    await expectCode(commit(freshAccess, fixture.bytes, token), 400, 'ERRORS.HOMES_IMPORT.INVALID_CONFIRMATION');
  }
});

test.each([
  [Home, 'bulkCreate'], [Partner, 'create'], [PartnerContact, 'bulkCreate'], [HomeAddress, 'bulkCreate'],
  [HomeContact, 'bulkCreate'], [HomeOutdatedName, 'bulkCreate'], [HomeUpdateDate, 'bulkCreate'], [HomeCoordination, 'bulkCreate'],
  [HomeSearch, 'bulkCreate'], [PartnerSearch, 'bulkCreate'], [ImportReceipt, 'create'], [AuditLog, 'create'],
])('rolls back writes and sanitizes errors when %p.%s fails', async (Model, method) => {
  const fixture = await prepareCommit(source([row(1, { contacts: [{ type: 'email', content: 'private-home@example.test' }],
    outdatedNames: ['Private historical name'] })], [partner()], [relationship(1)]));
  const token = await fixture.confirmation();
  const baseline = await rowCounts();
  const original = Model[method].bind(Model);
  const injected = jest.spyOn(Model, method).mockImplementation(async (...args) => {
    await original(...args);
    throw new Error('PRIVATE_SQL ' + partnerEmail + ' ' + token);
  });
  const log = jest.spyOn(logger, 'error').mockImplementation(() => {});
  const response = await expectCode(commit(fixture.token, fixture.bytes, token), 500, 'ERRORS.HOMES_IMPORT.COMMIT_FAILED');
  expect(injected).toHaveBeenCalledTimes(1);
  expect(JSON.stringify([response.body, log.mock.calls])).not.toMatch(/PRIVATE_SQL|private-partner|cards-import-v1/);
  expect(await rowCounts()).toEqual(baseline);
  injected.mockRestore();
  await commit(fixture.token, fixture.bytes, token).expect(201);
});

test('requires the feature gate and commits without a maintenance flag', async () => {
  const fixture = await prepareCommit();
  const token = await fixture.confirmation();
  delete process.env.HOMES_IMPORT_ENABLED;
  await expectCode(commit(fixture.token, fixture.bytes, token), 403, 'ERRORS.HOMES_IMPORT.DISABLED');
  expect(await Home.count()).toBe(0);
  process.env.HOMES_IMPORT_ENABLED = 'true';
  await commit(fixture.token, fixture.bytes, token).expect(201);
});

test('ignores the retired maintenance flag on ordinary writes', async () => {
  const { token } = await administrator([...homesImportOperations, 'ADD_NEW_TOPONYM']);
  process.env.HOMES_IMPORT_MAINTENANCE = 'true';
  await global.api.post('/api/toponyms/create-toponym').set('Authorization', 'Bearer ' + token)
    .send({ type: 'country', name: 'Synthetic Country' }).expect(201);
});

test('returns busy while an ordinary writer holds the shared fence and retries safely after it finishes', async () => {
  const fixture = await prepareCommit();
  const token = await fixture.confirmation();
  let enterWrite;
  const writing = new Promise(resolve => { enterWrite = resolve; });
  let leaveWrite;
  const release = new Promise(resolve => { leaveWrite = resolve; });
  const writer = withCatalogueWrite(async () => {
    enterWrite();
    await release;
  });
  const query = sequelize.query.bind(sequelize);
  const bounded = jest.spyOn(sequelize, 'query').mockImplementation(async (sql, options) => {
    if (typeof sql === 'string' && sql.startsWith('SELECT pg_advisory_xact_lock(')) {
      await query("SET LOCAL lock_timeout = '50ms'", options);
    }
    return query(sql, options);
  });
  try {
    await Promise.race([writing, writer]);
    await expectCode(commit(fixture.token, fixture.bytes, token), 409, 'ERRORS.HOMES_IMPORT.BUSY');
    expect(await ImportReceipt.count()).toBe(0);
  } finally {
    leaveWrite();
    await writer;
    bounded.mockRestore();
  }
  await commit(fixture.token, fixture.bytes, token).expect(201);
});

test.each(['same key', 'another actor'])('serializes simultaneous imports submitted by %s', async mode => {
  const fixture = await prepareCommit();
  const token = await fixture.confirmation();
  const otherActor = mode === 'same key' ? fixture.token : await makeAccessToken(fixture.role.id, 43);
  const otherConfirmation = mode === 'same key' ? token : (await preview(otherActor, fixture.bytes)).confirmation.token;
  const responses = await Promise.all([
    commit(fixture.token, fixture.bytes, token), commit(otherActor, fixture.bytes, otherConfirmation),
  ]);
  expect(responses.map(response => response.status).sort()).toEqual(mode === 'same key' ? [200, 201] : [201, 409]);
  const created = responses.find(response => response.status === 201).body.data;
  const other = responses.find(response => response.status !== 201).body;
  if (mode === 'same key') expect(other.data).toEqual({ ...created, replayed: true });
  else expect(other.code).toBe('ERRORS.HOMES_IMPORT.ALREADY_IMPORTED');
  expect(await Home.count()).toBe(1);
  expect(await ImportReceipt.count()).toBe(1);
});

test('checks the catalogue after a concurrent geographic transaction releases its write lock', async () => {
  const fixture = await prepareCommit();
  const token = await fixture.confirmation();
  const ordinaryWrite = await sequelize.transaction();
  let releaseFence;
  const reachedFence = new Promise(resolve => { releaseFence = resolve; });
  const query = sequelize.query.bind(sequelize);
  jest.spyOn(sequelize, 'query').mockImplementation((sql, ...rest) => {
    if (typeof sql === 'string' && sql.startsWith('LOCK TABLE countries')) releaseFence();
    return query(sql, ...rest);
  });
  let pending;
  try {
    await District.update({ shortPostName: 'Concurrent change' }, { where: { id: fixture.district.id }, transaction: ordinaryWrite });
    pending = expectCode(commit(fixture.token, fixture.bytes, token), 409, 'ERRORS.HOMES_IMPORT.STALE_PREVIEW').then(response => response);
    await Promise.race([reachedFence, pending]);
    await ordinaryWrite.commit();
    await pending;
  } finally {
    if (!ordinaryWrite.finished) await ordinaryWrite.rollback();
    if (pending) await pending;
  }
  expect(await ImportReceipt.count()).toBe(0);
});

test('holds the reference, domain and historical-author locks until the receipt and graph publish together', async () => {
  const reused = await Partner.create({ firstName: 'Anna', affiliation: 2 });
  const fixture = await prepareCommit(source([row()], [partner('one', { existingPartnerId: reused.id })], [relationship(1)]),
    [...homesImportOperations, 'DELETE_PARTNER']);
  const token = await fixture.confirmation();
  let reachedWrite;
  let releaseWrite;
  const reached = new Promise(resolve => { reachedWrite = resolve; });
  const release = new Promise(resolve => { releaseWrite = resolve; });
  const create = Home.bulkCreate.bind(Home);
  jest.spyOn(Home, 'bulkCreate').mockImplementation(async (rows, options) => {
    const [settings] = await sequelize.query(`SELECT current_setting('transaction_isolation') AS isolation,
      current_setting('lock_timeout') AS "lockTimeout", current_setting('statement_timeout') AS "statementTimeout",
      current_setting('idle_in_transaction_session_timeout') AS "idleTimeout"`, { transaction: options.transaction });
    reachedWrite(settings[0]);
    await release;
    return create(rows, options);
  });
  const pending = commit(fixture.token, fixture.bytes, token).then(response => response);
  try {
    const settings = await Promise.race([reached, pending]);
    expect(settings).toEqual({ isolation: 'read committed', lockTimeout: '4s', statementTimeout: '8s', idleTimeout: '15s' });
    await expectCode(recovery('receipt', fixture.token), 404, 'ERRORS.HOMES_IMPORT.RECEIPT_NOT_FOUND');
    const deletePartner = () => global.api.delete('/api/partners/delete-partner/' + reused.id)
      .set('Authorization', 'Bearer ' + fixture.token);
    await global.api.get('/api/partners/check-partner-before-delete/' + reused.id)
      .set('Authorization', 'Bearer ' + fixture.token).expect(200).expect({ data: 0 });
    await expectCode(deletePartner(), 503, 'ERRORS.CATALOGUE_IMPORT.BUSY');
    const probes = [
      'UPDATE districts SET name = name',
      'UPDATE "partner-contacts" SET content = content',
      'UPDATE "home-searches" SET content = content',
      'UPDATE users SET "isRestricted" = "isRestricted" WHERE id = 1',
    ];
    for (const sql of probes) {
      await expect(sequelize.transaction(async transaction => {
        await sequelize.query("SET LOCAL lock_timeout = '50ms'", { transaction });
        await sequelize.query(sql, { transaction });
      })).rejects.toMatchObject({ original: { code: '55P03' } });
    }
  } finally {
    releaseWrite();
    expect((await pending).status).toBe(201);
  }
  await recovery('receipt', fixture.token).expect(200);
  // Once the lock has released, normal dependency checks see the committed link.
  await expectCode(global.api.delete('/api/partners/delete-partner/' + reused.id)
    .set('Authorization', 'Bearer ' + fixture.token), 409, 'ERRORS.PARTNER.HAS_DEPENDENCIES');
});

test.each([
  ["SET LOCAL lock_timeout = '50ms'", '55P03', 409, 'ERRORS.HOMES_IMPORT.BUSY'],
  ["SET LOCAL statement_timeout = '50ms'", '57014', 503, 'ERRORS.HOMES_IMPORT.TIMED_OUT'],
])('handles PostgreSQL failures after %s', async (setting, pgCode, status, code) => {
  const fixture = await prepareCommit();
  const token = await fixture.confirmation();
  const ordinaryWrite = await sequelize.transaction();
  const query = sequelize.query.bind(sequelize);
  try {
    if (pgCode === '55P03') await query('LOCK TABLE localities IN ROW EXCLUSIVE MODE', { transaction: ordinaryWrite });
    jest.spyOn(sequelize, 'query').mockImplementation(async (sql, options) => {
      if (typeof sql === 'string' && sql.startsWith('LOCK TABLE countries')) {
        await query(setting, options);
        if (pgCode === '57014') await query('SELECT pg_sleep(1)', options);
      }
      return query(sql, options);
    });
    await expectCode(commit(fixture.token, fixture.bytes, token), status, code);
    expect(await ImportReceipt.count()).toBe(0);
    expect(await Home.count()).toBe(0);
  } finally {
    await ordinaryWrite.rollback();
  }
});

test('aborts the transaction at the total execution deadline and leaves a retryable key', async () => {
  const fixture = await prepareCommit();
  const token = await fixture.confirmation();
  const baseline = await rowCounts();
  const schedule = global.setTimeout;
  const shorten = jest.spyOn(global, 'setTimeout').mockImplementation((callback, delay, ...args) =>
    schedule(callback, delay === 45_000 ? 1_500 : delay, ...args));
  const write = jest.spyOn(HomeAddress, 'bulkCreate').mockImplementation(async (_rows, options) => {
    await sequelize.query('SELECT pg_sleep(5)', { transaction: options.transaction });
    throw new Error('Deadline did not cancel PostgreSQL');
  });
  await expectCode(commit(fixture.token, fixture.bytes, token), 503, 'ERRORS.HOMES_IMPORT.TIMED_OUT');
  expect(write).toHaveBeenCalledTimes(1);
  shorten.mockRestore();
  write.mockRestore();
  expect(await rowCounts()).toEqual(baseline);
  await commit(fixture.token, fixture.bytes, token).expect(201);
});

test.each([true, false])('reconciles uncertain COMMIT acknowledgement with database committed=%s', async committed => {
  const fixture = await prepareCommit();
  const token = await fixture.confirmation();
  const receiptCreate = ImportReceipt.create.bind(ImportReceipt);
  let writeTransaction;
  jest.spyOn(ImportReceipt, 'create').mockImplementation(async (receipt, options) => {
    writeTransaction = options.transaction;
    return receiptCreate(receipt, options);
  });
  const queries = sequelize.getQueryInterface();
  const acknowledge = queries.commitTransaction.bind(queries);
  const schedule = global.setTimeout;
  const shorten = committed && jest.spyOn(global, 'setTimeout').mockImplementation((callback, delay, ...args) =>
    schedule(callback, delay === 45_000 ? 3_500 : delay, ...args));
  const lose = jest.spyOn(queries, 'commitTransaction').mockImplementation(async (transaction, options) => {
    if (transaction !== writeTransaction) return acknowledge(transaction, options);
    if (committed) {
      await acknowledge(transaction, options);
      // Keep the acknowledgement pending on this connection after PostgreSQL has committed.
      await transaction.connection.query('SELECT pg_sleep(8)');
    } else {
      await queries.rollbackTransaction(transaction, options);
    }
    throw new Error('PRIVATE_SQL lost acknowledgement ' + partnerEmail);
  });
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  await expectCode(commit(fixture.token, fixture.bytes, token), 503, 'ERRORS.HOMES_IMPORT.OUTCOME_UNCERTAIN');
  expect(warn).not.toHaveBeenCalled();
  lose.mockRestore();
  if (shorten) {
    shorten.mockRestore();
    expect(writeTransaction.connection.connection.stream.destroyed).toBe(true);
  }
  if (committed) {
    const receipt = await recovery('receipt', fixture.token).expect(200);
    const replay = await commit(fixture.token, fixture.bytes).expect(200);
    expect(replay.body.data.receipt).toEqual(receipt.body.data.receipt);
  } else {
    await expectCode(recovery('receipt', fixture.token), 404, 'ERRORS.HOMES_IMPORT.RECEIPT_NOT_FOUND');
    expect(await Home.count()).toBe(0);
    await commit(fixture.token, fixture.bytes, token).expect(201);
  }
  expect(await ImportReceipt.count()).toBe(1);
});

test('rejects earlier source bytes and reserialized Home names and fails closed on invalid receipt metadata', async () => {
  const fixture = await prepareCommit();
  const token = await fixture.confirmation();
  const result = (await commit(fixture.token, fixture.bytes, token).expect(201)).body.data;
  await expectCode(commit(fixture.token, fixture.bytes, token, otherKey), 409, 'ERRORS.HOMES_IMPORT.ALREADY_IMPORTED');
  const reserialized = fixture.bytes + '\n';
  const duplicate = await preview(fixture.token, reserialized);
  expect(duplicate.blockingIssues).toContainEqual(expect.objectContaining({ code: 'HOMES_PREVIEW.HOME_NAME_EXISTS' }));
  expect(duplicate.confirmation).toBeUndefined();
  const deployment = process.env.HOMES_IMPORT_DEPLOYMENT_ID;
  process.env.HOMES_IMPORT_DEPLOYMENT_ID = 'different-deployment';
  await expectCode(recovery('receipt', fixture.token), 503, 'ERRORS.HOMES_IMPORT.RECEIPT_NOT_VERIFIED');
  process.env.HOMES_IMPORT_DEPLOYMENT_ID = deployment;
  await ImportReceipt.update({ homesCounts: { homes: 99 } }, { where: { id: result.receipt.id }, skipAudit: true });
  await expectCode(recovery('receipt', fixture.token), 503, 'ERRORS.HOMES_IMPORT.RECEIPT_NOT_VERIFIED');
  await expectCode(commit(fixture.token, fixture.bytes, token, otherKey), 409, 'ERRORS.HOMES_IMPORT.ALREADY_IMPORTED');
  const independent = source([row(2)]);
  expect((await preview(fixture.token, independent)).eligibleForConfirmation).toBe(true);
});

async function importHomeForDeletion() {
  const fixture = await prepareCommit(source([row(1, {
    updateDates: ['2024-03-13T00:00:00.000Z', '2025-03-13T00:00:00.000Z'],
    contacts: [{ type: 'email', content: 'deletion-fixture@example.test' }],
    outdatedNames: ['Former fixture name'],
  })]), [...homesImportOperations, 'DELETE_HOME']);
  const { body: { data: original } } = await commit(fixture.token, fixture.bytes, await fixture.confirmation()).expect(201);
  const { id: homeId } = await Home.findOne({ where: { homeName: 'HOME_1' } });
  const deleteHome = () => global.api.delete(`/api/homes/delete-home/${homeId}`).set('Authorization', 'Bearer ' + fixture.token);
  return { ...fixture, original, homeId, deleteHome };
}

test('deletes an imported Home through the UI API and retains receipt and exact-byte duplicate protection', async () => {
  const fixture = await importHomeForDeletion();
  const { original, homeId } = fixture;
  const children = [HomeUpdateDate, HomeContact, HomeAddress, HomeOutdatedName, HomeSearch];
  const counts = () => Promise.all(children.map(model => model.count({ where: { homeId } })));
  expect(await counts()).toEqual([2, 1, 1, 1, 2]);
  await global.api.get(`/api/homes/check-home-before-delete/${homeId}`).set('Authorization', 'Bearer ' + fixture.token)
    .expect(200).expect({ data: 0 });
  const deletion = await fixture.deleteHome().expect(200).expect({ code: 'SUCCESS.DELETED', data: null });
  expect(await Home.findByPk(homeId)).toBeNull();
  expect(await counts()).toEqual([0, 0, 0, 0, 0]);
  const audit = await AuditLog.findAll({ where: { action: 'delete', correlationId: deletion.headers['x-request-id'] }, raw: true });
  expect(audit).toEqual(expect.arrayContaining([
    expect.objectContaining({ model: Home.name, entityId: String(homeId), actorUserId: actorId }),
  ]));
  expect((await preview(fixture.token, fixture.bytes)).blockingIssues).toContainEqual(
    expect.objectContaining({ code: 'HOMES_PREVIEW.SOURCE_ALREADY_IMPORTED' }));
  const renamed = source([row(1, { homeName: 'Renamed import input' })]);
  expect((await preview(fixture.token, renamed)).eligibleForConfirmation).toBe(true);
  delete process.env.HOMES_IMPORT_ENABLED;
  await expectCode(recovery('receipt', fixture.token).send({ unavailable: true }), 400, 'ERRORS.HOMES_IMPORT.INVALID_UPLOAD');
  await recovery('receipt', fixture.token).expect(200).expect({ data: { receipt: original.receipt, counts: original.counts } });
  await commit(fixture.token, fixture.bytes).expect(200).expect({ data: { ...original, replayed: true } });
});

test('rolls back imported Home deletion, dependent records and audit after a late failure', async () => {
  const fixture = await importHomeForDeletion();
  const before = await rowCounts();
  const destroy = Home.destroy.bind(Home);
  let remainingDates;
  let destroyed;
  const write = jest.spyOn(Home, 'destroy').mockImplementationOnce(async options => {
    remainingDates = await HomeUpdateDate.count({ where: { homeId: fixture.homeId }, transaction: options.transaction });
    destroyed = await destroy(options);
    throw new Error('Synthetic Home deletion failure');
  });
  await fixture.deleteHome().expect(500).expect(({ body }) => expect(body).toMatchObject({ code: 'ERRORS.DATA_DELETE_FAILED' }));
  expect(write).toHaveBeenCalledTimes(1);
  expect(remainingDates).toBe(0);
  expect(destroyed).toBe(1);
  expect(await Home.findByPk(fixture.homeId)).not.toBeNull();
  expect(await rowCounts()).toEqual(before);
  await recovery('receipt', fixture.token).expect(200).expect({ data: { receipt: fixture.original.receipt, counts: fixture.original.counts } });
  write.mockRestore();
  await fixture.deleteHome().expect(200);
});
