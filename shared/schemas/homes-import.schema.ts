import { z } from 'zod';
import { PARTNER_AFFILIATION } from '../constants/partners.js';
import {
  type ContactSource, type HomesImportContactType, contactValues, homeContactFields,
  importContactKey, normalizeImportContact, partnerContactFields,
} from '../import/homes-import-contacts.js';
import { homeRestrictionDate, mongoHomeDateSchema, normalizeHomeUpdateDates } from '../import/homes-import-dates.js';
import { inspectHomesImportJson } from '../import/homes-import-json.js';
import { type PartnerNameIssue, normalizePartnerName, parseHomePartner } from '../import/homes-import-partners.js';

const defaultCountryId = 143;
const slots = [1, 2] as const;
type Slot = typeof slots[number];
type PartnerField = keyof typeof partnerContactFields;
type SecondPartnerField = `${PartnerField}2`;
type HomeField = keyof typeof homeContactFields;

const code = {
  required: 'IMPORT.REQUIRED',
  invalidType: 'IMPORT.INVALID_TYPE',
  invalidDate: 'HOMES_IMPORT.INVALID_DATE',
  noDates: 'HOMES_IMPORT.NO_USABLE_DATES',
  epoch: 'HOMES_IMPORT.EPOCH_SENTINEL',
  text: 'HOMES_IMPORT.INVALID_TEXT',
  oid: 'HOMES_IMPORT.INVALID_OBJECT_ID',
  duplicateOid: 'HOMES_IMPORT.DUPLICATE_OBJECT_ID',
  duplicateName: 'HOMES_IMPORT.DUPLICATE_HOME_NAME',
  field: 'IMPORT.UNSUPPORTED_FIELD',
  length: 'HOMES_IMPORT.FIELD_LENGTH',
  postalCode: 'HOMES_IMPORT.INVALID_POSTAL_CODE',
  country: 'HOMES_IMPORT.INVALID_COUNTRY',
  unmapped: 'HOMES_IMPORT.UNMAPPED_SOURCE_FIELD',
  invalidContact: 'HOMES_IMPORT.INVALID_CONTACT',
  idn: 'HOMES_IMPORT.UNSUPPORTED_IDN',
  contactModel: 'HOMES_IMPORT.CONTACT_MODEL_MISMATCH',
  contactLength: 'HOMES_IMPORT.CONTACT_LENGTH',
  duplicateContact: 'HOMES_IMPORT.DUPLICATE_CONTACT',
  orphanContact: 'HOMES_IMPORT.ORPHAN_PARTNER_CONTACT',
  ambiguousPartner: 'HOMES_IMPORT.AMBIGUOUS_PARTNER_NAME',
  ambiguousIdentity: 'HOMES_IMPORT.AMBIGUOUS_PARTNER_IDENTITY',
  sharedContact: 'HOMES_IMPORT.SHARED_PARTNER_CONTACT',
  position: 'HOMES_IMPORT.CONFLICTING_PARTNER_POSITION',
} as const;

const knownCodes = new Set<string>(Object.values(code));
const unsafeIdentity = /[\p{Cc}\p{Cf}\p{Cs}]/u;
const unsafeText = /[\u0000\p{Cs}]/u;
const normalizedString = z.string().transform(value => value.trim().normalize('NFC'));

function requiredText(max: number, unsafe = unsafeIdentity) {
  return normalizedString.pipe(
    z.string().min(1, { error: code.required }).max(max, { error: code.length })
      .refine(value => !unsafe.test(value), { error: code.text }),
  );
}

function nullableText(max: number, unsafe = unsafeText) {
  return normalizedString.pipe(
    z.string().max(max, { error: code.length }).refine(value => !unsafe.test(value), { error: code.text }),
  ).nullish().transform(value => value || null);
}

const legacyObjectId = z.strictObject({
  $oid: z.string().regex(/^[a-f0-9]{24}$/i, { error: code.oid }).transform(value => value.toLowerCase()),
});
const homeNameSchema = requiredText(50);
const contactText = z.string().max(4096, { error: code.contactLength });
const optionalContact = z.union([contactText, z.array(contactText).max(128, { error: code.contactLength })]).nullish();
const partnerFields = Object.keys(partnerContactFields) as PartnerField[];
const homeFields = Object.keys(homeContactFields) as HomeField[];
const homeContactShape = Object.fromEntries(homeFields.map(field => [field, optionalContact])) as
  Record<HomeField, typeof optionalContact>;
