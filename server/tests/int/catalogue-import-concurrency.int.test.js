import { randomBytes } from 'node:crypto';
import { jest } from '@jest/globals';
import sequelize from '../../database.js';
import { homesImportOperations } from '../../import/homes-access.js';
import { seniorsImportOperations } from '../../import/seniors-access.js';
import { volunteersImportOperations } from '../../import/volunteers-access.js';
import { Home, HomeAddress, ImportReceipt, Senior, User, Volunteer } from '../../models/index.js';
import * as rate from '../../security/rate-limit.js';
import { makeAccessToken } from './factories/access-token.js';
import { createAdministrator } from './factories/role.js';
import { createLocation } from './factories/toponym.js';

const entities = [
  { route: 'homes', prefix: 'HOMES', actorId: 42 },
  { route: 'seniors', prefix: 'SENIORS', actorId: 43 },
  { route: 'volunteers', prefix: 'VOLUNTEERS', actorId: 44 },
];
const settings = ['ENABLED', 'CONFIRMATION_KEY', 'DEPLOYMENT_ID', 'MAINTENANCE'];
const env = (prefix, setting) => `${prefix}_IMPORT_${setting}`;
const initialEnv = Object.fromEntries(entities.flatMap(({ prefix }) =>
  settings.map(setting => [env(prefix, setting), process.env[env(prefix, setting)]])));

beforeEach(() => {
  for (const { prefix } of entities) {
    process.env[env(prefix, 'ENABLED')] = 'true';
    process.env[env(prefix, 'CONFIRMATION_KEY')] = randomBytes(32).toString('base64url');
    process.env[env(prefix, 'DEPLOYMENT_ID')] = 'catalogue-import-fixture';
    delete process.env[env(prefix, 'MAINTENANCE')];
  }
});

