import { jest } from '@jest/globals';
import { AuditLog, RefreshToken, User, UserContact } from '../../models/index.js';
import sequelize from '../../database.js';
import { hashPassword, verify } from '../../security/passwords.mjs';
import { passwordChangeActorLimiter, passwordChangeIpLimiter } from '../../security/rate-limit.js';
import logger from '../../logging/logger.js';
import { createRole } from './factories/role.js';
import { createOperation } from './factories/operation.js';
import { withLockGate } from './helpers/credential-lock-gate.js';

const original = 'SyntheticPass12';
const replacement = 'Replacement21';
let sequence = 0;
const passwordIp = '198.51.100.10';

beforeEach(async () => {
  await passwordChangeActorLimiter.delete('1');
  await passwordChangeActorLimiter.delete('2');
  await passwordChangeIpLimiter.delete(passwordIp);
});

const adminGrants = ['ADD_NEW_USER', 'EDIT_USER', 'ADD_NEW_ROLE', 'EDIT_ROLE', 'CHANGE_USER_PASSWORD', 'BLOCK_USER'];

async function fixture({ current = original, admin = false } = {}) {
  const role = await createRole({ name: admin ? 'Administrator' : 'Ordinary account' });
  if (admin) {
    for (const name of adminGrants) {
      await createOperation({ roleId: role.id, name, access: true });
    }
  }
  const user = await User.create({
    userName: admin ? 'admin-fixture' : 'ordinary-fixture',
    firstName: 'Synthetic', lastName: 'Account', roleId: role.id,
    password: await hashPassword(current), mustChangePassword: true,
  });
  return { user, role };
}

function signIn(user, password = original) {
  sequence += 1;
  return global.api.post('/api/session/sign-in')
    .set('X-Forwarded-For', '192.0.2.' + sequence).set('User-Agent', 'synthetic-' + sequence)
    .send({ userName: user.userName, password });
}

const session = res => ({
  token: res.body.data.token, cookie: res.headers['set-cookie'][0].split(';')[0],
});
const refresh = cookie => global.api.post('/api/session/refresh').set('Cookie', cookie);
const access = token => global.api.get('/api/auth/permissions').set('Authorization', 'Bearer ' + token);
function change(token, body = { currentPassword: original, newPassword: replacement }, path = '/api/session/password') {
  return global.api.patch(path).set('Authorization', 'Bearer ' + token)
    .set('X-Forwarded-For', passwordIp).send(body);
}
function events(user) {
  return AuditLog.findAll({ where: {
    actorUserId: user.id, action: 'auth', model: 'session', diff: { event: 'password_change' },
  }, order: [['id', 'ASC']] });
}

test.each([false, true])('self-service succeeds with administrator grant = %s', async admin => {
  const current = admin ? '  bootstrap credential  ' : original;
  const { user, role } = await fixture({ current, admin });
  const contact = await UserContact.create({ userId: user.id, type: 'email', content: 'fixture@example.test' });
  const first = session(await signIn(user, current).expect(200));
  const second = session(await signIn(user, current).expect(200));
  const result = await change(first.token, { currentPassword: current, newPassword: ' ' + replacement + ' ' })
    .set('User-Agent', current).expect(200);
  expect(result.body).toEqual({ code: 'SUCCESS.UPDATED', data: null });
  expect(result.headers['set-cookie']).toHaveLength(1);
  expect(result.headers['set-cookie'][0]).toMatch(/^rt=;.*Path=\/api\/session;.*HttpOnly;.*SameSite=Lax/);
  await user.reload();
  expect(user).toMatchObject({ credentialVersion: 1, mustChangePassword: false, roleId: role.id,
    firstName: 'Synthetic', lastName: 'Account', userName: admin ? 'admin-fixture' : 'ordinary-fixture' });
  expect(await verify(user.password, replacement)).toBe(true);
  expect(await verify(user.password, current)).toBe(false);
  expect(await UserContact.count({ where: { id: contact.id, userId: user.id } })).toBe(1);
  expect(await RefreshToken.count({ where: { userId: user.id } })).toBe(0);
  for (const old of [first, second]) {
    await access(old.token).expect(401);
    await refresh(old.cookie).expect(401);
  }
  await signIn(user, current).expect(401);
  const next = session(await signIn(user, replacement).expect(200));
  const grants = await access(next.token).expect(200);
  expect(grants.body.data.filter(entry => entry.access).map(entry => entry.operation).sort())
    .toEqual(admin ? adminGrants.toSorted() : []);
  const [entry] = await events(user);
  expect(entry).toMatchObject({
    actorUserId: user.id, entityId: String(user.id), userAgent: null,
    diff: { event: 'password_change', details: { outcome: 'success', targetUserId: user.id } },
  });
  expect(entry.correlationId).toBe(result.headers['x-request-id']);
  const relatedAudits = await AuditLog.findAll({ where: { correlationId: entry.correlationId } });
  const auditJson = JSON.stringify(relatedAudits);
  for (const value of [current.trim(), replacement, user.password, first.token, first.cookie]) {
    expect(auditJson.includes(value)).toBe(false);
  }
});

