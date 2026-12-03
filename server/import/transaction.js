import { withTransaction } from '../controllers/with-transaction.js';
import CustomError from '../shared/customError.js';

export async function executeImportTransaction(write) {
  let readyToCommit = false;
  try {
    return await withTransaction(async transaction => {
      const result = await write(transaction);
      readyToCommit = true;
      return result;
    });
  } catch (error) {
    if (readyToCommit) throw new CustomError('ERRORS.USERS_IMPORT.OUTCOME_UNCERTAIN', 503);
    throw error;
  }
}
