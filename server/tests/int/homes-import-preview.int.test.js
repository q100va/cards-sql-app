import { jest } from '@jest/globals';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, readFile, writeFile, unlink, rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defaultHomesImportLimits, prepareHomesPartnerResolutionSource } from '../../../shared/dist/schemas/homes-import.schema.js';
import { homesImportCommitResponseSchema, homesImportReceiptResponseSchema } from '../../../shared/dist/schemas/homes-import-commit.schema.js';
import { homesImportPreviewResponseSchema } from '../../../shared/dist/schemas/homes-import-preview.schema.js';
import sequelize from '../../database.js';
import { normalizeToponymName } from '../../controllers/correct-toponym-name.js';
import { confirmationContext, digest, issueConfirmation, verifyConfirmation } from '../../import/confirmation.js';
import { homesImportBinding, homesImportOperations } from '../../import/homes-access.js';
import { readHomePartnerResolutions } from '../../import/home-partner-resolutions.js';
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
  'HOMES_IMPORT_DEPLOYMENT_ID', 'HOMES_IMPORT_RESOLUTION_FILE', 'HOMES_IMPORT_RESOLUTION_SHA256'];
const originalEnv = Object.fromEntries(envKeys.map(key => [key, process.env[key]]));
const date = value => ({ $date: value });
const oid = number => number.toString(16).padStart(24, '0');
const partnerEmail = 'private-partner@example.test';
let directory;
let resolutionFile;

function row(number = 1, extra = {}) {
  return {
    _id: { $oid: oid(number) }, homeName: `HOME_${number}`, officialName: 'Synthetic facility',
    noAddress: false, specialHome: false, acceptableForSchool: false, isActive: true,
    dateLastUpdate: date('2025-03-13T00:00:00Z'), countryId: 143, region: 'Region', district: 'District', locality: 'Locality',
    postalCode: '012345', postalAddressPart: 'Building 4', postalName: 'Synthetic facility', ...extra,
  };
}

async function approve(bytes, overrides = {}, spaces) {
  const resolution = { version: 2, sourceSha256: digest(bytes), provenance: 'project-owner-approved',
    previousResolutionSha256: 'a'.repeat(64), ownerReviewSha256: 'b'.repeat(64), identityGroups: [], nameClassifications: [], distinct: [],
    ...overrides };
  const approved = JSON.stringify(resolution, null, spaces);
  await writeFile(resolutionFile, approved);
  process.env.HOMES_IMPORT_RESOLUTION_SHA256 = digest(approved);
}

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'cards-homes-preview-'));
  resolutionFile = join(directory, 'resolutions.json');
  process.env.HOMES_IMPORT_RESOLUTION_FILE = resolutionFile;
  delete process.env.HOMES_IMPORT_RESOLUTION_SHA256;
  process.env.HOMES_IMPORT_ENABLED = 'true';
  process.env.HOMES_IMPORT_CONFIRMATION_KEY = randomBytes(32).toString('base64url');
  process.env.HOMES_IMPORT_DEPLOYMENT_ID = 'synthetic-homes-preview';
});

afterEach(async () => {
  for (const key of envKeys) {
    if (originalEnv[key] === undefined) delete process.env[key];
    else process.env[key] = originalEnv[key];
  }
  jest.restoreAllMocks();
  await unlink(resolutionFile).catch(error => { if (error.code !== 'ENOENT') throw error; });
  await rmdir(directory);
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
  await approve(JSON.stringify([row()]));
  const role = await createRoleWithOperations(homesImportOperations);
  await upload(await makeAccessToken(role.id, actorId), JSON.stringify([row()])).expect(403);
});

test('rechecks grants in the snapshot even if preflight returned them', async () => {
  const { token, role } = await administrator();
  const bytes = JSON.stringify([row()]);
  await approve(bytes);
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
  await upload(token).expect(503).expect(({ body }) => {
    expect(body).toMatchObject({ code: 'ERRORS.HOMES_IMPORT.RESOLUTIONS_UNAVAILABLE', data: null });
  });
});

