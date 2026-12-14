import { jest } from '@jest/globals';
import { homesImportCommitResponseSchema, homesImportReceiptResponseSchema }
  from '../../../shared/dist/schemas/homes-import-commit.schema.js';
import { confirmationContext, issueConfirmation, verifyConfirmation } from '../../import/confirmation.js';
import { executeImportTransaction } from '../../import/transaction.js';

const hash = 'a'.repeat(64);
const receipt = {
  id: '71e8a62a-bd1b-4765-839e-c1304bbebc8b', correlationId: '8dcec34f-91f4-46c2-91a3-f53c78157a86',
  entityType: 'homes', actorUserId: 42, policyVersion: 3, recordCount: 2,
  completedAt: '2025-06-01T09:00:00.000Z', outcome: 'committed',
};
const counts = { homes: 2, addresses: 2, homeContacts: 0, outdatedNames: 0, updateDates: 2, newPartners: 0,
  reusedPartners: 0, partnerContacts: 0, coordinations: 0, homeSearchRows: 2, partnerSearchRows: 0, exclusions: 0 };

test('keeps internal receipt metadata out of commit and recovery', () => {
  const result = { receipt, counts, replayed: false };
  expect(homesImportCommitResponseSchema.parse({ data: result }).data).toEqual(result);
  expect(homesImportReceiptResponseSchema.parse({ data: { receipt, counts } }).data).toEqual({ receipt, counts });
  expect(homesImportReceiptResponseSchema.safeParse({
    data: { receipt: { ...receipt, requestDigest: hash, homesEnvironment: hash }, counts },
  }).success).toBe(false);
});

test.each([
  ['host', '127.0.0.2'], ['port', 5433], ['database', 'test_other'],
])('rejects a confirmation when the database %s changes', (field, value) => {
  const deploymentId = process.env.HOMES_IMPORT_DEPLOYMENT_ID;
  const secret = process.env.HOMES_IMPORT_CONFIRMATION_KEY;
  process.env.HOMES_IMPORT_DEPLOYMENT_ID = 'synthetic-test';
  process.env.HOMES_IMPORT_CONFIRMATION_KEY = Buffer.alloc(32, 211).toString('base64url');
  try {
    const config = { host: '127.0.0.1', port: 5432, database: 'test_homes' };
    const binding = { entityType: 'homes', actorUserId: 42, credentialVersion: 0, policyVersion: 3, requestDigest: hash };
    const { token } = issueConfirmation(confirmationContext(config, 'homes'), binding, hash);
    expect(() => verifyConfirmation(confirmationContext({ ...config, [field]: value }, 'homes'), token, binding))
      .toThrow('ERRORS.HOMES_IMPORT.INVALID_CONFIRMATION');
  } finally {
    if (deploymentId === undefined) delete process.env.HOMES_IMPORT_DEPLOYMENT_ID;
    else process.env.HOMES_IMPORT_DEPLOYMENT_ID = deploymentId;
    if (secret === undefined) delete process.env.HOMES_IMPORT_CONFIRMATION_KEY;
    else process.env.HOMES_IMPORT_CONFIRMATION_KEY = secret;
  }
});

test('classifies uncertain acknowledgement only after the transaction callback succeeds', async () => {
  const uncertain = 'ERRORS.HOMES_IMPORT.OUTCOME_UNCERTAIN';
  const transaction = { id: 'synthetic' };
  const storageError = new Error('Storage error');
  const run = async callback => {
    await callback(transaction);
    throw storageError;
  };
  const write = jest.fn().mockResolvedValue(receipt);
  await expect(executeImportTransaction(write, uncertain, run)).rejects.toMatchObject({ status: 503, code: uncertain });
  expect(write).toHaveBeenCalledWith(transaction);
  write.mockRejectedValue(storageError);
  await expect(executeImportTransaction(write, uncertain, run)).rejects.toBe(storageError);
});
