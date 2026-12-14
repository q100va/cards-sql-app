import { z } from 'zod';
import { contactValues, homeContactFields, importContactKey, normalizeImportContact, partnerContactFields, } from '../import/homes-import-contacts.js';
import { homeRestrictionDate, mongoHomeDateSchema, normalizeHomeUpdateDates } from '../import/homes-import-dates.js';
import { inspectHomesImportJson } from '../import/homes-import-json.js';
import { normalizePartnerName, parseHomePartner } from '../import/homes-import-partners.js';
const excludedNames = new Set(['ВИШНЕВКА', 'НОВЫЙ_СВЕТ', 'ПЕЛАГЕЕВКА', 'СТРЕЛКОВОЕ']);
const countryId = 143;
const slots = [1, 2];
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
};
const knownCodes = new Set(Object.values(code));
const unsafeIdentity = /[\p{Cc}\p{Cf}\p{Cs}]/u;
const unsafeText = /[\u0000\p{Cs}]/u;
const normalizedString = z.string().transform(value => value.trim().normalize('NFC'));
function requiredText(max, unsafe = unsafeIdentity) {
    return normalizedString.pipe(z.string().min(1, { error: code.required }).max(max, { error: code.length })
        .refine(value => !unsafe.test(value), { error: code.text }));
}
function nullableText(max, unsafe = unsafeText) {
    return normalizedString.pipe(z.string().max(max, { error: code.length }).refine(value => !unsafe.test(value), { error: code.text })).nullish().transform(value => value || null);
}
const legacyObjectId = z.strictObject({
    $oid: z.string().regex(/^[a-f0-9]{24}$/i, { error: code.oid }).transform(value => value.toLowerCase()),
});
const homeNameSchema = requiredText(50);
const contactText = z.string().max(4096, { error: code.contactLength });
const optionalContact = z.union([contactText, z.array(contactText).max(128, { error: code.contactLength })]).nullish();
const partnerFields = Object.keys(partnerContactFields);
const homeFields = Object.keys(homeContactFields);
const homeContactShape = Object.fromEntries(homeFields.map(field => [field, optionalContact]));
const partnerContactShape = Object.fromEntries(partnerFields.flatMap(field => [
    [field, optionalContact], [field + '2', optionalContact],
]));
const postalFields = {
    countryId: z.literal(countryId, { error: code.country }).optional(),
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
const validationFields = new Set(Object.keys(legacyHomeSourceSchema.shape));
const contactProblems = { invalid: code.invalidContact, idn: code.idn, model: code.contactModel, length: code.contactLength };
function mappedContacts(type, source, field, issue, occurrences) {
    const values = contactValues(type, source);
    const seen = new Set();
    const contacts = [];
    if (values.filter(Boolean).length > 128) {
        issue(code.contactLength, field);
        return contacts;
    }
    for (const [index, value] of values.entries()) {
        if (!value)
            continue;
        const path = values.length > 1 ? field + '.' + index : field;
        const result = normalizeImportContact(type, value);
        if ('problem' in result) {
            issue(contactProblems[result.problem], path);
            continue;
        }
        const key = importContactKey(type, result.content);
        if (seen.has(key))
            issue(code.duplicateContact, path, 'warning');
        else {
            contacts.push({ type, content: result.content, isRestricted: false });
            occurrences?.push(path);
        }
        seen.add(key);
    }
    return contacts;
}
function mapPartner(source, slot, earliest, issue, approvedSecondComponent) {
    const nameField = slot === 1 ? 'nameContact' : 'nameContact2';
    const sourceName = source[nameField];
    const contacts = partnerFields.flatMap(baseField => {
        const field = slot === 1 ? baseField : (baseField + '2');
        const value = source[field];
        const type = partnerContactFields[baseField];
        if (!sourceName && contactValues(type, value).some(Boolean))
            issue(code.orphanContact, field, 'error', { slot });
        return mappedContacts(type, value, field, (issueCode, path, severity) => issue(issueCode, path, severity, { slot }));
    });
    if (!sourceName)
        return null;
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
            isRestricted: false,
            causeOfRestriction: null,
            dateOfRestriction: null,
        },
        contacts,
    };
}
function mapPostalDraft(source) {
    return {
        isRestricted: false, isRecoverable: true, countryId,
        postalCode: source.postalCode, postalAddressPart: source.postalAddressPart, postalName: source.postalName,
        region: source.region, district: source.district, locality: source.locality,
    };
}
function mapHomeSource(source, dates, issue, surnameClassifications, contactOccurrences) {
    const legacyOid = source._id.$oid;
    const [earliest] = dates;
    const latest = dates.at(-1);
    const homeContacts = homeFields.flatMap(field => mappedContacts(homeContactFields[field], source[field], field, issue, contactOccurrences));
    if (contactValues('otherContact', source.contact).some(Boolean))
        issue(code.unmapped, 'contact');
    const partners = slots.map(slot => mapPartner(source, slot, earliest, issue, surnameClassifications.has(`${legacyOid}/${slot}`) ? 'lastName' : undefined)).filter(partner => partner !== null);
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
        isClose: false,
        dateOfClose: null,
    } : null;
    return {
        legacyOid,
        home,
        address: mapPostalDraft(source),
        homeContacts,
        outdatedNames: source.oldName ? [{ officialName: source.oldName }] : [],
        updateDates: dates.map(date => ({ date, userId: 1, isLatest: date === latest })),
        partners,
        coordinations: partners.map(({ slot }) => ({
            legacyOid, slot, isRestricted: false, isRecoverable: true,
        })),
    };
}
function addDuplicateIssues(refs, field, issues) {
    const index = new Map();
    for (const source of refs) {
        const raw = source[field];
        if (!raw)
            continue;
        const key = field === 'homeName' ? normalizePartnerName(raw) : raw;
        const same = index.get(key) ?? [];
        same.push(source);
        index.set(key, same);
    }
    for (const group of index.values()) {
        if (group.length < 2)
            continue;
        for (const source of group)
            issues.push({
                ...source, field: field === 'legacyOid' ? '_id.$oid' : field, severity: 'error',
                code: field === 'legacyOid' ? code.duplicateOid : code.duplicateName,
            });
    }
}
function assessSourcePartnerEvidence(candidates, institutional, issues) {
    const byContact = new Map();
    for (const entry of candidates) {
        for (const key of entry.candidate.identity.contactKeys) {
            if (institutional.has(key))
                continue;
            const group = byContact.get(key) ?? [];
            group.push(entry);
            byContact.set(key, group);
        }
    }
    const suppressed = new Set(institutional);
    const reported = new Set();
    const groups = new Map();
    function report(group, reason, issueCode, severity) {
        const members = group.map(({ source, candidate }) => ({ ...source, slot: candidate.slot }));
        const groupKey = [reason, ...members.map(member => member.row + ':' + member.slot)].join('/');
        groups.set(groupKey, { reason, members });
        for (const member of members) {
            const key = [member.row, member.slot, issueCode].join(':');
            if (reported.has(key))
                continue;
            reported.add(key);
            const field = member.slot === 1 ? 'nameContact' : 'nameContact2';
            issues.push({ ...member, field, code: issueCode, severity });
        }
    }
    for (const [key, group] of byContact) {
        if (group.length < 2)
            continue;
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
        const positions = new Set(group.map(({ candidate: { partner } }) => JSON.stringify([normalizePartnerName(partner.position), partner.affiliation])));
        if (positions.size > 1)
            report(group, 'conflicting_positions', code.position, 'warning');
    }
    for (const { candidate } of candidates) {
        candidate.identity.contactKeys = candidate.identity.contactKeys.filter(key => !suppressed.has(key));
    }
    return [...groups.values()];
}
export const defaultHomesImportLimits = Object.freeze({
    maxBytes: 2 * 1024 * 1024,
    maxRecords: 1000,
    maxDepth: 16,
});
function fileFailure(error, totalRecords = null) {
    return {
        summary: {
            sourceValid: false, totalRecords, eligibleRecords: 0, validRecords: 0, invalidRecords: 0,
            excluded: [], epochAffectedHomes: [], epochOnlyHomes: [],
            blockingErrors: [{ code: error, severity: 'error' }], warnings: [],
        },
        diagnostics: { geographicDrafts: [], partnerIdentityConflicts: [] },
        partnerResolution: { partnerDrafts: [], institutionalContactKeys: [],
            homeDrafts: [], sourceRows: [], homeContactOccurrences: new Map() },
        mappedHomes: null,
    };
}
function parseHomesSource(input, overrides, surnameClassifications) {
    const { maxBytes, maxRecords, maxDepth } = { ...defaultHomesImportLimits, ...overrides };
    if ([maxBytes, maxRecords, maxDepth].some(limit => !Number.isSafeInteger(limit) || limit < 1)) {
        throw new RangeError('Homes import limits must be positive safe integers.');
    }
    if (typeof input === 'string' ? input.length > maxBytes || new TextEncoder().encode(input).length > maxBytes : input.byteLength > maxBytes) {
        return fileFailure('IMPORT.FILE_TOO_LARGE');
    }
    let text;
    try {
        text = typeof input === 'string' ? input : new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(input);
    }
    catch {
        return fileFailure('HOMES_IMPORT.INVALID_UTF8');
    }
    text = text.replace(/^\uFEFF/, '');
    let source;
    try {
        source = JSON.parse(text);
    }
    catch {
        return fileFailure('IMPORT.INVALID_JSON');
    }
    if (!Array.isArray(source))
        return fileFailure('IMPORT.INVALID_ROOT');
    if (!source.length)
        return fileFailure('IMPORT.EMPTY_ARRAY', 0);
    if (source.length > maxRecords)
        return fileFailure('IMPORT.RECORD_LIMIT', source.length);
    const structureIssue = inspectHomesImportJson(text, maxDepth);
    if (structureIssue)
        return fileFailure(structureIssue, source.length);
    const excluded = [];
    const eligible = [];
    const mappedHomes = [];
    const issues = [];
    const partners = [];
    const postalDrafts = [];
    const institutional = new Set();
    const homeContactOccurrences = new Map();
    const epochAffectedHomes = [];
    const epochOnlyHomes = [];
    for (const [index, row] of source.entries()) {
        const raw = row;
        const homeName = homeNameSchema.safeParse(raw?.homeName).data ?? null;
        const legacyOid = legacyObjectId.safeParse(raw?._id).data?.$oid ?? null;
        const ref = { row: index + 1, homeName, legacyOid };
        if (homeName && excludedNames.has(homeName)) {
            excluded.push(ref);
            continue;
        }
        eligible.push(ref);
        if (homeName && legacyOid) {
            const postalSource = postalDraftSourceSchema.safeParse(row);
            if (postalSource.success)
                postalDrafts.push({ ...ref, homeName, legacyOid, address: mapPostalDraft(postalSource.data) });
        }
        const issue = (issueCode, field, severity = 'error', detail) => issues.push({ ...ref, code: issueCode, severity, field, ...detail });
        const history = Array.isArray(raw?.datesOfUpdates) && raw.datesOfUpdates.length <= maxHomeHistory ? raw.datesOfUpdates : undefined;
        const { dates, invalidFields, sentinelFields } = normalizeHomeUpdateDates(history, raw?.dateLastUpdate);
        for (const field of invalidFields)
            issue(code.invalidDate, field);
        for (const field of sentinelFields)
            issue(code.epoch, field, 'warning');
        if (row && typeof row === 'object' && !Array.isArray(row) && !dates.length)
            issue(code.noDates, 'datesOfUpdates');
        if (sentinelFields.length) {
            epochAffectedHomes.push(ref);
            if (!dates.length && !invalidFields.length && (raw?.datesOfUpdates === undefined || history))
                epochOnlyHomes.push(ref);
        }
        const parsed = homeRowSchema.safeParse(row);
        if (!parsed.success) {
            for (const problem of parsed.error.issues) {
                const first = problem.path[0];
                const field = typeof first === 'string' && validationFields.has(first) ? first : undefined;
                let issueCode = 'IMPORT.INVALID_ROW';
                if (problem.code === 'unrecognized_keys')
                    issueCode = code.field;
                else if (field === '_id')
                    issueCode = code.oid;
                else if (knownCodes.has(problem.message))
                    issueCode = problem.message;
                else if (field)
                    issueCode = field in row ? code.invalidType : code.required;
                issues.push({ ...ref, ...(field && { field }), code: issueCode, severity: 'error' });
            }
            continue;
        }
        const contactOccurrences = [];
        const mapped = mapHomeSource(parsed.data, dates, issue, surnameClassifications, contactOccurrences);
        for (const candidate of mapped.partners)
            partners.push({ candidate, source: ref });
        for (const contact of mapped.homeContacts)
            institutional.add(importContactKey(contact.type, contact.content));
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
    if (!eligible.length)
        issues.push({ code: 'HOMES_IMPORT.NO_ELIGIBLE_RECORDS', severity: 'error' });
    const blockingErrors = issues.filter(issue => issue.severity === 'error');
    const invalidRecords = new Set(blockingErrors.flatMap(issue => issue.row ?? [])).size;
    return {
        summary: {
            sourceValid: !blockingErrors.length,
            totalRecords: source.length,
            eligibleRecords: eligible.length,
            validRecords: eligible.length - invalidRecords,
            invalidRecords,
            excluded,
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
export function parseHomesImportSource(input, overrides = {}) {
    const { partnerResolution, ...parsed } = parseHomesSource(input, overrides, new Set());
    return parsed;
}
/** Internal partner-planning input. The caller verifies source-bound classifications before passing them here. */
export function prepareHomesPartnerResolutionSource(input, surnameClassifications = new Set()) {
    return parseHomesSource(input, {}, surnameClassifications);
}
