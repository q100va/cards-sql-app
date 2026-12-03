import { jest } from '@jest/globals';
import { importIssueSchema, importSourceSummarySchema } from '../../../shared/dist/schemas/import.schema.js';
import { draftContactsSchema } from '../../../shared/dist/schemas/user.schema.js';
import { regularExpression } from '../../models/contact-validation.js';

// Source validation must initialize and run without infrastructure or credentials.
for (const module of [
  '../../database.js', '../../models/index.js', '../../controllers/sync-permissions.js',
  '../../security/temporary-password.js', '../../security/passwords.mjs',
]) {
  jest.unstable_mockModule(module, () => { throw new Error('Unexpected infrastructure dependency'); });
}

const {
  USERS_IMPORT_ISSUE: issue,
  defaultUsersImportLimits,
  legacyUserSourceSchema,
  parseUsersImportSource,
  usersImportRoles,
} = await import('../../../shared/dist/schemas/users-import.schema.js');

const row = (overrides = {}) => ({
  isRestricted: false,
  date_created: { $date: '2022-06-13T12:28:01.662Z' },
  userName: 'Example.User',
  firstName: 'Example',
  lastName: 'Person',
  phoneNumber: '+79991234567',
  email: 'example@example.com',
  telegramId: '#123456789',
  telegramNickname: '@example_user',
  role: 'Distributor',
  ...overrides,
});
const parse = (rows, limits) => parseUsersImportSource(JSON.stringify(rows), limits);

function expectIssue(result, code, location = {}) {
  expect(result.summary.sourceValid).toBe(false);
  expect(result.mappedUsers).toBeNull();
  expect(result.summary.blockingErrors).toContainEqual({ code, severity: 'error', ...location });
  expect(importSourceSummarySchema.safeParse(result.summary).success).toBe(true);
}

test('maps only approved fields and all six persistent contact types', () => {
  const input = row({
    id: 12, _id: { $oid: '000000000000000000000000' }, __v: 0, address: 'Synthetic legacy address',
  });
  const snapshot = structuredClone(input);
  const parsed = legacyUserSourceSchema.parse(Object.freeze(input));
  expect(parsed.userName).toBe('Example.User');
  expect(input).toEqual(snapshot);
  const result = parse([input]);
  expect(result.summary).toEqual({
    sourceValid: true, totalRecords: 1, validRecords: 1, invalidRecords: 0, blockingErrors: [], warnings: [],
  });
  expect(result.mappedUsers).toEqual([{
    userName: 'Example.User', firstName: 'Example', lastName: 'Person',
    dateOfStart: new Date('2022-06-13T12:28:01.662Z'), roleName: 'Distributor',
    isRestricted: false, causeOfRestriction: null, dateOfRestriction: null, patronymic: null, comment: null,
    draftAddress: { countryId: null, regionId: null, districtId: null, localityId: null },
    draftContacts: {
      phoneNumber: ['+79991234567'], whatsApp: ['+79991234567'], telegramPhoneNumber: ['+79991234567'],
      email: ['example@example.com'], telegramId: ['#123456789'], telegramNickname: ['@example_user'],
      vKontakte: [], instagram: [], facebook: [], website: [], otherContact: [],
    },
  }]);
  const { draftContacts } = result.mappedUsers[0];
  expect(draftContactsSchema.parse(draftContacts)).toEqual(draftContacts);
  for (const [type, values] of Object.entries(draftContacts)) {
    for (const value of values) expect(regularExpression(type, value)?.test(value)).toBe(true);
  }
});

test.each(['Distributor', 'Manager', 'Dobroru', 'Coordinator'])('preserves approved role %s for later resolution', role => {
  expect(usersImportRoles).toContain(role);
  expect(parse([row({ role })]).mappedUsers[0].roleName).toBe(role);
});

test('preserves restriction state and the instant of an explicit offset timestamp', () => {
  const result = parse([row({
    isRestricted: true, causeOfRestriction: 'Employment ended', dateOfRestriction: '2026-02-28T05:06:08.831+03:00',
  })]);
  expect(result.mappedUsers[0]).toMatchObject({
    isRestricted: true, causeOfRestriction: 'Employment ended', dateOfRestriction: new Date('2026-02-28T02:06:08.831Z'),
  });
});

test.each([undefined, null, ''])('keeps nickname optional for %s', telegramNickname => {
  const result = parse([row({ telegramNickname, causeOfRestriction: null, dateOfRestriction: null })]);
  expect(result.mappedUsers[0].draftContacts.telegramNickname).toEqual([]);
  expect(result.summary.warnings).toEqual(telegramNickname === '' ? [
    { row: 1, field: 'telegramNickname', code: issue.normalized, severity: 'warning' },
  ] : []);
});

