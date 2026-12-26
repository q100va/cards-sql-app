import { z } from 'zod';
import { contactType, nullableInt, positiveInt } from './common.schema.js';
import { checkToponymNameSchema } from './toponym.schema.js';
import { checkUserNameSchema } from './user.schema.js';
import { draftContactsSchema, instituteCategorySchema, instituteNameControlSchema, outdatingDataSchema, volunteerDraftSchema } from './volunteer.schema.js';
export const defaultVolunteersImportLimits = { maxRecords: 5_000, maxBytes: 10 * 1024 * 1024 };
const draft = volunteerDraftSchema.shape;
const historicalName = outdatingDataSchema.shape.names.unwrap().shape;
const text = z.string().refine(value => !/[\u0000\p{Cs}]/u.test(value), 'VOLUNTEERS_IMPORT.INVALID_TEXT');
const timestamp = z.iso.datetime({ offset: true }).refine(value => !value.startsWith('0000') && Number.isFinite(Date.parse(value)) &&
    !/\.\d{3}\d*[1-9]\d*(?:Z|[+-]\d{2}:\d{2})$/.test(value), 'VOLUNTEERS_IMPORT.INVALID_DATE');
const calendarDate = z.iso.date().refine(value => !value.startsWith('0000'), 'VOLUNTEERS_IMPORT.INVALID_DATE');
const millisecondsPerDay = 86_400_000;
function preparedText(input, validator) {
    // Form validators may trim, coerce or normalize. Prepared files must supply the validated value.
    return input.superRefine((value, ctx) => {
        const parsed = validator.safeParse(value);
        if (!parsed.success)
            ctx.addIssue({ code: 'custom', message: parsed.error.issues[0].message });
        else if (value !== parsed.data)
            ctx.addIssue({ code: 'custom', message: 'VOLUNTEERS_IMPORT.NORMALIZATION_REQUIRED' });
    });
}
const locationName = preparedText(text.nullable(), checkToponymNameSchema.shape.name.nullable());
const geography = z.strictObject({ country: locationName, region: locationName, district: locationName, locality: locationName });
const userName = preparedText(text, checkUserNameSchema.shape.userName);
const contact = z.strictObject({
    type: contactType.exclude(['telegram']),
    content: text.min(1).max(255),
    isRestricted: z.boolean(),
}).superRefine(({ type, content }, ctx) => {
    const parsed = draftContactsSchema.shape[type].element.safeParse(content);
    // The stored email format does not allow apostrophes, which Zod's email validator accepts.
    if (!parsed.success || (type === 'email' && content.includes("'"))) {
        ctx.addIssue({ code: 'custom', path: ['content'], message: 'FORM_VALIDATION.CONTACT.INVALID_CONTACT' });
    }
    else if (content !== parsed.data) {
        ctx.addIssue({ code: 'custom', path: ['content'], message: 'VOLUNTEERS_IMPORT.NORMALIZATION_REQUIRED' });
    }
});
const contactKey = ({ type, content }) => JSON.stringify([type, content]);
const outdatedName = z.strictObject({
    firstName: preparedText(text.max(255), historicalName.firstName),
    patronymic: preparedText(text.max(255).nullable(), historicalName.patronymic),
    lastName: preparedText(text.max(255).nullable(), historicalName.lastName),
});
const institute = z.strictObject({
    instituteName: preparedText(text, instituteNameControlSchema),
    category: instituteCategorySchema,
    isRestricted: z.boolean(),
    isDeletable: z.boolean(),
});
export const preparedVolunteerSchema = z.strictObject({
    sourceRow: positiveInt,
    mergedSourceRows: z.array(positiveInt).min(1).optional(),
    firstName: preparedText(text, draft.firstName),
    patronymic: preparedText(text.nullable(), draft.patronymic),
    lastName: preparedText(text.nullable(), draft.lastName),
    dateOfStart: timestamp,
    comment: preparedText(text.nullable(), draft.comment),
    isRestricted: draft.isRestricted,
    causeOfRestriction: preparedText(text.nullable(), draft.causeOfRestriction),
    dateOfRestriction: z.union([calendarDate, timestamp]).nullable(),
    dateOfRestrictionOnImport: z.literal(true).optional(),
    address: geography.extend({ countryId: nullableInt }).nullable(),
    manualGeography: geography.optional(),
    contacts: z.array(contact).min(1, 'FORM_VALIDATION.MIN_ONE_CONTACT'),
    outdatedNames: z.array(outdatedName),
    institutes: z.array(institute),
    // Resolve coordinators to VolunteerCooperation and publishers to VolunteerSubscription during import.
    coordinators: z.array(userName).min(1, 'VOLUNTEERS_IMPORT.COORDINATOR_REQUIRED'),
    publishers: z.array(userName),
}).superRefine((volunteer, ctx) => {
    const { dateOfStart, dateOfRestriction, dateOfRestrictionOnImport, isRestricted, causeOfRestriction } = volunteer;
    if (isRestricted !== (causeOfRestriction !== null)) {
        ctx.addIssue({ code: 'custom', path: ['causeOfRestriction'], message: 'VOLUNTEERS_IMPORT.INCONSISTENT_RESTRICTION' });
    }
    if (dateOfRestrictionOnImport && (!isRestricted || dateOfRestriction !== null)) {
        ctx.addIssue({ code: 'custom', path: ['dateOfRestrictionOnImport'], message: 'VOLUNTEERS_IMPORT.INCONSISTENT_RESTRICTION' });
    }
    else if (!dateOfRestrictionOnImport && isRestricted !== (dateOfRestriction !== null)) {
        ctx.addIssue({ code: 'custom', path: ['dateOfRestriction'], message: 'VOLUNTEERS_IMPORT.INCONSISTENT_RESTRICTION' });
    }
    if (dateOfRestriction !== null) {
        const start = Date.parse(dateOfStart);
        // A date-only restriction compares calendar days in UTC.
        const earliest = dateOfRestriction.length === 10 ? Math.floor(start / millisecondsPerDay) * millisecondsPerDay : start;
        if (Date.parse(dateOfRestriction) < earliest) {
            ctx.addIssue({ code: 'custom', path: ['dateOfRestriction'], message: 'VOLUNTEERS_IMPORT.RESTRICTION_BEFORE_START' });
        }
    }
    const { mergedSourceRows, sourceRow } = volunteer;
    if (mergedSourceRows && !mergedSourceRows.includes(sourceRow)) {
        ctx.addIssue({ code: 'custom', path: ['mergedSourceRows'], message: 'VOLUNTEERS_IMPORT.MISSING_RETAINED_ROW' });
    }
    const uniqueGroups = [
        ['mergedSourceRows', mergedSourceRows ?? [], 'VOLUNTEERS_IMPORT.DUPLICATE_SOURCE_ROW'],
        ['contacts', volunteer.contacts.map(contactKey), 'VOLUNTEERS_IMPORT.DUPLICATE_CONTACT'],
        ['institutes', volunteer.institutes.map(({ instituteName, category }) => JSON.stringify([instituteName, category])), 'VOLUNTEERS_IMPORT.DUPLICATE_INSTITUTE'],
        ['coordinators', volunteer.coordinators.map(name => name.toLowerCase()), 'VOLUNTEERS_IMPORT.DUPLICATE_USERNAME'],
        ['publishers', volunteer.publishers.map(name => name.toLowerCase()), 'VOLUNTEERS_IMPORT.DUPLICATE_USERNAME'],
    ];
    for (const [field, keys, message] of uniqueGroups) {
        const seen = new Set();
        for (const [index, key] of keys.entries()) {
            if (seen.has(key))
                ctx.addIssue({ code: 'custom', path: [field, index], message });
            seen.add(key);
        }
    }
});
export const volunteersImportPayloadSchema = z.array(preparedVolunteerSchema).min(1).max(defaultVolunteersImportLimits.maxRecords)
    .superRefine((volunteers, ctx) => {
    const retainedRows = new Set();
    const claimedRows = new Map();
    const contactOwners = new Map();
    for (const [index, { sourceRow, mergedSourceRows = [], contacts }] of volunteers.entries()) {
        if (retainedRows.has(sourceRow)) {
            ctx.addIssue({ code: 'custom', path: [index, 'sourceRow'], message: 'VOLUNTEERS_IMPORT.DUPLICATE_SOURCE_ROW' });
        }
        else if (claimedRows.has(sourceRow)) {
            ctx.addIssue({ code: 'custom', path: [index, 'sourceRow'], message: 'VOLUNTEERS_IMPORT.OVERLAPPING_SOURCE_ROWS' });
        }
        retainedRows.add(sourceRow);
        if (!claimedRows.has(sourceRow))
            claimedRows.set(sourceRow, index);
        for (const [position, row] of mergedSourceRows.entries()) {
            if (row === sourceRow)
                continue;
            const owner = claimedRows.get(row);
            if (owner === undefined)
                claimedRows.set(row, index);
            else if (owner !== index) {
                ctx.addIssue({ code: 'custom', path: [index, 'mergedSourceRows', position], message: 'VOLUNTEERS_IMPORT.OVERLAPPING_SOURCE_ROWS' });
            }
        }
        for (const [position, contact] of contacts.entries()) {
            const key = contactKey(contact);
            const owner = contactOwners.get(key);
            if (owner === undefined)
                contactOwners.set(key, index);
            else if (owner !== index) {
                ctx.addIssue({ code: 'custom', path: [index, 'contacts', position], message: 'VOLUNTEERS_IMPORT.DUPLICATE_CONTACT' });
            }
        }
    }
});
