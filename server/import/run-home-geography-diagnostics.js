import { performance } from 'node:perf_hooks';
import { checkServerIdentity } from 'node:tls';
import pg from 'pg';
import { QueryTypes, Sequelize } from 'sequelize';
import CountryModel from '../models/country.js';
import DistrictModel from '../models/district.js';
import HomeAddressModel from '../models/home-address.js';
import LocalityModel from '../models/locality.js';
import RegionModel from '../models/region.js';
import { normalizeToponymName } from '../controllers/correct-toponym-name.js';
import { resolveHomeGeography } from './resolve-home-geography.js';

const inputLimit = 16 * 1024;
const neonDatabase = 'neondb';
const countries = new Set(['россия', 'российская федерация', 'russia']);
const neonHostname = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+neon\.tech$/;
const tlsModes = new Set(['require', 'verify-ca', 'verify-full']);
const channelBindingModes = new Set(['prefer', 'require']);
const unsupportedSessionCodes = new Set(['0A000', '25001', '42601', '08P01']);
const safeCodes = new Set([
  'INPUT_INVALID', 'UNSUPPORTED_URL_SCHEME', 'INVALID_NEON_HOSTNAME', 'UNSUPPORTED_POOLED_ENDPOINT',
  'INVALID_APPROVED_ENDPOINT', 'UNEXPECTED_NEON_ENDPOINT',
  'UNEXPECTED_DATABASE_NAME', 'UNEXPECTED_PORT', 'UNSUPPORTED_CONNECTION_PARAMETERS',
  'INVALID_TARGET_CREDENTIALS', 'UNSUPPORTED_URL_FRAGMENT', 'TLS_UNVERIFIED', 'CHANNEL_BINDING_UNVERIFIED',
  'SESSION_UNVERIFIED', 'COUNTRY_INVALID', 'DATABASE_CONNECTION_REQUIRED', 'GEOGRAPHY_POPULATION_INVALID',
  'RECONCILIATION_BASELINE_INVALID', 'RECONCILIATION_REFERENCE_CHANGED',
  'FINAL_SOURCE_APPROVAL_REQUIRED', 'FINAL_SOURCE_INVALID', 'FINAL_DISTRICT_REFERENCE_MISMATCH',
  'ROLLBACK_FAILED', 'CONNECTION_CLOSE_FAILED',
  '28000', '28P01', '3D000', '42501', '25006', '57014', '57P01', '55P03',
  'ECONNREFUSED', 'ECONNRESET', 'EHOSTUNREACH', 'ENOTFOUND', 'EAI_AGAIN', 'ETIMEDOUT',
  'ERR_TLS_CERT_ALTNAME_INVALID', 'CERT_HAS_EXPIRED', 'DEPTH_ZERO_SELF_SIGNED_CERT',
  'SELF_SIGNED_CERT_IN_CHAIN', 'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
]);

class DiagnosticError extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}

function requireCondition(condition, code) {
  if (!condition) throw new DiagnosticError(code);
}

export function safeDiagnosticCode(error) {
  return safeCodes.has(error?.code) ? error.code : 'DIAGNOSTIC_FAILED';
}