const partnerContactShape = Object.fromEntries(partnerFields.flatMap(field => [
  [field, optionalContact], [field + '2', optionalContact],
])) as Record<PartnerField | SecondPartnerField, typeof optionalContact>;

const postalFields = {
  countryId: z.literal([defaultCountryId, 19], { error: code.country }).optional(),
  region: requiredText(200),
  district: requiredText(200),
  locality: requiredText(200),
  postalCode: normalizedString.pipe(z.string().regex(/^\d{6}$/, { error: code.postalCode })),
  postalName: requiredText(255, unsafeText),
  postalAddressPart: nullableText(255),
};
const postalDraftSourceSchema = z.object(postalFields);

const sourceFields = z.strictObject({
  _id: legacyObjectId,
  homeName: homeNameSchema,
  officialName: requiredText(500),
  isActive: z.boolean(),
  noAddress: z.boolean(),
  specialHome: z.boolean(),
  acceptableForSchool: z.boolean(),
  comment: nullableText(500),
  infoNote: nullableText(500),
  ...postalFields,
  oldName: nullableText(500, unsafeIdentity),
  nameContact: nullableText(500),
  nameContact2: nullableText(500),
  ...homeContactShape,
  ...partnerContactShape,
  // Approved metadata is recognized, but its values play no role in validation or mapping.
  note: z.unknown().optional(),
  officialWebsite: z.unknown().optional(),
  officialAddress: z.unknown().optional(),
  address: z.unknown().optional(),
  adminComment: z.unknown().optional(),
  dateLastUpdateClone: z.unknown().optional(),
  isDisabled: z.unknown().optional(),
  __v: z.unknown().optional(),
  // An older mixed contact field still requires an explicit disposition.
  contact: optionalContact,
});

const maxHomeHistory = 1024;
export const legacyHomeSourceSchema = sourceFields.extend({
  datesOfUpdates: z.array(mongoHomeDateSchema).max(maxHomeHistory, { error: code.length }).optional(),
  dateLastUpdate: mongoHomeDateSchema.nullish(),
});

// Keep date inputs independent of other fields so a structural error cannot hide an epoch or invalid date.
const homeRowSchema = legacyHomeSourceSchema.extend({
  datesOfUpdates: z.array(z.unknown()).max(maxHomeHistory, { error: code.length }).optional(),
  dateLastUpdate: z.unknown().optional(),
});

type LegacyHome = z.output<typeof sourceFields>;
type SourceRef = { row: number; homeName: string | null; legacyOid: string | null };
type Issue = Partial<SourceRef> & {
  code: string;
  severity: 'error' | 'warning';
  field?: string;
  slot?: Slot;
  reason?: PartnerNameIssue;
};
type RowIssue = (
  issueCode: string, field: string, severity?: Issue['severity'], detail?: Pick<Issue, 'slot' | 'reason'>,
) => void;
type ImportContact = { type: HomesImportContactType; content: string; isRestricted: false };

const validationFields = new Set(Object.keys(legacyHomeSourceSchema.shape));
const contactProblems = { invalid: code.invalidContact, idn: code.idn, model: code.contactModel, length: code.contactLength };

function mappedContacts(type: HomesImportContactType, source: ContactSource, field: string, issue: RowIssue, occurrences?: string[]): ImportContact[] {
  const values = contactValues(type, source);
  const seen = new Set<string>();
  const contacts: ImportContact[] = [];
  if (values.filter(Boolean).length > 128) {
    issue(code.contactLength, field);
    return contacts;
  }
  for (const [index, value] of values.entries()) {
    if (!value) continue;
    const path = values.length > 1 ? field + '.' + index : field;
    const result = normalizeImportContact(type, value);
    if ('problem' in result) {
      issue(contactProblems[result.problem], path);
      continue;
    }
    const key = importContactKey(type, result.content);
    if (seen.has(key)) issue(code.duplicateContact, path, 'warning');
    else {
      contacts.push({ type, content: result.content, isRestricted: false });
      occurrences?.push(path);
    }
    seen.add(key);
  }
  return contacts;
}

