import { legacyHomeSourceSchema, parseHomesImportSource } from '../../../shared/dist/schemas/homes-import.schema.js';
import { regularExpression } from '../../models/contact-validation.js';

const oid = '64A123AB12CD34EF56A789AB';
const iso = value => ({ $date: value });
const epoch = iso('1970-01-01T00:00:00.000Z');
const latest = iso('2020-08-17T12:30:00Z');

function source(overrides = {}) {
  return {
    _id: { $oid: oid },
    homeName: 'SYNTHETIC_HOME',
    officialName: 'Example Nursing Home',
    isActive: true,
    noAddress: false,
    specialHome: true,
    acceptableForSchool: false,
    region: 'Example Region',
    district: 'Example District',
    locality: 'Example Locality',
    postalCode: '010203',
    postalName: 'Example Recipient',
    dateLastUpdate: latest,
    ...overrides,
  };
}

const parse = (...rows) => parseHomesImportSource(JSON.stringify(rows));
const errors = result => result.summary.blockingErrors;
const warnings = result => result.summary.warnings;

test('maps active home data and unresolved references without generating PostgreSQL IDs', () => {
  const result = parse(source({
    officialName: ' Example Nursing Home ',
    comment: '  ',
    infoNote: ' Note ',
    oldName: ' Old Example Name ',
    adminComment: 'Private metadata',
    officialAddress: 'Approved omission',
    countryId: 143,
  }));
  expect(result.summary.sourceValid).toBe(true);
  const [mapped] = result.mappedHomes;
  expect(mapped.legacyOid).toBe(oid.toLowerCase());
  expect(mapped.home).toStrictEqual({
    homeName: 'SYNTHETIC_HOME', officialName: 'Example Nursing Home',
    isRestricted: false, causeOfRestriction: null, dateOfRestriction: null,
    isClose: false, dateOfClose: null, noAddress: false, specialHome: true, acceptableForSchool: false,
    comment: null, infoNote: 'Note', dateOfStart: new Date(latest.$date),
  });
  expect(mapped.address).toStrictEqual({
    countryId: 143, postalCode: '010203', postalName: 'Example Recipient', postalAddressPart: null,
    region: 'Example Region', district: 'Example District', locality: 'Example Locality',
    isRestricted: false, isRecoverable: true,
  });
  expect(mapped.outdatedNames).toEqual([{ officialName: 'Old Example Name' }]);
  expect(mapped.updateDates).toEqual([{ date: new Date(latest.$date), userId: 1, isLatest: true }]);
  expect(JSON.stringify(result)).not.toMatch(/Private metadata|Approved omission/);
});

test.each([undefined, ' ', null])('requires a non-empty officialName for input %p', officialName => {
  const result = parse(source({ officialName }));
  expect(result.mappedHomes).toBeNull();
  expect(errors(result)).toEqual([expect.objectContaining({
    field: 'officialName', row: 1, homeName: 'SYNTHETIC_HOME', legacyOid: oid.toLowerCase(),
  })]);
});

test('validates all four formerly excluded homes and preserves explicit country IDs', () => {
  const names = ['ВИШНЕВКА', 'НОВЫЙ_СВЕТ', 'ПЕЛАГЕЕВКА', 'СТРЕЛКОВОЕ'];
  const rows = names.map((homeName, index) => source({
    _id: { $oid: String(index + 1).repeat(24) }, homeName, countryId: index === 0 ? 19 : 143,
  }));
  const result = parse(...rows);
  expect(result.summary).toMatchObject({ sourceValid: true, totalRecords: 4, eligibleRecords: 4, validRecords: 4, excluded: [] });
  expect(result.mappedHomes.map(row => [row.home.homeName, row.address.countryId]))
    .toEqual(names.map((name, index) => [name, index === 0 ? 19 : 143]));
  expect(result.diagnostics.geographicDrafts.map(row => row.address.countryId)).toEqual([19, 143, 143, 143]);

  const incomplete = parse(...rows.map(row => ({ ...row, locality: undefined })));
  expect(incomplete.summary).toMatchObject({ sourceValid: false, eligibleRecords: 4, invalidRecords: 4, excluded: [] });
  expect(errors(incomplete).map(({ field }) => field)).toEqual(names.map(() => 'locality'));
});