export function parseNeonDiagnosticsConnection(input, expectedEndpoint) {
  requireCondition(typeof expectedEndpoint === 'string' && expectedEndpoint.length <= 253 &&
    !/[^A-Za-z0-9.-]/.test(expectedEndpoint), 'INVALID_APPROVED_ENDPOINT');
  const approvedHost = expectedEndpoint.toLowerCase();
  requireCondition(approvedHost.startsWith('ep-') && neonHostname.test(approvedHost), 'INVALID_APPROVED_ENDPOINT');

  let url;
  try {
    requireCondition(typeof input === 'string' && input.length <= inputLimit && !/[\u0000-\u001f\u007f]/.test(input), 'INPUT_INVALID');
    url = new URL(input);
  } catch {
    throw new DiagnosticError('INPUT_INVALID');
  }
  const { protocol, hostname, port, username, password, pathname, href, searchParams } = url;
  requireCondition(protocol === 'postgres:' || protocol === 'postgresql:', 'UNSUPPORTED_URL_SCHEME');
  const host = hostname.toLowerCase();
  requireCondition(host.length <= 253 && neonHostname.test(host), 'INVALID_NEON_HOSTNAME');
  requireCondition(host === approvedHost, 'UNEXPECTED_NEON_ENDPOINT');
  requireCondition(port === '' || port === '5432', 'UNEXPECTED_PORT');
  let database;
  try {
    database = decodeURIComponent(pathname.slice(1));
  } catch {
    throw new DiagnosticError('UNEXPECTED_DATABASE_NAME');
  }
  requireCondition(database === neonDatabase, 'UNEXPECTED_DATABASE_NAME');
  requireCondition(!href.includes('#'), 'UNSUPPORTED_URL_FRAGMENT');
  let user;
  let secret;
  try {
    user = decodeURIComponent(username);
    secret = decodeURIComponent(password);
  } catch {
    throw new DiagnosticError('INVALID_TARGET_CREDENTIALS');
  }
  requireCondition(user && secret && !/[\u0000-\u001f\u007f]/.test(user + secret), 'INVALID_TARGET_CREDENTIALS');

  const parameters = new Set();
  for (const [key, value] of searchParams) {
    const allowed = (key === 'sslmode' && tlsModes.has(value)) ||
      (key === 'channel_binding' && channelBindingModes.has(value));
    requireCondition(allowed && !parameters.has(key), 'UNSUPPORTED_CONNECTION_PARAMETERS');
    parameters.add(key);
  }

  // Keep the supplied endpoint. Neon marks pooled endpoints in the compute label.
  // A DSN option cannot override the verified hostname or the runner's TLS policy.
  return {
    host, port: 5432, database, user, password: secret,
    endpointType: host.split('.')[0].endsWith('-pooler') ? 'pooled' : 'direct',
    requireChannelBinding: searchParams.get('channel_binding') === 'require',
  };
}

export async function readDiagnosticsStdin(input) {
  const buffer = Buffer.alloc(inputLimit);
  let length = 0;
  try {
    requireCondition(!input.isTTY, 'INPUT_INVALID');
    for await (const chunk of input) {
      const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      try {
        requireCondition(length + bytes.length <= inputLimit, 'INPUT_INVALID');
        bytes.copy(buffer, length);
        length += bytes.length;
      } finally {
        bytes.fill(0);
      }
    }
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, length));
  } catch (error) {
    throw new DiagnosticError(error instanceof DiagnosticError ? error.code : 'INPUT_INVALID');
  } finally {
    buffer.fill(0);
  }
}

export async function readDiagnosticsConnection(input, expectedEndpoint) {
  return parseNeonDiagnosticsConnection(await readDiagnosticsStdin(input), expectedEndpoint);
}

function modelsFor(sequelize) {
  const Country = CountryModel(sequelize);
  const Region = RegionModel(sequelize);
  const District = DistrictModel(sequelize);
  const Locality = LocalityModel(sequelize);
  Region.belongsTo(Country);
  District.belongsTo(Region);
  Locality.belongsTo(District);
  return { Country, Region, District, Locality, HomeAddress: HomeAddressModel(sequelize) };
}

async function closeClient(client) {
  // pg waits for the socket's end event. Bound that wait if the peer becomes
  // unresponsive, including after a query or rollback timeout.
  const timer = setTimeout(() => client.connection.stream?.destroy(), 5_000);
  try {
    await client.end();
  } finally {
    clearTimeout(timer);
  }
}

