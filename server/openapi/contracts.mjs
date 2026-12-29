import { array, boolean, count, data, dateTime, id, integer, nil, nullable, object, shared, string } from './schemas.mjs';
import { birthdayLimits, birthdayOperations } from '../../shared/dist/schemas/birthdays-import.schema.js';
import { defaultUsersImportLimits } from '../../shared/dist/schemas/users-import.schema.js';
import { defaultHomesImportLimits } from '../../shared/dist/schemas/homes-import.schema.js';
import { defaultSeniorsImportLimits } from '../../shared/dist/schemas/seniors-import-preview.schema.js';
import { defaultVolunteersImportLimits } from '../../shared/dist/schemas/volunteers-import.schema.js';
import { volunteersImportMaxJsonDepth } from '../../shared/dist/schemas/volunteers-import-preview.schema.js';

const schema = (group, name) => shared(`${group}.schema/${name}`);
const input = (group, name) => shared(`${group}.schema/${name}`, 'input');
const json = value => ({ description: 'Successful response', content: { 'application/json': { schema: value } } });
const media = (type, value, description) => ({ description, content: { [type]: { schema: value } } });
const empty = description => ({ description });
const binary = { type: 'string', format: 'binary' };
const permission = (...codes) => ({ mode: 'all', codes });
const language = { in: 'header', name: 'x-lang', schema: { type: 'string', enum: ['en', 'ru'], default: 'en' }, description: 'Response language used for order display and recipient exports in the application.' };
const header = (name, value, description, required = false) => ({ in: 'header', name, required, schema: value, description });
const cache = { 'Cache-Control': { description: 'Caching is disabled.', schema: { const: 'no-store' } } };
const cookie = { 'Set-Cookie': { description: 'Sets, rotates or clears the HttpOnly rt cookie at /api/session. Production uses Secure and SameSite=None. Local development uses SameSite=Lax.', schema: string } };
const cookieResponse = value => ({ ...json(value), headers: cookie });
const changed = data(nil, 'SUCCESS.UPDATED');
const deleted = data(nil, 'SUCCESS.DELETED');
const named = { id, name: string };
const namedList = array(object(named));
const restrictedNames = array(object({ ...named, isRestricted: boolean }));
const faults = (status, ...codes) => ({ [status]: codes });
const catalogueWrite = { errors: faults(503, 'ERRORS.CATALOGUE_IMPORT.BUSY') };
const catalogueCommitLocks = 'The bounded PostgreSQL transaction coordinates catalogue imports and conflicting writes automatically. Lock contention returns a retryable HTTP 409.';

const owner = (singular, plural, write = {}) => ({
  [`POST create-${singular}`]: { ...write, wire: data(string, 'SUCCESS.CREATED'), description: 'Creates the record and associated data atomically.' },
  [`POST update-${singular}`]: { ...write, wire: data(schema(singular, `${singular}Schema`), 'SUCCESS.UPDATED'), description: 'Applies the supplied edit, history, contact and address changes atomically. Server-side rules validate related records and restriction transitions.' },
  [`POST get-${plural}`]: { wire: data(schema(singular, `${plural}Schema`), false), description: 'Returns a filtered, sorted and paginated list. Limited grants constrain the visible data according to the route’s policy.' },
  [`GET get-${singular}-by-id/{id}`]: { wire: data(schema(singular, `${singular}Schema`), false) },
  [`GET check-${singular}-before-delete/{id}`]: { wire: data(count), description: 'Returns a dependency count. A nonzero count can carry an application code with HTTP 200.' },
  [`DELETE delete-${singular}/{id}`]: { ...write, wire: deleted, description: 'Deletes the record subject to dependency and protection checks.' },
  [`PATCH block-${singular}`]: { ...write, wire: changed },
  [`PATCH unblock-${singular}`]: { ...write, wire: changed },
});

const homeShort = { ...named, fullPostalAddress: nullable(string), countryId: nullable(id), regionId: nullable(id), districtId: nullable(id), localityId: nullable(id) };
const homeState = { isRestricted: boolean, isClose: boolean };
const ordinaryUpload = 'The body is a validated JSON payload, typically prepared from a workbook by the client.';
const xlsx = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const filePermissions = {
  mode: 'conditional', cases: [
    { when: 'filename is a country, region, district or locality template', codes: ['DOWNLOAD_TEMPLATE_FOR_TOPONYM'] },
    { when: 'filename is the seniors template', codes: ['DOWNLOAD_TEMPLATE_FOR_SENIOR'] },
  ],
};
const downloadNames = ['countries', 'regions', 'districts', 'localities', 'seniors'].map(name => `template-${name}.xlsx`);
const downloadResponse = (description, partial = false) => ({ ...media(xlsx, binary, description), headers: {
  ...cache, 'Content-Disposition': { schema: string, description: 'Attachment filename.' },
  ...(partial && { 'Content-Range': { schema: string, description: 'Returned byte range.' } }),
} });
const importGrants = permission('IMPORT_USERS', 'ADD_NEW_USER');
const importKey = header('Idempotency-Key', { type: 'string', minLength: 16, maxLength: 128, pattern: '^[A-Za-z0-9_-]{16,128}$' },
  'Opaque case-sensitive key scoped to the submitting actor and entity. Send it only in this header.', true);
const uploadEncoding = header('Content-Encoding', { const: 'identity' }, 'The default is identity. Compressed uploads are rejected.');
const upload = { required: true, description: 'Send the original UTF-8 JSON bytes with Content-Type application/json, optionally charset=utf-8. Do not parse and reserialize the confirmed upload.',
  content: { 'application/json': {
    schema: { ...array(input('users-import', 'legacyUserSourceSchema')), minItems: 1, maxItems: defaultUsersImportLimits.maxRecords },
    example: [{ userName: 'import-test-001', firstName: 'Synthetic', lastName: 'Fixture', role: 'Distributor',
      isRestricted: false, date_created: { $date: '2022-06-13T12:28:01.662Z' }, phoneNumber: '+12125550101',
      email: 'import-test-001@example.test', telegramId: '#1234567' }],
  } },
  'x-max-upload-bytes': defaultUsersImportLimits.maxBytes, 'x-max-json-depth': defaultUsersImportLimits.maxDepth };
