import { randomUUID } from 'node:crypto';
import { isIP } from 'node:net';
import { hostname, userInfo } from 'node:os';
import { createInterface } from 'node:readline/promises';
import { BootstrapError } from './bootstrap-password.mjs';

let sequelize;
let committed = false;
let disclosed = false;

async function main() {
  if (process.env.NODE_ENV !== 'production') throw new BootstrapError('NODE_ENV must be production.');
  if (process.argv.length !== 2) throw new BootstrapError('Recovery accepts no command-line arguments.');
  if (!process.stdin.isTTY || !process.stdout.isTTY || !process.stdin.setRawMode) {
    throw new BootstrapError('An interactive terminal is required.');
  }
  if (!process.env.PASSWORD_PEPPER?.trim()) throw new BootstrapError('PASSWORD_PEPPER is not configured.');

  const connection = process.env.DATABASE_URL?.trim() ?? '';
  try {
    const url = new URL(connection);
    if (!['postgres:', 'postgresql:'].includes(url.protocol) || !url.hostname ||
        url.pathname.length <= 1 || url.searchParams.has('host') ||
        url.searchParams.has('port') || url.searchParams.has('database')) throw new Error();
  } catch {
    throw new BootstrapError('DATABASE_URL must identify a direct PostgreSQL host, port and database.');
  }
  ({ default: sequelize } = await import('../database.js'));
  const { host, port, database } = sequelize.config;
  if (!host || !database || [host, database].some(value => /[\p{Cc}\p{Cf}\s]/u.test(value)) ||
      !/^\d+$/.test(port) || Number(port) < 1 || Number(port) > 65535) {
    throw new BootstrapError('DATABASE_URL must identify a direct PostgreSQL host, port and database.');
  }
  const endpoint = `${host.includes(':') ? '[' + host + ']' : host}:${port}/${database}`;
  const { QueryTypes, Transaction } = await import('sequelize');
  const { AuditLog, User } = await import('../models/index.js');
  const { credentialRole, hasCurrentIdentity, invalidateCredentials, lockCredentialUser } =
    await import('../security/credential-state.js');
  const { hasResetAuthority } = await import('../security/password-reset-authority.js');
  const { generateTemporaryPassword } = await import('../security/temporary-password.js');
  const { hashPassword } = await import('../security/passwords.mjs');
  const operator = { osUser: userInfo().username, host: hostname() };
  const correlationId = randomUUID();

  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const cancellation = new AbortController();
  rl.on('SIGINT', () => cancellation.abort());
  rl.on('close', () => cancellation.abort());
  process.stdout.on('error', () => cancellation.abort());
  const ask = question => rl.question(question, { signal: cancellation.signal });
  const requireConfirmation = async (question, value) => {
    if (await ask(question) !== value) throw new BootstrapError('Cancelled.');
  };

  async function checkDatabase(transaction) {
    await sequelize.query('SELECT pg_stat_clear_snapshot()', { transaction });
    const [identity] = await sequelize.query(`
      SELECT current_database() AS database, host(inet_server_addr()) AS address,
        inet_server_port() AS port, session_user AS "databaseUser",
        EXISTS (
          SELECT 1 FROM pg_stat_activity
          WHERE datname = current_database() AND pid <> pg_backend_pid()
            AND backend_type IS DISTINCT FROM 'autovacuum worker'
        ) AS busy
    `, { transaction, type: QueryTypes.SELECT });
    if (identity.database !== database || Number(identity.port) !== Number(port) ||
        !identity.address || (isIP(host) && identity.address !== host)) {
      throw new BootstrapError('Connected database does not match the confirmed endpoint.');
    }
    if (identity.busy) throw new BootstrapError('Database is not quiescent. Disconnect other database sessions.');
    return identity;
  }

  try {
    process.stdout.write(`Target database: ${endpoint}\n`);
    await requireConfirmation('Retype the target host:port/database: ', endpoint);
    await requireConfirmation('Stop the backend, jobs and other database writers. Type WRITERS STOPPED: ', 'WRITERS STOPPED');
    const connected = await checkDatabase();
    process.stdout.write(`Connected PostgreSQL address: ${connected.address}\n`);
    const idInput = await ask('Exact target user ID: ');
    const id = Number(idInput);
    const name = await ask('Exact target username: ');
    if (!/^[1-9]\d*$/.test(idInput) || !Number.isInteger(id) || id > 2147483647 || !name) {
      throw new BootstrapError('Enter the exact target user ID and username.');
    }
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
    await requireConfirmation('Type RECOVER PRIVILEGED PASSWORD to proceed: ', 'RECOVER PRIVILEGED PASSWORD');
    const temporaryPassword = generateTemporaryPassword();
    const password = await hashPassword(temporaryPassword);
    cancellation.signal.throwIfAborted();

    await sequelize.transaction({ isolationLevel: Transaction.ISOLATION_LEVELS.READ_COMMITTED }, async transaction => {
      await sequelize.query('LOCK TABLE users, roles, "role-permissions", refresh_tokens, audit_logs IN ACCESS EXCLUSIVE MODE NOWAIT', { transaction });
      const live = await checkDatabase(transaction);
      if (live.address !== connected.address || live.databaseUser !== connected.databaseUser) {
        throw new BootstrapError('Connected database identity changed. Verify the endpoint and start again.');
      }
      const target = await lockCredentialUser(id, transaction, { attributes, include: [credentialRole()] });
      await validateTarget(target, transaction);
      if (target.password !== snapshot.password || target.credentialVersion !== snapshot.credentialVersion ||
          target.roleId !== snapshot.roleId || target.isRestricted !== snapshot.isRestricted) {
        throw new BootstrapError('Target changed while awaiting confirmation. Verify the account and start again.');
      }
      cancellation.signal.throwIfAborted();
      await invalidateCredentials(target, transaction, { password, mustChangePassword: true });
      await AuditLog.create({
        action: 'auth', model: 'session', entityId: String(id), actorUserId: null, correlationId,
        diff: {
          event: 'privileged_password_recovery',
          details: { outcome: 'success', targetUserId: id, operator: { ...operator, databaseUser: live.databaseUser } },
        },
      }, { transaction });
      cancellation.signal.throwIfAborted();
    });
    committed = true;
    process.stdout.write(`Recovery committed (audit reference ${correlationId}).\n`);
    await requireConfirmation('Use a private, unrecorded terminal. Type REVEAL TEMPORARY PASSWORD: ', 'REVEAL TEMPORARY PASSWORD');
    await new Promise((resolve, reject) => process.stdout.write(`Temporary password: ${temporaryPassword}\n`,
      error => error ? reject(error) : resolve()));
    disclosed = true;
  } catch (error) {
    if (!committed && cancellation.signal.aborted) throw new BootstrapError('Cancelled.');
    if (!committed && (error.original?.code === '55P03' || error.parent?.code === '55P03')) {
      throw new BootstrapError('Database is not quiescent. A recovery table is in use.');
    }
    throw error;
  } finally {
    rl.close();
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