/** The CLI passes only a validated Neon target. A fixture CA is used by the disposable integration test. */
export async function readHomeGeographySnapshot(target, read, { ca } = {}) {
  let client;
  let transactionStarted = false;
  let operationFailed = false;
  try {
    const { host, port, database, user, password, requireChannelBinding, endpointType = 'direct' } = target;
    const sessionError = endpointType === 'pooled' ? 'UNSUPPORTED_POOLED_ENDPOINT' : 'SESSION_UNVERIFIED';
    client = new pg.Client({
      host, port, database, user, password,
      connectionTimeoutMillis: 10_000,
      query_timeout: 35_000,
      enableChannelBinding: true,
      ssl: {
        rejectUnauthorized: true,
        checkServerIdentity: (_name, certificate) => checkServerIdentity(host, certificate),
        ...(ca && { ca }),
      },
    });
    // pg emits late socket errors separately from rejected query promises.
    client.on('error', () => {});
    let channelBindingOffered = false;
    client.connection.on('authenticationSASL', ({ mechanisms }) => {
      channelBindingOffered = mechanisms.includes('SCRAM-SHA-256-PLUS');
    });
    await client.connect();
    const socket = client.connection.stream;
    requireCondition(socket.encrypted === true && socket.authorized === true, 'TLS_UNVERIFIED');
    requireCondition(!requireChannelBinding || channelBindingOffered, 'CHANNEL_BINDING_UNVERIFIED');

    try {
      // Neon tracks this session default even when PgBouncer switches backends.
      await client.query("SET SESSION default_transaction_read_only = 'on'");
      transactionStarted = true;
      await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
      await client.query("SET LOCAL statement_timeout = '30s'");
      await client.query("SET LOCAL lock_timeout = '5s'");
      await client.query("SET LOCAL search_path = pg_catalog, public");
    } catch (error) {
      if (endpointType === 'pooled' && unsupportedSessionCodes.has(error?.code)) {
        throw new DiagnosticError('UNSUPPORTED_POOLED_ENDPOINT');
      }
      throw error;
    }
    const { rows: [identity] } = await client.query(
      "SELECT current_database() AS database, current_setting('transaction_isolation') AS isolation, " +
      "current_setting('transaction_read_only') AS \"readOnly\", " +
      "current_setting('default_transaction_read_only') AS \"defaultReadOnly\", " +
      'pg_backend_pid() AS "backendPid", ' +
      "has_table_privilege(to_regclass('public.homes'), 'INSERT, UPDATE, DELETE') AS \"roleCanWriteHomes\"",
    );
    requireCondition(identity?.database === database, 'UNEXPECTED_DATABASE_NAME');
    requireCondition(identity.isolation === 'repeatable read' &&
      identity.readOnly === 'on' && identity.defaultReadOnly === 'on', sessionError);

    const { rows: [country] } = await client.query('SELECT id, name, "isRestricted" FROM public.countries WHERE id = 143');
    requireCondition(country?.isRestricted === false && typeof country.name === 'string' &&
      countries.has(normalizeToponymName(country.name.normalize('NFC')).toLowerCase()), 'COUNTRY_INVALID');

    const started = performance.now();
    const result = await read(client);
    const elapsedMilliseconds = Math.round(performance.now() - started);
    const { rows: [finalMode] } = await client.query(
      "SELECT current_setting('transaction_read_only') AS mode, " +
      "current_setting('transaction_isolation') AS isolation, " +
      "current_setting('default_transaction_read_only') AS \"defaultReadOnly\", pg_backend_pid() AS \"backendPid\"",
    );
    requireCondition(finalMode?.mode === 'on' && finalMode.isolation === 'repeatable read' &&
      finalMode.defaultReadOnly === 'on' && finalMode.backendPid === identity.backendPid, sessionError);
    const { backendPid, ...verifiedIdentity } = identity;
    return {
      connection: { endpoint: host, endpointType, port, tls: true, ...verifiedIdentity },
      country, elapsedMilliseconds, result,
    };
  } catch (error) {
    operationFailed = true;
    throw error;
  } finally {
    let cleanupCode;
    if (transactionStarted) {
      try {
        await client.query('ROLLBACK');
      } catch {
        cleanupCode = 'ROLLBACK_FAILED';
      }
    }
    if (client) {
      try {
        await closeClient(client);
      } catch {
        cleanupCode ??= 'CONNECTION_CLOSE_FAILED';
      }
    }
    if (cleanupCode && !operationFailed) throw new DiagnosticError(cleanupCode);
  }
}

export async function runHomeGeographyDiagnostics(target, geographicDrafts, { ca, verifyReferences } = {}) {
  const sequelize = new Sequelize({
    dialect: 'postgres',
    logging: false,
    logQueryParameters: false,
    retry: { max: 0 },
    hooks: {
      beforeConnect() { throw new DiagnosticError('DATABASE_CONNECTION_REQUIRED'); },
    },
  });
  let failed = false;
  try {
    return await readHomeGeographySnapshot(target, async client => {
      if (verifyReferences) await verifyReferences(client);
      // The resolver shares this connection and never acquires one through Sequelize.
      const result = await resolveHomeGeography(geographicDrafts, { connection: client }, modelsFor(sequelize));
      requireCondition(result.resolved.length + result.unresolved.length === geographicDrafts.length, 'GEOGRAPHY_POPULATION_INVALID');
      return result;
    }, { ca });
  } catch (error) {
    failed = true;
    throw error;
  } finally {
    try {
      await sequelize.close();
    } catch {
      if (!failed) throw new DiagnosticError('CONNECTION_CLOSE_FAILED');
    }
  }
}
