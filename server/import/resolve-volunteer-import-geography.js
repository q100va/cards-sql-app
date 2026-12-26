import { Country, District, Locality, Region } from '../models/index.js';
import CustomError from '../shared/customError.js';

const referenceLimit = 50_000;
const normalize = value => value.normalize('NFC').trim().replace(/\s+/gu, ' ').toLowerCase();
const names = row => [...new Set([row.name, row.shortName].filter(Boolean).map(normalize))];
const cityName = name => name.replace(/^(?:г\.?\s*|город\s+)(?=москва$|санкт-петербург$|севастополь$)/u, '');
const federalCities = new Set(['москва', 'санкт-петербург', 'севастополь']);
const russianCountryNames = new Set(['россия', 'российская федерация']);

function federalCityFallback({ address, references }) {
  const { countryId: country, regionId: region } = references;
  if (!region || address.district !== null || !russianCountryNames.has(normalize(country.name))) return null;
  const city = cityName(normalize(address.locality));
  return federalCities.has(city) && names(region).some(name => cityName(name) === city) ? city : null;
}

async function readReferences(model, parent, parents, transaction) {
  if (parent && !parents.size) return { rows: [], byId: new Map(), byName: new Map() };
  const rows = await model.findAll({
    ...(parent && { where: { [parent]: [...parents] } }),
    attributes: ['id', 'name', 'isRestricted', ...(parent ? [parent, 'shortName'] : [])],
    order: [['id', 'ASC']], limit: referenceLimit + 1, raw: true, transaction,
  });
  const byName = new Map();
  if (rows.length > referenceLimit) throw new CustomError('ERRORS.VOLUNTEERS_IMPORT.DATABASE_WORKLOAD_LIMIT', 503);
  for (const row of rows) {
    for (const name of names(row)) {
      if (!byName.has(name)) byName.set(name, []);
      byName.get(name).push(row);
    }
  }
  return { rows, byId: new Map(rows.map(row => [row.id, row])), byName };
}

function block(entry, code, field) {
  entry.problem = { code: `VOLUNTEERS_IMPORT.${code}`, field: `address.${field}` };
}

function select(entry, matches, field) {
  if (!matches.length) block(entry, 'GEOGRAPHY_NOT_FOUND', field);
  else if (matches.length > 1) block(entry, 'GEOGRAPHY_AMBIGUOUS', field);
  else if (matches[0].isRestricted) block(entry, 'GEOGRAPHY_RESTRICTED', field);
  else entry.references[`${field}Id`] = matches[0];
}

export async function resolveVolunteerImportGeography(volunteers, transaction) {
  const entries = volunteers.map(({ address }) => ({
    address: address && Object.values(address).some(value => value !== null) ? address : null,
    references: {}, problem: null, federalCityRegionOnly: false,
  }));
  const supplied = entries.filter(entry => entry.address);
  if (!supplied.length) return entries;

  const countries = await readReferences(Country, null, null, transaction);
  for (const entry of supplied) {
    const { country, countryId } = entry.address;
    const named = country === null ? [] : countries.byName.get(normalize(country)) ?? [];
    if (countryId !== null) {
      const match = countries.byId.get(countryId);
      if (!match) block(entry, 'GEOGRAPHY_NOT_FOUND', 'countryId');
      else if (country !== null && !named.includes(match)) block(entry, 'GEOGRAPHY_COUNTRY_MISMATCH', 'countryId');
      else if (match.isRestricted) block(entry, 'GEOGRAPHY_RESTRICTED', 'countryId');
      else entry.references.countryId = match;
    } else if (country === null) block(entry, 'GEOGRAPHY_PARENT_REQUIRED', 'country');
    else select(entry, named, 'country');
  }

  const regionScope = supplied.filter(({ address, problem }) => !problem &&
    [address.region, address.district, address.locality].some(value => value !== null));
  if (!regionScope.length) return entries;

  const regions = await readReferences(Region, 'countryId', new Set(regionScope.map(entry => entry.references.countryId.id)), transaction);
  for (const entry of regionScope) {
    const { region } = entry.address;
    if (region !== null) {
      select(entry, (regions.byName.get(normalize(region)) ?? [])
        .filter(row => row.countryId === entry.references.countryId.id), 'region');
    }
  }

  const districtScope = regionScope.filter(({ address, problem }) => !problem &&
    (address.district !== null || address.locality !== null));
  if (!districtScope.length) return entries;

  const matchesRegion = (entry, region) => region.countryId === entry.references.countryId.id &&
    (!entry.references.regionId || region.id === entry.references.regionId.id);
  const explicitRegions = new Set(districtScope.map(entry => entry.references.regionId?.id).filter(Boolean));
  const inferredRegionCountries = new Set(districtScope.filter(entry => !entry.references.regionId).map(entry => entry.references.countryId.id));
  const districts = await readReferences(District, 'regionId', new Set(regions.rows
    .filter(region => explicitRegions.has(region.id) || inferredRegionCountries.has(region.countryId)).map(region => region.id)), transaction);

  const districtMatches = new Map();
  for (const entry of districtScope) {
    const { district, locality } = entry.address;
    if (district === null) continue;
    const matches = (districts.byName.get(normalize(district)) ?? [])
      .filter(row => matchesRegion(entry, regions.byId.get(row.regionId)));
    if (matches.length <= 1 || locality === null) select(entry, matches, 'district');
    districtMatches.set(entry, new Set(matches.map(row => row.id)));
  }

  const localityScope = districtScope.filter(({ address, problem }) => !problem && address.locality !== null);
  if (localityScope.length) {
    const namedDistricts = new Set();
    const regionIds = new Set();
    const countryIds = new Set();
    for (const entry of localityScope) {
      const explicit = districtMatches.get(entry);
      if (explicit) for (const id of explicit) namedDistricts.add(id);
      else if (entry.references.regionId) regionIds.add(entry.references.regionId.id);
      else countryIds.add(entry.references.countryId.id);
    }
    const districtIds = new Set(districts.rows.filter(row => namedDistricts.has(row.id) || regionIds.has(row.regionId) ||
      countryIds.has(regions.byId.get(row.regionId).countryId)).map(row => row.id));
    const localities = await readReferences(Locality, 'districtId', districtIds, transaction);
    for (const entry of localityScope) {
      const city = federalCityFallback(entry);
      const aliases = city ? [city, `г. ${city}`, `г.${city}`, `город ${city}`] : [normalize(entry.address.locality)];
      const matches = [...new Set(aliases.flatMap(alias => localities.byName.get(alias) ?? []))].filter(row => {
        const district = districts.byId.get(row.districtId);
        return matchesRegion(entry, regions.byId.get(district.regionId)) &&
          (!districtMatches.has(entry) || districtMatches.get(entry).has(district.id));
      });
      if (!matches.length && city) entry.federalCityRegionOnly = true;
      else select(entry, matches, 'locality');
    }
  }

  for (const entry of districtScope.filter(entry => !entry.problem)) {
    const { references } = entry;
    if (references.localityId) select(entry, [districts.byId.get(references.localityId.districtId)], 'district');
    if (!entry.problem && references.districtId) select(entry, [regions.byId.get(references.districtId.regionId)], 'region');
  }
  return entries;
}
