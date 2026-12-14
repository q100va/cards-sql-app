import {
  applyApprovedHomeGeography, prepareHomeGeographyApproval, sha256, validateHomePartnerApprovals,
} from '../../import/prepare-home-geography-source-corrections.js';

const fields = ['region', 'district', 'locality'];
const raw = [
  { homeName: 'FIRST', _id: { $oid: 'a'.repeat(24) }, nameContact: 'Анна - директор', partnerEmail: 'fixture@example.test' },
  { homeName: 'SECOND', _id: { $oid: 'b'.repeat(24) }, nameContact2: 'Анна - директор', partnerEmail2: 'fixture@example.test' },
  { homeName: 'THIRD', _id: { $oid: 'c'.repeat(24) }, nameContact: 'Анна Ким - директор' },
].map(row => ({ ...row, officialName: 'Fixture', countryId: 143, isActive: true, noAddress: false,
  specialHome: true, acceptableForSchool: false,
  region: 'Region', district: 'Legacy district', locality: 'Legacy locality', postalCode: '123456', postalAddressPart: null,
  postalName: 'Fixture recipient', dateLastUpdate: { $date: '2020-08-17T12:30:00Z' } }));
const sourceBytes = Buffer.from(JSON.stringify(raw));
const digests = { sourceSha256: sha256(sourceBytes), proposalSha256: 'proposal', partnerApprovalsSha256: 'partner approvals' };
const partners = { version: 1, sourceSha256: digests.sourceSha256, provenance: 'synthetic', identityGroups: [{ members: [
  { legacyOid: raw[0]._id.$oid, slot: 1 }, { legacyOid: raw[1]._id.$oid, slot: 2 },
] }], nameClassifications: [{ legacyOid: raw[2]._id.$oid, slot: 1, secondComponent: 'lastName' }] };

function proposedHome(row) {
  const canonical = { countryId: 143, region: { id: 10, name: 'Region' }, district: { id: 20, name: 'Canonical district' },
    locality: { id: 30, name: 'Canonical locality' } };
  return { legacyOid: row._id.$oid, homeName: row.homeName,
    original: Object.fromEntries(fields.map(field => [field, row[field]])), proposedCanonical: canonical,
    candidates: [{ ...canonical, eligible: true, evidence: { localityParentDistrictId: 20, districtParentRegionId: 10 } }] };
}

const proposal = { version: 1, approvalStatus: 'pending_owner_review', sourceSha256: digests.sourceSha256,
  homes: [proposedHome(raw[1]), proposedHome(raw[0])] };
const expectedPlan = prepareHomeGeographyApproval(raw, proposal, digests);
const clone = value => JSON.parse(JSON.stringify(value));
const ownerApproval = () => ({ ...clone(expectedPlan), approvalStatus: 'approved' });
const apply = (approval, overrides = {}) => applyApprovedHomeGeography({
  sourceBytes, source: raw, expectedPlan, partners, approval, ...overrides,
});

test('builds a pending field-level approval plan in original ObjectId order', () => {
  expect(expectedPlan.approvalStatus).toBe('pending_owner_approval');
  expect(expectedPlan.entries.map(({ homeName, changes }) => [homeName, changes.map(({ field }) => field)])).toEqual([
    ['FIRST', ['district', 'locality']], ['SECOND', ['district', 'locality']],
  ]);
  expect(() => apply(expectedPlan)).toThrow('OWNER_APPROVAL_REQUIRED');
});

test('applies only approved fields and rebinds exactly the same partner approvals to the new checksum', () => {
  const approval = ownerApproval();
  approval.entries.splice(1);
  approval.entries[0].changes.splice(1);
  const result = apply(approval);
  const corrected = JSON.parse(result.correctedBytes.toString('utf8'));
  expect(corrected).toStrictEqual([{ ...raw[0], district: 'Canonical district' }, ...raw.slice(1)]);
  expect(result.sourceSha256).toBe(sha256(result.correctedBytes));
  expect(result.rebound).toStrictEqual({ ...partners, sourceSha256: result.sourceSha256 });
  expect(result.evidence).toEqual({ identityGroups: 1, identityMembers: 2, nameClassifications: 1 });
  expect(validateHomePartnerApprovals(result.correctedBytes, result.rebound)).toEqual(result.evidence);
  expect(result.fieldChanges).toEqual([{ legacyOid: raw[0]._id.$oid, homeName: 'FIRST', field: 'district',
    before: 'Legacy district', after: 'Canonical district' }]);
  expect(apply(approval).correctedBytes.equals(result.correctedBytes)).toBe(true);
});

test('rejects changed source bytes, original values, partner decisions or out-of-scope fields', () => {
  expect(() => apply(ownerApproval(), { sourceBytes: Buffer.concat([sourceBytes, Buffer.from('\n')]) }))
    .toThrow('SOURCE_DIGEST_MISMATCH');
  const unsafe = ownerApproval();
  unsafe.entries[0].changes.push({ field: 'partnerEmail', before: 'fixture@example.test', after: 'other@example.test' });
  expect(() => apply(unsafe)).toThrow('APPROVED_FIELD_INVALID');
  const modified = ownerApproval();
  modified.entries[0].changes[0].before = 'Another district';
  expect(() => apply(modified)).toThrow('APPROVED_FIELD_INVALID');
  const altered = clone(partners);
  altered.identityGroups[0].members[1].slot = 1;
  expect(() => apply(ownerApproval(), { partners: altered })).toThrow('PARTNER_IDENTITY_EVIDENCE_CHANGED');
});

test('rejects malformed destination district labels before requesting source approval', () => {
  const malformed = clone(proposal);
  malformed.homes[0].proposedCanonical.district.name = 'а Фикстура городской округ город';
  malformed.homes[0].candidates[0].district.name = malformed.homes[0].proposedCanonical.district.name;
  expect(() => prepareHomeGeographyApproval(raw, malformed, digests)).toThrow('PROPOSAL_INVALID');
});

test('applies a v2 postal edit only when the scoped postal preview verifies the exact value', () => {
  const revised = clone(proposal);
  revised.version = 2;
  const [home] = revised.homes;
  home.original.postalAddressPart = null;
  home.proposedCanonical.postalAddressPart = 'Fixture neighborhood, building 2';
  expect(() => prepareHomeGeographyApproval(raw, revised, digests)).toThrow('PROPOSAL_INVALID');
  Object.assign(home.candidates[0].evidence, { postalAddressPart: home.proposedCanonical.postalAddressPart, withinPostalColumnLimit: true });
  const plan = prepareHomeGeographyApproval(raw, revised, digests);
  const result = apply({ ...clone(plan), approvalStatus: 'approved' }, { expectedPlan: plan });
  const after = JSON.parse(result.correctedBytes);
  expect(after[1]).toMatchObject({ postalAddressPart: home.proposedCanonical.postalAddressPart, postalCode: '123456', postalName: 'Fixture recipient' });
  expect(result.fieldChanges.filter(change => change.field === 'postalAddressPart')).toEqual([{
    legacyOid: raw[1]._id.$oid, homeName: 'SECOND', field: 'postalAddressPart', before: null, after: home.proposedCanonical.postalAddressPart,
  }]);
});
