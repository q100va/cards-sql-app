import { withTransaction } from '../controllers/with-transaction.js';
import sequelize from '../database.js';
import CustomError from '../shared/customError.js';

// Sequelize 6 prints unfiltered exception messages when COMMIT or ROLLBACK
// fails. Use its query interface directly for private imports and discard an
// unacknowledged connection without printing the error.
export async function withPrivateImportTransaction(write) {
  const transaction = await sequelize.transaction({ logging: false });
  const queries = sequelize.getQueryInterface();
  async function finish(command) {
    try {
      await queries[command](transaction, transaction.options);
      transaction.cleanup();
    } catch (error) {
      await transaction.forceCleanup();
      throw error;
    }
  }
  let result;
  try {
    result = await write(transaction);
  } catch (error) {
    await finish('rollbackTransaction').catch(() => {});
    throw error;
  }
  await finish('commitTransaction');
  return result;
}

export async function executeImportTransaction(write, uncertainCode = 'ERRORS.USERS_IMPORT.OUTCOME_UNCERTAIN', run = withTransaction) {
  let readyToCommit = false;
  try {
    return await run(async transaction => {
      const result = await write(transaction);
      readyToCommit = true;
      return result;
    });
  } catch (error) {
    if (readyToCommit) throw new CustomError(uncertainCode, 503);
    throw error;
  }
}