test.each([
  ['[', 'IMPORT.INVALID_JSON'], ['{}', 'IMPORT.INVALID_ROOT'], ['[]', 'IMPORT.EMPTY_ARRAY'],
  ['[{"homeName":"a","homeName":"b"}]', 'IMPORT.DUPLICATE_KEY'],
  ['['.repeat(17) + '0' + ']'.repeat(17), 'IMPORT.NESTING_LIMIT'],
  [JSON.stringify(Array.from({ length: 1001 }, () => ({}))), 'IMPORT.RECORD_LIMIT'],
])('reports a whole-file failure for %s', async (bytes, code) => {
  const { token } = await administrator();
  await approve(bytes);
  const result = await preview(token, bytes);
  expect(result.databaseValidation).toBe('not_checked');
  expect(result.blockingIssues).toContainEqual(expect.objectContaining({ code, field: null, members: [] }));
  expect(result.confirmation).toBeUndefined();
});

test('checks all models in one bounded read-only snapshot and returns accurate counts and masked occurrences', async () => {
  const { token } = await administrator();
  const { region, district, locality } = await geography();
  const shared = { nameContact: 'Анна Иванова - директор', partnerEmail };
  const bytes = JSON.stringify([
    row(1, { ...shared, website: 'https://private.example.test/path', email: 'office@example.test; OFFICE@example.test',
      oldName: 'Historic facility', datesOfUpdates: [date('1970-01-01T00:00:00Z'), date('2024-02-01T00:00:00Z')] }),
    row(2, { ...shared, nameContact: 'Анна Иванова - координатор', isActive: false }),
    row(3, { homeName: 'ВИШНЕВКА' }),
  ]);
  await approve(bytes);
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
  expect(result.source).toMatchObject({ sourceValid: true, totalRecords: 3, eligibleRecords: 2,
    eligibleForWriteRecords: 2, validRecords: 2, invalidRecords: 0, activeHomes: 1, restrictedHomes: 1,
    exclusions: [{ row: 3, legacyOid: oid(3), homeName: 'ВИШНЕВКА' }] });
  expect(result.counts).toEqual({ homes: 2, addresses: 2, homeContacts: 2, outdatedNames: 1, updateDates: 3,
    partners: 1, newPartners: 1, reusedPartners: 0, partnerContacts: 1, coordinations: 2 });
  expect(result.homes[0]).toMatchObject({ source: { row: 1, legacyOid: oid(1) }, geography: { status: 'resolved',
    references: { countryId: 143, regionId: region.id, districtId: district.id, localityId: locality.id },
    fullPostalAddress: '012345, Region, Postal District, Postal Locality, Building 4, Synthetic facility' },
    contacts: [{ type: 'website', field: 'website', masked: '••••' }, { type: 'email', field: 'email.0', masked: '••••' }],
  });
  expect(result.homes[0].outdatedNames).toEqual(['Historic facility']);
  expect(result.homes[0].updateDates.map(({ isLatest }) => isLatest)).toEqual([false, true]);
  expect(result.partners[0]).toMatchObject({ decision: 'automatic', existingPartnerId: null,
    contacts: [{ type: 'email', masked: '••••' }], homeLinks: [{ legacyOid: oid(1), slots: [1] }, { legacyOid: oid(2), slots: [1] }] });
  expect(result.warnings.map(entry => entry.code)).toEqual(expect.arrayContaining([
    'HOMES_IMPORT.DUPLICATE_CONTACT', 'HOMES_IMPORT.EPOCH_SENTINEL', 'HOMES_PARTNERS.POSITION_CONFLICT',
  ]));
  expect(claims(result, bytes).reviewedState).toMatch(/^[a-f0-9]{64}$/);
  expect(JSON.stringify(result)).not.toMatch(/@example\.test|https:\/\/private|Анна/);
  expect(await Promise.all(watchedModels.map(model => model.count()))).toEqual(before);
});

