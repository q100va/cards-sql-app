import { RolePermission } from '../models/index.js';

export const RESET_PASSWORD_OPERATION = 'CHANGE_USER_PASSWORD';

export function hasResetAuthority(roleId, transaction) {
  return RolePermission.count({
    where: { roleId, name: RESET_PASSWORD_OPERATION, access: true },
    transaction,
  });
}
