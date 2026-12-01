import { RolePermission } from '../models/index.js';

export const RESET_PASSWORD_OPERATION = 'CHANGE_USER_PASSWORD';

const resetAuthorityWhere = {
  name: RESET_PASSWORD_OPERATION,
  access: true,
};

export function hasResetAuthority(roleId, transaction) {
  return RolePermission.count({
    where: { roleId, ...resetAuthorityWhere },
    transaction,
  });
}

export async function getResetProtectedRoleIds(transaction) {
  const permissions = await RolePermission.findAll({
    attributes: ['roleId'],
    where: { ...resetAuthorityWhere },
    raw: true,
    transaction,
  });

  return new Set(permissions.map((p) => p.roleId));
}
