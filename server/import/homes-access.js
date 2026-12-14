import { IMPORT_HOMES_OPERATION } from '../shared/operations.js';
import { importAccess } from './authorization.js';
import { withPrivateImportTransaction } from './transaction.js';
import CustomError from '../shared/customError.js';

export const homesImportOperations = [IMPORT_HOMES_OPERATION, 'ADD_NEW_HOME', 'ADD_NEW_PARTNER', 'EDIT_PARTNER'];
export const homesImportAccess = importAccess(homesImportOperations, () => process.env.HOMES_IMPORT_ENABLED === 'true',
  'ERRORS.HOMES_IMPORT.DISABLED', withPrivateImportTransaction);

export function assertHomesImportMaintenance() {
  if (process.env.HOMES_IMPORT_MAINTENANCE !== 'true') throw new CustomError('ERRORS.HOMES_IMPORT.MAINTENANCE_REQUIRED', 403);
}

const readsUsingPost = new Set(['/get-homes', '/check-partner-data', '/get-partners', '/check-senior-data', '/get-seniors', '/compare-seniors-lists']);

export function guardHomesMaintenance(req, _res, next) {
  const path = req.path.toLowerCase().replace(/\/$/, '');
  if (process.env.HOMES_IMPORT_MAINTENANCE === 'true' && !['GET', 'HEAD', 'OPTIONS'].includes(req.method) &&
      !(req.method === 'POST' && readsUsingPost.has(path))) {
    return next(new CustomError('ERRORS.HOMES_IMPORT.MAINTENANCE_ACTIVE', 503));
  }
  return next();
}

export function homesImportBinding(actor, requestDigest) {
  return { entityType: 'homes', actorUserId: actor.id, credentialVersion: actor.credentialVersion, policyVersion: 3, requestDigest };
}
