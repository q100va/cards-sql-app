import { parseHomesImportPackage } from '../../../shared/dist/schemas/homes-import.schema.js';
import { convertHomesImport } from '../../scripts/convert-homes-import.mjs';
import { digest } from '../../import/confirmation.js';
import { resolvePreparedHomePartners } from '../../import/resolve-home-partners.js';

const now = '2025-05-01T00:00:00.000Z';
const homeId = n => String(n).padStart(24, '0');
const address = { countryId: 19, region: 'Region', district: 'District', locality: 'Locality',
  postalCode: '123456', postalName: 'Fixture facility' };
const home = (n, extra = {}) => ({ id: homeId(n), homeName: `Fixture ${n}`, officialName: 'Fixture facility',
  isActive: true, noAddress: false, specialHome: false, acceptableForSchool: true, address, updateDates: [now], ...extra });
const partner = (id, extra = {}) => ({ id, firstName: 'Anna', lastName: 'Fixture', position: 'Director', affiliation: 2,
  dateOfStart: now, contacts: [{ type: 'email', content: 'partner@example.test' }], ...extra });
const link = (n, partnerId) => ({ homeId: homeId(n), partnerId });
const batch = (partners = [partner('a')], relationships = [link(1, 'a'), link(2, 'a')], separations = []) => ({
  version: 1, homes: [home(1), home(2)], partners, relationships, separations,
});
const stored = { id: 165, firstName: 'Anna', lastName: 'Fixture', patronymic: null, affiliation: 3,
  position: 'Stored title', dateOfStart: new Date('2010-01-01'), isRestricted: false };
const storedContact = { partnerId: stored.id, type: 'email', content: 'partner@example.test', isRestricted: false };
const run = (input, partners = [], contacts = []) => resolvePreparedHomePartners(JSON.stringify(input), {
  transaction: {}, referenceModels: { Partner: { findAll: async () => partners }, PartnerContact: { findAll: async () => contacts } },
});
const hasIssue = (result, code) => expect(result.summary.issues).toContainEqual(expect.objectContaining({ code: 'HOMES_PARTNERS.' + code }));

test('shares an explicit partner across homes and preserves prepared history, geography and normalized contacts', async () => {
  const input = batch();
  input.homes[0] = home(1, { outdatedNames: ['Former one', 'Former two'],
    contacts: [{ type: 'vKontakte', content: 'https://vk.com/fixture?source=1#test' }],
    updateDates: [now, '2024-02-01T00:00:00.000Z'] });
  const { plan } = await run(input);
  expect(plan.homes[0]).toMatchObject({ address: { countryId: 19 }, home: { dateOfStart: new Date('2024-02-01') },
    outdatedNames: [{ officialName: 'Former one' }, { officialName: 'Former two' }],
    homeContacts: [{ type: 'vKontakte', content: 'https://vk.ru/fixture?source=1#test' }],
    updateDates: [{ isLatest: false, userId: 1 }, { isLatest: true, userId: 1 }],
  });
  expect(plan.partners).toHaveLength(1);
  expect(plan.partners[0].homeLinks.map(item => item.legacyOid)).toEqual([homeId(1), homeId(2)]);
});

test('keeps explicitly separate file partners distinct and never infers a merge from matching evidence', async () => {
  const partners = [partner('a'), partner('b')];
  const relationships = [link(1, 'a'), link(2, 'b')];
  const missing = await run(batch(partners, relationships));
  hasIssue(missing, 'IDENTITY_REVIEW_REQUIRED');
  expect(missing.plan).toBeNull();
  const valid = await run(batch(partners, relationships, [{ partnerId: 'a', from: { partnerId: 'b' } }]));
  hasIssue(valid, 'REVIEWED_IDENTITIES_KEPT_SEPARATE');
  expect(valid.plan.partners.map(item => item.key)).toEqual(['a', 'b']);
});

