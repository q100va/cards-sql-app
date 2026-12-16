import { seniorsImportPayloadSchema } from '../../../shared/dist/schemas/seniors-import.schema.js';

const firstId = '64abcdef0123456789abcdef';
const secondId = '65abcdef0123456789abcdef';

function record(overrides = {}) {
  return {
    legacyIds: [firstId], region: 'Synthetic Region', homeName: 'Fixture Home',
    firstName: 'Fixture', gender: 'female', dateOfStart: '2020-01-01T08:00:00.000Z',
    isRestricted: false, ...overrides,
  };
}

test('accepts merged legacy IDs, keeps prepared dates, and normalizes the VK photo hostname', () => {
  const [senior] = seniorsImportPayloadSchema.parse([record({
    legacyIds: [firstId.toUpperCase(), secondId], firstName: '  Fixture  ', birthDate: '1944-02-29',
    dateOfConsent: '2019-12-31', comment: 'Fixture note', confirmedBirthDate: true,
    photoLink: 'https://www.vk.com/album/Photo%2FOne?size=Large#Caption',
  })]);
  expect(senior).toMatchObject({
    legacyIds: [firstId, secondId], firstName: 'Fixture', birthDate: '1944-02-29', dateOfConsent: '2019-12-31',
    photoLink: 'https://vk.ru/album/Photo%2FOne?size=Large#Caption', comment: 'Fixture note',
    dateOfStart: '2020-01-01T08:00:00.000Z', dateOfExit: null, dateOfRestriction: null, causeOfRestriction: null,
    spouseId: null, lastName: null, patronymic: null, personalNoAddr: false,
    confirmedBirthDate: true, confirmedFirstName: false, confirmedPatronymic: false, confirmedLastName: false,
  });
});

test.each([
  [[record({ legacyIds: [firstId, firstId.toUpperCase()] })], [0, 'legacyIds', 1]],
  [[record(), record({ legacyIds: [secondId, firstId.toUpperCase()], homeName: 'Another Home' })], [1, 'legacyIds', 1]],
])('rejects repeated legacy IDs after normalizing case', (batch, path) => {
  const result = seniorsImportPayloadSchema.safeParse(batch);
  expect(result.success).toBe(false);
  expect(result.error.issues).toEqual(expect.arrayContaining([
    expect.objectContaining({ message: 'SENIORS_IMPORT.DUPLICATE_LEGACY_ID', path }),
  ]));
});

test.each([
  { legacyIds: [] }, { legacyIds: [null] }, { legacyIds: [{ $oid: firstId }] }, { legacyIds: [firstId + '\n'] },
  { legacyIds: ['0'.repeat(23)] }, { legacyIds: ['g'.repeat(24)] }, { legacyIds: undefined },
  { homeId: 1 }, { _id: { $oid: firstId } }, { comment2: 'Unprepared field' }, { firstName: 'X'.repeat(51) },
  { comment: 5 }, { gender: 'unknown' }, { personalNoAddr: 'false' }, { spouseId: 0 }, { spouseId: 42 },
  { birthDate: '1900-02-29' }, { dateOfConsent: '2024-02-30' }, { dateOfConsent: '2024-01-01T00:00:00Z' },
  { confirmedBirthDate: true }, { dateOfStart: '2020-01-01T08:00:00' }, { dateOfStart: '2020-02-30T08:00:00Z' },
  { dateOfStart: '2020-01-01T08:00:00+03:00' }, { dateOfExit: '2019-12-31T00:00:00Z' },
  { dateOfStart: '2020-01-01T08:00:00.1234Z' },
  { isRestricted: true }, { causeOfRestriction: 'Fixture reason' }, { dateOfRestriction: '2021-01-01T08:00:00Z' },
])('rejects invalid prepared Senior fields (%p)', overrides => {
  expect(seniorsImportPayloadSchema.safeParse([record(overrides)]).success).toBe(false);
});

test('requires a nonempty array and accepts a consistent restricted record', () => {
  expect(seniorsImportPayloadSchema.safeParse([]).success).toBe(false);
  expect(seniorsImportPayloadSchema.safeParse(record()).success).toBe(false);
  expect(seniorsImportPayloadSchema.parse([record({
    isRestricted: true, causeOfRestriction: 'Fixture reason', dateOfRestriction: '2021-01-01T08:00:00Z',
    dateOfExit: '2022-01-01T08:00:00.123Z',
  })])[0]).toMatchObject({
    causeOfRestriction: 'Fixture reason', dateOfRestriction: '2021-01-01T08:00:00Z', dateOfExit: '2022-01-01T08:00:00.123Z',
  });
});
