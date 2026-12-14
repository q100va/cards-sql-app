import { randomUUID } from 'node:crypto';
import { AuditLog, ImportReceipt } from '../models/index.js';
import CustomError from '../shared/customError.js';

export function findImportReceipt({ entityType, actorUserId, idempotencyKeyDigest }, transaction) {
  return ImportReceipt.findOne({ where: { entityType, actorUserId, idempotencyKeyDigest }, transaction });
}

export function reconcileImportRequest(receipt, requestDigest) {
  if (receipt.requestDigest !== requestDigest) throw new CustomError('ERRORS.USERS_IMPORT.IDEMPOTENCY_CONFLICT', 409);
  return { receipt: safeImportReceipt(receipt), replayed: true };
}

export function safeImportReceipt(receipt) {
  const { id, entityType, actorUserId, completedAt, policyVersion, recordCount, correlationId } = receipt;
  return { id, entityType, actorUserId, completedAt: completedAt.toISOString(), policyVersion, recordCount,
    correlationId, outcome: 'committed' };
}

export async function recordImportSuccess(request, recordCount, correlationId, transaction, counts) {
  const receipt = await ImportReceipt.create({
    ...request, id: randomUUID(), completedAt: new Date(), recordCount, correlationId,
  }, { transaction, skipAudit: true });
  await AuditLog.create({
    action: 'create', model: 'import_receipts', entityId: receipt.id,
    actorUserId: receipt.actorUserId, correlationId,
    diff: { event: 'import_completed', entityType: receipt.entityType, recordCount, outcome: 'committed',
      ...(counts && { policyVersion: receipt.policyVersion, counts }) },
  }, { transaction });
  return safeImportReceipt(receipt);
}
