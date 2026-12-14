import sequelize from '../database.js';
import { withTransaction } from '../controllers/with-transaction.js';
import requireAuth from '../middlewares/check-auth.js';
import { requireAll } from '../middlewares/require-permission.js';
import { checkPreviewAdministrator, lockAdministration } from '../security/administrator-authority.js';
import CustomError from '../shared/customError.js';

export function importAccess(operations, isEnabled, disabledCode = 'ERRORS.USERS_IMPORT.DISABLED', runRead = withTransaction) {
  return {
    authenticate: [requireAuth, requireAll(...operations)],
    assertEnabled() {
      if (!isEnabled()) throw new CustomError(disabledCode, 403);
    },
    read(session, read) {
      return runRead(async transaction => {
        await sequelize.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY', { transaction });
        await sequelize.query("SET LOCAL statement_timeout = '5s'", { transaction });
        const administratorRoleId = await checkPreviewAdministrator(session, operations, transaction);
        return read(administratorRoleId, transaction);
      });
    },
    async lock(session, transaction) {
      await sequelize.query("SET LOCAL lock_timeout = '5s'", { transaction });
      return lockAdministration(session, operations, transaction);
    },
  };
}
