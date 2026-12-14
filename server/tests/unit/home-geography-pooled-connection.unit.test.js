import { EventEmitter } from 'node:events';
import { jest } from '@jest/globals';

let client;
let driverOptions;
const setReadOnly = "SET SESSION default_transaction_read_only = 'on'";
const begin = 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY';

class SyntheticClient extends EventEmitter {
  constructor(options) {
    super();
    driverOptions = options;
    Object.assign(this, client);
  }
}

const resolve = jest.fn(async () => ({ resolved: [], unresolved: [] }));
jest.unstable_mockModule('pg', () => ({ default: { Client: SyntheticClient } }));
jest.unstable_mockModule('../../import/resolve-home-geography.js', () => ({ resolveHomeGeography: resolve }));
const { parseNeonDiagnosticsConnection, runHomeGeographyDiagnostics } = await import('../../import/run-home-geography-diagnostics.js');

const pooledHost = 'ep-fixture-pooler.us-east-1.aws.neon.tech';
const pooled = parseNeonDiagnosticsConnection(
  `postgresql://fixture:fixture@${pooledHost}/neondb?sslmode=require&channel_binding=require`, pooledHost,
);
const identity = { database: 'neondb', isolation: 'repeatable read', readOnly: 'on', defaultReadOnly: 'on', backendPid: 123 };
const transactionState = { mode: 'on', isolation: 'repeatable read', defaultReadOnly: 'on', backendPid: 123 };

function queryResponse(overrides = {}) {
  return async sql => {
    if (sql.startsWith('SELECT current_database')) return { rows: [{ ...identity, ...overrides.initial }] };
    if (sql.startsWith('SELECT id, name')) return { rows: [{ id: 143, name: 'Russia', isRestricted: false }] };
    if (sql.startsWith("SELECT current_setting('transaction_read_only') AS mode")) {
      return { rows: [{ ...transactionState, ...overrides.final }] };
    }
    return { rows: [] };
  };
}

beforeEach(() => {
  const connection = new EventEmitter();
  connection.stream = { encrypted: true, authorized: true };
  client = {
    connection,
    connect: jest.fn(async () => connection.emit('authenticationSASL', { mechanisms: ['SCRAM-SHA-256-PLUS'] })),
    query: jest.fn(queryResponse()),
    end: jest.fn(async () => {}),
  };
});

test('uses the pooled hostname with certificate verification and verifies one read-only backend throughout', async () => {
  const run = await runHomeGeographyDiagnostics(pooled, []);
  expect(driverOptions).toMatchObject({ host: pooled.host, ssl: { rejectUnauthorized: true }, enableChannelBinding: true });
  expect(run.connection).toMatchObject({
    endpoint: pooled.host, endpointType: 'pooled', database: 'neondb', readOnly: 'on',
    defaultReadOnly: 'on', isolation: 'repeatable read',
  });
  expect(client.query.mock.calls.map(([sql]) => sql).slice(0, 2)).toEqual([setReadOnly, begin]);
  expect(client.query).toHaveBeenLastCalledWith('ROLLBACK');
  expect(client.end).toHaveBeenCalledTimes(1);
});

test('reports an incompatible pooled endpoint when it rejects the read-only session setting', async () => {
  client.query.mockRejectedValueOnce(Object.assign(new Error('synthetic sensitive detail'), { code: '0A000' }));
  await expect(runHomeGeographyDiagnostics(pooled, [])).rejects.toThrow(new Error('UNSUPPORTED_POOLED_ENDPOINT'));
  expect(client.query).toHaveBeenCalledTimes(1);
  expect(resolve).not.toHaveBeenCalled();
  expect(client.end).toHaveBeenCalledTimes(1);
});

test('preserves an unsupported pooled transaction diagnostic even if rollback also fails', async () => {
  client.query.mockImplementation(async sql => {
    if (sql === begin) throw Object.assign(new Error('synthetic unsupported transaction'), { code: '0A000' });
    if (sql === 'ROLLBACK') throw new Error('synthetic rollback failure');
  });
  await expect(runHomeGeographyDiagnostics(pooled, [])).rejects.toThrow(new Error('UNSUPPORTED_POOLED_ENDPOINT'));
  expect(resolve).not.toHaveBeenCalled();
  expect(client.query).toHaveBeenLastCalledWith('ROLLBACK');
  expect(client.end).toHaveBeenCalledTimes(1);
});

test('rejects a pooled endpoint that does not retain the session read-only default', async () => {
  client.query.mockImplementation(queryResponse({ initial: { defaultReadOnly: 'off' } }));
  await expect(runHomeGeographyDiagnostics(pooled, [])).rejects.toThrow(new Error('UNSUPPORTED_POOLED_ENDPOINT'));
  expect(resolve).not.toHaveBeenCalled();
  expect(client.query).toHaveBeenLastCalledWith('ROLLBACK');
  expect(client.end).toHaveBeenCalledTimes(1);
});

test('rejects a pooled endpoint that changes backend within the transaction', async () => {
  client.query.mockImplementation(queryResponse({ final: { backendPid: 456 } }));
  await expect(runHomeGeographyDiagnostics(pooled, [])).rejects.toThrow(new Error('UNSUPPORTED_POOLED_ENDPOINT'));
  expect(client.query).toHaveBeenLastCalledWith('ROLLBACK');
  expect(client.end).toHaveBeenCalledTimes(1);
});

test('rejects an unexpected server-side database even on a syntactically valid Neon endpoint', async () => {
  client.query.mockImplementation(queryResponse({ initial: { database: 'cards' } }));
  await expect(runHomeGeographyDiagnostics(pooled, [])).rejects.toThrow(new Error('UNEXPECTED_DATABASE_NAME'));
  expect(resolve).not.toHaveBeenCalled();
  expect(client.query).toHaveBeenLastCalledWith('ROLLBACK');
  expect(client.end).toHaveBeenCalledTimes(1);
});

test('rejects a pooled endpoint that does not offer required channel binding before issuing SQL', async () => {
  client.connect.mockImplementation(async () => client.connection.emit('authenticationSASL', { mechanisms: ['SCRAM-SHA-256'] }));
  await expect(runHomeGeographyDiagnostics(pooled, [])).rejects.toThrow(new Error('CHANNEL_BINDING_UNVERIFIED'));
  expect(client.query).not.toHaveBeenCalled();
  expect(client.end).toHaveBeenCalledTimes(1);
});

test('rejects an unverified TLS peer without issuing SQL', async () => {
  client.connection.stream.authorized = false;
  await expect(runHomeGeographyDiagnostics(pooled, [])).rejects.toThrow(new Error('TLS_UNVERIFIED'));
  expect(client.query).not.toHaveBeenCalled();
  expect(client.end).toHaveBeenCalledTimes(1);
});
