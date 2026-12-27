import { IMPORT_SENIORS_OPERATION } from '../shared/operations.js';
import { importAccess } from './authorization.js';
import { withPrivateImportTransaction } from './transaction.js';

export const seniorsImportOperations = [IMPORT_SENIORS_OPERATION, 'ADD_NEW_SENIOR'];
export const seniorsImportAccess = importAccess(seniorsImportOperations, () => process.env.SENIORS_IMPORT_ENABLED === 'true',
  'ERRORS.SENIORS_IMPORT.DISABLED', withPrivateImportTransaction);

export function seniorsImportBinding(actor, requestDigest) {
  return { entityType: 'seniors', actorUserId: actor.id, credentialVersion: actor.credentialVersion, policyVersion: 2, requestDigest };
}
