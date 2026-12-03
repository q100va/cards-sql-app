import assert from 'node:assert/strict';
import { connect, createServer } from 'node:net';
import { hostname, userInfo } from 'node:os';

const reason = 'SYNTHETIC_PRIVATE_BLOCK_REASON';
const databaseError = 'SYNTHETIC_PRIVATE_BLOCK_SQL';
const eventName = 'privileged_account_blocked';

export async function runPrivilegedBlocking({
  launch, prompt, expectExit, env, endpoint, base, startBackend, stopBackend, withFixture,
  adminId, login, ordinary, password,
}) {
  const block = (overrides = {}, interactive = true, args = []) => launch([
    ...(interactive ? ['--import', './server/tests/bootstrap/terminal-shim.mjs'] : []),
    'server/scripts/block-privileged-user.mjs', ...args,
  ], { ...env, PASSWORD_PEPPER: '', ...overrides });
  const outcome = async (candidate, message, status = 1) => {
    await expectExit(candidate, status, message, { closeInput: false });
    const output = candidate.stdout + candidate.stderr;
    for (const value of [reason, databaseError, password, 'Temporary password:']) {
      assert.equal(output.includes(value), false, 'Blocking output contained sensitive test data.');
    }
  };
  const confirmDatabase = async (candidate, targetEndpoint = endpoint, writers = 'WRITERS STOPPED') => {
    await prompt(candidate, 'Retype the target host:port/database: ', targetEndpoint + '\r');
    await prompt(candidate, 'Type WRITERS STOPPED: ', writers + '\r');
  };
  async function identify(candidate, id = adminId, username = login) {
    await confirmDatabase(candidate);
    await prompt(candidate, 'Retype the connected PostgreSQL address: ', '127.0.0.1\r');
    await prompt(candidate, 'Exact target user ID: ', id + '\r');
    await prompt(candidate, 'Exact target username: ', username + '\r');
  }
  async function prepare(candidate, alternateConfirmation = 'ALTERNATE ADMIN VERIFIED') {
    await identify(candidate);
    await prompt(candidate, 'Restriction reason (hidden): ', `  ${reason}  \r`);
    await prompt(candidate, 'Type ALTERNATE ADMIN VERIFIED: ', alternateConfirmation + '\r');
  }
  const confirm = (candidate, phrase = 'BLOCK PRIVILEGED ACCOUNT') =>
    prompt(candidate, 'Type BLOCK PRIVILEGED ACCOUNT to proceed: ', phrase + '\r');
  const snapshot = () => withFixture(async client => (await client.query(`
    SELECT (SELECT to_jsonb(u) FROM users u WHERE id = $1) AS target,
      (SELECT jsonb_agg(to_jsonb(u) ORDER BY id) FROM users u WHERE id <> $1) AS others,
      (SELECT jsonb_agg(to_jsonb(r) ORDER BY id) FROM roles r) AS roles,
      (SELECT jsonb_agg(to_jsonb(p) ORDER BY id) FROM "role-permissions" p) AS grants,
      (SELECT jsonb_agg(to_jsonb(c) ORDER BY id) FROM "user-contacts" c) AS contacts,
      (SELECT jsonb_agg(to_jsonb(a) ORDER BY id) FROM "user-addresses" a) AS addresses,
      (SELECT jsonb_agg(to_jsonb(s) ORDER BY id) FROM "user-searches" s) AS search,
      (SELECT jsonb_agg(to_jsonb(n) ORDER BY id) FROM "user-outdated-names" n) AS names,
      (SELECT jsonb_agg(to_jsonb(s) ORDER BY id) FROM "volunteer-subscriptions" s) AS subscriptions,
      (SELECT jsonb_agg(to_jsonb(c) ORDER BY id) FROM "volunteer-cooperations" c) AS cooperations,
      (SELECT jsonb_agg(to_jsonb(o) ORDER BY id) FROM orders o) AS orders,
      (SELECT jsonb_agg(to_jsonb(r) ORDER BY id) FROM refresh_tokens r WHERE "userId" <> $1) AS otherSessions,
      (SELECT count(*)::int FROM refresh_tokens WHERE "userId" = $1) AS sessions,
      (SELECT jsonb_agg(to_jsonb(a) ORDER BY id) FROM audit_logs a WHERE diff->>'event' = $2) AS events
  `, [adminId, eventName])).rows[0]);
  const unchanged = async before =>
    assert.equal(JSON.stringify(await snapshot()) === JSON.stringify(before), true, 'Blocking changed fixture state.');

  await outcome(block({ NODE_ENV: 'development' }, false), 'NODE_ENV must be production');
  await outcome(block({}, false), 'interactive terminal');
  await outcome(block({}, true, ['unexpected']), 'accepts no command-line arguments');
  await outcome(block({ DATABASE_URL: 'not-a-postgres-url' }), 'DATABASE_URL');
  let candidate = block();
  await prompt(candidate, 'Retype the target host:port/database: ', 'incorrect\r');
  await outcome(candidate, 'Cancelled.');
  candidate = block();
  await confirmDatabase(candidate, endpoint, 'CANCEL');
  await outcome(candidate, 'Cancelled.');

  // PostgreSQL reports its own listener port, which differs from this test
  // relay's advertised port. Only the verified disposable cluster is used.
  const configuredDb = new URL(env.DATABASE_URL);
  const databasePort = Number(configuredDb.port);
  const sockets = new Set();
  const relay = createServer(upstream => {
    const database = connect(databasePort, '127.0.0.1');
    for (const socket of [upstream, database]) {
      sockets.add(socket);
      socket.on('error', () => socket.destroy());
      socket.on('close', () => sockets.delete(socket));
    }
    upstream.pipe(database).pipe(upstream);
  });
  await new Promise((resolve, reject) => relay.once('error', reject).listen(0, '127.0.0.1', resolve));
  try {
    configuredDb.port = String(relay.address().port);
    candidate = block({ DATABASE_URL: configuredDb.href });
    await confirmDatabase(candidate, configuredDb.host + configuredDb.pathname);
    await outcome(candidate, 'Connected database does not match the confirmed endpoint');
  } finally {
    for (const socket of sockets) socket.destroy();
    await new Promise(resolve => relay.close(resolve));
  }
  await withFixture(async () => {
    const busy = block();
    await confirmDatabase(busy);
    await outcome(busy, 'Database is not quiescent');
  });

  await withFixture(client => client.query(`
    UPDATE users SET "isRestricted" = false, "causeOfRestriction" = NULL, "dateOfRestriction" = NULL,
      "mustChangePassword" = false, "lockedUntil" = NULL, "failedLoginCount" = 0 WHERE id = $1
  `, [adminId]));
  const baseState = await snapshot();
  for (const [id, name, message] of [
    [adminId, login.toUpperCase(), 'Target identity does not match'],
    [2147483647, login, 'Target identity does not match'],
    [0, login, 'Enter the exact target user ID and username'],
    [ordinary.id, 'synthetic-ordinary', 'Target is not a verified Administrator'],
    [adminId, login, 'No other eligible administrator'],
  ]) {
    candidate = block();
    await identify(candidate, id, name);
    await outcome(candidate, message);
  }
  await unchanged(baseState);

  const alternativeId = await withFixture(async client => (await client.query(`
    INSERT INTO users ("userName", password, "firstName", "lastName", "dateOfStart",
      "roleId", "isRestricted", "mustChangePassword", "createdAt", "updatedAt")
    SELECT 'synthetic-alternative-admin', password, 'Synthetic', 'Alternate', "dateOfStart",
      "roleId", true, false, now(), now() FROM users WHERE id = $1 RETURNING id
  `, [adminId])).rows[0].id);
  for (const fields of [
    '"isRestricted" = true, "mustChangePassword" = false',
    '"isRestricted" = false, "mustChangePassword" = true',
  ]) {
    await withFixture(client => client.query('UPDATE users SET ' + fields + ' WHERE id = $1', [alternativeId]));
    candidate = block();
    await identify(candidate);
    await outcome(candidate, 'No other eligible administrator');
  }
  await withFixture(client => client.query('UPDATE users SET "mustChangePassword" = false WHERE id = $1', [alternativeId]));

  for (const [setup, cleanup] of [
    [`INSERT INTO roles (name, description, "createdAt", "updatedAt")
      VALUES ('administrator', 'Synthetic ambiguous role', now(), now())`,
    "DELETE FROM roles WHERE name = 'administrator'"],
    [`UPDATE "role-permissions" SET access = false
      WHERE name = 'EDIT_ROLE' AND "roleId" = (SELECT id FROM roles WHERE name = 'Administrator')`,
    `UPDATE "role-permissions" SET access = true
      WHERE name = 'EDIT_ROLE' AND "roleId" = (SELECT id FROM roles WHERE name = 'Administrator')`],
  ]) {
    await withFixture(client => client.query(setup));
    candidate = block();
    await identify(candidate);
    await outcome(candidate, 'Administrator identity could not be verified');
    await withFixture(client => client.query(cleanup));
  }
  const backend = await startBackend();
  const signIn = (userName, agent) => fetch(base + '/api/session/sign-in', {
    method: 'POST', headers: { 'content-type': 'application/json', 'user-agent': agent },
    body: JSON.stringify({ userName, password }),
  });
  const access = token => fetch(base + '/api/auth/permissions', { headers: { authorization: 'Bearer ' + token } });
  const targetSignIn = await signIn(login, 'synthetic-offline-block-target');
  const alternateSignIn = await signIn('synthetic-alternative-admin', 'synthetic-offline-block-alternate');
  assert.equal(targetSignIn.status, 200);
  assert.equal(alternateSignIn.status, 200);
  const { data: { token } } = await targetSignIn.json();
  const { data: { token: alternateToken } } = await alternateSignIn.json();
  const cookie = targetSignIn.headers.get('set-cookie').split(';')[0];
  assert.equal((await access(token)).status, 200);
  await stopBackend(backend);
  await withFixture(async client => {
    await client.query('UPDATE users SET "mustChangePassword" = true, comment = $2 WHERE id = $1',
      [adminId, 'Synthetic private profile note']);
    await client.query(`
      INSERT INTO "user-outdated-names" ("userId", "firstName", "lastName", "createdAt", "updatedAt")
      VALUES ($1, 'Synthetic', 'History', now(), now())
    `, [adminId]);
    const { rows: [volunteer] } = await client.query(`
      INSERT INTO volunteers ("firstName", "dateOfStart", "createdAt", "updatedAt")
      VALUES ('Synthetic', now(), now(), now()) RETURNING id
    `);
    await client.query(`
      INSERT INTO "volunteer-subscriptions" ("userId", "volunteerId", "createdAt", "updatedAt")
      VALUES ($1, $2, now(), now())
    `, [adminId, volunteer.id]);
  });
  const before = await snapshot();
  assert.equal(before.sessions > 0, true);
  assert.equal(before.target.mustChangePassword, true);

  for (const [input, message] of [
    ['\r', 'Enter a valid restriction reason'], ['short\x1b[31mreason\r', 'unsupported characters'],
    ['x'.repeat(501) + '\r', 'exceeds its limit'], ['\x03', 'Cancelled.'],
  ]) {
    candidate = block();
    await identify(candidate);
    await prompt(candidate, 'Restriction reason (hidden): ', input);
    await outcome(candidate, message);
  }
  candidate = block();
  await prepare(candidate, 'CANCEL');
  await outcome(candidate, 'Cancelled.');
  candidate = block();
  await prepare(candidate);
  await confirm(candidate, 'CANCEL');
  await outcome(candidate, 'Cancelled.');
  await unchanged(before);
  console.log('Verified blocker operator safeguards, target policy and cancellation.');

  candidate = block();
  await prepare(candidate);
  await withFixture(async client => {
    await client.query('BEGIN');
    try {
      await client.query('LOCK TABLE users IN ROW EXCLUSIVE MODE');
      await confirm(candidate);
      await outcome(candidate, 'A blocking table is in use');
    } finally {
      await client.query('ROLLBACK');
    }
  });
  await unchanged(before);

  for (const [mutate, restore, id, message] of [
    ['"credentialVersion" = "credentialVersion" + 1', '"credentialVersion" = "credentialVersion" - 1',
      adminId, 'Target changed while awaiting confirmation'],
    ['"mustChangePassword" = true', '"mustChangePassword" = false',
      alternativeId, 'No other eligible administrator'],
  ]) {
    candidate = block();
    await prepare(candidate);
    await withFixture(client => client.query('UPDATE users SET ' + mutate + ' WHERE id = $1', [id]));
    await confirm(candidate);
    await outcome(candidate, message);
    await withFixture(client => client.query('UPDATE users SET ' + restore + ' WHERE id = $1', [id]));
    await unchanged(before);
  }

  for (const [table, hook, message] of [
    ['users', 'BEFORE UPDATE', 'Unexpected blocking failure'],
    ['refresh_tokens', 'BEFORE DELETE', 'Unexpected blocking failure'],
    ['audit_logs', 'BEFORE INSERT', 'Unexpected blocking failure'],
    ['audit_logs', 'AFTER INSERT', 'Blocking outcome is uncertain'],
  ]) {
    const deferred = hook === 'AFTER INSERT';
    await withFixture(client => client.query(`
      CREATE OR REPLACE FUNCTION fail_block_fixture() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION '${databaseError}'; END $$;
      CREATE ${deferred ? 'CONSTRAINT ' : ''}TRIGGER block_fixture ${hook} ON ${table}
        ${deferred ? 'DEFERRABLE INITIALLY DEFERRED ' : ''}FOR EACH ROW EXECUTE FUNCTION fail_block_fixture()
    `));
    candidate = block();
    await prepare(candidate);
    await confirm(candidate);
    await outcome(candidate, message);
    await withFixture(client => client.query(`DROP TRIGGER block_fixture ON ${table}`));
    await unchanged(before);
  }
  console.log('Verified blocker concurrent writers, stale state, rollback and uncertain-outcome diagnostics.');

  const earliest = Date.now();
  candidate = block();
  await prepare(candidate);
  await confirm(candidate);
  await outcome(candidate, 'Blocking committed (audit reference', 0);
  const blocked = await snapshot();
  const preserve = ({ isRestricted, causeOfRestriction, dateOfRestriction, credentialVersion, updatedAt, ...fields }) => fields;
  assert.equal(JSON.stringify(preserve(blocked.target)) === JSON.stringify(preserve(before.target)), true);
  for (const key of Object.keys(before).filter(key => !['target', 'sessions', 'events'].includes(key))) {
    assert.equal(JSON.stringify(blocked[key]) === JSON.stringify(before[key]), true, 'Unexpected change in ' + key);
  }
  assert.equal(blocked.target.isRestricted, true);
  assert.equal(blocked.target.causeOfRestriction === reason, true);
  const date = +new Date(blocked.target.dateOfRestriction);
  assert.equal(date >= earliest && date <= Date.now(), true);
  assert.equal(blocked.target.credentialVersion, before.target.credentialVersion + 1);
  assert.equal(blocked.sessions, 0);
  assert.equal(blocked.events.length, 1);
  const [audit] = blocked.events;
  const correlation = /Blocking committed \(audit reference ([\da-f-]+)\)/.exec(candidate.stdout)?.[1];
  assert.equal(audit.correlationId, correlation);
  assert.equal(audit.action, 'auth');
  assert.equal(audit.model, 'session');
  assert.equal(audit.entityId, String(adminId));
  assert.equal(audit.actorUserId, null);
  assert.deepEqual(audit.diff, {
    event: eventName,
    details: { outcome: 'success', targetUserId: adminId, operator: { osUser: userInfo().username, host: hostname(), databaseUser: 'postgres' } },
  });

  candidate = block();
  await identify(candidate);
  await outcome(candidate, 'Target account is already restricted.');
  await unchanged(blocked);
  const restarted = await startBackend();
  assert.equal((await access(token)).status, 401);
  assert.equal((await fetch(base + '/api/session/refresh', { method: 'POST', headers: { cookie } })).status, 401);
  assert.equal((await signIn(login, 'synthetic-offline-block-denied')).status, 423);
  assert.equal((await access(alternateToken)).status, 200);
  await stopBackend(restarted);
  console.log('Verified one atomic offline block, preserved account data, repeat refusal, attributed audit and denied credentials.');
}
