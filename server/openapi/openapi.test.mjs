import assert from 'node:assert/strict';
import { before, test } from 'node:test';
import { access, readFile } from 'node:fs/promises';
import express from 'express';
import request from 'supertest';
import { z } from 'zod';
import { parseUsersImportSource } from '../../shared/dist/schemas/users-import.schema.js';
import { generateDocument } from './document.mjs';
import { inventory } from './inventory.mjs';
import { toWireSchema } from './schemas.mjs';
import { validateDocument } from './validate.mjs';
import router from '../routes/openapi-docs.js';

let document;
before(async () => { document = await generateDocument(); });

test('generates a valid and deterministic OpenAPI document covering every explicit mount', async () => {
  assert.equal(document.openapi, '3.1.0');
  assert.equal(validateDocument(document), inventory().length);
  const artifact = (await readFile(new URL('../../docs/api/openapi.json', import.meta.url), 'utf8')).replaceAll('\r\n', '\n');
  const generated = `${JSON.stringify(document, null, 2)}\n`;
  assert.ok(`${JSON.stringify(await generateDocument(), null, 2)}\n` === generated, 'Repeated generation must produce identical bytes');
  assert.ok(`${JSON.stringify(document, null, 2)}\n` === generated, 'Generation must leave previous documents intact');
  if (artifact !== generated) {
    const expected = artifact.split('\n');
    const actual = generated.split('\n');
    const first = actual.findIndex((line, i) => line !== expected[i]);
    assert.fail(`Stale spec at line ${first + 1}: expected ${expected[first]}, generated ${actual[first]}`);
  }
});

test('validation catches missing operations, invalid documents, duplicate IDs, unresolved references and missing path parameters', () => {
  const modify = update => { const copy = structuredClone(document); update(copy); return copy; };
  const target = '/api/files/download/{filename}';
  assert.throws(() => validateDocument(modify(copy => { delete copy.paths[target]; })), /Endpoint inventory differs/);
  assert.throws(() => validateDocument(modify(copy => { delete copy.info.title; })), /Invalid OpenAPI/);
  assert.throws(() => validateDocument(modify(copy => { copy.paths[target].get.operationId = copy.paths['/healthz'].get.operationId; })), /duplicate operationId/);
  assert.throws(() => validateDocument(modify(copy => { copy.paths[target].get.parameters = []; })), /Required path parameters/);
  assert.throws(() => validateDocument(modify(copy => { copy.paths[target].get.responses[200].content['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'].schema = { $ref: '#/components/schemas/Unknown' }; })), /Unresolved reference/);
});

test('describes actual session mechanisms, permission checks and binary files', () => {
  assert.deepEqual(document.paths['/api/session/sign-in'].post.security, []);
  assert.deepEqual(document.paths['/api/session/refresh'].post.security, [{ refreshCookie: [] }]);
  assert.deepEqual(document.paths['/api/session/password'].patch.security, [{ bearerAuth: [] }]);
  assert.match(document.paths['/api/session/password'].patch.description, /Pending mandatory password replacement is allowed/);
  assert.equal(document.paths['/api/audit'].get['x-administrator-only'], true);
  assert.deepEqual(document.paths['/api/audit'].get['x-permissions'].codes, ['VIEW_AUDIT_LOG']);
  assert.equal(document.paths['/api/users/change-password'].patch['x-administrator-only'], undefined);
  assert.equal(document.paths['/api/reports/get-report'].post['x-permissions'].mode, 'conditional');
  assert.ok(document.paths['/api/reports/get-report'].post.responses[200].content['application/json']);
  const files = document.paths['/api/files/download/{filename}'].get;
  const content = files.responses[200].content;
  assert.equal(content['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'].schema.format, 'binary');
  assert.equal(content['application/json'], undefined);
  assert.ok(files.responses[206].headers['Content-Range']);
});

test('keeps request and serialized response types distinct and rejects unsupported wire types', () => {
  const requestSchema = document.components.schemas['user.userDraftSchema.input'];
  const response = document.components.schemas['user.userSchema.output'];
  assert.equal(requestSchema.additionalProperties, false);
  assert.equal(requestSchema.properties.password.writeOnly, true);
  assert.equal(response.properties.dateOfStart.format, 'date-time');
  assert.equal(response.properties.password, undefined);
  const query = document.paths['/api/toponyms/get-toponyms-list'].get.parameters.find(item => item.name === 'ids');
  assert.equal(query.required, false);
  assert.equal(query.explode, true);
  assert.throws(() => toWireSchema(z.symbol(), 'output', 'unsupported'), /wire override/);
});

