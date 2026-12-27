import { QueryTypes } from 'sequelize';
import { withTransaction } from '../controllers/with-transaction.js';
import sequelize from '../database.js';
import { lockAdministration } from '../security/administrator-authority.js';
import CustomError from '../shared/customError.js';

// A single transaction-scoped gate coordinates catalogue imports across API instances.
const catalogueLock = 42044;

export function lockCatalogueImportAuthority(actor, operations, transaction, options) {
  return lockAdministration(actor, operations, transaction, {
    ...options,
    // Acquire the gate before taking any user, authority or catalogue table locks.
    beforeLocks: () => sequelize.query('SELECT pg_advisory_xact_lock($key)', { bind: { key: catalogueLock }, transaction }),
  });
}

export function withCatalogueWrite(write) {
  return withTransaction(async transaction => {
    // Take the shared lock before business checks so a write cannot use results
    // from before the import and then publish after it. Concurrent ordinary writers can share it.
    const [{ acquired }] = await sequelize.query('SELECT pg_try_advisory_xact_lock_shared($key) AS acquired', {
      bind: { key: catalogueLock }, type: QueryTypes.SELECT, transaction,
    });
    if (!acquired) throw new CustomError('ERRORS.CATALOGUE_IMPORT.BUSY', 503);
    return write(transaction);
  });
}
