import { User } from '../models/index.js';
import { auditAuthEvent } from '../audit/audit-auth.js';
import { clearRefreshCookie } from '../controllers/token.js';
import { withTransaction } from '../controllers/with-transaction.js';
import CustomError from '../shared/customError.js';
import { invalidateCredentials, lockCredentialUser } from './credential-state.js';
import { hashPassword, verify } from './passwords.mjs';
import { consumeCredentialLimit } from './credential-limit.js';
import { passwordChangeActorLimiter, passwordChangeIpLimiter } from './rate-limit.js';

export async function replaceCredentialSnapshot(snapshot, changes, { authorizingVersion, recordSuccess } = {}) {
  await withTransaction(async transaction => {
    const current = await lockCredentialUser(snapshot.id, transaction);
    if (!current || current.credentialVersion !== snapshot.credentialVersion ||
        current.password !== snapshot.password || (authorizingVersion !== undefined &&
        (current.isRestricted || current.credentialVersion !== authorizingVersion))) {
      throw new CustomError('ERRORS.USER.PASSWORD_NOT_CHANGED', 409);
    }
    await invalidateCredentials(current, transaction, changes);
    await recordSuccess?.(transaction);
  });
}

function recordChange(req, outcome, { reason, transaction } = {}) {
  const userId = req.user.id;
  return auditAuthEvent(req, {
    event: 'password_change',
    userId,
    entityId: String(userId),
    reason,
    details: { outcome, targetUserId: userId },
  }, { transaction, privateCredential: true });
}

export async function changeOwnPassword(req, res, next, schema) {
  try {
    const parsed = schema?.safeParse(req.body);
    if (parsed && !parsed.success) throw new CustomError('ERRORS.VALIDATION', 400);
    const { currentPassword, newPassword } = parsed?.data ?? req.body;

    await consumeCredentialLimit(passwordChangeActorLimiter, String(req.user.id), res);
    await consumeCredentialLimit(passwordChangeIpLimiter, req.ip ?? 'unknown', res);

    const snapshot = await User.findByPk(req.user.id, {
      attributes: ['id', 'password', 'credentialVersion', 'isRestricted'],
    });
    if (!snapshot || snapshot.isRestricted || snapshot.credentialVersion !== req.user.credentialVersion) {
      throw new CustomError('ERRORS.UNAUTHORIZED', 401);
    }
    if (!currentPassword) throw new CustomError('ERRORS.USER.CURRENT_PASSWORD_REQUIRED', 422);
    if (!await verify(snapshot.password, currentPassword)) {
      throw new CustomError('ERRORS.USER.CURRENT_PASSWORD_INVALID', 422);
    }
    if (currentPassword === newPassword || await verify(snapshot.password, newPassword)) {
      throw new CustomError('ERRORS.USER.PASSWORD_UNCHANGED', 422);
    }

    const password = await hashPassword(newPassword);
    // The legacy Users route retains its mandatory-state behavior until retirement.
    const changes = schema ? { password, mustChangePassword: false } : { password };
    await replaceCredentialSnapshot(snapshot, changes, {
      authorizingVersion: req.user.credentialVersion,
      recordSuccess: transaction => recordChange(req, 'success', { transaction }),
    });
  } catch (error) {
    const safe = error instanceof CustomError ? error : new CustomError('ERRORS.DATA_UPDATE_FAILED', 500);
    await recordChange(req, safe.status >= 500 ? 'failed' : 'rejected', { reason: safe.code });
    return next(safe);
  }
  clearRefreshCookie(res);
  return res.status(200).json({ code: 'SUCCESS.UPDATED', data: null });
}
