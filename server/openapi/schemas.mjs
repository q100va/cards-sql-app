import { z } from 'zod';

export const string = { type: 'string' };
export const integer = { type: 'integer' };
export const id = { type: 'integer', minimum: 1 };
export const count = { type: 'integer', minimum: 0 };
export const boolean = { type: 'boolean' };
export const nil = { type: 'null' };
export const dateTime = { type: 'string', format: 'date-time' };
export const array = items => ({ type: 'array', items });
export const nullable = schema => ({ anyOf: [schema, nil] });
export const object = (properties, required = Object.keys(properties)) => ({ type: 'object', properties, required, additionalProperties: false });
export const data = (schema, code) => object({ data: schema, ...(code !== false && { code: typeof code === 'string' ? { const: code } : string }) },
  typeof code === 'string' ? ['data', 'code'] : ['data']);

const sharedPrefix = '../../shared/dist/schemas/';

export function componentName(binding, io = 'output') {
  const [module, name] = binding.split('/');
  return `${module.replace(/\.schema$/, '')}.${name}.${io}`;
}

export const shared = (binding, io = 'output') => ({ $ref: `#/components/schemas/${componentName(binding, io)}` });

function addNote(schema, note) {
  schema.description = [schema.description, note].filter(Boolean).join(' ');
}

export function toWireSchema(schema, io, name) {
  const json = z.toJSONSchema(schema, {
    target: 'draft-2020-12', io, unrepresentable: 'any',
    override({ zodSchema, jsonSchema, path }) {
      const { type, coerce, in: input } = zodSchema._zod.def;
      if (type === 'date') {
        if (io === 'output') Object.assign(jsonSchema, dateTime);
        else Object.assign(jsonSchema, {
          anyOf: [dateTime, { type: 'string', format: 'date' }, ...(coerce ? [integer] : [])],
          description: 'Send an ISO date or timestamp. Coerced dates are interpreted by the server before validation.',
        });
      } else if (type === 'any' || type === 'unknown') {
        addNote(jsonSchema, 'The source contract permits any JSON value here.');
      } else if (type === 'undefined' || type === 'void') {
        // JSON omits undefined object properties. It cannot encode undefined as a value.
        jsonSchema.not = true;
      } else if (['transform', 'bigint', 'symbol', 'map', 'set', 'custom', 'nan', 'file'].includes(type) && Object.keys(jsonSchema).length === 0) {
        throw new Error(`Provide a wire override for ${type} in ${name} at ${path.join('.')}`);
      }
      if (io === 'input' && coerce && type !== 'date') addNote(jsonSchema, 'The server coerces the incoming value before validation.');
      if (io === 'input' && type === 'pipe' && input?._zod.def.type === 'transform') {
        addNote(jsonSchema, 'The server normalizes this value before applying these constraints.');
      }
      const property = path.at(-1);
      if (io === 'input' && ['password', 'currentPassword', 'newPassword'].includes(property)) jsonSchema.writeOnly = true;
      if (io === 'output' && ['temporaryPassword', 'token', 'accessToken'].includes(property)) jsonSchema.readOnly = true;
    },
  });
  delete json.$schema;
  walk(json, value => {
    if (value.$ref?.startsWith('#')) value.$ref = `#/components/schemas/${name}${value.$ref.slice(1)}`;
  });
  return json;
}

export function walk(node, visit) {
  if (node === null || typeof node !== 'object') return;
  if (!Array.isArray(node)) visit(node);
  for (const child of Object.values(node)) walk(child, visit);
}

export async function sharedSchema(name) {
  const [, module, exportName, io] = /^([\w-]+)\.(\w+)\.(input|output)$/.exec(name) ?? [];
  if (!module) throw new Error(`Invalid shared component name: ${name}`);
  const schemas = await import(`${sharedPrefix}${module}.schema.js`);
  const schema = schemas[exportName];
  if (!schema?._zod) throw new Error(`No shared Zod schema for ${name}`);
  const json = toWireSchema(schema, io, name);
  if (name === 'users-import.legacyUserSourceSchema.input') {
    // The legacy role transformer accepts exactly this shared list.
    json.properties.role.enum = [...schemas.usersImportRoles];
    json.properties.date_created.properties.$date.format = 'date-time';
    json.properties.date_created.properties.$date.pattern = 'Z$';
    addNote(json, 'Restricted rows require both restriction fields. Unrestricted rows omit them or use null. Legacy id, _id, __v and address values are ignored.');
  }
  return json;
}