test('reports approved normalization without changing username casing or echoing values', () => {
  const result = parse([row({
    userName: ' Example.User ', firstName: ' Example ', lastName: ' Person ',
    email: ' Example@EXAMPLE.COM ', phoneNumber: '+7 (999) 123-45-67', telegramId: ' #123456789 ',
    telegramNickname: ' @example_user ', isRestricted: true, causeOfRestriction: ' Employment ended ',
    dateOfRestriction: '2026-02-28T02:06:08.831Z',
  })]);
  expect(result.mappedUsers[0]).toMatchObject({
    userName: 'Example.User', firstName: 'Example', lastName: 'Person', causeOfRestriction: 'Employment ended',
    draftContacts: {
      email: ['example@example.com'], phoneNumber: ['+79991234567'], whatsApp: ['+79991234567'],
      telegramPhoneNumber: ['+79991234567'], telegramId: ['#123456789'], telegramNickname: ['@example_user'],
    },
  });
  expect(result.summary.warnings).toEqual([
    'userName', 'firstName', 'lastName', 'email', 'phoneNumber', 'telegramId', 'telegramNickname', 'causeOfRestriction',
  ].map(field => ({ row: 1, field, code: issue.normalized, severity: 'warning' })));
});

test.each([
  ['[broken', issue.invalidJson],
  ['{"users":[]}', issue.invalidRoot],
  ['null', issue.invalidRoot],
  ['[]', issue.emptyArray],
  ['[{"userName":"hidden","userName":"hidden"}]', issue.duplicateKey],
  [String.raw`[{"date_created":{"$date":"x","\u0024date":"y"}}]`, issue.duplicateKey],
  [String.raw`[{"address":{"hidden-key":false,"hidden-key":true}}]`, issue.duplicateKey],
])('rejects malformed, unsupported or ambiguous documents %#', (json, code) => {
  expectIssue(parseUsersImportSource(json), code);
});

test('allows equal keys across separate objects and ignores punctuation inside strings', () => {
  const input = [row({ address: '{ "name" : [,] }' }), row({ userName: 'another.user' })];
  expect(parseUsersImportSource('\uFEFF' + JSON.stringify(input)).summary.sourceValid).toBe(true);
});

test('accepts the expected file size of 25 synthetic users and preserves a leap day', () => {
  const result = parse(Array.from({ length: 25 }, (_, index) => row({
    userName: `synthetic-${index + 1}`, date_created: { $date: '2024-02-29T14:00:00Z' },
  })));
  expect(result.summary).toMatchObject({ sourceValid: true, totalRecords: 25, validRecords: 25 });
  expect(result.mappedUsers[24].dateOfStart.toISOString()).toBe('2024-02-29T14:00:00.000Z');
});

test('enforces UTF-8 bytes, record count and depth limits independently', () => {
  const text = JSON.stringify([row({ firstName: 'Éxample' })]);
  expect(defaultUsersImportLimits).toEqual({ maxBytes: 1048576, maxRecords: 100, maxDepth: 16 });
  expectIssue(parseUsersImportSource(text, { maxBytes: text.length }), issue.fileTooLarge);
  expect(parseUsersImportSource(text, { maxBytes: text.length + 1 }).summary.sourceValid).toBe(true);
  expectIssue(parse([row(), row()], { maxRecords: 1 }), issue.recordLimit);
  expectIssue(parse([row()], { maxDepth: 2 }), issue.nestingLimit);
  expect(parse([row()], { maxRecords: 1, maxDepth: 3 }).summary.sourceValid).toBe(true);
  expect(() => parse([], { maxBytes: 0 })).toThrow(RangeError);
});

test('rejects entries that are not user objects', () => {
  expectIssue(parse([null]), issue.invalidRow, { row: 1 });
  expectIssue(parse([[]]), issue.invalidRow, { row: 1 });
});

test.each([
  ['userName', undefined, issue.required], ['firstName', undefined, issue.required],
  ['lastName', undefined, issue.required], ['date_created', undefined, issue.required],
  ['role', undefined, issue.required], ['isRestricted', undefined, issue.required],
  ['phoneNumber', undefined, issue.required], ['email', undefined, issue.required],
  ['telegramId', undefined, issue.required], ['phoneNumber', null, issue.invalidType],
  ['userName', 12345, issue.invalidType], ['firstName', 7, issue.invalidType],
  ['isRestricted', 'false', issue.invalidType], ['role', 4, issue.invalidType],
  ['dateOfRestriction', 123, issue.invalidType], ['causeOfRestriction', 12345, issue.invalidType],
  ['userName', 'abc', issue.invalidUsername], ['userName', 'x'.repeat(21), issue.invalidUsername],
  ['userName', 'Example\u200bUser', issue.invalidUsername],
  ['userName', 'Example\ud800User', issue.invalidUsername],
  ['firstName', ' ', issue.invalidName], ['lastName', 'x'.repeat(51), issue.invalidName],
  ['phoneNumber', '79991234567', issue.invalidContact], ['phoneNumber', '+79991234567 ext. 123', issue.invalidContact],
  ['phoneNumber', '+79991234567\n', issue.invalidContact], ['phoneNumber', '+7999abc1234567', issue.invalidContact],
  ['phoneNumber', '+7999123456', issue.invalidContact], ['email', 'secret value', issue.invalidContact],
  ['email', "example'person@example.com", issue.invalidContact],
  ['telegramId', '123456789', issue.invalidContact], ['telegramNickname', '@a!', issue.invalidContact],
  ['telegramNickname', 123456789, issue.invalidType],
  ['role', 'Administrator', issue.administratorExcluded], ['role', 'administrator', issue.administratorExcluded],
  ['role', ' Administrator ', issue.administratorExcluded],
  ['role', 'Reader', issue.unsupportedRole], ['role', 'Manager ', issue.unsupportedRole],
  ['date_created', '2022-06-13T12:28:01.662Z', issue.invalidType],
  ['dateOfRestriction', '2026-02-28T02:06:08.831Z', issue.inconsistentRestriction],
  ['causeOfRestriction', 'Employment ended', issue.inconsistentRestriction],
  ['causeOfRestriction', '', issue.invalidRestrictionCause],
])('rejects invalid %s at case %#', (field, value, code) => {
  expectIssue(parse([row({ [field]: value })]), code, { row: 1, field });
});

