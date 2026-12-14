import { Readable } from 'node:stream';
import {
  parseNeonDiagnosticsConnection, readDiagnosticsConnection, safeDiagnosticCode,
} from '../../import/run-home-geography-diagnostics.js';

const directHost = 'ep-fixture.us-east-1.aws.neon.tech';
const pooledHost = 'ep-fixture-pooler.us-east-1.aws.neon.tech';
const syntheticUri = `postgresql://fixture%40role:synthetic%3Afixture@${directHost}/neondb`;

test('reads a single connection from stdin and clears the input buffers', async () => {
  const first = Buffer.from(syntheticUri.slice(0, 50));
  const second = Buffer.from(syntheticUri.slice(50));
  expect(await readDiagnosticsConnection(Readable.from([first, second]), directHost)).toEqual({
    host: directHost,
    port: 5432,
    database: 'neondb',
    user: 'fixture@role',
    password: 'synthetic:fixture',
    endpointType: 'direct',
    requireChannelBinding: false,
  });
  expect(first.every(byte => byte === 0)).toBe(true);
  expect(second.every(byte => byte === 0)).toBe(true);
});

test('accepts direct Neon endpoints with an explicit port and a percent-encoded database name', () => {
  const uri = syntheticUri.replace('.tech/neondb', '.tech:5432/n%65ondb');
  expect(parseNeonDiagnosticsConnection(uri + '?sslmode=verify-full&channel_binding=prefer', directHost)).toMatchObject({
    host: directHost, database: 'neondb', port: 5432,
    endpointType: 'direct', requireChannelBinding: false,
  });
});

test('keeps the documented Neon pooled hostname and retains required channel binding', () => {
  const host = 'ep-fixture-pooler.c-2.us-east-1.aws.neon.tech';
  const uri = syntheticUri.replace(directHost, host);
  expect(parseNeonDiagnosticsConnection(uri + '?sslmode=require&channel_binding=require', host)).toMatchObject({
    host, database: 'neondb', port: 5432,
    endpointType: 'pooled', requireChannelBinding: true,
  });
});

test('matches the approved DNS hostname case-insensitively', () => {
  expect(parseNeonDiagnosticsConnection(syntheticUri, directHost.toUpperCase()).host).toBe(directHost);
});

test.each([
  ['missing pin', undefined],
  ['full URI', syntheticUri],
  ['hostname with a port', `${directHost}:5432`],
  ['hostname with a newline', `${directHost}\n`],
  ['non-compute Neon hostname', 'console.neon.tech'],
])('rejects an invalid approved endpoint (%s)', (_label, expectedEndpoint) => {
  expect(() => parseNeonDiagnosticsConnection(syntheticUri, expectedEndpoint)).toThrow(/^INVALID_APPROVED_ENDPOINT$/);
});

test.each([
  ['another Neon compute', syntheticUri.replace('ep-fixture.', 'ep-other.'), directHost],
  ['same compute label in another region', syntheticUri.replace('us-east-1.', 'us-west-2.'), directHost],
  ['unapproved pooled hostname', syntheticUri.replace(directHost, pooledHost), directHost],
  ['unapproved direct hostname', syntheticUri, pooledHost],
])('rejects %s even when the database is neondb', (_label, uri, expectedEndpoint) => {
  expect(() => parseNeonDiagnosticsConnection(uri, expectedEndpoint)).toThrow(/^UNEXPECTED_NEON_ENDPOINT$/);
});

