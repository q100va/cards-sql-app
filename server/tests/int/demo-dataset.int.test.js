import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { QueryTypes } from 'sequelize';
import { REPORT_FREQUENCY, REPORT_TYPE } from '../../../shared/dist/constants/reports.js';
import { adminPasswordResetResponseSchema } from '../../../shared/dist/schemas/user.schema.js';
import sequelize from '../../database.js';
import {
  AuditLog, Country, Home, HomeSearch, ImportReceipt, Occasion, Order, Partner, RefreshToken, Role,
  RolePermission, Senior, User, UserContact, UserSearch, Volunteer, VolunteerSearch,
} from '../../models/index.js';
import { checkDemoDataset, seedDemoDataset } from '../../scripts/demo-dataset.mjs';
import { demoRoleNames, expectedDemoRoleGrants } from '../../scripts/demo-roles.mjs';
import { readDemoTarget } from '../../scripts/demo-target.mjs';
import { hashPassword } from '../../security/passwords.mjs';
import { generateTemporaryPassword } from '../../security/temporary-password.js';

const asOf = new Date('2025-12-10T12:00:00.000Z');
const administratorName = 'fixture-admin';
const secret = () => generateTemporaryPassword();
const authorization = (req, token) => req.set('Authorization', `Bearer ${token}`);

function isolatedTarget() {
  const { host, port, database, username, password } = sequelize.config;
  if (!process.env.CARDS_TEST_ENV_FILE || host !== '127.0.0.1' || !/^test_[a-z0-9_]+$/.test(database)) {
    throw new Error('Demo seed integration requires the identity-verified disposable bootstrap harness.');
  }
  return {
    NODE_ENV: 'production',
    DATABASE_URL: `postgres://${encodeURIComponent(username)}:${encodeURIComponent(password)}@${host}:${port}/${database}`,
    CARDS_DEMO_APPROVED_TARGET: `${host}:${port}/${database}`,
    CARDS_DEMO_DATABASE_MARKER: randomBytes(16).toString('hex'),
    PASSWORD_PEPPER: process.env.PASSWORD_PEPPER,
  };
}

async function cli(file, args, env, inputs) {
  const child = spawn(process.execPath, ['--import', './server/tests/bootstrap/terminal-shim.mjs',
    `server/scripts/${file}`, ...args], { env: { ...process.env, NODE_OPTIONS: '', ...env } });
  let stdout = '';
  let stderr = '';
  let done = false;
  child.stdout.on('data', chunk => { stdout += chunk; });
  child.stderr.on('data', chunk => { stderr += chunk; });
  const exit = new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('close', status => { done = true; resolve(status); });
  });
  try {
    for (const [question, answer] of inputs) {
      for (let i = 0; i < 600 && !done && !stdout.includes(question); i++) await delay(25);
      if (!stdout.includes(question)) throw new Error(`The CLI did not reach the expected prompt: ${question}`);
      child.stdin.write(`${answer}\r`);
    }
    child.stdin.end();
    for (let i = 0; i < 600 && !done; i++) await delay(25);
    if (!done) throw new Error('The CLI did not exit after the fixture input.');
    return { status: await exit, stdout, stderr };
  } finally {
    if (!done) child.kill();
  }
}

async function bootstrap() {
  const env = isolatedTarget();
  const target = readDemoTarget(env);
  const [identity] = await sequelize.query('SELECT current_database() AS name', { type: QueryTypes.SELECT });
  expect(identity.name).toBe(target.database);
  // The test never accepts a database identifier from the seed command.
  const { queryGenerator } = sequelize.getQueryInterface();
  await sequelize.query(`COMMENT ON DATABASE ${queryGenerator.quoteIdentifier(identity.name)} IS ${sequelize.escape(target.marker)}`);
  const password = secret();
  const boot = await cli('bootstrap-admin.mjs', [], env, [
    ['Admin username: ', administratorName], ['First name: ', 'Synthetic'], ['Last name: ', 'Administrator'],
    ['Date of start', '2022-08-15'], ['Type CREATE ADMIN', 'CREATE ADMIN'],
    ['Email (hidden): ', 'fixture-admin@cards-demo.example.org'], ['Phone number (hidden): ', '+12025550197'],
    ['Telegram ID (hidden): ', '#0000009'], ['Telegram phone number (hidden): ', '+12025550198'],
    ['Admin password (hidden', password], ['Repeat password (hidden): ', password],
  ]);
  expect(boot.status).toBe(0);
  expect(boot.stdout.includes(password)).toBe(false);
  return { env, target, password };
}

