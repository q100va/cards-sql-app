/* @jest-environment node */

import { jest } from '@jest/globals';
import jwt from 'jsonwebtoken';

const liveUser = jest.fn();
jest.unstable_mockModule('../../models/index.js', () => ({
  User: { findByPk: liveUser }, Role: {}, RefreshToken: {},
}));

async function loadMiddlewares(secret) {
  liveUser.mockReset();
  const previousSecret = process.env.JWT_ACCESS_SECRET;

  let mod;

  try {
    if (secret === undefined) {
      delete process.env.JWT_ACCESS_SECRET;
    } else {
      process.env.JWT_ACCESS_SECRET = secret;
    }

    await jest.isolateModulesAsync(async () => {
      mod = await import('../../middlewares/check-auth.js');
    });

    return mod;
  } finally {
    if (previousSecret === undefined) {
      delete process.env.JWT_ACCESS_SECRET;
    } else {
      process.env.JWT_ACCESS_SECRET = previousSecret;
    }
  }
}

function makeToken({
  userId = 42,
  userName = 'alice',
  role = 'USER',
  roleId = 2,
  includeRole = true,
  includeRoleId = true,
  issuer = 'cards-sql-app',
  audience = 'web',
  algorithm = 'HS256',
  exp,
  version = 0,
} = {}, secret = 'access-secret') {
  const payload = {
    sub: String(userId),
    uname: userName, credentialVersion: version,
  };

  if (includeRole) {
    payload.role = role;
  }

  if (includeRoleId) {
    payload.roleId = roleId;
  }

  const options = {
    issuer,
    audience,
    algorithm,
    expiresIn: '1h',
  };

  if (typeof exp === 'number') {
    delete options.expiresIn;
    payload.exp = exp;
  }

  return jwt.sign(payload, secret, options);
}

function createRes() {
  return {
    statusCode: 200,
    body: undefined,
    status: jest.fn(function(code) {
      this.statusCode = code;
      return this;
    }),
    json: jest.fn(function(body) {
      this.body = body;
      return this;
    }),
  };
}

