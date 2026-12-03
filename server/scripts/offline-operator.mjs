import { isIP } from 'node:net';
import { createInterface } from 'node:readline/promises';
import { QueryTypes, Transaction } from 'sequelize';
import { BootstrapError } from './bootstrap-password.mjs';

const invalidConnection = 'DATABASE_URL must identify a direct PostgreSQL host, port and database.';

export function requireOfflineTerminal(operation) {
  if (process.env.NODE_ENV !== 'production') throw new BootstrapError('NODE_ENV must be production.');
  if (process.argv.length !== 2) throw new BootstrapError(`${operation} accepts no command-line arguments.`);
  if (!process.stdin.isTTY || !process.stdout.isTTY || !process.stdin.setRawMode) {
    throw new BootstrapError('An interactive terminal is required.');
  }
}

export function verifyDirectDatabaseUrl(connection) {
  try {
    const url = new URL(connection);
    if (!['postgres:', 'postgresql:'].includes(url.protocol) || !url.hostname ||
        url.pathname.length <= 1 || url.searchParams.has('host') ||
        url.searchParams.has('port') || url.searchParams.has('database')) throw new Error();
  } catch {
    throw new BootstrapError(invalidConnection);
  }
}

export function createMaintenanceTarget(sequelize) {
  const { host, port, database } = sequelize.config;
  if (!host || !database || [host, database].some(value => /[\p{Cc}\p{Cf}\s]/u.test(value)) ||
      !/^\d+$/.test(port) || Number(port) < 1 || Number(port) > 65535) {
    throw new BootstrapError(invalidConnection);
  }
  const endpoint = `${host.includes(':') ? '[' + host + ']' : host}:${port}/${database}`;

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

  return {
    async confirm(prompt) {
      process.stdout.write(`Target database: ${endpoint}\n`);
      await prompt.confirm('Retype the target host:port/database: ', endpoint);
      await prompt.confirm('Stop the backend, jobs and other database writers. Type WRITERS STOPPED: ', 'WRITERS STOPPED');
      const identity = await checkDatabase();
      process.stdout.write(`Connected PostgreSQL address: ${identity.address}\n`);
      return identity;
    },
    async withFence(connected, work) {
      // Sequelize emits raw commit and rollback errors even with SQL logging off.
      const warn = console.warn;
      console.warn = (message, ...args) => {
        if (typeof message !== 'string' || !/^(Committing|Rolling back) transaction .* failed with error /.test(message)) {
          warn(message, ...args);
        }
      };
      try {
        await sequelize.transaction({ isolationLevel: Transaction.ISOLATION_LEVELS.READ_COMMITTED }, async transaction => {
          await sequelize.query('LOCK TABLE users, roles, "role-permissions", refresh_tokens, audit_logs IN ACCESS EXCLUSIVE MODE NOWAIT', { transaction });
          const live = await checkDatabase(transaction);
          if (live.address !== connected.address || live.databaseUser !== connected.databaseUser) {
            throw new BootstrapError('Connected database identity changed. Verify the endpoint and start again.');
          }
          await work(live, transaction);
        });
      } finally {
        console.warn = warn;
      }
    },
  };
}

export function createOfflinePrompt() {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const cancellation = new AbortController();
  const abort = () => cancellation.abort();
  rl.on('SIGINT', abort);
  rl.on('close', abort);
  rl.on('error', abort);
  process.on('SIGINT', abort);
  process.stdout.on('error', abort);
  process.stdin.on('error', abort);
  const ask = question => rl.question(question, { signal: cancellation.signal });
  return {
    ask,
    signal: cancellation.signal,
    async confirm(question, value) {
      if (await ask(question) !== value) throw new BootstrapError('Cancelled.');
    },
    close() {
      rl.close();
      process.stdout.off('error', abort);
      process.stdin.off('error', abort);
      process.off('SIGINT', abort);
    },
  };
}

export async function readOfflineTarget(prompt) {
  const input = await prompt.ask('Exact target user ID: ');
  const name = await prompt.ask('Exact target username: ');
  const id = Number(input);
  if (!/^[1-9]\d*$/.test(input) || !Number.isInteger(id) || id > 2147483647 || !name) {
    throw new BootstrapError('Enter the exact target user ID and username.');
  }
  return { id, name };
}

export function isMaintenanceLockConflict(error) {
  return error.original?.code === '55P03' || error.parent?.code === '55P03';
}
