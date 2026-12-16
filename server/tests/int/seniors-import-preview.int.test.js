import { randomBytes } from 'node:crypto';
import { jest } from '@jest/globals';
import { defaultSeniorsImportLimits, seniorsImportPreviewResponseSchema } from '../../../shared/dist/schemas/seniors-import-preview.schema.js';
import sequelize from '../../database.js';
import { confirmationContext, digest, verifyConfirmation } from '../../import/confirmation.js';
import { seniorsImportBinding, seniorsImportOperations } from '../../import/seniors-access.js';
import { SENIORS_IMPORT_PREVIEW_PATH as path } from '../../logging/request-path.js';
import { AuditLog, HomeAddress, ImportReceipt, RolePermission, Senior, SeniorImportMapping } from '../../models/index.js';
import { resetKey, seniorsImportActorLimiter, seniorsImportIpLimiter } from '../../security/rate-limit.js';
import { makeAccessToken } from './factories/access-token.js';
import { createHome } from './factories/home.js';
import { createAdministrator, createRoleWithOperations } from './factories/role.js';
import { createCountry, createRegion } from './factories/toponym.js';

const actorId = 42;
const oid = number => number.toString(16).padStart(24, '0');
const envKeys = ['SENIORS_IMPORT_ENABLED', 'SENIORS_IMPORT_CONFIRMATION_KEY', 'SENIORS_IMPORT_DEPLOYMENT_ID'];
const savedEnv = Object.fromEntries(envKeys.map(key => [key, process.env[key]]));
const birthDate = '1944-02-29';

beforeEach(() => {
  process.env.SENIORS_IMPORT_ENABLED = 'true';
  process.env.SENIORS_IMPORT_CONFIRMATION_KEY = randomBytes(32).toString('base64url');
  process.env.SENIORS_IMPORT_DEPLOYMENT_ID = 'synthetic-seniors-preview';
});

afterEach(async () => {
  for (const key of envKeys) {
    if (savedEnv[key] === undefined) delete process.env[key];
    else process.env[key] = savedEnv[key];
  }
  jest.restoreAllMocks();
  await resetKey(seniorsImportActorLimiter, String(actorId));
  await resetKey(seniorsImportIpLimiter, '::ffff:127.0.0.1');
});

const row = (number, extra = {}) => ({
  legacyIds: [oid(number)], region: 'АЛТАЙСКИЙ', homeName: 'Fixture Home', firstName: 'Fixture',
  lastName: 'Synthetic', birthDate, gender: 'female', dateOfStart: '2020-01-01T00:00:00Z', isRestricted: false, ...extra,
});

async function home(homeName = 'Fixture Home', regionName = 'Алтайский край', { isRestricted = false } = {}) {
  const country = await createCountry({ name: `Fixture Country ${regionName}` });
  const region = await createRegion({ name: regionName, shortName: regionName, countryId: country.id });
  return addHome(homeName, region, isRestricted);
}

async function addHome(homeName, region, isRestricted = false) {
  const result = await createHome({ homeName });
  await HomeAddress.create({ homeId: result.id, countryId: region.countryId, regionId: region.id, isRestricted,
    postalCode: '123456', postalName: homeName, fullPostalAddress: 'Fixture address' });
  return result;
}

async function actor(operations = seniorsImportOperations) {
  const role = await createAdministrator(operations);
  return { role, token: await makeAccessToken(role.id, actorId) };
}

function request(token, source, query = '', lang = 'en') {
  const upload = global.api.post(path + query).set('Content-Type', 'application/json').set('x-lang', lang).expect('Cache-Control', 'no-store');
  if (token) upload.set('Authorization', 'Bearer ' + token);
  if (Buffer.isBuffer(source)) upload.serialize(value => value);
  return upload.send(source);
}

async function preview(token, source, query, lang) {
  const { body } = await request(token, source, query, lang).expect(200);
  return seniorsImportPreviewResponseSchema.parse(body).data;
}