test.each([
  ['different database on direct endpoint', syntheticUri.replace('/neondb', '/cards'), 'UNEXPECTED_DATABASE_NAME'],
  ['different database on pooled endpoint', syntheticUri.replace(directHost, pooledHost).replace('/neondb', '/cards'), 'UNEXPECTED_DATABASE_NAME', pooledHost],
  ['absent database', syntheticUri.replace('/neondb', ''), 'UNEXPECTED_DATABASE_NAME'],
  ['case mismatch in database', syntheticUri.replace('/neondb', '/Neondb'), 'UNEXPECTED_DATABASE_NAME'],
  ['malformed database encoding', syntheticUri.replace('/neondb', '/n%ZZondb'), 'UNEXPECTED_DATABASE_NAME'],
  ['suffix lookalike', syntheticUri.replace('.neon.tech', '.neon.tech.example.test'), 'INVALID_NEON_HOSTNAME'],
  ['missing compute subdomain', syntheticUri.replace('ep-fixture.us-east-1.aws.', ''), 'INVALID_NEON_HOSTNAME'],
  ['IP address', syntheticUri.replace('ep-fixture.us-east-1.aws.neon.tech', '127.0.0.1'), 'INVALID_NEON_HOSTNAME'],
  ['invalid DNS label', syntheticUri.replace('ep-fixture.', '-fixture.'), 'INVALID_NEON_HOSTNAME'],
  ['nonstandard port', syntheticUri.replace('/neondb', ':5433/neondb'), 'UNEXPECTED_PORT'],
  ['nonstandard port on pooled endpoint', syntheticUri.replace(directHost, pooledHost).replace('/neondb', ':6432/neondb'), 'UNEXPECTED_PORT', pooledHost],
  ['unsupported scheme', syntheticUri.replace('postgresql:', 'https:'), 'UNSUPPORTED_URL_SCHEME'],
  ['another unsupported scheme', syntheticUri.replace('postgresql:', 'jdbc:postgresql:'), 'UNSUPPORTED_URL_SCHEME'],
  ['absent password', syntheticUri.replace('synthetic%3Afixture', ''), 'INVALID_TARGET_CREDENTIALS'],
  ['absent role', syntheticUri.replace('fixture%40role', ''), 'INVALID_TARGET_CREDENTIALS'],
  ['invalid credential percent encoding', syntheticUri.replace('synthetic%3Afixture', 'fixture%ZZ'), 'INVALID_TARGET_CREDENTIALS'],
  ['encoded control character in a credential', syntheticUri.replace('synthetic%3Afixture', 'fixture%00'), 'INVALID_TARGET_CREDENTIALS'],
  ['fragment', syntheticUri + '#fixture', 'UNSUPPORTED_URL_FRAGMENT'],
  ['empty fragment', syntheticUri + '#', 'UNSUPPORTED_URL_FRAGMENT'],
])('classifies %s without including the target in the diagnostic', (_label, uri, code, expectedEndpoint = directHost) => {
  expect(() => parseNeonDiagnosticsConnection(uri, expectedEndpoint)).toThrow(new Error(code));
});

test.each([
  'host=localhost',
  'port=5433',
  'dbname=fixture',
  'options=-c%20default_transaction_read_only%3Doff',
  'sslmode=disable',
  'sslmode=prefer',
  'sslmode=verify-full&sslmode=require',
  'channel_binding=disable',
  'channel_binding=prefer&%63hannel_binding=require',
])('rejects unsupported or duplicate connection parameters (%s)', query => {
  expect(() => parseNeonDiagnosticsConnection(syntheticUri + '?' + query, directHost)).toThrow(new Error('UNSUPPORTED_CONNECTION_PARAMETERS'));
});

test('bounds stdin and leaves only a static error on invalid input', async () => {
  const oversized = Buffer.alloc(16 * 1024 + 1, 0x61);
  await expect(readDiagnosticsConnection(Readable.from([oversized]), directHost)).rejects.toThrow(/^INPUT_INVALID$/);
  expect(oversized.every(byte => byte === 0)).toBe(true);
  await expect(readDiagnosticsConnection(Readable.from([Buffer.from([0xff])]), directHost)).rejects.toThrow(/^INPUT_INVALID$/);
});

test('reports only allowlisted error codes, without stack, message or driver errors', () => {
  expect(safeDiagnosticCode({ code: '28P01', message: syntheticUri, stack: syntheticUri })).toBe('28P01');
  expect(safeDiagnosticCode({ code: 'UNEXPECTED_DATABASE_NAME', message: syntheticUri })).toBe('UNEXPECTED_DATABASE_NAME');
  expect(safeDiagnosticCode({ code: 'UNEXPECTED_NEON_ENDPOINT', message: syntheticUri })).toBe('UNEXPECTED_NEON_ENDPOINT');
  expect(safeDiagnosticCode({ code: syntheticUri, message: syntheticUri })).toBe('DIAGNOSTIC_FAILED');
});
