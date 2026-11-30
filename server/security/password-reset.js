import { Transaction } from 'sequelize';
import { User } from '../models/index.js';
import { auditAuthEvent } from '../audit/audit-auth.js';
import sequelize from '../database.js';
import CustomError from '../shared/customError.js';
import { adminPasswordResetResponseSchema } from '../../shared/dist/schemas/user.schema.js';
import { credentialRole, hasCurrentIdentity, invalidateCredentials, lockCredentialUser } from './credential-state.js';
import { hasResetAuthority } from './password-reset-authority.js';
import { hashPassword } from './passwords.mjs';
import { consumeCredentialLimit } from './credential-limit.js';
import { passwordResetActorLimiter, passwordResetIpLimiter, passwordResetTargetLimiter } from './rate-limit.js';
import { generateTemporaryPassword } from './temporary-password.js';

export { RESET_PASSWORD_OPERATION } from './password-reset-authority.js';

async function rejectPrivilegedTarget(target, transaction) {
  // Accounts with effective reset authority can only use the offline recovery procedure.
  if (await hasResetAuthority(target.roleId, transaction)) {
    throw new CustomError('ERRORS.USER.PASSWORD_RESET_PROTECTED', 403);
  }
}

export async function resetUserPassword(req, res, next) {
  const actorId = req.user.id;
  const targetId = req.body.userId;
  const record = (outcome, reason, transaction) => auditAuthEvent(req, {
    event: 'password_reset',
    userId: actorId,
    entityId: String(targetId),
    reason,
    details: { outcome, targetUserId: targetId },
  }, { transaction, privateCredential: true });

  let response;
  try {
    if (actorId === targetId) throw new CustomError('ERRORS.USER.PASSWORD_RESET_SELF', 422);
    await consumeCredentialLimit(passwordResetActorLimiter, String(actorId), res);
    await consumeCredentialLimit(passwordResetIpLimiter, req.ip ?? 'unknown', res);

    const snapshot = await User.findByPk(targetId, {
      attributes: ['id', 'password', 'credentialVersion', 'roleId'],
    });
    if (!snapshot) throw new CustomError('ERRORS.DATA_NOT_FOUND', 404);
    await rejectPrivilegedTarget(snapshot);
    await consumeCredentialLimit(passwordResetTargetLimiter, String(targetId), res);

    const temporaryPassword = generateTemporaryPassword();
    response = adminPasswordResetResponseSchema.parse({
      code: 'SUCCESS.UPDATED', data: { temporaryPassword },
    });
    const password = await hashPassword(temporaryPassword);

    await sequelize.transaction({ isolationLevel: Transaction.ISOLATION_LEVELS.READ_COMMITTED }, async transaction => {
      const users = new Map();
      for (const id of [actorId, targetId].sort((a, b) => a - b)) {
        users.set(id, await lockCredentialUser(id, transaction, {
          attributes: ['id', 'userName', 'roleId', 'password', 'credentialVersion', 'isRestricted', 'mustChangePassword'],
          include: [credentialRole()],
        }));
      }
      const actor = users.get(actorId);
      const target = users.get(targetId);
      if (!hasCurrentIdentity(actor) || actor.isRestricted || actor.credentialVersion !== req.user.credentialVersion) {
        throw new CustomError('ERRORS.UNAUTHORIZED', 401);
      }
      if (actor.mustChangePassword) throw new CustomError('ERRORS.PASSWORD_CHANGE_REQUIRED', 403);
      if (!hasCurrentIdentity(target)) throw new CustomError('ERRORS.DATA_NOT_FOUND', 404);
      if (target.credentialVersion !== snapshot.credentialVersion || target.password !== snapshot.password) {
        throw new CustomError('ERRORS.USER.PASSWORD_NOT_CHANGED', 409);
      }

      // Stabilize grants, including an absent target grant, through commit.
      await sequelize.query('LOCK TABLE "role-permissions" IN SHARE MODE', { transaction });
      if (!await hasResetAuthority(actor.roleId, transaction)) throw new CustomError('ERRORS.FORBIDDEN', 403);
      await rejectPrivilegedTarget(target, transaction);
      await invalidateCredentials(target, transaction, { password, mustChangePassword: true });
      await record('success', null, transaction);
    });
  } catch (error) {
    const safe = error instanceof CustomError ? error : new CustomError('ERRORS.DATA_UPDATE_FAILED', 500);
    await record(safe.status >= 500 ? 'failed' : 'rejected', safe.code);
    return next(safe);
  }
  return res.status(200).json(response);
}