function mapPartner(source: LegacyHome, slot: Slot, earliest: Date | undefined, issue: RowIssue, approvedSecondComponent?: 'lastName') {
  const nameField = slot === 1 ? 'nameContact' : 'nameContact2';
  const sourceName = source[nameField];
  const contacts = partnerFields.flatMap(baseField => {
    const field = slot === 1 ? baseField : (baseField + '2') as SecondPartnerField;
    const value = source[field];
    const type = partnerContactFields[baseField];
    if (!sourceName && contactValues(type, value).some(Boolean)) issue(code.orphanContact, field, 'error', { slot });
    return mappedContacts(type, value, field, (issueCode, path, severity) => issue(issueCode, path, severity, { slot }));
  });
  if (!sourceName) return null;
  const parsed = parseHomePartner(sourceName, approvedSecondComponent);
  if ('problem' in parsed) {
    issue(parsed.problem === 'length' ? code.length : code.ambiguousPartner, nameField, 'error', { slot, reason: parsed.reason });
    return null;
  }

  const { firstName, patronymic, lastName } = parsed.partner;
  const identityContacts = contacts.filter(({ type }) => type !== 'website' && type !== 'otherContact')
    .map(({ type, content }) => importContactKey(type, content));
  return {
    legacyOid: source._id.$oid,
    slot,
    identity: {
      firstName: normalizePartnerName(firstName),
      patronymic: patronymic && normalizePartnerName(patronymic),
      lastName: lastName && normalizePartnerName(lastName),
      contactKeys: [...new Set(identityContacts)].sort(),
    },
    partner: {
      ...parsed.partner,
      comment: null,
      dateOfStart: earliest ?? null,
      isRestricted: false as const,
      causeOfRestriction: null,
      dateOfRestriction: null,
    },
    contacts,
  };
}

function mapPostalDraft(source: z.output<typeof postalDraftSourceSchema>) {
  return {
    isRestricted: false as const, isRecoverable: true as const, countryId: source.countryId ?? defaultCountryId,
    postalCode: source.postalCode, postalAddressPart: source.postalAddressPart, postalName: source.postalName,
    region: source.region, district: source.district, locality: source.locality,
  };
}

function mapHomeSource(source: LegacyHome, dates: Date[], issue: RowIssue, surnameClassifications: ReadonlySet<string>, contactOccurrences: string[]) {
  const legacyOid = source._id.$oid;
  const [earliest] = dates;
  const homeContacts = homeFields.flatMap(field => mappedContacts(homeContactFields[field], source[field], field, issue, contactOccurrences));
  if (contactValues('otherContact', source.contact).some(Boolean)) issue(code.unmapped, 'contact');

  const partners = slots.map(slot => mapPartner(source, slot, earliest, issue,
    surnameClassifications.has(`${legacyOid}/${slot}`) ? 'lastName' : undefined)).filter(partner => partner !== null);
  return {
    legacyOid,
    ...mapHomeDetails(source, dates),
    address: mapPostalDraft(source),
    homeContacts,
    outdatedNames: source.oldName ? [{ officialName: source.oldName }] : [],
    partners,
    coordinations: partners.map(({ slot }) => ({
      legacyOid, slot, isRestricted: false as const, isRecoverable: true as const,
    })),
  };
}

function mapHomeDetails(source: Pick<LegacyHome, 'homeName' | 'officialName' | 'isActive' | 'noAddress' |
  'specialHome' | 'acceptableForSchool' | 'comment' | 'infoNote'>, dates: Date[]) {
  const [earliest] = dates;
  const latest = dates.at(-1);
  const home = earliest && latest ? {
    homeName: source.homeName,
    officialName: source.officialName,
    noAddress: source.noAddress,
    specialHome: source.specialHome,
    acceptableForSchool: source.acceptableForSchool,
    comment: source.comment,
    infoNote: source.infoNote,
    dateOfStart: earliest,
    isRestricted: !source.isActive,
    causeOfRestriction: source.isActive ? null : 'прекратили обновлять списки',
    dateOfRestriction: source.isActive ? null : homeRestrictionDate(latest),
    isClose: false as const,
    dateOfClose: null,
  } : null;
  return {
    home,
    updateDates: dates.map(date => ({ date, userId: 1, isLatest: date === latest })),
  };
}

type HomeDraft = ReturnType<typeof mapHomeSource>;
type MappedImportHome = HomeDraft & { home: NonNullable<HomeDraft['home']> };
type CandidateSource = { candidate: NonNullable<ReturnType<typeof mapPartner>>; source: SourceRef };
type IdentityConflictReason = 'different_names' | 'incomplete_name' | 'conflicting_patronymics' | 'conflicting_positions';
type IdentityConflict = { reason: IdentityConflictReason; members: (SourceRef & { slot: Slot })[] };
type GeographicDraft = SourceRef & { homeName: string; legacyOid: string; address: ReturnType<typeof mapPostalDraft> };

