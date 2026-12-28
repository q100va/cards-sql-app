import { randomBytes } from 'node:crypto';
import { jest } from '@jest/globals';
import { defaultVolunteersImportLimits } from '../../../shared/dist/schemas/volunteers-import.schema.js';
import { volunteersImportPreviewResponseSchema } from '../../../shared/dist/schemas/volunteers-import-preview.schema.js';
import sequelize from '../../database.js';
import { confirmationContext, digest, verifyConfirmation } from '../../import/confirmation.js';
import { volunteersImportBinding, volunteersImportOperations } from '../../import/volunteers-access.js';
import logger from '../../logging/logger.js';
import { VOLUNTEERS_IMPORT_PREVIEW_PATH as path } from '../../logging/request-path.js';
import { AuditLog, ImportReceipt, Region, RolePermission, User, Volunteer, VolunteerAddress, VolunteerContact,
  VolunteerCooperation, VolunteerInstitute, VolunteerOutdatedName, VolunteerSearch, VolunteerSubscription } from '../../models/index.js';
import { resetKey, volunteersImportActorLimiter, volunteersImportIpLimiter } from '../../security/rate-limit.js';
import { makeAccessToken } from './factories/access-token.js';
import { createAdministrator, createRoleWithOperations } from './factories/role.js';
import { createCountry, createDistrict, createLocality, createLocation, createRegion } from './factories/toponym.js';

const actorId = 42;
const envKeys = ['VOLUNTEERS_IMPORT_ENABLED', 'VOLUNTEERS_IMPORT_CONFIRMATION_KEY', 'VOLUNTEERS_IMPORT_DEPLOYMENT_ID'];
const savedEnv = Object.fromEntries(envKeys.map(key => [key, process.env[key]]));
const geography = { country: 'Fixture Country', region: 'Fixture Region', district: 'Fixture District', locality: 'Fixture Town' };
const row = (sourceRow, overrides = {}) => ({
  sourceRow, firstName: `Synthetic ${sourceRow}`, patronymic: null, lastName: 'Fixture', dateOfStart: '2020-01-01T00:00:00Z',
  comment: null, isRestricted: false, causeOfRestriction: null, dateOfRestriction: null, address: null,
  contacts: [{ type: 'email', content: `fixture-${sourceRow}@example.test`, isRestricted: false }],
  outdatedNames: [], institutes: [], coordinators: ['fixture_coord'], publishers: [], ...overrides,
});

beforeEach(() => {
  process.env.VOLUNTEERS_IMPORT_ENABLED = 'true';
  process.env.VOLUNTEERS_IMPORT_CONFIRMATION_KEY = randomBytes(32).toString('base64url');
  process.env.VOLUNTEERS_IMPORT_DEPLOYMENT_ID = 'synthetic-volunteers-preview';
});

afterEach(async () => {
  for (const key of envKeys) {
    if (savedEnv[key] === undefined) delete process.env[key];
    else process.env[key] = savedEnv[key];
  }
  jest.restoreAllMocks();
  for (const id of [actorId, actorId + 1]) await resetKey(volunteersImportActorLimiter, String(id));
  await resetKey(volunteersImportIpLimiter, '::ffff:127.0.0.1');
});

async function actor(operations = volunteersImportOperations) {
  const role = await createAdministrator(operations);
  return { role, token: await makeAccessToken(role.id, actorId) };
}

function relationUser(role, userName = 'Fixture_Coord', isRestricted = false) {
  return User.create({ userName, firstName: 'Fixture', lastName: 'Account', roleId: role.id, isRestricted, password: 'unused-fixture' });
}

function upload(token, source, query = '', lang = 'en') {
  const request = global.api.post(path + query).set('Content-Type', 'application/json').set('x-lang', lang).expect('Cache-Control', 'no-store');
  if (token) request.set('Authorization', 'Bearer ' + token);
  if (Buffer.isBuffer(source)) request.serialize(value => value);
  return request.send(source);
}

async function preview(token, source, query, lang) {
  const { body } = await upload(token, source, query, lang).expect(200);
  return volunteersImportPreviewResponseSchema.parse(body).data;
}

function fixtureLocation() {
  return createLocation({ country: { name: geography.country }, region: { name: geography.region },
    district: { name: geography.district }, locality: { name: geography.locality } });
}