test('rejects anonymous, stale, restricted and deleted identities', async () => {
  await global.api.patch('/api/session/password').send({}).expect(401);
  const { user } = await fixture();
  const first = session(await signIn(user).expect(200));
  await user.update({ credentialVersion: 1 });
  await change(first.token).expect(401);
  const next = session(await signIn(user).expect(200));
  await user.update({ isRestricted: true });
  await change(next.token).expect(401);
  await sequelize.transaction(async transaction => {
    await RefreshToken.destroy({ where: { userId: user.id }, transaction });
    await user.destroy({ transaction });
  });
  await change(next.token).expect(401);
});

test('rejects bad input with safe audit metadata and no account mutation', async () => {
  const { user } = await fixture();
  const { token } = session(await signIn(user).expect(200));
  for (const body of [
    { newPassword: replacement }, { currentPassword: original },
    { currentPassword: 123, newPassword: replacement },
    { currentPassword: original, newPassword: replacement, userId: 2 },
    { currentPassword: original, newPassword: replacement, credentialVersion: 7, role: 'Administrator' },
    { currentPassword: original, newPassword: replacement, mustChangePassword: false, permissions: ['all'] },
  ]) await change(token, body).expect(400);
  await user.reload();
  expect(user.credentialVersion).toBe(0);
  expect(user.mustChangePassword).toBe(true);
  const entries = await events(user);
  expect(entries).toHaveLength(6);
  expect(entries.every(entry => entry.diff.details.outcome === 'rejected' &&
    entry.diff.reason === 'ERRORS.VALIDATION')).toBe(true);
});

test('wrong current and normalized equality return 422 without harming the session', async () => {
  const { user } = await fixture();
  const { token } = session(await signIn(user).expect(200));
  for (const [currentPassword, newPassword, code] of [
    [' ' + original, replacement, 'ERRORS.USER.CURRENT_PASSWORD_INVALID'],
    [original, original, 'ERRORS.USER.PASSWORD_UNCHANGED'],
    [original, ' ' + original + ' ', 'ERRORS.USER.PASSWORD_UNCHANGED'],
  ]) {
    const response = await change(token, { currentPassword, newPassword }).expect(422);
    expect(response.body.code).toBe(code);
  }
  await global.api.get('/api/session/me').set('Authorization', 'Bearer ' + token).expect(200);
  await access(token).expect(403);
  expect((await user.reload()).failedLoginCount).toBe(0);
  expect(user.mustChangePassword).toBe(true);
});

test('legacy and new self-service share actor limits and caller-chosen cross-account changes are retired', async () => {
  const { user, role } = await fixture({ admin: true });
  await user.update({ mustChangePassword: false });
  const { token } = session(await signIn(user).expect(200));
  const legacy = '/api/users/change-password';
  await change(token, { userId: user.id, currentPassword: original, newPassword: ' ' + original }, legacy).expect(422);
  for (let i = 0; i < 4; i += 1) {
    await change(token, { currentPassword: 'incorrect', newPassword: replacement }).expect(422);
  }
  const blocked = await change(token, { userId: user.id, currentPassword: original, newPassword: replacement }, legacy)
    .set('Origin', 'http://localhost:56379').expect(429);
  expect(blocked.body.code).toBe('ERRORS.TOO_MANY_ATTEMPTS');
  expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
  expect(blocked.headers['access-control-expose-headers']).toContain('Retry-After');
  const other = await User.create({
    userName: 'target-fixture', firstName: 'Synthetic', lastName: 'Target', roleId: role.id,
    password: user.password, mustChangePassword: true,
  });
  const retired = await change(token, { userId: other.id, newPassword: replacement }, legacy).expect(403);
  expect(retired.body.code).toBe('ERRORS.USER.PASSWORD_RESET_LEGACY_DISABLED');
  await other.reload();
  expect(other.mustChangePassword).toBe(true);
  expect(other.credentialVersion).toBe(0);
  expect(await verify(other.password, original)).toBe(true);
});

test('the IP bucket blocks a different authenticated actor before credential work', async () => {
  const { user } = await fixture();
  const { token } = session(await signIn(user).expect(200));
  for (let point = 0; point < 20; point += 1) await passwordChangeIpLimiter.consume(passwordIp);
  const lookups = jest.spyOn(User, 'findByPk');
  try {
    const response = await change(token).expect(429);
    expect(Number(response.headers['retry-after'])).toBeGreaterThan(0);
    expect(lookups.mock.calls.some(([, options]) => options.attributes.includes('password'))).toBe(false);
    expect((await user.reload()).mustChangePassword).toBe(true);
  } finally {
    lookups.mockRestore();
  }
});