async function signIn(userName, password) {
  const result = await global.api.post('/api/session/sign-in').send({ userName, password }).expect(200);
  return result.body.data.token;
}

async function administratorState() {
  const user = await User.findOne({ where: { userName: administratorName }, raw: true });
  const role = await Role.findByPk(user.roleId, { raw: true });
  const grants = await RolePermission.findAll({ where: { roleId: role.id }, order: ['id'], raw: true });
  const contacts = await UserContact.findAll({ where: { userId: user.id }, order: ['id'], raw: true });
  const search = await UserSearch.findAll({ where: { userId: user.id }, raw: true });
  const sessions = await RefreshToken.findAll({ where: { userId: user.id }, order: ['id'], raw: true });
  const audit = await AuditLog.count({ where: { actorUserId: user.id } });
  return JSON.stringify({ user, role, grants, contacts, search, sessions, audit });
}

test('seeds the approved target atomically and exposes the synthetic workflow through a read-only reviewer', async () => {
  const { env, target, password } = await bootstrap();
  const adminToken = await signIn(administratorName, password);
  const before = await administratorState();
  const dryRun = await cli('seed-demo-data.mjs', ['--dry-run'], env, [
    ['Retype the approved demo host:port/database: ', target.endpoint],
  ]);
  expect(dryRun.status).toBe(0);
  expect(dryRun.stdout).toContain('Dry-run complete');
  for (const confidential of [password, env.DATABASE_URL, env.PASSWORD_PEPPER, env.CARDS_DEMO_DATABASE_MARKER]) {
    expect(dryRun.stdout.includes(confidential) || dryRun.stderr.includes(confidential)).toBe(false);
  }
  expect(await Home.count()).toBe(0);
  expect(await Role.count()).toBe(1);
  expect(await administratorState() === before).toBe(true);

  const tally = await seedDemoDataset(target, { asOf, hashPassword });
  expect(tally).toEqual({
    Roles: 5, Users: 4, Countries: 1, Regions: 6, Districts: 12, Localities: 18, Homes: 12,
    Seniors: 150, Volunteers: 35, Partners: 10, Occasions: 17, Orders: 60,
    'Home update dates': 48, 'Home coordination assignments': 18, 'Order recipient assignments': 135,
    'User contacts': 16, 'User addresses': 4, 'User searches': 4,
    'Home contacts': 24, 'Home addresses': 13, 'Home searches': 17, 'Former home names': 3,
    'Senior searches': 150, 'Partner contacts': 30, 'Partner addresses': 10, 'Partner searches': 12,
    'Volunteer contacts': 70, 'Volunteer addresses': 35, 'Volunteer searches': 35,
    'Volunteer subscriptions': 12, 'Volunteer cooperations': 7, 'Volunteer institutes': 9,
    'Recipient snapshots': 148,
  });
  expect(await administratorState() === before).toBe(true);
  expect(await ImportReceipt.count()).toBe(0);
  expect(await RefreshToken.count()).toBe(1);
  expect(await User.count({ where: { mustChangePassword: true } })).toBe(4);
  expect(await Country.findByPk(143, { raw: true })).toMatchObject({ name: 'Russia' });
  expect(await HomeSearch.count({ where: { isRestricted: true } })).toBe(5);
  expect(await VolunteerSearch.count()).toBe(35);
  expect(await Senior.count({ where: { isRestricted: true } })).toBeGreaterThan(0);
  expect(await Occasion.count({ where: { month: null, amount: 0 } })).toBe(2);
  expect(await Order.count()).toBe(60);
  for (const name of demoRoleNames) {
    const role = await Role.findOne({ where: { name }, raw: true });
    const permissions = await RolePermission.findAll({ where: { roleId: role.id }, raw: true });
    expect(new Set(permissions.filter(row => row.access).map(row => row.name))).toEqual(expectedDemoRoleGrants(name));
    for (const code of ['ALL_OPS_USERS', 'ALL_OPS_ROLES', 'VIEW_AUDIT_LOG', 'IMPORT_USERS', 'CHANGE_USER_PASSWORD']) {
      expect(permissions.find(row => row.name === code)).toMatchObject({ access: false, disabled: true });
    }
  }

  const [checks] = await sequelize.query(`
    SELECT
      (SELECT count(*)::int FROM "home-addresses" a JOIN localities l ON l.id = a."localityId"
        JOIN districts d ON d.id = a."districtId" JOIN regions g ON g.id = a."regionId"
        WHERE a."countryId" <> 143 OR l."districtId" <> d.id OR d."regionId" <> g.id OR g."countryId" <> 143) AS geography,
      (SELECT count(*)::int FROM recipients r JOIN seniors s ON s.id = r."seniorId"
        JOIN homes h ON h.id = s."homeId" JOIN occasions c ON c.id = r."occasionId"
        WHERE s."isRestricted" OR s."dateOfExit" IS NOT NULL OR h."isClose" OR h."isRestricted"
          OR c.month <> r."monthSnapshot" OR r."fullNameSnapshot" ~ '[А-Яа-яЁё]') AS recipients,
      (SELECT count(*)::int FROM recipients r WHERE r."plusAmount" <>
        (SELECT count(*) FROM "order-recipients" a JOIN orders o ON o.id = a."orderId"
          WHERE a."recipientId" = r.id AND o.status IN (1, 2))) AS allocations,
      (SELECT count(*)::int FROM orders o WHERE o.amount <>
        (SELECT count(*) FROM "order-recipients" a WHERE a."orderId" = o.id) OR o."createdAt" > o."updatedAt") AS orders,
      (SELECT count(*)::int FROM "order-recipients" a JOIN orders o ON o.id = a."orderId"
        JOIN recipients r ON r.id = a."recipientId" JOIN "volunteer-contacts" c ON c.id = o."contactId"
        LEFT JOIN "volunteer-institutes" i ON i.id = o."instituteId"
        WHERE o."occasionId" <> r."occasionId" OR a."seniorId" <> r."seniorId" OR a."homeId" <> r."homeIdSnapshot"
          OR o."volunteerId" <> c."volunteerId" OR (i.id IS NOT NULL AND i."volunteerId" <> o."volunteerId")) AS links
  `, { type: QueryTypes.SELECT });
  expect(checks).toEqual({ geography: 0, recipients: 0, allocations: 0, orders: 0, links: 0 });
  expect(new Set((await Order.findAll({ raw: true })).map(order => order.status)).size).toBe(4);
  await expect(seedDemoDataset(target, { asOf, hashPassword })).rejects.toThrow(/Repeated runs/);

  // The product owner chooses when to provision a login through the existing administrator workflow.
  const role = await Role.findOne({ where: { name: 'DemoReviewer' } });
  const reviewerName = 'demo-reviewer';
  await authorization(global.api.post('/api/users/create-user'), adminToken).send({
    id: null, userName: reviewerName, password: secret(), firstName: 'Anna', lastName: 'Orlova', patronymic: null,
    roleId: role.id, comment: 'Synthetic review account', isRestricted: false, causeOfRestriction: null, dateOfRestriction: null,
    draftAddress: { countryId: null, regionId: null, districtId: null, localityId: null },
    draftContacts: {
      email: ['reviewer@cards-demo.example.org'], phoneNumber: ['+12025550195'], telegramPhoneNumber: ['+12025550196'],
      telegramId: ['#0000001'], whatsApp: [], telegramNickname: [], vKontakte: [], instagram: [], facebook: [], website: [], otherContact: [],
    },
  }).expect(201);
  const reviewer = await User.findOne({ where: { userName: reviewerName } });
  const reset = await authorization(global.api.patch('/api/users/reset-password'), adminToken).send({ userId: reviewer.id }).expect(200);
  const temporary = adminPasswordResetResponseSchema.parse(reset.body).data.temporaryPassword;
  const restrictedToken = await signIn(reviewerName, temporary);
  await authorization(global.api.get('/api/occasions/get-occasions'), restrictedToken).expect(403);
  const finalPassword = secret();
  await authorization(global.api.patch('/api/session/password'), restrictedToken)
    .send({ currentPassword: temporary, newPassword: finalPassword }).expect(200);
  const token = await signIn(reviewerName, finalPassword);
  const path = (method, pathname) => authorization(global.api[method](`/api/${pathname}`), token);
  const occasions = await path('get', 'occasions/get-occasions').expect(200);
  expect(occasions.body.data.occasions).toHaveLength(17);
  const occasion = await Occasion.findOne({ where: { year: asOf.getUTCFullYear(), month: 12 } });
  const rows = await path('post', 'recipients/get-recipients').send({ occasionId: occasion.id, offset: 0, limit: 25 }).expect(200);
  expect(rows.body.data.length).toBeGreaterThan(0);
  const report = await path('post', 'reports/get-report').send({
    type: REPORT_TYPE.GENERAL, frequency: REPORT_FREQUENCY.ANNUAL,
    years: [asOf.getUTCFullYear() - 1, asOf.getUTCFullYear()], userId: null, months: null, quarters: null,
  }).expect(200);
  expect(report.body.data.report.some(row => row.recipientsCount > 0)).toBe(true);
  const statistic = await path('get', 'reports/get-statistic').expect(200);
  expect(statistic.body.data.report.length).toBeGreaterThan(0);
  for (const [model, route] of [[Home, 'homes/get-home-by-id'], [Senior, 'seniors/get-senior-by-id'],
    [Partner, 'partners/get-partner-by-id'], [Volunteer, 'volunteers/get-volunteer-by-id'], [Order, 'orders/order']]) {
    const record = await model.findOne({ attributes: ['id'] });
    await path('get', `${route}/${record.id}`).expect(200);
  }
  await path('get', 'toponyms/get-country-by-id/143').expect(200);
  await path('get', 'roles/get-roles').expect(403);
  await path('get', 'audit').expect(403);
  await path('post', 'homes/create-home').send({}).expect(403);
  await path('post', 'occasions/create-occasion').send({}).expect(403);
  await path('post', 'recipients/create-list').send({ occasionId: occasion.id }).expect(403);
  await path('patch', 'orders/update-status').send({}).expect(403);
  await path('patch', 'users/reset-password').send({ userId: reviewer.id }).expect(403);
  await path('post', 'users/import/preview').set('Content-Type', 'application/json').send('[]').expect(403);
}, 120000);