test('signs exact bytes and resolved database evidence on a read-only snapshot with a nonempty catalogue', async () => {
  const { role, token } = await actor();
  const coordinator = await relationUser(role, 'Фикстура_Коорд', true);
  await relationUser(role, 'Fixture_Publisher');
  const { country, region } = await fixtureLocation();
  await Volunteer.create({ firstName: 'Synthetic 7', lastName: 'Fixture' });
  const bytes = '\uFEFF' + JSON.stringify([row(7, {
    coordinators: ['фикстура_коорд'], publishers: ['fixture_publisher'],
    address: { countryId: country.id, ...geography }, manualGeography: { ...geography, locality: 'Unmapped Location' },
    outdatedNames: [{ firstName: 'Historical', patronymic: null, lastName: null }],
    institutes: [{ instituteName: 'Synthetic Institute', category: 1, isRestricted: true, isDeletable: false }],
  })], null, 2);
  const models = [Volunteer, VolunteerAddress, VolunteerContact, VolunteerCooperation, VolunteerSubscription,
    VolunteerInstitute, VolunteerOutdatedName, VolunteerSearch, ImportReceipt, AuditLog];
  const before = await Promise.all(models.map(model => model.count()));
  const sql = sequelize.query.bind(sequelize);
  let userReads = 0;
  jest.spyOn(sequelize, 'query').mockImplementation(async (statement, options) => {
    if (typeof statement === 'string' && statement.includes('FROM users u')) {
      const [settings] = await sql("SELECT current_setting('transaction_read_only') AS read_only, current_setting('transaction_isolation') AS isolation",
        { transaction: options.transaction });
      expect(settings).toEqual([{ read_only: 'on', isolation: 'repeatable read' }]);
      userReads++;
    }
    return sql(statement, options);
  });

  const first = await preview(token, bytes);
  expect(first).toMatchObject({ sourceValid: true, databaseValidation: 'passed', eligibleForConfirmation: true,
    counts: { totalRecords: 1, addresses: 1, resolvedAddresses: 1, contacts: 1, outdatedNames: 1, institutes: 1,
      coordinations: 1, resolvedCoordinations: 1, subscriptions: 1, resolvedSubscriptions: 1, eligibleRecords: 1,
      warnings: 3, blockingIssues: 0 } });
  expect(first.issues).toEqual(expect.arrayContaining(['MANUAL_GEOGRAPHY', 'DUPLICATE_NAME', 'USER_RESTRICTED']
    .map(code => expect.objectContaining({ code: `VOLUNTEERS_IMPORT.${code}`, severity: 'warning', row: 1, sourceRow: 7 }))));
  expect(JSON.stringify(first)).not.toMatch(/Unmapped Location|Synthetic 7|fixture[-_]7|Fixture Region|фикстура|fixture_publisher/i);
  const binding = volunteersImportBinding({ id: actorId, credentialVersion: 0 }, digest(bytes));
  const context = confirmationContext(sequelize.config, 'volunteers');
  const verify = data => verifyConfirmation(context, data.confirmation.token, binding);
  const claims = verify(first);
  expect(claims.expiresAt).toBe(Date.parse(first.confirmation.expiresAt));
  expect(() => verifyConfirmation(context, first.confirmation.token, { ...binding, requestDigest: digest(bytes.trimStart()) }))
    .toThrow('ERRORS.VOLUNTEERS_IMPORT.INVALID_CONFIRMATION');
  expect(() => verifyConfirmation(context, first.confirmation.token, { ...binding, actorUserId: actorId + 1 }))
    .toThrow('ERRORS.VOLUNTEERS_IMPORT.INVALID_CONFIRMATION');
  process.env.VOLUNTEERS_IMPORT_DEPLOYMENT_ID = 'another-fixture-deployment';
  expect(() => verifyConfirmation(confirmationContext(sequelize.config, 'volunteers'), first.confirmation.token, binding))
    .toThrow('ERRORS.VOLUNTEERS_IMPORT.INVALID_CONFIRMATION');
  process.env.VOLUNTEERS_IMPORT_DEPLOYMENT_ID = 'synthetic-volunteers-preview';
  const anotherPage = await preview(token, bytes, '?issueOffset=25', 'ru');
  expect(anotherPage.issues).toEqual([]);
  expect(anotherPage.counts.manualGeographies).toBe(1);
  expect(verify(anotherPage).reviewedState).toBe(claims.reviewedState);
  expect(userReads).toBe(2);
  expect(await Promise.all(models.map(model => model.count()))).toEqual(before);

  await coordinator.update({ isRestricted: false });
  const changedUser = await preview(token, bytes);
  expect(changedUser.counts.warnings).toBe(2);
  expect(verify(changedUser).reviewedState).not.toBe(claims.reviewedState);
  await Region.update({ shortName: 'Changed fixture label' }, { where: { id: region.id } });
  expect(verify(await preview(token, bytes)).reviewedState).not.toBe(verify(changedUser).reviewedState);
});

