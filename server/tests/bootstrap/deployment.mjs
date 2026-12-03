import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import pg from 'pg';
import { IMPORT_USERS_OPERATION, MANAGED_OPERATIONS, OPERATIONS, OPERATION_FLAG } from '../../shared/operations.js';
import { runPrivilegedBlocking } from './privileged-blocking.mjs';
import { userSchema, usersSchema } from '../../../shared/dist/schemas/user.schema.js';

const run = promisify(execFile);
const tools = process.argv[2];
const database = 'test_phase9a2_' + randomBytes(5).toString('hex');
const secret = () => randomBytes(24).toString('hex');
const password = ` ${secret()} `;
const login = 'initial-admin';
const pgPassword = secret();
const children = new Set();
const contactInputs = {
  Email: ' ADMIN@EXAMPLE.TEST ',
  'Phone number': '+1 (202) 555-0101',
  'Telegram ID': '#1234567',
  'Telegram phone number': '+1 (202) 555-0102',
};
const expectedContacts = {
  email: 'admin@example.test', phoneNumber: '+12025550101',
  telegramId: '#1234567', telegramPhoneNumber: '+12025550102',
};

function runQuiet(file, args) {
  return new Promise((resolve, reject) => {
    const process = spawn(file, args, { stdio: 'ignore' });
    process.on('error', reject);
    process.on('exit', (status) => {
      if (status === 0) resolve();
      else reject(new Error('PostgreSQL control command failed.'));
    });
  });
}

