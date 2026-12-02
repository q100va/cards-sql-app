import { col, fn, Op, where } from 'sequelize';
import { Role, RolePermission, User } from '../models/index.js';
import { RESET_PASSWORD_OPERATION } from './password-reset-authority.js';

// The bootstrap name alone is mutable. Require a unique canonical role and
// the effective grants for administering users, roles, and credentials.
const requiredGrants = ['ADD_NEW_USER', 'EDIT_USER', 'ADD_NEW_ROLE', 'EDIT_ROLE', RESET_PASSWORD_OPERATION];

export async function getBlockingAdministratorRoleId(transaction) {
  const roles = await Role.findAll({
    where: where(fn('lower', col('name')), 'administrator'),
    attributes: ['id', 'name'], transaction,
  });
  if (roles.length !== 1 || roles[0].name !== 'Administrator') return null;
  const [{ id }] = roles;
  const grants = await RolePermission.count({
    where: { roleId: id, name: { [Op.in]: requiredGrants }, access: true }, transaction,
  });
  return grants === requiredGrants.length ? id : null;
}

export function findOtherAvailableAdministrator(targetId, roleId, transaction) {
  return User.findOne({
    where: { id: { [Op.ne]: targetId }, roleId, isRestricted: false, mustChangePassword: false },
    attributes: ['id'], transaction,
  });
}