test('blocks ambiguous or missing users, incorrect geography and contacts already stored with either restriction status', async () => {
  const { token, role } = await actor();
  await relationUser(role);
  await relationUser(role, 'Café_fixture');
  await relationUser(role, 'Cafe\u0301_fixture');
  const { country } = await fixtureLocation();
  const extraRegion = await createRegion({ name: 'Other fixture region', shortName: 'Other fixture label', countryId: country.id });
  await createDistrict({ name: 'Wrong fixture district', regionId: extraRegion.id });
  await createRegion({ name: 'Other full name', shortName: geography.region, countryId: country.id });
  const existing = await Volunteer.create({ firstName: 'Separate existing person' });
  await VolunteerContact.bulkCreate([1, 2].map(sourceRow => ({ ...row(sourceRow).contacts[0],
    volunteerId: existing.id, isRestricted: sourceRow === 1 })));
  const data = await preview(token, JSON.stringify([
    row(1, { coordinators: ['café_fixture'], publishers: ['missing_user'], address: { countryId: country.id, ...geography } }),
    row(2, { address: { countryId: country.id, ...geography, region: extraRegion.name, district: geography.district } }),
    row(3, { address: { countryId: country.id, ...geography, country: 'Incorrect country' } }),
    row(4, { address: { countryId: country.id, ...geography, region: null } }),
    row(5, { firstName: 'Synthetic 6' }), row(6),
  ]));
  expect(data).toMatchObject({ sourceValid: true, databaseValidation: 'failed', eligibleForConfirmation: false,
    counts: { totalRecords: 6, eligibleRecords: 0, coordinations: 6, resolvedCoordinations: 5, resolvedAddresses: 1, warnings: 2 } });
  const findings = data.issues.map(({ row: index, code, field }) => [index, code.replace('VOLUNTEERS_IMPORT.', ''), field]);
  expect(findings).toEqual([
    [1, 'GEOGRAPHY_AMBIGUOUS', 'address.region'], [1, 'CONTACT_CONFLICT', 'contacts'], [1, 'USER_AMBIGUOUS', 'coordinators'],
    [1, 'USER_NOT_FOUND', 'publishers'], [2, 'GEOGRAPHY_NOT_FOUND', 'address.district'], [2, 'CONTACT_CONFLICT', 'contacts'],
    [3, 'GEOGRAPHY_COUNTRY_MISMATCH', 'address.countryId'],
    [5, 'DUPLICATE_NAME', 'firstName'], [6, 'DUPLICATE_NAME', 'firstName'],
  ]);
  expect(data.confirmation).toBeUndefined();
  await Region.update({ isRestricted: true }, { where: { id: extraRegion.id } });
  const restrictedLocation = await preview(token, JSON.stringify([row(7, {
    address: { countryId: country.id, ...geography, region: extraRegion.name, district: null, locality: null },
  })]));
  expect(restrictedLocation.issues[0]).toMatchObject({ code: 'VOLUNTEERS_IMPORT.GEOGRAPHY_RESTRICTED' });
});

test('skips source and database duplicate-name checks without a last name and still flags exact contacts', async () => {
  const { token, role } = await actor();
  await relationUser(role);
  const surnameMissing = { firstName: 'Synthetic Shared', lastName: null };
  const existing = await Volunteer.create(surnameMissing);
  await Volunteer.create({ firstName: 'Synthetic Existing', lastName: 'Fixture' });
  await VolunteerContact.create({ ...row(1).contacts[0], volunteerId: existing.id, isRestricted: true });

  const data = await preview(token, JSON.stringify([
    row(1, surnameMissing),
    row(2, surnameMissing),
    row(3, { firstName: 'Synthetic File' }),
    row(4, { firstName: 'Synthetic File', lastName: 'fixture' }),
    row(5, { firstName: 'Synthetic Existing' }),
  ]));

  expect(data.issues.map(({ sourceRow, code, severity }) => [sourceRow, code, severity])).toEqual([
    [1, 'VOLUNTEERS_IMPORT.CONTACT_CONFLICT', 'error'],
    [3, 'VOLUNTEERS_IMPORT.DUPLICATE_NAME', 'warning'],
    [4, 'VOLUNTEERS_IMPORT.DUPLICATE_NAME', 'warning'],
    [5, 'VOLUNTEERS_IMPORT.DUPLICATE_NAME', 'warning'],
  ]);
});

