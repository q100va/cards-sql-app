import { QueryTypes, Transaction } from 'sequelize';

export class DemoSeedError extends Error {}

export function readDemoTarget(env) {
  if (env.NODE_ENV !== 'production') throw new DemoSeedError('Run the seed with NODE_ENV=production.');
  const marker = env.CARDS_DEMO_DATABASE_MARKER;
  if (!/^[a-f0-9]{32}$/.test(marker ?? '')) throw new DemoSeedError('Set the independently provisioned demo database marker.');
  const raw = env.DATABASE_URL;
  let url;
  try { url = new URL(raw); } catch {
    throw new DemoSeedError('Supply the direct PostgreSQL connection URL.');
  }
  const host = url.hostname;
  const database = url.pathname.slice(1);
  const port = Number(url.port || 5432);
  const endpoint = `${host}:${port}/${database}`;
  const loopback = host === '127.0.0.1';
  const directNeon = /^ep-[a-z0-9-]+(?:\.[a-z0-9-]+)+\.neon\.tech$/.test(host) &&
    !host.split('.')[0].endsWith('-pooler');
  const pairs = [...url.searchParams];
  const secureConnection = url.searchParams.get('sslmode') === 'verify-full' &&
    pairs.every(([key, val]) => key === 'sslmode' || (key === 'channel_binding' && val === 'require'));
  const acceptedEnvironment = loopback
    ? /^test_[a-z0-9_]+$/.test(database) && !pairs.length
    : directNeon && database === 'neondb' && port === 5432 && secureConnection;
  let databaseUser;
  try { databaseUser = decodeURIComponent(url.username); } catch {
    throw new DemoSeedError('The PostgreSQL role is invalid.');
  }
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || raw !== raw.trim() || url.hash || !databaseUser ||
      /[\p{Cc}\p{Cf}\s]/u.test(databaseUser) || !url.password || !Number.isInteger(port) || port < 1 || port > 65535 ||
      !acceptedEnvironment || new Set(pairs.map(([key]) => key)).size !== pairs.length ||
      endpoint !== env.CARDS_DEMO_APPROVED_TARGET) {
    throw new DemoSeedError('The connection URL does not match an approved direct demo target.');
  }
  return { endpoint, host, port, database, databaseUser, loopback, marker: `cards-demo:${marker}` };
}

export async function verifyDemoIdentity(sequelize, target, transaction) {
  const [identity] = await sequelize.query(`
    SELECT current_database() AS database, session_user AS "databaseUser",
      host(inet_server_addr()) AS address, inet_server_port() AS port,
      shobj_description(oid, 'pg_database') AS marker
    FROM pg_database WHERE datname = current_database()
  `, { transaction, type: QueryTypes.SELECT });
  if (identity?.database !== target.database || identity.databaseUser !== target.databaseUser ||
      !identity.address || (target.loopback && (identity.address !== target.host || identity.port !== target.port)) ||
      identity.marker !== target.marker) {
    throw new DemoSeedError('The connected database failed the demo identity check.');
  }
}

export async function withDemoTarget(sequelize, target, { write, tables }, work) {
  const { host, port, database, username } = sequelize.config;
  if (host !== target.host || Number(port) !== target.port || database !== target.database || username !== target.databaseUser) {
    throw new DemoSeedError('The initialized database connection differs from the approved target.');
  }
  return sequelize.transaction({
    isolationLevel: write ? Transaction.ISOLATION_LEVELS.READ_COMMITTED : Transaction.ISOLATION_LEVELS.REPEATABLE_READ,
  }, async transaction => {
    if (!write) await sequelize.query('SET TRANSACTION READ ONLY', { transaction });
    await sequelize.query("SET LOCAL statement_timeout = '20s'", { transaction });
    await sequelize.query('SET LOCAL search_path = public', { transaction });
    await verifyDemoIdentity(sequelize, target, transaction);
    if (write) {
      // Match the order used by permission synchronization before fencing all application tables.
      await sequelize.query('SELECT pg_advisory_xact_lock(42042)', { transaction });
      const { queryGenerator } = sequelize.getQueryInterface();
      const names = [...tables].sort().map(name => queryGenerator.quoteTable({ schema: 'public', tableName: name }));
      await sequelize.query(`LOCK TABLE ${names.join(', ')} IN SHARE ROW EXCLUSIVE MODE NOWAIT`, { transaction });
      await verifyDemoIdentity(sequelize, target, transaction);
    }
    return work(transaction);
  });
}