describe('check-auth middleware', () => {
  describe('requireAuth', () => {
    test('passes OPTIONS requests without authentication', async () => {
      const { requireAuth } = await loadMiddlewares('secret');

      const req = {
        method: 'OPTIONS',
        headers: {},
      };

      const res = createRes();
      const next = jest.fn();

      await requireAuth(req, res, next);

      expect(next).toHaveBeenCalledWith();

      expect(res.status).not.toHaveBeenCalled();
    });

    test('returns 401 when JWT_ACCESS_SECRET is not configured', async () => {
      const { requireAuth } = await loadMiddlewares(undefined);

      const req = {
        method: 'GET',
        headers: {},
      };

      const res = createRes();
      const next = jest.fn();

      await requireAuth(req, res, next);

      expect(next).not.toHaveBeenCalled();

      expect(res.status).toHaveBeenCalledWith(401);

      expect(res.body).toEqual({
        code: 'ERRORS.UNAUTHORIZED',
        data: null,
      });
    });

    test('returns 401 when Bearer token is missing or malformed', async () => {
      const { requireAuth } = await loadMiddlewares('secret');

      const headers = [{}, { authorization: '' }, { authorization: 'Bearer' }, { authorization: 'Token abc' }];

      for (const header of headers) {
        const req = {
          method: 'GET',
          headers: header,
        };

        const res = createRes();

        const next = jest.fn();

        await requireAuth(req, res, next);

        expect(next).not.toHaveBeenCalled();

        expect(res.status).toHaveBeenCalledWith(401);
      }
    });

    test('sets req.user for a valid token', async () => {
      const secret = 'acc';

      const { requireAuth } = await loadMiddlewares(secret);

      liveUser.mockResolvedValue({ id: 101, userName: 'Bob', roleId: 3, role: { name: 'LIVE_ADMIN' }, credentialVersion: 0 });
      const token = makeToken({
        userId: 101,
        userName: 'Bob',
        role: 'ADMIN',
        roleId: 1,
      }, secret);

      const req = {
        method: 'GET',
        headers: {
          authorization: `Bearer ${token}`,
        },
      };

      const res = createRes();
      const next = jest.fn();

      await requireAuth(req, res, next);

      expect(req.user).toEqual({
        id: 101,
        userName: 'Bob',
        role: 'LIVE_ADMIN',
        roleId: 3,
        credentialVersion: 0,
      });

      expect(next).toHaveBeenCalledWith();

      expect(res.status).not.toHaveBeenCalled();
    });

    test('uses the persisted role even if its name is absent from the JWT', async () => {
      const secret = 'acc';

      const { requireAuth } = await loadMiddlewares(secret);

      liveUser.mockResolvedValue({ id: 7, userName: 'no-role', roleId: 3, role: { name: 'CURRENT' }, credentialVersion: 0 });
      const token = makeToken({
        userId: 7,
        userName: 'no-role',
        roleId: 3,
        includeRole: false,
      }, secret);

      const req = {
        method: 'GET',
        headers: {
          authorization: `Bearer ${token}`,
        },
      };

      const res = createRes();
      const next = jest.fn();

      await requireAuth(req, res, next);

      expect(req.user).toEqual({
        id: 7,
        userName: 'no-role',
        role: 'CURRENT',
        roleId: 3,
        credentialVersion: 0,
      });

      expect(next).toHaveBeenCalledWith();
    });

    test('returns 401 for invalid userId or roleId claims', async () => {
      const secret = 'acc';

      const { requireAuth } = await loadMiddlewares(secret);

      const tokens = [makeToken(
        { userId: 'bad' },
        secret
      ),
      makeToken(
        { roleId: 0 },
        secret
      ),
      makeToken(
        { includeRoleId: false },
        secret
      )];

      for (const token of tokens) {
        const req = {
          method: 'GET',
          headers: {
            authorization: `Bearer ${token}`,
          },
        };

        const res = createRes();

        const next = jest.fn();

        await requireAuth(req, res, next);

        expect(next).not.toHaveBeenCalled();

        expect(res.status).toHaveBeenCalledWith(401);
      }
    });

    test('returns 401 for invalid token verification', async () => {
      const secret = 'right';

      const { requireAuth } = await loadMiddlewares(secret);

      const now = Math.floor(Date.now() / 1000);

      const tokens = [
        // Wrong signature.
        makeToken({}, 'wrong'),
        // Wrong issuer.
        makeToken({ issuer: 'other-app' }, secret),
        // Wrong audience.
        makeToken({ audience: 'mobile' }, secret),
        // Algorithm not allowed.
        makeToken({ algorithm: 'HS384' }, secret),
        // More than the
        // 15-second tolerance.
        makeToken({ exp: now - 30 }, secret),
      ];

      for (const token of tokens) {
        const req = {
          method: 'GET',
          headers: {
            authorization: `Bearer ${token}`,
          },
        };

        const res = createRes();

        const next = jest.fn();

        await requireAuth(req, res, next);

        expect(next).not.toHaveBeenCalled();

        expect(res.status).toHaveBeenCalledWith(401);
      }
    });
  });

  describe('optionalAuth', () => {
    test('sets req.user for a valid token and calls next', async () => {
      const secret = 'acc';

      const { optionalAuth } = await loadMiddlewares(secret);

      liveUser.mockResolvedValue({ id: 501, userName: 'Zoe', roleId: 2, role: { name: 'USER' }, credentialVersion: 0 });
      const token = makeToken({
        userId: 501,
        userName: 'Zoe',
        role: 'USER',
        roleId: 2,
      }, secret);

      const req = {
        method: 'GET',
        headers: {
          authorization: `Bearer ${token}`,
        },
      };

      const next = jest.fn();

      await optionalAuth(req, {}, next);

      expect(req.user).toEqual({
        id: 501,
        userName: 'Zoe',
        role: 'USER',
        roleId: 2,
        credentialVersion: 0,
      });

      expect(next).toHaveBeenCalledWith();
    });

    test('leaves requests without a valid signed role identity anonymous', async () => {
      const secret = 'acc';

      const { optionalAuth } = await loadMiddlewares(secret);

      const token = makeToken({
        userId: 12,
        includeRoleId: false,
      }, secret);

      const req = {
        method: 'GET',
        headers: {
          authorization: `Bearer ${token}`,
        },
      };

      const next = jest.fn();

      await optionalAuth(req, {}, next);

      expect(req.user).toBeUndefined();

      expect(next).toHaveBeenCalledWith();
    });

    test('ignores missing or invalid authentication and calls next', async () => {
      const secret = 'right';

      const { optionalAuth } = await loadMiddlewares(secret);

      const requests = [
        {
          method: 'GET',
          headers: {},
        },
        {
          method: 'GET',
          headers: {
            authorization: `Bearer ${makeToken({}, 'wrong')}`,
          },
        },
      ];

      for (const req of requests) {
        const next = jest.fn();

        await optionalAuth(req, {}, next);

        expect(req.user).toBeUndefined();

        expect(next).toHaveBeenCalledWith();
      }
    });

    test('calls next when JWT_ACCESS_SECRET is not configured', async () => {
      const { optionalAuth } = await loadMiddlewares(undefined);

      const req = {
        method: 'GET',
        headers: {},
      };

      const next = jest.fn();

      await optionalAuth(req, {}, next);

      expect(req.user).toBeUndefined();

      expect(next).toHaveBeenCalledWith();
    });
  });
});

