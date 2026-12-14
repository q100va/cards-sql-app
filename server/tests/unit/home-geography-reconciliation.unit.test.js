import { bindGeographyReconciliationBaseline, reconcileHomeGeography } from '../../import/reconcile-home-geography.js';

const region = { id: 28, name: 'Область Первая', isRestricted: false };
const otherRegion = { id: 29, name: 'Область Вторая', isRestricted: false };
const district = { id: 12, name: 'Солнечный городской округ', regionId: region.id, isRestricted: false };
const sameNameDistrict = { ...district, id: 22, regionId: otherRegion.id };
const unrelatedDistrict = { ...district, id: 13, name: 'Северный район' };
const locality = { id: 100, name: 'Солнечный город', districtId: district.id, isRestricted: false };
const original = { countryId: 143, region: region.name, district: 'Г. О. город Солнечный', locality: locality.name };
const legacyOid = 'ab'.repeat(12);
const geographicDraft = { row: 1, legacyOid, homeName: 'SYNTHETIC', address: original };
const entry = { row: 1, legacyOid, homeName: geographicDraft.homeName, category: 'district',
  code: 'HOMES_GEOGRAPHY.MISSING_DISTRICT', original, regionId: region.id, districtId: null, otherDistricts: [] };

function clientWith(localities, districts = [district, unrelatedDistrict, sameNameDistrict]) {
  const calls = [];
  return { calls, async query(sql, params) {
    calls.push(sql);
    if (sql.includes('FROM public.regions')) return { rows: [region, otherRegion].filter(row => params[0].includes(row.id)) };
    if (sql.includes('FROM public.districts')) {
      return { rows: districts.filter(row => params[0].includes(row.regionId) || params[1].includes(row.id)) };
    }
    if (sql.includes('FROM public.localities')) return { rows: localities.filter(row => params[0].includes(row.districtId)) };
    throw Error('Unexpected query');
  } };
}

function localityEntry(sourceName) {
  return { ...entry, category: 'locality', code: 'HOMES_GEOGRAPHY.MISSING_LOCALITY', districtId: district.id,
    original: { ...original, district: district.name, locality: sourceName } };
}

test('reorders district designations and verifies the locality and both parent links', async () => {
  const client = clientWith([locality, { ...locality, id: 200, districtId: sameNameDistrict.id }]);
  const [home] = await reconcileHomeGeography(client, [entry]);
  expect(home).toMatchObject({
    candidateCount: 1, manualReviewRequired: false, reviewStatus: 'proposed_verified_hierarchy',
    proposedCanonical: { region: { id: 28 }, district: { id: 12 }, locality: { id: 100 } },
    candidates: [{ evidence: { districtMatch: 'DISTRICT_DESIGNATION_OR_ORDER', localityMatch: 'NORMALIZED_EXACT',
      localityParentDistrictId: 12, districtParentRegionId: 28 } }],
  });
  expect(client.calls).toHaveLength(3);
  expect(client.calls.every(sql => sql.startsWith('SELECT '))).toBe(true);
});

test('leaves a same-region locality in an unrelated district as review evidence without a recommendation', async () => {
  const [home] = await reconcileHomeGeography(clientWith([{ ...locality, districtId: unrelatedDistrict.id }]), [entry]);
  expect(home).toMatchObject({ candidateCount: 1, proposedCanonical: null, manualReviewRequired: true,
    districtsWithoutLocalityEvidence: [{ district: { id: district.id } }] });
});

test('checks the report-listed wrong-parent district against the live region and locality', async () => {
  const source = { ...entry, category: 'region', original: { ...original, district: district.name },
    otherDistricts: [{ ...sameNameDistrict, parentId: otherRegion.id }] };
  const client = clientWith([{ ...locality, districtId: sameNameDistrict.id }], [sameNameDistrict, unrelatedDistrict]);
  const [home] = await reconcileHomeGeography(client, [source]);
  expect(home).toMatchObject({ manualReviewRequired: true, candidates: [{ evidence: { regionChanged: true } }],
    proposedCanonical: { region: otherRegion, district: { id: 22 }, locality: { id: 100 } } });
  await expect(reconcileHomeGeography(clientWith([], [unrelatedDistrict]), [source]))
    .rejects.toThrow('RECONCILIATION_REFERENCE_CHANGED');
});

