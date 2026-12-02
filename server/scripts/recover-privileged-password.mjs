import { randomUUID } from 'node:crypto';
import { hostname, userInfo } from 'node:os';
import { BootstrapError } from './bootstrap-password.mjs';
import {
  createMaintenanceTarget, createOfflinePrompt, isMaintenanceLockConflict, readOfflineTarget,
  requireOfflineTerminal, verifyDirectDatabaseUrl,
} from './offline-operator.mjs';

let sequelize;
let committed = false;
let disclosed = false;

async function main() {
  requireOfflineTerminal('Recovery');
  if (!process.env.PASSWORD_PEPPER?.trim()) throw new BootstrapError('PASSWORD_PEPPER is not configured.');

  verifyDirectDatabaseUrl(process.env.DATABASE_URL?.trim() ?? '');
  ({ default: sequelize } = await import('../database.js'));
  const maintenance = createMaintenanceTarget(sequelize);
  const { AuditLog, User } = await import('../models/index.js');
  const { credentialRole, hasCurrentIdentity, invalidateCredentials, lockCredentialUser } =
    await import('../security/credential-state.js');
  const { hasResetAuthority } = await import('../security/password-reset-authority.js');
  const { generateTemporaryPassword } = await import('../security/temporary-password.js');
  const { hashPassword } = await import('../security/passwords.mjs');
  const operator = { osUser: userInfo().username, host: hostname() };
  const correlationId = randomUUID();

  const prompt = createOfflinePrompt();

  try {
    const connected = await maintenance.confirm(prompt);
    const { id, name } = await readOfflineTarget(prompt);
    async function validateTarget(user, transaction) {
      if (!hasCurrentIdentity(user) || user.userName !== name) {
        throw new BootstrapError('Target identity does not match.');
      }
      if (!await hasResetAuthority(user.roleId, transaction)) {
        throw new BootstrapError('Target does not have effective password-reset authority.');
      }
    }
    const attributes = ['id', 'userName', 'roleId', 'isRestricted', 'password', 'credentialVersion'];
    const snapshot = await User.findByPk(id, { attributes, include: [credentialRole()] });
    await validateTarget(snapshot);
    await prompt.confirm('Type RECOVER PRIVILEGED PASSWORD to proceed: ', 'RECOVER PRIVILEGED PASSWORD');
    const temporaryPassword = generateTemporaryPassword();
    const password = await hashPassword(temporaryPassword);
    prompt.signal.throwIfAborted();

    await maintenance.withFence(connected, async (live, transaction) => {
      const target = await lockCredentialUser(id, transaction, { attributes, include: [credentialRole()] });
      await validateTarget(target, transaction);
      if (target.password !== snapshot.password || target.credentialVersion !== snapshot.credentialVersion ||
          target.roleId !== snapshot.roleId || target.isRestricted !== snapshot.isRestricted) {
        throw new BootstrapError('Target changed while awaiting confirmation. Verify the account and start again.');
      }
      prompt.signal.throwIfAborted();
      await invalidateCredentials(target, transaction, { password, mustChangePassword: true });
      await AuditLog.create({
        action: 'auth', model: 'session', entityId: String(id), actorUserId: null, correlationId,
        diff: {
          event: 'privileged_password_recovery',
          details: { outcome: 'success', targetUserId: id, operator: { ...operator, databaseUser: live.databaseUser } },
        },
      }, { transaction });
      prompt.signal.throwIfAborted();
    });
    committed = true;
    process.stdout.write(`Recovery committed (audit reference ${correlationId}).\n`);
    await prompt.confirm('Use a private, unrecorded terminal. Type REVEAL TEMPORARY PASSWORD: ', 'REVEAL TEMPORARY PASSWORD');
    await new Promise((resolve, reject) => process.stdout.write(`Temporary password: ${temporaryPassword}\n`,
      error => error ? reject(error) : resolve()));
    disclosed = true;
  } catch (error) {
    if (!committed && prompt.signal.aborted) throw new BootstrapError('Cancelled.');
    if (!committed && isMaintenanceLockConflict(error)) {
      throw new BootstrapError('Database is not quiescent. A recovery table is in use.');
    }
    throw error;
  } finally {
    prompt.close();
  }
}

try {
  try {
    await import('dotenv/config');
    await main();
  } finally {
    await sequelize?.close();
  }
} catch (error) {
  const message = committed && !disclosed
    ? 'Recovery committed without confirmed disclosure. Deliberately repeat recovery to invalidate the previous temporary password.'
    : error instanceof BootstrapError ? error.message
      : 'Unexpected recovery failure. Check database and deployment configuration without printing credential diagnostics.';
  console.error(message);
  process.exitCode = 1;
}
