import { INSTITUTE_CATEGORY } from '../../../shared/dist/constants/volunteers.js';
import { defaultVolunteersImportLimits, preparedVolunteerSchema, volunteersImportPayloadSchema }
  from '../../../shared/dist/schemas/volunteers-import.schema.js';

const geography = { country: 'Fixture Country', region: 'Fixture Region', district: null, locality: 'Fixture Town' };
const school = { instituteName: 'Fixture Institute', category: INSTITUTE_CATEGORY.SCHOOL, isRestricted: false, isDeletable: true };
const historicalName = { firstName: 'Historical', patronymic: null, lastName: 'Fixture' };
const contact = (type, content, isRestricted = false) => ({ type, content, isRestricted });
const record = (sourceRow = 1, overrides = {}) => ({
  sourceRow, firstName: 'Fixture', patronymic: null, lastName: null, dateOfStart: '2020-01-01T08:00:00.123Z',
  comment: null, isRestricted: false, causeOfRestriction: null, dateOfRestriction: null, address: null,
  contacts: [contact('email', `fixture-${sourceRow}@example.test`)], outdatedNames: [], institutes: [],
  coordinators: ['fixture_coord'], publishers: [], ...overrides,
});
const restricted = { isRestricted: true, causeOfRestriction: 'Fixture reason' };

function expectIssue(result, path, message) {
  expect(result.success).toBe(false);
  expect(result.error.issues).toEqual(expect.arrayContaining([expect.objectContaining({ path, ...(message && { message }) })]));
}

test('keeps prepared values, optional geography and ordered history intact', () => {
  const input = record(7, {
    mergedSourceRows: [12, 7, 10], patronymic: 'Synthetic', lastName: 'Fixture', comment: 'Line 1\nLine 2',
    dateOfStart: '2020-01-01T08:00:00.123+03:00', ...restricted, dateOfRestrictionOnImport: true,
    address: { countryId: 42, ...geography },
    manualGeography: { ...geography, region: 'Unknown Fixture Region' },
    contacts: [contact('vKontakte', 'https://vk.ru/Photo%2FOne?size=Large#Caption', true), contact('email', 'fixture@example.test')],
    outdatedNames: [historicalName, { ...historicalName, firstName: 'Earlier' }],
    institutes: [{ ...school, category: INSTITUTE_CATEGORY.COLLEGE, isRestricted: true, isDeletable: false }, school],
    coordinators: ['Fixture_Coord', 'other_coord'], publishers: ['fixture_coord'],
  });
  const snapshot = structuredClone(input);
  expect(volunteersImportPayloadSchema.parse([input])).toEqual([snapshot]);
  expect(input).toEqual(snapshot);
});

test('accepts all stored Volunteer contact types and permits a phone in multiple channels', () => {
  const contacts = [
    contact('email', 'fixture@example.test'), contact('phoneNumber', '+12025550100'),
    contact('whatsApp', '+12025550100'), contact('telegramPhoneNumber', '+12025550100'),
    contact('telegramNickname', '@fixture_12'), contact('telegramId', '#123456789'),
    contact('vKontakte', 'fixture.page'), contact('instagram', 'fixture.page'),
    contact('facebook', 'fixture.page'), contact('website', 'https://example.test/Fixture'),
    contact('otherContact', 'Office line', true),
  ];
  expect(preparedVolunteerSchema.parse(record(1, { contacts })).contacts).toEqual(contacts);
  expect(preparedVolunteerSchema.parse(record(1, { contacts: [contacts.at(-1)] })).contacts).toEqual([contacts.at(-1)]);
});

test.each([
  ['2020-01-01', '2020-01-01T08:00:00.123Z'],
  ['2020-01-01T03:00:00.123-05:00', '2020-01-01T08:00:00.123Z'],
  ['2020-02-29', '2020-01-01T08:00:00.123Z'],
  ['2020-01-01', '2020-01-02T00:30:00+02:00'],
])('accepts an explicit restriction on or after the start (%s)', (dateOfRestriction, dateOfStart) => {
  const input = record(1, { ...restricted, dateOfStart, dateOfRestriction });
  expect(preparedVolunteerSchema.parse(input)).toEqual(input);
});

