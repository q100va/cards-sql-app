import { volunteersImportCommitCountsSchema, volunteersImportMappingsSchema }
  from '../../shared/dist/schemas/volunteers-import-commit.schema.js';
import sequelize from '../database.js';
import { confirmationContext, digest, importReceiptEnvironment, rejectExpired, verifyConfirmation } from '../import/confirmation.js';
import { persistVolunteersImport } from '../import/persist-volunteers-import.js';
import { findImportReceipt, recordImportSuccess, safeImportReceipt } from '../import/receipts.js';
import { executeBoundedImportTransaction } from '../import/transaction.js';
import { readImportText } from '../import/transport.js';
import { assertVolunteersImportCommitEnabled, volunteersImportAccess, volunteersImportBinding, volunteersImportOperations }
  from '../import/volunteers-access.js';
import { ImportReceipt } from '../models/index.js';
import { lockAdministration } from '../security/administrator-authority.js';
import CustomError from '../shared/customError.js';
import { planVolunteersImport } from './preview-volunteers-import.js';

const errors = 'ERRORS.VOLUNTEERS_IMPORT';
const failure = (code, status) => new CustomError(`${errors}.${code}`, status);

function mappingCountsMatch(mappings, counts) {
  const volunteerIds = new Map(mappings.volunteers.map(({ sourceRow, volunteerId }) => [sourceRow, volunteerId]));
  if (volunteerIds.size !== counts.volunteerMappings || volunteerIds.size !== mappings.volunteers.length ||
      new Set(volunteerIds.values()).size !== counts.volunteers ||
      mappings.institutes.length !== counts.instituteMappings || counts.institutes !== counts.instituteMappings) return false;

  const positions = new Set();
  const instituteIds = new Set();
  for (const { sourceRow, instituteIndex, instituteId } of mappings.institutes) {
    const position = `${volunteerIds.get(sourceRow)}:${instituteIndex}`;
    if (!volunteerIds.has(sourceRow) || positions.has(position) || instituteIds.has(instituteId)) return false;
    positions.add(position);
    instituteIds.add(instituteId);
  }
  return true;
}

function committedResult(receipt) {
  const counts = volunteersImportCommitCountsSchema.safeParse(receipt.volunteersCounts);
  const mappings = volunteersImportMappingsSchema.safeParse(receipt.volunteersMappings);
  if (receipt.volunteersEnvironment !== importReceiptEnvironment(sequelize.config, 'volunteers') ||
      !counts.success || !mappings.success || counts.data.volunteers !== receipt.recordCount ||
      !mappingCountsMatch(mappings.data, counts.data)) {
    throw failure('RECEIPT_NOT_VERIFIED', 503);
  }
  return { receipt: safeImportReceipt(receipt), counts: counts.data, mappings: mappings.data };
}

function replay(receipt, requestDigest) {
  if (receipt.requestDigest !== requestDigest) throw failure('IDEMPOTENCY_CONFLICT', 409);
  return { ...committedResult(receipt), replayed: true };
}

export function recoverVolunteersImport(actor, idempotencyKeyDigest) {
  return volunteersImportAccess.read(actor, async (_roleId, transaction) => {
    const receipt = await findImportReceipt({ entityType: 'volunteers', actorUserId: actor.id, idempotencyKeyDigest }, transaction);
    if (!receipt) throw failure('RECEIPT_NOT_FOUND', 404);
    return committedResult(receipt);
  });
}

async function fenceVolunteersImport(transaction) {
  // Lock shared references in the same order as Homes and Seniors. Volunteers
  // and related writes stay fenced from plan reconstruction through COMMIT.
  await sequelize.query('LOCK TABLE countries, regions, districts, localities IN SHARE MODE', { transaction });
  await sequelize.query(`LOCK TABLE volunteers, "volunteer-addresses", "volunteer-contacts", "volunteer-outdated-names",
    "volunteer-institutes", "volunteer-cooperations", "volunteer-subscriptions", "volunteer-searches",
    import_receipts IN SHARE ROW EXCLUSIVE MODE`, { transaction });
}

export async function commitVolunteersImport({ actor, bytes, idempotencyKeyDigest, token, acknowledgeManualGeography, correlationId }) {
  const requestDigest = digest(bytes);
  const binding = volunteersImportBinding(actor, requestDigest);
  const { entityType, actorUserId, policyVersion } = binding;
  const request = { entityType, actorUserId, policyVersion, idempotencyKeyDigest, requestDigest };
  const prior = await volunteersImportAccess.read(actor, async (_roleId, transaction) => {
    const existing = await findImportReceipt(request, transaction);
    return existing && replay(existing, requestDigest);
  });
  if (prior) return prior;

  assertVolunteersImportCommitEnabled();
  const source = readImportText(bytes, errors);
  verifyConfirmation(confirmationContext(sequelize.config, 'volunteers'), token, binding);
  return executeBoundedImportTransaction(errors, async (transaction, checkDeadline) => {
    const { administratorRoleId } = await lockAdministration(actor, volunteersImportOperations, transaction, { freezeUsers: true });
    await fenceVolunteersImport(transaction);
    await sequelize.query('SET CONSTRAINTS ALL IMMEDIATE', { transaction });
    const existing = await findImportReceipt(request, transaction);
    if (existing) return replay(existing, requestDigest);

    assertVolunteersImportCommitEnabled();
    const context = confirmationContext(sequelize.config, 'volunteers');
    const claims = verifyConfirmation(context, token, binding);
    if (await ImportReceipt.findOne({ where: { entityType, requestDigest }, attributes: ['id'], transaction })) {
      throw failure('ALREADY_IMPORTED', 409);
    }
    const importTime = new Date();
    const { parsed, review } = await planVolunteersImport(source, binding, administratorRoleId, transaction, importTime.getTime());
    checkDeadline();
    if (!review?.reviewedState || review.reviewedState !== claims.reviewedState) throw failure('STALE_PREVIEW', 409);
    if (review.counts.manualGeographies && !acknowledgeManualGeography) {
      throw failure('MANUAL_GEOGRAPHY_ACKNOWLEDGEMENT_REQUIRED', 409);
    }

    assertVolunteersImportCommitEnabled();
    rejectExpired(claims.expiresAt, errors);
    const persisted = await persistVolunteersImport(parsed.volunteers, review.plan, importTime, transaction, checkDeadline);
    const counts = volunteersImportCommitCountsSchema.parse(persisted.counts);
    const mappings = volunteersImportMappingsSchema.parse(persisted.mappings);
    const expectedCounts = { volunteers: parsed.totalRecords, addresses: review.counts.resolvedAddresses,
      contacts: review.counts.contacts, outdatedNames: review.counts.outdatedNames, institutes: review.counts.institutes,
      coordinations: review.counts.resolvedCoordinations, subscriptions: review.counts.resolvedSubscriptions,
      activeSearches: parsed.totalRecords, manualGeographies: review.counts.manualGeographies };
    if (Object.entries(expectedCounts).some(([field, expected]) => counts[field] !== expected) || !mappingCountsMatch(mappings, counts)) {
      throw failure('COMMIT_FAILED', 500);
    }
    const receipt = await recordImportSuccess({ ...request, volunteersEnvironment: context.environment,
      volunteersCounts: counts, volunteersMappings: mappings }, counts.volunteers, correlationId, transaction, counts);
    checkDeadline();
    assertVolunteersImportCommitEnabled();
    return { receipt, counts, mappings, replayed: false };
  });
}
