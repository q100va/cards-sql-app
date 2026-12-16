import { QueryTypes } from 'sequelize';
import { inspectHomesImportJson } from '../../shared/dist/import/homes-import-json.js';
import { defaultSeniorsImportLimits, seniorsImportIssuePageSize } from '../../shared/dist/schemas/seniors-import-preview.schema.js';
import { preparedSeniorSchema, seniorsImportPayloadSchema } from '../../shared/dist/schemas/seniors-import.schema.js';
import sequelize from '../database.js';
import { confirmationContext, digest, issueConfirmation } from '../import/confirmation.js';
import { seniorsImportAccess } from '../import/seniors-access.js';
import { Senior } from '../models/index.js';

const messages = {
  'IMPORT.INVALID_JSON': ['The upload is not valid JSON.', 'Файл содержит некорректный JSON.'],
  'IMPORT.INVALID_ROOT': ['The upload must contain a nonempty array of prepared residents.', 'Файл должен содержать непустой массив подготовленных записей.'],
  'IMPORT.NESTING_LIMIT': ['The JSON exceeds the nesting limit.', 'Превышена допустимая глубина вложенности JSON.'],
  'IMPORT.DUPLICATE_KEY': ['A JSON field is repeated.', 'В JSON повторяется поле.'],
  'IMPORT.RECORD_LIMIT': ['The upload contains more than 5,000 records.', 'Файл содержит более 5 000 записей.'],
  'IMPORT.INVALID_ROW': ['A value does not match the prepared resident format.', 'Значение не соответствует формату подготовленной записи.'],
  'SENIORS_IMPORT.INVALID_OBJECT_ID': ['A legacy ID must contain exactly 24 hexadecimal characters.', 'Старый идентификатор должен состоять из 24 шестнадцатеричных символов.'],
  'SENIORS_IMPORT.DUPLICATE_LEGACY_ID': ['A legacy ID occurs more than once in the upload.', 'Старый идентификатор встречается в файле несколько раз.'],
  'SENIORS_IMPORT.HOME_NOT_FOUND': ['No home matches the exact name and current region.', 'Интернат с точным названием и текущим регионом не найден.'],
  'SENIORS_IMPORT.HOME_AMBIGUOUS': ['More than one home matches the exact name and current region.', 'Точному названию и текущему региону соответствует несколько интернатов.'],
  'SENIORS_IMPORT.LEGACY_ID_ALREADY_MAPPED': ['At least one legacy ID already belongs to an imported resident.', 'Как минимум один старый идентификатор уже связан с импортированной записью.'],
  'SENIORS_IMPORT.DUPLICATE_RESIDENT_IN_SOURCE': ['Another row has the same resident identity in this home.', 'В файле есть другая запись с теми же данными жителя этого интерната.'],
  'SENIORS_IMPORT.DUPLICATE_RESIDENT_IN_DATABASE': ['A stored resident has the same identity in this home.', 'В базе уже есть запись с теми же данными жителя этого интерната.'],
  'SENIORS_IMPORT.IDENTITY_REVIEW_REQUIRED': ['A potential match in this home has incomplete birth information or conflicting gender.', 'У возможного совпадения в этом интернате неполная дата рождения или различается пол.'],
  'SENIORS_IMPORT.DATABASE_WORKLOAD_LIMIT': ['Too many resident records need comparison. Split the upload by home and keep duplicate groups together.', 'Слишком много записей для сравнения. Разделите файл по интернатам, сохраняя группы дублей вместе.'],
};
const fields = new Set(Object.keys(preparedSeniorSchema.shape));
const existingResidentLimit = 50_000;
const problem = (code, details = {}) => ({ code, severity: 'error', ...details });

function parseSource(source) {
  const text = source.charCodeAt(0) === 0xfeff ? source.slice(1) : source;
  let input;
  try {
    input = JSON.parse(text);
  } catch {
    return { totalRecords: null, issues: [problem('IMPORT.INVALID_JSON')] };
  }
  const totalRecords = Array.isArray(input) ? input.length : null;
  const malformed = inspectHomesImportJson(text, defaultSeniorsImportLimits.maxDepth);
  if (malformed) return { totalRecords, issues: [problem(malformed)] };
  if (!totalRecords) return { totalRecords, issues: [problem('IMPORT.INVALID_ROOT')] };
  if (totalRecords > defaultSeniorsImportLimits.maxRecords) return { totalRecords, issues: [problem('IMPORT.RECORD_LIMIT')] };

  const parsed = seniorsImportPayloadSchema.safeParse(input);
  if (parsed.success) return { totalRecords, seniors: parsed.data, issues: [] };
  const issues = parsed.error.issues.map(({ path, message }) => {
    const [index, field] = path;
    const code = Object.hasOwn(messages, message) ? message :
      field === 'legacyIds' ? 'SENIORS_IMPORT.INVALID_OBJECT_ID' : 'IMPORT.INVALID_ROW';
    return problem(code, {
      ...(Number.isInteger(index) && { row: index + 1 }),
      ...(fields.has(field) && { field }),
    });
  });
  return { totalRecords, issues };
}