const importAuth = { auth: 'requireAuth', permissions: importGrants, administrator: true, noStore: true };
const homesAuth = { ...importAuth, permissions: permission('IMPORT_HOMES', 'ADD_NEW_HOME', 'ADD_NEW_PARTNER', 'EDIT_PARTNER') };
const homesUpload = { required: true, description: 'The original UTF-8 bytes of one prepared version 1 JSON package. It contains homes, partner identities, relationships and separations. The server hashes the upload and checks all existing partner IDs against the target catalogue.',
  content: { 'application/json': { schema: input('homes-import', 'homesImportPackageSchema') } },
  'x-max-upload-bytes': defaultHomesImportLimits.maxBytes, 'x-max-json-depth': defaultHomesImportLimits.maxDepth };
const homesCommit = schema('homes-import-commit', 'homesImportCommitResponseSchema');
const homesRecoveryErrors = { 400: ['ERRORS.HOMES_IMPORT.INVALID_IDEMPOTENCY_KEY'], 404: ['ERRORS.HOMES_IMPORT.RECEIPT_NOT_FOUND'],
  429: ['ERRORS.TOO_MANY_ATTEMPTS'], 503: ['ERRORS.HOMES_IMPORT.RECEIPT_NOT_VERIFIED', 'ERRORS.HOMES_IMPORT.CONFIRMATION_UNAVAILABLE'] };
const emptyHomesRecoveryErrors = { ...homesRecoveryErrors, 400: [...homesRecoveryErrors[400], 'ERRORS.HOMES_IMPORT.INVALID_UPLOAD'] };
const seniorsAuth = { ...importAuth, permissions: permission('IMPORT_SENIORS', 'ADD_NEW_SENIOR') };
const seniorsUpload = { required: true, description: 'Original UTF-8 bytes of the prepared Seniors JSON array. Send the same bytes for preview and commit. Spouse links must be null. UTC timestamps must be representable in milliseconds.',
  content: { 'application/json': { schema: { ...array(input('seniors-import', 'preparedSeniorSchema')), minItems: 1,
    maxItems: defaultSeniorsImportLimits.maxRecords } } },
  'x-max-upload-bytes': defaultSeniorsImportLimits.maxBytes, 'x-max-json-depth': defaultSeniorsImportLimits.maxDepth };
const seniorsCommit = schema('seniors-import-commit', 'seniorsImportCommitResponseSchema');
const seniorsRecoveryErrors = { 400: ['ERRORS.SENIORS_IMPORT.INVALID_IDEMPOTENCY_KEY', 'ERRORS.SENIORS_IMPORT.INVALID_UPLOAD'],
  429: ['ERRORS.TOO_MANY_ATTEMPTS'], 503: ['ERRORS.SENIORS_IMPORT.RECEIPT_NOT_VERIFIED', 'ERRORS.SENIORS_IMPORT.CONFIRMATION_UNAVAILABLE'] };
const birthdayAuth = { ...importAuth, permissions: permission(...birthdayOperations) };
const birthdayUpload = { required: true, content: { 'application/json': { schema: input('birthdays-import', 'birthdayPackageSchema') } },
  'x-max-upload-bytes': birthdayLimits.maxBytes, 'x-max-json-depth': birthdayLimits.maxDepth, 'x-max-links': birthdayLimits.maxLinks };
const birthdayCommit = schema('birthdays-import-commit', 'birthdayCommitResponseSchema');
const birthdayRecoveryErrors = { 400: ['ERRORS.BIRTHDAYS_IMPORT.INVALID_IDEMPOTENCY_KEY', 'ERRORS.BIRTHDAYS_IMPORT.INVALID_UPLOAD'],
  429: ['ERRORS.TOO_MANY_ATTEMPTS'], 503: ['ERRORS.BIRTHDAYS_IMPORT.RECEIPT_NOT_VERIFIED', 'ERRORS.BIRTHDAYS_IMPORT.CONFIRMATION_UNAVAILABLE'] };
const volunteersAuth = { ...importAuth, permissions: permission('IMPORT_VOLUNTEERS', 'ADD_NEW_VOLUNTEER') };
const volunteersUpload = { required: true, description: 'Exact UTF-8 bytes of the prepared Volunteers JSON array.',
  content: { 'application/json': { schema: { ...array(input('volunteers-import', 'preparedVolunteerSchema')), minItems: 1,
    maxItems: defaultVolunteersImportLimits.maxRecords } } },
  'x-max-upload-bytes': defaultVolunteersImportLimits.maxBytes, 'x-max-json-depth': volunteersImportMaxJsonDepth };
const volunteersCommit = schema('volunteers-import-commit', 'volunteersImportCommitResponseSchema');
const volunteersRecoveryErrors = { 400: ['ERRORS.VOLUNTEERS_IMPORT.INVALID_IDEMPOTENCY_KEY', 'ERRORS.VOLUNTEERS_IMPORT.INVALID_UPLOAD'],
  429: ['ERRORS.TOO_MANY_ATTEMPTS'], 503: ['ERRORS.VOLUNTEERS_IMPORT.RECEIPT_NOT_VERIFIED', 'ERRORS.VOLUNTEERS_IMPORT.CONFIRMATION_UNAVAILABLE'] };
const passwordErrors = {
  422: ['ERRORS.USER.CURRENT_PASSWORD_REQUIRED', 'ERRORS.USER.CURRENT_PASSWORD_INVALID', 'ERRORS.USER.PASSWORD_UNCHANGED'],
  409: ['ERRORS.USER.PASSWORD_NOT_CHANGED'], 429: ['ERRORS.TOO_MANY_ATTEMPTS'],
};
const importUploadErrors = { 400: ['ERRORS.USERS_IMPORT.INVALID_UPLOAD', 'ERRORS.USERS_IMPORT.INVALID_UTF8'],
  403: ['ERRORS.USERS_IMPORT.DISABLED'], 413: ['IMPORT.FILE_TOO_LARGE'], 415: ['ERRORS.USERS_IMPORT.UNSUPPORTED_MEDIA'],
  429: ['ERRORS.TOO_MANY_ATTEMPTS'], 503: ['ERRORS.USERS_IMPORT.CONFIRMATION_UNAVAILABLE'] };

