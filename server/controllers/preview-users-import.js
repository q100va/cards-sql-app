import { Op, QueryTypes } from 'sequelize';
import { USERS_IMPORT_PREVIEW_ISSUE as issue } from '../../shared/dist/schemas/users-import.schema.js';
import sequelize from '../database.js';
import { Role } from '../models/index.js';
import { getImportProtectedRoleIds } from '../security/users-import-role-policy.js';
import { withTransaction } from './with-transaction.js';
import { checkPreviewAdministrator } from '../security/administrator-authority.js';

// Lower the typed column value so the batch uses the same collation as the
// lower("userName") index, including a column collation other than the default.
const usernameConflicts = `
  WITH usernames AS (
    SELECT position, lower((jsonb_populate_record(NULL::users,
      jsonb_build_object('userName', value)))."userName") AS normalized
    FROM jsonb_array_elements_text($usernames::jsonb) WITH ORDINALITY AS source(value, position)
  )
  SELECT position::integer AS row,
    count(*) OVER (PARTITION BY normalized) > 1 AS equivalent,
    EXISTS (SELECT 1 FROM users WHERE lower("userName") = usernames.normalized) AS existing
  FROM usernames
  ORDER BY position
`;

export function previewUsersImport({ summary, mappedUsers }, actor) {
  if (!mappedUsers) return {
    ...summary, databaseValidation: 'not_checked', databaseErrors: [], roleSummary: [],
    eligibleForConfirmation: false,
  };

  return withTransaction(async transaction => {
    await sequelize.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY', { transaction });
    await sequelize.query("SET LOCAL statement_timeout = '5s'", { transaction });
    await checkPreviewAdministrator(actor, ['IMPORT_USERS', 'ADD_NEW_USER'], transaction);
    const counts = new Map();
    for (const { roleName } of mappedUsers) counts.set(roleName, (counts.get(roleName) ?? 0) + 1);
    const roles = await Role.findAll({
      where: { name: { [Op.in]: [...counts.keys()] } }, attributes: ['id', 'name'], raw: true, transaction,
    });
    const roleIds = new Map(roles.map(role => [role.name, role.id]));
    const protectedIds = await getImportProtectedRoleIds(roles.map(role => role.id), transaction);
    const roleSummary = Array.from(counts, ([roleName, records]) => {
      const roleId = roleIds.get(roleName);
      const status = roleId === undefined ? 'missing' : protectedIds.has(roleId) ? 'protected' : 'allowed';
      return { roleName, records, status };
    });
    const roleStatus = new Map(roleSummary.map(role => [role.roleName, role.status]));
    const databaseErrors = [];
    const addError = (row, field, code) => databaseErrors.push({ row, field, code, severity: 'error' });
    mappedUsers.forEach(({ roleName }, index) => {
      const status = roleStatus.get(roleName);
      if (status === 'missing') addError(index + 1, 'role', issue.missingRole);
      if (status === 'protected') addError(index + 1, 'role', issue.protectedRole);
    });

    const conflicts = await sequelize.query(usernameConflicts, {
      bind: { usernames: JSON.stringify(mappedUsers.map(user => user.userName)) },
      type: QueryTypes.SELECT,
      transaction,
    });
    for (const { row, existing, equivalent } of conflicts) {
      if (existing) addError(row, 'userName', issue.existingUsername);
      if (equivalent) addError(row, 'userName', issue.equivalentUsername);
    }

    const eligibleForConfirmation = databaseErrors.length === 0;
    return {
      ...summary, databaseValidation: eligibleForConfirmation ? 'passed' : 'failed',
      databaseErrors, roleSummary, eligibleForConfirmation,
    };
  });
}