function matchText(value) {
  return (value ?? '').normalize('NFC').trim().replace(/\s+/gu, ' ').toLowerCase().replaceAll('ё', 'е');
}

function homeKey(homeName, region) {
  const regionKey = matchText(region);
  return JSON.stringify([homeName, regionKey === 'алтайский' ? 'алтайский край' : regionKey]);
}

async function resolveHomes(seniors, transaction) {
  const homes = await sequelize.query(
    'SELECT DISTINCT h.id, h."homeName", r.id AS "regionId", r.name AS region FROM homes h ' +
    'JOIN "home-addresses" a ON a."homeId" = h.id AND a."isRestricted" = false ' +
    'JOIN regions r ON r.id = a."regionId" WHERE h."homeName" = ANY($names::varchar[]) ORDER BY h.id, r.id',
    { bind: { names: [...new Set(seniors.map(senior => senior.homeName))] }, type: QueryTypes.SELECT, transaction },
  );
  const candidates = new Map();
  for (const home of homes) {
    const key = homeKey(home.homeName, home.region);
    if (!candidates.has(key)) candidates.set(key, new Map());
    candidates.get(key).set(home.id, home);
  }
  return seniors.map((senior, index) => {
    const byId = candidates.get(homeKey(senior.homeName, senior.region));
    const home = byId?.size === 1 ? byId.values().next().value : null;
    return { senior, row: index + 1, home, ambiguous: (byId?.size ?? 0) > 1 };
  });
}

function identityKey(homeId, senior) {
  return JSON.stringify([homeId, ...['firstName', 'patronymic', 'lastName'].map(field => matchText(senior[field]))]);
}

function identity(senior) {
  const note = matchText(senior.comment);
  const [year, month, day] = /^\d{4}-\d{2}-\d{2}$/.test(senior.birthDate ?? '') ? senior.birthDate.split('-') : [];
  const parts = [
    year === '1800' || note.includes('год рождения неизвестен') ? null : year ?? null,
    note.includes('месяц рождения неизвестен') ? null : month ?? null,
    note.includes('день рождения неизвестен') ? null : day ?? null,
  ];
  return { parts, gender: senior.gender, ...(senior.id !== undefined && { id: senior.id }) };
}

function identitiesByName(entries, getHomeId, getSenior) {
  const groups = new Map();
  for (const entry of entries) {
    const senior = getSenior(entry);
    const key = identityKey(getHomeId(entry), senior);
    if (!groups.has(key)) groups.set(key, { entries: [], dates: new Map(), partial: [] });
    const group = groups.get(key);
    const candidate = { entry, ...identity(senior) };
    group.entries.push(candidate);
    if (candidate.parts.every(Boolean)) {
      const date = candidate.parts.join('-');
      if (!group.dates.has(date)) group.dates.set(date, []);
      group.dates.get(date).push(candidate);
    } else {
      group.partial.push(candidate);
    }
  }
  return groups;
}

function identityIssue(subject, group, ownEntry, duplicateCode) {
  if (!group) return null;
  const reviewCode = 'SENIORS_IMPORT.IDENTITY_REVIEW_REQUIRED';
  const compatible = candidate => candidate.entry !== ownEntry && subject.parts.every((part, index) =>
    part === null || candidate.parts[index] === null || part === candidate.parts[index]);
  if (subject.parts.every(Boolean)) {
    const exact = group.dates.get(subject.parts.join('-')) ?? [];
    if (exact.some(candidate => candidate.entry !== ownEntry && candidate.gender === subject.gender)) return duplicateCode;
    return exact.some(candidate => candidate.entry !== ownEntry) || group.partial.some(compatible) ? reviewCode : null;
  }
  return group.entries.some(compatible) ? reviewCode : null;
}

