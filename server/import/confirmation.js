import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import CustomError from '../shared/customError.js';

const format = 'cards-import-v1';
const lifetimeMs = 15 * 60 * 1000;
const tokenPattern = /^cards-import-v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/;
const confirmationPrefixes = { users: 'USERS_IMPORT', homes: 'HOMES_IMPORT', seniors: 'SENIORS_IMPORT',
  volunteers: 'VOLUNTEERS_IMPORT', birthdays: 'BIRTHDAYS_IMPORT' };

export function digest(value) {
  return createHash('sha256').update(value).digest('hex');
}

export function importEnvironment(database, deploymentId) {
  return digest(JSON.stringify([deploymentId, database.host, database.port ?? 5432, database.database]));
}

export function importReceiptEnvironment(database, entity) {
  const prefix = confirmationPrefixes[entity];
  const deploymentId = process.env[`${prefix}_DEPLOYMENT_ID`];
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(deploymentId ?? '')) {
    throw new CustomError(`ERRORS.${prefix}.CONFIRMATION_UNAVAILABLE`, 503);
  }
  return importEnvironment(database, deploymentId);
}

export const homesImportEnvironment = database => importReceiptEnvironment(database, 'homes');

export function confirmationContext(database, entity = 'users') {
  const prefix = confirmationPrefixes[entity];
  const secret = process.env[`${prefix}_CONFIRMATION_KEY`];
  const deploymentId = process.env[`${prefix}_DEPLOYMENT_ID`];
  const errorCode = `ERRORS.${prefix}.CONFIRMATION_UNAVAILABLE`;
  const otherSecrets = [process.env.PASSWORD_PEPPER, process.env.JWT_ACCESS_SECRET, process.env.JWT_REFRESH_SECRET,
    ...(entity !== 'users' ? [process.env.USERS_IMPORT_CONFIRMATION_KEY] : []),
    ...(['seniors', 'volunteers', 'birthdays'].includes(entity) ? [process.env.HOMES_IMPORT_CONFIRMATION_KEY] : []),
    ...(['volunteers', 'birthdays'].includes(entity) ? [process.env.SENIORS_IMPORT_CONFIRMATION_KEY] : []),
    ...(entity === 'birthdays' ? [process.env.VOLUNTEERS_IMPORT_CONFIRMATION_KEY] : [])];
  if (!/^[A-Za-z0-9_-]{43}$/.test(secret ?? '') ||
      otherSecrets.includes(secret) ||
      !/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(deploymentId ?? '')) {
    throw new CustomError(errorCode, 503);
  }
  const key = Buffer.from(secret, 'base64url');
  if (key.toString('base64url') !== secret) {
    throw new CustomError(errorCode, 503);
  }
  const environment = importEnvironment(database, deploymentId);
  return { key, environment };
}

function sign(input, key) {
  return createHmac('sha256', key).update(input).digest('base64url');
}

export function issueConfirmation(context, binding, reviewedState) {
  const expiresAt = Date.now() + lifetimeMs;
  const payload = { ...binding, environment: context.environment, reviewedState, expiresAt };
  const input = `${format}.${Buffer.from(JSON.stringify(payload)).toString('base64url')}`;
  return { token: `${input}.${sign(input, context.key)}`, expiresAt: new Date(expiresAt).toISOString() };
}

export function rejectExpired(expiresAt, errors = 'ERRORS.USERS_IMPORT') {
  if (expiresAt <= Date.now()) throw new CustomError(`${errors}.CONFIRMATION_EXPIRED`, 409);
}

export function verifyConfirmation(context, token, binding) {
  const errors = `ERRORS.${confirmationPrefixes[binding.entityType]}`;
  const invalid = () => new CustomError(`${errors}.INVALID_CONFIRMATION`, 400);
  if (typeof token !== 'string' || token.length > 1024 || !tokenPattern.test(token)) throw invalid();
  const [, payload, signature] = token.split('.');
  if (!timingSafeEqual(Buffer.from(signature), Buffer.from(sign(`${format}.${payload}`, context.key)))) throw invalid();
  let claims;
  try {
    claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  } catch {
    throw invalid();
  }
  if (!claims || !Number.isSafeInteger(claims.expiresAt) || !/^[a-f0-9]{64}$/.test(claims.reviewedState ?? '') ||
      claims.entityType !== binding.entityType || claims.actorUserId !== binding.actorUserId ||
      claims.credentialVersion !== binding.credentialVersion || claims.requestDigest !== binding.requestDigest ||
      claims.environment !== context.environment) {
    throw invalid();
  }
  if (claims.policyVersion !== binding.policyVersion) {
    throw new CustomError(`${errors}.STALE_PREVIEW`, 409);
  }
  rejectExpired(claims.expiresAt, errors);
  return claims;
}
