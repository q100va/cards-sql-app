import sequelize from '../../database.js';
import {
  AuditLog, Country, District, Home, HomeAddress, HomeContact, HomeCoordination, ImportReceipt, Locality, Partner, PartnerContact, Region,
} from '../../models/index.js';
import { resolveHomeGeography } from '../../import/resolve-home-geography.js';
import { parseHomesImportSource } from '../../../shared/dist/schemas/homes-import.schema.js';

const readonlyTables = [
  Country, Region, District, Locality, Home, HomeAddress, HomeContact, Partner, PartnerContact, HomeCoordination, AuditLog, ImportReceipt,
];

async function geographyFixtures() {
  await sequelize.transaction(async transaction => {
    const options = { transaction, skipAudit: true };
    await Country.create({ id: 143, name: 'Россия' }, options);
    const north = await Region.create({ name: 'Северный край', shortName: 'Северный край', countryId: 143 }, options);
    const south = await Region.create({ name: 'Южный край', shortName: 'Южный край', countryId: 143 }, options);
    const northDistrict = await District.create({
      name: 'Лесной район', shortName: 'Лесной р-н', postName: 'Лесной район', shortPostName: 'Лесной р-н', regionId: north.id,
    }, options);
    const southDistrict = await District.create({
      name: 'Лесной район', shortName: 'Южный лесной р-н', postName: 'Южный край', shortPostName: 'Южный край', regionId: south.id,
    }, options);
    await Locality.create({
      name: 'Ёлки 2 (Северные) село', shortName: 'с. Елки 2 (Северные)', districtId: northDistrict.id,
    }, options);
    await Locality.create({
      name: 'Ёлки 2 (Северные) село', shortName: 'Южный край', districtId: southDistrict.id,
    }, options);
    await Locality.create({
      name: 'Речное село', shortName: 'с. Речное', districtId: southDistrict.id, isRestricted: true,
    }, options);
  });
}

function source(row, overrides = {}) {
  return {
    _id: { $oid: row.toString(16).padStart(24, '0') },
    homeName: 'SYNTHETIC_' + row,
    officialName: 'Synthetic Home',
    noAddress: false,
    specialHome: false,
    acceptableForSchool: false,
    isActive: true,
    dateLastUpdate: { $date: '2025-03-13T00:00:00Z' },
    countryId: 143,
    region: 'СЕВЕРНЫЙ  край ',
    district: 'Лесной район',
    locality: 'Елки 2 (Северные) село',
    postalCode: '012345',
    postalAddressPart: null,
    postalName: 'Synthetic Home',
    ...overrides,
  };
}

async function rowCounts(transaction) {
  const counts = [];
  for (const model of readonlyTables) counts.push(await model.count({ transaction }));
  return counts;
}

async function readOnlyGeography(drafts) {
  return sequelize.transaction(async transaction => {
    await sequelize.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY', { transaction });
    const [[state]] = await sequelize.query("SELECT current_setting('transaction_read_only') AS mode", { transaction });
    expect(state.mode).toBe('on');
    const before = await rowCounts(transaction);
    const result = await resolveHomeGeography(drafts, transaction);
    expect(await rowCounts(transaction)).toEqual(before);
    expect(before.slice(4)).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
    return result;
  });
}

test('reads and formats 533 synthetic drafts in five queries despite a partner source blocker', async () => {
  await geographyFixtures();
  const rows = Array.from({ length: 533 }, (_, index) => source(index + 1, index % 2 === 0
    ? { nameContact: 'Анна Ким - директор' } : { region: 'Южный край' }));
  const parsed = parseHomesImportSource(JSON.stringify(rows));
  expect(parsed.summary.blockingErrors[0]).toMatchObject({ code: 'HOMES_IMPORT.AMBIGUOUS_PARTNER_NAME' });
  expect(parsed.mappedHomes).toBeNull();
  const result = await readOnlyGeography(parsed.diagnostics.geographicDrafts);
  expect(result.queryCount).toBe(5);
  expect(result.issues).toEqual([]);
  expect(result.resolved).toHaveLength(533);
  expect(result.postalColumnLimit).toBe(255);
  const expected = '012345, Северный край, Лесной р-н, с. Елки 2 (Северные), Synthetic Home';
  expect(result.maxFormattedLength).toBe(expected.length);
  expect(result.resolved[0]).toMatchObject({
    legacyOid: rows[0]._id.$oid,
    address: { postalCode: '012345', postalAddressPart: null, fullPostalAddress: expected },
  });
  expect(result.resolved[1].address.fullPostalAddress).toBe('012345, Южный край, Synthetic Home');
  expect(result.resolved[0].address.districtId).not.toBe(result.resolved[1].address.districtId);
});

test('reports wrong-parent, missing and restricted locality matches and overflow from actual PostgreSQL reads', async () => {
  await geographyFixtures();
  const parsed = parseHomesImportSource(JSON.stringify([
    source(1, { locality: 'Речное село' }),
    source(2, { region: 'Южный край', locality: 'Речное село' }),
    source(3, { locality: 'Несуществующее село' }),
    source(4, { postalName: 'А'.repeat(230) }),
    source(5),
  ]));
  const result = await readOnlyGeography(parsed.diagnostics.geographicDrafts);
  expect(result.queryCount).toBe(6);
  expect(result.resolved.map(home => home.row)).toEqual([5]);
  expect(result.unresolved).toHaveLength(4);
  expect(result.issues.map(({ row, code }) => [row, code])).toEqual([
    [2, 'HOMES_GEOGRAPHY.RESTRICTED_LOCALITY'],
    [1, 'HOMES_GEOGRAPHY.WRONG_PARENT_LOCALITY'],
    [3, 'HOMES_GEOGRAPHY.MISSING_LOCALITY'],
    [4, 'HOMES_GEOGRAPHY.POSTAL_ADDRESS_OVERFLOW'],
  ]);
  expect(result.issues[1].candidates[0]).toMatchObject({ name: 'Речное село', isRestricted: true });
  expect(result.issues[3]).toMatchObject({ length: 287, limit: 255 });
});