async function reviewSeniors(seniors, transaction) {
  const rows = await resolveHomes(seniors, transaction);
  const resolved = rows.filter(row => row.home !== null);
  const homeIds = [...new Set(resolved.map(row => row.home.id))];
  const legacyIds = seniors.flatMap(senior => senior.legacyIds);
  // Bind the array so the 10 MiB upload cannot expand into a long SQL expression.
  const mappings = await sequelize.query(
    'SELECT "legacyObjectId" FROM senior_import_mappings WHERE "legacyObjectId" = ANY($ids::varchar[])',
    { bind: { ids: legacyIds }, type: QueryTypes.SELECT, transaction },
  );
  const alreadyMapped = new Set(mappings.map(mapping => mapping.legacyObjectId));
  const issues = [];
  for (const { senior, row, home, ambiguous } of rows) {
    if (!home) issues.push(problem(ambiguous ? 'SENIORS_IMPORT.HOME_AMBIGUOUS' : 'SENIORS_IMPORT.HOME_NOT_FOUND', { row, field: 'homeName' }));
    if (senior.legacyIds.some(id => alreadyMapped.has(id))) {
      issues.push(problem('SENIORS_IMPORT.LEGACY_ID_ALREADY_MAPPED', { row, field: 'legacyIds' }));
    }
  }

  const counts = { legacyIds: legacyIds.length, resolvedRecords: resolved.length, resolvedHomes: homeIds.length };
  const existing = homeIds.length ? await Senior.findAll({
    where: { homeId: homeIds }, order: [['id', 'ASC']], limit: existingResidentLimit + 1, raw: true, transaction,
    attributes: ['id', 'homeId', 'firstName', 'lastName', 'patronymic', 'birthDate', 'gender', 'comment'],
  }) : [];
  if (existing.length > existingResidentLimit) {
    issues.push(problem('SENIORS_IMPORT.DATABASE_WORKLOAD_LIMIT'));
    return { counts, issues };
  }

  const incoming = identitiesByName(resolved, entry => entry.home.id, entry => entry.senior);
  const stored = identitiesByName(existing, entry => entry.homeId, entry => entry);
  const compared = new Map();
  for (const entry of resolved) {
    const { senior, row, home } = entry;
    const key = identityKey(home.id, senior);
    const candidates = stored.get(key);
    const subject = identity(senior);
    const sourceIssue = identityIssue(subject, incoming.get(key), entry, 'SENIORS_IMPORT.DUPLICATE_RESIDENT_IN_SOURCE');
    const storedIssue = identityIssue(subject, candidates, null, 'SENIORS_IMPORT.DUPLICATE_RESIDENT_IN_DATABASE');
    for (const code of new Set([sourceIssue, storedIssue])) {
      if (code) issues.push(problem(code, { row, field: 'birthDate' }));
    }
    if (candidates && !compared.has(key)) {
      compared.set(key, candidates.entries.map(({ id, parts, gender }) => ({ id, parts, gender })));
    }
  }
  return { counts, issues, plan: resolved.map(({ row, home }) => ({ row, home })), compared: [...compared] };
}

export async function reviewSeniorsImport(source, binding, administratorRoleId, transaction) {
  const parsed = parseSource(source);
  const review = parsed.seniors ? await reviewSeniors(parsed.seniors, transaction) : null;
  const reviewedState = review && !review.issues.length ?
    digest(JSON.stringify({ administratorRoleId, requestDigest: binding.requestDigest, plan: review.plan, compared: review.compared })) : null;
  return { parsed, review, reviewedState };
}

export function previewSeniorsImport(source, actor, binding, issueOffset, language) {
  return seniorsImportAccess.read(actor, async (administratorRoleId, transaction) => {
    seniorsImportAccess.assertEnabled();
    const { parsed, review, reviewedState } = await reviewSeniorsImport(source, binding, administratorRoleId, transaction);
    const issues = review?.issues ?? parsed.issues;
    issues.sort((left, right) => (left.row ?? 0) - (right.row ?? 0));
    const eligibleForConfirmation = reviewedState !== null;
    const confirmation = eligibleForConfirmation ? issueConfirmation(confirmationContext(sequelize.config, 'seniors'), binding,
      reviewedState) : null;
    seniorsImportAccess.assertEnabled();
    return {
      sourceValid: Boolean(parsed.seniors),
      databaseValidation: review ? issues.length ? 'failed' : 'passed' : 'not_checked',
      counts: {
        totalRecords: parsed.totalRecords, legacyIds: 0, resolvedRecords: 0, resolvedHomes: 0, ...review?.counts,
        eligibleRecords: eligibleForConfirmation ? parsed.totalRecords : 0,
      },
      issues: issues.slice(issueOffset, issueOffset + seniorsImportIssuePageSize).map(issue => ({
        ...issue, message: messages[issue.code][language?.toLowerCase() === 'ru' ? 1 : 0],
      })),
      pagination: { issues: { offset: issueOffset, limit: seniorsImportIssuePageSize, total: issues.length } },
      eligibleForConfirmation,
      ...(confirmation && { confirmation }),
    };
  });
}