export const tags = {
  session: 'Session', auth: 'Auth', users: 'Users', roles: 'Roles', homes: 'Homes', seniors: 'Seniors', partners: 'Partners',
  volunteers: 'Volunteers', occasions: 'Occasions', orders: 'Orders', recipients: 'Recipients', toponyms: 'Toponyms', reports: 'Reports',
  files: 'Files', audit: 'Audit', 'client-logs': 'Client Logs', import: 'Data Import', 'homes-import': 'Data Import',
  'birthdays-import': 'Data Import',
  'seniors-import': 'Data Import', 'volunteers-import': 'Data Import', healthz: 'Health', 'api-docs': 'Development Docs',
};

export const contracts = {
  session: {
    'PATCH password': { request: input('user', 'selfPasswordChangeSchema'), responses: { 200: cookieResponse(changed) }, errors: { 400: ['ERRORS.VALIDATION'], ...passwordErrors },
      description: 'Self-service password change is available during mandatory replacement. The current password is verified as submitted. The new password is normalized and checked by the shared password policy. Success clears the refresh cookie, invalidates prior credentials and requires a fresh sign-in.' },
    'POST sign-in': { responses: { 200: cookieResponse(data(schema('auth', 'signInRespSchema'), false)),
      429: json(object({ code: { const: 'ERRORS.TOO_MANY_ATTEMPTS' }, data: object({ retryAfterSec: count }) })) },
      errors: { 401: ['ERRORS.INVALID_AUTHORIZATION'], 423: ['ERRORS.ACCOUNT_RESTRICTED', 'ERRORS.ACCOUNT_LOCKED'] },
      headers: [header('User-Agent', string, 'Used for session context and sign-in throttling.')],
      description: 'Public sign-in. Returns an expiring bearer token and sets the refresh cookie. Restricted or temporarily locked accounts are denied. A successful response may indicate mandatory password replacement.' },
    'POST refresh': { security: [{ refreshCookie: [] }], responses: { 200: cookieResponse(data(schema('auth', 'refreshRespSchema'), false)) }, errors: { 401: ['ERRORS.UNAUTHORIZED'] },
      headers: [header('User-Agent', string, 'Used for refresh session context.')],
      description: 'Rotates the refresh cookie and returns a new access token. The refresh session must still be valid for the current credential version and account state.' },
    'POST sign-out': { security: [{ refreshCookie: [] }, {}], responses: { 200: cookieResponse(data(nil, false)) },
      description: 'Revokes the available refresh session and clears the cookie. Calling without a refresh cookie is supported.' },
    'GET me': { wire: data(schema('auth', 'userSchema'), false), headersOut: { 'Cache-Control': { schema: string, description: 'Authentication state is not cached.' } },
      description: 'Returns the current authenticated profile, including mandatory password replacement state.' },
  },
  auth: { 'GET permissions': { wire: data(schema('auth', 'permissionRespSchema'), false),
    headersOut: { 'Cache-Control': { schema: string, description: 'Permissions are not cached.' } },
    description: 'Returns live effective grants. Administrator-only grants are masked for ordinary roles.' } },
  users: {
    ...owner('user', 'users'),
    'GET check-user-name': { wire: data(boolean) },
    'POST check-user-data': { wire: data(schema('common', 'duplicatesSchema')) },
    'POST create-user': { wire: data(string, 'SUCCESS.CREATED'), description: 'Creates an account, contacts and search record in one transaction. Creating a verified Administrator requires mandatory replacement of the initial password.' },
    'POST update-user': { wire: data(schema('user', 'userSchema'), 'SUCCESS.UPDATED'), description: 'Applies permitted user edits. Ancillary block and unblock operations require the corresponding grant. Role changes invalidate credentials. Self-role changes and editing another verified Administrator are denied.' },
    'GET get-list-of-users': { wire: data(restrictedNames, false), description: 'Returns user choices for volunteer management.' },
    'PATCH change-password': { permissions: { ...permission('CHANGE_USER_PASSWORD'), source: 'stored effective legacy self-service grant' }, administrator: false,
      responses: { 200: cookieResponse(changed) }, errors: passwordErrors,
      description: 'Legacy self-only password change. The body userId must match the authenticated actor. This route cannot reset another account, and mandatory password replacement uses the Session endpoint.' },
    'PATCH reset-password': { wire: schema('user', 'adminPasswordResetResponseSchema'), noStore: true,
      errors: { 403: ['ERRORS.USER.PASSWORD_RESET_PROTECTED'], 404: ['ERRORS.DATA_NOT_FOUND'], 409: ['ERRORS.USER.PASSWORD_NOT_CHANGED'], 422: ['ERRORS.USER.PASSWORD_RESET_SELF'], 429: ['ERRORS.TOO_MANY_ATTEMPTS'] },
      description: 'Resets another eligible account, revokes its sessions and issues a temporary password once. Self-reset and targets with effective reset authority are prohibited. A fresh sign-in requires password replacement.' },
  },
  homes: {
    ...owner('home', 'homes', catalogueWrite),
    'POST get-homes': { wire: data(schema('home', 'homesSchema'), false),
      description: 'Returns a filtered, sorted list within the caller’s existing visibility. In addition to list access, page.size of 0 (all matching homes) or greater than 100 requires DOWNLOAD_HOMES_TABLE.' },
    'GET check-home-before-delete/{id}': { wire: data(count),
      description: 'Counts residents, coordination links, recipient snapshots and order-recipient records that prevent deleting the Home. A nonzero count carries ERRORS.HOME.HAS_DEPENDENCIES with HTTP 200.' },
    'DELETE delete-home/{id}': { wire: deleted, errors: { ...catalogueWrite.errors, 409: ['ERRORS.HOME.HAS_DEPENDENCIES'] },
      description: 'Rechecks Home dependencies under lock and deletes eligible Homes and their update dates atomically. Residents, coordination links, recipient snapshots and order history prevent deletion.' },
    'GET check-home-name': { wire: data(boolean) },
    'GET get-list-of-active-homes': { wire: data(array(object({ ...homeShort, noAddress: boolean, specialHome: boolean, acceptableForSchool: boolean })), false), description: 'Returns open, unrestricted homes with a current address for selection.' },
    'GET get-list-of-potential-homes': { wire: data(array(object({ ...homeShort, ...homeState, homeStatus: integer })), false), description: 'Returns open candidate homes with status and a current address.' },
    'GET get-list-of-homes': { wire: data(array(object({ ...homeShort, ...homeState })), false), description: 'Returns homes with current addresses for selection, including restricted and closed records.' },
    'GET get-home-groups': { wire: data(schema('home', 'regionWithHomesSchema'), false), description: 'Groups open, unrestricted homes with an active address by region.' },
  },
  seniors: {
    ...owner('senior', 'seniors', catalogueWrite),
    'POST check-senior-data': { wire: data(schema('common', 'duplicatesSchema')) },
    'GET get-list-of-seniors/{id}': { wire: data(namedList, false), description: 'Returns seniors without an exit date for the specified home ID.' },
    'GET get-seniors-for-occasion/{occasionId}/{homeId}': { params: object({ occasionId: id, homeId: id }), wire: data(schema('recipient', 'recipientsShortSchema'), false), description: 'Returns potential recipients for the occasion and home.' },
    'POST compare-seniors-lists': { request: object({ newList: array(input('senior', 'seniorPreSchema')), homeName: { ...string, minLength: 1 }, commentsMode: boolean, chosenMonths: array({ type: 'number' }) }),
      wire: data(schema('senior', 'differencesResponseSchema'), 'SUCCESS.DATA_CHECKED'), description: `${ordinaryUpload} Compares the submitted residents with current records without applying changes.` },
    'POST update-seniors-list': { ...catalogueWrite, wire: data(object({ createdCount: count, removedCount: count, updatedCount: count }), 'SUCCESS.UPDATED'),
      description: `${ordinaryUpload} Applies the reviewed comparison atomically. Existing exit timestamps are preserved by the existing bulk update rules.` },
  },
  partners: {
    ...owner('partner', 'partners', catalogueWrite),
    'POST check-partner-data': { wire: data(schema('common', 'duplicatesSchema')) },
    'GET get-list-of-active-partners': { wire: data(namedList, false), description: 'Returns unrestricted partner choices for home management.' },
    'GET get-list-of-partners': { wire: data(restrictedNames, false), description: 'Returns partner choices and restriction markers for home management.' },
    'GET check-partner-before-block/{id}': { wire: data(count), description: 'Returns the count of linked coordinations that affect blocking.' },
  },
  volunteers: {
    ...owner('volunteer', 'volunteers', catalogueWrite),
    'POST check-volunteer-data': { wire: data(schema('common', 'duplicatesSchema')) },
    'GET search-contacts/{q}': { wire: data(array(schema('volunteer', 'contactOptionSchema')), false), description: 'Searches contact options for order management. The path value can contain contact data and is excluded from server diagnostics.' },
  },
  roles: {
    'GET check-role-name/{name}': { wire: data(boolean) },
    'POST create-role': { wire: data(string, 'SUCCESS.CREATED'), description: 'Creates an ordinary role with initial permission settings. The canonical Administrator name is reserved.' },
    'PATCH update-role': { wire: data(schema('role', 'roleSchema'), 'SUCCESS.UPDATED'), description: 'Updates role metadata. The canonical Administrator role cannot be renamed.' },
    'PATCH update-role-access': { wire: data(schema('role', 'roleAccessesSchema'), false), description: 'Updates a grant and applicable group dependencies using server-side operation metadata. Ordinary roles cannot receive locked operations. Required canonical grants are protected, and IMPORT_USERS remains explicitly configurable.' },
    'GET get-roles-names-list': { wire: data(schema('role', 'rolesNamesListSchema'), false), description: 'Returns role names and password-reset protection markers for Users workflows.' },
    'GET get-roles': { wire: data(schema('role', 'rolesListSchema'), false), description: 'Returns the role and permission matrix for the verified Administrator.' },
    'GET check-role-before-delete/{id}': { wire: data(count), description: 'Returns the number of users associated with the role.' },
    'DELETE delete-role/{id}': { wire: deleted, description: 'Deletes a role with no users. The canonical Administrator role is protected.' },
  },
  occasions: {
    'GET check-occasion-data': { wire: data(boolean), description: 'Checks availability for the submitted occasion. Supply month for type 1 and omit it for other types.' },
    'POST create-occasion': { wire: data(integer, 'SUCCESS.CREATED'), description: 'Creates an occasion. Month must be present for type 1 and null for other types.' },
    'GET get-occasions': { wire: data(schema('occasion', 'occasionsListSchema'), false) },
    'GET get-occasion-by-id/{id}': { wire: data(schema('occasion', 'occasionSchema'), false) },
    'DELETE delete-occasion/{id}': { wire: deleted },
    'PATCH edit-occasion': { wire: changed, description: 'Updates the occasion status under the current block or unblock permissions.' },
    'GET get-actual-occasions/{typeId}': { wire: data(array(schema('occasion', 'occasionSchema')), false) },
  },
  recipients: {
    'POST create-list': { wire: data(count, 'SUCCESS.DATA_ADDED'), description: 'Generates a recipient list for an occasion according to eligibility rules.' },
    'PATCH clear-list': { wire: data(nil, 'SUCCESS.DATA_DELETED') },
    'POST create-recipients': { wire: data(count, 'SUCCESS.DATA_ADDED') },
    'POST get-recipients': { wire: data(schema('recipient', 'recipientsListSchema'), false) },
    'DELETE delete-recipients': { wire: data(nil, 'SUCCESS.DATA_DELETED') },
    'PATCH check-list': { wire: data(object(Object.fromEntries(['added', 'returned', 'absent'].map(key => [key, schema('recipient', 'recipientsShortSchema')]))), 'SUCCESS.DATA_CHECKED') },
  },
  orders: {
    'GET get-filters-data': { wire: data(schema('order', 'orderFilterRegionsAndHomesSchema'), false) },
    'GET check-order': { wire: data(array(object({ date: dateTime, userName: string, amount: count })), false), description: 'Returns existing orders for the submitted volunteer and occasion.' },
    'POST create-order': { wire: data(object({ contact: string, recipients: schema('order', 'orderRecipientsSchema') }), false), description: 'Creates an order and selects recipients transactionally. Date, year and household ranges must be ordered. Omit maxNoAddress for addressCategory 3 or 5. A proportional gender filter supplies both counts, whose sum must equal the order amount, and omits minFromOneHouse. Other gender filters omit both counts.' },
    'POST get-orders': { wire: data(schema('order', 'ordersListSchema'), false), headers: [language],
      permissions: { mode: 'any', codes: ['VIEW_LIMITED_ORDERS_LIST', 'VIEW_FULL_ORDERS_LIST'] }, description: 'Full permission allows the global order list. Limited permission is scoped to the signed-in owner.' },
    'PATCH update-status': { wire: changed },
    'DELETE delete-order/{id}': { wire: deleted },
    'GET order/{id}': { wire: data(schema('order', 'orderDetailsSchema'), false), headers: [language], errors: faults(404, 'ERRORS.DATA_NOT_FOUND') },
    'PATCH edit-recipients': { wire: data(schema('order', 'orderDetailsSchema'), 'SUCCESS.UPDATED'), headers: [language] },
  },
  toponyms: {
    'GET check-toponym-name': { wire: data(boolean) },
    'POST create-toponym': { ...catalogueWrite, wire: data(schema('toponym', 'toponymSchema'), 'SUCCESS.CREATED') },
    'POST update-toponym': { ...catalogueWrite, wire: data(schema('toponym', 'toponymSchema'), 'SUCCESS.UPDATED') },
    'GET get-{type}-by-id/{id}': { wire: data(schema('toponym', 'toponymSchema'), false) },
    'GET get-toponyms-list': { wire: data(schema('toponym', 'toponymNamesListSchema'), false), description: 'Returns place names for the requested geographic type. Send ids as repeated query parameters.' },
    'GET toponyms': { wire: data(schema('toponym', 'toponymsSchema'), false), description: 'Returns paginated places. Allowed filter fields depend on typeOfToponym; the server checks the filter combinations.' },
    'GET check-toponym-before-delete': { wire: data(count), permissions: { mode: 'conditional', cases: [{ when: 'destroy=true', codes: ['DELETE_TOPONYM'] }, { when: 'destroy=false', codes: ['BLOCK_TOPONYM'] }] } },
    'DELETE delete-toponym': { ...catalogueWrite, wire: deleted, permissions: { mode: 'conditional', cases: [{ when: 'destroy=true', codes: ['DELETE_TOPONYM'] }, { when: 'destroy=false', codes: ['BLOCK_TOPONYM'] }] }, description: 'Deletes or blocks the selected geographic record as indicated by destroy.' },
    'POST populate-toponyms': { ...catalogueWrite, wire: data(count, 'SUCCESS.CREATED'), description: `${ordinaryUpload} Creates the submitted geographic records.` },
  },
  reports: {
    'POST get-report': { wire: data(schema('report', 'reportSchema'), false), permissions: { mode: 'conditional', cases: [
      { when: 'personal report for the signed-in actor', codes: [] },
      { when: 'school coordination report with null userId', mode: 'any', codes: ['VIEW_LIMITED_REPORTS', 'VIEW_FULL_REPORTS'] },
      { when: 'general or occasion report with null userId', codes: ['VIEW_FULL_REPORTS'] },
    ] }, description: 'Returns JSON report rows and column descriptors. Monthly reports require a nonempty months array and null quarters. Quarterly reports require nonempty quarters and null months. Other frequencies require both to be null. Personal reports require the actor’s user ID. Other report types require a null user ID.' },
    'GET get-statistic': { wire: data(schema('report', 'statisticSchema'), false), description: 'Returns current statistics as JSON rows and column descriptors.' },
  },
  files: { 'GET download/{filename}': { params: object({ filename: { ...string, enum: downloadNames } }), permissions: filePermissions,
    headers: [header('Range', string, 'Optional HTTP byte range for the workbook.')],
    responses: { 200: downloadResponse('XLSX workbook'), 206: downloadResponse('Partial XLSX workbook', true), 304: empty('Not modified') },
    errors: { 404: ['ERRORS.FILE.NOT_FOUND'], 416: ['ERRORS.FILE.DOWNLOAD_FAILED'] }, description: 'Downloads an approved XLSX template. Required permission depends on the exact filename.' } },
  audit: { 'GET ': { wire: data(schema('audit', 'auditPageSchema'), false), description: 'Returns filtered audit records newest first. Audit payload fields depend on the recorded action.' } },
  'client-logs': { 'POST ': { responses: { 204: empty('Batch accepted'), 429: empty('Client log rate limit reached') }, description: 'Accepts telemetry batches up to 256 KiB. The server sanitizes sensitive values before logging. The endpoint uses an IP-based rate limit.' } },
  healthz: { 'GET ': { responses: { 200: media('text/html', { const: 'ok' }, 'Process heartbeat') }, description: 'Returns the literal text ok without querying database readiness.' } },
  import: {
    'POST preview': { ...importAuth, body: upload, headers: [uploadEncoding], wire: schema('users-import', 'usersImportPreviewResponseSchema'),
      errors: { ...importUploadErrors, 500: ['ERRORS.USERS_IMPORT.PREVIEW_FAILED'] },
      description: 'Read-only preview. Requires USERS_IMPORT_ENABLED=true. Accepts at most 1 MiB, 100 records and 16 JSON container levels. UTF-8 is strict and duplicate object keys are rejected. HTTP 200 returns the preview, including any reported source issues. An eligible file gets a confirmation token bound to the exact bytes, actor, database and reviewed roles for 15 minutes. Ordinary target roles must be approved and have no protected administrative grants.' },
    'POST commit': { ...importAuth, body: upload, headers: [uploadEncoding, importKey, header('Import-Confirmation', string, 'Preview token required for a new write. An already committed identical request can replay its receipt without an unexpired token.')],
      responses: { 201: json(schema('users-import', 'usersImportCommitResponseSchema')), 200: json(schema('users-import', 'usersImportCommitResponseSchema')) },
      errors: { ...importUploadErrors,
        400: [...importUploadErrors[400], 'ERRORS.USERS_IMPORT.INVALID_IDEMPOTENCY_KEY', 'ERRORS.USERS_IMPORT.INVALID_CONFIRMATION'],
        409: ['ERRORS.USERS_IMPORT.IDEMPOTENCY_CONFLICT', 'ERRORS.USERS_IMPORT.CONFIRMATION_EXPIRED', 'ERRORS.USERS_IMPORT.STALE_PREVIEW', 'ERRORS.USERS_IMPORT.USERNAME_CONFLICT'],
        422: ['ERRORS.USERS_IMPORT.INVALID_SOURCE'], 429: [...importUploadErrors[429], 'ERRORS.USERS_IMPORT.BUSY'], 500: ['ERRORS.USERS_IMPORT.COMMIT_FAILED'],
        503: [...importUploadErrors[503], 'ERRORS.USERS_IMPORT.OUTCOME_UNCERTAIN'] },
      description: 'Requires USERS_IMPORT_ENABLED=true. Submit the exact previewed bytes under the same administrator session. Revalidates grants, target roles and uniqueness, then atomically writes all users, audit and receipt. HTTP 201 delivers credentials once. HTTP 200 with the same key and bytes returns only the committed receipt. Resolve uncertain outcomes by receipt lookup.' },
    'POST receipt': { ...importAuth, headers: [importKey], wire: schema('users-import', 'usersImportReceiptResponseSchema'),
      errors: { 400: ['ERRORS.USERS_IMPORT.INVALID_IDEMPOTENCY_KEY'], 404: ['ERRORS.USERS_IMPORT.RECEIPT_NOT_FOUND'], 429: ['ERRORS.TOO_MANY_ATTEMPTS'], 500: ['ERRORS.USERS_IMPORT.RECEIPT_FAILED'] },
      description: 'Send an empty body. Checks for a committed receipt for the submitting actor after confirmation expiry or closure of the migration window. A missing receipt only means none was visible at lookup time. The original request may still commit. This endpoint never returns credentials.' },
  },
  'homes-import': {
    'POST preview': {
      ...homesAuth,
      headers: [uploadEncoding, header('x-lang', { type: 'string', enum: ['en', 'ru'], default: 'en' }, 'Language for preview issue explanations.')],
      query: 'homes-import-preview.schema/homesImportPreviewQuerySchema',
      wire: schema('homes-import-preview', 'homesImportPreviewResponseSchema'),
      body: homesUpload,
      errors: { 400: ['ERRORS.HOMES_IMPORT.INVALID_UPLOAD', 'ERRORS.HOMES_IMPORT.INVALID_UTF8'], 403: ['ERRORS.HOMES_IMPORT.DISABLED'],
        413: ['IMPORT.FILE_TOO_LARGE'], 415: ['ERRORS.HOMES_IMPORT.UNSUPPORTED_MEDIA'], 422: ['ERRORS.VALIDATION'],
        429: ['ERRORS.TOO_MANY_ATTEMPTS'], 500: ['ERRORS.HOMES_IMPORT.PREVIEW_FAILED'],
        503: ['ERRORS.HOMES_IMPORT.CONFIRMATION_UNAVAILABLE'] },
      description: 'Read-only Homes and Partners proposal. Requires HOMES_IMPORT_ENABLED=true and a current canonical Administrator. Accepts at most 2 MiB, 1000 records and 16 JSON container levels. HTTP 200 includes applicable source, geography and identity findings with paginated details and whole-batch totals. X-Lang selects English or Russian explanations. Confirmation is available for 15 minutes for a nonempty, unblocked proposal. Paging and language do not change the reviewed-state digest.',
    },
    'POST commit': { ...homesAuth, body: homesUpload,
      headers: [uploadEncoding, importKey, header('Import-Confirmation', string, 'Required for a new write. A committed identical request can replay without a token.')],
      responses: { 200: json(homesCommit), 201: json(homesCommit) },
      errors: { 400: ['ERRORS.HOMES_IMPORT.INVALID_UPLOAD', 'ERRORS.HOMES_IMPORT.INVALID_UTF8', 'ERRORS.HOMES_IMPORT.INVALID_CONFIRMATION', ...homesRecoveryErrors[400]],
        403: ['ERRORS.HOMES_IMPORT.DISABLED'],
        409: ['ERRORS.HOMES_IMPORT.IDEMPOTENCY_CONFLICT', 'ERRORS.HOMES_IMPORT.CONFIRMATION_EXPIRED', 'ERRORS.HOMES_IMPORT.STALE_PREVIEW',
          'ERRORS.HOMES_IMPORT.BUSY', 'ERRORS.HOMES_IMPORT.ALREADY_IMPORTED'],
        413: ['IMPORT.FILE_TOO_LARGE'], 415: ['ERRORS.HOMES_IMPORT.UNSUPPORTED_MEDIA'], 429: homesRecoveryErrors[429],
        500: ['ERRORS.HOMES_IMPORT.COMMIT_FAILED'], 503: [...homesRecoveryErrors[503],
          'ERRORS.HOMES_IMPORT.TIMED_OUT', 'ERRORS.HOMES_IMPORT.OUTCOME_UNCERTAIN'] },
      description: 'A new commit requires HOMES_IMPORT_ENABLED=true. The bounded PostgreSQL transaction fences affected writes automatically and revalidates the proposal before atomically writing the graph, search projections, audit event and receipt. Submit the exact previewed bytes under the same administrator session and a new opaque idempotency key. HTTP 201 means a new commit. HTTP 200 returns the existing receipt and counts for an identical retry. Use receipt recovery if the outcome is uncertain.' },
    'POST receipt': { ...homesAuth, headers: [importKey], wire: schema('homes-import-commit', 'homesImportReceiptResponseSchema'),
      errors: { ...emptyHomesRecoveryErrors, 500: ['ERRORS.HOMES_IMPORT.RECEIPT_FAILED'] },
      description: 'Send an empty body. Retrieve receipt metadata and counts for this actor and key. If no receipt is visible, an in-flight request may still complete. Recovery remains available after the migration window closes.' },
  },
  'birthdays-import': {
    'POST preview': {
      ...birthdayAuth, headers: [uploadEncoding],
      description: 'Read-only historical birthday preview. Requires BIRTHDAYS_IMPORT_ENABLED=true. Submit both JSON documents together. A ready package gets a 15-minute confirmation bound to its exact bytes, actor, environment and resolved plan. An identical completed upload can recover the original actor’s receipt.',
      query: 'birthdays-import.schema/birthdayQuerySchema',
      wire: schema('birthdays-import', 'birthdayPreviewResponseSchema'),
      body: birthdayUpload,
      errors: { 400: ['ERRORS.BIRTHDAYS_IMPORT.INVALID_UPLOAD', 'ERRORS.BIRTHDAYS_IMPORT.INVALID_UTF8'],
        403: ['ERRORS.BIRTHDAYS_IMPORT.DISABLED'], 413: ['IMPORT.FILE_TOO_LARGE'], 415: ['ERRORS.BIRTHDAYS_IMPORT.UNSUPPORTED_MEDIA'],
        422: ['ERRORS.VALIDATION'], 429: ['ERRORS.TOO_MANY_ATTEMPTS'], 500: ['ERRORS.BIRTHDAYS_IMPORT.PREVIEW_FAILED'],
        503: [...birthdayRecoveryErrors[503], 'ERRORS.BIRTHDAYS_IMPORT.DATABASE_WORKLOAD_LIMIT'] },
    },
    'POST commit': { ...birthdayAuth, body: birthdayUpload,
      headers: [uploadEncoding, importKey, header('Import-Confirmation', string, 'Required for a new import.')],
      responses: { 200: json(birthdayCommit), 201: json(birthdayCommit) },
      description: 'Requires BIRTHDAYS_IMPORT_ENABLED=true for new writes. Submit the unchanged preview envelope. Revalidates under locks and atomically saves the graph, source keys, audit summary and receipt. Exact same-actor replays return the prior receipt without writing.',
      errors: { ...birthdayRecoveryErrors,
        400: [...birthdayRecoveryErrors[400], 'ERRORS.BIRTHDAYS_IMPORT.INVALID_UTF8', 'ERRORS.BIRTHDAYS_IMPORT.INVALID_CONFIRMATION'],
        403: ['ERRORS.BIRTHDAYS_IMPORT.DISABLED'],
        409: ['ERRORS.BIRTHDAYS_IMPORT.IDEMPOTENCY_CONFLICT', 'ERRORS.BIRTHDAYS_IMPORT.CONFIRMATION_EXPIRED',
          'ERRORS.BIRTHDAYS_IMPORT.STALE_PREVIEW', 'ERRORS.BIRTHDAYS_IMPORT.BUSY', 'ERRORS.BIRTHDAYS_IMPORT.ALREADY_IMPORTED'],
        413: ['IMPORT.FILE_TOO_LARGE'], 415: ['ERRORS.BIRTHDAYS_IMPORT.UNSUPPORTED_MEDIA'],
        500: ['ERRORS.BIRTHDAYS_IMPORT.COMMIT_FAILED'],
        503: [...birthdayRecoveryErrors[503], 'ERRORS.BIRTHDAYS_IMPORT.TIMED_OUT', 'ERRORS.BIRTHDAYS_IMPORT.OUTCOME_UNCERTAIN',
          'ERRORS.BIRTHDAYS_IMPORT.DATABASE_WORKLOAD_LIMIT'] },
    },
    'POST receipt': { ...birthdayAuth, headers: [importKey], wire: schema('birthdays-import-commit', 'birthdayReceiptResponseSchema'),
      errors: { ...birthdayRecoveryErrors, 404: ['ERRORS.BIRTHDAYS_IMPORT.RECEIPT_NOT_FOUND'], 500: ['ERRORS.BIRTHDAYS_IMPORT.RECEIPT_FAILED'] },
      description: 'Empty body. Looks up the current administrator’s receipt by key even while imports are disabled. Retain the deployment ID.',
    },
  },
  'volunteers-import': {
    'POST preview': {
      ...volunteersAuth,
      headers: [uploadEncoding, header('x-lang', { type: 'string', enum: ['en', 'ru'], default: 'en' }, 'Language for preview issue explanations.')],
      query: 'volunteers-import-preview.schema/volunteersImportPreviewQuerySchema',
      wire: schema('volunteers-import-preview', 'volunteersImportPreviewResponseSchema'),
      body: volunteersUpload,
      errors: { 400: ['ERRORS.VOLUNTEERS_IMPORT.INVALID_UPLOAD', 'ERRORS.VOLUNTEERS_IMPORT.INVALID_UTF8'],
        403: ['ERRORS.VOLUNTEERS_IMPORT.DISABLED'], 413: ['IMPORT.FILE_TOO_LARGE'], 415: ['ERRORS.VOLUNTEERS_IMPORT.UNSUPPORTED_MEDIA'],
        422: ['ERRORS.VALIDATION'], 429: ['ERRORS.TOO_MANY_ATTEMPTS'], 500: ['ERRORS.VOLUNTEERS_IMPORT.PREVIEW_FAILED'],
        503: ['ERRORS.VOLUNTEERS_IMPORT.CONFIRMATION_UNAVAILABLE', 'ERRORS.VOLUNTEERS_IMPORT.DATABASE_WORKLOAD_LIMIT'] },
      description: 'Read-only Volunteers import preview. Requires VOLUNTEERS_IMPORT_ENABLED=true. Resolves users and address references and checks exact stored contact types and values. A batch without blockers receives a 15-minute confirmation bound to the exact upload, actor, deployment and reviewed state. A batch with manual geography requires explicit acknowledgement at Commit. Signing uses VOLUNTEERS_IMPORT_CONFIRMATION_KEY and VOLUNTEERS_IMPORT_DEPLOYMENT_ID.',
    },
    'POST commit': { ...volunteersAuth, body: volunteersUpload,
      headers: [uploadEncoding, importKey, header('Import-Confirmation', string, 'Required for a new write.'),
        header('Import-Acknowledge-Manual-Geography', { const: 'true' }, 'Send true when the batch includes manual geography warnings.')],
      responses: { 200: json(volunteersCommit), 201: json(volunteersCommit) },
      errors: { ...volunteersRecoveryErrors,
        400: [...volunteersRecoveryErrors[400], 'ERRORS.VOLUNTEERS_IMPORT.INVALID_UTF8', 'ERRORS.VOLUNTEERS_IMPORT.INVALID_CONFIRMATION'],
        403: ['ERRORS.VOLUNTEERS_IMPORT.DISABLED'],
        409: ['ERRORS.VOLUNTEERS_IMPORT.IDEMPOTENCY_CONFLICT', 'ERRORS.VOLUNTEERS_IMPORT.CONFIRMATION_EXPIRED',
          'ERRORS.VOLUNTEERS_IMPORT.STALE_PREVIEW', 'ERRORS.VOLUNTEERS_IMPORT.BUSY', 'ERRORS.VOLUNTEERS_IMPORT.ALREADY_IMPORTED',
          'ERRORS.VOLUNTEERS_IMPORT.MANUAL_GEOGRAPHY_ACKNOWLEDGEMENT_REQUIRED'],
        413: ['IMPORT.FILE_TOO_LARGE'], 415: ['ERRORS.VOLUNTEERS_IMPORT.UNSUPPORTED_MEDIA'],
        500: ['ERRORS.VOLUNTEERS_IMPORT.COMMIT_FAILED'],
        503: [...volunteersRecoveryErrors[503], 'ERRORS.VOLUNTEERS_IMPORT.TIMED_OUT', 'ERRORS.VOLUNTEERS_IMPORT.OUTCOME_UNCERTAIN',
          'ERRORS.VOLUNTEERS_IMPORT.DATABASE_WORKLOAD_LIMIT'] },
      description: `A new commit requires VOLUNTEERS_IMPORT_ENABLED=true. ${catalogueCommitLocks} Submit the exact previewed bytes and a fresh idempotency key. Writes Volunteers, related records, search projections, audit, and a receipt with mappings atomically. An exact replay returns the existing receipt, counts and mappings without the confirmation header or import flags. Use receipt recovery if the outcome is uncertain.` },
    'POST receipt': { ...volunteersAuth, headers: [importKey], wire: schema('volunteers-import-commit', 'volunteersImportReceiptResponseSchema'),
      errors: { ...volunteersRecoveryErrors, 404: ['ERRORS.VOLUNTEERS_IMPORT.RECEIPT_NOT_FOUND'], 500: ['ERRORS.VOLUNTEERS_IMPORT.RECEIPT_FAILED'] },
      description: 'Send an empty body. The submitting administrator can recover counts and source-row and institute mappings by key after the import flags are disabled. A request still in progress may commit after a receipt lookup returns no result.' },
  },
  'seniors-import': {
    'POST preview': {
      ...seniorsAuth,
      headers: [uploadEncoding, header('x-lang', { type: 'string', enum: ['en', 'ru'], default: 'en' }, 'Language for preview issue explanations.')],
      query: 'seniors-import-preview.schema/seniorsImportPreviewQuerySchema',
      wire: schema('seniors-import-preview', 'seniorsImportPreviewResponseSchema'),
      body: seniorsUpload,
      errors: { 400: ['ERRORS.SENIORS_IMPORT.INVALID_UPLOAD', 'ERRORS.SENIORS_IMPORT.INVALID_UTF8'],
        403: ['ERRORS.SENIORS_IMPORT.DISABLED'], 413: ['IMPORT.FILE_TOO_LARGE'], 415: ['ERRORS.SENIORS_IMPORT.UNSUPPORTED_MEDIA'],
        422: ['ERRORS.VALIDATION'], 429: ['ERRORS.TOO_MANY_ATTEMPTS'], 500: ['ERRORS.SENIORS_IMPORT.PREVIEW_FAILED'],
        503: ['ERRORS.SENIORS_IMPORT.CONFIRMATION_UNAVAILABLE'] },
      description: 'Read-only Seniors import preview. Requires SENIORS_IMPORT_ENABLED=true. Homes resolve by exact name and normalized current region. HTTP 200 includes batch counts and a page of validation and duplicate findings. A batch with no blocking findings receives a 15-minute confirmation bound to the exact upload, actor, environment and reviewed plan. Signing uses SENIORS_IMPORT_CONFIRMATION_KEY and SENIORS_IMPORT_DEPLOYMENT_ID.',
    },
    'POST commit': { ...seniorsAuth, body: seniorsUpload,
      headers: [uploadEncoding, importKey, header('Import-Confirmation', string, 'Required for a new write. A committed identical request can replay without a token.')],
      responses: { 200: json(seniorsCommit), 201: json(seniorsCommit) },
      errors: { ...seniorsRecoveryErrors,
        400: [...seniorsRecoveryErrors[400], 'ERRORS.SENIORS_IMPORT.INVALID_UTF8', 'ERRORS.SENIORS_IMPORT.INVALID_CONFIRMATION'],
        403: ['ERRORS.SENIORS_IMPORT.DISABLED'],
        409: ['ERRORS.SENIORS_IMPORT.IDEMPOTENCY_CONFLICT', 'ERRORS.SENIORS_IMPORT.CONFIRMATION_EXPIRED',
          'ERRORS.SENIORS_IMPORT.STALE_PREVIEW', 'ERRORS.SENIORS_IMPORT.BUSY', 'ERRORS.SENIORS_IMPORT.ALREADY_IMPORTED'],
        413: ['IMPORT.FILE_TOO_LARGE'], 415: ['ERRORS.SENIORS_IMPORT.UNSUPPORTED_MEDIA'],
        500: ['ERRORS.SENIORS_IMPORT.COMMIT_FAILED'],
        503: [...seniorsRecoveryErrors[503], 'ERRORS.SENIORS_IMPORT.TIMED_OUT', 'ERRORS.SENIORS_IMPORT.OUTCOME_UNCERTAIN'] },
      description: `A new commit requires SENIORS_IMPORT_ENABLED=true. ${catalogueCommitLocks} Submit the exact previewed bytes, confirmation and an opaque idempotency key. Writes new Seniors, legacy ID associations, search projections, audit and receipt atomically. Existing Seniors are preserved. An exact retry returns the existing receipt and counts. Use receipt recovery if the outcome is uncertain.` },
    'POST receipt': { ...seniorsAuth, headers: [importKey], wire: schema('seniors-import-commit', 'seniorsImportReceiptResponseSchema'),
      errors: { ...seniorsRecoveryErrors, 404: ['ERRORS.SENIORS_IMPORT.RECEIPT_NOT_FOUND'], 500: ['ERRORS.SENIORS_IMPORT.RECEIPT_FAILED'] },
      description: 'Send an empty body. Retrieve receipt metadata and counts for the original actor and key with current Administrator grants. Recovery works with both import flags disabled and requires the same deployment binding. A missing receipt may indicate that the commit is still in flight.' },
  },
  'api-docs': {
    'GET ': { responses: { 200: media('text/html', string, 'Swagger UI page') } },
    'GET openapi.json': { responses: { 200: media('application/json', { type: 'object', required: ['openapi', 'info', 'paths'], description: 'The OpenAPI document in which this operation is described.' }, 'CARDS OpenAPI 3.1 document') } },
    'GET swagger-initializer.js': { responses: { 200: media('application/javascript', string, 'Local Swagger UI initialization') } },
    'GET assets/{name}': { params: object({ name: { enum: ['swagger-ui.css', 'swagger-ui-bundle.js'] } }), responses: { 200: {
      description: 'Local Swagger UI stylesheet or JavaScript bundle.', content: { 'text/css': { schema: string }, 'application/javascript': { schema: string } },
    } } },
  },
};
