import { jest } from '@jest/globals';
import jwt from 'jsonwebtoken';
import sequelize from '../../database.js';
import { RefreshToken, RolePermission, User } from '../../models/index.js';
import { SECURITY } from '../../domain/auth-throttle.js';
import { hashPassword, verify } from '../../security/passwords.mjs';
import { createAdministrator, createRole } from './factories/role.js';
import { createOperation } from './factories/operation.js';
import { withLockGate } from './helpers/credential-lock-gate.js';
import { passwordChangeActorLimiter } from '../../security/rate-limit.js';

beforeEach(() => passwordChangeActorLimiter.delete('1'));

const original = 'Synthetic12';
const replacement = 'Replacement12';
const secondReplacement = 'Replacement34';
let signInSequence = 0;

async function fixture() {
  const role = await createRole({ name: 'Credential test role' });
  for (const name of ['CHANGE_USER_PASSWORD', 'BLOCK_USER', 'UNBLOCK_USER', 'DELETE_USER', 'VIEW_LIMITED_USERS_LIST']) {
    await createOperation({ roleId: role.id, name, access: true });
  }
  const user = await User.create({
    userName: 'credential-user', firstName: 'Synthetic', lastName: 'Account',
    roleId: role.id, password: await hashPassword(original),
  });
  return { user, role };
}

function signIn(user, password = original) {
  signInSequence += 1;
  return global.api.post('/api/session/sign-in')
    .set('X-Forwarded-For', '192.0.2.' + signInSequence)
    .set('User-Agent', 'synthetic-' + signInSequence)
    .send({ userName: user.userName, password });
}

function auth(request, access) {
  return request.set('Authorization', 'Bearer ' + access);
}

function session(response) {
  return { access: response.body.data.token, cookie: response.headers['set-cookie'][0].split(';')[0] };
}

const refresh = cookie => global.api.post('/api/session/refresh').set('Cookie', cookie);
const permissions = access => auth(global.api.get('/api/auth/permissions'), access);
const change = (user, access, newPassword = replacement) =>
  auth(global.api.patch('/api/users/change-password'), access)
    .send({ userId: user.id, currentPassword: original, newPassword });

test('legacy password replacement revokes every previous session and preserves unflagged state', async () => {
  const { user } = await fixture();
  const first = session(await signIn(user).expect(200));
  const second = session(await signIn(user).expect(200));
  await change(user, first.access).expect(200);
  await user.reload();
  expect(user.credentialVersion).toBe(1);
  expect(user.mustChangePassword).toBe(false);
  expect(await verify(user.password, replacement)).toBe(true);
  expect(await RefreshToken.count({ where: { userId: user.id } })).toBe(0);
  await permissions(first.access).expect(401);
  await permissions(second.access).expect(401);
  await refresh(first.cookie).expect(401);
  await refresh(second.cookie).expect(401);
  const next = session(await signIn(user, replacement).expect(200));
  await permissions(next.access).expect(200);
});

test('a forced refresh deletion error rolls back the hash and version and logs safe metadata', async () => {
  const { user } = await fixture();
  const first = session(await signIn(user).expect(200));
  const marker = 'SYNTHETIC_PRIVATE_SQL_PARAMETER';
  const logger = (await import('../../logging/logger.js')).default;
  const log = jest.spyOn(logger, 'error');
  const before = user.password;
  const failure = jest.spyOn(RefreshToken, 'destroy').mockRejectedValueOnce(
    Object.assign(new Error(marker), { parameters: [marker] }),
  );
  try {
    const response = await change(user, first.access).expect(500);
    expect(response.body.code).toBe('ERRORS.DATA_UPDATE_FAILED');
    expect(typeof response.body.correlationId).toBe('string');
    expect(JSON.stringify(log.mock.calls).includes(marker)).toBe(false);
    expect(log).toHaveBeenCalled();
    await user.reload();
    expect(user.password === before).toBe(true);
    expect(user.credentialVersion).toBe(0);
    expect(await RefreshToken.count({ where: { userId: user.id } })).toBe(1);
    await permissions(first.access).expect(200);
  } finally {
    failure.mockRestore();
    log.mockRestore();
  }
});

test('two independent self-changes compete against the same snapshot', async () => {
  const { user } = await fixture();
  const first = session(await signIn(user).expect(200));
  await withLockGate(options => !options.include?.length, 2, async (ready, release) => {
    const requests = Promise.all([
      change(user, first.access).then(response => response.status),
      change(user, first.access, secondReplacement).then(response => response.status),
    ]);
    await ready;
    release();
    expect((await requests).sort()).toEqual([200, 409]);
  });
  await user.reload();
  expect(user.credentialVersion).toBe(1);
  await permissions(first.access).expect(401);
});

test.each(['sign-in', 'refresh'])('%s cannot issue from an old snapshot after the password write commits', async issuer => {
  const { user } = await fixture();
  const first = session(await signIn(user).expect(200));
  await withLockGate(options => Boolean(options.include?.length), 1, async (ready, release) => {
    const pending = (issuer === 'sign-in' ? signIn(user) : refresh(first.cookie)).then(response => response.status);
    await ready;
    await change(user, first.access).expect(200);
    release();
    expect(await pending).toBe(401);
  });
  expect(await RefreshToken.count({ where: { userId: user.id } })).toBe(0);
});

