import { createHash } from 'node:crypto';
import sequelize from '../../database.js';
import { Home, HomeCoordination, Partner, PartnerContact } from '../../models/index.js';
import { resolveHomePartners } from '../../import/resolve-home-partners.js';

const address = 'fixture@example.test';
const oid = number => number.toString(16).padStart(24, '0');
const ref = number => ({ legacyOid: oid(number), slot: 1 });
const source = (number, overrides = {}) => ({
  _id: { $oid: oid(number) }, homeName: `SYNTHETIC_PARTNER_${number}`, officialName: 'Fixture home',
  noAddress: false, specialHome: false, acceptableForSchool: true, isActive: true,
  dateLastUpdate: { $date: '2020-02-01T00:00:00Z' }, region: 'Region', district: 'District', locality: 'Locality',
  postalCode: '010203', postalName: 'Fixture home', nameContact: 'Анна Иванова - директор', partnerEmail: address, ...overrides,
});

async function insertPartner(overrides = {}, email = address, isRestricted = false) {
  const partner = await Partner.create({ firstName: 'Анна', lastName: 'Иванова', patronymic: null,
    position: 'сохраненная должность', affiliation: 3, dateOfStart: '2005-02-01T00:00:00Z', ...overrides });
  await PartnerContact.create({ partnerId: partner.id, type: 'email', content: email, isRestricted });
  return partner;
}

async function resolveInReadOnlySnapshot(rows, decisions) {
  const bytes = Buffer.from(JSON.stringify(rows));
  const resolutionBytes = decisions && JSON.stringify({ version: 1, sourceSha256: createHash('sha256').update(bytes).digest('hex'),
    provenance: 'Synthetic fixture approval', identityGroups: [], nameClassifications: [], ...decisions });
  return sequelize.transaction(async transaction => {
    await sequelize.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY', { transaction });
    const [[snapshot]] = await sequelize.query(`SELECT current_setting('transaction_read_only') AS "readOnly",
      current_setting('transaction_isolation') AS isolation`, { transaction });
    expect(snapshot).toEqual({ readOnly: 'on', isolation: 'repeatable read' });
    const before = await Promise.all([Partner, PartnerContact, Home, HomeCoordination].map(model => model.count({ transaction })));
    const result = await resolveHomePartners(bytes, { transaction, resolutionBytes });
    expect(await Promise.all([Partner, PartnerContact, Home, HomeCoordination].map(model => model.count({ transaction })))).toEqual(before);
    return result;
  });
}

test('reads normalized identity evidence and plans one existing partner with two home links', async () => {
  const partner = await insertPartner({ firstName: ' АННА ' }, 'FIXTURE@example.test');
  const result = await resolveInReadOnlySnapshot([source(1, { partnerWhatsApp: '+79001234567' }), source(2)]);
  expect(result.summary.blocked).toBe(false);
  expect(result.plan.partners).toEqual([{
    key: `partner:${partner.id}`, existingPartnerId: partner.id, newPartner: null,
    homeLinks: [{ legacyOid: oid(1), slots: [1] }, { legacyOid: oid(2), slots: [1] }],
    contactsToAdd: [{ type: 'whatsApp', content: '+79001234567', isRestricted: false }],
  }]);
  expect((await partner.reload()).position).toBe('сохраненная должность');
  expect((await partner.reload()).dateOfStart.toISOString()).toBe('2005-02-01T00:00:00.000Z');
  expect(await PartnerContact.count({ where: { partnerId: partner.id } })).toBe(1);
});

test('checks live competing owners, including restricted contacts and partners', async () => {
  const active = await insertPartner();
  const competing = await insertPartner({ firstName: 'Ирина', isRestricted: true }, address, true);
  const result = await resolveInReadOnlySnapshot([source(1)]);
  expect(result.plan).toBeNull();
  expect(result.summary.issues).toContainEqual(expect.objectContaining({ code: 'HOMES_PARTNERS.RESTRICTED_PARTNER', existingPartnerIds: [competing.id] }));
  expect(result.summary.proposals).toContainEqual(expect.objectContaining({ existingPartnerId: active.id, needsReview: true }));
  expect(JSON.stringify(result.summary)).not.toContain(address);
});

test('applies checksum-bound approvals and revalidates explicit existing IDs in the same snapshot', async () => {
  const target = await insertPartner({ firstName: 'Ирина', lastName: null }, 'existing@example.test');
  const result = await resolveInReadOnlySnapshot([
    source(1, { nameContact: 'Анна - директор' }), source(2, { nameContact: 'Анна - директор' }),
    source(3, { nameContact: 'Ирина - директор', partnerEmail: null }),
    source(4, { nameContact: 'Мария Ким - директор', partnerEmail: null }),
  ], { identityGroups: [{ members: [ref(1), ref(2)] }, { members: [ref(3)], existingPartnerId: target.id }],
    nameClassifications: [{ ...ref(4), secondComponent: 'lastName' }] });
  expect(result.summary.blocked).toBe(false);
  expect(result.summary.classifiedNames).toBe(1);
  expect(result.plan.partners).toEqual(expect.arrayContaining([
    expect.objectContaining({ newPartner: expect.objectContaining({ firstName: 'Анна', lastName: null, patronymic: null }),
      homeLinks: [{ legacyOid: oid(1), slots: [1] }, { legacyOid: oid(2), slots: [1] }] }),
    expect.objectContaining({ existingPartnerId: target.id, newPartner: null }),
    expect.objectContaining({ newPartner: expect.objectContaining({ firstName: 'Мария', lastName: 'Ким', patronymic: null }) }),
  ]));
});

test('v2 source separations do not clear a conflict with a live owner', async () => {
  const competing = await insertPartner({ firstName: 'Ирина', isRestricted: true });
  const result = await resolveInReadOnlySnapshot([source(1), source(2, { partnerEmail: 'different@example.test' })], {
    version: 2, provenance: 'project-owner-approved', previousResolutionSha256: 'a'.repeat(64), ownerReviewSha256: 'b'.repeat(64),
    distinct: [{ member: ref(1), from: ref(2) }],
  });
  expect(result.plan).toBeNull();
  expect(result.summary.issues).toEqual([expect.objectContaining({ code: 'HOMES_PARTNERS.RESTRICTED_PARTNER',
    existingPartnerIds: [competing.id], members: [expect.objectContaining(ref(1))] })]);
});
