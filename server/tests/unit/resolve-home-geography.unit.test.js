import { jest } from '@jest/globals';
import { Op } from 'sequelize';

const transaction = { name: 'read-only fixture' };
const references = {};

function matches(row, where) {
  if (where[Op.or]) return where[Op.or].some(condition => matches(row, condition));
  return Object.entries(where).every(([field, value]) => {
    if (value?.[Op.in]) return value[Op.in].includes(row[field]);
    if (value?.[Op.notIn]) return row[field] !== null && !value[Op.notIn].includes(row[field]);
    return row[field] === value;
  });
}

function referenceModel(key) {
  return {
    findAll: jest.fn(async ({ where }) => references[key].filter(row => matches(row, where))),
    findOne: jest.fn(() => { throw new Error('Formatter issued a per-address lookup'); }),
  };
}

const Country = referenceModel('countries');
const Region = referenceModel('regions');
const District = referenceModel('districts');
const Locality = referenceModel('localities');
const columnQuery = jest.fn(async () => [{ limit: 255 }]);
const HomeAddress = {
  getTableName: () => 'home-addresses',
  getAttributes: () => ({ fullPostalAddress: { type: { options: {} } } }),
  sequelize: {
    query: columnQuery,
    getQueryInterface: () => ({ queryGenerator: { quoteTable: name => '"' + name + '"' } }),
  },
};

jest.unstable_mockModule('../../models/index.js', () => ({
  Country, Region, District, Locality, HomeAddress,
}));
const { resolveHomeGeography } = await import('../../import/resolve-home-geography.js');

beforeEach(() => {
  references.countries = [{ id: 143, name: 'РОССИЯ', isRestricted: false }];
  references.regions = [
    { id: 11, name: 'Северный край', shortName: 'Северный край', countryId: 143, isRestricted: false },
    { id: 12, name: 'Южный край', shortName: 'Южный край', countryId: 143, isRestricted: false },
  ];
  references.districts = [
    { id: 21, name: 'Лесной район', shortPostName: 'Лесной р-н', regionId: 11, isRestricted: false },
    { id: 22, name: 'Лесной район', shortPostName: 'Южный край', regionId: 12, isRestricted: false },
    { id: 23, name: 'Речной район', shortPostName: 'Речной р-н', regionId: 11, isRestricted: false },
  ];
  references.localities = [
    { id: 31, name: 'Ёлки 2 (Северные) село', shortName: 'с. Елки 2 (Северные)', districtId: 21, isRestricted: false },
    { id: 32, name: 'Ёлки 2 (Северные) село', shortName: 'Южный край', districtId: 22, isRestricted: false },
    { id: 33, name: 'Елки 2 (Северные) деревня', shortName: 'д. Елки 2 (Северные)', districtId: 21, isRestricted: false },
    { id: 34, name: 'Елки 1 (Северные) село', shortName: 'с. Елки 1 (Северные)', districtId: 21, isRestricted: false },
    { id: 35, name: 'Елки 2 (Южные) село', shortName: 'с. Елки 2 (Южные)', districtId: 21, isRestricted: false },
    { id: 36, name: 'Ёлки 2 (Северные) село', shortName: 'с. Елки', districtId: 23, isRestricted: false },
  ];
  columnQuery.mockResolvedValue([{ limit: 255 }]);
});

function draft(row = 1, address = {}) {
  return {
    row, homeName: 'SYNTHETIC_' + row, legacyOid: row.toString(16).padStart(24, '0'),
    address: {
      countryId: 143, region: 'Северный край', district: 'Лесной район', locality: 'Елки 2 (Северные) село',
      postalCode: '012345', postalAddressPart: null, postalName: 'Synthetic Home',
      ...address,
    },
  };
}

