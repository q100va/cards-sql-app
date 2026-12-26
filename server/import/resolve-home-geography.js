import { Op, QueryTypes } from 'sequelize';
import { formFullPostAddress } from '../controllers/form-full-post-address.js';
import { normalizeToponymName } from '../controllers/correct-toponym-name.js';

const countryNames = new Map([
  [143, new Set(['россия', 'russia', 'российская федерация'])],
  [19, new Set(['беларусь', 'белоруссия', 'республика беларусь', 'belarus', 'republic of belarus'])],
]);
const levels = [
  { model: 'Region', field: 'region', parent: 'countryId', parentField: 'countryId', postalField: 'shortName' },
  { model: 'District', field: 'district', parent: 'region', parentField: 'regionId', postalField: 'shortPostName' },
  { model: 'Locality', field: 'locality', parent: 'district', parentField: 'districtId', postalField: 'shortName' },
];
const lookupAttributes = ['id', 'name', 'isRestricted'];
const candidateLimit = 10;

function normalize(value) {
  return normalizeToponymName(value.normalize('NFC')).replace(/\s+/gu, ' ').toLowerCase();
}

function parentIdFor(entry, level) {
  return entry.references[level.parent]?.id;
}

function countryFailure(country, requestedId) {
  const names = countryNames.get(requestedId);
  if (!names) return 'INVALID_COUNTRY';
  if (!country) return 'MISSING_COUNTRY';
  if (country.id !== requestedId ||
      typeof country.name !== 'string' || !names.has(normalize(country.name))) return 'INVALID_COUNTRY';
  return country.isRestricted === false ? null : 'RESTRICTED_COUNTRY';
}

function sourceRef({ row, homeName, legacyOid, address }) {
  return {
    row, homeName, legacyOid,
    sourceGeography: { countryId: address.countryId, region: address.region, district: address.district, locality: address.locality },
  };
}

function issue(entry, field, code, options = {}) {
  return {
    ...entry.source,
    field,
    code,
    severity: 'error',
    expectedHierarchy: {
      countryId: entry.draft.countryId,
      regionId: entry.references.region?.id ?? null,
      districtId: entry.references.district?.id ?? null,
      localityId: entry.references.locality?.id ?? null,
    },
    ...options,
  };
}

function describeCandidates(rows, parentField) {
  return {
    candidateCount: rows.length,
    normalizationCollision: new Set(rows.map(row => row.name)).size > 1,
    candidates: [...rows].sort((a, b) => a.id - b.id).slice(0, candidateLimit).map(row => ({
      id: row.id,
      name: row.name,
      isRestricted: row.isRestricted,
      ...(parentField && { parentId: row[parentField] }),
    })),
  };
}

function appendToIndex(index, key, row) {
  const existing = index.get(key);
  if (existing) existing.push(row);
  else index.set(key, [row]);
}

async function resolveLevel(level, model, entries, lookup, issues) {
  const ready = entries.filter(entry => parentIdFor(entry, level) !== undefined);
  if (!ready.length) return;
  const { field, parentField, postalField } = level;
  const parents = [...new Set(ready.map(entry => parentIdFor(entry, level)))];
  const prefix = 'HOMES_GEOGRAPHY.';
  const label = field.toUpperCase();
  const attributes = [...lookupAttributes, parentField];
  const rows = await lookup(model, {
    where: { [parentField]: { [Op.in]: parents } },
    attributes: [...attributes, postalField],
    raw: true,
  });

  const byParent = new Map();
  const byName = new Map();
  for (const row of rows) {
    const key = normalize(row.name);
    appendToIndex(byParent, JSON.stringify([row[parentField], key]), row);
    appendToIndex(byName, key, row);
  }

  const missing = [];
  for (const entry of ready) {
    const key = normalize(entry.source.sourceGeography[field]);
    const matchingRows = byParent.get(JSON.stringify([parentIdFor(entry, level), key])) ?? [];
    const active = matchingRows.filter(row => row.isRestricted === false);
    if (!matchingRows.length) {
      missing.push({ entry, key });
      continue;
    }
    const details = describeCandidates(matchingRows, parentField);
    if (active.length !== 1) {
      const reason = active.length ? 'AMBIGUOUS_' : 'RESTRICTED_';
      entry.checks[field] = 'unresolved';
      issues.push(issue(entry, field, prefix + reason + label, details));
      continue;
    }
    entry.references[field] = active[0];
    entry.checks[field] = 'resolved';
    if (matchingRows.length > 1) {
      issues.push(issue(entry, field, prefix + 'NORMALIZED_NAME_COLLISION', { ...details, severity: 'warning' }));
    }
  }

  if (!missing.length) return;
  const missingNames = new Set(missing.map(({ key }) => key));
  // A single slim read per failing level distinguishes wrong parents from missing names.
  // Compare with the same Unicode rules even when PostgreSQL uses a non-Unicode collation.
  const otherRows = await lookup(model, {
    where: { [Op.or]: [{ [parentField]: { [Op.notIn]: parents } }, { [parentField]: null }] },
    attributes,
    raw: true,
  });
  for (const row of otherRows) {
    const key = normalize(row.name);
    if (missingNames.has(key)) appendToIndex(byName, key, row);
  }
  for (const { entry, key } of missing) {
    const candidates = byName.get(key) ?? [];
    entry.checks[field] = 'unresolved';
    issues.push(issue(entry, field, prefix + (candidates.length ? 'WRONG_PARENT_' : 'MISSING_') + label,
      describeCandidates(candidates, parentField)));
  }
}

