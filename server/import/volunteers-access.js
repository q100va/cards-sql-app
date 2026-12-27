import { IMPORT_VOLUNTEERS_OPERATION } from '../shared/operations.js';
import { importAccess } from './authorization.js';
import { withPrivateImportTransaction } from './transaction.js';

export const volunteersImportOperations = [IMPORT_VOLUNTEERS_OPERATION, 'ADD_NEW_VOLUNTEER'];
export const volunteersImportAccess = importAccess(volunteersImportOperations, () => process.env.VOLUNTEERS_IMPORT_ENABLED === 'true',
  'ERRORS.VOLUNTEERS_IMPORT.DISABLED', withPrivateImportTransaction);

export function volunteersImportBinding(actor, requestDigest) {
  return { entityType: 'volunteers', actorUserId: actor.id, credentialVersion: actor.credentialVersion, policyVersion: 2, requestDigest };
}
