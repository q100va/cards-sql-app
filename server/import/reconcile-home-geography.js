import { normalizeToponymName } from '../controllers/correct-toponym-name.js';

const issueCategories = new Map([
  ['HOMES_GEOGRAPHY.MISSING_DISTRICT', 'district'],
  ['HOMES_GEOGRAPHY.WRONG_PARENT_DISTRICT', 'region'],
  ['HOMES_GEOGRAPHY.MISSING_LOCALITY', 'locality'],
  ['HOMES_GEOGRAPHY.WRONG_PARENT_LOCALITY', 'locality'],
]);
const districtDesignations = new Set([
  'город', 'города', 'городской', 'городского', 'г', 'го', 'округ', 'округа',
  'муниципальный', 'муниципального', 'муниципальное', 'муниципалитет', 'мо', 'мр', 'м', 'о',
  'район', 'района', 'рн', 'р', 'н', 'образование', 'территориальный', 'герой', 'курорт',
]);
const localityTypes = [
  'поселок городского типа', 'рабочий поселок', 'дачный поселок', 'курортный поселок',
  'железнодорожная станция', 'железнодорожный поселок', 'рабочий пос',
  'п г т', 'р п', 'п г', 'п ст', 'ж д ст', 'ж д', 'пгт', 'рп',
  'город', 'поселок', 'пос', 'деревня', 'дер', 'село', 'станция', 'станица',
  'хутор', 'аул', 'слобода', 'местечко', 'микрорайон', 'ст', 'с', 'г', 'д', 'п', 'х',
].map(value => value.split(' '));

function fail(code) {
  throw Object.assign(new Error(code), { code });
}

function normalized(value) {
  return normalizeToponymName(value.normalize('NFC')).toLowerCase().replace(/\s+/gu, ' ').trim();
}

function tokens(value) {
  return value.replace(/(\d+)\s*-\s*(?:й|я|е|ый|ая|ое|ой)(?!\p{L})/gu, '$1').match(/[\p{L}\p{N}]+/gu) ?? [];
}

function districtName(value) {
  const name = normalized(value);
  return { name, core: tokens(name).filter(word => !districtDesignations.has(word)).sort().join(' ') };
}

function localityName(value) {
  const name = normalized(value);
  const full = tokens(name).join(' ');
  const qualifiers = [...name.matchAll(/\(([^()]*)\)/gu)].map(([, content]) => tokens(content).join(' '));
  const words = tokens(name.replace(/\([^()]*\)/gu, ' '));
  for (const type of localityTypes) {
    if (words.length <= type.length) continue;
    if (type.every((word, index) => words[index] === word)) {
      words.splice(0, type.length);
      break;
    }
    if (type.every((word, index) => words[words.length - type.length + index] === word)) {
      words.splice(-type.length);
      break;
    }
  }
  return { name, full, core: words.join(' '), qualifiers: qualifiers.join('|'), numbers: name.match(/\d+/gu)?.join(',') ?? '' };
}

function differsByOneLetter(left, right) {
  if (left.length < 6 || right.length < 6 || Math.abs(left.length - right.length) > 1) return false;
  const first = [...left].findIndex((character, index) => character !== right[index]);
  if (first === -1) return right.length === left.length + 1;
  if (left.length === right.length) return left.slice(first + 1) === right.slice(first + 1);
  const [shorter, longer] = left.length < right.length ? [left, right] : [right, left];
  return shorter.slice(first) === longer.slice(first + 1);
}

function localityEvidence(source, destination) {
  if (source.name === destination.name) return { kind: 'NORMALIZED_EXACT', strength: 4 };
  if (source.numbers !== destination.numbers) return null;
  if (source.qualifiers && destination.qualifiers && source.qualifiers !== destination.qualifiers) return null;
  if (source.full === destination.full) return { kind: 'PUNCTUATION_OR_ORDINAL', strength: 3 };
  if (!source.core || !destination.core) return null;
  if (source.core === destination.core) {
    if (source.qualifiers !== destination.qualifiers) return { kind: 'PARENTHETICAL_QUALIFIER', strength: 2 };
    return { kind: 'LOCALITY_TYPE_OR_ORDER', strength: 3 };
  }
  if (source.qualifiers === destination.qualifiers && differsByOneLetter(source.core, destination.core)) {
    return { kind: 'SPELLING_VARIATION', strength: 1 };
  }
  return null;
}