test('matches an ordinal variant within the resolved district and preserves distinguishing numbers', async () => {
  const matching = { ...locality, name: 'пос. Северный № 2' };
  const wrongNumber = { ...locality, id: 101, name: 'Северный 3-й поселок' };
  const otherParent = { ...locality, id: 102, name: 'Северный 2-й поселок', districtId: unrelatedDistrict.id };
  const [home] = await reconcileHomeGeography(clientWith([matching, wrongNumber, otherParent]), [localityEntry(otherParent.name)]);
  expect(home).toMatchObject({ candidateCount: 1, localitiesInspected: 2, manualReviewRequired: true,
    proposedCanonical: { locality: { id: matching.id } } });
});

test('leaves a resolved district without a plausible locality when a namesake is elsewhere or a qualifier differs', async () => {
  const name = 'Зелёный посёлок (Северный)';
  const localities = [{ ...locality, name: 'Зелёный посёлок (Южный)' },
    { ...locality, id: 200, districtId: unrelatedDistrict.id, name }];
  const [home] = await reconcileHomeGeography(clientWith(localities), [localityEntry(name)]);
  expect(home).toMatchObject({ localitiesInspected: 1, candidateCount: 0, proposedCanonical: null,
    reviewStatus: 'no_locality_match_in_scope' });
});

test('offers a spelling variant for review and rejects a restricted reference', async () => {
  const name = 'Солнечное село';
  const rows = [{ ...locality, name: 'Солнeчное село' }];
  const [home] = await reconcileHomeGeography(clientWith(rows), [localityEntry(name)]);
  expect(home).toMatchObject({ manualReviewRequired: true, candidates: [{ evidence: { localityMatch: 'SPELLING_VARIATION' } }],
    proposedCanonical: { locality: { id: locality.id } } });
  const [restricted] = await reconcileHomeGeography(clientWith([{ ...rows[0], isRestricted: true }]), [localityEntry(name)]);
  expect(restricted).toMatchObject({ candidates: [{ eligible: false }], proposedCanonical: null });
});

test('keeps equally supported candidates for manual review', async () => {
  const rows = [locality, { ...locality, id: 101 }];
  const [home] = await reconcileHomeGeography(clientWith(rows), [entry]);
  expect(home).toMatchObject({ candidateCount: 2, proposedCanonical: null, manualReviewRequired: true });
});

test('binds only reported unresolved rows to their source ObjectIds and rejects stale or mismatched evidence', () => {
  const report = {
    sourceSha256: 'fixture', total: 1, resolved: 0, unresolved: 1, country: { id: 143 },
    connection: { provider: 'Neon', database: 'neondb', port: 5432, tls: true, readOnly: 'on',
      defaultReadOnly: 'on', isolation: 'repeatable read', rolledBack: true },
    issues: [{ row: 1, homeName: geographicDraft.homeName, code: entry.code, field: 'district', severity: 'error',
      sourceGeography: original, expectedHierarchy: { regionId: region.id, districtId: null } }],
    unresolvedChecks: [{ row: 1, homeName: geographicDraft.homeName, checks: { district: 'unresolved' } }],
  };
  const raw = [{ ...original, _id: { $oid: legacyOid }, homeName: geographicDraft.homeName, privateContact: 'fixture' }];
  expect(bindGeographyReconciliationBaseline(report, 'fixture', raw, [geographicDraft])).toEqual([entry]);
  expect(() => bindGeographyReconciliationBaseline(report, 'different', raw, [geographicDraft]))
    .toThrow('RECONCILIATION_BASELINE_INVALID');
  expect(() => bindGeographyReconciliationBaseline(report, 'fixture', [{ ...raw[0], locality: 'different' }], [geographicDraft]))
    .toThrow('RECONCILIATION_BASELINE_INVALID');
});
