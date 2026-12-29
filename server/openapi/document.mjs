import { inventory } from './inventory.mjs';
import { contracts, tags } from './contracts.mjs';
import { componentName, nil, object, shared, sharedSchema, string, nullable, walk } from './schemas.mjs';
import { isAdministratorOnlyOperation } from '../shared/operations.js';

const errors = {
  400: 'Malformed request or invalid supplied value.', 401: 'Missing, invalid or ineligible session.',
  403: 'The actor lacks permission, is ineligible for the operation or must replace their password.',
  404: 'The requested record or resource was not found.', 409: 'Conflicting state prevents this operation.',
  413: 'The request exceeds the applicable size limit.', 415: 'Unsupported media type or content encoding.',
  416: 'The requested workbook byte range cannot be satisfied.', 422: 'Request validation or a business rule rejected the input.',
  423: 'The account is restricted or temporarily locked.', 429: 'The applicable request or workload limit was reached.',
  500: 'The server could not complete the request.', 503: 'The operation is unavailable or the commit outcome is uncertain.',
};
const errorEnvelope = object({ code: string, data: { description: 'Application-specific error metadata, or null.' }, correlationId: nullable(string) }, ['code', 'data']);
const privateErrorEnvelope = object({ ...errorEnvelope.properties, data: nil }, ['code', 'data']);
const register = name => ({ $ref: `#/components/schemas/${name}` });
const media = (schema, description) => ({ description, content: { 'application/json': { schema } } });
const importGroups = new Set(['import', 'homes-import', 'seniors-import', 'volunteers-import', 'birthdays-import']);
const correlationParameters = Object.fromEntries(['X-Request-Id', 'X-Correlation-Id'].map(name => [name, {
  name, in: 'header', description: 'Optional upstream correlation identifier. The server assigns one if none is valid.',
  schema: { type: 'string', minLength: 1, maxLength: 128, pattern: '^[A-Za-z0-9._-]+$' },
}]));

