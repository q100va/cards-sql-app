import { readFile } from 'node:fs/promises';

export function readUserCredentialStateMigration() {
  return readFile(new URL('./009a2-user-credential-state.sql', import.meta.url), 'utf8');
}

export async function syncUsersWithCredentialState(sequelize, User, syncOptions) {
  const sql = await readUserCredentialStateMigration();
  await sequelize.transaction(async (transaction) => {
    await sequelize.query("SET LOCAL lock_timeout = '5s'", { transaction });
    await sequelize.query('SELECT pg_advisory_xact_lock(94201)', { transaction });
    const [[{ exists }]] = await sequelize.query("SELECT to_regclass('users') IS NOT NULL AS exists", { transaction });
    if (exists) {
      await sequelize.query("SET LOCAL cards.verify_credential_state = 'on'", { transaction });
      await sequelize.query(sql, { transaction });
    }
    await User.sync({ ...syncOptions, transaction });
    if (!exists) {
      await sequelize.query(sql, { transaction });
    }
  });
}