test('rejects an unapproved target, an unrecognized database marker and unexpected business data', async () => {
  const { env, target } = await bootstrap();
  expect(() => readDemoTarget({ ...env, CARDS_DEMO_APPROVED_TARGET: '127.0.0.1:5432/neondb' })).toThrow(/approved/);
  const fictionalHost = 'ep-demo-fixture.us-east-2.aws.neon.tech';
  const remoteConfig = { ...env, CARDS_DEMO_APPROVED_TARGET: `${fictionalHost}:5432/neondb` };
  const remoteUrl = `postgres://fixture:${secret()}@${fictionalHost}/neondb`;
  expect(readDemoTarget({ ...remoteConfig, DATABASE_URL: `${remoteUrl}?sslmode=verify-full` }).host).toBe(fictionalHost);
  expect(() => readDemoTarget({ ...remoteConfig, DATABASE_URL: `${remoteUrl}?sslmode=require` })).toThrow(/approved/);
  await expect(checkDemoDataset({ ...target, marker: 'wrong-marker' }, asOf)).rejects.toThrow(/identity/);
  await expect(checkDemoDataset({ ...target, port: target.port + 1 }, asOf)).rejects.toThrow(/connection differs/);
  await Occasion.create({ month: 1, type: 1, year: 2025 });
  await expect(checkDemoDataset(target, asOf)).rejects.toThrow(/already contains business/);
  expect(await Role.count()).toBe(1);
  expect(await Occasion.count()).toBe(1);
}, 60000);

test('rolls back inserts on an unexpected failure and leaves the initialized administrator intact', async () => {
  const { target } = await bootstrap();
  const before = await administratorState();
  const injectedFailure = new Error('Synthetic credential persistence failure.');
  const hashOnce = async () => { throw injectedFailure; };
  await expect(seedDemoDataset(target, { asOf, hashPassword: hashOnce })).rejects.toBe(injectedFailure);
  expect(await Country.count()).toBe(0);
  expect(await Role.count()).toBe(1);
  expect(await Home.count()).toBe(0);
  expect(await administratorState() === before).toBe(true);
  expect(await checkDemoDataset(target, asOf)).toMatchObject({ Roles: 5, Orders: 60 });
}, 60000);