test('resolves the complete path with batched reads and the existing formatter', async () => {
  const drafts = [
    draft(1, { region: '  СЕВЕРНЫЙ  край  ', district: 'ЛЕСНОИ\u0306\u00a0 РАЙОН', postalAddressPart: 'Main Street 1' }),
    draft(2, { region: 'Южный край' }),
    draft(3, { district: 'Речной район' }),
  ];
  const result = await resolveHomeGeography(drafts, transaction);
  expect(result.issues).toEqual([]);
  expect(result.unresolved).toEqual([]);
  expect(result.queryCount).toBe(5);
  expect(result.postalColumnLimit).toBe(255);
  expect(result.resolved.map(row => ({
    legacyOid: row.legacyOid, ids: [row.address.countryId, row.address.regionId, row.address.districtId, row.address.localityId],
    postalCode: row.address.postalCode, street: row.address.postalAddressPart, rendered: row.address.fullPostalAddress,
  }))).toEqual([
    {
      legacyOid: drafts[0].legacyOid, ids: [143, 11, 21, 31], postalCode: '012345', street: 'Main Street 1',
      rendered: '012345, Северный край, Лесной р-н, с. Елки 2 (Северные), Main Street 1, Synthetic Home',
    },
    {
      legacyOid: drafts[1].legacyOid, ids: [143, 12, 22, 32], postalCode: '012345', street: null,
      rendered: '012345, Южный край, Synthetic Home',
    },
    {
      legacyOid: drafts[2].legacyOid, ids: [143, 11, 23, 36], postalCode: '012345', street: null,
      rendered: '012345, Северный край, Речной р-н, с. Елки, Synthetic Home',
    },
  ]);
  expect(result.resolved[0].address).toMatchObject({ isRestricted: false, isRecoverable: true });
  for (const model of [Country, Region, District, Locality]) {
    expect(model.findAll).toHaveBeenCalledTimes(1);
    expect(model.findAll).toHaveBeenCalledWith(expect.objectContaining({ transaction, raw: true }));
    expect(model.findOne).not.toHaveBeenCalled();
  }
  expect(Locality.findAll.mock.calls[0][0].where).toEqual({ districtId: { [Op.in]: [21, 22, 23] } });
  expect(columnQuery).toHaveBeenCalledWith(expect.stringContaining('pg_catalog.pg_attribute'), expect.objectContaining({
    transaction, bind: { tableName: '"home-addresses"' },
  }));
});

test('matches locality types, numbers and parentheses without removing their distinctions', async () => {
  const result = await resolveHomeGeography([
    draft(1),
    draft(2, { locality: 'Елки 2 (Северные) деревня' }),
    draft(3, { locality: 'Елки 1 (Северные) село' }),
    draft(4, { locality: 'Елки 2 (Южные) село' }),
    draft(5, { locality: 'Елки 2 Северные село' }),
  ], transaction);
  expect(result.resolved.map(row => row.address.localityId)).toEqual([31, 33, 34, 35]);
  expect(result.issues).toEqual([expect.objectContaining({
    homeName: 'SYNTHETIC_5', field: 'locality', code: 'HOMES_GEOGRAPHY.MISSING_LOCALITY',
    sourceGeography: { countryId: 143, region: 'Северный край', district: 'Лесной район', locality: 'Елки 2 Северные село' },
  })]);
});

test('scopes and renders same-named paths separately for Russia and Belarus', async () => {
  references.countries.push({ id: 19, name: 'Республика Беларусь', isRestricted: false });
  references.regions.push({ ...references.regions[0], id: 50, countryId: 19, shortName: 'Белорусская обл.' });
  references.districts.push({ ...references.districts[0], id: 51, regionId: 50, shortPostName: 'Белорусский р-н' });
  references.localities.push({ ...references.localities[0], id: 52, districtId: 51, shortName: 'Белорусское село' });
  const result = await resolveHomeGeography([draft(1), draft(2, { countryId: 19 }), draft(3, { countryId: 19, region: 'Южный край' })],
    transaction);
  expect(result.resolved.map(({ address }) => [address.countryId, address.regionId, address.districtId, address.localityId]))
    .toEqual([[143, 11, 21, 31], [19, 50, 51, 52]]);
  expect(result.resolved[1].address.fullPostalAddress)
    .toBe('012345, Белорусская обл., Белорусский р-н, Белорусское село, Synthetic Home');
  expect(result.issues).toEqual([expect.objectContaining({
    row: 3, code: 'HOMES_GEOGRAPHY.WRONG_PARENT_REGION',
    expectedHierarchy: { countryId: 19, regionId: null, districtId: null, localityId: null },
  })]);
  expect(Country.findAll).toHaveBeenCalledTimes(1);
  expect(Country.findAll).toHaveBeenCalledWith(expect.objectContaining({ where: { id: { [Op.in]: [143, 19] } } }));
});

