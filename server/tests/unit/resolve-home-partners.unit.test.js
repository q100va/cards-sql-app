import { createHash } from 'node:crypto';
import { jest } from '@jest/globals';
import { resolveHomePartners } from '../../import/resolve-home-partners.js';

const early = '2019-06-01T00:00:00.000Z';
const late = '2020-06-01T00:00:00.000Z';
const verifiedContact = 'fixture@example.test';
const oid = number => number.toString(16).padStart(24, '0');
const ref = (number, slot = 1) => ({ legacyOid: oid(number), slot });
const row = (number, details = {}) => ({
  _id: { $oid: oid(number) }, homeName: `FIXTURE_${number}`, officialName: 'Fixture home',
  isActive: true, noAddress: false, specialHome: false, acceptableForSchool: true,
  region: 'Region', district: 'District', locality: 'Locality', postalCode: '010203', postalName: 'Fixture home',
  dateLastUpdate: { $date: late }, nameContact: 'Анна Иванова - директор', ...details,
});
const existing = (id, overrides = {}) => ({ id, firstName: 'Анна', lastName: 'Иванова', patronymic: null,
  dateOfStart: new Date('2015-03-20T00:00:00Z'), position: 'действующий представитель', affiliation: 3,
  isRestricted: false, ...overrides });
const contact = (partnerId, content, overrides = {}) => ({ id: partnerId, partnerId, type: 'email', content, isRestricted: false, ...overrides });

function fixture(rows, { partners = [], contacts = [], decisions, resolutionBytes } = {}) {
  const bytes = Buffer.from(JSON.stringify(rows));
  const transaction = { fixture: true };
  const referenceModels = { Partner: { findAll: jest.fn(async () => partners) }, PartnerContact: { findAll: jest.fn(async () => contacts) } };
  const resolution = decisions && JSON.stringify({ version: 1, sourceSha256: createHash('sha256').update(bytes).digest('hex'),
    provenance: 'synthetic owner decision', identityGroups: [], nameClassifications: [], ...decisions });
  return { transaction, referenceModels, run: () => resolveHomePartners(bytes, { transaction, referenceModels,
    resolutionBytes: resolutionBytes ?? resolution }) };
}

function issueCodes(result) {
  return result.summary.issues.map(issue => issue.code);
}

test('refuses to review a truncated catalogue or excessive identity comparisons', async () => {
  const oversized = fixture([row(1)], { partners: Array.from({ length: 10_001 }, (_, index) => existing(index + 1)) });
  const largeCatalogue = await oversized.run();
  expect(oversized.referenceModels.PartnerContact.findAll).not.toHaveBeenCalled();
  const manyCandidates = await fixture(Array.from({ length: 450 }, (_, index) => row(index + 1))).run();
  for (const result of [largeCatalogue, manyCandidates]) {
    expect(result.plan).toBeNull();
    expect(result.summary.proposals).toEqual([]);
    expect(issueCodes(result)).toContain('HOMES_PARTNERS.WORKLOAD_LIMIT');
  }
});

test('uses complete and first-name/surname evidence with one typed normalized contact', async () => {
  const rows = [row(10, { nameContact: 'Анна Петровна Иванова - директор', partnerEmail: 'FIXTURE@example.test',
    partnerPhoneNumber: '+7 (900) 123-45-67' }), row(2, { nameContact: 'Анна Иванова - координатор', isActive: false,
    dateLastUpdate: { $date: early }, partnerEmail: verifiedContact, partnerWhatsApp: '+79001234567' })];
  const setup = fixture(rows);
  const result = await setup.run();
  expect(result.summary.blocked).toBe(false);
  expect(result.plan.partners).toHaveLength(1);
  expect(result.plan.partners[0]).toMatchObject({ existingPartnerId: null,
    newPartner: { firstName: 'Анна', lastName: 'Иванова', patronymic: 'Петровна', position: 'волонтер', affiliation: 1,
      dateOfStart: new Date(early) }, homeLinks: [{ legacyOid: oid(2), slots: [1] }, { legacyOid: oid(10), slots: [1] }] });
  expect(result.plan.partners[0].contactsToAdd.map(({ type }) => type)).toEqual(['email', 'phoneNumber', 'whatsApp']);
  expect(result.summary.issues).toContainEqual(expect.objectContaining({ code: 'HOMES_PARTNERS.POSITION_CONFLICT', severity: 'warning',
    selectedSource: expect.objectContaining(ref(2)) }));
  expect(setup.referenceModels.Partner.findAll).toHaveBeenCalledWith(expect.objectContaining({ transaction: setup.transaction, raw: true }));
  expect(setup.referenceModels.PartnerContact.findAll).toHaveBeenCalledTimes(1);
  expect(result.plan.homes.every(home => !home.partners && !home.coordinations)).toBe(true);
  expect((await fixture([...rows].reverse()).run()).plan.partners).toEqual(result.plan.partners);
  expect(JSON.stringify(result.summary)).not.toContain(verifiedContact);
});