function operationKey(route) {
  const path = route.path.replace(/\/$/, '');
  const [, group, ...parts] = path.replace(/^\/api\//, '/').split('/');
  const importGroup = group === 'users' ? 'import' : `${group}-import`;
  return parts[0] === 'import' && importGroups.has(importGroup)
    ? { path, group: importGroup, key: `${route.method.toUpperCase()} ${parts.slice(1).join('/')}` }
    : { path, group, key: `${route.method.toUpperCase()} ${parts.join('/')}` };
}

function paramList(schema, location, route) {
  if (!schema.properties) throw new Error(`Document the non-object ${location} parameters for ${route.path}`);
  return Object.entries(schema.properties).map(([name, definition]) => {
    const repeated = location === 'query' && definition.type === 'array';
    const defaultsToEmpty = repeated && route.path.startsWith('/api/toponyms/');
    return {
      name, in: location, required: location === 'path' || (!defaultsToEmpty && (schema.required ?? []).includes(name)),
      ...(repeated && { style: 'form', explode: true }), schema: definition,
      ...(repeated && { description: `Use repeated query parameters for multiple values.${defaultsToEmpty ? ' Omission selects no values.' : ''}` }),
    };
  });
}

function responseErrors(route, spec, requestBody, auth, group, permission) {
  const statuses = { ...route.errors };
  if (group !== 'healthz' && group !== 'api-docs') statuses[500] ??= [];
  if (auth) statuses[401] ??= ['ERRORS.UNAUTHORIZED'];
  if (auth === 'requireAuth' || permission) statuses[403] ??= [];
  if (auth === 'requireAuth') statuses[403] = [...statuses[403], 'ERRORS.PASSWORD_CHANGE_REQUIRED'];
  if (permission) statuses[403] = [...statuses[403], 'ERRORS.FORBIDDEN'];
  if (route.validations.length) statuses[422] = [...(statuses[422] ?? []), 'ERRORS.VALIDATION'];
  if (requestBody && !importGroups.has(group)) {
    statuses[400] ??= [];
    statuses[413] ??= [];
  }
  if (group === 'api-docs') statuses[404] ??= [];
  for (const code of route.statuses) if (code >= 400) statuses[code] ??= [];
  for (const [code, tags] of Object.entries(spec.errors ?? {})) statuses[code] = [...(statuses[code] ?? []), ...tags];
  const privateRoute = group === 'session' || importGroups.has(group) || /\/(reset-password|change-password|create-user)$/.test(route.path);
  return Object.fromEntries(Object.entries(statuses).map(([status, codes]) => {
    const response = group === 'api-docs' && status === '404'
      ? { description: 'Documentation is unavailable in this environment or from this address.' }
      : media(register(privateRoute ? 'PrivateError' : 'ApiError'), errors[status] ?? 'The operation was rejected.');
    return [status, { ...response, ...(codes.length && { 'x-error-codes': [...new Set(codes)].sort() }) }];
  }));
}

export async function generateDocument() {
  const schemas = { ApiError: errorEnvelope, PrivateError: privateErrorEnvelope };
  const getSchema = async (binding, io) => {
    const name = componentName(binding, io);
    return schemas[name] ??= await sharedSchema(name);
  };
  const paths = {};
  const covered = new Set();
  for (const route of inventory()) {
    const { path, group, key } = operationKey(route);
    const spec = contracts[group]?.[key];
    if (!spec) throw new Error(`Document the mounted route ${route.method.toUpperCase()} ${path}`);
    covered.add(`${group}:${key}`);
    const auth = spec.auth ?? route.auth;
    const permission = spec.permissions ?? route.permission;
    const administrator = spec.administrator ?? (!!permission?.codes?.length &&
      (permission.mode === 'all' ? permission.codes.some(isAdministratorOnlyOperation) : permission.codes.every(isAdministratorOnlyOperation)));
    const params = [...(spec.headers ?? []), ...(importGroups.has(group) ? [] : Object.keys(correlationParameters)
      .map(name => ({ $ref: `#/components/parameters/${name}` })))];
    const inputBody = route.validations.find(item => item.target === 'body');
    const bodySchema = spec.request ?? (inputBody?.schema ? shared(inputBody.schema, 'input') : undefined);
    const body = spec.body ?? (bodySchema ? { required: true, content: { 'application/json': { schema: bodySchema } } } : undefined);
    if (inputBody && !body) throw new Error(`Missing request body documentation for ${path}`);
    for (const item of route.validations.filter(item => item.target !== 'body')) {
      const location = item.target === 'params' ? 'path' : item.target;
      const source = location === 'path' && spec.params ? spec.params : await getSchema(item.schema, 'input');
      params.push(...paramList(source, location, route));
    }
    if (spec.params && !route.validations.some(item => item.target === 'params')) params.push(...paramList(spec.params, 'path', route));
    if (spec.query) params.push(...paramList(await getSchema(spec.query, 'input'), 'query', route));
    const status = route.statuses.find(code => code < 300) ?? 200;
    const responses = {
      ...responseErrors(route, spec, body, auth, group, permission),
      ...(spec.responses ?? { [status]: media(spec.wire, 'Successful response.') }),
    };
    if (importGroups.has(group) && key === 'POST commit') {
      for (const [status, replayed] of [[200, true], [201, false]]) {
        const entity = { 'homes-import': 'Homes', 'seniors-import': 'Seniors', 'volunteers-import': 'Volunteers',
          'birthdays-import': 'historical birthday' }[group];
        const details = group === 'volunteers-import' ? 'counts and mappings' : 'counts';
        const description = group === 'import' ?
          (replayed ? 'Previously committed receipt. No temporary credentials.' : 'Newly committed batch with one-time temporary credentials and receipt.') :
          (replayed ? `Previously committed ${entity} receipt and ${details}.` : `New ${entity} receipt and persisted ${details}.`);
        const shape = responses[status].content['application/json'].schema;
        responses[status] = media({ allOf: [shape, {
          type: 'object', properties: { data: { type: 'object', properties: { replayed: { const: replayed } } } },
        }] }, description);
      }
    }
    for (const [status, response] of Object.entries(responses)) {
      const headers = {
        'X-Request-Id': { description: 'Correlation identifier assigned by the server.', schema: string },
        ...(spec.noStore && { 'Cache-Control': { description: 'The response is not cacheable.', schema: { const: 'no-store' } } }),
        ...(status.startsWith('2') && spec.headersOut), ...response.headers,
      };
      if (status === '429' && (importGroups.has(group) || key === 'PATCH password' || key.endsWith('password'))) {
        headers['Retry-After'] = { description: 'Seconds until the applicable rate limit resets, when supplied.', schema: { type: 'integer', minimum: 1 } };
      }
      if (status === '429' && key === 'POST sign-in') headers['Retry-After'] = { description: 'Seconds until the sign-in rate limit resets.', schema: { type: 'integer', minimum: 1 } };
      responses[status] = { ...response, headers };
    }
    const slug = path.replace(/^\/api\//, '/').split(/[^\w]+/).filter(Boolean);
    const operationId = route.method + slug.map(word => word[0].toUpperCase() + word.slice(1)).join('');
    const label = key.slice(key.indexOf(' ') + 1).replace(/\/\{\w+\}/g, '').replaceAll('-', ' ').replaceAll('{', '').replaceAll('}', '') || tags[group];
    const summary = label[0].toUpperCase() + label.slice(1);
    const description = [spec.description ?? `${summary} in the ${tags[group]} API.`,
      group === 'api-docs' && 'Available on localhost:8080 with NODE_ENV=development and OPENAPI_UI_ENABLED=true.',
      auth === 'requireAuth' && 'Requires a current bearer token, an unrestricted account and completion of mandatory password replacement.',
      auth === 'requirePasswordSession' && 'A current bearer token is required. Pending mandatory password replacement is allowed.',
      administrator && 'Requires live verified canonical Administrator identity as well as the applicable grants.',
    ].filter(Boolean).join(' ');
    const operation = { operationId, tags: [tags[group]], summary, description,
      security: spec.security ?? (auth ? [{ bearerAuth: [] }] : []),
      ...(permission && { 'x-permissions': permission }),
      ...(administrator && { 'x-administrator-only': true }),
      ...(group === 'api-docs' && { 'x-development-only': true }),
      ...(params.length && { parameters: params }), ...(body && { requestBody: body }), responses,
    };
    (paths[path] ??= {})[route.method] = operation;
  }
  for (const [group, groupContracts] of Object.entries(contracts)) {
    for (const key of Object.keys(groupContracts)) if (!covered.has(`${group}:${key}`)) throw new Error(`Documentation has no mounted route: ${group} ${key}`);
  }
  const names = new Set();
  const collect = node => walk(node, ({ $ref }) => {
    const match = $ref?.match(/^#\/components\/schemas\/([^/]+)/);
    if (match && !schemas[match[1]]) names.add(match[1]);
  });
  collect(paths);
  for (const name of names) {
    schemas[name] = await sharedSchema(name);
    collect(schemas[name]);
  }
  return {
    openapi: '3.1.0', info: { title: 'CARDS HTTP API', version: '1.0.0',
      description: 'Explicit Express routes for CARDS. HTTP HEAD and OPTIONS handled implicitly by Express or CORS, and public static files, are infrastructure rather than separate API operations. Application request IDs are returned in X-Request-Id. Outside Users Import, a valid caller-provided X-Request-Id or X-Correlation-Id can be reused. See the repository documentation for refinements, report scope and import recovery.' },
    servers: [{ url: 'http://localhost:8080', description: 'Local development API' }],
    tags: [...new Set(Object.values(tags))].map(name => ({ name })), paths: Object.fromEntries(Object.entries(paths).sort()),
    components: { parameters: correlationParameters, schemas: Object.fromEntries(Object.entries(schemas).sort()), securitySchemes: {
      bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT', description: 'Send Authorization: Bearer <access token>. Access is validated against live account and credential state.' },
      refreshCookie: { type: 'apiKey', in: 'cookie', name: 'rt', description: 'HttpOnly refresh JWT issued by sign-in and rotated by refresh. Browsers send it to /api/session.' },
    } },
  };
}