test('blocks restricted Belarus and unsupported country IDs without falling back to Russia', async () => {
  references.countries.push({ id: 19, name: 'Беларусь', isRestricted: true });
  const result = await resolveHomeGeography([draft(1, { countryId: 19 }), draft(2, { countryId: 20 })], transaction);
  expect(result.resolved).toEqual([]);
  expect(result.issues.map(({ code, expectedHierarchy }) => [code, expectedHierarchy.countryId])).toEqual([
    ['HOMES_GEOGRAPHY.RESTRICTED_COUNTRY', 19], ['HOMES_GEOGRAPHY.INVALID_COUNTRY', 20],
  ]);
  expect(Region.findAll).not.toHaveBeenCalled();
});

test.each([
  [[], 'MISSING_COUNTRY'],
  [[{ id: 143, name: 'Российская Федерация', isRestricted: true }], 'RESTRICTED_COUNTRY'],
  [[{ id: 143, name: 'Synthetic Country', isRestricted: false }], 'INVALID_COUNTRY'],
])('reports unusable country data and skips dependent checks for %p', async (countries, suffix) => {
  references.countries = countries;
  const result = await resolveHomeGeography([draft()], transaction);
  expect(result.resolved).toEqual([]);
  expect(result.unresolved[0].checks).toEqual({
    countryId: 'unresolved', region: 'skipped', district: 'skipped', locality: 'skipped', fullPostalAddress: 'skipped',
  });
  expect(result.issues[0].code).toBe('HOMES_GEOGRAPHY.' + suffix);
  expect(result.queryCount).toBe(1);
  expect(Region.findAll).not.toHaveBeenCalled();
});

test('blocks active е/ё collisions and reports an eligible match alongside a restricted duplicate', async () => {
  const collision = { ...references.localities[0], id: 41, name: 'Елки 2 (Северные) село' };
  references.localities.push(collision);
  const ambiguous = await resolveHomeGeography([draft()], transaction);
  expect(ambiguous.issues).toEqual([expect.objectContaining({
    code: 'HOMES_GEOGRAPHY.AMBIGUOUS_LOCALITY', normalizationCollision: true,
    candidates: [
      { id: 31, name: 'Ёлки 2 (Северные) село', parentId: 21, isRestricted: false },
      { id: 41, name: 'Елки 2 (Северные) село', parentId: 21, isRestricted: false },
    ],
  })]);
  collision.isRestricted = true;
  const resolved = await resolveHomeGeography([draft()], transaction);
  expect(resolved.resolved[0].address.localityId).toBe(31);
  expect(resolved.issues).toEqual([expect.objectContaining({
    code: 'HOMES_GEOGRAPHY.NORMALIZED_NAME_COLLISION', severity: 'warning', normalizationCollision: true,
  })]);
});