test('binds import documentation to the raw upload and one-time disclosure status', () => {
  const preview = document.paths['/api/users/import/preview'].post;
  const commit = document.paths['/api/users/import/commit'].post;
  const receipt = document.paths['/api/users/import/receipt'].post;
  const body = preview.requestBody;
  assert.equal(body['x-max-upload-bytes'], 1048576);
  assert.equal(body['x-max-json-depth'], 16);
  assert.equal(body.content['application/json'].schema.maxItems, 100);
  assert.equal(parseUsersImportSource(JSON.stringify(body.content['application/json'].example)).summary.sourceValid, true);
  assert.match(preview.description, /15 minutes/);
  for (const endpoint of [preview, commit, receipt]) {
    assert.deepEqual(endpoint.security, [{ bearerAuth: [] }]);
    assert.equal(endpoint['x-administrator-only'], true);
    assert.deepEqual(endpoint['x-permissions'].codes, ['IMPORT_USERS', 'ADD_NEW_USER']);
    assert.equal(endpoint.responses[200].headers['Cache-Control'].schema.const, 'no-store');
  }
  assert.ok(commit.parameters.some(parameter => parameter.name === 'Idempotency-Key' && parameter.required));
  assert.ok(commit.parameters.some(parameter => parameter.name === 'Import-Confirmation'));
  assert.equal(commit.responses[200].content['application/json'].schema.allOf[1].properties.data.properties.replayed.const, true);
  assert.equal(commit.responses[201].content['application/json'].schema.allOf[1].properties.data.properties.replayed.const, false);
  assert.equal(receipt.requestBody, undefined);
  assert.match(receipt.description, /may still commit/);
});

test('documents the private Homes preview and commit uploads and protected receipt recovery', () => {
  const preview = document.paths['/api/homes/import/preview'].post;
  assert.deepEqual(preview.security, [{ bearerAuth: [] }]);
  assert.equal(preview['x-administrator-only'], true);
  assert.deepEqual(preview['x-permissions'].codes, ['IMPORT_HOMES', 'ADD_NEW_HOME', 'ADD_NEW_PARTNER', 'EDIT_PARTNER']);
  assert.equal(preview.requestBody['x-max-upload-bytes'], 2097152);
  assert.equal(preview.requestBody['x-max-json-depth'], 16);
  const packageName = 'homes-import.homesImportPackageSchema.input';
  assert.equal(preview.requestBody.content['application/json'].schema.$ref, '#/components/schemas/' + packageName);
  const upload = document.components.schemas[packageName];
  assert.equal(upload.properties.version.const, 1);
  assert.equal(upload.properties.homes.maxItems, 1000);
  assert.deepEqual([...upload.required].sort(), ['homes', 'partners', 'relationships', 'version']);
  assert.equal(upload.additionalProperties, false);
  const countryId = upload.properties.homes.items.properties.address.properties.countryId;
  assert.deepEqual([...countryId.enum].sort((left, right) => left - right), [19, 143]);
  assert.deepEqual(preview.parameters.filter(parameter => parameter.in === 'query').map(parameter => parameter.name),
    ['homeOffset', 'partnerOffset', 'issueOffset']);
  for (const response of Object.values(preview.responses)) assert.equal(response.headers['Cache-Control'].schema.const, 'no-store');
  assert.equal(preview.responses[422].content['application/json'].schema.$ref, '#/components/schemas/PrivateError');
  const commit = document.paths['/api/homes/import/commit'].post;
  assert.deepEqual(commit.requestBody, preview.requestBody);
  assert.ok(commit.responses[403]['x-error-codes'].includes('ERRORS.HOMES_IMPORT.DISABLED'));
  assert.ok(!commit.responses[403]['x-error-codes'].includes('ERRORS.HOMES_IMPORT.MAINTENANCE_REQUIRED'));
  assert.ok(commit.responses[409]['x-error-codes'].includes('ERRORS.HOMES_IMPORT.BUSY'));
  for (const path of ['/api/homes/create-home', '/api/partners/create-partner', '/api/seniors/create-senior',
    '/api/volunteers/create-volunteer', '/api/toponyms/create-toponym']) {
    assert.deepEqual(document.paths[path].post.responses[503]['x-error-codes'], ['ERRORS.CATALOGUE_IMPORT.BUSY']);
  }
  assert.equal(commit.responses[200].content['application/json'].schema.allOf[1].properties.data.properties.replayed.const, true);
  assert.equal(commit.responses[201].content['application/json'].schema.allOf[1].properties.data.properties.replayed.const, false);
  assert.deepEqual(Object.keys(document.paths).filter(path => path.startsWith('/api/homes/import/')).sort(),
    ['commit', 'preview', 'receipt'].map(route => '/api/homes/import/' + route));
  for (const route of ['commit', 'receipt']) {
    const operation = document.paths['/api/homes/import/' + route].post;
    assert.deepEqual(operation['x-permissions'], preview['x-permissions']);
    assert.equal(operation['x-administrator-only'], true);
    assert.ok(operation.parameters.some(parameter => parameter.name === 'Idempotency-Key' && parameter.required));
    for (const response of Object.values(operation.responses)) assert.equal(response.headers['Cache-Control'].schema.const, 'no-store');
  }
});