function addDuplicateIssues(refs: SourceRef[], field: 'legacyOid' | 'homeName', issues: Issue[], idField = '_id.$oid') {
  const index = new Map<string, SourceRef[]>();
  for (const source of refs) {
    const raw = source[field];
    if (!raw) continue;
    const key = field === 'homeName' ? normalizePartnerName(raw) : raw;
    const same = index.get(key) ?? [];
    same.push(source);
    index.set(key, same);
  }
  for (const group of index.values()) {
    if (group.length < 2) continue;
    for (const source of group) issues.push({
      ...source, field: field === 'legacyOid' ? idField : field, severity: 'error',
      code: field === 'legacyOid' ? code.duplicateOid : code.duplicateName,
    });
  }
}

function assessSourcePartnerEvidence(candidates: CandidateSource[], institutional: Set<string>, issues: Issue[]) {
  const byContact = new Map<string, CandidateSource[]>();
  for (const entry of candidates) {
    for (const key of entry.candidate.identity.contactKeys) {
      if (institutional.has(key)) continue;
      const group = byContact.get(key) ?? [];
      group.push(entry);
      byContact.set(key, group);
    }
  }
  const suppressed = new Set(institutional);
  const reported = new Set<string>();
  const groups = new Map<string, IdentityConflict>();
  function report(group: CandidateSource[], reason: IdentityConflictReason, issueCode: string, severity: Issue['severity']) {
    const members = group.map(({ source, candidate }) => ({ ...source, slot: candidate.slot }));
    const groupKey = [reason, ...members.map(member => member.row + ':' + member.slot)].join('/');
    groups.set(groupKey, { reason, members });
    for (const member of members) {
      const key = [member.row, member.slot, issueCode].join(':');
      if (reported.has(key)) continue;
      reported.add(key);
      const field = member.slot === 1 ? 'nameContact' : 'nameContact2';
      issues.push({ ...member, field, code: issueCode, severity });
    }
  }
  for (const [key, group] of byContact) {
    if (group.length < 2) continue;
    const names = new Set(group.map(({ candidate: { identity } }) => JSON.stringify([identity.firstName, identity.lastName])));
    if (names.size > 1) {
      suppressed.add(key);
      report(group, 'different_names', code.sharedContact, 'warning');
      continue;
    }
    const identity = group[0].candidate.identity;
    if (!identity.lastName || identity.firstName.endsWith('.') || identity.lastName.endsWith('.')) {
      suppressed.add(key);
      report(group, 'incomplete_name', code.ambiguousIdentity, 'error');
      continue;
    }
    const patronymics = new Set(group.map(({ candidate }) => candidate.identity.patronymic)
      .filter(name => name && !name.endsWith('.')));
    if (patronymics.size > 1) {
      suppressed.add(key);
      report(group, 'conflicting_patronymics', code.ambiguousIdentity, 'error');
      continue;
    }
    const positions = new Set(group.map(({ candidate: { partner } }) =>
      JSON.stringify([normalizePartnerName(partner.position), partner.affiliation]),
    ));
    if (positions.size > 1) report(group, 'conflicting_positions', code.position, 'warning');
  }
  for (const { candidate } of candidates) {
    candidate.identity.contactKeys = candidate.identity.contactKeys.filter(key => !suppressed.has(key));
  }
  return [...groups.values()];
}

interface HomesImportLimits {
  maxBytes: number;
  maxRecords: number;
  maxDepth: number;
}

export const defaultHomesImportLimits: Readonly<HomesImportLimits> = Object.freeze({
  maxBytes: 2 * 1024 * 1024,
  maxRecords: 1000,
  maxDepth: 16,
});

function fileFailure(error: string, totalRecords: number | null = null) {
  return {
    summary: {
      sourceValid: false, totalRecords, eligibleRecords: 0, validRecords: 0, invalidRecords: 0,
      excluded: [] as SourceRef[], epochAffectedHomes: [] as SourceRef[], epochOnlyHomes: [] as SourceRef[],
      blockingErrors: [{ code: error, severity: 'error' } as Issue], warnings: [] as Issue[],
    },
    diagnostics: { geographicDrafts: [] as GeographicDraft[], partnerIdentityConflicts: [] as IdentityConflict[] },
    partnerResolution: { partnerDrafts: [] as CandidateSource[], institutionalContactKeys: [] as string[],
      homeDrafts: [] as MappedImportHome[], sourceRows: [] as SourceRef[], homeContactOccurrences: new Map<string, string[]>() },
    mappedHomes: null,
  };
}