test('signs the exact clean source on a read-only snapshot and keeps the reviewed plan stable across pages', async () => {
  const { token } = await actor();
  await home();
  await home('Fixture Home', 'Other Region');
  const bytes = JSON.stringify([row(1, { legacyIds: [oid(1), oid(3)] }), row(2, { region: 'other region' })], null, 2);
  const models = [Senior, SeniorImportMapping, ImportReceipt, AuditLog];
  const before = await Promise.all(models.map(model => model.count()));
  const findAll = Senior.findAll.bind(Senior);
  let checked = 0;
  jest.spyOn(Senior, 'findAll').mockImplementation(async options => {
    const [settings] = await sequelize.query(
      "SELECT current_setting('transaction_read_only') AS read_only, current_setting('transaction_isolation') AS isolation",
      { transaction: options.transaction },
    );
    expect(settings).toEqual([{ read_only: 'on', isolation: 'repeatable read' }]);
    checked++;
    return findAll(options);
  });

  const initial = await preview(token, bytes);
  const otherPage = await preview(token, bytes, '?issueOffset=25', 'ru');
  const binding = seniorsImportBinding({ id: actorId, credentialVersion: 0 }, digest(bytes));
  const context = confirmationContext(sequelize.config, 'seniors');
  const claim = verifyConfirmation(context, initial.confirmation.token, binding);
  expect(verifyConfirmation(context, otherPage.confirmation.token, binding).reviewedState).toBe(claim.reviewedState);
  expect(() => verifyConfirmation(context, initial.confirmation.token, { ...binding, requestDigest: digest(bytes + ' ') }))
    .toThrow('ERRORS.SENIORS_IMPORT.INVALID_CONFIRMATION');
  expect(initial).toMatchObject({ sourceValid: true, databaseValidation: 'passed', eligibleForConfirmation: true,
    counts: { totalRecords: 2, legacyIds: 3, resolvedHomes: 2, resolvedRecords: 2, eligibleRecords: 2 }, issues: [] });
  expect(initial.confirmation.expiresAt).toBe(new Date(claim.expiresAt).toISOString());
  expect(JSON.stringify(initial)).not.toContain('Synthetic');
  expect(checked).toBe(2);
  expect(await Promise.all(models.map(model => model.count()))).toEqual(before);
});

test('reports row-specific home, mapping and resident conflicts without exposing import data', async () => {
  const { token } = await actor();
  const resolved = await home();
  const existing = await Senior.create({ homeId: resolved.id, firstName: '  Фёдор  ', lastName: 'Фамилия', birthDate, gender: 'female' });
  await SeniorImportMapping.create({ legacyObjectId: oid(1), seniorId: existing.id });
  const region = await createRegion({ name: 'Second Region', shortName: 'Second Region' });
  await addHome('Ambiguous Fixture', region);
  await addHome('Ambiguous Fixture', region);
  await addHome('Historical Fixture', region, true);
  const data = await preview(token, JSON.stringify([
    row(1, { firstName: 'федор', lastName: 'фамилия' }), row(2, { homeName: 'fixture home' }),
    row(3, { homeName: 'Ambiguous Fixture', region: 'SECOND REGION' }),
    row(4), row(5, { firstName: 'FIXTURE' }),
    row(6, { firstName: 'ФЕДОР', lastName: 'Фамилия', birthDate: '1944-02-15', comment: 'День рождения неизвестен' }),
    row(7, { homeName: 'Historical Fixture', region: 'Second Region' }),
  ]));
  expect(data.counts).toEqual({ totalRecords: 7, legacyIds: 7, resolvedHomes: 1, resolvedRecords: 4, eligibleRecords: 0 });
  expect(data.issues.map(({ row: index, code }) => [index, code])).toEqual([
    [1, 'SENIORS_IMPORT.LEGACY_ID_ALREADY_MAPPED'], [1, 'SENIORS_IMPORT.IDENTITY_REVIEW_REQUIRED'],
    [1, 'SENIORS_IMPORT.DUPLICATE_RESIDENT_IN_DATABASE'], [2, 'SENIORS_IMPORT.HOME_NOT_FOUND'],
    [3, 'SENIORS_IMPORT.HOME_AMBIGUOUS'], [4, 'SENIORS_IMPORT.DUPLICATE_RESIDENT_IN_SOURCE'],
    [5, 'SENIORS_IMPORT.DUPLICATE_RESIDENT_IN_SOURCE'], [6, 'SENIORS_IMPORT.IDENTITY_REVIEW_REQUIRED'],
    [7, 'SENIORS_IMPORT.HOME_NOT_FOUND'],
  ]);
  expect(JSON.stringify(data)).not.toMatch(/Ф[аеё]дор|федор|Фамилия|Fixture Home|000000000000000000000001/i);
  expect(data.confirmation).toBeUndefined();
});

