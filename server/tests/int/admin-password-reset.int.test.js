import { jest } from '@jest/globals';
import { AuditLog, RefreshToken, RolePermission, User, UserContact } from '../../models/index.js';
import logger from '../../logging/logger.js';
import { hashPassword, verify } from '../../security/passwords.mjs';
import { passwordResetActorLimiter, passwordResetIpLimiter, passwordResetTargetLimiter } from '../../security/rate-limit.js';
import { adminPasswordResetResponseSchema } from '../../../shared/dist/schemas/user.schema.js';
import { createOperation } from './factories/operation.js';
import { createAdministrator, createRole } from './factories/role.js';
import { makeAccessToken } from './factories/access-token.js';
import { withLockGate } from './helpers/credential-lock-gate.js';

const original = 'SyntheticOriginal12';
const replacement = 'SyntheticBetter22';
const route = '/api/users/reset-password';
const resetLock = options => options.attributes?.includes('mustChangePassword');
const issuerLock = options => options.include?.length && !resetLock(options);
let sequence = 0;

async function fixture() {
  const actorRole = await createAdministrator();
  const targetRole = await createRole({ name: 'Ordinary role' });
  await RolePermission.update({ disabled: true }, { where: { roleId: actorRole.id, name: 'CHANGE_USER_PASSWORD' } });
  const password = await hashPassword(original);
  const actor = await User.create({ userName: 'operator', firstName: 'Synthetic', lastName: 'Actor', roleId: actorRole.id, password });
  const target = await User.create({ userName: 'ordinary', firstName: 'Synthetic', lastName: 'Target', roleId: targetRole.id, password });
  const token = await makeAccessToken(actorRole.id, actor.id);
  await Promise.all([passwordResetActorLimiter.delete(String(actor.id)),
    passwordResetTargetLimiter.delete(String(target.id)), passwordResetIpLimiter.delete('203.0.113.9')]);
  return { actor, target, token };
}

function signIn(user, password = original) {
  sequence += 1;
  return global.api.post('/api/session/sign-in').set('X-Forwarded-For', '192.0.2.' + sequence)
    .set('User-Agent', 'synthetic-reset-' + sequence)
    .send({ userName: user.userName, password });
}

const auth = (request, token) => request.set('Authorization', 'Bearer ' + token);
const reset = (token, userId) => auth(global.api.patch(route), token)
  .set('X-Forwarded-For', '203.0.113.9').send({ userId });
const cookie = response => response.headers['set-cookie'][0].split(';')[0];
const refresh = value => global.api.post('/api/session/refresh').set('Cookie', value);
const grants = token => auth(global.api.get('/api/auth/permissions'), token);
const ownChange = (token, currentPassword = original) => auth(global.api.patch('/api/session/password'), token)
  .set('X-Forwarded-For', '203.0.113.10').send({ currentPassword, newPassword: replacement });
const resetAudits = async () => (await AuditLog.findAll({ where: { model: 'session', action: 'auth' } }))
  .filter(row => row.diff.event === 'password_reset');

test('returns one no-store credential and requires its replacement before business access', async () => {
  const { actor, target } = await fixture();
  const actorSession = await signIn(actor).expect(200);
  const old = await signIn(target).expect(200);
  const response = await reset(actorSession.body.data.token, target.id).expect(200);
  expect(response.headers['cache-control']).toBe('no-store');
  const { data: { temporaryPassword } } = adminPasswordResetResponseSchema.parse(response.body);
  expect(response.headers['set-cookie']).toBeUndefined();
  expect(await target.reload()).toMatchObject({ userName: 'ordinary', firstName: 'Synthetic', lastName: 'Target',
    mustChangePassword: true, credentialVersion: 1, isRestricted: false });
  expect(target.password.startsWith('$argon2id$')).toBe(true);
  expect(target.password === temporaryPassword).toBe(false);
  expect((await actor.reload()).credentialVersion).toBe(0);
  await grants(actorSession.body.data.token).expect(200);
  await grants(old.body.data.token).expect(401);
  await refresh(cookie(old)).expect(401);
  const [audit] = await resetAudits();
  expect(audit).toMatchObject({ actorUserId: actor.id, entityId: String(target.id), userAgent: null,
    correlationId: response.headers['x-request-id'], diff: { event: 'password_reset', details: { outcome: 'success', targetUserId: target.id } } });
  expect(JSON.stringify(audit).includes(temporaryPassword)).toBe(false);
  await signIn(target).expect(401);
  const restricted = await signIn(target, temporaryPassword).expect(200);
  expect(restricted.body.data.user.mustChangePassword).toBe(true);
  await grants(restricted.body.data.token).expect(403);
  await ownChange(restricted.body.data.token, temporaryPassword).expect(200);
  const current = await signIn(target, replacement).expect(200);
  expect(current.body.data.user.mustChangePassword).toBe(false);
  await grants(current.body.data.token).expect(200);
  await refresh(cookie(actorSession)).expect(200);
  await auth(global.api.get(route), actorSession.body.data.token).expect(404);
});

