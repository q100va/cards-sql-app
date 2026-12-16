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

const maximumTransactionMs = 45_000;

export async function executeBoundedImportTransaction(errors, write) {
  const failure = (code, status) => new CustomError(`${errors}.${code}`, status);
  let timer;
  let timedOut = false;
  try {
    return await executeImportTransaction(async transaction => {
      const end = performance.now() + maximumTransactionMs;
      const checkDeadline = () => {
        if (timedOut || performance.now() >= end) throw failure('TIMED_OUT', 503);
      };
      // PostgreSQL 16 has no transaction_timeout. Cancel this transaction's
      // connection on expiry, including a blocked commit acknowledgement.
      timer = setTimeout(() => {
        timedOut = true;
        if (transaction.connection.uuid === transaction.id) transaction.connection.connection.stream.destroy();
      }, maximumTransactionMs).unref();
      await sequelize.query("SET LOCAL lock_timeout = '4s'", { transaction });
      await sequelize.query("SET LOCAL statement_timeout = '8s'", { transaction });
      await sequelize.query("SET LOCAL idle_in_transaction_session_timeout = '15s'", { transaction });
      await sequelize.query('SET LOCAL synchronous_commit = on', { transaction });
      return write(transaction, checkDeadline);
    }, `${errors}.OUTCOME_UNCERTAIN`, withPrivateImportTransaction);
  } catch (error) {
    if (error.code === `${errors}.OUTCOME_UNCERTAIN`) throw error;
    const code = error.original?.code ?? error.parent?.code;
    if (code === '55P03' || code === '40P01') throw failure('BUSY', 409);
    if (timedOut || code === '57014' || code === '25P03') throw failure('TIMED_OUT', 503);
    throw error;
  } finally {
    clearTimeout(timer);
  }
}