test('enforces the dedicated byte and record limits and pages sanitized source issues', async () => {
  const { token } = await actor();
  await request(token, Buffer.alloc(defaultSeniorsImportLimits.maxBytes + 1, 32)).expect(413)
    .expect(({ body }) => expect(body).toMatchObject({ code: 'IMPORT.FILE_TOO_LARGE', data: null }));
  const overRecords = await preview(token, JSON.stringify(Array.from({ length: 5001 }, (_, index) => row(index + 1))));
  expect(overRecords).toMatchObject({ counts: { totalRecords: 5001, eligibleRecords: 0 }, databaseValidation: 'not_checked',
    issues: [expect.objectContaining({ code: 'IMPORT.RECORD_LIMIT' })] });

  await home();
  const atRecordLimit = Array.from({ length: 5000 }, (_, index) => row(index + 1, {
    birthDate: new Date(Date.UTC(1900, 0, index + 1)).toISOString().slice(0, 10),
  }));
  const ready = await preview(token, JSON.stringify(atRecordLimit));
  expect(ready.counts).toMatchObject({ totalRecords: 5000, eligibleRecords: 5000 });
  expect(ready.confirmation).toBeDefined();

  const bytes = JSON.stringify(Array.from({ length: 27 }, (_, index) => row(index + 1, { birthDate: '1943-02-29' })));
  const data = await preview(token, bytes, '?issueOffset=25', 'ru');
  expect(data.pagination.issues).toEqual({ offset: 25, limit: 25, total: 27 });
  expect(data.issues.map(issue => issue.row)).toEqual([26, 27]);
  expect(data.issues[0]).toMatchObject({ message: 'Значение не соответствует формату подготовленной записи.', field: 'birthDate' });
  expect(data.confirmation).toBeUndefined();

  const duplicate = await preview(token, JSON.stringify([row(10), row(10)]));
  expect(duplicate.issues).toEqual([expect.objectContaining({ row: 2, field: 'legacyIds', code: 'SENIORS_IMPORT.DUPLICATE_LEGACY_ID' })]);
  expect(duplicate.confirmation).toBeUndefined();
  const repeatedKey = await preview(token, '[{"legacyIds":[],"legacy\\u0049ds":[]}]');
  expect(repeatedKey.issues[0].code).toBe('IMPORT.DUPLICATE_KEY');
  await request(token, Buffer.from([0xff])).expect(400)
    .expect(({ body }) => expect(body).toMatchObject({ code: 'ERRORS.SENIORS_IMPORT.INVALID_UTF8', data: null }));
  await request(token, '[]', '?issueOffset=-1').expect(422);
});

test('checks sign-in, the flag, canonical Administrator identity, and both grants before preview', async () => {
  await request(null, '[]').expect(401);
  const { role, token } = await actor();
  process.env.SENIORS_IMPORT_ENABLED = 'false';
  await request(token, '[]').expect(403).expect(({ body }) => expect(body.code).toBe('ERRORS.SENIORS_IMPORT.DISABLED'));
  process.env.SENIORS_IMPORT_ENABLED = 'true';
  await RolePermission.update({ access: false }, { where: { roleId: role.id, name: 'ADD_NEW_SENIOR' } });
  await request(token, '[]').expect(403);
  const otherRole = await createRoleWithOperations(seniorsImportOperations, { name: 'Synthetic Import Role' });
  const otherToken = await makeAccessToken(otherRole.id, actorId + 1);
  await request(otherToken, '[]').expect(403);
});
