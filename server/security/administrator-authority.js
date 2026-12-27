import { col, fn, Op, where } from 'sequelize';
import { ADMINISTRATOR_ROLE_NAME, reservedAdministrativeOperations } from '../../shared/dist/constants/administration.js';
import sequelize from '../database.js';
import { Role, RolePermission, User } from '../models/index.js';
import CustomError from '../shared/customError.js';
import { credentialRole, hasCurrentIdentity, lockCredentialUser } from './credential-state.js';

const identityGrants = ['ADD_NEW_USER', 'EDIT_USER', 'ADD_NEW_ROLE', 'EDIT_ROLE', 'CHANGE_USER_PASSWORD'];

export async function getAdministratorRoleId(transaction) {
  const roles = await Role.findAll({
    where: where(fn('lower', col('name')), ADMINISTRATOR_ROLE_NAME.toLowerCase()),
    attributes: ['id', 'name'], transaction,
  });
  if (roles.length !== 1 || roles[0].name !== ADMINISTRATOR_ROLE_NAME) return null;
  const [{ id }] = roles;
  const grants = await RolePermission.count({
    where: { roleId: id, name: { [Op.in]: identityGrants }, access: true }, transaction,
  });
  return grants === identityGrants.length ? id : null;
}

export function isReservedOperation(code) {
  return reservedAdministrativeOperations.has(code);
}

export function isAdministratorName(name) {
  return name.toLowerCase() === ADMINISTRATOR_ROLE_NAME.toLowerCase();
}

export async function isAdministratorForPermissionSync(roleId, transaction) {
  const administratorRoleId = await getAdministratorRoleId(transaction);
  if (administratorRoleId === null) {
    const role = await Role.findByPk(roleId, { attributes: ['name'], transaction });
    // Preserve identity grants for Administrator candidates until their configuration is repaired.
    if (role && isAdministratorName(role.name)) throw new CustomError('ERRORS.FORBIDDEN', 403);
  }
  return roleId === administratorRoleId;
}

export async function assertAdministration(actor, session, operations, transaction) {
  if (!hasCurrentIdentity(actor) || actor.isRestricted || actor.credentialVersion !== session.credentialVersion) {
    throw new CustomError('ERRORS.UNAUTHORIZED', 401);
  }
  if (actor.mustChangePassword) throw new CustomError('ERRORS.PASSWORD_CHANGE_REQUIRED', 403);
  const administratorRoleId = await getAdministratorRoleId(transaction);
  if (actor.roleId !== administratorRoleId) throw new CustomError('ERRORS.FORBIDDEN', 403);
  await assertAdministrativeGrants(administratorRoleId, operations, transaction);
  return administratorRoleId;
}

export async function assertAdministrativeGrants(roleId, operations, transaction) {
  const grants = await RolePermission.count({
    where: { roleId, name: { [Op.in]: operations }, access: true }, transaction,
  });
  if (grants !== operations.length) throw new CustomError('ERRORS.FORBIDDEN', 403);
}

export function lockAdministrationGrants(transaction, write = false) {
  // Role writers fence even name-only changes. Credential writers acquire user
  // row locks first, as in password reset. Offline operations use NOWAIT.
  const mode = write ? 'SHARE ROW EXCLUSIVE' : 'SHARE';
  return sequelize.query(`LOCK TABLE roles, "role-permissions" IN ${mode} MODE`, { transaction });
}

export async function lockAdministration(session, operations, transaction,
  { targetId = session.id, roleWrite = false, freezeUsers = false, beforeLocks } = {}) {
  await sequelize.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED', { transaction });
  await beforeLocks?.();
  // Volunteer import must fence user mutations before their dependency checks.
  // EXCLUSIVE conflicts with SELECT FOR UPDATE and still permits ordinary reads.
  if (freezeUsers) await sequelize.query('LOCK TABLE users IN EXCLUSIVE MODE', { transaction });
  const users = new Map();
  for (const id of [...new Set([session.id, targetId])].sort((a, b) => a - b)) {
    users.set(id, await lockCredentialUser(id, transaction, { include: [credentialRole()] }));
  }
  await lockAdministrationGrants(transaction, roleWrite);
  const administratorRoleId = await assertAdministration(users.get(session.id), session, operations, transaction);
  return { administratorRoleId, target: users.get(targetId) };
}

export function assertMutableUser(target, administratorRoleId, selfId) {
  if (!target) throw new CustomError('ERRORS.DATA_NOT_FOUND', 404);
  if (target.roleId === administratorRoleId && target.id !== selfId) throw new CustomError('ERRORS.FORBIDDEN', 403);
}

export async function checkPreviewAdministrator(session, operations, transaction) {
  const actor = await User.findByPk(session.id, { include: [credentialRole()], transaction });
  return assertAdministration(actor, session, operations, transaction);
}
