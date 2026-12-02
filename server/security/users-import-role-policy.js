import { Op } from 'sequelize';
import { RolePermission } from '../models/index.js';
import { reservedAdministrativeOperations } from '../../shared/dist/constants/administration.js';

export async function getImportProtectedRoleIds(roleIds, transaction) {
  if (!roleIds.length) return new Set();
  const grants = await RolePermission.findAll({
    where: { roleId: { [Op.in]: roleIds }, name: { [Op.in]: [...reservedAdministrativeOperations] }, access: true },
    attributes: ['roleId'],
    raw: true,
    transaction,
  });
  return new Set(grants.map(grant => grant.roleId));
}