afterEach(async () => {
  jest.restoreAllMocks();
  for (const [name, value] of Object.entries(initialEnv)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  for (const { route, actorId } of entities) {
    await rate.resetKey(rate[route + 'ImportActorLimiter'], String(actorId));
    await rate.resetKey(rate[route + 'ImportIpLimiter'], '::ffff:127.0.0.1');
  }
});

async function prepareCatalogue() {
  const role = await createAdministrator([...homesImportOperations, ...seniorsImportOperations,
    ...volunteersImportOperations, 'DELETE_VOLUNTEER']);
  await makeAccessToken(role.id, 1);
  const { country, region, district, locality } = await createLocation({
    country: { id: 143, name: 'Russia' },
    region: { name: 'Fixture Region' },
    district: { name: 'Fixture District' },
    locality: { name: 'Fixture Locality' },
  });
  const existingHome = await Home.create({ homeName: 'Existing Fixture Home', officialName: 'Fixture Home' });
  await HomeAddress.create({ homeId: existingHome.id, countryId: country.id, regionId: region.id, districtId: district.id,
    localityId: locality.id, postalCode: '123456', postalName: 'Fixture Home', fullPostalAddress: 'Fixture address' });
  const coordinator = await User.create({ id: 45, userName: 'fixture_coord', firstName: 'Fixture', lastName: 'Coordinator',
    roleId: role.id, password: 'unused-fixture' });
  const existingVolunteer = await Volunteer.create({ firstName: 'Existing fixture' });
  const date = '2025-01-01T00:00:00.000Z';
  const uploads = [
    { version: 1, homes: [{ id: '1'.repeat(24), homeName: 'Imported Fixture Home', officialName: 'Fixture Home',
      isActive: true, noAddress: false, specialHome: false, acceptableForSchool: false, updateDates: [date],
      address: { countryId: country.id, region: region.name, district: district.name, locality: locality.name,
        postalCode: '123456', postalName: 'Fixture Home' } }], partners: [], relationships: [] },
    [{ legacyIds: ['2'.repeat(24)], homeName: existingHome.homeName, region: region.name,
      firstName: 'Fixture', lastName: 'Resident', birthDate: '1944-02-29', gender: 'female',
      dateOfStart: date, isRestricted: false, spouseId: null }],
    [{ sourceRow: 1, firstName: 'Synthetic', patronymic: null, lastName: 'Volunteer', dateOfStart: date, comment: null,
      isRestricted: false, causeOfRestriction: null, dateOfRestriction: null, address: null,
      contacts: [{ type: 'email', content: 'catalogue-fixture@example.test', isRestricted: false }],
      outdatedNames: [], institutes: [], coordinators: [coordinator.userName], publishers: [] }],
  ];
  const imports = {};
  for (const [index, { route, actorId }] of entities.entries()) {
    const token = await makeAccessToken(role.id, actorId);
    const bytes = JSON.stringify(uploads[index]);
    const authorization = 'Bearer ' + token;
    const key = `catalogue-fixture-key-${route}`;
    const post = action => global.api.post(`/api/${route}/import/${action}`).set('Authorization', authorization)
      .expect('Cache-Control', 'no-store');
    const preview = () => post('preview').set('Content-Type', 'application/json').send(bytes).expect(200);
    const { body } = await preview();
    expect(body.data.eligibleForConfirmation).toBe(true);
    imports[route] = {
      authorization, preview,
      commit: () => post('commit').set('Content-Type', 'application/json').set('Idempotency-Key', key)
        .set('Import-Confirmation', body.data.confirmation.token).send(bytes),
      receipt: () => post('receipt').set('Idempotency-Key', key),
    };
  }
  return { ...imports, coordinator, existingVolunteer };
}

function pauseReceipt(entity, fail = false) {
  const original = ImportReceipt.create.bind(ImportReceipt);
  const reached = Promise.withResolvers();
  const release = Promise.withResolvers();
  const spy = jest.spyOn(ImportReceipt, 'create').mockImplementation(async (record, options) => {
    const receipt = await original(record, options);
    if (record.entityType === entity) {
      reached.resolve();
      await release.promise;
      if (fail) throw new Error('Synthetic rollback');
    }
    return receipt;
  });
  return { reached: reached.promise, release: release.resolve, spy };
}

const busy = code => ({ body }) => expect(body).toMatchObject({ code, data: null });

test('serializes overlapping Homes, Seniors and Volunteers commits while allowing reads', async () => {
  const { homes, seniors, volunteers, existingVolunteer } = await prepareCatalogue();
  const pause = pauseReceipt('homes');
  const active = homes.commit().expect(201).then(result => result);
  try {
    await Promise.race([active, pause.reached]);
    await homes.receipt().expect(404);
    await seniors.preview();
    await volunteers.preview();
    await global.api.get('/api/volunteers/check-volunteer-before-delete/' + existingVolunteer.id)
      .set('Authorization', volunteers.authorization).expect(200).expect({ data: 0 });
    await global.api.delete('/api/volunteers/delete-volunteer/' + existingVolunteer.id)
      .set('Authorization', volunteers.authorization).expect(503).expect(busy('ERRORS.CATALOGUE_IMPORT.BUSY'));
    const query = sequelize.query.bind(sequelize);
    jest.spyOn(sequelize, 'query').mockImplementation(async (sql, options) => {
      if (typeof sql === 'string' && sql.startsWith('SELECT pg_advisory_xact_lock(')) {
        await query("SET LOCAL lock_timeout = '100ms'", options);
      }
      return query(sql, options);
    });
    await Promise.all([
      seniors.commit().expect(409).expect(busy('ERRORS.SENIORS_IMPORT.BUSY')),
      volunteers.commit().expect(409).expect(busy('ERRORS.VOLUNTEERS_IMPORT.BUSY')),
    ]);
    expect(await ImportReceipt.count()).toBe(0);
  } finally {
    pause.release();
    await active;
    jest.restoreAllMocks();
  }
  await Promise.all([seniors.commit().expect(201), volunteers.commit().expect(201)]);
  expect(await Promise.all([Home.count(), Senior.count(), Volunteer.count(), ImportReceipt.count()])).toEqual([2, 1, 2, 3]);
});

test('fences user-reference writes during Volunteers Commit and releases all locks on rollback', async () => {
  const { volunteers, coordinator, existingVolunteer } = await prepareCatalogue();
  const pause = pauseReceipt('volunteers', true);
  const active = volunteers.commit().expect(500).expect(busy('ERRORS.VOLUNTEERS_IMPORT.COMMIT_FAILED')).then(result => result);
  try {
    await Promise.race([active, pause.reached]);
    expect(await User.findByPk(coordinator.id)).not.toBeNull();
    await expect(sequelize.transaction(transaction =>
      sequelize.query('LOCK TABLE users IN ROW SHARE MODE NOWAIT', { transaction }),
    )).rejects.toMatchObject({ original: { code: '55P03' } });
    await volunteers.receipt().expect(404);
  } finally {
    pause.release();
    await active;
    pause.spy.mockRestore();
  }
  expect(await Volunteer.count()).toBe(1);
  expect(await ImportReceipt.count()).toBe(0);
  await global.api.delete('/api/volunteers/delete-volunteer/' + existingVolunteer.id)
    .set('Authorization', volunteers.authorization).expect(200);
  await volunteers.commit().expect(201);
  await volunteers.receipt().expect(200);
});