test('validates a reused ID and conserves existing fields and restricted contacts', async () => {
  const input = batch([partner('a', { existingPartnerId: stored.id })]);
  for (const [rows, contacts, code] of [
    [[], [], 'RESOLUTION_TARGET_MISSING'], [[{ ...stored, firstName: 'Boris' }], [], 'REVIEWED_NAME_CONFLICT'],
    [[{ ...stored, isRestricted: true }], [storedContact], 'RESTRICTED_PARTNER'],
    [[stored], [{ ...storedContact, isRestricted: true }], 'RESTRICTED_CONTACT'],
  ]) {
    const invalid = await run(input, rows, contacts);
    hasIssue(invalid, code);
    expect(invalid.plan).toBeNull();
  }
  const valid = await run(input, [stored], [storedContact]);
  hasIssue(valid, 'EXISTING_FIELDS_RETAINED');
  expect(valid.plan.partners[0]).toMatchObject({ existingPartnerId: stored.id, newPartner: null, contactsToAdd: [] });
});

test('checks separations against the live catalogue and does not override restricted evidence', async () => {
  const input = batch(undefined, undefined, [{ partnerId: 'a', from: { existingPartnerId: stored.id } }]);
  hasIssue(await run(input), 'DISTINCT_DECISION_STALE');
  hasIssue(await run(input, [stored], [{ ...storedContact, isRestricted: true }]), 'RESTRICTED_CONTACT');
  const valid = await run(input, [stored], [storedContact]);
  expect(valid.plan.partners[0]).toMatchObject({ existingPartnerId: null, key: 'a' });
});

test('reports malformed packages, duplicate keys and broken references without exposing values', async () => {
  const duplicate = await run(batch(undefined, [link(1, 'a'), link(1, 'a'), link(3, 'a')]));
  expect(duplicate.plan).toBeNull();
  hasIssue(duplicate, 'INVALID_RELATIONSHIP');
  const unknown = parseHomesImportPackage(JSON.stringify({ ...batch(), confidentialField: 'secret value' }));
  expect(unknown.summary.blockingErrors).toEqual([{ code: 'HOMES_IMPORT.INVALID_PACKAGE', severity: 'error' }]);
  const malformed = parseHomesImportPackage('{"version":1,"version":1}');
  expect(malformed.summary.blockingErrors[0].code).toBe('IMPORT.DUPLICATE_KEY');
});

test('converts a source-bound legacy approval to one validated file and rejects changed source bytes', async () => {
  const homes = [1, 2].map(n => ({ _id: { $oid: homeId(n) }, homeName: `Fixture ${n}`, officialName: 'Fixture facility',
    noAddress: false, specialHome: false, acceptableForSchool: true, isActive: true, ...address,
    dateLastUpdate: { $date: now }, nameContact: 'Anna - Director', partnerEmail: 'partner@example.test' }));
  const source = Buffer.from(JSON.stringify(homes));
  const envelope = { version: 2, sourceSha256: digest(source), provenance: 'project-owner-approved',
    previousResolutionSha256: 'a'.repeat(64), ownerReviewSha256: 'b'.repeat(64), nameClassifications: [],
    identityGroups: [{ members: homes.map(({ _id }) => ({ legacyOid: _id.$oid, slot: 1 })) }],
  };
  const approvals = Buffer.from(JSON.stringify(envelope));
  const { bytes, ...counts } = await convertHomesImport(source, approvals);
  expect(counts).toEqual({ homes: 2, coordinations: 2, partners: 1, exclusions: 0, separations: 0 });
  expect((await run(JSON.parse(bytes))).plan.partners).toHaveLength(1);
  await expect(convertHomesImport(Buffer.concat([source, Buffer.from('\n')]), approvals)).rejects.toThrow('RESOLUTION_SOURCE_MISMATCH');

  envelope.identityGroups[0].existingPartnerId = stored.id;
  const catalogue = { partners: [{ ...stored, lastName: null, position: null }], contacts: [storedContact] };
  const reused = await convertHomesImport(source, Buffer.from(JSON.stringify(envelope)), catalogue);
  expect(JSON.parse(reused.bytes).partners[0]).toMatchObject({ existingPartnerId: stored.id, affiliation: 2, position: 'Director' });
});
