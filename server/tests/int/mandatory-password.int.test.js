import { User, RefreshToken } from '../../models/index.js';
import { hashPassword } from '../../security/passwords.mjs';
import { passwordChangeActorLimiter } from '../../security/rate-limit.js';
import { createRole } from './factories/role.js';
import { createOperation } from './factories/operation.js';
import { OPERATIONS } from '../../shared/operations.js';
import { signInRespSchema, userSchema } from '../../../shared/dist/schemas/auth.schema.js';

const currentPassword = ' Synthetic bootstrap credential ';
const newPassword = 'Replacement123';
const required = { code: 'ERRORS.PASSWORD_CHANGE_REQUIRED', data: null };
let sequence = 0;

beforeEach(() => passwordChangeActorLimiter.delete('1'));

async function account(admin = false, flagged = true) {
  const role = await createRole({ name: admin ? 'Administrator' : 'Ordinary role' });
  if (admin) {
    for (const { operation } of OPERATIONS) await createOperation({ roleId: role.id, name: operation, access: true });
  }
  return User.create({
    userName: 'synthetic-account', firstName: 'Synthetic', lastName: 'Account',
    roleId: role.id, password: await hashPassword(currentPassword), mustChangePassword: flagged,
  });
}

function signIn(user, password = currentPassword) {
  sequence += 1;
  return global.api.post('/api/session/sign-in')
    .set('X-Forwarded-For', '192.0.2.' + sequence).set('User-Agent', 'synthetic-' + sequence)
    .send({ userName: user.userName, password });
}

const cookie = response => response.headers['set-cookie'][0].split(';')[0];
const auth = (request, token) => request.set('Authorization', 'Bearer ' + token);
const me = token => auth(global.api.get('/api/session/me'), token);
const grants = token => auth(global.api.get('/api/auth/permissions'), token);
const refresh = value => global.api.post('/api/session/refresh').set('Cookie', value);

test.each([false, true])('a flagged account can sign in, refresh, inspect its profile and sign out (admin = %s)', async admin => {
  const user = await account(admin);
  const signedIn = await signIn(user).expect(200);
  const authData = signInRespSchema.parse(signedIn.body.data);
  expect(authData.user.mustChangePassword).toBe(true);
  expect(signedIn.body.data.user.credentialVersion).toBeUndefined();
  expect(userSchema.parse((await me(authData.token).expect(200)).body.data).mustChangePassword).toBe(true);
  expect((await grants(authData.token).expect(403)).body).toEqual(required);
  const rotated = await refresh(cookie(signedIn)).expect(200);
  expect(Object.keys(rotated.body.data).sort()).toEqual(['accessToken', 'expiresIn']);
  const token = rotated.body.data.accessToken;
  expect((await me(token).expect(200)).body.data.mustChangePassword).toBe(true);
  expect((await grants(token).expect(403)).body).toEqual(required);
  expect((await user.reload()).mustChangePassword).toBe(true);
  await global.api.post('/api/session/sign-out').set('Cookie', cookie(rotated)).expect(200);
  await refresh(cookie(rotated)).expect(401);
});

test('a flagged administrator is denied on the mounted business and administrative routes', async () => {
  const user = await account(true);
  const token = (await signIn(user).expect(200)).body.data.token;
  for (const [method, route] of [
    ['post', '/api/users/get-users'], ['get', '/api/users/get-user-by-id/1'],
    ['get', '/api/roles/get-roles'], ['post', '/api/roles/create-role'],
    ['post', '/api/volunteers/get-volunteers'], ['post', '/api/homes/get-homes'],
    ['post', '/api/recipients/get-recipients'], ['post', '/api/seniors/get-seniors'],
    ['post', '/api/orders/get-orders'], ['post', '/api/reports/get-report'],
    ['get', '/api/reports/get-statistic'], ['get', '/api/files/download/template-countries.xlsx'],
    ['get', '/api/audit'], ['patch', '/api/users/block-user'], ['get', '/api/auth/permissions'],
    ['patch', '/api/users/change-password'],
  ]) {
    expect((await auth(global.api[method](route), token).expect(403)).body).toEqual(required);
  }
  await auth(global.api.get('/healthz'), token).expect(200);
  await auth(global.api.get('/i18n/en.json'), token).expect(200);
});

test('a post-issuance flag blocks the next request and self-change restores access after sign-in', async () => {
  const user = await account(false, false);
  const signedIn = await signIn(user).expect(200);
  const token = signedIn.body.data.token;
  await grants(token).expect(200);
  await user.update({ mustChangePassword: true });
  expect((await grants(token).expect(403)).body).toEqual(required);
  const change = await auth(global.api.patch('/api/session/password'), token)
    .send({ currentPassword, newPassword }).expect(200);
  expect(change.body).toEqual({ code: 'SUCCESS.UPDATED', data: null });
  expect(change.headers['set-cookie'][0]).toMatch(/^rt=;/);
  expect(await user.reload()).toMatchObject({ mustChangePassword: false, credentialVersion: 1 });
  expect(await RefreshToken.count({ where: { userId: user.id } })).toBe(0);
  await me(token).expect(401);
  await refresh(cookie(signedIn)).expect(401);
  const next = await signIn(user, newPassword).expect(200);
  expect(next.body.data.user.mustChangePassword).toBe(false);
  await grants(next.body.data.token).expect(200);
});

test('restriction and stale credentials take precedence on both permitted authenticated routes', async () => {
  const user = await account();
  const signedIn = await signIn(user).expect(200);
  const token = signedIn.body.data.token;
  const change = () => auth(global.api.patch('/api/session/password'), token).send({ currentPassword, newPassword });
  await user.update({ isRestricted: true });
  await me(token).expect(401);
  await change().expect(401);
  await refresh(cookie(signedIn)).expect(401);
  await user.update({ isRestricted: false, credentialVersion: 1 });
  await me(token).expect(401);
  await change().expect(401);
  await RefreshToken.destroy({ where: { userId: user.id } });
  await user.destroy();
  await me(token).expect(401);
  await change().expect(401);
});
