export const BIRTHDAYS_IMPORT_PREVIEW_PATH = '/api/birthdays/import/preview';
export const BIRTHDAYS_IMPORT_COMMIT_PATH = '/api/birthdays/import/commit';
export const BIRTHDAYS_IMPORT_RECEIPT_PATH = '/api/birthdays/import/receipt';
export const VOLUNTEERS_API_PATH = '/api/volunteers';
export const CONTACT_SEARCH_ROUTE = '/search-contacts/:q';
const usersImportNamespace = '/api/users/import';
const homesImportNamespace = '/api/homes/import';
const seniorsImportNamespace = '/api/seniors/import';
const volunteersImportNamespace = `${VOLUNTEERS_API_PATH}/import`;
export const USERS_IMPORT_PREVIEW_PATH = `${usersImportNamespace}/preview`;
export const USERS_IMPORT_COMMIT_PATH = `${usersImportNamespace}/commit`;
export const USERS_IMPORT_RECEIPT_PATH = `${usersImportNamespace}/receipt`;
export const HOMES_IMPORT_PREVIEW_PATH = `${homesImportNamespace}/preview`;
export const HOMES_IMPORT_COMMIT_PATH = `${homesImportNamespace}/commit`;
export const HOMES_IMPORT_RECEIPT_PATH = `${homesImportNamespace}/receipt`;
export const SENIORS_IMPORT_PREVIEW_PATH = `${seniorsImportNamespace}/preview`;
export const SENIORS_IMPORT_COMMIT_PATH = `${seniorsImportNamespace}/commit`;
export const SENIORS_IMPORT_RECEIPT_PATH = `${seniorsImportNamespace}/receipt`;
export const VOLUNTEERS_IMPORT_PREVIEW_PATH = `${volunteersImportNamespace}/preview`;
export const VOLUNTEERS_IMPORT_COMMIT_PATH = `${volunteersImportNamespace}/commit`;
export const VOLUNTEERS_IMPORT_RECEIPT_PATH = `${volunteersImportNamespace}/receipt`;
const importPaths = new Set([BIRTHDAYS_IMPORT_PREVIEW_PATH, USERS_IMPORT_PREVIEW_PATH, USERS_IMPORT_COMMIT_PATH, USERS_IMPORT_RECEIPT_PATH,
  BIRTHDAYS_IMPORT_COMMIT_PATH, BIRTHDAYS_IMPORT_RECEIPT_PATH,
  HOMES_IMPORT_PREVIEW_PATH, HOMES_IMPORT_COMMIT_PATH, HOMES_IMPORT_RECEIPT_PATH,
  SENIORS_IMPORT_PREVIEW_PATH, SENIORS_IMPORT_COMMIT_PATH, SENIORS_IMPORT_RECEIPT_PATH,
  VOLUNTEERS_IMPORT_PREVIEW_PATH, VOLUNTEERS_IMPORT_COMMIT_PATH, VOLUNTEERS_IMPORT_RECEIPT_PATH]);
const contactNamespace = VOLUNTEERS_API_PATH + '/search-contacts';
const contactPath = /\/api\/volunteers\/search-contacts(?=\/|\?|$)/i;

function originalPath(req) {
  return (req.originalUrl ?? req.url ?? req.path ?? '').split('?')[0];
}

export function isContactSearchRequest(req) {
  const path = originalPath(req).replace(/^https?:\/\/[^/]+/i, '');
  return req.route?.path === CONTACT_SEARCH_ROUTE || path.search(contactPath) === 0;
}

export function isCredentialRequest(req) {
  const path = originalPath(req).replace(/^https?:\/\/[^/]+/i, '');
  return /^\/api\/(?:session(?:\/|$)|users\/(?:create-user|change-password|reset-password)\/?$)/i.test(path);
}

export function isPrivateImportRequest(req) {
  return Boolean(privateImportEntity(req));
}

function privateImportEntity(req) {
  const path = originalPath(req).replace(/^https?:\/\/[^/]+/i, '').toLowerCase();
  return /^\/api\/(users|homes|seniors|volunteers|birthdays)\/import(?:\/|$)/.exec(path)?.[1];
}

export function importFailureMessage(req) {
  const entity = privateImportEntity(req) ?? 'homes';
  return `${entity[0].toUpperCase()}${entity.slice(1)} import request failed`;
}

export function requestLogPath(req) {
  const entity = privateImportEntity(req);
  if (entity) {
    const path = originalPath(req).replace(/^https?:\/\/[^/]+/i, '').toLowerCase().replace(/\/$/, '');
    return importPaths.has(path) ? path : `/api/${entity}/import`;
  }
  if (!isContactSearchRequest(req)) return originalPath(req);
  // Pino serializes request bindings before Express selects the route.
  return req.route?.path === CONTACT_SEARCH_ROUTE
    ? VOLUNTEERS_API_PATH + req.route.path
    : contactNamespace;
}

export function redactContactSearchPath(value) {
  if (typeof value !== 'string') return value;
  const index = value.search(contactPath);
  if (index < 0) return value;
  // A client diagnostic may embed the path in a message or nested context value.
  return value.slice(0, index) + VOLUNTEERS_API_PATH + CONTACT_SEARCH_ROUTE;
}