test('resolves unique localities through omitted parents while blocking ambiguous and restricted ancestry', async () => {
  const { token, role } = await actor();
  await relationUser(role);
  const { country, region, district } = await fixtureLocation();
  const otherDistrict = await createDistrict({ name: 'Other District', regionId: region.id, isRestricted: true });
  await createLocality({ name: 'Restricted Ancestry', shortName: 'Restricted Ancestry', districtId: otherDistrict.id });
  await createLocality({ name: 'Ambiguous Town', shortName: 'Ambiguous Town', districtId: otherDistrict.id });
  await createLocality({ name: 'Ambiguous Town', shortName: 'Ambiguous Town', districtId: district.id });
  const address = { ...geography, countryId: country.id, district: null };
  const data = await preview(token, JSON.stringify([
    row(1, { address }), row(2, { address: { ...address, region: null } }),
    row(3, { address: { ...address, locality: 'Restricted Ancestry' } }),
    row(4, { address: { ...address, locality: 'Ambiguous Town' } }),
    row(5, { address: { ...address, countryId: null, country: null } }),
  ]));
  expect(data.counts.resolvedAddresses).toBe(2);
  expect(data.issues.map(({ row: index, code, field }) => [index, code, field])).toEqual([
    [3, 'VOLUNTEERS_IMPORT.GEOGRAPHY_RESTRICTED', 'address.district'],
    [4, 'VOLUNTEERS_IMPORT.GEOGRAPHY_AMBIGUOUS', 'address.locality'],
    [5, 'VOLUNTEERS_IMPORT.GEOGRAPHY_PARENT_REQUIRED', 'address.country'],
  ]);
});

test('uses a federal city region with a warning only for the same source locality', async () => {
  const { token, role } = await actor();
  await relationUser(role);
  const country = await createCountry({ name: 'Россия' });
  const region = await createRegion({ countryId: country.id, name: 'г. Москва', shortName: 'Москва' });
  const address = { countryId: country.id, country: null, region: region.name, district: null, locality: 'Москва' };
  const good = await preview(token, JSON.stringify([row(1, { address })]));
  expect(good.eligibleForConfirmation).toBe(true);
  expect(good.issues).toEqual([expect.objectContaining({ code: 'VOLUNTEERS_IMPORT.FEDERAL_CITY_REGION_ONLY', severity: 'warning' })]);
  const bad = await preview(token, JSON.stringify([row(1, { address: { ...address, locality: 'Другой город' } })]));
  expect(bad.issues[0]).toMatchObject({ code: 'VOLUNTEERS_IMPORT.GEOGRAPHY_NOT_FOUND', severity: 'error' });
  const district = await createDistrict({ regionId: region.id });
  await createLocality({ districtId: district.id, name: 'г. Москва', shortName: 'Москва', isFederalCity: true, isRestricted: true });
  const restricted = await preview(token, JSON.stringify([row(1, { address })]));
  expect(restricted.issues[0]).toMatchObject({ code: 'VOLUNTEERS_IMPORT.GEOGRAPHY_RESTRICTED', severity: 'error' });
});

test('enforces upload limits, validates prepared data and pages issues without raw values', async () => {
  const { token, role } = await actor();
  await relationUser(role);
  await upload(token, Buffer.alloc(defaultVolunteersImportLimits.maxBytes + 1, 32)).expect(413);
  await upload(token, Buffer.from([0xff])).expect(400);
  await upload(token, '[]', '?issueOffset=-1').expect(422);
  const batch = Array.from({ length: 5000 }, (_, index) => row(index + 1));
  const result = await preview(token, JSON.stringify(batch));
  expect(result.counts).toMatchObject({ eligibleRecords: 5000, contacts: 5000, resolvedCoordinations: 5000 });
  expect(result.confirmation).toBeDefined();
  const oversized = await preview(token, JSON.stringify([...batch, row(5001)]));
  expect(oversized.issues[0].code).toBe('IMPORT.RECORD_LIMIT');
  const page = await preview(token, JSON.stringify(batch.slice(0, 27).map(record => ({ ...record, coordinators: ['missing_user'] }))),
    '?issueOffset=25', 'ru');
  expect(page.pagination.issues).toEqual({ offset: 25, limit: 25, total: 27 });
  expect(page.issues.map(issue => issue.row)).toEqual([26, 27]);
  expect(page.issues[0].message).toBe('Пользователь с таким именем не найден.');
  expect(page.confirmation).toBeUndefined();
  const invalid = await preview(token, JSON.stringify([row(1, { coordinators: [] })]));
  expect(invalid).toMatchObject({ sourceValid: false, databaseValidation: 'not_checked',
    issues: [expect.objectContaining({ code: 'VOLUNTEERS_IMPORT.COORDINATOR_REQUIRED', field: 'coordinators' })] });
  const repeatedKey = await preview(token, '[{"sourceRow":1,"source\\u0052ow":2}]');
  expect(repeatedKey.issues[0].code).toBe('IMPORT.DUPLICATE_KEY');
  const deep = await preview(token, '['.repeat(17) + '0' + ']'.repeat(17));
  expect(deep.issues[0].code).toBe('IMPORT.NESTING_LIMIT');
});

