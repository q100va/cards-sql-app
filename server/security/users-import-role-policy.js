import { Op } from 'sequelize';
import { RolePermission } from '../models/index.js';
import { RESET_PASSWORD_OPERATION } from './password-reset-authority.js';

// EDIT_ROLE can grant reset authority. Check effective individual grants.
const protectedOperations = [RESET_PASSWORD_OPERATION, 'EDIT_ROLE'];

export async function getImportProtectedRoleIds(roleIds, transaction) {
  if (!roleIds.length) return new Set();
  const grants = await RolePermission.findAll({
    where: { roleId: { [Op.in]: roleIds }, name: { [Op.in]: protectedOperations }, access: true },
    attributes: ['roleId'],
    raw: true,
    transaction,
  });
  return new Set(grants.map(grant => grant.roleId));
}
