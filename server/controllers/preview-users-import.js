import { Op, QueryTypes } from 'sequelize';
import { USERS_IMPORT_PREVIEW_ISSUE as issue } from '../../shared/dist/schemas/users-import.schema.js';
import sequelize from '../database.js';
import { Role } from '../models/index.js';
import { getUsersImportRoleGrants, isProtectedImportRole } from '../security/users-import-role-policy.js';
import { confirmationContext, digest, issueConfirmation } from '../import/confirmation.js';
import { usersImportAccess } from '../import/users-access.js';

// Lower the typed column value so the batch uses the same collation as the
// lower("userName") index, including a column collation other than the default.
const usernameConflicts = `
  WITH usernames AS (
    SELECT position, lower((jsonb_populate_record(NULL::users,
      jsonb_build_object('userName', value)))."userName") AS normalized
    FROM jsonb_array_elements_text($usernames::jsonb) WITH ORDINALITY AS source(value, position)
  )
  SELECT position::integer AS row,
    row_number() OVER (ORDER BY normalized, normalized COLLATE "C", position)::integer AS write_order,
    count(*) OVER (PARTITION BY normalized) > 1 AS equivalent,
    EXISTS (SELECT 1 FROM users WHERE lower("userName") = usernames.normalized) AS existing
  FROM usernames
  ORDER BY position
`;

export function previewUsersImport({ summary, mappedUsers }, actor, binding) {
  if (!mappedUsers) return {
    ...summary, databaseValidation: 'not_checked', databaseErrors: [], roleSummary: [],
    eligibleForConfirmation: false,
  };

  return usersImportAccess.read(actor, async (administratorRoleId, transaction) => {
    usersImportAccess.assertEnabled();
    const { databaseErrors, roleSummary, reviewedState } = await checkUsersImportDatabase(mappedUsers, administratorRoleId, transaction);
    usersImportAccess.assertEnabled();
    const eligibleForConfirmation = databaseErrors.length === 0;
    const confirmation = eligibleForConfirmation && issueConfirmation(confirmationContext(sequelize.config), binding, reviewedState);
    return {
      ...summary, databaseValidation: eligibleForConfirmation ? 'passed' : 'failed',
      databaseErrors, roleSummary, eligibleForConfirmation, ...(confirmation && { confirmation }),
    };
  });
}

export async function checkUsersImportDatabase(mappedUsers, administratorRoleId, transaction) {
    const counts = new Map();
    for (const { roleName } of mappedUsers) counts.set(roleName, (counts.get(roleName) ?? 0) + 1);
    const roles = await Role.findAll({
      where: { name: { [Op.in]: [...counts.keys()] } }, attributes: ['id', 'name'], raw: true, transaction,
    });
    const roleIds = new Map(roles.map(role => [role.name, role.id]));
    const roleGrants = await getUsersImportRoleGrants([administratorRoleId, ...roles.map(role => role.id)], transaction);
    const roleSummary = Array.from(counts, ([roleName, records]) => {
      const roleId = roleIds.get(roleName);
      const status = roleId === undefined ? 'missing' : isProtectedImportRole(roleGrants.get(roleId)) ? 'protected' : 'allowed';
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

    const reviewedState = digest(JSON.stringify([
      administratorRoleId, roleGrants.get(administratorRoleId),
      roles.sort((a, b) => a.id - b.id).map(({ id, name }) => [id, name, roleGrants.get(id)]),
    ]));
    return { databaseErrors, roleSummary, reviewedState, roleIds, conflicts };
}