test('documents the private Seniors preview, commit and receipt contracts', () => {
  const preview = document.paths['/api/seniors/import/preview'].post;
  assert.equal(preview['x-administrator-only'], true);
  assert.deepEqual(preview['x-permissions'].codes, ['IMPORT_SENIORS', 'ADD_NEW_SENIOR']);
  assert.equal(preview.requestBody['x-max-upload-bytes'], 10 * 1024 * 1024);
  assert.equal(preview.requestBody.content['application/json'].schema.maxItems, 5000);
  assert.ok(preview.parameters.some(parameter => parameter.name === 'issueOffset' && parameter.in === 'query'));
  assert.equal(preview.responses[422].content['application/json'].schema.$ref, '#/components/schemas/PrivateError');
  for (const response of Object.values(preview.responses)) assert.equal(response.headers['Cache-Control'].schema.const, 'no-store');
  const commit = document.paths['/api/seniors/import/commit'].post;
  const receipt = document.paths['/api/seniors/import/receipt'].post;
  assert.deepEqual(commit.requestBody, preview.requestBody);
  assert.ok(commit.responses[403]['x-error-codes'].includes('ERRORS.SENIORS_IMPORT.DISABLED'));
  assert.ok(!commit.responses[403]['x-error-codes'].includes('ERRORS.SENIORS_IMPORT.MAINTENANCE_REQUIRED'));
  assert.ok(commit.responses[409]['x-error-codes'].includes('ERRORS.SENIORS_IMPORT.BUSY'));
  for (const [status, replayed] of [[200, true], [201, false]]) {
    assert.equal(commit.responses[status].content['application/json'].schema.allOf[1].properties.data.properties.replayed.const, replayed);
  }
  assert.ok(commit.parameters.some(parameter => parameter.name === 'Import-Confirmation'));
  assert.equal(receipt.requestBody, undefined);
  for (const operation of [commit, receipt]) {
    assert.deepEqual(operation['x-permissions'], preview['x-permissions']);
    assert.equal(operation['x-administrator-only'], true);
    assert.ok(operation.parameters.some(parameter => parameter.name === 'Idempotency-Key' && parameter.required));
    for (const response of Object.values(operation.responses)) assert.equal(response.headers['Cache-Control'].schema.const, 'no-store');
  }
});

test('all birthday endpoints require the canonical Administrator and all four grants', () => {
  for (const action of ['preview', 'commit', 'receipt']) {
    const operation = document.paths['/api/birthdays/import/' + action].post;
    assert.equal(operation['x-administrator-only'], true);
    assert.deepEqual(operation['x-permissions'], {
      mode: 'all', codes: ['IMPORT_ORDERS', 'ADD_NEW_OCCASION', 'ADD_NEW_RECIPIENT', 'ADD_NEW_ORDER'],
    });
  }
});

