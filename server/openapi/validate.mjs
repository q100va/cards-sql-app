import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import openapiSchemas from '@apidevtools/openapi-schemas';
import { inventory } from './inventory.mjs';
import { walk } from './schemas.mjs';

const ajv = new Ajv2020({ strict: false, allErrors: true });
addFormats(ajv);
ajv.addFormat('media-range', /^[\w!#$%&'+.^`|~*-]+\/[\w!#$%&'+.^`|~*-]+(?:\s*;\s*[^;]+)*$/);
const meta = structuredClone(openapiSchemas.openapiV31);
// A Reference Object can use a relative URI, including a local JSON Pointer.
meta.$defs.reference.properties.$ref = { type: 'string', format: 'uri-reference' };
// This artifact uses one dialect. Resolve the OAS Schema Object anchor explicitly so Ajv
// cannot inherit the unrelated draft-2020-12 dynamic anchor named "meta" in nested objects.
walk(meta, node => {
  if (node.$dynamicRef === '#meta') {
    delete node.$dynamicRef;
    node.$ref = '#/$defs/schema';
  }
});
const validate = ajv.compile(meta);
const methods = new Set(['get', 'post', 'put', 'patch', 'delete', 'head', 'options', 'trace']);

function resolveReference(document, reference) {
  if (!reference.startsWith('#/')) throw new Error(`Only local references are supported: ${reference}`);
  let value = document;
  for (const part of reference.slice(2).split('/')) {
    const key = part.replaceAll('~1', '/').replaceAll('~0', '~');
    if (!value || !Object.hasOwn(value, key)) throw new Error(`Unresolved reference: ${reference}`);
    value = value[key];
  }
  return value;
}

export function validateDocument(document) {
  if (!validate(document)) throw new Error(`Invalid OpenAPI 3.1 document: ${ajv.errorsText(validate.errors?.slice(0, 12))}`);
  for (const schema of Object.values(document.components.schemas)) {
    if (!ajv.validateSchema(schema)) throw new Error(`Invalid JSON Schema component: ${ajv.errorsText(ajv.errors?.slice(0, 6))}`);
  }
  walk(document, ({ $ref }) => { if ($ref) resolveReference(document, $ref); });
  const ids = new Set();
  const documented = new Set();
  for (const [path, pathItem] of Object.entries(document.paths)) {
    const placeholders = [...path.matchAll(/\{([^}]+)\}/g)].map(match => match[1]);
    for (const [method, operation] of Object.entries(pathItem)) {
      if (!methods.has(method)) continue;
      const label = `${method.toUpperCase()} ${path}`;
      if (!operation.operationId || ids.has(operation.operationId)) throw new Error(`Missing or duplicate operationId: ${label}`);
      ids.add(operation.operationId);
      documented.add(`${method} ${path}`);
      const params = [...(pathItem.parameters ?? []), ...(operation.parameters ?? [])]
        .map(parameter => parameter.$ref ? resolveReference(document, parameter.$ref) : parameter)
        .filter(parameter => parameter.in === 'path');
      if (params.length !== placeholders.length || !placeholders.every(name => params.some(p => p.required && p.name === name))) {
        throw new Error(`Required path parameters do not match ${label}`);
      }
    }
  }
  const mounted = inventory().map(({ method, path }) => `${method} ${path.replace(/\/$/, '')}`);
  if (mounted.length !== documented.size || mounted.some(key => !documented.has(key))) {
    throw new Error(`Endpoint inventory differs. Missing: ${mounted.filter(key => !documented.has(key)).join(', ') || 'none'}. Extra: ${[...documented].filter(key => !mounted.includes(key)).join(', ') || 'none'}.`);
  }
  return documented.size;
}