test('validates name and ObjectId duplicates and enforces strict source keys and booleans', () => {
  const result = parse(
    source(),
    source({ homeName: 'synthetic_home', _id: { $oid: oid.toLowerCase() }, specialHome: 'true', exampleUnknown: 'private data' }),
  );
  expect(errors(result).map(issue => issue.code)).toEqual([
    'IMPORT.INVALID_TYPE', 'IMPORT.UNSUPPORTED_FIELD',
    'HOMES_IMPORT.DUPLICATE_OBJECT_ID', 'HOMES_IMPORT.DUPLICATE_OBJECT_ID',
    'HOMES_IMPORT.DUPLICATE_HOME_NAME', 'HOMES_IMPORT.DUPLICATE_HOME_NAME',
  ]);
  expect(JSON.stringify(result)).not.toMatch(/exampleUnknown|private data/);
});

test('rejects malformed ObjectIds, wrong country, oversize storage values and invalid postal codes', () => {
  const result = parse(source({
    _id: { $oid: '123' }, countryId: 22, postalCode: '12345', postalName: 'a'.repeat(256),
    postalAddressPart: 'a'.repeat(256), oldName: 'a'.repeat(501),
  }));
  expect(errors(result).map(issue => [issue.code, issue.field])).toEqual([
    ['HOMES_IMPORT.INVALID_OBJECT_ID', '_id'],
    ['HOMES_IMPORT.INVALID_COUNTRY', 'countryId'],
    ['HOMES_IMPORT.INVALID_POSTAL_CODE', 'postalCode'],
    ['HOMES_IMPORT.FIELD_LENGTH', 'postalName'],
    ['HOMES_IMPORT.FIELD_LENGTH', 'postalAddressPart'],
    ['HOMES_IMPORT.FIELD_LENGTH', 'oldName'],
  ]);
});

test('validates raw JSON limits and escape-equivalent duplicate keys', () => {
  expect(errors(parseHomesImportSource('[{"_id":1,"\\u005fid":2}]'))[0].code)
    .toBe('IMPORT.DUPLICATE_KEY');
  expect(errors(parseHomesImportSource('{'))[0].code).toBe('IMPORT.INVALID_JSON');
  expect(errors(parseHomesImportSource('{}'))[0].code).toBe('IMPORT.INVALID_ROOT');
  expect(errors(parseHomesImportSource('[]'))[0].code).toBe('IMPORT.EMPTY_ARRAY');
  expect(errors(parseHomesImportSource(new Uint8Array([0xff])))[0].code).toBe('HOMES_IMPORT.INVALID_UTF8');
  expect(errors(parseHomesImportSource('["é"]', { maxBytes: 5 }))[0].code).toBe('IMPORT.FILE_TOO_LARGE');
  expect(errors(parseHomesImportSource('[{},{}]', { maxRecords: 1 }))[0].code).toBe('IMPORT.RECORD_LIMIT');
  expect(errors(parseHomesImportSource('[[[]]]', { maxDepth: 2 }))[0].code).toBe('IMPORT.NESTING_LIMIT');
});

test('merges dates, deduplicates equivalent instants and calculates restriction in UTC', () => {
  const start = '2018-11-10T12:00:00.000Z';
  const end = '2021-01-01T01:00:00.000Z';
  const result = parse(source({
    isActive: false,
    datesOfUpdates: [latest, iso(start), { $date: { $numberLong: String(Date.parse(start)) } }],
    dateLastUpdate: iso('2020-12-31T23:00:00-02:00'),
  }));
  expect(result.summary.sourceValid).toBe(true);
  expect(result.mappedHomes[0].updateDates).toEqual([
    { date: new Date(start), isLatest: false, userId: 1 },
    { date: new Date(latest.$date), isLatest: false, userId: 1 },
    { date: new Date(end), isLatest: true, userId: 1 },
  ]);
  expect(result.mappedHomes[0].home).toMatchObject({
    dateOfStart: new Date(start), isRestricted: true, causeOfRestriction: 'прекратили обновлять списки',
    dateOfRestriction: new Date('2021-12-31T00:00:00.000Z'), isClose: false, dateOfClose: null,
    infoNote: null,
  });
});

test('reports each epoch occurrence, omits it and preserves valid pre-epoch timestamps', () => {
  const earlier = iso('1969-12-31T00:00:00Z');
  const result = parse(source({
    datesOfUpdates: [earlier, latest, epoch, { $date: { $numberLong: '0' } }],
    dateLastUpdate: iso('1970-01-01T03:00:00+03:00'),
  }));
  expect(warnings(result).map(issue => issue.field)).toEqual(['datesOfUpdates.2', 'datesOfUpdates.3', 'dateLastUpdate']);
  expect(result.summary.epochAffectedHomes).toHaveLength(1);
  expect(result.summary.epochOnlyHomes).toHaveLength(0);
  expect(result.mappedHomes[0].updateDates.map(entry => entry.date)).toEqual([new Date(earlier.$date), new Date(latest.$date)]);
});