test.each(['refresh removal', 'success audit'])('a failed %s rolls back state, sessions and the success audit', async failure => {
  const { user } = await fixture();
  const first = session(await signIn(user).expect(200));
  const before = user.password;
  const marker = 'SYNTHETIC_PRIVATE_DRIVER_PARAMETERS';
  const problem = Object.assign(new Error(marker), { parameters: [marker, original, replacement, before, first.token, first.cookie] });
  const logging = jest.spyOn(logger, 'error');
  const create = AuditLog.create.bind(AuditLog);
  const mock = failure === 'refresh removal'
    ? jest.spyOn(RefreshToken, 'destroy').mockRejectedValueOnce(problem)
    : jest.spyOn(AuditLog, 'create').mockImplementation(async (row, options) => {
      const persisted = await create(row, options);
      if (row.diff?.event === 'password_change' && row.diff?.details?.outcome === 'success') throw problem;
      return persisted;
    });
  await verifyForcedFailure(mock);

  async function verifyForcedFailure(mocked) {
    try {
      const response = await change(first.token).expect(500);
      expect(response.body.code).toBe('ERRORS.DATA_UPDATE_FAILED');
      await user.reload();
      expect(user.password === before).toBe(true);
      expect(user).toMatchObject({ credentialVersion: 0, mustChangePassword: true });
      expect(await RefreshToken.count({ where: { userId: user.id } })).toBe(1);
      await global.api.get('/api/session/me').set('Authorization', 'Bearer ' + first.token).expect(200);
      await access(first.token).expect(403);
      const audit = await events(user);
      expect(audit).toHaveLength(1);
      expect(audit[0].diff.details.outcome).toBe('failed');
      expect(audit[0].correlationId).toBe(response.body.correlationId);
      const diagnostics = JSON.stringify([logging.mock.calls, audit]);
      for (const value of problem.parameters) expect(diagnostics.includes(value)).toBe(false);
      expect(logging).toHaveBeenCalled();
    } finally {
      mocked.mockRestore();
      logging.mockRestore();
    }
  }
});

test('competing self changes leave one success audit and one conflict', async () => {
  const { user } = await fixture();
  const first = session(await signIn(user).expect(200));
  await withLockGate(options => !options.include?.length, 2, async (ready, release) => {
    const requests = Promise.all([
      change(first.token).then(response => response.status),
      change(first.token, { currentPassword: original, newPassword: 'Alternative33' }).then(response => response.status),
    ]);
    await ready;
    release();
    expect((await requests).sort()).toEqual([200, 409]);
  });
  const audit = await events(user);
  expect(audit.map(row => row.diff.details.outcome).sort()).toEqual(['rejected', 'success']);
  expect(audit.find(row => row.diff.details.outcome === 'rejected').diff.reason).toBe('ERRORS.USER.PASSWORD_NOT_CHANGED');
  expect((await user.reload()).credentialVersion).toBe(1);
});

test.each(['sign-in', 'refresh'])('self-change racing %s preserves both commit orders', async issuer => {
  const { user } = await fixture();
  const first = session(await signIn(user).expect(200));
  const issue = () => issuer === 'sign-in' ? signIn(user) : refresh(first.cookie);
  let issued;
  await withLockGate(options => !options.include?.length, 1, async (ready, release) => {
    const pending = change(first.token).then(response => response.status);
    await ready;
    issued = await issue().expect(200);
    release();
    expect(await pending).toBe(200);
  });
  await access(issued.body.data.token ?? issued.body.data.accessToken).expect(401);
  await refresh(issued.headers['set-cookie'][0].split(';')[0]).expect(401);

  const next = session(await signIn(user, replacement).expect(200));
  await withLockGate(options => Boolean(options.include?.length), 1, async (ready, release) => {
    const pending = (issuer === 'sign-in' ? signIn(user, replacement) : refresh(next.cookie)).then(response => response.status);
    await ready;
    await change(next.token, { currentPassword: replacement, newPassword: 'AnotherChange12' }).expect(200);
    release();
    expect(await pending).toBe(401);
  });
});

test('a restriction committed before the credential lock prevents the self change', async () => {
  const { user } = await fixture();
  const { user: operator } = await fixture({ admin: true });
  await operator.update({ mustChangePassword: false });
  const first = session(await signIn(user).expect(200));
  const admin = session(await signIn(operator).expect(200));
  await withLockGate(options => options.where.id === user.id && !options.include?.length, 1, async (ready, release) => {
    const pending = change(first.token).then(response => response.status);
    await ready;
    // Disable the gate for the operator request, which must acquire the same User lock first.
    User.removeHook('beforeFind', 'credential-test-barrier');
    await global.api.patch('/api/users/block-user').set('Authorization', 'Bearer ' + admin.token)
      .send({ id: user.id, causeOfRestriction: 'Synthetic restriction' }).expect(200);
    release();
    expect(await pending).toBe(409);
  });
  await user.reload();
  expect(user.isRestricted).toBe(true);
  expect(await verify(user.password, original)).toBe(true);
  expect(user.mustChangePassword).toBe(true);
  expect((await events(user)).map(row => row.diff.details.outcome)).toEqual(['rejected']);
});