test.each([
  ['same name alone', {}, 'HOMES_PARTNERS.NAME_WITHOUT_CONTACT'],
  ['institutional email', { email: verifiedContact, partnerEmail: verifiedContact }, 'HOMES_PARTNERS.NAME_WITHOUT_CONTACT'],
  ['website and free text', { partnerWebsite: 'example.org', partnerOtherContact: 'Shared switchboard' }, 'HOMES_PARTNERS.NAME_WITHOUT_CONTACT'],
  ['recurring incomplete names', { nameContact: 'Анна - директор' }, 'HOMES_PARTNERS.NAME_WITHOUT_CONTACT'],
  ['first initial with corroborating email', { nameContact: 'А. Иванова - директор', partnerEmail: verifiedContact }, 'HOMES_PARTNERS.IDENTITY_REVIEW_REQUIRED'],
])('requires review for %s', async (_label, info, expected) => {
  const right = _label === 'first initial with corroborating email' ? { partnerEmail: verifiedContact } : info;
  const result = await fixture([row(1, info), row(2, right)]).run();
  expect(result.plan).toBeNull();
  expect(issueCodes(result)).toContain(expected);
});

test('keeps different names sharing a source contact separate', async () => {
  const result = await fixture([row(1, { partnerEmail: verifiedContact }),
    row(2, { nameContact: 'Ирина Петрова - директор', partnerEmail: verifiedContact })]).run();
  expect(result.plan.partners).toHaveLength(2);
  expect(result.summary.issues).toContainEqual(expect.objectContaining({ code: 'HOMES_PARTNERS.SHARED_CONTACT_SEPARATE_NAMES', severity: 'warning' }));
});

test('uses only the approved name classification and scoped incomplete grouping', async () => {
  const result = await fixture([row(1, { nameContact: 'Анна - директор', partnerEmail: verifiedContact }),
    row(2, { nameContact: 'Анна - директор', partnerEmail: verifiedContact }), row(3, { nameContact: 'Ирина Ким - директор' }),
  ], { decisions: { identityGroups: [{ members: [ref(2), ref(1)] }], nameClassifications: [{ ...ref(3), secondComponent: 'lastName' }] } }).run();
  expect(result.summary.source.blockingErrors).toEqual([]);
  expect(result.summary.classifiedNames).toBe(1);
  expect(result.summary.proposals[0]).toMatchObject({ decision: 'reviewed', homeLinks: [{ legacyOid: oid(1) }, { legacyOid: oid(2) }] });
  expect(result.plan.partners[0].newPartner).toMatchObject({ firstName: 'Анна', lastName: null, patronymic: null });
  expect(result.plan.partners[1].newPartner).toMatchObject({ firstName: 'Ирина', lastName: 'Ким', patronymic: null });
});

test('keeps independently approved groups distinct even when the source names and contacts agree', async () => {
  const result = await fixture([1, 2, 3, 4].map(number => row(number, { partnerEmail: verifiedContact })), {
    decisions: { identityGroups: [{ members: [ref(1), ref(2)] }, { members: [ref(3), ref(4)] }] },
  }).run();
  expect(result.plan.partners).toHaveLength(2);
  expect(issueCodes(result)).toContain('HOMES_PARTNERS.REVIEWED_IDENTITIES_KEPT_SEPARATE');
});

test('supports an explicit distinct pair without relaxing the general matching rule', async () => {
  const rows = [row(1), row(2)];
  const approved = await fixture(rows, { decisions: { distinct: [{ member: ref(1), from: ref(2) }] } }).run();
  expect(approved.plan.partners).toHaveLength(2);
  const unapproved = await fixture(rows).run();
  expect(unapproved.plan).toBeNull();
});