test('keeps the review hash stable across pages and language and invalidates it for changed live references or approvals', async () => {
  const { token } = await administrator();
  const { district } = await geography();
  const bytes = JSON.stringify(Array.from({ length: 51 }, (_, index) => row(index + 1, index === 0
    ? { datesOfUpdates: [date('1970-01-01T00:00:00Z')] } : {})));
  await approve(bytes);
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
  await approve(bytes, {}, 2);
  expect(claims(await preview(token, bytes), bytes).reviewedState).not.toBe(claims(changed, bytes).reviewedState);
  const otherBytes = bytes + '\n';
  const stale = await preview(token, otherBytes);
  expect(stale.blockingIssues).toContainEqual(expect.objectContaining({ code: 'HOMES_PARTNERS.RESOLUTION_SOURCE_MISMATCH' }));
  expect(stale.confirmation).toBeUndefined();
  expect(() => claims(first, otherBytes)).toThrow();
});

test('uses approved classifications and rechecks existing partners and restricted home names dynamically', async () => {
  const { token } = await administrator();
  await geography();
  const bytes = JSON.stringify([row(1, { nameContact: 'Анна Ким - директор', partnerEmail, partnerWhatsApp: '+79001234567' })]);
  await approve(bytes, { nameClassifications: [{ legacyOid: oid(1), slot: 1, secondComponent: 'lastName' }] });
  expect((await preview(token, bytes)).counts).toMatchObject({ newPartners: 1, reusedPartners: 0, partnerContacts: 2 });
  const partner = await Partner.create({ firstName: 'Анна', lastName: 'Ким', affiliation: 3, position: 'Existing position',
    dateOfStart: '2001-01-01T00:00:00Z' });
  await PartnerContact.create({ partnerId: partner.id, type: 'email', content: partnerEmail });
  const reuse = await preview(token, bytes);
  expect(reuse.counts).toMatchObject({ newPartners: 0, reusedPartners: 1, partnerContacts: 1 });
  expect(reuse.partners[0]).toMatchObject({ existingPartnerId: partner.id, position: 'Existing position', contacts: [{ type: 'whatsApp' }] });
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
  const bytes = JSON.stringify([
    row(1, { partnerEmail: 'ORPHAN_PRIVATE@example.test', note: 'IGNORED_PRIVATE' }),
    row(2, { district: 'Missing District' }), row(3, { locality: undefined }),
  ]);
  await approve(bytes);
  const result = await preview(token, bytes);
  expect(result.confirmation).toBeUndefined();
  expect(result.source).toMatchObject({ sourceValid: false, eligibleForWriteRecords: 0, unresolvedRecords: 3 });
  expect(result.homes.map(home => home.geography.status)).toEqual(['resolved', 'unresolved', 'skipped']);
  expect(result.homes[1].geography.checks.locality).toBe('skipped');
  expect(result.blockingIssues).toContainEqual(expect.objectContaining({ code: 'HOMES_IMPORT.ORPHAN_PARTNER_CONTACT',
    members: [{ row: 1, homeName: 'HOME_1', legacyOid: oid(1), slot: 1 }] }));
  expect(result.blockingIssues).toContainEqual(expect.objectContaining({ code: 'HOMES_GEOGRAPHY.MISSING_DISTRICT' }));
  expect(JSON.stringify(result)).not.toMatch(/ORPHAN_PRIVATE|IGNORED_PRIVATE/);
});

