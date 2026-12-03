import { USERS_IMPORT_PREVIEW_ISSUE as issue, parseUsersImportSource } from '../../shared/dist/schemas/users-import.schema.js';
import sequelize from '../database.js';
import { confirmationContext, rejectExpired, verifyConfirmation } from '../import/confirmation.js';
import { findImportReceipt, reconcileImportRequest, recordImportSuccess, safeImportReceipt } from '../import/receipts.js';
import { readImportText } from '../import/transport.js';
import { executeImportTransaction } from '../import/transaction.js';
import { usersImportAccess, usersImportBinding } from '../import/users-access.js';
import { hashPassword } from '../security/passwords.mjs';
import { generateTemporaryPassword } from '../security/temporary-password.js';
import CustomError from '../shared/customError.js';
import { persistNewUser } from './create-user.js';
import { checkUsersImportDatabase } from './preview-users-import.js';

let activeImports = 0;

async function prepareCredentials(count) {
  const distinct = new Set();
  const credentials = [];
  for (let index = 0; index < count; index += 1) {
    let temporaryPassword = generateTemporaryPassword();
    while (distinct.has(temporaryPassword)) temporaryPassword = generateTemporaryPassword();
    distinct.add(temporaryPassword);
    credentials.push({ temporaryPassword, passwordHash: await hashPassword(temporaryPassword) });
  }
  return credentials;
}

export async function lookupUsersImportReceipt(actor, idempotencyKeyDigest) {
  return usersImportAccess.read(actor, async (_administratorRoleId, transaction) => {
    const receipt = await findImportReceipt({ entityType: 'users', actorUserId: actor.id, idempotencyKeyDigest }, transaction);
    if (!receipt) throw new CustomError('ERRORS.USERS_IMPORT.RECEIPT_NOT_FOUND', 404);
    return safeImportReceipt(receipt);
  });
}

export async function commitUsersImport({ actor, bytes, requestDigest, idempotencyKeyDigest, token, correlationId }) {
  const binding = usersImportBinding(actor, requestDigest);
  const { entityType, actorUserId, policyVersion } = binding;
  const request = { entityType, actorUserId, idempotencyKeyDigest, policyVersion, requestDigest };
  const existing = await usersImportAccess.read(actor, (_administratorRoleId, transaction) => findImportReceipt(request, transaction));
  usersImportAccess.assertEnabled();
  if (existing) return reconcileImportRequest(existing, requestDigest);

  const text = readImportText(bytes);
  verifyConfirmation(confirmationContext(sequelize.config), token, binding);
  const { mappedUsers } = parseUsersImportSource(text);
  if (!mappedUsers) throw new CustomError('ERRORS.USERS_IMPORT.INVALID_SOURCE', 422);

  // At most two batches per process, each hashing one password at a time before locking rows.
  if (activeImports >= 2) throw new CustomError('ERRORS.USERS_IMPORT.BUSY', 429);
  activeImports += 1;
  try {
    const prepared = await prepareCredentials(mappedUsers.length);
    return await executeImportTransaction(async transaction => {
      const { administratorRoleId } = await usersImportAccess.lock(actor, transaction);
      usersImportAccess.assertEnabled();
      const committed = await findImportReceipt(request, transaction);
      if (committed) return reconcileImportRequest(committed, requestDigest);
      const claims = verifyConfirmation(confirmationContext(sequelize.config), token, binding);
      const { databaseErrors, reviewedState, roleIds, conflicts } =
        await checkUsersImportDatabase(mappedUsers, administratorRoleId, transaction);
      if (claims.reviewedState !== reviewedState || databaseErrors.some(({ code }) => code === issue.missingRole || code === issue.protectedRole)) {
        throw new CustomError('ERRORS.USERS_IMPORT.STALE_PREVIEW', 409);
      }
      if (databaseErrors.length) throw new CustomError('ERRORS.USERS_IMPORT.USERNAME_CONFLICT', 409);
      rejectExpired(claims.expiresAt);
      const credentials = [];
      // The database-derived order keeps intersecting batches from taking username locks in opposite orders.
      for (const { row } of conflicts.sort((a, b) => a.write_order - b.write_order)) {
        const user = mappedUsers[row - 1];
        const { temporaryPassword, passwordHash } = prepared[row - 1];
        const saved = await persistNewUser(user, {
          passwordHash, roleId: roleIds.get(user.roleName), dateOfStart: user.dateOfStart,
          mustChangePassword: true, credentialVersion: 0,
        }, transaction, { skipAudit: true });
        credentials[row - 1] = { userName: saved.userName, temporaryPassword, isRestricted: saved.isRestricted };
      }
      const receipt = await recordImportSuccess(request, credentials.length, correlationId, transaction);
      usersImportAccess.assertEnabled();
      return { receipt, replayed: false, credentials };
    });
  } catch (error) {
    if (error.original?.code === '23505' && error.original.constraint === 'uq_users_username_ci') {
      throw new CustomError('ERRORS.USERS_IMPORT.USERNAME_CONFLICT', 409);
    }
    throw error;
  } finally {
    activeImports -= 1;
  }
}