test('keeps a source slot distinct from an explicitly reviewed catalogue partner only while that target matches', async () => {
  const rows = [row(1, { partnerEmail: verifiedContact })];
  const catalogue = { partners: [existing(165)], contacts: [contact(165, verifiedContact)] };
  const decisions = { distinct: [{ member: ref(1), from: { existingPartnerId: 165 } }] };
  const approved = await fixture(rows, { ...catalogue, decisions }).run();
  expect(approved.plan.partners).toEqual([expect.objectContaining({ existingPartnerId: null,
    homeLinks: [{ legacyOid: oid(1), slots: [1] }] })]);
  expect((await fixture(rows, catalogue).run()).plan.partners[0].existingPartnerId).toBe(165);
  const missing = await fixture(rows, { decisions }).run();
  expect(missing.plan).toBeNull();
  expect(issueCodes(missing)).toContain('HOMES_PARTNERS.DISTINCT_DECISION_STALE');
});

test('rejects uncorroborated transitive links and conflicting patronymics', async () => {
  const result = await fixture([row(1, { partnerEmail: 'a@example.test' }),
    row(2, { partnerEmail: 'a@example.test; b@example.test' }), row(3, { partnerEmail: 'b@example.test' })]).run();
  expect(result.plan).toBeNull();
  expect(issueCodes(result)).toContain('HOMES_PARTNERS.INCOMPATIBLE_TRANSITIVE_LINK');
  const conflict = await fixture([row(1, { nameContact: 'Анна Петровна Иванова - директор', partnerEmail: verifiedContact }),
    row(2, { nameContact: 'Анна Ивановна Иванова - директор', partnerEmail: verifiedContact })]).run();
  expect(conflict.plan).toBeNull();
  expect(issueCodes(conflict)).toContain('HOMES_PARTNERS.IDENTITY_REVIEW_REQUIRED');
});

test('preserves a reused partner and adds only missing normalized contact types', async () => {
  const result = await fixture([row(1, { partnerEmail: verifiedContact, partnerPhoneNumber: '+7 (900) 123-45-67' })], {
    partners: [existing(42)], contacts: [contact(42, 'FIXTURE@EXAMPLE.TEST')],
  }).run();
  expect(result.plan.partners).toEqual([{
    key: 'partner:42', existingPartnerId: 42, newPartner: null, homeLinks: [{ legacyOid: oid(1), slots: [1] }],
    contactsToAdd: [{ type: 'phoneNumber', content: '+79001234567', isRestricted: false }],
  }]);
  expect(result.summary.issues).toContainEqual(expect.objectContaining({ code: 'HOMES_PARTNERS.EXISTING_FIELDS_RETAINED',
    fields: ['position', 'affiliation', 'dateOfStart'] }));
});

test('checks restricted partners, secondary restricted contacts and multiple contact owners', async () => {
  const rows = [row(1, { partnerEmail: verifiedContact, partnerWebsite: 'example.org' })];
  const reused = [contact(42, verifiedContact)];
  const restrictedOwner = await fixture(rows, { partners: [existing(42, { isRestricted: true })], contacts: reused }).run();
  expect(restrictedOwner.plan).toBeNull();
  expect(issueCodes(restrictedOwner)).toContain('HOMES_PARTNERS.RESTRICTED_PARTNER');
  const restrictedContact = await fixture(rows, { partners: [existing(42)], contacts: [...reused,
    contact(42, 'example.org', { id: 91, type: 'website', isRestricted: true })] }).run();
  expect(restrictedContact.plan).toBeNull();
  expect(issueCodes(restrictedContact)).toContain('HOMES_PARTNERS.RESTRICTED_CONTACT');
  const two = await fixture(rows, { partners: [existing(42), existing(43)],
    contacts: [...reused, contact(43, verifiedContact)] }).run();
  expect(two.plan).toBeNull();
  expect(issueCodes(two)).toContain('HOMES_PARTNERS.MULTIPLE_EXISTING_PARTNERS');
  const other = await fixture(rows, { partners: [existing(42), existing(43, { firstName: 'Ирина' })],
    contacts: [...reused, contact(43, verifiedContact)] }).run();
  expect(other.plan).toBeNull();
  expect(issueCodes(other)).toContain('HOMES_PARTNERS.COMPETING_CONTACT_OWNER');
});

test('collapses duplicate slots into one home link with stable slot precedence', async () => {
  const result = await fixture([row(1, { partnerEmail: verifiedContact, nameContact2: 'Анна Иванова - координатор',
    partnerEmail2: verifiedContact })]).run();
  expect(result.plan.partners[0]).toMatchObject({ homeLinks: [{ legacyOid: oid(1), slots: [1, 2] }], newPartner: { position: 'директор' } });
  expect(issueCodes(result)).toContain('HOMES_PARTNERS.DUPLICATE_HOME_SLOTS');
});