async function addressColumnLimit(HomeAddress, transaction) {
  const { sequelize } = HomeAddress;
  const tableName = sequelize.getQueryInterface().queryGenerator.quoteTable(HomeAddress.getTableName());
  const [column] = await sequelize.query(
    "SELECT CASE WHEN a.atttypmod >= 4 THEN a.atttypmod - 4 END AS limit " +
    "FROM pg_catalog.pg_attribute AS a " +
    "WHERE a.attrelid = pg_catalog.to_regclass($tableName) AND a.attname = 'fullPostalAddress' " +
    "AND NOT a.attisdropped AND a.atttypid IN ('pg_catalog.varchar'::regtype, 'pg_catalog.text'::regtype)",
    { bind: { tableName }, transaction, type: QueryTypes.SELECT },
  );
  // Sequelize stores the default STRING length internally, not in the options bag.
  const modelLimit = HomeAddress.getAttributes().fullPostalAddress.type.options.length ?? 255;
  if (!column || !Number.isSafeInteger(modelLimit) || modelLimit < 1 ||
      (column.limit !== null && (!Number.isSafeInteger(column.limit) || column.limit < 1))) return null;
  return Math.min(modelLimit, column.limit ?? modelLimit);
}

function formatInput({ draft, references }) {
  return {
    countryId: references.countryId.id,
    regionId: references.region.id,
    districtId: references.district.id,
    localityId: references.locality.id,
    postalCode: draft.postalCode,
    postalAddressPart: draft.postalAddressPart,
    postalName: draft.postalName,
    isRestricted: false,
    isRecoverable: true,
  };
}

/** Use the caller's read-only snapshot for diagnostics or the caller's write transaction for revalidation. */
export async function resolveHomeGeography(geographicDrafts, transaction, referenceModels) {
  if (!transaction) throw new TypeError('Home geographic resolution requires a transaction.');
  const models = referenceModels ?? await import('../models/index.js');
  const entries = geographicDrafts.map(entry => ({
    source: sourceRef(entry),
    draft: entry.address,
    references: {},
    checks: { countryId: 'skipped', region: 'skipped', district: 'skipped', locality: 'skipped', fullPostalAddress: 'skipped' },
  }));
  const issues = [];
  const resolved = [];
  let queryCount = 0;
  let postalColumnLimit = null;
  let maxFormattedLength = null;
  const lookup = (model, options) => {
    queryCount += 1;
    return model.findAll({ ...options, transaction });
  };
  if (entries.length) {
    const ids = [...new Set(entries.map(({ draft }) => draft.countryId).filter(id => countryNames.has(id)))];
    const countries = ids.length ?
      await lookup(models.Country, { where: { id: { [Op.in]: ids } }, attributes: lookupAttributes, raw: true }) : [];
    const countriesById = new Map(countries.map(country => [country.id, country]));
    for (const entry of entries) {
      const country = countriesById.get(entry.draft.countryId);
      const countryIssue = countryFailure(country, entry.draft.countryId);
      if (countryIssue) {
        entry.checks.countryId = 'unresolved';
        issues.push(issue(entry, 'countryId', 'HOMES_GEOGRAPHY.' + countryIssue, describeCandidates(country ? [country] : [])));
      } else {
        entry.references.countryId = country;
        entry.checks.countryId = 'resolved';
      }
    }
    for (const level of levels) await resolveLevel(level, models[level.model], entries, lookup, issues);
  }

  const ready = entries.filter(entry => entry.checks.locality === 'resolved');
  if (ready.length) {
    queryCount += 1;
    postalColumnLimit = await addressColumnLimit(models.HomeAddress, transaction);
  }
  for (const entry of ready) {
    entry.checks.fullPostalAddress = 'unresolved';
    if (postalColumnLimit === null) {
      issues.push(issue(entry, 'fullPostalAddress', 'HOMES_GEOGRAPHY.POSTAL_COLUMN_UNAVAILABLE'));
      continue;
    }
    const input = formatInput(entry);
    let fullPostalAddress;
    const validLabels = levels.every(({ field, postalField }) => entry.references[field][postalField]?.trim());
    if (validLabels) {
      try {
        fullPostalAddress = await formFullPostAddress(input, transaction, entry.references);
      } catch {
        // Formatting failures are reported per draft without exposing address text.
      }
    }
    if (!fullPostalAddress) {
      issues.push(issue(entry, 'fullPostalAddress', 'HOMES_GEOGRAPHY.POSTAL_FORMAT_FAILED'));
      continue;
    }
    const length = [...fullPostalAddress].length;
    maxFormattedLength = Math.max(maxFormattedLength ?? 0, length);
    if (length > postalColumnLimit) {
      issues.push(issue(entry, 'fullPostalAddress', 'HOMES_GEOGRAPHY.POSTAL_ADDRESS_OVERFLOW', { length, limit: postalColumnLimit }));
      continue;
    }
    entry.checks.fullPostalAddress = 'resolved';
    resolved.push({ ...entry.source, address: { ...input, fullPostalAddress } });
  }

  return {
    resolved,
    renderingReferences: entries.map(entry => ({
      legacyOid: entry.source.legacyOid, ...entry.references,
    })),
    unresolved: entries.filter(entry => entry.checks.fullPostalAddress !== 'resolved').map(entry => ({
      ...entry.source, checks: entry.checks,
    })),
    issues,
    queryCount,
    postalColumnLimit,
    maxFormattedLength,
  };
}
