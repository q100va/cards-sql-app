import { IMPORT_HOMES_OPERATION } from '../shared/operations.js';
import { importAccess } from './authorization.js';
import { withPrivateImportTransaction } from './transaction.js';

export const homesImportOperations = [IMPORT_HOMES_OPERATION, 'ADD_NEW_HOME', 'ADD_NEW_PARTNER', 'EDIT_PARTNER'];
export const homesImportAccess = importAccess(homesImportOperations, () => process.env.HOMES_IMPORT_ENABLED === 'true',
  'ERRORS.HOMES_IMPORT.DISABLED', withPrivateImportTransaction);

export function homesImportBinding(actor, requestDigest) {
  return { entityType: 'homes', actorUserId: actor.id, credentialVersion: actor.credentialVersion, policyVersion: 6, requestDigest };
}