export function bindGeographyReconciliationBaseline(report, sourceSha256, rawRows, geographicDrafts) {
  const connection = report?.connection;
  if (report?.sourceSha256 !== sourceSha256 || report.total !== geographicDrafts.length ||
      report.resolved + report.unresolved !== report.total || report.country?.id !== 143 ||
      connection?.provider !== 'Neon' || connection.database !== 'neondb' || connection.port !== 5432 ||
      connection.tls !== true || connection.readOnly !== 'on' || connection.defaultReadOnly !== 'on' ||
      connection.isolation !== 'repeatable read' || connection.rolledBack !== true ||
      !Array.isArray(report.issues) || !Array.isArray(report.unresolvedChecks)) fail('RECONCILIATION_BASELINE_INVALID');

  const byRow = new Map(geographicDrafts.map(draft => [draft.row, draft]));
  const pending = new Map(report.unresolvedChecks.map(check => [check.row, check]));
  const entries = [];
  const rowsSeen = new Set();
  for (const issue of report.issues) {
    if (issue.severity !== 'error') continue;
    const category = issueCategories.get(issue.code);
    const draft = byRow.get(issue.row);
    const check = pending.get(issue.row);
    const raw = rawRows[issue.row - 1];
    const original = { countryId: draft?.address.countryId, region: raw?.region, district: raw?.district, locality: raw?.locality };
    const { regionId, districtId } = issue.expectedHierarchy ?? {};
    if (!category || !draft || raw?.homeName !== draft.homeName || draft.homeName !== issue.homeName ||
        raw?._id?.$oid?.toLowerCase() !== draft.legacyOid || !check || check.homeName !== draft.homeName ||
        check.checks?.[issue.field] !== 'unresolved' || rowsSeen.has(issue.row) ||
        Object.entries(original).some(([field, value]) => value == null || value !== issue.sourceGeography?.[field]) ||
        !Number.isSafeInteger(regionId) || (category === 'locality' && !Number.isSafeInteger(districtId))) {
      fail('RECONCILIATION_BASELINE_INVALID');
    }
    const otherDistricts = category === 'region' ? issue.candidates : [];
    if (!Array.isArray(otherDistricts) || (category === 'region' &&
        (otherDistricts.length !== issue.candidateCount || !otherDistricts.length ||
          otherDistricts.some(({ id, parentId }) => !Number.isSafeInteger(id) || !Number.isSafeInteger(parentId))))) {
      fail('RECONCILIATION_BASELINE_INVALID');
    }
    rowsSeen.add(issue.row);
    entries.push({ row: issue.row, legacyOid: draft.legacyOid, homeName: draft.homeName, code: issue.code, category,
      original, regionId, districtId, otherDistricts });
  }
  if (rowsSeen.size !== report.unresolved || rowsSeen.size !== pending.size) fail('RECONCILIATION_BASELINE_INVALID');
  return entries.sort((a, b) => a.row - b.row);
}

function indexBy(rows, key) {
  const byKey = new Map();
  for (const row of rows) {
    const values = byKey.get(row[key]) ?? [];
    if (!byKey.has(row[key])) byKey.set(row[key], values);
    values.push(row);
  }
  return byKey;
}

function reference(row) {
  return { id: row.id, name: row.name, isRestricted: row.isRestricted };
}

