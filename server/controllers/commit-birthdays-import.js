import { birthdayOperations } from '../../shared/dist/schemas/birthdays-import.schema.js';
import { birthdayCommitCountsSchema } from '../../shared/dist/schemas/birthdays-import-commit.schema.js';
import sequelize from '../database.js';
import { importAccess } from '../import/authorization.js';
import { lockCatalogueImportAuthority } from '../import/catalogue-write-fence.js';
import { confirmationContext, digest, importReceiptEnvironment, issueConfirmation, rejectExpired, verifyConfirmation } from '../import/confirmation.js';
import { persistBirthdays } from '../import/persist-birthdays-import.js';
import { findImportReceipt, recordImportSuccess, safeImportReceipt } from '../import/receipts.js';
import { executeBoundedImportTransaction, withPrivateImportTransaction } from '../import/transaction.js';
import { readImportText } from '../import/transport.js';
import { ImportReceipt } from '../models/index.js';
import CustomError from '../shared/customError.js';
import { reviewBirthdayImport } from './preview-birthdays-import.js';

const entityType = 'birthdays';
const errors = 'ERRORS.BIRTHDAYS_IMPORT';
const failure = (code, status) => new CustomError(errors + '.' + code, status);
export const birthdaysAccess = importAccess(birthdayOperations, () => process.env.BIRTHDAYS_IMPORT_ENABLED === 'true',
  errors + '.DISABLED', withPrivateImportTransaction);

function binding(actor, bytes) {
  return { entityType, actorUserId: actor.id, credentialVersion: actor.credentialVersion, policyVersion: 1, requestDigest: digest(bytes) };
}

function verified(receipt) {
  const counts = birthdayCommitCountsSchema.safeParse(receipt.birthdaysCounts);
  if (receipt.birthdaysEnvironment !== importReceiptEnvironment(sequelize.config, entityType) || !counts.success ||
      counts.data.recipients !== receipt.recordCount || counts.data.eligiblePluses > counts.data.links ||
      counts.data.links < counts.data.orders || receipt.policyVersion !== 1) throw failure('RECEIPT_NOT_VERIFIED', 503);
  return { receipt: safeImportReceipt(receipt), counts: counts.data };
}

export function recoverBirthdaysImport(actor, idempotencyKeyDigest) {
  return birthdaysAccess.read(actor, async (_roleId, transaction) => {
    const receipt = await findImportReceipt({ entityType, actorUserId: actor.id, idempotencyKeyDigest }, transaction);
    if (!receipt) throw failure('RECEIPT_NOT_FOUND', 404);
    return verified(receipt);
  });
}

function byPackage({ requestDigest }, transaction) {
  return ImportReceipt.findOne({ where: { entityType, requestDigest }, transaction });
}

export function previewBirthdaysImport(actor, bytes, offset) {
  return birthdaysAccess.read(actor, async (roleId, transaction) => {
    birthdaysAccess.assertEnabled();
    const request = binding(actor, bytes);
    const { summary, reviewedState } = await reviewBirthdayImport(readImportText(bytes, errors), transaction, roleId, offset);
    const prior = await byPackage(request, transaction);
    if (prior) {
      // Even if rows were later deleted, a completed package cannot be submitted again.
      summary.ready = summary.eligibleForConfirmation = false;
      if (summary.classification === 'new') summary.classification = 'conflict';
      if (prior.actorUserId === actor.id) summary.completed = verified(prior);
    } else if (reviewedState) {
      summary.confirmation = issueConfirmation(confirmationContext(sequelize.config, entityType), request, reviewedState);
    }
    return summary;
  });
}

async function replay(request, transaction) {
  const keyed = await findImportReceipt(request, transaction);
  if (keyed && keyed.requestDigest !== request.requestDigest) throw failure('IDEMPOTENCY_CONFLICT', 409);
  const receipt = keyed ?? await byPackage(request, transaction);
  if (!receipt) return null;
  if (receipt.actorUserId !== request.actorUserId) throw failure('ALREADY_IMPORTED', 409);
  return { ...verified(receipt), replayed: true };
}

export async function commitBirthdaysImport({ actor, bytes, idempotencyKeyDigest, token, correlationId }) {
  const claimsBinding = binding(actor, bytes);
  const { actorUserId, policyVersion, requestDigest } = claimsBinding;
  const request = { entityType, actorUserId, policyVersion, requestDigest, idempotencyKeyDigest };
  const prior = await birthdaysAccess.read(actor, (_roleId, transaction) => replay(request, transaction));
  if (prior) return prior;

  birthdaysAccess.assertEnabled();
  verifyConfirmation(confirmationContext(sequelize.config, entityType), token, claimsBinding);
  const text = readImportText(bytes, errors);
  return executeBoundedImportTransaction(errors, async (transaction, checkDeadline) => {
    const { administratorRoleId } = await lockCatalogueImportAuthority(actor, birthdayOperations, transaction, { freezeUsers: true });
    await sequelize.query(`LOCK TABLE regions, homes, seniors, volunteers, "volunteer-contacts", "volunteer-institutes" IN SHARE MODE`, { transaction });
    await sequelize.query(`LOCK TABLE occasions, recipients, orders, "order-recipients", import_receipts IN SHARE ROW EXCLUSIVE MODE`, { transaction });
    await sequelize.query('SET CONSTRAINTS ALL IMMEDIATE', { transaction });
    const existing = await replay(request, transaction);
    if (existing) return existing;

    birthdaysAccess.assertEnabled();
    const context = confirmationContext(sequelize.config, entityType);
    const claims = verifyConfirmation(context, token, claimsBinding);
    const { summary, plan, reviewedState } = await reviewBirthdayImport(text, transaction, administratorRoleId);
    if (!plan || claims.reviewedState !== reviewedState) throw failure('STALE_PREVIEW', 409);
    checkDeadline();
    rejectExpired(claims.expiresAt, errors);
    const counts = birthdayCommitCountsSchema.parse(await persistBirthdays(plan, transaction, checkDeadline));
    if (Object.entries(counts).some(([key, value]) => value !== summary.counts[key])) throw failure('COMMIT_FAILED', 500);
    const receipt = await recordImportSuccess({ ...request, birthdaysCounts: counts, birthdaysEnvironment: context.environment },
      counts.recipients, correlationId, transaction, counts);
    checkDeadline();
    birthdaysAccess.assertEnabled();
    return { receipt, counts, replayed: false };
  });
}