function launch(args, env) {
  const child = spawn(process.execPath, args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
  children.add(child);
  const result = { child, stdout: '', stderr: '', done: false };
  child.stdout.on('data', (chunk) => { result.stdout += chunk; });
  child.stderr.on('data', (chunk) => { result.stderr += chunk; });
  result.exit = new Promise((resolve, reject) => {
    child.on('error', reject);
    child.on('close', (code) => {
      children.delete(child);
      result.done = true;
      resolve(code);
    });
  });
  return result;
}

class FixtureTimeout extends Error {}

async function waitFor(check, description) {
  for (let attempt = 0; attempt < 250; attempt++) {
    if (await check()) return;
    await delay(100);
  }
  throw new FixtureTimeout('Timed out waiting for ' + description);
}

async function prompt(proc, label, answer) {
  await waitFor(() => proc.stdout.includes(label) || proc.done, label);
  assert.equal(proc.stdout.includes(label), true, 'missing ' + label);
  if (answer !== undefined) proc.child.stdin.write(answer);
}

async function availablePort() {
  const listener = createServer();
  await new Promise((resolve, reject) =>
    listener.on('error', reject).listen(0, '127.0.0.1', resolve));
  const { port } = listener.address();
  await new Promise((resolve, reject) => listener.close((err) => err ? reject(err) : resolve()));
  return port;
}

async function main() {
  assert.ok(tools, 'Pass the PostgreSQL 16 binary directory.');
  const root = await mkdtemp(join(tmpdir(), 'cards-8h1-'));
  const data = join(root, 'data');
  const pwfile = join(root, 'pw');
  const pgPort = await availablePort();
  const apiPort = await availablePort();
  const config = {
    host: '127.0.0.1', port: pgPort, user: 'postgres', password: pgPassword,
    connectionTimeoutMillis: 4000,
  };
  const env = {
    SystemRoot: process.env.SystemRoot,
    PATH: process.env.PATH,
    TEMP: root,
    TMP: root,
    NODE_ENV: 'production',
    DATABASE_URL: `postgres://postgres:${pgPassword}@127.0.0.1:${pgPort}/${database}`,
    DOTENV_CONFIG_PATH: join(root, 'no-dotenv'),
    PASSWORD_PEPPER: secret(),
    JWT_ACCESS_SECRET: secret(),
    JWT_REFRESH_SECRET: secret(),
    PORT: String(apiPort),
  };
  let started = false;
  let maintenance;
  let client;
  let step = 'initialize disposable cluster';

  try {
    await writeFile(pwfile, pgPassword, { flag: 'wx', mode: 0o600 });
    await run(join(tools, 'initdb.exe'), [
      '-D', data, '-U', 'postgres', '--auth=scram-sha-256', '--encoding=UTF8', '--pwfile=' + pwfile,
    ]);
    await rm(pwfile);
    await runQuiet(join(tools, 'pg_ctl.exe'), [
      '-D', data, '-l', join(root, 'postgres.log'), '-o',
      `-h 127.0.0.1 -p ${pgPort} -c log_error_verbosity=terse -c log_min_error_statement=panic`,
      '-W', 'start',
    ]);
    started = true;
    await waitFor(async () => {
      const probe = new pg.Client({ ...config, database: 'postgres' });
      try {
        await probe.connect();
        maintenance = probe;
        return true;
      } catch {
        await probe.end();
        return false;
      }
    }, 'disposable PostgreSQL startup');

    async function verifyIdentity(connection, name) {
      const { rows: [identity] } = await connection.query(
        "SELECT current_database() AS db, host(inet_server_addr()) AS host, inet_server_port() AS port, current_setting('data_directory') AS directory",
      );
      assert.equal(identity.db === name, true);
      assert.equal(identity.host === config.host, true);
      assert.equal(identity.port === config.port, true);
      assert.equal(await realpath(identity.directory) === await realpath(data), true);
    }

    await verifyIdentity(maintenance, 'postgres');
    await maintenance.query(`CREATE DATABASE "${database}"`);
    client = new pg.Client({ ...config, database });
    await client.connect();
    await verifyIdentity(client, database);
    const tableCount = async () => (await client.query(
      "SELECT count(*)::int AS count FROM pg_tables WHERE schemaname = 'public'",
    )).rows[0].count;
    assert.equal(await tableCount(), 0);
    console.log(`Verified disposable database at 127.0.0.1:${pgPort}/${database}, owned cluster ${data}`);

    const base = `http://127.0.0.1:${apiPort}`;
    async function startBackend() {
      const backend = launch(['server/server.js'], env);
      await waitFor(() => backend.stdout.includes('Application started') || backend.done, 'backend startup');
      assert.equal(backend.stdout.includes('[permissions] synchronized on boot'), true);
      assert.equal(backend.stdout.includes('All models synced'), true);
      assert.equal((await fetch(base + '/healthz')).status, 200);
      return backend;
    }

    async function stopBackend(backend) {
      backend.child.kill();
      await backend.exit;
    }

    const counts = async () => Object.values((await client.query(
      'SELECT (SELECT count(*)::int FROM users) a, (SELECT count(*)::int FROM roles) b, (SELECT count(*)::int FROM "role-permissions") c',
    )).rows[0]);
    const relatedCounts = async () => Object.values((await client.query(
      'SELECT (SELECT count(*)::int FROM "user-contacts") contacts, (SELECT count(*)::int FROM "user-searches") searches, (SELECT count(*)::int FROM "user-addresses") addresses',
    )).rows[0]);
    const state = async () => (await client.query(
      'SELECT "mustChangePassword", "credentialVersion" FROM users ORDER BY id',
    )).rows;

    step = 'startup on empty schema';
    const firstBackend = await startBackend();
    assert.ok(await tableCount() > 0);
    assert.deepEqual(await counts(), [0, 0, 0]);
    console.log(`Actual startup created ${await tableCount()} public tables with normal boot synchronization.`);
    await stopBackend(firstBackend);

    if (['--integration', '--integration-focused'].includes(process.argv[3])) {
      step = 'backend integration regression';
      const testEnv = join(root, 'integration.env');
      await writeFile(testEnv, [
        'NODE_ENV=test',
        'DB_USERNAME=postgres',
        `DB_PASSWORD=${pgPassword}`,
        `DB_LINK_TEST=127.0.0.1:${pgPort}/${database}`,
        `PASSWORD_PEPPER=${env.PASSWORD_PEPPER}`,
        `JWT_ACCESS_SECRET=${env.JWT_ACCESS_SECRET}`,
        `JWT_REFRESH_SECRET=${env.JWT_REFRESH_SECRET}`,
        'LOG_LEVEL=silent',
      ].join('\n'), { mode: 0o600, flag: 'wx' });
      const focused = ['--runTestsByPath', 'server/tests/int/users-api.int.test.js',
        'server/tests/int/session-api.int.test.js', 'server/tests/int/credential-session.int.test.js',
        'server/tests/int/self-password-change.int.test.js', 'server/tests/int/mandatory-password.int.test.js',
        'server/tests/int/admin-password-reset.int.test.js',
        'server/tests/int/files-api.int.test.js', 'server/tests/int/auth-api.int.test.js'];
      const selections = process.argv[3] === '--integration' ? [[], focused] :
        [process.argv.length > 4 ? process.argv.slice(4) : focused];
      for (const focus of selections) {
        const result = await run(process.execPath, [
          'node_modules/jest/bin/jest.js', '--config', 'server/jest.config.int.mjs',
          '--runInBand', ...focus,
        ], {
          env: {
            ...env,
            CARDS_TEST_ENV_FILE: testEnv,
            NODE_OPTIONS: '--experimental-vm-modules',
          },
          maxBuffer: 4 * 1024 * 1024,
        }).catch(error => error);
        const summary = [result.stdout, result.stderr].filter(Boolean).join('\n').split(/\r?\n/).filter(line =>
          /^(PASS .*(users-api|credential-session|session-api|self-password-change|admin-password-reset)|FAIL |Test Suites:|Tests:|Time:|\s*Credential lookup |\s*● |\s*Expected: [0-9]+|\s*Received: [0-9]+|\s*at .*admin-password-reset\.int\.test\.js:\d+:\d+\)\s*$)/.test(line)).join('\n');
        if (summary) console.log(summary);
        assert.equal(result.code === undefined, true);
      }
      return;
    }

    const cli = 'server/scripts/bootstrap-admin.mjs';
    const runBootstrap = (overrides = {}, interactive = true, args = []) => launch([
      ...(interactive ? ['--import', './server/tests/bootstrap/terminal-shim.mjs'] : []), cli, ...args,
    ], { ...env, ...overrides });

    const startDate = '2024-02-29';
    async function enterIdentity(proc, username = login, confirmation = 'CREATE ADMIN', date = startDate) {
      await prompt(proc, 'Admin username: ', username + '\r');
      await prompt(proc, 'First name: ', 'Synthetic\r');
      await prompt(proc, 'Last name: ', 'Administrator\r');
      await prompt(proc, 'Date of start (YYYY-MM-DD): ', date + '\r');
      if (confirmation !== null) await prompt(proc, 'Type CREATE ADMIN to continue: ', confirmation + '\r');
    }

    async function enterPasswords(proc, repeat = password) {
      await prompt(proc, 'Admin password (hidden', password + '\r');
      await prompt(proc, 'Repeat password (hidden): ', repeat + '\r');
    }

    async function enterContacts(proc, overrides = {}) {
      for (const [label, value] of Object.entries({ ...contactInputs, ...overrides })) {
        await prompt(proc, `${label} (hidden): `, value + '\r');
      }
    }

    async function expectExit(proc, status, message, { closeInput = true } = {}) {
      if (closeInput) proc.child.stdin.end();
      await waitFor(() => proc.done, 'CLI exit with ' + message);
      assert.equal(await proc.exit, status);
      const output = proc.stdout + proc.stderr;
      assert.equal(output.includes(message), true, 'missing expected outcome');
      for (const sensitive of [password.trim(), pgPassword, env.PASSWORD_PEPPER, env.JWT_ACCESS_SECRET,
        env.JWT_REFRESH_SECRET, '$argon2id$', ...Object.values(contactInputs).map(value => value.trim()),
        ...Object.values(expectedContacts)]) {
        assert.equal(output.includes(sensitive), false, 'bootstrap output contained a secret');
      }
    }

    async function createOrdinaryFixture(adminId) {
      const { rows: [role] } = await client.query(
        "INSERT INTO roles (name, description, \"createdAt\", \"updatedAt\") VALUES ('Synthetic ordinary', 'Synthetic role', now(), now()) RETURNING id");
      const { rows: [user] } = await client.query(`
        INSERT INTO users ("userName", password, "firstName", "lastName", "dateOfStart", "roleId", "createdAt", "updatedAt")
        SELECT 'synthetic-ordinary', password, 'Synthetic', 'Ordinary', "dateOfStart", $2, now(), now()
        FROM users WHERE id = $1 RETURNING id
      `, [adminId, role.id]);
      return user;
    }

    async function verifyBlocking(adminId, ordinary, fixturePassword) {
      await disconnectRecoveryFixture();
      step = 'offline privileged blocking';
      await runPrivilegedBlocking({
        launch, prompt, expectExit, env, endpoint: `127.0.0.1:${pgPort}/${database}`, base, startBackend, stopBackend,
        adminId, login, ordinary, password: fixturePassword,
        async withFixture(work) {
          await connectRecoveryFixture();
          try {
            return await work(client);
          } finally {
            await disconnectRecoveryFixture();
          }
        },
      });
    }

    if (process.argv[3] === '--blocking-focused') {
      step = 'bootstrap blocking fixtures';
      const bootstrap = runBootstrap();
      await enterIdentity(bootstrap);
      await enterContacts(bootstrap);
      await enterPasswords(bootstrap);
      await expectExit(bootstrap, 0, 'Administrator created.');
      const { rows: [admin] } = await client.query('SELECT id FROM users WHERE "userName" = $1', [login]);
      await verifyBlocking(admin.id, await createOrdinaryFixture(admin.id), password);
      return;
    }

    step = 'mode, terminal, identity and password rejection';
    await expectExit(runBootstrap({ NODE_ENV: 'development' }, false), 1, 'NODE_ENV must be production');
    await expectExit(runBootstrap({}, false), 1, 'interactive terminal is required');
    let proc = runBootstrap();
    await enterIdentity(proc, login, 'CANCEL');
    await expectExit(proc, 1, 'Cancelled.');
    proc = runBootstrap();
    await enterIdentity(proc, login, null, '2025-02-29');
    await expectExit(proc, 1, 'valid date of start');
    proc = runBootstrap();
    await enterIdentity(proc, 'short'.repeat(5));
    await expectExit(proc, 1, 'username of 5-20');
    proc = runBootstrap();
    await enterIdentity(proc);
    await enterContacts(proc);
    await prompt(proc, 'Admin password (hidden', 'typed\x03');
    await expectExit(proc, 1, 'Cancelled.');
    proc = runBootstrap();
    await enterIdentity(proc);
    await enterContacts(proc);
    await enterPasswords(proc, secret());
    await expectExit(proc, 1, 'Passwords differ');
    for (const overrides of [{ Email: '' }, { 'Telegram ID': 'malformed' }]) {
      proc = runBootstrap();
      await enterIdentity(proc);
      await enterContacts(proc, overrides);
      await expectExit(proc, 1, 'Required contact input is invalid');
    }
    assert.deepEqual(await counts(), [0, 0, 0]);
    assert.deepEqual(await relatedCounts(), [0, 0, 0]);

    step = 'existing record rejection';
    // The fixture-only session disables FK triggers to isolate the grant check.
    await client.query("INSERT INTO users (\"userName\", password, \"firstName\", \"lastName\", \"dateOfStart\", \"isRestricted\", \"failedLoginCount\", \"bruteStrikeCount\", \"createdAt\", \"updatedAt\") VALUES ('fixture', 'fixture', 'Fixture', 'User', now(), false, 0, 0, now(), now())");
    await expectExit(runBootstrap(), 1, 'already exist');
    assert.deepEqual(await counts(), [1, 0, 0]);
    await client.query('DELETE FROM users');
    await client.query("INSERT INTO roles (name, description, \"createdAt\", \"updatedAt\") VALUES ('Fixture role', 'Fixture description', now(), now())");
    await expectExit(runBootstrap(), 1, 'already exist');
    assert.deepEqual(await counts(), [0, 1, 0]);
    await client.query('DELETE FROM roles');
    await client.query("SET session_replication_role = replica");
    await client.query("INSERT INTO \"role-permissions\" (\"roleId\", name, access, disabled, \"createdAt\", \"updatedAt\") VALUES (-1, 'FIXTURE', true, false, now(), now())");
    await client.query("SET session_replication_role = origin");
    await expectExit(runBootstrap(), 1, 'already exist');
    assert.deepEqual(await counts(), [0, 0, 1]);
    await client.query('DELETE FROM "role-permissions"');

    step = 'transaction rollback';
    await client.query(`
      CREATE FUNCTION test_reject_initial_user() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        RAISE EXCEPTION 'Forced bootstrap fixture failure';
      END;
      $$;
      CREATE TRIGGER test_reject_initial_user BEFORE INSERT ON "user-searches"
      FOR EACH ROW EXECUTE FUNCTION test_reject_initial_user();
    `);
    proc = runBootstrap();
    await enterIdentity(proc);
    await enterContacts(proc);
    await enterPasswords(proc);
    await expectExit(proc, 1, 'An unexpected error occurred');
    assert.deepEqual(await counts(), [0, 0, 0]);
    assert.deepEqual(await relatedCounts(), [0, 0, 0]);
    await client.query('DROP TRIGGER test_reject_initial_user ON "user-searches"');

    step = 'concurrent bootstrap';
    await client.query('SELECT pg_advisory_lock(42043)');
    const attempts = [runBootstrap(), runBootstrap()];
    await Promise.all(attempts.map(async (candidate) => {
      await enterIdentity(candidate);
      await enterContacts(candidate);
      await enterPasswords(candidate);
      candidate.child.stdin.end();
    }));
    await waitFor(async () => (await client.query(
      "SELECT count(*)::int AS count FROM pg_locks WHERE locktype = 'advisory' AND objid = 42043 AND NOT granted AND database = (SELECT oid FROM pg_database WHERE datname = current_database())",
    )).rows[0].count === 2, 'two blocked bootstrap transactions');
    await client.query('SELECT pg_advisory_unlock(42043)');
    await waitFor(() => attempts.every((attempt) => attempt.done), 'concurrent bootstrap exits');
    const statuses = await Promise.all(attempts.map((attempt) => attempt.exit));
    assert.deepEqual(statuses.toSorted(), [0, 1]);
    await Promise.all(attempts.map((attempt, index) => expectExit(
      attempt, statuses[index], statuses[index] === 0 ? 'Administrator created.' : 'database is no longer empty',
    )));
    assert.deepEqual(await counts(), [1, 1, OPERATIONS.length]);
    assert.deepEqual(await relatedCounts(), [4, 1, 0]);
    assert.deepEqual(await state(), [{ mustChangePassword: false, credentialVersion: 0 }]);
    await assert.rejects(client.query('UPDATE users SET "credentialVersion" = -1'), { code: '23514' });

    const snapshot = async () => (await client.query(
      'SELECT (SELECT jsonb_agg(to_jsonb(u) ORDER BY id) FROM users u) users, (SELECT jsonb_agg(to_jsonb(r) ORDER BY id) FROM roles r) roles, (SELECT jsonb_agg(to_jsonb(p) ORDER BY id) FROM "role-permissions" p) grants',
    )).rows[0];

    step = 'repeat refusal, Argon2id and restart preservation';
    const before = await snapshot();
    const repeat = runBootstrap({
      DATABASE_URL: env.DATABASE_URL.replace('127.0.0.1', 'localhost') + '?host=127.0.0.1',
    });
    await expectExit(repeat, 1, 'already exist');
    assert.equal(repeat.stdout.includes(`Target database: 127.0.0.1:${pgPort}/${database}`), true);
    assert.equal(JSON.stringify(await snapshot()) === JSON.stringify(before), true);
    assert.equal(before.users[0].isRestricted, false);
    assert.equal(before.users[0].roleId, before.roles[0].id);
    assert.equal(new Date(before.users[0].dateOfStart).toISOString(), startDate + 'T00:00:00.000Z');
    assert.equal(before.roles[0].name, 'Administrator');
    process.env.PASSWORD_PEPPER = env.PASSWORD_PEPPER;
    const { verify } = await import('../../security/passwords.mjs');
    assert.equal(before.users[0].password.startsWith('$argon2id$'), true);
    assert.equal(await verify(before.users[0].password, password), true);
    assert.equal(await verify(before.users[0].password, secret()), false);

    if (process.argv[3] === '--password-browser') {
      step = 'real-stack password browser verification';
      const { runPasswordBrowser } = await import('./password-browser.mjs');
      await runPasswordBrowser({ client, root, env, database, pgPort, pgPassword, password, launch, waitFor });
      return;
    }

    const backend = await startBackend();
    const synced = await snapshot();
    const [importGrant] = synced.grants.filter(grant => grant.name === IMPORT_USERS_OPERATION);
    assert.equal(importGrant?.roleId, before.roles[0].id);
    assert.equal(importGrant?.access, false);
    assert.equal(importGrant?.disabled, false);
    assert.equal(JSON.stringify({
      ...synced, grants: synced.grants.filter(grant => grant.id !== importGrant.id),
    }) === JSON.stringify(before), true);
    step = 'real login, permission delivery and protected requests';
    const signIn = await fetch(base + '/api/session/sign-in', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ userName: login, password }),
    });
    assert.equal(signIn.status, 200);
    const { data: session } = await signIn.json();
    assert.equal(session.user.roleName, 'Administrator');
    assert.equal(typeof session.token, 'string');
    const headers = { authorization: `Bearer ${session.token}` };
    const grants = await fetch(base + '/api/auth/permissions', { headers });
    assert.equal(grants.status, 200);
    const { data: permissions } = await grants.json();
    assert.equal(permissions.length, MANAGED_OPERATIONS.length);
    const byCode = new Map(permissions.map((grant) => [grant.operation, grant]));
    assert.equal(byCode.get(IMPORT_USERS_OPERATION)?.access, false);
    for (const operation of OPERATIONS) {
      const grant = byCode.get(operation.operation);
      assert.equal(grant.roleId, before.roles[0].id);
      assert.equal(grant.access, true);
      assert.equal(grant.disabled, operation.flag === OPERATION_FLAG.LIMITED);
    }
    for (const path of ['/api/roles/get-roles', '/api/users/check-user-name?userName=initial-admin']) {
      assert.equal((await fetch(base + path)).status, 401);
      assert.equal((await fetch(base + path, { headers })).status, 200);
    }
    step = 'Users list, detail and text search';
    const adminId = session.user.id;
    async function checkUserViews() {
      for (const search of [undefined, { value: login, exact: true }]) {
        const response = await fetch(base + '/api/users/get-users', {
          method: 'POST',
          headers: { ...headers, 'content-type': 'application/json' },
          body: JSON.stringify({ page: { number: 0, size: 20 }, search }),
        });
        assert.equal(response.status, 200);
        const parsed = usersSchema.safeParse((await response.json()).data);
        assert.equal(parsed.success, true);
        assert.equal(parsed.data.list.some(row => row.id === adminId), true);
      }
      const detail = await fetch(base + `/api/users/get-user-by-id/${adminId}`, { headers });
      assert.equal(detail.status, 200);
      const parsed = userSchema.safeParse((await detail.json()).data);
      assert.equal(parsed.success, true);
      assert.equal('mustChangePassword' in parsed.data || 'credentialVersion' in parsed.data || 'password' in parsed.data, false);
      const { orderedContacts, address } = parsed.data;
      for (const [type, content] of Object.entries(expectedContacts)) {
        assert.equal(orderedContacts[type].length === 1 && orderedContacts[type][0].content === content, true);
      }
      assert.equal(orderedContacts.telegram.length, 2);
      assert.deepEqual(address, { country: null, region: null, district: null, locality: null });
    }
    await checkUserViews();

    step = 'existing administrator repair and repeat refusal';
    await stopBackend(backend);
    const beforeRepair = await snapshot();
    await client.query('DELETE FROM "user-contacts" WHERE "userId" = $1', [adminId]);
    await client.query('DELETE FROM "user-searches" WHERE "userId" = $1', [adminId]);
    async function runRepair(username = login, confirmation = 'REPAIR ADMIN') {
      const repair = runBootstrap({}, true, ['--repair-existing']);
      await prompt(repair, 'Existing admin user ID: ', adminId + '\r');
      await prompt(repair, 'Admin username: ', username + '\r');
      await prompt(repair, 'Type REPAIR ADMIN to continue: ', confirmation + '\r');
      if (confirmation === 'REPAIR ADMIN') await enterContacts(repair);
      return repair;
    }
    await expectExit(await runRepair(login, 'CANCEL'), 1, 'Cancelled');
    await expectExit(await runRepair('other-admin'), 1, 'do not identify');
    assert.deepEqual(await relatedCounts(), [0, 0, 0]);
    await client.query(`
      CREATE TRIGGER test_reject_initial_user BEFORE INSERT ON "user-searches"
      FOR EACH ROW EXECUTE FUNCTION test_reject_initial_user();
    `);
    await expectExit(await runRepair(), 1, 'An unexpected error occurred');
    assert.deepEqual(await relatedCounts(), [0, 0, 0]);
    await client.query('DROP TRIGGER test_reject_initial_user ON "user-searches"');
    await client.query('DROP FUNCTION test_reject_initial_user()');
    await expectExit(await runRepair(), 0, 'Administrator contacts and search repaired');
    await expectExit(await runRepair(), 1, 'already has contacts or search records');
    assert.deepEqual(await relatedCounts(), [4, 1, 0]);
    assert.equal(JSON.stringify(await snapshot()) === JSON.stringify(beforeRepair), true);
    const repairedBackend = await startBackend();
    await checkUserViews();
    console.log(`Verified real login, ${permissions.length} grants, Users schemas and search, rollback, concurrency and existing account repair.`);

    step = 'legacy schema prerequisite check and migration';
    await stopBackend(repairedBackend);
    const migrate = () => run(join(tools, 'psql.exe'), [
      '-X', '--no-password', '--host', '127.0.0.1', '--port', String(pgPort),
      '--username', 'postgres', '--dbname', database, '--single-transaction',
      '--set=ON_ERROR_STOP=1', '--file=server/migrations/009a2-user-credential-state.sql',
    ], { env: { ...env, PGPASSWORD: pgPassword } });

    await client.query('ALTER TABLE users DROP COLUMN "mustChangePassword", DROP COLUMN "credentialVersion"');
    const oldRows = async () => (await client.query(`
      SELECT (SELECT jsonb_agg(to_jsonb(u) - 'mustChangePassword' - 'credentialVersion' ORDER BY id) FROM users u) AS users,
             (SELECT jsonb_agg(to_jsonb(r) ORDER BY id) FROM roles r) AS roles,
             (SELECT jsonb_agg(to_jsonb(p) ORDER BY id) FROM "role-permissions" p) AS grants,
             (SELECT jsonb_agg(to_jsonb(c) ORDER BY id) FROM "user-contacts" c) AS contacts,
             (SELECT jsonb_agg(to_jsonb(s) ORDER BY id) FROM "user-searches" s) AS searches
    `)).rows[0];
    const beforeMigration = JSON.stringify(await oldRows());
    const hasColumn = async name => (await client.query(
      'SELECT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = \'users\'::regclass AND attname = $1 AND NOT attisdropped)',
      [name],
    )).rows[0].exists;

    const unmigrated = launch(['server/server.js'], env);
    await waitFor(() => unmigrated.done, 'unmigrated backend rejection');
    assert.equal(await unmigrated.exit, 1);
    assert.equal((unmigrated.stdout + unmigrated.stderr).includes('Apply 009a2-user-credential-state.sql'), true);
    assert.equal(await hasColumn('mustChangePassword'), false);
    assert.equal(await hasColumn('credentialVersion'), false);

    await client.query("ALTER TABLE users ADD COLUMN \"credentialVersion\" text NOT NULL DEFAULT '0'");
    await assert.rejects(migrate(), error => error.stderr.includes('Incompatible users column definition'));
    assert.equal(await hasColumn('mustChangePassword'), false);
    assert.equal(await hasColumn('credentialVersion'), true);
    await client.query('ALTER TABLE users DROP COLUMN "credentialVersion"');

    await client.query('BEGIN');
    try {
      await client.query('LOCK TABLE users IN ACCESS EXCLUSIVE MODE');
      await assert.rejects(migrate(), error => error.stderr.includes('lock timeout'));
      assert.equal(await hasColumn('mustChangePassword'), false);
    } finally {
      await client.query('ROLLBACK');
    }

    await migrate();
    assert.deepEqual(await state(), [{ mustChangePassword: false, credentialVersion: 0 }]);
    assert.equal(JSON.stringify(await oldRows()) === beforeMigration, true);
    await assert.rejects(client.query('UPDATE users SET "credentialVersion" = -1'), { code: '23514' });
    await client.query('BEGIN');
    try {
      await client.query(`
        INSERT INTO users ("userName", password, "firstName", "lastName", "dateOfStart", "isRestricted",
                           "failedLoginCount", "bruteStrikeCount", "roleId", "createdAt", "updatedAt")
        SELECT 'legacy-writer', password, 'Synthetic', 'Writer', now(), true, 0, 0, "roleId", now(), now()
        FROM users WHERE id = $1
      `, [adminId]);
      assert.deepEqual(await state(), [
        { mustChangePassword: false, credentialVersion: 0 },
        { mustChangePassword: false, credentialVersion: 0 },
      ]);
    } finally {
      await client.query('ROLLBACK');
    }
    await migrate();
    assert.equal(JSON.stringify(await oldRows()) === beforeMigration, true);
    assert.deepEqual(await state(), [{ mustChangePassword: false, credentialVersion: 0 }]);
    const migratedBackend = await startBackend();
    const migratedSignIn = await fetch(base + '/api/session/sign-in', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ userName: login, password }),
    });
    assert.equal(migratedSignIn.status, 200);
    const migrated = (await migratedSignIn.json()).data;
    assert.equal(migrated.user.id, adminId);
    assert.equal(migrated.user.mustChangePassword, false);
    assert.equal('credentialVersion' in migrated.user, false);
    const migratedGrants = await fetch(base + '/api/auth/permissions', {
      headers: { authorization: `Bearer ${migrated.token}` },
    });
    assert.equal(migratedGrants.status, 200);
    const { data: migratedPermissions } = await migratedGrants.json();
    assert.deepEqual(
      migratedPermissions.toSorted((a, b) => a.operation.localeCompare(b.operation)),
      permissions.toSorted((a, b) => a.operation.localeCompare(b.operation)),
    );
    await checkUserViews();
    console.log('Verified credential schema defaults, drift rollback, bounded lock failure, legacy writer, repeat migration and administrator access.');

    step = 'self-service change with exact bootstrap password';
    const nextPassword = 'Synthetic1-' + secret();
    const changed = await fetch(base + '/api/session/password', {
      method: 'PATCH',
      headers: { authorization: `Bearer ${migrated.token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ currentPassword: password, newPassword: nextPassword }),
    });
    assert.equal(changed.status, 200);
    assert.deepEqual(await changed.json(), { code: 'SUCCESS.UPDATED', data: null });
    assert.match(changed.headers.get('set-cookie') ?? '', /^rt=;.*Path=\/api\/session;.*HttpOnly;.*Secure;.*SameSite=None/);
    assert.equal((await fetch(base + '/api/auth/permissions', {
      headers: { authorization: `Bearer ${migrated.token}` },
    })).status, 401);
    const rotatedSignIn = await fetch(base + '/api/session/sign-in', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ userName: login, password: nextPassword }),
    });
    assert.equal(rotatedSignIn.status, 200);
    const rotatedSession = (await rotatedSignIn.json()).data;
    assert.equal(rotatedSession.user.id, adminId);
    console.log('Verified exact bootstrap password self-change, production cookie clearing and fresh sign-in.');

    step = 'offline recovery preconditions';
    await stopBackend(migratedBackend);
    const recover = (overrides = {}, interactive = true) => launch([
      ...(interactive ? ['--import', './server/tests/bootstrap/terminal-shim.mjs'] : []),
      'server/scripts/recover-privileged-password.mjs',
    ], { ...env, ...overrides });
    const endpoint = `127.0.0.1:${pgPort}/${database}`;
    const confirmTarget = async candidate => {
      await prompt(candidate, 'Retype the target host:port/database: ', endpoint + '\r');
      await prompt(candidate, 'Type WRITERS STOPPED: ', 'WRITERS STOPPED\r');
    };
    const identify = async (candidate, id = adminId, username = login) => {
      await confirmTarget(candidate);
      await prompt(candidate, 'Exact target user ID: ', id + '\r');
      await prompt(candidate, 'Exact target username: ', username + '\r');
    };
    const approve = (candidate, confirmation = 'RECOVER PRIVILEGED PASSWORD') =>
      prompt(candidate, 'Type RECOVER PRIVILEGED PASSWORD to proceed: ', confirmation + '\r');
    const reveal = (candidate, confirmation = 'REVEAL TEMPORARY PASSWORD') =>
      prompt(candidate, 'Type REVEAL TEMPORARY PASSWORD: ', confirmation + '\r');
    const noDisclosure = async (candidate, message) => {
      await expectExit(candidate, 1, message, { closeInput: false });
      assert.equal(/^Temporary password:/m.test(candidate.stdout + candidate.stderr), false);
      assert.equal((candidate.stdout + candidate.stderr).includes('SYNTHETIC_PRIVATE_RECOVERY_SQL'), false);
    };
    async function connectRecoveryFixture() {
      client = new pg.Client({ ...config, database });
      await client.connect();
      await verifyIdentity(client, database);
    }
    async function disconnectRecoveryFixture() {
      await client.end();
      client = undefined;
    }
    const recoverySnapshot = async () => (await client.query(`
      SELECT (SELECT to_jsonb(u) FROM users u WHERE id = $1) AS target,
        (SELECT jsonb_agg(to_jsonb(r) ORDER BY id) FROM roles r) AS roles,
        (SELECT jsonb_agg(to_jsonb(p) ORDER BY id) FROM "role-permissions" p) AS grants,
        (SELECT jsonb_agg(to_jsonb(c) ORDER BY id) FROM "user-contacts" c) AS contacts,
        (SELECT jsonb_agg(to_jsonb(a) ORDER BY id) FROM "user-addresses" a) AS addresses,
        (SELECT count(*)::int FROM refresh_tokens WHERE "userId" = $1) AS sessions,
        (SELECT jsonb_agg(to_jsonb(a) ORDER BY id) FROM audit_logs a
          WHERE diff->>'event' = 'privileged_password_recovery') AS recovery
    `, [adminId])).rows[0];
    const optionalData = ({ password: _password, updatedAt: _updated, credentialVersion: _version,
      mustChangePassword: _flag, ...data }) => data;
    step = 'offline recovery rejects development mode';
    await noDisclosure(recover({ NODE_ENV: 'development' }, false), 'NODE_ENV must be production');
    step = 'offline recovery requires a terminal';
    await noDisclosure(recover({}, false), 'interactive terminal');
    step = 'offline recovery rejects missing pepper';
    await noDisclosure(recover({ PASSWORD_PEPPER: '' }), 'PASSWORD_PEPPER');
    step = 'offline recovery rejects bad configuration';
    await noDisclosure(recover({ DATABASE_URL: 'invalid' }), 'DATABASE_URL');
    step = 'offline recovery rejects unconfirmed endpoint';
    proc = recover();
    await prompt(proc, 'Retype the target host:port/database: ', 'wrong-database\r');
    await noDisclosure(proc, 'Cancelled.');
    step = 'offline recovery rejects another database connection';
    proc = recover();
    await confirmTarget(proc);
    await noDisclosure(proc, 'Database is not quiescent');

    step = 'offline recovery target fixtures';
    const ordinary = await createOrdinaryFixture(adminId);
    const initialRecovery = await recoverySnapshot();
    await disconnectRecoveryFixture();
    step = 'offline recovery incorrect identity and cancellation';
    proc = recover();
    await identify(proc, adminId, 'wrong-username');
    await noDisclosure(proc, 'Target identity does not match');
    proc = recover();
    await identify(proc, ordinary.id, 'synthetic-ordinary');
    await noDisclosure(proc, 'does not have effective password-reset authority');
    proc = recover();
    await identify(proc);
    await approve(proc, 'CANCEL');
    await noDisclosure(proc, 'Cancelled.');
    await connectRecoveryFixture();
    assert.equal(JSON.stringify(await recoverySnapshot()) === JSON.stringify(initialRecovery), true);

    for (const [table, operation] of [['users', 'UPDATE'], ['audit_logs', 'INSERT']]) {
      step = `offline recovery rollback on ${table}`;
      await client.query(`
        CREATE OR REPLACE FUNCTION fail_recovery_fixture() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN RAISE EXCEPTION 'SYNTHETIC_PRIVATE_RECOVERY_SQL'; END $$;
        CREATE TRIGGER recovery_fixture BEFORE ${operation} ON ${table} FOR EACH ROW EXECUTE FUNCTION fail_recovery_fixture()
      `);
      await disconnectRecoveryFixture();
      proc = recover();
      await identify(proc);
      await approve(proc);
      await noDisclosure(proc, 'Unexpected recovery failure');
      await connectRecoveryFixture();
      await client.query(`DROP TRIGGER recovery_fixture ON ${table}`);
      assert.equal(JSON.stringify(await recoverySnapshot()) === JSON.stringify(initialRecovery), true);
    }

    step = 'offline recovery with concurrent credential operations';
    await disconnectRecoveryFixture();
    proc = recover();
    await identify(proc);
    await waitFor(() => proc.stdout.includes('Type RECOVER PRIVILEGED PASSWORD'), 'recovery snapshot prompt');
    await connectRecoveryFixture();
    await client.query('BEGIN');
    await client.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [adminId]);
    await approve(proc);
    await noDisclosure(proc, 'Database is not quiescent');
    await client.query('ROLLBACK');
    assert.equal(JSON.stringify(await recoverySnapshot()) === JSON.stringify(initialRecovery), true);
    await disconnectRecoveryFixture();
    proc = recover();
    await identify(proc);
    await waitFor(() => proc.stdout.includes('Type RECOVER PRIVILEGED PASSWORD'), 'recovery snapshot prompt');
    await connectRecoveryFixture();
    await client.query('UPDATE users SET "credentialVersion" = "credentialVersion" + 1 WHERE id = $1', [adminId]);
    await disconnectRecoveryFixture();
    await approve(proc);
    await noDisclosure(proc, 'Target changed while awaiting confirmation');
    await connectRecoveryFixture();
    await client.query('UPDATE users SET "credentialVersion" = $2 WHERE id = $1',
      [adminId, initialRecovery.target.credentialVersion]);
    assert.equal(JSON.stringify(await recoverySnapshot()) === JSON.stringify(initialRecovery), true);

    step = 'committed offline recovery and explicit disclosure';
    await disconnectRecoveryFixture();
    proc = recover();
    await identify(proc);
    await approve(proc);
    await waitFor(() => proc.stdout.includes('Type REVEAL TEMPORARY PASSWORD'), 'explicit reveal prompt');
    assert.equal(/^Temporary password:/m.test(proc.stdout), false);
    assert.equal(proc.stdout.includes('Recovery committed'), true);
    await reveal(proc);
    await expectExit(proc, 0, 'Temporary password: ', { closeInput: false });
    const issued = /^Temporary password: ([A-Za-z0-9]{24})\r?$/m.exec(proc.stdout)?.[1];
    assert.equal(typeof issued, 'string');
    await connectRecoveryFixture();
    const recovered = await recoverySnapshot();
    assert.deepEqual(optionalData(recovered.target), optionalData(initialRecovery.target));
    for (const field of ['roles', 'grants', 'contacts', 'addresses']) assert.deepEqual(recovered[field], initialRecovery[field]);
    assert.equal(recovered.target.credentialVersion, initialRecovery.target.credentialVersion + 1);
    assert.equal(recovered.target.mustChangePassword, true);
    assert.equal(recovered.sessions, 0);
    assert.equal(await verify(recovered.target.password, issued), true);
    assert.equal(await verify(recovered.target.password, nextPassword), false);
    assert.equal(recovered.recovery.length, 1);
    const [event] = recovered.recovery;
    assert.equal(event.actorUserId, null);
    assert.equal(event.entityId, String(adminId));
    assert.equal(event.diff.details.targetUserId, adminId);
    assert.equal(event.diff.details.operator.databaseUser, 'postgres');
    assert.equal(Boolean(event.diff.details.operator.osUser && event.diff.details.operator.host), true);
    assert.equal(proc.stdout.includes(event.correlationId), true);
    assert.equal(JSON.stringify(event).includes(issued), false);

    step = 'offline recovery session lifecycle';
    const recoveryBackend = await startBackend();
    const previousCookie = rotatedSignIn.headers.get('set-cookie').split(';')[0];
    const bearer = token => ({ authorization: `Bearer ${token}` });
    const signInAgain = (candidate, agent) => fetch(base + '/api/session/sign-in', {
      method: 'POST', headers: { 'content-type': 'application/json', 'user-agent': agent },
      body: JSON.stringify({ userName: login, password: candidate }),
    });
    assert.equal((await fetch(base + '/api/auth/permissions', { headers: bearer(rotatedSession.token) })).status, 401);
    assert.equal((await fetch(base + '/api/session/refresh', { method: 'POST', headers: { cookie: previousCookie } })).status, 401);
    assert.equal((await signInAgain(nextPassword, 'synthetic-recovery-old')).status, 401);
    const temporarySignIn = await signInAgain(issued, 'synthetic-recovery-issued');
    assert.equal(temporarySignIn.status, 200);
    const restrictedSession = (await temporarySignIn.json()).data;
    assert.equal(restrictedSession.user.mustChangePassword, true);
    assert.equal((await fetch(base + '/api/auth/permissions', { headers: bearer(restrictedSession.token) })).status, 403);
    const finalPassword = 'Synthetic8-' + secret();
    assert.equal((await fetch(base + '/api/session/password', {
      method: 'PATCH', headers: { ...bearer(restrictedSession.token), 'content-type': 'application/json',
        'x-forwarded-for': '192.0.2.47' },
      body: JSON.stringify({ currentPassword: issued, newPassword: finalPassword }),
    })).status, 200);
    const restored = await signInAgain(finalPassword, 'synthetic-recovery-restored');
    assert.equal(restored.status, 200);
    const restoredSession = (await restored.json()).data;
    assert.equal(restoredSession.user.mustChangePassword, false);
    assert.equal((await fetch(base + '/api/auth/permissions', { headers: bearer(restoredSession.token) })).status, 200);
    await stopBackend(recoveryBackend);

    step = 'restricted target and lost offline disclosure';
    await client.query(`UPDATE users SET "isRestricted" = true, "causeOfRestriction" = 'Synthetic restriction',
      "dateOfRestriction" = now(), "failedLoginCount" = 2, "lockedUntil" = now() + interval '2 minutes'
      WHERE id = $1`, [adminId]);
    const beforeRestricted = await recoverySnapshot();
    await disconnectRecoveryFixture();
    proc = recover();
    await identify(proc);
    await approve(proc);
    await reveal(proc, 'DO NOT REVEAL');
    await noDisclosure(proc, 'Recovery committed without confirmed disclosure');
    await connectRecoveryFixture();
    const afterRestricted = await recoverySnapshot();
    assert.deepEqual(optionalData(afterRestricted.target), optionalData(beforeRestricted.target));
    assert.equal(afterRestricted.target.credentialVersion, beforeRestricted.target.credentialVersion + 1);
    assert.equal(afterRestricted.target.mustChangePassword, true);
    assert.equal(afterRestricted.sessions, 0);
    assert.equal(afterRestricted.recovery.length, 2);

    step = 'deliberate offline repeat after lost disclosure';
    await disconnectRecoveryFixture();
    proc = recover();
    await identify(proc);
    await approve(proc);
    await reveal(proc);
    await expectExit(proc, 0, 'Temporary password: ', { closeInput: false });
    const replacementIssued = /^Temporary password: ([A-Za-z0-9]{24})\r?$/m.exec(proc.stdout)?.[1];
    assert.equal(typeof replacementIssued, 'string');
    await connectRecoveryFixture();
    const repeated = await recoverySnapshot();
    assert.equal(repeated.target.credentialVersion, afterRestricted.target.credentialVersion + 1);
    assert.deepEqual(optionalData(repeated.target), optionalData(afterRestricted.target));
    assert.equal(repeated.recovery.length, 3);
    assert.equal(await verify(repeated.target.password, replacementIssued), true);
    assert.equal(await verify(afterRestricted.target.password, replacementIssued), false);
    const restrictedBackend = await startBackend();
    assert.equal((await signInAgain(replacementIssued, 'synthetic-recovery-restricted')).status, 423);
    await stopBackend(restrictedBackend);
    console.log('Verified offline recovery identity, quiescence, concurrency, rollback, audit attribution, disclosure, restriction and session lifecycle.');
    await verifyBlocking(adminId, ordinary, replacementIssued);
  } catch (error) {
    const trace = error?.stack?.split('\n') ?? [];
    const location = trace.find(line => /\bat runPrivilegedBlocking .*privileged-blocking\.mjs:\d+:\d+\)/.test(line)) ??
      trace.find(line => /\bat .*deployment\.mjs:\d+:\d+\)?\s*$/.test(line));
    const timeout = error instanceof FixtureTimeout ? ' ' + error.message + '.' : '';
    throw new Error(`Verification failed during ${step}.${timeout}${location ? '\n' + location : ''}`);
  } finally {
    const active = [...children];
    for (const child of active) child.kill();
    await Promise.all(active.map((child) => child.exitCode === null
      ? new Promise((resolve) => child.once('close', resolve))
      : undefined));
    await client?.end();
    await maintenance?.end();
    if (started) await runQuiet(join(tools, 'pg_ctl.exe'), ['-D', data, '-m', 'fast', '-w', '-t', '240', 'stop']);
    const resolvedRoot = await realpath(root);
    assert.equal(dirname(resolvedRoot), await realpath(tmpdir()));
    await rm(resolvedRoot, { recursive: true, force: true });
  }
}

await main();