test.each([
  [{ isRestricted: true }, ['causeOfRestriction'], 'INCONSISTENT_RESTRICTION'],
  [{ ...restricted }, ['dateOfRestriction'], 'INCONSISTENT_RESTRICTION'],
  [{ causeOfRestriction: 'Fixture reason' }, ['causeOfRestriction'], 'INCONSISTENT_RESTRICTION'],
  [{ dateOfRestriction: '2021-01-01' }, ['dateOfRestriction'], 'INCONSISTENT_RESTRICTION'],
  [{ dateOfRestrictionOnImport: true }, ['dateOfRestrictionOnImport'], 'INCONSISTENT_RESTRICTION'],
  [{ ...restricted, dateOfRestriction: '2021-01-01', dateOfRestrictionOnImport: true }, ['dateOfRestrictionOnImport'], 'INCONSISTENT_RESTRICTION'],
  [{ isRestricted: true, dateOfRestrictionOnImport: true }, ['causeOfRestriction'], 'INCONSISTENT_RESTRICTION'],
  [{ ...restricted, dateOfRestriction: '2019-12-31' }, ['dateOfRestriction'], 'RESTRICTION_BEFORE_START'],
  [{ ...restricted, dateOfRestriction: '2020-01-01T09:00:00+02:00' }, ['dateOfRestriction'], 'RESTRICTION_BEFORE_START'],
])('rejects inconsistent restriction metadata and chronology (%p)', (overrides, path, code) => {
  expectIssue(preparedVolunteerSchema.safeParse(record(1, overrides)), path, `VOLUNTEERS_IMPORT.${code}`);
});

test.each([
  { sourceRow: 0 }, { sourceRow: 1.5 }, { sourceRow: '1' }, { mergedSourceRows: [] }, { mergedSourceRows: [1, -2] },
  { firstName: 'A'.repeat(51) }, { firstName: '\u0000Fixture' }, { lastName: 'A'.repeat(51) }, { patronymic: 42 },
  { comment: 'A'.repeat(501) }, { firstName: ' Fixture ' }, { comment: '' }, { isRestricted: 'false' },
  { dateOfStart: '2020-01-01' }, { dateOfStart: '2020-01-01T00:00:00' }, { dateOfStart: '2020-02-30T00:00:00Z' },
  { dateOfStart: '2020-01-01T00:00:00.0001Z' }, { ...restricted, dateOfRestriction: '2021-02-29' },
  { ...restricted, dateOfRestriction: '2021-01-01T00:00:00' }, { ...restricted, dateOfRestrictionOnImport: false },
  { ...restricted, causeOfRestriction: 'Bare', dateOfRestrictionOnImport: true },
  { ...restricted, causeOfRestriction: 'A'.repeat(501), dateOfRestrictionOnImport: true },
  { address: { countryId: 0, ...geography } }, { address: { countryId: 3 } }, { comment: undefined },
  { institutes: [{ ...school, instituteName: 'Tiny' }] }, { institutes: [{ ...school, instituteName: 'A'.repeat(151) }] },
  { institutes: [{ ...school, category: '1' }] }, { institutes: [{ ...school, category: 13 }] },
  { institutes: [{ ...school, isDeletable: 'true' }] }, { outdatedNames: [{ ...historicalName, firstName: '' }] },
  { contacts: [] }, { coordinators: [] }, { coordinators: ['a'] }, { publishers: ['A'.repeat(21)] },
])('validates prepared field types and domain constraints (%p)', overrides => {
  expect(preparedVolunteerSchema.safeParse(record(1, overrides)).success).toBe(false);
});

test.each([
  { _id: { $oid: 'a'.repeat(24) } }, { id: 5 }, { legacyIds: ['a'.repeat(24)] },
  { address: { countryId: null, ...geography, regionId: 5 } }, { manualGeography: { ...geography, countryId: null } },
  { contacts: [{ ...contact('website', 'https://example.test'), isDeletable: false }] },
  { institutes: [{ ...school, id: 4 }] }, { outdatedNames: [{ ...historicalName, id: 4 }] },
])('rejects unknown keys, including legacy MongoDB IDs (%p)', overrides => {
  const result = preparedVolunteerSchema.safeParse(record(1, overrides));
  expect(result.success).toBe(false);
  expect(result.error.issues).toEqual(expect.arrayContaining([expect.objectContaining({ code: 'unrecognized_keys' })]));
});