test('reports invalid and sentinel dates even when other fields also fail validation', () => {
  const input = source({ officialName: undefined, datesOfUpdates: [epoch, iso('2024-02-30T00:00:00Z')] });
  const result = parse(input);
  expect(errors(result).map(issue => issue.code)).toEqual(['HOMES_IMPORT.INVALID_DATE', 'IMPORT.REQUIRED']);
  expect(warnings(result).map(issue => issue.code)).toEqual(['HOMES_IMPORT.EPOCH_SENTINEL']);
  expect(result.summary.epochAffectedHomes).toHaveLength(1);
  expect(legacyHomeSourceSchema.safeParse({ ...input, officialName: 'Example Nursing Home' }).success).toBe(false);
});

test.each([
  [epoch, [], ['HOMES_IMPORT.NO_USABLE_DATES']],
  [null, undefined, ['HOMES_IMPORT.NO_USABLE_DATES']],
  [iso('2020-02-30T00:00:00Z'), [latest], ['HOMES_IMPORT.INVALID_DATE']],
  [{ $date: { $numberLong: '9007199254740993' } }, [null], [
    'HOMES_IMPORT.INVALID_DATE', 'HOMES_IMPORT.INVALID_DATE', 'HOMES_IMPORT.NO_USABLE_DATES',
  ]],
])('blocks unusable or invalid history (%p, %p)', (dateLastUpdate, datesOfUpdates, codes) => {
  const result = parse(source({ dateLastUpdate, datesOfUpdates }));
  expect(result.mappedHomes).toBeNull();
  expect(errors(result).map(issue => issue.code)).toEqual(codes);
  expect(result.summary.epochOnlyHomes).toHaveLength(dateLastUpdate === epoch ? 1 : 0);
});

test('normalizes multiple contacts, preserves URL delimiters and keeps free text together', () => {
  const result = parse(source({
    email: ['  A@EXAMPLE.TEST; b@example.test,  A@EXAMPLE.TEST ', 'c@example.test d@example.test'],
    phoneNumber: '+7 (900) 111-22-33; +1 (202) 555-0143',
    website: ['https://bücher.de/a,b?q=x;y', 'https://example.test/path', 'https://пример.рф/'],
    vKontakte: 'https://www.vk.com/example_team?tag=A;B,C#Section',
    otherContact: 'Text; preserve, punctuation.\nSecond line',
  }));
  expect(result.summary.sourceValid).toBe(true);
  const contacts = result.mappedHomes[0].homeContacts;
  expect(contacts.map(({ content }) => content)).toEqual([
    'https://xn--bcher-kva.de/a,b?q=x;y', 'https://example.test/path', 'https://xn--e1afmkfd.xn--p1ai/',
    'a@example.test', 'b@example.test', 'c@example.test', 'd@example.test',
    'https://vk.ru/example_team?tag=A;B,C#Section', '+79001112233', '+12025550143', 'Text; preserve, punctuation.\nSecond line',
  ]);
  for (const { type, content, isRestricted } of contacts) {
    expect(regularExpression(type, content)?.test(content) ?? true).toBe(true);
    expect(isRestricted).toBe(false);
  }
  expect(warnings(result)).toEqual([expect.objectContaining({ code: 'HOMES_IMPORT.DUPLICATE_CONTACT' })]);
});

test('reports invalid contacts and model or length incompatibilities without source values', () => {
  const result = parse(source({
    website: 'https://example.xn--a/',
    email: ["first'last@example.test", 'broken-field', 'a'.repeat(65) + '@example.test'],
    phoneNumber: '+7 (900) 111-22-33 ext 4',
    otherContact: 'a'.repeat(256),
  }));
  expect(errors(result).map(issue => [issue.code, issue.field])).toEqual([
    ['HOMES_IMPORT.INVALID_CONTACT', 'website'],
    ['HOMES_IMPORT.CONTACT_MODEL_MISMATCH', 'email.0'],
    ['HOMES_IMPORT.INVALID_CONTACT', 'email.1'],
    ['HOMES_IMPORT.CONTACT_LENGTH', 'email.2'],
    ['HOMES_IMPORT.INVALID_CONTACT', 'phoneNumber'],
    ['HOMES_IMPORT.CONTACT_LENGTH', 'otherContact'],
  ]);
  expect(JSON.stringify(result)).not.toMatch(/broken-field|example\.test|пример|900/);
});