test('orders blocking errors before warnings across pages while preserving order within each severity', async () => {
  const { token, role } = await actor();
  await relationUser(role);
  const warnings = Array.from({ length: 26 }, (_, index) => row(index + 1, { manualGeography: geography }));
  const bytes = JSON.stringify([...warnings,
    row(27, { coordinators: ['missing_coordinator'], publishers: ['missing_publisher'] }),
    row(28, { coordinators: ['missing_coordinator'] }),
  ]);
  const first = await preview(token, bytes);
  const next = await preview(token, bytes, '?issueOffset=25');

  expect(first.issues).toHaveLength(25);
  expect(next.pagination.issues).toEqual({ offset: 25, limit: 25, total: 29 });
  expect([...first.issues, ...next.issues].map(({ severity, row, field }) => [severity, row, field])).toEqual([
    ['error', 27, 'coordinators'], ['error', 27, 'publishers'], ['error', 28, 'coordinators'],
    ...warnings.map(({ sourceRow }) => ['warning', sourceRow, 'manualGeography']),
  ]);
});

test('requires the feature flag, canonical Administrator identity and both live grants', async () => {
  const { role, token } = await actor();
  await upload(null, '[]').expect(401);
  process.env.VOLUNTEERS_IMPORT_ENABLED = 'false';
  await upload(token, '[]').expect(403).expect(({ body }) => expect(body.code).toBe('ERRORS.VOLUNTEERS_IMPORT.DISABLED'));
  process.env.VOLUNTEERS_IMPORT_ENABLED = 'true';
  const ordinary = await createRoleWithOperations(volunteersImportOperations, { name: 'Fixture Import Role' });
  await upload(await makeAccessToken(ordinary.id, actorId + 1), '[]').expect(403);
  for (const name of volunteersImportOperations) {
    await RolePermission.update({ access: false }, { where: { roleId: role.id, name } });
    await upload(token, '[]').expect(403);
    await RolePermission.update({ access: true }, { where: { roleId: role.id, name } });
  }
});

test('limits the actor independently of upload validation', async () => {
  const { token } = await actor();
  for (let index = 0; index < 12; index++) await upload(token, '[]').expect(200);
  await upload(token, '[]').expect(429).expect('Retry-After', /\d+/);
});

test('keeps database errors, source contents and unknown import paths out of diagnostics', async () => {
  const { token } = await actor();
  const errors = jest.spyOn(logger, 'error').mockImplementation(() => {});
  const sql = sequelize.query.bind(sequelize);
  jest.spyOn(sequelize, 'query').mockImplementation((statement, options) => {
    if (typeof statement === 'string' && statement.includes('FROM users u')) throw new Error('fixture-private-sql-value');
    return sql(statement, options);
  });
  const response = await upload(token, JSON.stringify([row(1, { comment: 'fixture-private-body' })]))
    .set('X-Request-Id', 'fixture-private-header').expect(500);
  expect(response.body).toMatchObject({ code: 'ERRORS.VOLUNTEERS_IMPORT.PREVIEW_FAILED', data: null });
  const unknown = await global.api.post('/api/volunteers/import/fixture-private-path').expect('Cache-Control', 'no-store').expect(404);
  expect(JSON.stringify([response.body, unknown.body, errors.mock.calls])).not.toMatch(/fixture-private-|fixture-1@example\.test/);
  expect(errors.mock.calls.some(([, message]) => message === 'Volunteers import request failed')).toBe(true);
});