test('documents the private Volunteers preview, commit and receipt contracts', () => {
  const operation = document.paths['/api/volunteers/import/preview'].post;
  assert.equal(operation['x-administrator-only'], true);
  assert.deepEqual(operation['x-permissions'].codes, ['IMPORT_VOLUNTEERS', 'ADD_NEW_VOLUNTEER']);
  assert.equal(operation.requestBody['x-max-upload-bytes'], 10 * 1024 * 1024);
  assert.equal(operation.requestBody.content['application/json'].schema.maxItems, 5000);
  assert.ok(operation.parameters.some(parameter => parameter.name === 'issueOffset' && parameter.in === 'query'));
  assert.equal(operation.responses[422].content['application/json'].schema.$ref, '#/components/schemas/PrivateError');
  for (const response of Object.values(operation.responses)) assert.equal(response.headers['Cache-Control'].schema.const, 'no-store');
  const commit = document.paths['/api/volunteers/import/commit'].post;
  const receipt = document.paths['/api/volunteers/import/receipt'].post;
  assert.deepEqual(commit.requestBody, operation.requestBody);
  assert.ok(commit.responses[403]['x-error-codes'].includes('ERRORS.VOLUNTEERS_IMPORT.DISABLED'));
  assert.ok(!commit.responses[403]['x-error-codes'].includes('ERRORS.VOLUNTEERS_IMPORT.MAINTENANCE_REQUIRED'));
  assert.ok(commit.responses[409]['x-error-codes'].includes('ERRORS.VOLUNTEERS_IMPORT.BUSY'));
  for (const [status, replayed] of [[200, true], [201, false]]) {
    assert.equal(commit.responses[status].content['application/json'].schema.allOf[1].properties.data.properties.replayed.const, replayed);
  }
  assert.ok(commit.parameters.some(parameter => parameter.name === 'Import-Confirmation'));
  assert.ok(commit.parameters.some(parameter => parameter.name === 'Import-Acknowledge-Manual-Geography' && parameter.schema.const === 'true'));
  assert.equal(receipt.requestBody, undefined);
  for (const endpoint of [commit, receipt]) {
    assert.deepEqual(endpoint['x-permissions'], operation['x-permissions']);
    assert.equal(endpoint['x-administrator-only'], true);
    assert.ok(endpoint.parameters.some(parameter => parameter.name === 'Idempotency-Key' && parameter.required));
    for (const response of Object.values(endpoint.responses)) assert.equal(response.headers['Cache-Control'].schema.const, 'no-store');
  }
});

test('serves local docs only when explicitly enabled in development', async () => {
  const previous = [process.env.NODE_ENV, process.env.OPENAPI_UI_ENABLED];
  const app = express();
  app.use('/api-docs', router);
  const get = (path, host = 'localhost:8080') => request(app).get(path).set('Host', host);
  try {
    process.env.NODE_ENV = 'development';
    delete process.env.OPENAPI_UI_ENABLED;
    await get('/api-docs').expect(404);
    process.env.OPENAPI_UI_ENABLED = 'true';
    await get('/api-docs', 'example.invalid').expect(404);
    await get('/api-docs').expect(200).expect('Cache-Control', 'no-store');
    const spec = await get('/api-docs/openapi.json').expect(200).expect('Content-Type', /application\/json/);
    assert.deepEqual(spec.body.servers, document.servers);
    const init = await get('/api-docs/swagger-initializer.js').expect(200);
    assert.match(init.text, /persistAuthorization: false/);
    assert.match(init.text, /validatorUrl: null/);
    assert.match(init.text, /origin !== window.location.origin/);
    await get('/api-docs/assets/swagger-ui.css').expect(200).expect('Content-Type', /text\/css/);
    await get('/api-docs/assets/swagger-ui-bundle.js').expect(200);
    await get('/api-docs/assets/package.json').expect(404);
    process.env.NODE_ENV = 'production';
    for (const path of ['/api-docs', '/api-docs/openapi.json', '/api-docs/assets/swagger-ui.css', '/api-docs/swagger-initializer.js']) {
      await get(path).expect(404);
    }
    await assert.rejects(access(new URL('../../public/openapi.json', import.meta.url)), { code: 'ENOENT' });
  } finally {
    for (const [index, name] of ['NODE_ENV', 'OPENAPI_UI_ENABLED'].entries()) {
      if (previous[index] === undefined) delete process.env[name];
      else process.env[name] = previous[index];
    }
  }
});