test('ignores approved metadata, maps the supported home Instagram field and flags mixed legacy contacts', () => {
  const result = parse(source({
    website: 'https://example.test/', officialWebsite: ['https://EXAMPLE.test/', 'second.test'],
    instagram: 'https://www.instagram.com/example_org/',
    note: 'Private source notes', adminComment: 'Private admin notes',
    address: 'Private legacy address', officialAddress: 'Private official address',
    isDisabled: true, dateLastUpdateClone: 'ignored date', __v: 3,
  }));
  expect(errors(result)).toEqual([]);
  expect(warnings(result)).toEqual([]);
  expect(result.mappedHomes[0].homeContacts).toEqual([
    { type: 'website', content: 'https://example.test/', isRestricted: false },
    { type: 'instagram', content: 'example_org', isRestricted: false },
  ]);
  expect(JSON.stringify(result)).not.toMatch(/Private|second\.test|ignored date/);
  expect(errors(parse(source({ contact: 'Unclassified contact' })))).toEqual([
    expect.objectContaining({ code: 'HOMES_IMPORT.UNMAPPED_SOURCE_FIELD', field: 'contact' }),
  ]);
});

test('provides independently validated geographic drafts only in internal diagnostics', () => {
  const result = parse(
    source({ dateLastUpdate: epoch, officialName: '', email: 'private@example.test', unexpected: 'unknown field' }),
    source({ homeName: 'BAD_POSTAL', _id: { $oid: '1'.repeat(24) }, postalCode: 'wrong' }),
    source({ homeName: 'SECOND', _id: { $oid: '2'.repeat(24) } }),
    { homeName: 'ВИШНЕВКА' },
  );
  expect(result.mappedHomes).toBeNull();
  expect(result.summary.sourceValid).toBe(false);
  expect(result.summary).not.toHaveProperty('geographicDrafts');
  expect(result.diagnostics.geographicDrafts).toEqual([
    expect.objectContaining({ homeName: 'SYNTHETIC_HOME', row: 1, legacyOid: oid.toLowerCase(), address: expect.objectContaining({
      countryId: 143, region: 'Example Region', district: 'Example District', locality: 'Example Locality',
    }) }),
    expect.objectContaining({ homeName: 'SECOND', row: 3 }),
  ]);
  expect(JSON.stringify(result.diagnostics)).not.toMatch(/private@example\.test|unknown field|website/);
});

test('withholds duplicate home identities from geographic diagnostics', () => {
  const result = parse(source(), source({ homeName: 'SECOND' }));
  expect(result.mappedHomes).toBeNull();
  expect(result.diagnostics.geographicDrafts).toEqual([]);
});

test.each([
  ['Анна - директор', { firstName: 'Анна', patronymic: null, lastName: null, affiliation: 2 }],
  ['Анна Петровна - директор', { firstName: 'Анна', patronymic: 'Петровна', lastName: null, affiliation: 2 }],
  ['Анна Орлова - директор', { firstName: 'Анна', patronymic: null, lastName: 'Орлова', affiliation: 2 }],
  ['Анна-Мария Ильинична Орлова-Петрова — Координатор', {
    firstName: 'Анна-Мария', patronymic: 'Ильинична', lastName: 'Орлова-Петрова', affiliation: 1, position: 'волонтер',
  }],
  ['А. П. Орлова - директор - отдел', { firstName: 'А.', patronymic: 'П.', lastName: 'Орлова', position: 'директор - отдел' }],
])('maps partner name and position %s', (nameContact, expected) => {
  const result = parse(source({ nameContact }));
  const [candidate] = result.mappedHomes[0].partners;
  expect(candidate.partner).toMatchObject({
    dateOfStart: new Date(latest.$date), ...expected,
    isRestricted: false, causeOfRestriction: null, dateOfRestriction: null,
  });
});

test.each([
  ['Анна П. - директор', 'unclassified_second_component'],
  ['Анна Ким - директор', 'unclassified_second_component'],
  ['Анна Орлова', 'missing_name_position_separator'],
  ['Анна Орлова -', 'missing_position'],
  ['Анна Мария Петровна Орлова - директор', 'unsupported_component_count'],
])(
  'reports a safe reason for ambiguous or unsupported partner names (%s)', (nameContact, reason) => {
    const result = parse(source({ nameContact }));
    expect(errors(result)).toEqual([expect.objectContaining({
      code: 'HOMES_IMPORT.AMBIGUOUS_PARTNER_NAME', field: 'nameContact', reason, slot: 1,
    })]);
    expect(JSON.stringify(result.summary)).not.toContain(nameContact);
  },
);