test('reports a missing historical update author and blocks a committed source digest', async () => {
  const { token } = await administrator(homesImportOperations, { author: false });
  await geography();
  const bytes = JSON.stringify([row()]);
  await approve(bytes);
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

test('requires the independently configured approval checksum and a v2 envelope', async () => {
  const { token } = await administrator();
  await geography();
  const bytes = JSON.stringify([row()]);
  await approve(bytes);
  const approved = await readFile(resolutionFile, 'utf8');
  delete process.env.HOMES_IMPORT_RESOLUTION_SHA256;
  await expectCode(upload(token, bytes), 503, 'ERRORS.HOMES_IMPORT.RESOLUTIONS_UNAVAILABLE');
  process.env.HOMES_IMPORT_RESOLUTION_SHA256 = digest(approved);
  await writeFile(resolutionFile, approved + '\n');
  await expectCode(upload(token, bytes), 503, 'ERRORS.HOMES_IMPORT.RESOLUTIONS_UNAVAILABLE');
  const v1 = JSON.stringify({ version: 1, sourceSha256: digest(bytes), provenance: 'fixture',
    identityGroups: [], nameClassifications: [] });
  await writeFile(resolutionFile, v1);
  process.env.HOMES_IMPORT_RESOLUTION_SHA256 = digest(v1);
  const result = await preview(token, bytes);
  expect(result.blockingIssues).toContainEqual(expect.objectContaining({ code: 'HOMES_PARTNERS.INVALID_RESOLUTION_INPUT' }));
  expect(result.confirmation).toBeUndefined();
});

test('rate limits the actor independently of upload validation', async () => {
  const { token } = await administrator();
  for (let index = 0; index < 12; index++) await upload(token, '[]', '?invalid=1').expect(422);
  await upload(token).expect(429).expect('Retry-After', /\d/);
});

test('sanitizes a database exception, request metadata and correlation headers', async () => {
  const { token } = await administrator();
  const bytes = JSON.stringify([row()]);
  await approve(bytes);
  jest.spyOn(Country, 'findAll').mockRejectedValue(new Error('PRIVATE_SQL with ' + partnerEmail));
  const log = jest.spyOn(logger, 'error').mockImplementation(() => {});
  await upload(token, bytes).set('X-Correlation-Id', 'PRIVATE_CORRELATION').expect(500).expect(({ body }) => {
    expect(body).toMatchObject({ code: 'ERRORS.HOMES_IMPORT.PREVIEW_FAILED', data: null });
    expect(body.correlationId).not.toBe('PRIVATE_CORRELATION');
  });
  expect(JSON.stringify(log.mock.calls)).not.toMatch(/PRIVATE_SQL|PRIVATE_CORRELATION|private-partner|000000000000000000000001/);
});

async function prepareCommit(rows = [row(1, { nameContact: 'Анна - директор', partnerEmail })], overrides) {
  process.env.HOMES_IMPORT_MAINTENANCE = 'true';
  const actor = await administrator();
  const refs = await geography();
  const bytes = JSON.stringify(rows);
  await approve(bytes, overrides);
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
  const source = [
    row(7, { isActive: false, noAddress: true, specialHome: true, acceptableForSchool: true, oldName: 'Historical seven',
      officialName: 'Current seven', email: 'home-seven@example.test', postalAddressPart: null,
      dateLastUpdate: date('2025-02-02T01:23:45.789Z'),
      datesOfUpdates: [date('1970-01-01T00:00:00Z'), date('2020-04-09T00:00:00Z'), date('2025-02-01T22:23:45.789-03:00')],
      nameContact: 'Анна Ким - директор', partnerEmail, partnerWhatsApp: '+79001234567',
      nameContact2: 'Борис - директор', partnerEmail2: 'boris@example.test' }),
    row(3, { nameContact: 'Борис - директор', partnerEmail: 'boris@example.test' }),
    row(99, { homeName: 'ВИШНЕВКА' }),
  ];
  const fixture = await prepareCommit(source, {
    nameClassifications: [{ legacyOid: oid(7), slot: 1, secondComponent: 'lastName' }],
    identityGroups: [{ members: [{ legacyOid: oid(7), slot: 2 }, { legacyOid: oid(3), slot: 1 }] }],
  });
  const reused = await Partner.create({ firstName: 'Анна', lastName: 'Ким', affiliation: 3, position: 'Existing position',
    comment: 'Existing note', dateOfStart: '2001-01-01T00:00:00Z' });
  await PartnerContact.create({ partnerId: reused.id, type: 'email', content: partnerEmail });
  await PartnerOutdatedName.create({ partnerId: reused.id, firstName: 'Former partner name' });
  const existing = await Home.create({ homeName: 'Existing home', officialName: 'Existing facility' });
  await HomeCoordination.create({ homeId: existing.id, partnerId: reused.id, isRestricted: true });
  const original = await Partner.findByPk(reused.id, { raw: true });
  const auditBefore = await AuditLog.count();
  const confirmation = await fixture.confirmation();
  const result = homesImportCommitResponseSchema.parse((await commit(fixture.token, fixture.bytes, confirmation).expect(201)).body).data;
  expect(result).toMatchObject({ replayed: false, counts: { homes: 2, addresses: 2, homeContacts: 1, outdatedNames: 1, updateDates: 3,
    newPartners: 1, reusedPartners: 1, partnerContacts: 2, coordinations: 3, homeSearchRows: 5, partnerSearchRows: 3, exclusions: 1 } });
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
  ['approved resolutions', fixture => approve(fixture.bytes, {}, 2)],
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
  const fixture = await prepareCommit([row(1, { email: 'private-home@example.test', nameContact: 'Анна - директор', partnerEmail,
    oldName: 'Historical fixture' })]);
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

test('requires the feature and maintenance gates for fresh writes and blocks ordinary writes during the window', async () => {
  const fixture = await prepareCommit();
  const token = await fixture.confirmation();
  delete process.env.HOMES_IMPORT_MAINTENANCE;
  await expectCode(commit(fixture.token, fixture.bytes, token), 403, 'ERRORS.HOMES_IMPORT.MAINTENANCE_REQUIRED');
  delete process.env.HOMES_IMPORT_ENABLED;
  await expectCode(commit(fixture.token, fixture.bytes, token), 403, 'ERRORS.HOMES_IMPORT.DISABLED');
  process.env.HOMES_IMPORT_MAINTENANCE = 'true';
  for (const route of ['/api/homes/create-home', '/api/partners/create-partner', '/api/seniors/create-senior', '/api/toponyms/create-locality']) {
    await expectCode(global.api.post(route).set('Authorization', 'Bearer ' + fixture.token)
      .set('Content-Type', 'application/json').send('{'), 503, 'ERRORS.HOMES_IMPORT.MAINTENANCE_ACTIVE');
  }
  expect(await Home.count()).toBe(0);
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
  const fixture = await prepareCommit();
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
  await approve(reserialized);
  const duplicate = await preview(fixture.token, reserialized);
  expect(duplicate.blockingIssues).toContainEqual(expect.objectContaining({ code: 'HOMES_PREVIEW.HOME_NAME_EXISTS' }));
  expect(duplicate.confirmation).toBeUndefined();
  const deployment = process.env.HOMES_IMPORT_DEPLOYMENT_ID;
  process.env.HOMES_IMPORT_DEPLOYMENT_ID = 'different-deployment';
  await expectCode(recovery('receipt', fixture.token), 503, 'ERRORS.HOMES_IMPORT.RECEIPT_NOT_VERIFIED');
  process.env.HOMES_IMPORT_DEPLOYMENT_ID = deployment;
  await ImportReceipt.update({ homesCounts: { homes: 99 } }, { where: { id: result.receipt.id }, skipAudit: true });
  await expectCode(recovery('receipt', fixture.token), 503, 'ERRORS.HOMES_IMPORT.RECEIPT_NOT_VERIFIED');
  await approve(fixture.bytes);
  await expectCode(commit(fixture.token, fixture.bytes, token, otherKey), 409, 'ERRORS.HOMES_IMPORT.ALREADY_IMPORTED');
  const independent = JSON.stringify([row(2)]);
  await approve(independent);
  expect((await preview(fixture.token, independent)).eligibleForConfirmation).toBe(true);
});

test('retains receipt and exact-byte duplicate protection after Home deletion', async () => {
  const fixture = await prepareCommit([row()]);
  const { body: { data: original } } = await commit(fixture.token, fixture.bytes, await fixture.confirmation()).expect(201);
  const { id: homeId } = await Home.findOne({ where: { homeName: 'HOME_1' } });
  await HomeUpdateDate.destroy({ where: { homeId } });
  expect(await Home.destroy({ where: { id: homeId } })).toBe(1);
  expect((await preview(fixture.token, fixture.bytes)).blockingIssues).toContainEqual(
    expect.objectContaining({ code: 'HOMES_PREVIEW.SOURCE_ALREADY_IMPORTED' }));
  const renamed = JSON.stringify([row(1, { homeName: 'Renamed legacy input' })]);
  await approve(renamed);
  expect((await preview(fixture.token, renamed)).eligibleForConfirmation).toBe(true);
  delete process.env.HOMES_IMPORT_ENABLED;
  delete process.env.HOMES_IMPORT_RESOLUTION_SHA256;
  await expectCode(recovery('receipt', fixture.token).send({ unavailable: true }), 400, 'ERRORS.HOMES_IMPORT.INVALID_UPLOAD');
  await recovery('receipt', fixture.token).expect(200).expect({ data: { receipt: original.receipt, counts: original.counts } });
  await commit(fixture.token, fixture.bytes).expect(200).expect({ data: { ...original, replayed: true } });
});

const authoritativeTest = process.env.CARDS_PREVIEW_AUTHORITATIVE_CASE === 'true' ? test : test.skip;
authoritativeTest('previews, commits and reconciles the checksummed approved batch on disposable PostgreSQL', async () => {
  const { token } = await administrator();
  const input = new URL('../../../private-imports/homes-geography-approved-output/', import.meta.url);
  const bytes = await readFile(new URL('houses_contacts_iof.geography-corrected.json', input));
  const approvals = new URL('homes-partner-resolutions.v2.json', input);
  const approvalBytes = await readFile(approvals);
  expect(digest(bytes)).toBe('9f5fdf9cb76b83378813d590c9f5bb17bf7ef494ded90b60df5c2bfd15451531');
  expect(digest(approvalBytes)).toBe('2f8f17891477fd659e76aa3dafe0751c09af55a847125415eca757e8060b6db9');
  process.env.HOMES_IMPORT_RESOLUTION_FILE = fileURLToPath(approvals);
  process.env.HOMES_IMPORT_RESOLUTION_SHA256 = digest(approvalBytes);
  const resolutions = readHomePartnerResolutions(bytes, approvalBytes);
  const validated = prepareHomesPartnerResolutionSource(bytes, resolutions.surnameClassifications);
  const { geographicDrafts } = validated.diagnostics;
  const { homeDrafts: mappedHomes } = validated.partnerResolution;
  const key = name => normalizeToponymName(name.normalize('NFC')).replace(/\s+/gu, ' ').toLowerCase();
  const regions = new Map(), districts = new Map(), localities = new Map();
  for (const { address } of geographicDrafts) {
    const region = key(address.region);
    if (!regions.has(region)) regions.set(region, {
      id: regions.size + 1, countryId: 143, name: address.region, shortName: `Test region ${regions.size + 1}`,
    });
    const regionId = regions.get(region).id;
    const district = JSON.stringify([regionId, key(address.district)]);
    if (!districts.has(district)) districts.set(district, { id: districts.size + 1, regionId, name: address.district,
      shortName: 'Test district', postName: 'Test district', shortPostName: 'Test district' });
    const districtId = districts.get(district).id;
    const locality = JSON.stringify([districtId, key(address.locality)]);
    if (!localities.has(locality)) localities.set(locality, {
      id: localities.size + 1, districtId, name: address.locality, shortName: 'Test locality',
    });
  }
  await Country.create({ id: 143, name: 'Россия' });
  await Region.bulkCreate([...regions.values()]);
  await District.bulkCreate([...districts.values()]);
  await Locality.bulkCreate([...localities.values()]);
  const previewStart = performance.now();
  const result = await preview(token, bytes);
  const previewMs = Math.round(performance.now() - previewStart);
  expect({ eligible: result.eligibleForConfirmation, issues: result.issueTotals.filter(issue => issue.severity === 'error') })
    .toEqual({ eligible: true, issues: [] });
  expect(result.source).toMatchObject({ totalRecords: 537, eligibleRecords: 533, eligibleForWriteRecords: 533, unresolvedRecords: 0 });
  expect(result.counts).toMatchObject({ homes: 533, addresses: 533, partners: 305, newPartners: 305,
    reusedPartners: 0, partnerContacts: 401, coordinations: 359 });
  expect(result.partnerSlotsChecked).toBe(359);
  expect(result.pagination.blockingIssues.total).toBe(0);
  expect(await ImportReceipt.count()).toBe(0);
  expect(await Home.count()).toBe(0);
  expect(await Partner.count()).toBe(0);
  const auditBefore = await AuditLog.count();
  process.env.HOMES_IMPORT_MAINTENANCE = 'true';
  const query = sequelize.query.bind(sequelize);
  let fenceStart;
  let fenceMs;
  let writeTransaction;
  jest.spyOn(sequelize, 'query').mockImplementation((sql, options) => {
    if (typeof sql === 'string' && sql.startsWith('LOCK TABLE countries')) {
      fenceStart = performance.now();
      writeTransaction = options.transaction;
    }
    if (sql === 'COMMIT;' && options.transaction === writeTransaction) {
      return query(sql, options).then(value => {
        fenceMs = Math.round(performance.now() - fenceStart);
        return value;
      });
    }
    return query(sql, options);
  });
  const commitStart = performance.now();
  const committed = homesImportCommitResponseSchema.parse((await commit(token, bytes, result.confirmation.token).expect(201)).body).data;
  const commitMs = Math.round(performance.now() - commitStart);
  expect(fenceMs).toBeGreaterThan(0);
  const { partners, ...reviewCounts } = result.counts;
  expect(committed.counts).toEqual({
    ...reviewCounts, exclusions: validated.summary.excluded.length,
    homeSearchRows: mappedHomes.length + mappedHomes.filter(home => home.outdatedNames.length).length, partnerSearchRows: partners,
  });
  expect(committed.counts).toMatchObject({ homes: 533, addresses: 533, newPartners: 305, partnerContacts: 401,
    coordinations: 359 });
  const reconcileStart = performance.now();
  const recovered = homesImportReceiptResponseSchema.parse((await recovery('receipt', token).expect(200)).body).data;
  expect(recovered).toEqual({ receipt: committed.receipt, counts: committed.counts });
  const [rows] = await sequelize.query(`SELECT h.id, h."homeName", h."officialName",
    h."dateOfStart", h."isRestricted", h."dateOfRestriction", a."countryId", a."regionId", a."districtId", a."localityId",
    a."postalCode", a."postalName", a."postalAddressPart", a."isRestricted" AS "addressRestricted",
    a."isRecoverable" AS "addressRecoverable", s.content AS search
    FROM homes h JOIN "home-addresses" a ON a."homeId" = h.id
    JOIN "home-searches" s ON s."homeId" = h.id AND NOT s."isRestricted"`);
  expect(rows).toHaveLength(mappedHomes.length);
  const joined = new Map(rows.map(entry => [entry.homeName, entry]));
  const names = new Map(mappedHomes.map(({ legacyOid, home }) => [legacyOid, home.homeName]));
  for (const { home } of mappedHomes) {
    const { search, ...record } = joined.get(home.homeName);
    expect(record).toMatchObject({ homeName: home.homeName, officialName: home.officialName,
      isRestricted: home.isRestricted, dateOfStart: home.dateOfStart, dateOfRestriction: home.dateOfRestriction,
      countryId: 143, addressRestricted: false, addressRecoverable: true });
    expect(search.includes(home.homeName.replace(/\s+/gu, ' '))).toBe(true);
  }
  for (const { legacyOid, address } of geographicDrafts) {
    const regionId = regions.get(key(address.region)).id;
    const districtId = districts.get(JSON.stringify([regionId, key(address.district)])).id;
    const localityId = localities.get(JSON.stringify([districtId, key(address.locality)])).id;
    expect(joined.get(names.get(legacyOid))).toMatchObject({ regionId, districtId, localityId, postalCode: address.postalCode,
      postalName: address.postalName, postalAddressPart: address.postalAddressPart });
  }
  for (const excluded of validated.summary.excluded) {
    expect(await Home.count({ where: { homeName: excluded.homeName } })).toBe(0);
  }
  const countsByModel = {
    homes: Home, addresses: HomeAddress, homeContacts: HomeContact, outdatedNames: HomeOutdatedName, updateDates: HomeUpdateDate,
    newPartners: Partner, partnerContacts: PartnerContact, coordinations: HomeCoordination, homeSearchRows: HomeSearch,
    partnerSearchRows: PartnerSearch,
  };
  for (const [count, Model] of Object.entries(countsByModel)) expect(await Model.count()).toBe(committed.counts[count]);
  const [invalidCounts] = await sequelize.query(`SELECT
    (SELECT count(*) FROM (SELECT "homeId" FROM "home-update-dates" GROUP BY "homeId"
       HAVING count(*) FILTER (WHERE "isLatest") <> 1 OR max(date) <> max(date) FILTER (WHERE "isLatest")) bad_history) AS history,
    (SELECT count(*) FROM (SELECT "homeId", "partnerId" FROM "home-coordinations" GROUP BY 1, 2 HAVING count(*) > 1) bad_links) AS links,
    (SELECT count(*) FROM "home-update-dates" WHERE "userId" <> 1) AS authors,
    (SELECT count(*) FROM partners p LEFT JOIN "partner-searches" s ON p.id = s."partnerId" AND NOT s."isRestricted" WHERE s.id IS NULL) AS searches`);
  expect(invalidCounts).toEqual([{ history: '0', links: '0', authors: '0', searches: '0' }]);
  expect(await AuditLog.count()).toBe(auditBefore + 1);
  await commit(token, bytes).expect(200);
  await expectCode(commit(token, bytes, result.confirmation.token, otherKey), 409, 'ERRORS.HOMES_IMPORT.ALREADY_IMPORTED');
  expect(await ImportReceipt.count()).toBe(1);
  const stored = await ImportReceipt.findByPk(committed.receipt.id);
  expect(digest(await readFile(new URL('houses_contacts_iof.geography-corrected.json', input)))).toBe(stored.requestDigest);
  expect(digest(await readFile(approvals))).toBe('2f8f17891477fd659e76aa3dafe0751c09af55a847125415eca757e8060b6db9');
  console.info('Homes import disposable rehearsal', JSON.stringify({
    previewMs, commitMs, fenceMs, reconciliationMs: Math.round(performance.now() - reconcileStart),
    geographicFixtures: { regions: regions.size, districts: districts.size, localities: localities.size },
    counts: committed.counts, activeHomes: result.source.activeHomes, restrictedHomes: result.source.restrictedHomes,
    blockingIssues: result.pagination.blockingIssues.total, warnings: result.pagination.warnings.total,
  }));
}, 75_000);
