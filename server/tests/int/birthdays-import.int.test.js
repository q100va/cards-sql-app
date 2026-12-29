import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { jest } from '@jest/globals';
import { birthdayOperations } from '../../../shared/dist/schemas/birthdays-import.schema.js';
import { birthdayCommitResponseSchema } from '../../../shared/dist/schemas/birthdays-import-commit.schema.js';
import { auditDiffSchema } from '../../../shared/dist/schemas/audit.schema.js';
import sequelize from '../../database.js';
import { AuditLog, ImportReceipt, Occasion, Order, OrderRecipient, Recipient, RolePermission, Senior,
  Volunteer, VolunteerContact } from '../../models/index.js';
import { birthdaysImportActorLimiter, birthdaysImportIpLimiter, resetKey } from '../../security/rate-limit.js';
import { makeAccessToken } from './factories/access-token.js';
import { createAdministrator } from './factories/role.js';
import { createHome } from './factories/home.js';
import { createCountry, createRegion } from './factories/toponym.js';

const key = 'birthday-request-001';
const other = 'birthday-request-002';
const occasion = { type: 1, year: 2023, month: 9, status: 2 };
const person = { firstName: 'Senior', lastName: 'Fixture', patronymic: null, birthDate: '1949-09-29' };
const recipient = { recipientKey: 'r1', seniorKey: { ...person, homeName: 'Test Home' }, fullNameSnapshot: 'Original',
  daySnapshot: 29, monthSnapshot: 9, yearSnapshot: 1949, regionNameSnapshot: 'North', homeNameSnapshot: 'Test Home',
  addressSnapshot: 'Previous address', category: 'A', specialComment: 'School', acceptableForSchool: true, plusAmount: 1, isAbsent: false };
const order = { orderKey: 'o1', createdAt: '2023-08-01T03:04:05.123Z', orderDate: '8/1/2023', userName: 'auth_fixture_42',
  volunteerKey: { firstName: 'Volunteer', lastName: null, patronymic: null, contactType: 'email', contact: 'fixture@example.com' },
  instituteKey: null, historicalInstituteName: 'Old group', amount: 1, status: 2, source: 8, comment: 'VK',
  recipients: [{ recipientKey: 'r1', homeName: 'Test Home', recipientStatus: 2, residenceException: { type: 'reviewed', approved: true } }] };
const bytes = JSON.stringify({ recipientsFile: { occasion, recipients: [recipient] },
  ordersFile: { occasion, orders: [order, { ...order, orderKey: 'o2', status: 3, source: 1 }] } });
const expected = { recipients: 1, orders: 2, links: 2, eligiblePluses: 1 };
const saved = Object.fromEntries(['ENABLED', 'DEPLOYMENT_ID', 'CONFIRMATION_KEY'].map(suffix => {
  const name = 'BIRTHDAYS_IMPORT_' + suffix;
  return [name, process.env[name]];
}));
let actor, role, home;
beforeEach(async () => {
  process.env.BIRTHDAYS_IMPORT_ENABLED = 'true';
  process.env.BIRTHDAYS_IMPORT_DEPLOYMENT_ID = 'birthday-fixture';
  process.env.BIRTHDAYS_IMPORT_CONFIRMATION_KEY = randomBytes(32).toString('base64url');
  role = await createAdministrator(birthdayOperations);
  actor = await makeAccessToken(role.id);
  home = await createHome();
  const country = await createCountry();
  await createRegion({ name: 'North', shortName: 'N', countryId: country.id });
  await Senior.create({ ...person, homeId: home.id, gender: 'female', isRestricted: true });
  const volunteer = await Volunteer.create({ firstName: 'Volunteer' });
  await VolunteerContact.create({ volunteerId: volunteer.id, type: 'email', content: 'fixture@example.com', isRestricted: true });
});