const homeImportId = legacyObjectId.shape.$oid;
const partnerImportId = z.string().regex(/^[A-Za-z0-9_-]{1,40}$/);
const databasePartnerId = z.number().int().min(1).max(2147483647);
const preparedDate = z.iso.datetime({ precision: 3 }).refine(value =>
  !value.startsWith('0000') && value !== '1970-01-01T00:00:00.000Z', { error: code.invalidDate });
const preparedAddress = z.strictObject(postalFields);
const homeContactTypes = Object.values(homeContactFields);
const partnerContactTypes = Object.values(partnerContactFields);
const nameComponent = /^(?:\p{L}\.|[\p{L}\p{M}]+(?:[-\u2010\u2011'\u2019][\p{L}\p{M}]+)*)$/u;
const preparedName = z.string().trim().normalize().max(50).regex(nameComponent);
const contactLimit = 128;
const homeContactList = z.array(z.strictObject({
  type: z.enum(homeContactTypes), content: contactText,
})).max(contactLimit * homeContactTypes.length).default([]);
const partnerContactList = z.array(z.strictObject({
  type: z.enum(partnerContactTypes), content: contactText,
})).max(contactLimit * partnerContactTypes.length).default([]);

const preparedHomeSchema = sourceFields.pick({
  homeName: true, officialName: true, isActive: true, noAddress: true, specialHome: true,
  acceptableForSchool: true, comment: true, infoNote: true,
}).extend({
  id: homeImportId,
  address: preparedAddress,
  contacts: homeContactList,
  outdatedNames: z.array(requiredText(500)).max(maxHomeHistory).default([]),
  updateDates: z.array(preparedDate).min(1).max(maxHomeHistory + 1),
});

const preparedPartnerSchema = z.strictObject({
  id: partnerImportId,
  existingPartnerId: databasePartnerId.optional(),
  firstName: preparedName,
  lastName: preparedName.nullish().transform(value => value ?? null),
  patronymic: preparedName.nullish().transform(value => value ?? null),
  position: requiredText(150),
  affiliation: z.literal([PARTNER_AFFILIATION.VOLUNTEER_COORDINATOR, PARTNER_AFFILIATION.HOME_REPRESENTATIVE]),
  dateOfStart: preparedDate,
  contacts: partnerContactList,
}).refine(partner => !partner.firstName.endsWith('.') || Boolean(partner.lastName || partner.patronymic), {
  error: code.ambiguousPartner, path: ['firstName'],
});

const maxPreparedLinks = defaultHomesImportLimits.maxRecords * 2;
const preparedEnvelope = z.strictObject({
  version: z.literal(1),
  homes: z.array(z.unknown()).min(1).max(defaultHomesImportLimits.maxRecords),
  partners: z.array(z.unknown()).max(maxPreparedLinks),
  relationships: z.array(z.strictObject({ homeId: homeImportId, partnerId: partnerImportId })).max(maxPreparedLinks),
  separations: z.array(z.strictObject({
    partnerId: partnerImportId,
    from: z.union([z.strictObject({ partnerId: partnerImportId }), z.strictObject({ existingPartnerId: databasePartnerId })]),
  })).max(10_000).default([]),
});

export const homesImportPackageSchema = preparedEnvelope.extend({
  homes: z.array(preparedHomeSchema).min(1).max(defaultHomesImportLimits.maxRecords),
  partners: z.array(preparedPartnerSchema).max(maxPreparedLinks),
});
export type HomesImportPackage = z.input<typeof homesImportPackageSchema>;

function mapPreparedContacts(contacts: { type: HomesImportContactType; content: string }[], issue: RowIssue, occurrences?: string[]) {
  const seen = new Set<string>();
  const totals = new Map<HomesImportContactType, number>();
  const mapped: ImportContact[] = [];
  for (const [index, { type, content }] of contacts.entries()) {
    const field = 'contacts.' + index;
    const total = (totals.get(type) ?? 0) + 1;
    totals.set(type, total);
    if (total > contactLimit) {
      issue(code.contactLength, field);
      continue;
    }
    const result = normalizeImportContact(type, content);
    if ('problem' in result) {
      issue(contactProblems[result.problem], field);
      continue;
    }
    const key = type + '/' + importContactKey(type, result.content);
    if (seen.has(key)) issue(code.duplicateContact, field, 'warning');
    else {
      mapped.push({ type, content: result.content, isRestricted: false });
      occurrences?.push(field);
    }
    seen.add(key);
  }
  return mapped;
}

function decodeHomesJson(input: string | Uint8Array, maxBytes: number) {
  if (typeof input === 'string' ? input.length > maxBytes || new TextEncoder().encode(input).length > maxBytes : input.byteLength > maxBytes) {
    return { error: 'IMPORT.FILE_TOO_LARGE' } as const;
  }
  let text: string;
  try {
    text = typeof input === 'string' ? input : new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(input);
  } catch {
    return { error: 'HOMES_IMPORT.INVALID_UTF8' } as const;
  }
  text = text.replace(/^\uFEFF/, '');
  try {
    return { text, source: JSON.parse(text) as unknown };
  } catch {
    return { error: 'IMPORT.INVALID_JSON' } as const;
  }
}

export function parseHomesImportPackage(input: string | Uint8Array) {
  const failed = (error: string, totalRecords: number | null = null) => ({
    ...fileFailure(error, totalRecords), homes: [], partners: [], relationships: [], separations: [],
  });
  const { maxBytes, maxRecords, maxDepth } = defaultHomesImportLimits;
  const decoded = decodeHomesJson(input, maxBytes);
  if (decoded.error) return failed(decoded.error);
  const structureIssue = inspectHomesImportJson(decoded.text, maxDepth);
  if (structureIssue) return failed(structureIssue);
  const rawHomes = (decoded.source as { homes?: unknown } | null)?.homes;
  const count = Array.isArray(rawHomes) ? rawHomes.length : null;
  if (!count && count !== null) return failed('IMPORT.EMPTY_ARRAY', count);
  if (count !== null && count > maxRecords) return failed('IMPORT.RECORD_LIMIT', count);
  const parsed = preparedEnvelope.safeParse(decoded.source);
  if (!parsed.success) return failed('HOMES_IMPORT.INVALID_PACKAGE', count);

  const { summary, diagnostics, partnerResolution } = fileFailure('HOMES_IMPORT.INVALID_PACKAGE', count);
  const issues: Issue[] = [];
  const { geographicDrafts } = diagnostics;
  const { sourceRows, homeContactOccurrences } = partnerResolution;
  const institutional = new Set<string>();
  const homes = parsed.data.homes.flatMap((entry, index) => {
    const raw = entry as { id?: unknown; homeName?: unknown; address?: unknown } | null;
    const legacyOid = homeImportId.safeParse(raw?.id).data ?? null;
    const homeName = homeNameSchema.safeParse(raw?.homeName).data ?? null;
    const ref = { row: index + 1, legacyOid, homeName };
    sourceRows.push(ref);
    const addressDraft = preparedAddress.safeParse(raw?.address);
    if (addressDraft.success && legacyOid && homeName) {
      geographicDrafts.push({ ...ref, legacyOid, homeName, address: mapPostalDraft(addressDraft.data) });
    }
    const issue: RowIssue = (code, field, severity = 'error') => issues.push({ ...ref, code, field, severity });
    const parsedHome = preparedHomeSchema.safeParse(entry);
    if (!parsedHome.success || !legacyOid) {
      if (!parsedHome.success) for (const problem of parsedHome.error.issues) {
        issue(problem.code === 'unrecognized_keys' ? code.field : knownCodes.has(problem.message) ? problem.message : code.invalidType,
          problem.path.join('.') || 'homes');
      }
      return [];
    }
    const { updateDates, contacts, outdatedNames, address, ...details } = parsedHome.data;
    const dates = [...new Set(updateDates)].sort().map(date => new Date(date));
    const mapped = mapHomeDetails(details, dates);
    if (!mapped.home) return [];
    const occurrences: string[] = [];
    const homeContacts = mapPreparedContacts(contacts, issue, occurrences);
    homeContactOccurrences.set(legacyOid, occurrences);
    for (const { type, content } of homeContacts) institutional.add(importContactKey(type, content));
    return [{ ...mapped, home: mapped.home, legacyOid, address: mapPostalDraft(address), homeContacts,
      outdatedNames: outdatedNames.map(officialName => ({ officialName })) }];
  });
  addDuplicateIssues(sourceRows, 'legacyOid', issues, 'id');
  addDuplicateIssues(sourceRows, 'homeName', issues);

  const partners = parsed.data.partners.flatMap((entry, index) => {
    const partner = preparedPartnerSchema.safeParse(entry);
    const issue: RowIssue = (code, field, severity = 'error') => issues.push({ code, severity,
      field: ['partners', index + 1, field].filter(Boolean).join('.') });
    if (!partner.success) {
      for (const problem of partner.error.issues) {
        issue(problem.code === 'unrecognized_keys' ? code.field : knownCodes.has(problem.message) ? problem.message : code.invalidType,
          problem.path.join('.'));
      }
      return [];
    }
    const { id, existingPartnerId, contacts, dateOfStart, ...details } = partner.data;
    return [{ id, existingPartnerId, contacts: mapPreparedContacts(contacts, issue), partner: {
      ...details, dateOfStart: new Date(dateOfStart), comment: null, isRestricted: false,
      causeOfRestriction: null, dateOfRestriction: null,
    } }];
  });
  const blockingErrors = issues.filter(issue => issue.severity === 'error');
  const invalidRows = new Set(blockingErrors.flatMap(issue => issue.row ?? []));
  return {
    summary: { ...summary, sourceValid: !blockingErrors.length, eligibleRecords: sourceRows.length,
      validRecords: sourceRows.length - invalidRows.size, invalidRecords: invalidRows.size,
      blockingErrors, warnings: issues.filter(issue => issue.severity === 'warning') },
    diagnostics,
    partnerResolution: { ...partnerResolution, institutionalContactKeys: [...institutional] },
    homes, partners, relationships: parsed.data.relationships, separations: parsed.data.separations,
  };
}

function parseHomesSource(input: string | Uint8Array, overrides: Partial<HomesImportLimits>, surnameClassifications: ReadonlySet<string>) {
  const { maxBytes, maxRecords, maxDepth } = { ...defaultHomesImportLimits, ...overrides };
  if ([maxBytes, maxRecords, maxDepth].some(limit => !Number.isSafeInteger(limit) || limit < 1)) {
    throw new RangeError('Homes import limits must be positive safe integers.');
  }
  if (typeof input === 'string' ? input.length > maxBytes || new TextEncoder().encode(input).length > maxBytes : input.byteLength > maxBytes) {
    return fileFailure('IMPORT.FILE_TOO_LARGE');
  }
  let text: string;
  try {
    text = typeof input === 'string' ? input : new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(input);
  } catch {
    return fileFailure('HOMES_IMPORT.INVALID_UTF8');
  }
  text = text.replace(/^\uFEFF/, '');
  let source: unknown;
  try {
    source = JSON.parse(text);
  } catch {
    return fileFailure('IMPORT.INVALID_JSON');
  }
  if (!Array.isArray(source)) return fileFailure('IMPORT.INVALID_ROOT');
  if (!source.length) return fileFailure('IMPORT.EMPTY_ARRAY', 0);
  if (source.length > maxRecords) return fileFailure('IMPORT.RECORD_LIMIT', source.length);
  const structureIssue = inspectHomesImportJson(text, maxDepth);
  if (structureIssue) return fileFailure(structureIssue, source.length);

  const eligible: SourceRef[] = [];
  const mappedHomes: MappedImportHome[] = [];
  const issues: Issue[] = [];
  const partners: CandidateSource[] = [];
  const postalDrafts: GeographicDraft[] = [];
  const institutional = new Set<string>();
  const homeContactOccurrences = new Map<string, string[]>();
  const epochAffectedHomes: SourceRef[] = [];
  const epochOnlyHomes: SourceRef[] = [];
  for (const [index, row] of source.entries()) {
    const raw = row as { homeName?: unknown; _id?: unknown; datesOfUpdates?: unknown; dateLastUpdate?: unknown } | null;
    const homeName = homeNameSchema.safeParse(raw?.homeName).data ?? null;
    const legacyOid = legacyObjectId.safeParse(raw?._id).data?.$oid ?? null;
    const ref = { row: index + 1, homeName, legacyOid };
    eligible.push(ref);
    if (homeName && legacyOid) {
      const postalSource = postalDraftSourceSchema.safeParse(row);
      if (postalSource.success) postalDrafts.push({ ...ref, homeName, legacyOid, address: mapPostalDraft(postalSource.data) });
    }
    const issue: RowIssue = (issueCode, field, severity = 'error', detail) =>
      issues.push({ ...ref, code: issueCode, severity, field, ...detail });
    const history = Array.isArray(raw?.datesOfUpdates) && raw.datesOfUpdates.length <= maxHomeHistory ? raw.datesOfUpdates : undefined;
    const { dates, invalidFields, sentinelFields } = normalizeHomeUpdateDates(history, raw?.dateLastUpdate);
    for (const field of invalidFields) issue(code.invalidDate, field);
    for (const field of sentinelFields) issue(code.epoch, field, 'warning');
    if (row && typeof row === 'object' && !Array.isArray(row) && !dates.length) issue(code.noDates, 'datesOfUpdates');
    if (sentinelFields.length) {
      epochAffectedHomes.push(ref);
      if (!dates.length && !invalidFields.length && (raw?.datesOfUpdates === undefined || history)) epochOnlyHomes.push(ref);
    }
    const parsed = homeRowSchema.safeParse(row);
    if (!parsed.success) {
      for (const problem of parsed.error.issues) {
        const first = problem.path[0];
        const field = typeof first === 'string' && validationFields.has(first) ? first : undefined;
        let issueCode: string = 'IMPORT.INVALID_ROW';
        if (problem.code === 'unrecognized_keys') issueCode = code.field;
        else if (field === '_id') issueCode = code.oid;
        else if (knownCodes.has(problem.message)) issueCode = problem.message;
        else if (field) issueCode = field in (row as object) ? code.invalidType : code.required;
        issues.push({ ...ref, ...(field && { field }), code: issueCode, severity: 'error' });
      }
      continue;
    }
    const contactOccurrences: string[] = [];
    const mapped = mapHomeSource(parsed.data, dates, issue, surnameClassifications, contactOccurrences);
    for (const candidate of mapped.partners) partners.push({ candidate, source: ref });
    for (const contact of mapped.homeContacts) institutional.add(importContactKey(contact.type, contact.content));
    if (mapped.home) {
      mappedHomes.push({ ...mapped, home: mapped.home });
      homeContactOccurrences.set(mapped.legacyOid, contactOccurrences);
    }
  }
  addDuplicateIssues(eligible, 'legacyOid', issues);
  addDuplicateIssues(eligible, 'homeName', issues);
  const duplicates = issues.filter(issue => issue.code === code.duplicateOid || issue.code === code.duplicateName);
  const duplicateRows = new Set(duplicates.map(issue => issue.row));
  const duplicateOids = new Set(duplicates.map(issue => issue.legacyOid));
  const geographicDrafts = postalDrafts.filter(draft => !duplicateRows.has(draft.row));
  const partnerDrafts = partners.filter(({ source }) => !duplicateRows.has(source.row));
  const partnerIdentityConflicts = assessSourcePartnerEvidence(partners, institutional, issues);
  if (!eligible.length) issues.push({ code: 'HOMES_IMPORT.NO_ELIGIBLE_RECORDS', severity: 'error' });
  const blockingErrors = issues.filter(issue => issue.severity === 'error');
  const invalidRecords = new Set(blockingErrors.flatMap(issue => issue.row ?? [])).size;
  return {
    summary: {
      sourceValid: !blockingErrors.length,
      totalRecords: source.length,
      eligibleRecords: eligible.length,
      validRecords: eligible.length - invalidRecords,
      invalidRecords,
      excluded: [] as SourceRef[],
      epochAffectedHomes,
      epochOnlyHomes,
      blockingErrors,
      warnings: issues.filter(issue => issue.severity === 'warning'),
    },
    diagnostics: { geographicDrafts, partnerIdentityConflicts },
    partnerResolution: { partnerDrafts, institutionalContactKeys: [...institutional].sort(),
      homeDrafts: mappedHomes.filter(home => !duplicateOids.has(home.legacyOid)), sourceRows: eligible, homeContactOccurrences },
    mappedHomes: blockingErrors.length ? null : mappedHomes,
  };
}

/** Report only summary. Mapped records contain contact values. */
export function parseHomesImportSource(input: string | Uint8Array, overrides: Partial<HomesImportLimits> = {}) {
  const { partnerResolution, ...parsed } = parseHomesSource(input, overrides, new Set());
  return parsed;
}

/** Internal partner-planning input. The caller verifies source-bound classifications before passing them here. */
export function prepareHomesPartnerResolutionSource(input: string | Uint8Array, surnameClassifications: ReadonlySet<string> = new Set()) {
  return parseHomesSource(input, {}, surnameClassifications);
}