test.each([
  ['2022-06-31T12:28:01.662Z', issue.invalidDate],
  ['2022-02-29T12:28:01.662Z', issue.invalidDate],
  ['2022-06-13T24:00:00Z', issue.invalidDate],
  ['2022-06-13T12:28:01.662', issue.invalidDate],
  ['2022-06-13T12:28:01+03:00', issue.invalidDate],
  ['2022-06-13T12:28:01.0001Z', issue.invalidDate],
  ['2022-06-13T12:28:01Z\n', issue.invalidDate],
  [{ $numberLong: '1655123281662' }, issue.invalidType],
  [undefined, issue.required],
])('rejects unsupported Mongo date case %#', ($date, code) => {
  expectIssue(parse([row({ date_created: { $date } })]), code, { row: 1, field: 'date_created.$date' });
});

test.each(['2026-02-30T02:06:08.831+03:00', '2026-02-28T02:06:08.831',
  '2026-02-28', '2026-02-28T02:06:08-00:00', '2026-02-28T02:06:08+09:60'])(
  'rejects ambiguous or invalid restriction timestamps %#', dateOfRestriction => {
    expectIssue(parse([row({ isRestricted: true, dateOfRestriction, causeOfRestriction: 'Employment ended' })]),
      issue.invalidDate, { row: 1, field: 'dateOfRestriction' });
  },
);

test('requires both restriction fields for restricted users and enforces cause length', () => {
  const incomplete = parse([row({ isRestricted: true })]);
  for (const field of ['causeOfRestriction', 'dateOfRestriction']) {
    expectIssue(incomplete, issue.inconsistentRestriction, { row: 1, field });
  }
  expectIssue(parse([row({ isRestricted: true, causeOfRestriction: 'no', dateOfRestriction: '2024-02-29T00:00:00Z' })]),
    issue.invalidRestrictionCause, { row: 1, field: 'causeOfRestriction' });
});

test('reports every duplicate username even if a colliding record has a second issue', () => {
  const result = parse([row(), row({ userName: ' example.USER ', role: 'Unknown' }), row({ userName: 'another.user' })]);
  expect(result.summary).toMatchObject({ totalRecords: 3, validRecords: 1, invalidRecords: 2 });
  for (const number of [1, 2]) expectIssue(result, issue.duplicateUsername, { row: number, field: 'userName' });
  expectIssue(result, issue.unsupportedRole, { row: 2, field: 'role' });
});

test('allows equal names and contact values across accounts', () => {
  const result = parse([row(), row({ userName: 'another.user' })]);
  expect(result.summary).toMatchObject({ sourceValid: true, validRecords: 2, invalidRecords: 0 });
});

test('reports unknown fields without exposing names of keys, values or parser errors', () => {
  const marker = 'synthetic-sensitive-marker';
  const result = parse([row({ [marker]: marker, password: marker, email: marker,
    date_created: { $date: '2022-06-13T12:28:01.662Z', [marker]: marker },
  })]);
  expectIssue(result, issue.unsupportedField, { row: 1 });
  expectIssue(result, issue.unsupportedField, { row: 1, field: 'date_created' });
  expectIssue(result, issue.invalidContact, { row: 1, field: 'email' });
  expect(JSON.stringify(result)).not.toContain(marker);
  expect(JSON.stringify(parseUsersImportSource(`[${marker}`))).not.toContain(marker);
  expect(importIssueSchema.safeParse({ code: issue.invalidJson, severity: 'error', raw: marker }).success).toBe(false);
  expectIssue(parseUsersImportSource(`[${JSON.stringify(row()).slice(0, -1)},"__proto__":{}}]`),
    issue.unsupportedField, { row: 1 });
});
