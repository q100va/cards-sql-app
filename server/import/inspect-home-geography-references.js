import { correctDistrictName, normalizeToponymName } from '../controllers/correct-toponym-name.js';
import { formFullPostAddress } from '../controllers/form-full-post-address.js';

const leadingFragment = /^а(?:[-–—]курорта)?\s+(?=\S)/iu;
const cityDistrictSuffix = /\s(?:городской округ город(?:-курорт)?|муниципальное образование город)$/iu;
const cityAbbreviation = /^(г\.\s*о\.|м\.\s*о\.)\s+города(?:\s+|[-–—])/iu;

function normalized(value) {
  return normalizeToponymName(value)?.toLowerCase().replace(/\s+/gu, ' ');
}

export async function inspectHomeGeographyReferences(client, { defects, remaining, postalColumnLimit }) {
  const { rows: districts } = await client.query(
    'SELECT id, name, "regionId", "shortName", "postName", "shortPostName", "isRestricted" FROM public.districts ORDER BY id');
  const byDistrict = new Map(districts.map(row => [row.id, row]));
  const affected = districts.filter(row => (leadingFragment.test(row.name) && cityDistrictSuffix.test(row.name)) ||
    cityAbbreviation.test(row.shortName ?? '') || [row.postName, row.shortPostName].some(value => leadingFragment.test(value ?? '')));
  const districtIds = [...new Set([...defects, ...remaining].map(entry => entry.districtId))];
  const arkhangelskRegionIds = new Set(remaining.filter(entry => !entry.cityName).map(entry => entry.regionId));
  const nearbyDistricts = districts.filter(district => arkhangelskRegionIds.has(district.regionId));
  const regionIds = [...new Set([...affected.map(row => row.regionId), ...defects.map(entry => entry.regionId),
    ...remaining.map(entry => entry.regionId)].filter(id => id != null))];
  const { rows: regions } = await client.query(
    'SELECT id, name, "shortName", "countryId", "isRestricted" FROM public.regions WHERE id = ANY($1::int[]) ORDER BY id', [regionIds]);
  const byRegion = new Map(regions.map(row => [row.id, row]));
  const { rows: localities } = await client.query(
    'SELECT id, name, "shortName", "districtId", "isRestricted", "isCapitalOfDistrict" FROM public.localities ' +
    'WHERE "districtId" = ANY($1::int[]) OR ("districtId" = ANY($2::int[]) AND ' +
    '(lower(translate(name, \'Ёё\', \'Ее\')) LIKE ANY($3::text[]) OR lower(translate("shortName", \'Ёё\', \'Ее\')) LIKE ANY($3::text[]))) ORDER BY id',
    [districtIds, nearbyDistricts.map(row => row.id), remaining.filter(entry => entry.referenceStem).map(entry => `%${entry.referenceStem}%`)]);
  const byLocality = new Map(localities.map(row => [row.id, row]));
  const active = (...references) => references.every(ref => ref?.isRestricted === false);
  const exactLocality = (row, city) => [row.name, row.shortName].some(value => {
    const name = normalized(value)?.replace(/^(?:город|г\.)\s+|\s+(?:город|г\.)$/gu, '');
    return name === normalized(city);
  });

  const knownDefects = defects.map(defect => {
    const district = byDistrict.get(defect.districtId) ?? null;
    const region = byRegion.get(defect.regionId) ?? null;
    const locality = byLocality.get(defect.localityId) ?? null;
    const reproduced = correctDistrictName(defect.sourceDistrict);
    const currentMatchesReview = active(region, district, locality) && district.regionId === region.id &&
      locality.districtId === district.id && district.name === defect.currentName && reproduced.name === defect.expectedName;
    const conflicts = districts.filter(row => row.regionId === defect.regionId && row.id !== defect.districtId &&
      normalized(row.name) === normalized(defect.expectedName));
    return { ...defect, region, district, locality, reproduced, currentMatchesReview, conflicts,
      proposedName: currentMatchesReview && !conflicts.length ? defect.expectedName : null,
      shortPostNameReview: district?.shortPostName === locality?.shortName && locality ? 'matches_locality_short_name' :
        'inspect_current_postal_label', manualReviewRequired: true };
  });

  const districtTableFindings = affected.map(district => {
    const hasLeadingFragment = leadingFragment.test(district.name) && cityDistrictSuffix.test(district.name);
    const suggestion = hasLeadingFragment && /^а\s/iu.test(district.name) ? district.name.replace(leadingFragment, '') : null;
    const conflicts = suggestion ? districts.filter(row => row.id !== district.id && row.regionId === district.regionId &&
      normalized(row.name) === normalized(suggestion)).map(({ id, name, isRestricted }) => ({ id, name, isRestricted })) : [];
    return { ...district, region: byRegion.get(district.regionId) ?? null, hasLeadingFragment,
      shortNameHasPartialCityToken: cityAbbreviation.test(district.shortName ?? ''),
      postNameHasLeadingFragment: leadingFragment.test(district.postName ?? ''),
      shortPostNameHasLeadingFragment: leadingFragment.test(district.shortPostName ?? ''),
      candidateName: suggestion, conflicts, manualReviewRequired: true };
  });

  const homes = await Promise.all(remaining.map(async entry => {
    const district = byDistrict.get(entry.districtId) ?? null;
    const region = byRegion.get(entry.regionId) ?? null;
    const districtMatches = district?.regionId === entry.regionId && region?.countryId === 143 &&
      normalized(district.name) === normalized(entry.expectedDistrictName);
    const inventory = districtMatches ? localities.filter(row => row.districtId === entry.districtId) : [];
    const comparable = inventory.filter(row => entry.referenceStem &&
      [row.name, row.shortName].some(value => normalized(value)?.includes(entry.referenceStem)));
    const nearby = entry.referenceStem ? localities.filter(row => row.districtId !== entry.districtId &&
      byDistrict.get(row.districtId)?.regionId === entry.regionId &&
      [row.name, row.shortName].some(value => normalized(value)?.includes(entry.referenceStem)))
      .map(row => ({ ...row, district: byDistrict.get(row.districtId) })) : [];
    const cities = entry.cityName ? inventory.filter(row => active(row, district, region) &&
      /(?:^город\s|\sгород$|^г\.\s)/iu.test(row.name) && exactLocality(row, entry.cityName)) : [];
    let postalAlternative = null;
    if (cities.length === 1 && [region.shortName, district.shortPostName, cities[0].shortName].every(value => value?.trim())) {
      const [locality] = cities;
      const postalAddressPart = [entry.neighborhoodLabel, entry.original.postalAddressPart].filter(Boolean).join(', ');
      const renderedAddress = await formFullPostAddress({ ...entry.original, postalAddressPart }, undefined, { region, district, locality });
      const length = [...renderedAddress].length;
      postalAlternative = { region, district, locality, postalAddressPart, renderedAddress, length,
        withinPostalColumnLimit: Number.isSafeInteger(postalColumnLimit) && length <= postalColumnLimit, manualReviewRequired: true };
    }
    return { ...entry, region, district, districtMatches, scopedLocalities: inventory, comparable,
      otherDistrictEvidence: nearby, eligibleCityCandidates: cities, postalAlternative, manualReviewRequired: true };
  }));

  return { districtsScanned: districts.length, knownDefects, districtTableFindings, homes };
}
