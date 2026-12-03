import { randomUUID } from 'node:crypto';
import { hostname, userInfo } from 'node:os';
import { BootstrapError, readHiddenFields } from './bootstrap-password.mjs';
import {
  createMaintenanceTarget, createOfflinePrompt, isMaintenanceLockConflict, readOfflineTarget,
  requireOfflineTerminal, verifyDirectDatabaseUrl,
} from './offline-operator.mjs';

const unsafeTerminalText = /[\p{Cc}\p{Cf}\p{Cs}]/u;
const attributes = [
  'id', 'userName', 'roleId', 'password', 'credentialVersion', 'mustChangePassword',
  'isRestricted', 'causeOfRestriction', 'dateOfRestriction',
];
let sequelize;
let readyToCommit = false;
let committed = false;
const correlationId = randomUUID();

async function main() {
  requireOfflineTerminal('Blocking');
  verifyDirectDatabaseUrl(process.env.DATABASE_URL?.trim() ?? '');
  ({ default: sequelize } = await import('../database.js'));
  const maintenance = createMaintenanceTarget(sequelize);
  sequelize.addHook('afterConnect', connection =>
    connection.query("SET lock_timeout = '5s'; SET statement_timeout = '30s'"));
  const { AuditLog, User } = await import('../models/index.js');
  const { userBlockingSchema } = await import('../../shared/dist/schemas/user.schema.js');
  const { credentialRole, hasCurrentIdentity, invalidateCredentials, lockCredentialUser } =
    await import('../security/credential-state.js');
  const { getBlockingAdministratorRoleId, findOtherAvailableAdministrator } =
    await import('../security/offline-blocking-authority.js');
  const operator = { osUser: userInfo().username, host: hostname() };
  let prompt = createOfflinePrompt();

  try {
    const connected = await maintenance.confirm(prompt);
    await prompt.confirm('Verify PostgreSQL identity. Retype the connected PostgreSQL address: ', connected.address);
    const { id, name } = await readOfflineTarget(prompt);
    if (unsafeTerminalText.test(name)) throw new BootstrapError('Target identity does not match.');

    async function validateTarget(user, transaction) {
      if (!hasCurrentIdentity(user) || user.userName !== name) {
        throw new BootstrapError('Target identity does not match.');
      }
      const administratorRoleId = await getBlockingAdministratorRoleId(transaction);
      if (administratorRoleId === null) {
        throw new BootstrapError('Administrator identity could not be verified.');
      }
      if (user.roleId !== administratorRoleId) {
        throw new BootstrapError('Target is not a verified Administrator.');
      }
      if (user.isRestricted) throw new BootstrapError('Target account is already restricted.');
      if (!await findOtherAvailableAdministrator(id, administratorRoleId, transaction)) {
        throw new BootstrapError('No other eligible administrator is available.');
      }
    }

    const options = { attributes, include: [credentialRole()] };
    const snapshot = await User.findByPk(id, options);
    await validateTarget(snapshot);
    prompt.close();
    prompt = null;
    const [reason] = await readHiddenFields(['Restriction reason (hidden): '], process.stdin, process.stdout, { strictLimit: 500 });
    const result = userBlockingSchema.safeParse({ id, causeOfRestriction: reason });
    if (!result.success || reason.length > 500 || unsafeTerminalText.test(reason)) {
      throw new BootstrapError('Enter a valid restriction reason of 5–500 characters without control characters.');
    }

    prompt = createOfflinePrompt();
    process.stdout.write(`Account ${id} (${snapshot.userName}), restricted: no. Audit reference: ${correlationId}\n`);
    await prompt.confirm('Verify another administrator can sign in. Type ALTERNATE ADMIN VERIFIED: ', 'ALTERNATE ADMIN VERIFIED');
    await prompt.confirm('Type BLOCK PRIVILEGED ACCOUNT to proceed: ', 'BLOCK PRIVILEGED ACCOUNT');
    prompt.signal.throwIfAborted();

    await maintenance.withFence(connected, async (live, transaction) => {
      const target = await lockCredentialUser(id, transaction, options);
      if (!target || attributes.some(key => target[key]?.valueOf() !== snapshot[key]?.valueOf())) {
        throw new BootstrapError('Target changed while awaiting confirmation. Verify the account and start again.');
      }
      await validateTarget(target, transaction);
      const [[clock]] = await sequelize.query('SELECT clock_timestamp() AS now', { transaction });
      prompt.signal.throwIfAborted();
      await invalidateCredentials(target, transaction, {
        isRestricted: true,
        causeOfRestriction: result.data.causeOfRestriction,
        dateOfRestriction: clock.now,
      });
      await AuditLog.create({
        action: 'auth', model: 'session', entityId: String(id), actorUserId: null, correlationId,
        diff: {
          event: 'privileged_account_blocked',
          details: { outcome: 'success', targetUserId: id, operator: { ...operator, databaseUser: live.databaseUser } },
        },
      }, { transaction });
      prompt.signal.throwIfAborted();
      readyToCommit = true;
    });
    committed = true;
    process.stdout.write(`Blocking committed (audit reference ${correlationId}).\n`);
  } catch (error) {
    if (!readyToCommit && prompt?.signal.aborted) throw new BootstrapError('Cancelled.');
    if (!readyToCommit && isMaintenanceLockConflict(error)) {
      throw new BootstrapError('Database is not quiescent. A blocking table is in use.');
    }
    throw error;
  } finally {
    prompt?.close();
  }
}

try {
  try {
    await import('dotenv/config');
    await main();
  } finally {
    // A hidden-input rejection may leave the paused terminal handle referenced.
    process.stdin.unref?.();
    await sequelize?.close();
  }
} catch (error) {
  const message = committed
    ? `Blocking committed (audit reference ${correlationId}). Verify the account state and audit event before retrying.`
    : readyToCommit
      ? `Blocking outcome is uncertain (audit reference ${correlationId}). Verify the account state and audit event before retrying.`
      : error instanceof BootstrapError ? error.message
        : 'Unexpected blocking failure. Verify the database and deployment configuration.';
  console.error(message);
  process.exitCode = 1;
}