test.each([
  ['telegram', '@fixture_12'], ['phoneNumber', '555'], ['telegramNickname', 'fixture_12'],
  ['telegramId', '#123'], ['email', 'bad@'], ['email', "o'fixture@example.test"],
  ['website', 'https://localhost'], ['vKontakte', 'https://vk.com.example.test/fixture'], ['otherContact', 'x'.repeat(256)],
])('rejects an unsupported or invalid stored contact (%s, %s)', (type, content) => {
  const path = ['contacts', 0, type === 'telegram' ? 'type' : 'content'];
  expectIssue(preparedVolunteerSchema.safeParse(record(1, { contacts: [contact(type, content)] })), path);
});

test.each([
  ['email', 'Fixture@example.test'], ['phoneNumber', '+1 (202) 555-0100'],
  ['vKontakte', 'https://vk.com/Photo%2FOne?size=Large#Caption'],
])('reports required contact normalization without rewriting %s', (type, content) => {
  const input = record(1, { contacts: [contact(type, content)] });
  expectIssue(preparedVolunteerSchema.safeParse(input), ['contacts', 0, 'content'], 'VOLUNTEERS_IMPORT.NORMALIZATION_REQUIRED');
  expect(input.contacts[0].content).toBe(content);
});

test.each([
  [{ mergedSourceRows: [2, 3] }, ['mergedSourceRows'], 'MISSING_RETAINED_ROW'],
  [{ mergedSourceRows: [1, 1] }, ['mergedSourceRows', 1], 'DUPLICATE_SOURCE_ROW'],
  [{ mergedSourceRows: [1, 2, 2] }, ['mergedSourceRows', 2], 'DUPLICATE_SOURCE_ROW'],
  [{ contacts: [contact('email', 'fixture@example.test'), contact('email', 'fixture@example.test', true)] }, ['contacts', 1], 'DUPLICATE_CONTACT'],
  [{ institutes: [school, { ...school, isRestricted: true }] }, ['institutes', 1], 'DUPLICATE_INSTITUTE'],
  [{ coordinators: ['Fixture_Coord', 'fixture_coord'] }, ['coordinators', 1], 'DUPLICATE_USERNAME'],
  [{ publishers: ['Fixture_Pub', 'fixture_pub'] }, ['publishers', 1], 'DUPLICATE_USERNAME'],
])('rejects missing provenance and repeated entries in a Volunteer (%p)', (overrides, path, code) => {
  expectIssue(preparedVolunteerSchema.safeParse(record(1, overrides)), path, `VOLUNTEERS_IMPORT.${code}`);
});

test.each([
  [[record(1), record(1)], [1, 'sourceRow'], 'DUPLICATE_SOURCE_ROW'],
  [[record(1, { mergedSourceRows: [1, 4] }), record(4)], [1, 'sourceRow'], 'OVERLAPPING_SOURCE_ROWS'],
  [[record(4), record(1, { mergedSourceRows: [1, 4] })], [1, 'mergedSourceRows', 1], 'OVERLAPPING_SOURCE_ROWS'],
  [[record(1, { mergedSourceRows: [1, 9] }), record(2, { mergedSourceRows: [9, 2] })], [1, 'mergedSourceRows', 0], 'OVERLAPPING_SOURCE_ROWS'],
  [[record(1), record(2, { contacts: record(1).contacts })], [1, 'contacts', 0], 'DUPLICATE_CONTACT'],
])('rejects overlapping provenance and contacts across records (%p)', (input, path, code) => {
  expectIssue(volunteersImportPayloadSchema.safeParse(input), path, `VOLUNTEERS_IMPORT.${code}`);
});

test('keeps institutes with the same name in different categories and permits repeated relations across Volunteers', () => {
  const first = record(1, { institutes: [school, { ...school, category: INSTITUTE_CATEGORY.COLLEGE }] });
  const second = record(2, { institutes: [school] });
  expect(volunteersImportPayloadSchema.parse([first, second])).toEqual([first, second]);
});

test('requires a nonempty array and enforces the record limit', () => {
  expect(defaultVolunteersImportLimits).toEqual({ maxRecords: 5_000, maxBytes: 10 * 1024 * 1024 });
  expect(volunteersImportPayloadSchema.safeParse([]).success).toBe(false);
  expect(volunteersImportPayloadSchema.safeParse(record()).success).toBe(false);
  const batch = Array.from({ length: defaultVolunteersImportLimits.maxRecords }, (_, index) => record(index + 1));
  expect(volunteersImportPayloadSchema.safeParse(batch).success).toBe(true);
  expectIssue(volunteersImportPayloadSchema.safeParse([...batch, record(batch.length + 1)]), []);
});
