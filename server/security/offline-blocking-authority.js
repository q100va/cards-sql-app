import { Op } from 'sequelize';
import { User } from '../models/index.js';
export { getAdministratorRoleId as getBlockingAdministratorRoleId } from './administrator-authority.js';

export function findOtherAvailableAdministrator(targetId, roleId, transaction) {
  return User.findOne({
    where: { id: { [Op.ne]: targetId }, roleId, isRestricted: false, mustChangePassword: false },
    attributes: ['id'], transaction,
  });
}