test('requires source-bound decisions and refuses stale or incompatible approvals', async () => {
  const rows = [row(1), row(2, { nameContact: 'Ирина Петрова - директор' })];
  const wrong = fixture(rows, { decisions: { sourceSha256: '1'.repeat(64) } });
  expect(issueCodes(await wrong.run())).toContain('HOMES_PARTNERS.RESOLUTION_SOURCE_MISMATCH');
  expect(wrong.referenceModels.Partner.findAll).not.toHaveBeenCalled();
  const stale = await fixture(rows, { decisions: { nameClassifications: [{ ...ref(1), secondComponent: 'lastName' }] } }).run();
  expect(issueCodes(stale)).toContain('HOMES_PARTNERS.NAME_CLASSIFICATION_STALE');
  const conflict = await fixture(rows, { decisions: { identityGroups: [{ members: [ref(1), ref(2)] }] } }).run();
  expect(issueCodes(conflict)).toContain('HOMES_PARTNERS.REVIEWED_NAME_CONFLICT');
  expect(conflict.plan).toBeNull();
  const missing = await fixture(rows, { decisions: { identityGroups: [{ members: [ref(1)], existingPartnerId: 41 }] } }).run();
  expect(issueCodes(missing)).toContain('HOMES_PARTNERS.RESOLUTION_TARGET_MISSING');
});

test('allows an explicitly approved existing target only when the live candidate is compatible and active', async () => {
  const decisions = { identityGroups: [{ members: [ref(1)], existingPartnerId: 42 }] };
  const rows = [row(1, { nameContact: 'Анна - директор' })];
  const approved = await fixture(rows, { decisions, partners: [existing(42)] }).run();
  expect(approved.plan.partners[0].existingPartnerId).toBe(42);
  const locked = await fixture(rows, { decisions, partners: [existing(42, { isRestricted: true })] }).run();
  expect(locked.plan).toBeNull();
  expect(issueCodes(locked)).toContain('HOMES_PARTNERS.RESTRICTED_PARTNER');
});

test('scopes v2 owner approvals to an extended automatic group and explicitly separated pairs', async () => {
  const rows = [row(1, { partnerEmail: verifiedContact }), row(2, { partnerEmail: verifiedContact }),
    row(3, { partnerEmail: 'different@example.test' }), row(4)];
  const decisions = { version: 2, provenance: 'project-owner-approved', previousResolutionSha256: 'a'.repeat(64),
    ownerReviewSha256: 'b'.repeat(64), identityGroups: [{ members: [ref(1), ref(2), ref(3)] }],
    distinct: [1, 2, 3].map(number => ({ member: ref(number), from: ref(4) })) };
  const result = await fixture(rows, { decisions }).run();
  expect(result.summary.blocked).toBe(false);
  expect(result.plan.partners.map(partner => partner.homeLinks.map(link => link.legacyOid))).toEqual([[oid(1), oid(2), oid(3)], [oid(4)]]);
  expect(result.plan.partners[0].contactsToAdd.map(contact => contact.content)).toEqual(['different@example.test', verifiedContact]);

  const incomplete = await fixture(rows, { decisions: { ...decisions, distinct: decisions.distinct.slice(1) } }).run();
  expect(incomplete.plan).toBeNull();
  expect(incomplete.summary.issues).toContainEqual(expect.objectContaining({ code: 'HOMES_PARTNERS.NAME_WITHOUT_CONTACT',
    members: [expect.objectContaining(ref(1)), expect.objectContaining(ref(4))] }));

  const contradiction = await fixture(rows, { decisions: {
    ...decisions, distinct: [...decisions.distinct, { member: ref(2), from: ref(3) }],
  } }).run();
  expect(contradiction.plan).toBeNull();
  expect(issueCodes(contradiction)).toContain('HOMES_PARTNERS.OVERLAPPING_RESOLUTIONS');
});

test('rejects version 2 without the two reviewed artifact digests and owner provenance', async () => {
  const result = await fixture([row(1)], { decisions: { version: 2 } }).run();
  expect(result.plan).toBeNull();
  expect(issueCodes(result)).toContain('HOMES_PARTNERS.INVALID_RESOLUTION_INPUT');
});
