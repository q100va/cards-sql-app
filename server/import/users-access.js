import { IMPORT_USERS_OPERATION } from '../shared/operations.js';
import { importAccess } from './authorization.js';

export const usersImportAccess = importAccess(
  [IMPORT_USERS_OPERATION, 'ADD_NEW_USER'],
  () => process.env.USERS_IMPORT_ENABLED === 'true',
);

export function usersImportBinding(actor, requestDigest) {
  return { entityType: 'users', actorUserId: actor.id, credentialVersion: actor.credentialVersion,
    policyVersion: 1, requestDigest };
}