test('rejects invalid callers, strict payload violations, privileged targets and the retired legacy path', async () => {
  const { actor, target, token } = await fixture();
  await global.api.patch(route).send({ userId: target.id }).expect(401);
  await reset(await makeAccessToken(target.roleId, target.id), actor.id).expect(403);
  expect((await reset(token, actor.id).expect(422)).body.code).toBe('ERRORS.USER.PASSWORD_RESET_SELF');
  await reset(token, 99999).expect(404);
  for (const fields of [{ password: original }, { mustChangePassword: false }, { credentialVersion: 0 }, { role: 'operator' }]) {
    await auth(global.api.patch(route), token).send({ userId: target.id, ...fields }).expect(422);
  }
  await auth(global.api.patch('/api/users/change-password'), token)
    .send({ userId: target.id, newPassword: replacement }).expect(403);
  await createOperation({ roleId: target.roleId, name: 'CHANGE_USER_PASSWORD', access: true });
  expect((await reset(token, target.id).expect(403)).body.code).toBe('ERRORS.USER.PASSWORD_RESET_PROTECTED');
  await actor.update({ mustChangePassword: true });
  expect((await reset(token, target.id).expect(403)).body.code).toBe('ERRORS.PASSWORD_CHANGE_REQUIRED');
  await actor.update({ mustChangePassword: false, isRestricted: true });
  await reset(token, target.id).expect(401);
  await actor.update({ isRestricted: false, credentialVersion: 1 });
  await reset(token, target.id).expect(401);
  expect((await target.reload()).credentialVersion).toBe(0);
});

test('leaves restriction, throttle state, role and contacts as stored', async () => {
  const { target, token } = await fixture();
  const restrictedAt = new Date('2025-01-01T12:00:00Z');
  await target.update({ isRestricted: true, causeOfRestriction: 'Synthetic reason', dateOfRestriction: restrictedAt,
    failedLoginCount: 2, lockedUntil: restrictedAt });
  const contact = await UserContact.create({ userId: target.id, type: 'email', content: 'synthetic@example.test' });
  const before = target.get({ plain: true });
  await reset(token, target.id).expect(200);
  await target.reload();
  const { password: _password, credentialVersion: _version, mustChangePassword: _flag, updatedAt: _updatedAt, ...previous } = before;
  expect(target).toMatchObject(previous);
  expect(await UserContact.findByPk(contact.id)).toMatchObject({ content: 'synthetic@example.test' });
});

test('competing resets produce one success and one conflict', async () => {
  const { target, token } = await fixture();
  await withLockGate(resetLock, 2, async (ready, release) => {
    const pending = Promise.all([reset(token, target.id).then(r => r), reset(token, target.id).then(r => r)]);
    await ready;
    release();
    const results = await pending;
    expect(results.map(r => r.status).sort()).toEqual([200, 409]);
    expect(results.find(r => r.status === 409).body.data).toBeNull();
  });
  expect((await target.reload()).credentialVersion).toBe(1);
});

test('a self change that commits first wins over a pending reset', async () => {
  const { target, token } = await fixture();
  const old = await signIn(target).expect(200);
  await withLockGate(resetLock, 1, async (ready, release) => {
    const pending = reset(token, target.id).then(r => r);
    await ready;
    await ownChange(old.body.data.token).expect(200);
    release();
    expect((await pending).status).toBe(409);
  });
  expect(await verify((await target.reload()).password, replacement)).toBe(true);
});