test('diagnoses missing and ambiguous district/region names and restricted references independently', async () => {
  references.regions.push({ ...references.regions[0], id: 14, name: ' северный край ' });
  references.districts.push(
    { ...references.districts[1], id: 26, name: 'ЛЕСНОЙ РАЙОН' },
    { ...references.districts[1], id: 27, name: 'Закрытый район', isRestricted: true },
  );
  const result = await resolveHomeGeography([
    draft(1), draft(2, { region: 'Южный край' }), draft(3, { region: 'Южный край', district: 'Закрытый район' }),
    draft(4, { region: 'Несуществующий край' }), draft(5, { region: 'Южный край', district: 'Несуществующий район' }),
  ], transaction);
  expect(result.issues.map(({ row, code }) => [row, code])).toEqual([
    [1, 'HOMES_GEOGRAPHY.AMBIGUOUS_REGION'],
    [4, 'HOMES_GEOGRAPHY.MISSING_REGION'],
    [2, 'HOMES_GEOGRAPHY.AMBIGUOUS_DISTRICT'],
    [3, 'HOMES_GEOGRAPHY.RESTRICTED_DISTRICT'],
    [5, 'HOMES_GEOGRAPHY.MISSING_DISTRICT'],
  ]);
  expect(Locality.findAll).not.toHaveBeenCalled();
});

test('distinguishes missing names from names under the wrong country, region or district', async () => {
  references.regions.push({ ...references.regions[0], id: 15, name: 'Другой край', countryId: 9 });
  references.districts.push({ ...references.districts[0], id: 28, name: 'Дальний район', regionId: 12 });
  references.localities.push({ ...references.localities[0], id: 38, name: 'Чужое село', districtId: 22 });
  references.localities[2].isRestricted = true;
  const result = await resolveHomeGeography([
    draft(1, { region: 'другой край' }), draft(2, { district: 'Дальний район' }), draft(3, { locality: 'Чужое село' }),
    draft(4, { locality: 'Елки 2 (Северные) деревня' }), draft(5),
  ], transaction);
  expect(result.queryCount).toBe(8);
  expect(result.resolved.map(row => row.row)).toEqual([5]);
  expect(result.issues.map(({ row, code, candidates }) => [row, code, candidates[0].parentId])).toEqual([
    [1, 'HOMES_GEOGRAPHY.WRONG_PARENT_REGION', 9],
    [2, 'HOMES_GEOGRAPHY.WRONG_PARENT_DISTRICT', 12],
    [4, 'HOMES_GEOGRAPHY.RESTRICTED_LOCALITY', 21],
    [3, 'HOMES_GEOGRAPHY.WRONG_PARENT_LOCALITY', 22],
  ]);
  expect(result.unresolved.find(row => row.row === 2).checks.locality).toBe('skipped');
});

test('reports formatting and column overflow per draft while keeping independently formatted results', async () => {
  columnQuery.mockResolvedValue([{ limit: 120 }]);
  references.localities[2].shortName = null;
  const result = await resolveHomeGeography([
    draft(1, { postalName: 'Э'.repeat(120) }), draft(2, { locality: 'Елки 2 (Северные) деревня' }), draft(3),
  ], transaction);
  expect(result.issues).toEqual([
    expect.objectContaining({ code: 'HOMES_GEOGRAPHY.POSTAL_ADDRESS_OVERFLOW', field: 'fullPostalAddress', limit: 120 }),
    expect.objectContaining({ code: 'HOMES_GEOGRAPHY.POSTAL_FORMAT_FAILED', field: 'fullPostalAddress' }),
  ]);
  expect(result.maxFormattedLength).toBe(result.issues[0].length);
  expect(result.maxFormattedLength).toBeGreaterThan(120);
  expect(result.resolved.map(row => row.row)).toEqual([3]);
  expect(JSON.stringify(result.issues)).not.toContain('Э'.repeat(120));
});

test('fails closed when the destination column cannot be verified and requires an explicit transaction', async () => {
  columnQuery.mockResolvedValue([]);
  await expect(resolveHomeGeography([draft()])).rejects.toThrow('requires a transaction');
  const result = await resolveHomeGeography([draft()], transaction);
  expect(result.issues[0].code).toBe('HOMES_GEOGRAPHY.POSTAL_COLUMN_UNAVAILABLE');
  expect(result.resolved).toEqual([]);
});
