import { QueryTypes } from 'sequelize';
import { withTransaction } from '../controllers/with-transaction.js';
import sequelize from '../database.js';
import CustomError from '../shared/customError.js';

// This PostgreSQL advisory key is shared by Homes Import and affected catalogue writers.
const catalogueLock = 42044;

export function lockHomesImportWindow(transaction) {
  // The import's bounded lock timeout also covers an in-flight ordinary write or import.
  return sequelize.query('SELECT pg_advisory_xact_lock($key)', { bind: { key: catalogueLock }, transaction });
}

export function withHomesCatalogueWrite(write) {
  return withTransaction(async transaction => {
    // Take the shared lock before business checks so a write cannot use results
    // from before the import and then publish after it. Concurrent ordinary writers can share it.
    const [{ acquired }] = await sequelize.query('SELECT pg_try_advisory_xact_lock_shared($key) AS acquired', {
      bind: { key: catalogueLock }, type: QueryTypes.SELECT, transaction,
    });
    if (!acquired) throw new CustomError('ERRORS.HOMES_IMPORT.MAINTENANCE_ACTIVE', 503);
    return write(transaction);
  });
}
