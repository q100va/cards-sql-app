import { homesImportCommitCountsSchema } from '../../shared/dist/schemas/homes-import-commit.schema.js';
import sequelize from '../database.js';
import { confirmationContext, digest, homesImportEnvironment, rejectExpired, verifyConfirmation } from '../import/confirmation.js';
import { findImportReceipt, recordImportSuccess, safeImportReceipt } from '../import/receipts.js';
import { assertHomesImportMaintenance, homesImportAccess, homesImportBinding, homesImportOperations } from '../import/homes-access.js';
import { persistHomesImport } from '../import/persist-homes-import.js';
import { reviewHomesImport } from '../import/review-homes-import.js';
import { executeImportTransaction, withPrivateImportTransaction } from '../import/transaction.js';
import { readImportText } from '../import/transport.js';
import { lockAdministration } from '../security/administrator-authority.js';
import CustomError from '../shared/customError.js';

const errors = 'ERRORS.HOMES_IMPORT';
const maximumTransactionMs = 45_000;
const failure = (code, status) => new CustomError(`${errors}.${code}`, status);

function committedResult(receipt) {
  const counts = homesImportCommitCountsSchema.safeParse(receipt.homesCounts);
  if (receipt.homesEnvironment !== homesImportEnvironment(sequelize.config) || !counts.success ||
      counts.data.homes !== receipt.recordCount || counts.data.addresses !== receipt.recordCount) {
    throw failure('RECEIPT_NOT_VERIFIED', 503);
  }
  return { receipt: safeImportReceipt(receipt), counts: counts.data };
}

function replay(receipt, requestDigest) {
  if (receipt.requestDigest !== requestDigest) throw failure('IDEMPOTENCY_CONFLICT', 409);
  return { ...committedResult(receipt), replayed: true };
}

export function recoverHomesImport(actor, idempotencyKeyDigest) {
  return homesImportAccess.read(actor, async (_roleId, transaction) => {
    const receipt = await findImportReceipt({ entityType: 'homes', actorUserId: actor.id, idempotencyKeyDigest }, transaction);
    if (!receipt) throw failure('RECEIPT_NOT_FOUND', 404);
    return committedResult(receipt);
  });
}

async function fenceHomesImport(transaction) {
  // All callers acquire this after the Administrator user and authority locks.
  // References precede owners, then association rows, index rows, and import metadata.
  await sequelize.query('LOCK TABLE countries, regions, districts, localities IN SHARE MODE', { transaction });
  await sequelize.query(`LOCK TABLE homes, partners, "home-addresses", "partner-addresses", "home-contacts", "partner-contacts",
    "home-outdated-names", "partner-outdated-names", "home-update-dates", "home-coordinations", "home-searches", "partner-searches",
    import_receipts IN SHARE ROW EXCLUSIVE MODE`, { transaction });
}

export async function commitHomesImport({ actor, bytes, idempotencyKeyDigest, token, correlationId, loadResolutions }) {
  const requestDigest = digest(bytes);
  const binding = homesImportBinding(actor, requestDigest);
  const { entityType, actorUserId, policyVersion } = binding;
  const request = { entityType, actorUserId, policyVersion, idempotencyKeyDigest, requestDigest };
  const prior = await homesImportAccess.read(actor, async (_roleId, transaction) => {
    const existing = await findImportReceipt(request, transaction);
    return existing && replay(existing, requestDigest);
  });
  if (prior) return prior;
  homesImportAccess.assertEnabled();
  assertHomesImportMaintenance();
  readImportText(bytes, errors);
  const context = confirmationContext(sequelize.config, 'homes');
  verifyConfirmation(context, token, binding);
  let timer;
  let timedOut = false;
  try {
    return await executeImportTransaction(async transaction => {
      const end = performance.now() + maximumTransactionMs;
      const checkDeadline = () => {
        if (timedOut || performance.now() >= end) throw failure('TIMED_OUT', 503);
      };
      // PostgreSQL 16 has no transaction_timeout. Cancel this transaction's
      // connection on expiry, including a blocked commit acknowledgement.
      timer = setTimeout(() => {
        timedOut = true;
        if (transaction.connection.uuid === transaction.id) transaction.connection.connection.stream.destroy();
      }, maximumTransactionMs).unref();
      await sequelize.query("SET LOCAL lock_timeout = '4s'", { transaction });
      await sequelize.query("SET LOCAL statement_timeout = '8s'", { transaction });
      await sequelize.query("SET LOCAL idle_in_transaction_session_timeout = '15s'", { transaction });
      await sequelize.query('SET LOCAL synchronous_commit = on', { transaction });
      const { administratorRoleId, target } = await lockAdministration(actor, homesImportOperations, transaction, { targetId: 1 });
      await fenceHomesImport(transaction);
      await sequelize.query('SET CONSTRAINTS ALL IMMEDIATE', { transaction });
      const committed = await findImportReceipt(request, transaction);
      if (committed) return replay(committed, requestDigest);
      homesImportAccess.assertEnabled();
      assertHomesImportMaintenance();
      if (!target) throw failure('STALE_PREVIEW', 409);
      const claims = verifyConfirmation(context, token, binding);
      const resolutionBytes = await loadResolutions();
      const review = await reviewHomesImport(bytes, resolutionBytes, binding, administratorRoleId, transaction);
      checkDeadline();
      if (review.databaseIssues.some(issue => issue.code === 'HOMES_PREVIEW.SOURCE_ALREADY_IMPORTED')) {
        throw failure('ALREADY_IMPORTED', 409);
      }
      if (!review.reviewedState || review.reviewedState !== claims.reviewedState) throw failure('STALE_PREVIEW', 409);
      rejectExpired(claims.expiresAt, errors);
      homesImportAccess.assertEnabled();
      assertHomesImportMaintenance();
      const counts = homesImportCommitCountsSchema.parse(await persistHomesImport(review, transaction, checkDeadline));
      const receipt = await recordImportSuccess({ ...request, homesEnvironment: context.environment, homesCounts: counts },
        counts.homes, correlationId, transaction, counts);
      checkDeadline();
      homesImportAccess.assertEnabled();
      assertHomesImportMaintenance();
      return { receipt, counts, replayed: false };
    }, `${errors}.OUTCOME_UNCERTAIN`, withPrivateImportTransaction);
  } catch (error) {
    if (error.code === `${errors}.OUTCOME_UNCERTAIN`) throw error;
    const code = error.original?.code ?? error.parent?.code;
    if (code === '55P03' || code === '40P01') throw failure('BUSY', 409);
    if (timedOut || code === '57014' || code === '25P03') throw failure('TIMED_OUT', 503);
    throw error;
  } finally {
    clearTimeout(timer);
  }
}
