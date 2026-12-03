import { Op } from 'sequelize';
import { RolePermission } from '../models/index.js';
import { reservedAdministrativeOperations } from '../../shared/dist/constants/administration.js';

export async function getUsersImportRoleGrants(roleIds, transaction) {
  const byRole = new Map(roleIds.map(id => [id, []]));
  const grants = await RolePermission.findAll({
    where: { roleId: { [Op.in]: roleIds }, access: true },
    attributes: ['roleId', 'name'],
    raw: true,
    transaction,
  });
  for (const { roleId, name } of grants) byRole.get(roleId).push(name);
  for (const names of byRole.values()) names.sort();
  return byRole;
}

export function isProtectedImportRole(grants) {
  return grants.some(name => reservedAdministrativeOperations.has(name));
}