test.each(['sign-in', 'refresh'])('reset and %s preserve credential ordering in both commit orders', async issuer => {
  const { target, token } = await fixture();
  const old = await signIn(target).expect(200);
  const issue = session => issuer === 'sign-in' ? signIn(target) : refresh(cookie(session));
  const temporaryPassword = await withLockGate(resetLock, 1, async (ready, release) => {
    const pending = reset(token, target.id).then(r => r);
    await ready;
    const issued = await issue(old).expect(200);
    release();
    const result = await pending;
    expect(result.status).toBe(200);
    await grants(issued.body.data.token ?? issued.body.data.accessToken).expect(401);
    await refresh(cookie(issued)).expect(401);
    return result.body.data.temporaryPassword;
  });

  const current = await signIn(target, temporaryPassword).expect(200);
  await withLockGate(issuerLock, 1, async (ready, release) => {
    const request = issuer === 'sign-in' ? signIn(target, temporaryPassword) : refresh(cookie(current));
    const pending = request.then(r => r);
    await ready;
    await reset(token, target.id).expect(200);
    release();
    expect((await pending).status).toBe(401);
  });
});

test.each(['actor restriction', 'actor grant revocation', 'target promotion'])('checks current authorization after %s', async change => {
  const { actor, target, token } = await fixture();
  await withLockGate(resetLock, 1, async (ready, release) => {
    const pending = reset(token, target.id).then(r => r);
    await ready;
    if (change === 'actor restriction') {
      await actor.update({ isRestricted: true });
    } else if (change === 'actor grant revocation') {
      await RolePermission.update({ access: false }, { where: { roleId: actor.roleId, name: 'CHANGE_USER_PASSWORD' } });
    } else {
      await createOperation({ roleId: target.roleId, name: 'CHANGE_USER_PASSWORD', access: true });
    }
    release();
    expect((await pending).status).toBe(change === 'actor restriction' ? 401 : 403);
  });
  expect((await target.reload()).credentialVersion).toBe(0);
});

test.each(['session deletion', 'success audit'])('rolls back state and suppresses secrets on %s failure', async failure => {
  const { target, token } = await fixture();
  const old = await signIn(target).expect(200);
  const log = jest.spyOn(logger, 'error');
  const privateMarker = 'SYNTHETIC_PRIVATE_RESET_SQL';
  const diagnostic = new Error(privateMarker);
  const create = AuditLog.create.bind(AuditLog);
  const mocked = failure === 'session deletion'
    ? jest.spyOn(RefreshToken, 'destroy').mockRejectedValueOnce(diagnostic)
    : jest.spyOn(AuditLog, 'create').mockImplementation(async (data, options) => {
        const row = await create(data, options);
        if (data.diff?.event === 'password_reset' && data.diff.details.outcome === 'success') throw diagnostic;
        return row;
      });
  try {
    const response = await reset(token, target.id).expect(500);
    expect(response.body.data).toBeNull();
    expect(response.body.code).toBe('ERRORS.DATA_UPDATE_FAILED');
    expect(await target.reload()).toMatchObject({ credentialVersion: 0, mustChangePassword: false });
    expect(await verify(target.password, original)).toBe(true);
    expect(await RefreshToken.count({ where: { userId: target.id } })).toBe(1);
    await grants(old.body.data.token).expect(200);
    const entries = await resetAudits();
    expect(entries.map(row => row.diff.details.outcome)).toEqual(['failed']);
    const output = JSON.stringify([log.mock.calls, entries, response.body]);
    expect([privateMarker, token, cookie(old), target.password].every(value => !output.includes(value))).toBe(true);
  } finally {
    mocked.mockRestore();
    log.mockRestore();
  }
});

test('target rate limit rejects before the transaction and does not invalidate a session', async () => {
  const { target, token } = await fixture();
  for (let index = 0; index < 5; index += 1) await passwordResetTargetLimiter.consume(String(target.id));
  const result = await reset(token, target.id).expect(429);
  expect(Number(result.headers['retry-after'])).toBeGreaterThan(0);
  expect(result.body.data).toBeNull();
  expect((await target.reload()).credentialVersion).toBe(0);
});
