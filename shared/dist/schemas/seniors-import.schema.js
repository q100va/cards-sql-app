import { z } from 'zod';
import { nonEmptyTrimMax } from './common.schema.js';
import { seniorDraftSchema, seniorImportPhotoLinkSchema } from './senior.schema.js';
const draft = seniorDraftSchema.shape;
const identityText = z.string().refine(value => !/[\p{Cc}\p{Cf}\p{Cs}]/u.test(value), 'SENIORS_IMPORT.INVALID_TEXT');
const nullableText = z.string().refine(value => !/[\u0000\p{Cs}]/u.test(value), 'SENIORS_IMPORT.INVALID_TEXT').nullish();
const dateOnly = z.iso.date().refine(value => !value.startsWith('0000'), 'SENIORS_IMPORT.INVALID_DATE');
// Sequelize DATE uses JavaScript dates, which preserve milliseconds.
const utcTimestamp = z.iso.datetime().refine(value => !value.startsWith('0000') && Number.isFinite(Date.parse(value)) &&
    !/\.\d{3}\d*[1-9]\d*Z$/.test(value), 'SENIORS_IMPORT.INVALID_DATE');
const legacyObjectId = z.string().length(24).regex(/^[0-9a-f]{24}$/i, 'SENIORS_IMPORT.INVALID_OBJECT_ID').toLowerCase();
function preparedText(input, field) {
    return input.transform((value, ctx) => {
        const parsed = field.safeParse(value);
        if (parsed.success)
            return parsed.data;
        ctx.addIssue({ code: 'custom', message: parsed.error.issues[0].message });
        return z.NEVER;
    });
}
export const preparedSeniorSchema = z.strictObject({
    legacyIds: z.array(legacyObjectId).min(1),
    region: preparedText(identityText, nonEmptyTrimMax(200, 'SENIORS_IMPORT.FIELD_LENGTH')),
    homeName: preparedText(identityText, nonEmptyTrimMax(50, 'SENIORS_IMPORT.FIELD_LENGTH')),
    firstName: preparedText(identityText, draft.firstName),
    lastName: preparedText(identityText.nullish(), draft.lastName),
    patronymic: preparedText(identityText.nullish(), draft.patronymic),
    birthDate: dateOnly.nullable().default(null),
    gender: draft.gender,
    confirmedFirstName: draft.confirmedFirstName.default(false),
    confirmedLastName: draft.confirmedLastName.default(false),
    confirmedPatronymic: draft.confirmedPatronymic.default(false),
    confirmedBirthDate: draft.confirmedBirthDate.default(false),
    personalNoAddr: draft.personalNoAddr.default(false),
    infoNote: preparedText(nullableText, draft.infoNote),
    kindergarten: preparedText(nullableText, draft.kindergarten),
    teacher: preparedText(nullableText, draft.teacher),
    veteran: preparedText(nullableText, draft.veteran),
    childOfWar: preparedText(nullableText, draft.childOfWar),
    profession: preparedText(nullableText, draft.profession),
    honoraryStatus: preparedText(nullableText, draft.honoraryStatus),
    interests: preparedText(nullableText, draft.interests),
    orthodoxBeliever: preparedText(nullableText, draft.orthodoxBeliever),
    comment: preparedText(nullableText, draft.comment),
    photoLink: preparedText(nullableText, seniorImportPhotoLinkSchema),
    dateOfConsent: dateOnly.nullable().default(null),
    dateOfStart: utcTimestamp,
    dateOfExit: utcTimestamp.nullable().default(null),
    isRestricted: draft.isRestricted,
    causeOfRestriction: preparedText(nullableText, draft.causeOfRestriction),
    dateOfRestriction: utcTimestamp.nullable().default(null),
    spouseId: z.null().default(null),
}).superRefine((senior, ctx) => {
    for (const field of ['causeOfRestriction', 'dateOfRestriction']) {
        if (senior.isRestricted !== (senior[field] !== null)) {
            ctx.addIssue({ code: 'custom', path: [field], message: 'SENIORS_IMPORT.INCONSISTENT_RESTRICTION' });
        }
    }
    if (senior.confirmedBirthDate && senior.birthDate === null) {
        ctx.addIssue({ code: 'custom', path: ['confirmedBirthDate'], message: 'SENIORS_IMPORT.BIRTH_DATE_REQUIRED' });
    }
    if (senior.dateOfExit && Date.parse(senior.dateOfExit) < Date.parse(senior.dateOfStart)) {
        ctx.addIssue({ code: 'custom', path: ['dateOfExit'], message: 'SENIORS_IMPORT.EXIT_BEFORE_START' });
    }
});
export const seniorsImportPayloadSchema = z.array(preparedSeniorSchema).min(1).superRefine((seniors, ctx) => {
    const seen = new Set();
    for (const [rowIndex, senior] of seniors.entries()) {
        for (const [idIndex, legacyId] of senior.legacyIds.entries()) {
            if (seen.has(legacyId)) {
                ctx.addIssue({ code: 'custom', path: [rowIndex, 'legacyIds', idIndex], message: 'SENIORS_IMPORT.DUPLICATE_LEGACY_ID' });
            }
            seen.add(legacyId);
        }
    }
});
