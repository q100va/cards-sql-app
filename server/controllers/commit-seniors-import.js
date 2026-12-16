import { seniorsImportCommitCountsSchema } from '../../shared/dist/schemas/seniors-import-commit.schema.js';
import sequelize from '../database.js';
import { confirmationContext, digest, importReceiptEnvironment, rejectExpired, verifyConfirmation } from '../import/confirmation.js';
import { persistSeniorsImport } from '../import/persist-seniors-import.js';
import { findImportReceipt, recordImportSuccess, safeImportReceipt } from '../import/receipts.js';
import { assertSeniorsImportCommitEnabled, seniorsImportAccess, seniorsImportBinding, seniorsImportOperations } from '../import/seniors-access.js';
import { executeBoundedImportTransaction } from '../import/transaction.js';
import { readImportText } from '../import/transport.js';
import { ImportReceipt } from '../models/index.js';
import { lockAdministration } from '../security/administrator-authority.js';
import CustomError from '../shared/customError.js';
import { reviewSeniorsImport } from './preview-seniors-import.js';

const errors = 'ERRORS.SENIORS_IMPORT';
const failure = (code, status) => new CustomError(`${errors}.${code}`, status);

function committedResult(receipt) {
  const counts = seniorsImportCommitCountsSchema.safeParse(receipt.seniorsCounts);
  if (receipt.seniorsEnvironment !== importReceiptEnvironment(sequelize.config, 'seniors') || !counts.success ||
      counts.data.seniors !== receipt.recordCount || counts.data.mappings < receipt.recordCount) {
    throw failure('RECEIPT_NOT_VERIFIED', 503);
  }
  return { receipt: safeImportReceipt(receipt), counts: counts.data };
}

function replay(receipt, requestDigest) {
  if (receipt.requestDigest !== requestDigest) throw failure('IDEMPOTENCY_CONFLICT', 409);
  return { ...committedResult(receipt), replayed: true };
}

export function recoverSeniorsImport(actor, idempotencyKeyDigest) {
  return seniorsImportAccess.read(actor, async (_roleId, transaction) => {
    const receipt = await findImportReceipt({ entityType: 'seniors', actorUserId: actor.id, idempotencyKeyDigest }, transaction);
    if (!receipt) throw failure('RECEIPT_NOT_FOUND', 404);
    return committedResult(receipt);
  });
}

async function fenceSeniorsImport(transaction) {
  // Take authority locks first, then acquire common Homes import locks in the same order.
  await sequelize.query('LOCK TABLE countries, regions, districts, localities, homes, "home-addresses" IN SHARE MODE', { transaction });
  await sequelize.query(`LOCK TABLE seniors, senior_import_mappings, "senior-outdated-names",
    "senior-searches", import_receipts IN SHARE ROW EXCLUSIVE MODE`, { transaction });
}

export async function commitSeniorsImport({ actor, bytes, idempotencyKeyDigest, token, correlationId }) {
  const requestDigest = digest(bytes);
  const binding = seniorsImportBinding(actor, requestDigest);
  const { entityType, actorUserId, policyVersion } = binding;
  const request = { entityType, actorUserId, policyVersion, idempotencyKeyDigest, requestDigest };
  const prior = await seniorsImportAccess.read(actor, async (_roleId, transaction) => {
    const existing = await findImportReceipt(request, transaction);
    return existing && replay(existing, requestDigest);
  });
  if (prior) return prior;

  assertSeniorsImportCommitEnabled();
  const source = readImportText(bytes, errors);
  verifyConfirmation(confirmationContext(sequelize.config, 'seniors'), token, binding);
  return executeBoundedImportTransaction(errors, async (transaction, checkDeadline) => {
    const { administratorRoleId } = await lockAdministration(actor, seniorsImportOperations, transaction);
    await fenceSeniorsImport(transaction);
    await sequelize.query('SET CONSTRAINTS ALL IMMEDIATE', { transaction });
    const existing = await findImportReceipt(request, transaction);
    if (existing) return replay(existing, requestDigest);

    assertSeniorsImportCommitEnabled();
    const context = confirmationContext(sequelize.config, 'seniors');
    const claims = verifyConfirmation(context, token, binding);
    if (await ImportReceipt.findOne({ where: { entityType, requestDigest }, attributes: ['id'], transaction })) {
      throw failure('ALREADY_IMPORTED', 409);
    }
    const { parsed, review, reviewedState } = await reviewSeniorsImport(source, binding, administratorRoleId, transaction);
    checkDeadline();
    if (!reviewedState || reviewedState !== claims.reviewedState) throw failure('STALE_PREVIEW', 409);

    assertSeniorsImportCommitEnabled();
    rejectExpired(claims.expiresAt, errors);
    const counts = seniorsImportCommitCountsSchema.parse(await persistSeniorsImport(parsed.seniors, review.plan, transaction, checkDeadline));
    if (counts.seniors !== parsed.totalRecords || counts.mappings !== review.counts.legacyIds) {
      throw failure('COMMIT_FAILED', 500);
    }
    const receipt = await recordImportSuccess({ ...request, seniorsEnvironment: context.environment, seniorsCounts: counts },
      counts.seniors, correlationId, transaction, counts);
    checkDeadline();
    assertSeniorsImportCommitEnabled();
    return { receipt, counts, replayed: false };
  });
}