function evaluateHome(entry, regions, districts, localities) {
  const sourceDistrict = districtName(entry.original.district);
  const sourceLocality = localityName(entry.original.locality);
  const candidates = [];
  const districtsWithoutLocalityEvidence = [];
  let localitiesInspected = 0;
  for (const district of districts) {
    const region = regions.get(district.regionId);
    const canonicalRegion = reference(region);
    const canonicalDistrict = reference(district);
    const districtMatch = sourceDistrict.name === district.comparison.name ? 'NORMALIZED_EXACT' :
      sourceDistrict.core && sourceDistrict.core === district.comparison.core ? 'DISTRICT_DESIGNATION_OR_ORDER' : null;
    const localityRows = localities.get(district.id) ?? [];
    localitiesInspected += localityRows.length;
    const matches = [];
    for (const locality of localityRows) {
      const match = localityEvidence(sourceLocality, locality.comparison);
      if (!match || (!districtMatch && entry.category !== 'locality' && match.strength < 3)) continue;
      const canonicalLocality = reference(locality);
      const eligible = [canonicalRegion, canonicalDistrict, canonicalLocality].every(ref => ref.isRestricted === false);
      matches.push({
        region: canonicalRegion, district: canonicalDistrict, locality: canonicalLocality, eligible,
        evidence: { districtMatch, localityMatch: match.kind, localityParentDistrictId: locality.districtId,
          districtParentRegionId: district.regionId, regionChanged: district.regionId !== entry.regionId },
        strength: match.strength,
      });
    }
    if (matches.length) candidates.push(...matches);
    else if (districtMatch) districtsWithoutLocalityEvidence.push({ region: canonicalRegion, district: canonicalDistrict });
  }
  candidates.sort((a, b) => b.strength - a.strength || a.district.id - b.district.id || a.locality.id - b.locality.id);
  const eligible = candidates.filter(candidate => candidate.eligible &&
    (entry.category === 'locality' || (candidate.evidence.districtMatch && candidate.strength >= 3)));
  const best = eligible[0];
  const tied = best ? eligible.filter(candidate => candidate.strength === best.strength) : [];
  const selected = tied.length === 1 ? best : null;
  const manualReviewRequired = !selected || entry.category === 'region' || candidates.length > 1 || selected.strength < 4;
  const { row, legacyOid, homeName, code, category, original, regionId, districtId } = entry;
  let reviewStatus = 'no_locality_match_in_scope';
  if (selected) reviewStatus = manualReviewRequired ? 'proposed_manual_review' : 'proposed_verified_hierarchy';
  else if (candidates.length) reviewStatus = 'manual_review_no_unique_supported_hierarchy';
  return {
    row, legacyOid, homeName, code, category, original, expectedRegionId: regionId, expectedDistrictId: districtId ?? null,
    expectedReferences: { region: reference(regions.get(regionId)),
      district: category === 'locality' ? reference(districts[0]) : null },
    proposedCanonical: selected ? {
      countryId: 143, region: selected.region, district: selected.district, locality: selected.locality,
    } : null,
    candidateCount: candidates.length,
    candidateDistrictCount: new Set(candidates.map(candidate => candidate.district.id)).size,
    candidates: candidates.map(({ strength, ...candidate }) => candidate),
    districtsWithoutLocalityEvidence, localitiesInspected, manualReviewRequired, reviewStatus,
  };
}

export async function reconcileHomeGeography(client, entries) {
  const outside = entries.flatMap(entry => entry.otherDistricts);
  const regionIds = [...new Set([...entries.map(entry => entry.regionId), ...outside.map(candidate => candidate.parentId)])];
  const districtIds = [...new Set([...entries.filter(entry => entry.category === 'locality').map(entry => entry.districtId),
    ...outside.map(candidate => candidate.id)])];
  const searchRegionIds = [...new Set(entries.filter(entry => entry.category !== 'locality').map(entry => entry.regionId))];
  const { rows: regionRows } = await client.query(
    'SELECT id, name, "isRestricted" FROM public.regions WHERE "countryId" = 143 AND id = ANY($1::int[]) ORDER BY id', [regionIds]);
  const { rows: districtRows } = await client.query(
    'SELECT id, name, "regionId", "isRestricted" FROM public.districts WHERE "regionId" = ANY($1::int[]) OR id = ANY($2::int[]) ORDER BY id',
    [searchRegionIds, districtIds]);
  const regions = new Map(regionRows.map(region => [region.id, region]));
  const districts = new Map(districtRows.map(district => [district.id, { ...district, comparison: districtName(district.name) }]));
  const byRegion = indexBy(districts.values(), 'regionId');
  for (const entry of entries) {
    const region = regions.get(entry.regionId);
    const district = districts.get(entry.districtId);
    if (region?.isRestricted !== false || normalized(region.name) !== normalized(entry.original.region) ||
        (entry.category === 'locality' && (district?.regionId !== entry.regionId || district.isRestricted !== false ||
          district.comparison.name !== normalized(entry.original.district))) ||
        entry.otherDistricts.some(candidate => {
          const current = districts.get(candidate.id);
          return current?.regionId !== candidate.parentId || !regions.has(candidate.parentId) ||
            current.name !== candidate.name || current.isRestricted !== candidate.isRestricted;
        })) fail('RECONCILIATION_REFERENCE_CHANGED');
  }
  const { rows: localityRows } = await client.query(
    'SELECT id, name, "districtId", "isRestricted" FROM public.localities WHERE "districtId" = ANY($1::int[]) ORDER BY id',
    [[...districts.keys()]]);
  const localities = indexBy(localityRows.map(locality => ({ ...locality, comparison: localityName(locality.name) })), 'districtId');
  return entries.map(entry => {
    const scope = entry.category === 'locality' ? [districts.get(entry.districtId)] :
      [...(byRegion.get(entry.regionId) ?? []), ...entry.otherDistricts.map(candidate => districts.get(candidate.id))];
    return evaluateHome(entry, regions, scope, localities);
  });
}
