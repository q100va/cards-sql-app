import { RefreshToken, Role, User } from '../models/index.js';

export function isCredentialVersion(version) {
  return Number.isInteger(version) && version >= 0 && version <= 2147483647;
}

export function lockCredentialUser(id, transaction, options = {}) {
  return User.findByPk(id, {
    ...options,
    transaction,
    lock: { level: transaction.LOCK.UPDATE, of: User },
  });
}

export function credentialRole() {
  return { model: Role, attributes: ['id', 'name'] };
}

export function hasCurrentIdentity(user) {
  return Number.isInteger(user?.id) && user.id > 0 &&
    typeof user.userName === 'string' && user.userName.trim() !== '' &&
    Number.isInteger(user.roleId) && user.roleId > 0 &&
    typeof user.role?.name === 'string' && user.role.name.trim() !== '';
}

// The caller holds the user row lock before touching any refresh rows.
export async function invalidateCredentials(user, transaction, changes = {}) {
  await user.update({ ...changes, credentialVersion: user.credentialVersion + 1 }, { transaction });
  await RefreshToken.destroy({ where: { userId: user.id }, transaction });
}