test.each(['sign-in', 'refresh'])('password replacement invalidates a session when %s commits first', async issuer => {
  const { user } = await fixture();
  const first = session(await signIn(user).expect(200));
  await withLockGate(options => !options.include?.length, 1, async (ready, release) => {
    const pending = change(user, first.access).then(response => response.status);
    await ready;
    const issued = issuer === 'sign-in'
      ? session(await signIn(user).expect(200))
      : await refresh(first.cookie).expect(200).then(response => ({
          access: response.body.data.accessToken, cookie: response.headers['set-cookie'][0].split(';')[0],
        }));
    release();
    expect(await pending).toBe(200);
    await permissions(issued.access).expect(401);
    await refresh(issued.cookie).expect(401);
  });
});

test('restriction racing sign-in cannot reactivate old sessions on unblock', async () => {
  const { user } = await fixture();
  const first = session(await signIn(user).expect(200));
  const role = await createAdministrator(['BLOCK_USER', 'UNBLOCK_USER']);
  const operator = await User.create({
    userName: 'operator', firstName: 'Synthetic', lastName: 'Operator', roleId: role.id, password: user.password,
  });
  const { access } = session(await signIn(operator).expect(200));
  await withLockGate(options => Boolean(options.include?.length), 1, async (ready, release) => {
    const pending = signIn(user).then(response => response.status);
    await ready;
    // The issuer is already paused. Do not pause the administrative row locks.
    User.removeHook('beforeFind', 'credential-test-barrier');
    await auth(global.api.patch('/api/users/block-user'), access)
      .send({ id: user.id, causeOfRestriction: 'Synthetic block' }).expect(200);
    release();
    expect(await pending).toBe(401);
  });
  await auth(global.api.patch('/api/users/unblock-user'), access).send({ id: user.id }).expect(200);
  await permissions(first.access).expect(401);
  await refresh(first.cookie).expect(401);
  expect((await user.reload()).credentialVersion).toBe(1);
});

test('automatic restriction invalidates refresh rows and previously issued access', async () => {
  const { user } = await fixture();
  const first = session(await signIn(user).expect(200));
  await user.update({ failedLoginCount: SECURITY.FAILS_TO_LOCK - 1, bruteStrikeCount: 2, bruteWindowStart: new Date() });
  await signIn(user, 'WrongSynthetic1').expect(401);
  expect((await user.reload()).isRestricted).toBe(true);
  expect(user.credentialVersion).toBe(1);
  expect(await RefreshToken.count({ where: { userId: user.id } })).toBe(0);
  await permissions(first.access).expect(401);
});

test('live role changes, live permission changes and deletion affect the next request', async () => {
  const { user, role } = await fixture();
  const first = session(await signIn(user).expect(200));
  const list = () => auth(global.api.get('/api/roles/get-roles-names-list'), first.access);
  await list().expect(200);
  await RolePermission.update({ access: false }, { where: { roleId: role.id, name: 'VIEW_LIMITED_USERS_LIST' } });
  await list().expect(403);
  await RolePermission.update({ access: true }, { where: { roleId: role.id, name: 'VIEW_LIMITED_USERS_LIST' } });
  const limited = await createRole({ name: 'No role grants' });
  await user.update({ roleId: limited.id });
  await list().expect(403);
  await sequelize.transaction(async transaction => {
    await User.findByPk(user.id, { transaction, lock: transaction.LOCK.UPDATE });
    await RefreshToken.destroy({ where: { userId: user.id }, transaction });
    await user.destroy({ transaction });
  });
  await permissions(first.access).expect(401);
});

test.each([undefined, -1, 0.5, '0', 1])('refresh rejects invalid or stale version %s', async version => {
  const { user } = await fixture();
  const first = session(await signIn(user).expect(200));
  const originalJwt = jwt.decode(first.cookie.slice(3));
  const claims = { sub: originalJwt.sub, jti: originalJwt.jti };
  if (version !== undefined) claims.credentialVersion = version;
  const cookie = jwt.sign(claims, process.env.JWT_REFRESH_SECRET, {
    issuer: 'cards-sql-app', audience: 'web', algorithm: 'HS256', expiresIn: '5m',
  });
  await refresh('rt=' + cookie).expect(401);
  await refresh(first.cookie).expect(200);
});

test('measures the added live lookup on representative protected endpoints', async () => {
  const { user } = await fixture();
  const administrator = await createAdministrator(['VIEW_LIMITED_ROLES_LIST']);
  await user.update({ roleId: administrator.id });
  const first = session(await signIn(user).expect(200));
  const starts = new WeakMap();
  const measurements = [];
  User.addHook('beforeFind', 'credential-lookup-start', options => {
    if (options.attributes?.includes('credentialVersion') && !options.attributes.includes('password')) {
      starts.set(options, performance.now());
    }
  });
  User.addHook('afterFind', 'credential-lookup-end', (_row, options) => {
    if (starts.has(options)) measurements.push(performance.now() - starts.get(options));
  });
  try {
    for (const path of ['/api/auth/permissions', '/api/roles/get-roles']) {
      measurements.length = 0;
      for (let sample = 0; sample < 5; sample += 1) {
        await auth(global.api.get(path), first.access).expect(200);
      }
      expect(measurements).toHaveLength(5);
      measurements.sort((a, b) => a - b);
      console.log(`Credential lookup ${path}: median ${measurements[2].toFixed(2)} ms, max ${measurements[4].toFixed(2)} ms (5 samples)`);
    }
  } finally {
    User.removeHook('beforeFind', 'credential-lookup-start');
    User.removeHook('afterFind', 'credential-lookup-end');
  }
});