test.each([-1, 0.5, '0', null, false])('rejects a malformed credential version', async version => {
  const { requireAuth } = await loadMiddlewares('access-secret');
  const req = { method: 'GET', headers: { authorization: `Bearer ${makeToken({ version })}` } };
  const res = createRes();
  const next = jest.fn();
  await requireAuth(req, res, next);
  expect(res.statusCode).toBe(401);
  expect(liveUser).not.toHaveBeenCalled();
  expect(next).not.toHaveBeenCalled();
});

test('rejects a missing credential version before querying', async () => {
  const { requireAuth } = await loadMiddlewares('access-secret');
  const token = jwt.sign({ sub: '42', roleId: 2 }, 'access-secret', {
    issuer: 'cards-sql-app', audience: 'web',
  });
  const res = createRes();
  await requireAuth({ method: 'GET', headers: { authorization: `Bearer ${token}` } }, res, jest.fn());
  expect(res.statusCode).toBe(401);
  expect(liveUser).not.toHaveBeenCalled();
});

test.each(['stale', 'restricted', 'deleted', 'no role', 'invalid identity', 'database failure'])('fails closed for %s', async scenario => {
  const { requireAuth, optionalAuth } = await loadMiddlewares('access-secret');
  const user = { id: 42, userName: 'current', roleId: 2, role: { name: 'USER' }, credentialVersion: 0 };
  if (scenario === 'stale') user.credentialVersion = 1;
  if (scenario === 'restricted') user.isRestricted = true;
  if (scenario === 'no role') user.role = null;
  if (scenario === 'invalid identity') user.userName = '';
  if (scenario === 'database failure') liveUser.mockRejectedValue(new Error('private database failure'));
  else liveUser.mockResolvedValue(scenario === 'deleted' ? null : user);
  const req = { method: 'GET', headers: { authorization: `Bearer ${makeToken()}` } };
  const res = createRes();
  const next = jest.fn();
  await requireAuth(req, res, next);
  expect(res.statusCode).toBe(401);
  expect(next).not.toHaveBeenCalled();
  await optionalAuth(req, res, next);
  expect(req.user).toBeUndefined();
  expect(next).toHaveBeenCalledTimes(1);
});

test('only the explicit password session middleware accepts a flagged account', async () => {
  const { requireAuth, requirePasswordSession, optionalAuth } = await loadMiddlewares('access-secret');
  liveUser.mockResolvedValue({
    id: 42, userName: 'flagged', roleId: 2, role: { name: 'ROLE' },
    credentialVersion: 0, mustChangePassword: true,
  });
  const makeRequest = () => ({ method: 'GET', headers: { authorization: `Bearer ${makeToken()}` } });
  const response = createRes();
  const business = jest.fn();
  await requireAuth(makeRequest(), response, business);
  expect(response.statusCode).toBe(403);
  expect(response.body).toEqual({ code: 'ERRORS.PASSWORD_CHANGE_REQUIRED', data: null });
  expect(business).not.toHaveBeenCalled();

  const permitted = makeRequest();
  const next = jest.fn();
  await requirePasswordSession(permitted, createRes(), next);
  expect(next).toHaveBeenCalledTimes(1);
  expect(permitted.user.mustChangePassword).toBe(true);

  const optional = makeRequest();
  const anonymous = jest.fn();
  await optionalAuth(optional, createRes(), anonymous);
  expect(anonymous).toHaveBeenCalledTimes(1);
  expect(optional.user).toBeUndefined();
});
