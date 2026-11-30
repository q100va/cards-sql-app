import jwt from 'jsonwebtoken';
import { User } from '../models/index.js';
import { credentialRole, hasCurrentIdentity, isCredentialVersion } from '../security/credential-state.js';
import { setRequestUserId } from './request-context.js';

const ACCESS_SECRET = process.env.JWT_ACCESS_SECRET;
const VERIFY_OPTS = {
  issuer: 'cards-sql-app',
  audience: 'web',
  algorithms: ['HS256'],
  clockTolerance: 15,
};

function badAuth(res) {
  return res.status(401).json({ code: 'ERRORS.UNAUTHORIZED', data: null });
}

async function authenticate(req) {
  if (!ACCESS_SECRET) return false;
  const authorization = req.headers.authorization;
  if (typeof authorization !== 'string') return false;
  const match = /^Bearer\s+(.+)$/i.exec(authorization);
  if (!match) return false;
  const payload = jwt.verify(match[1], ACCESS_SECRET, VERIFY_OPTS);
  const userId = Number(payload.sub);
  const claimedRoleId = Number(payload.roleId);
  if (!Number.isSafeInteger(userId) || userId <= 0 ||
      !Number.isSafeInteger(claimedRoleId) || claimedRoleId <= 0 ||
      !isCredentialVersion(payload.credentialVersion)) {
    return false;
  }
  const user = await User.findByPk(userId, {
    attributes: ['id', 'userName', 'roleId', 'isRestricted', 'credentialVersion', 'mustChangePassword'],
    include: [credentialRole()],
  });
  if (!hasCurrentIdentity(user) || user.isRestricted || user.credentialVersion !== payload.credentialVersion) {
    return false;
  }
  req.user = {
    id: user.id, userName: user.userName, role: user.role.name, roleId: user.roleId,
    credentialVersion: user.credentialVersion,
    mustChangePassword: user.mustChangePassword,
  };
  setRequestUserId(user.id);
  return true;
}

export async function requirePasswordSession(req, res, next) {
  if (req.method === 'OPTIONS') return next();
  try {
    if (!await authenticate(req)) return badAuth(res);
  } catch {
    return badAuth(res);
  }
  return next();
}

export function requireAuth(req, res, next) {
  return requirePasswordSession(req, res, () => {
    if (req.user?.mustChangePassword) {
      return res.status(403).json({ code: 'ERRORS.PASSWORD_CHANGE_REQUIRED', data: null });
    }
    return next();
  });
}

export async function optionalAuth(req, _res, next) {
  delete req.user;
  try {
    await authenticate(req);
    if (req.user?.mustChangePassword) {
      delete req.user;
      setRequestUserId(null);
    }
  } catch {
    // Failed authentication leaves optional requests anonymous.
  }
  return next();
}

export default requireAuth;