afterEach(async () => {
  jest.restoreAllMocks();
  for (const [name, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  await resetKey(birthdaysImportActorLimiter, '42');
  await resetKey(birthdaysImportIpLimiter, '::ffff:127.0.0.1');
});

function post(action, idempotencyKey) {
  const req = global.api.post('/api/birthdays/import/' + action).set('Authorization', 'Bearer ' + actor).expect('Cache-Control', 'no-store');
  return idempotencyKey ? req.set('Idempotency-Key', idempotencyKey) : req;
}
const preview = () => post('preview').type('json').send(bytes).expect(200);
async function confirm() {
  const { body: { data } } = await preview();
  expect(data).toMatchObject({ ready: true, eligibleForConfirmation: true, counts: expected });
  return data.confirmation.token;
}
function commit(token, requestKey = key, source = bytes) {
  const req = post('commit', requestKey).type('json');
  if (token) req.set('Import-Confirmation', token);
  return req.send(source);
}
const totals = () => Promise.all([Occasion, Recipient, Order, OrderRecipient, ImportReceipt].map(m => m.count())
  .concat(AuditLog.count({ where: { model: 'import_receipts' } })));

test('migration is repeatable, an empty occasion is reused and historical data and keys survive', async () => {
  const sql = await readFile(new URL('../../migrations/010-birthday-import.sql', import.meta.url), 'utf8');
  await sequelize.transaction(async transaction => {
    await sequelize.query(sql, { transaction });
    await sequelize.query(sql, { transaction });
  });
  await Occasion.create(occasion);
  const { body } = await commit(await confirm()).expect(201);
  expect(birthdayCommitResponseSchema.parse(body).data).toMatchObject({ counts: expected, replayed: false });
  expect(await totals()).toEqual([1, 1, 2, 2, 1, 1]);
  expect((await Occasion.findOne()).amount).toBe(1);
  const stored = await Recipient.unscoped().findOne();
  expect(stored.toJSON()).toMatchObject({ recipientKey: 'r1', acceptableForSchool: true, plusAmount: 1,
    fullNameSnapshot: 'Original', addressSnapshot: 'Previous address', homeIdSnapshot: home.id });
  const original = await Order.unscoped().findOne({ where: { orderKey: 'o1' } });
  expect(original.createdAt.toISOString()).toBe(order.createdAt);
  expect(original.toJSON()).toMatchObject({ status: 2, source: 8, comment: 'VK', birthdayHistory: { historicalInstituteName: 'Old group' } });
  expect((await OrderRecipient.unscoped().findOne({ where: { orderId: original.id } })).toJSON()).toMatchObject({
    recipientId: stored.id, seniorId: stored.seniorId, recipientStatus: 2, birthdayHistory: { residenceException: { approved: true } },
  });
  expect(auditDiffSchema.safeParse((await AuditLog.findOne({ where: { model: 'import_receipts' } })).diff).success).toBe(true);
  const again = (await preview()).body.data;
  expect(again).toMatchObject({ ready: false, classification: 'present', completed: { receipt: body.data.receipt } });
  expect(again.confirmation).toBeUndefined();
  await expect(Order.update({ orderKey: 'o1' }, { where: { orderKey: 'o2' } })).rejects.toMatchObject({ name: 'SequelizeUniqueConstraintError' });
});

test('lost response can be recovered without new writes, including after disabling imports', async () => {
  const { body } = await commit(await confirm()).expect(201);
  const before = await totals();
  process.env.BIRTHDAYS_IMPORT_ENABLED = 'false';
  delete process.env.BIRTHDAYS_IMPORT_CONFIRMATION_KEY;
  expect((await post('receipt', key).expect(200)).body.data).toEqual({ counts: expected, receipt: body.data.receipt });
  for (const k of [key, other]) {
    expect((await commit(null, k).expect(200)).body.data).toEqual({ ...body.data, replayed: true });
  }
  await commit(null, key, bytes + ' ').expect(409);
  expect(await totals()).toEqual(before);
});

test('concurrent submissions serialize and return the same receipt', async () => {
  const token = await confirm();
  const results = await Promise.all([commit(token), commit(token, other)]);
  expect(results.map(r => r.status).sort()).toEqual([200, 201]);
  expect(results[0].body.data.receipt).toEqual(results[1].body.data.receipt);
  expect(await totals()).toEqual([1, 1, 2, 2, 1, 1]);
});

test('a changed file, changed reviewed state and revoked grants are rejected', async () => {
  const token = await confirm();
  await commit(token, key, bytes.replace('Original', 'Changed')).expect(400);
  await commit(token, key, bytes.replace('VK', 'Changed')).expect(400);
  await Occasion.create(occasion);
  const stale = await commit(token).expect(409);
  expect(stale.body.code).toBe('ERRORS.BIRTHDAYS_IMPORT.STALE_PREVIEW');
  const fresh = await confirm();
  await RolePermission.update({ access: false }, { where: { roleId: role.id, name: 'ADD_NEW_ORDER' } });
  await commit(fresh).expect(403);
  expect(await totals()).toEqual([1, 0, 0, 0, 0, 0]);
});

test('revoking only IMPORT_ORDERS denies all birthday endpoints with the same session and signed preview', async () => {
  const token = await confirm();
  const permission = { roleId: role.id, name: 'IMPORT_ORDERS' };
  await RolePermission.update({ access: false }, { where: permission });
  await post('preview').type('json').send(bytes).expect(403);
  await commit(token).expect(403);
  await post('receipt', key).expect(403);
  expect(await totals()).toEqual([0, 0, 0, 0, 0, 0]);
  await RolePermission.update({ access: true }, { where: permission });
  await commit(await confirm()).expect(201);
  await post('receipt', key).expect(200);
  await RolePermission.update({ access: false }, { where: permission });
  await post('receipt', key).expect(403);
  await commit(null).expect(403);
});

test('failure during audit rolls back occasion, keys, graph and receipt', async () => {
  const token = await confirm();
  const audit = jest.spyOn(AuditLog, 'create').mockRejectedValueOnce(new Error('synthetic late failure'));
  await commit(token).expect(500);
  expect(audit).toHaveBeenCalledWith(expect.objectContaining({ model: 'import_receipts' }), expect.anything());
  expect(await totals()).toEqual([0, 0, 0, 0, 0, 0]);
  await post('receipt', key).expect(404);
});