test('maps contacts to both partner slots and retains legacy coordination keys', () => {
  const result = parse(source({
    nameContact: 'Анна Орлова - директор', partnerEmail: 'one@example.test',
    nameContact2: 'Ирина Петрова - координатор', partnerEmail2: 'two@example.test',
    partnerTelegramNickname2: 'https://t.me/example_name',
    partnerPhoneNumber2: ' ', partnerWhatsApp2: '+1 202 555 0143',
  }));
  const [mapped] = result.mappedHomes;
  expect(mapped.partners.map(partner => ({ slot: partner.slot, contacts: partner.contacts.map(contact => contact.content) }))).toEqual([
    { slot: 1, contacts: ['one@example.test'] },
    { slot: 2, contacts: ['two@example.test', '+12025550143', '@example_name'] },
  ]);
  expect(mapped.coordinations).toEqual([1, 2].map(slot => ({
    legacyOid: oid.toLowerCase(), slot, isRestricted: false, isRecoverable: true,
  })));
});

test('blocks orphan contacts in the actual slot and ignores empty values', () => {
  const result = parse(source({ nameContact: 'Анна - директор', partnerEmail2: 'two@example.test', partnerPhoneNumber2: '' }));
  expect(errors(result)).toEqual([expect.objectContaining({
    code: 'HOMES_IMPORT.ORPHAN_PARTNER_CONTACT', field: 'partnerEmail2',
  })]);
});

test('reports conflicting positions without merging candidates', () => {
  const result = parse(
    source({ nameContact: 'Анна Орлова - директор', partnerEmail: 'one@example.test' }),
    source({ _id: { $oid: '0'.repeat(24) }, homeName: 'SECOND', nameContact: 'Анна Петровна Орлова - координатор', partnerEmail: 'ONE@example.test' }),
  );
  expect(result.summary.sourceValid).toBe(true);
  expect(result.mappedHomes.flatMap(home => home.partners)).toHaveLength(2);
  expect(warnings(result).map(issue => issue.code)).toEqual([
    'HOMES_IMPORT.CONFLICTING_PARTNER_POSITION', 'HOMES_IMPORT.CONFLICTING_PARTNER_POSITION',
  ]);
});

test('suppresses known institutional contacts and contacts shared by distinct names as identity evidence', () => {
  const result = parse(
    source({ nameContact: 'Анна Орлова - директор', email: 'office@example.test', partnerEmail: 'office@example.test; two@example.test' }),
    source({ _id: { $oid: '0'.repeat(24) }, homeName: 'SECOND', nameContact: 'Ирина Петрова - директор', partnerEmail: 'two@example.test' }),
  );
  const candidates = result.mappedHomes.flatMap(home => home.partners);
  expect(candidates.map(candidate => candidate.identity.contactKeys)).toEqual([[], []]);
  expect(candidates.map(candidate => candidate.contacts.length)).toEqual([2, 1]);
  expect(warnings(result).map(issue => issue.code)).toEqual([
    'HOMES_IMPORT.SHARED_PARTNER_CONTACT', 'HOMES_IMPORT.SHARED_PARTNER_CONTACT',
  ]);
});

test('blocks matching first names and surnames with conflicting patronymics and a shared identity contact', () => {
  const result = parse(
    source({ nameContact: 'Анна Петровна Орлова - директор', partnerEmail: 'one@example.test' }),
    source({ _id: { $oid: '0'.repeat(24) }, homeName: 'SECOND', nameContact: 'Анна Ивановна Орлова - директор', partnerEmail: 'one@example.test' }),
  );
  expect(errors(result).map(issue => issue.code)).toEqual([
    'HOMES_IMPORT.AMBIGUOUS_PARTNER_IDENTITY', 'HOMES_IMPORT.AMBIGUOUS_PARTNER_IDENTITY',
  ]);
});

test('blocks unresolved first-name-only partner candidates sharing identity evidence', () => {
  const result = parse(
    source({ nameContact: 'Анна - директор', partnerEmail: 'one@example.test' }),
    source({ _id: { $oid: '0'.repeat(24) }, homeName: 'SECOND', nameContact2: 'Анна - координатор', partnerEmail2: 'one@example.test' }),
  );
  expect(errors(result).map(issue => issue.code)).toEqual([
    'HOMES_IMPORT.AMBIGUOUS_PARTNER_IDENTITY', 'HOMES_IMPORT.AMBIGUOUS_PARTNER_IDENTITY',
  ]);
  expect(result.diagnostics.partnerIdentityConflicts).toEqual([{
    reason: 'incomplete_name',
    members: [
      expect.objectContaining({ row: 1, homeName: 'SYNTHETIC_HOME', slot: 1 }),
      expect.objectContaining({ row: 2, homeName: 'SECOND', slot: 2 }),
    ],
  }]);
  expect(JSON.stringify(result.diagnostics)).not.toContain('one@example.test');
});
