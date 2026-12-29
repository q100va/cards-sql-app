import { z } from 'zod';
import { OCCASION_STATUS, OCCASION_TYPE } from '../constants/occasions.js';
import { ORDER_RECIPIENT_STATUS, ORDER_SOURCE, ORDER_STATUS } from '../constants/orders.js';
import { contactType } from './common.schema.js';
import { importConfirmationSchema } from './import.schema.js';
import { birthdayResultSchema } from './birthdays-import-commit.schema.js';
import { instituteCategorySchema } from './volunteer.schema.js';
import { defaultSeniorsImportLimits, seniorsImportIssuePageSize, seniorsImportPreviewQuerySchema } from './seniors-import-preview.schema.js';
export const birthdayLimits = { ...defaultSeniorsImportLimits, maxLinks: 50000, page: seniorsImportIssuePageSize };
export const birthdayOperations = ['IMPORT_ORDERS', 'ADD_NEW_OCCASION', 'ADD_NEW_RECIPIENT', 'ADD_NEW_ORDER'];
const count = z.int().nonnegative();
const text = z.string().max(255).regex(/^[^\0]*$/u);
const name = text.regex(/\S/);
const key = z.string().regex(/^[a-zA-Z0-9_.:-]{1,80}$/);
const date = z.iso.date();
const person = { firstName: name, lastName: name.nullable(), patronymic: name.nullable() };
const occasion = z.strictObject({
    type: z.literal(OCCASION_TYPE.BIRTHDAY), year: z.int().min(2022), month: z.int().min(1).max(12),
    status: z.enum(OCCASION_STATUS),
});
const details = {
    region: name, homeName: name, gender: name, noAddress: z.boolean(),
    personalNoAddress: z.boolean(), isReleased: z.boolean(),
};
const recipient = z.strictObject({
    recipientKey: key,
    seniorKey: z.strictObject({ ...person, homeName: name, birthDate: date }),
    fullNameSnapshot: name, daySnapshot: z.int().min(1).max(31).nullable(),
    monthSnapshot: z.int().min(1).max(12).nullable(), yearSnapshot: z.int().positive().nullable(),
    regionNameSnapshot: name, homeNameSnapshot: name, addressSnapshot: name, category: name,
    specialComment: text, acceptableForSchool: z.boolean(), plusAmount: count, isAbsent: z.boolean(),
    historicalDetails: z.strictObject(details).optional(),
});
const link = z.strictObject({
    recipientKey: key, homeName: name, recipientStatus: z.enum(ORDER_RECIPIENT_STATUS),
    historicalSnapshot: z.strictObject({
        ...details, address: name, fullName: name, birthDate: name, category: name, specialComment: text,
    }).optional(),
    residenceException: z.strictObject({
        type: name, approved: z.literal(true), orderDate: date.optional(), periodStart: date.optional(), periodEnd: date.optional(),
        verifiedStay: z.strictObject({ dateOfStart: date, dateOfExit: date.nullable() }).optional(),
    }).optional(),
});
const order = z.strictObject({
    orderKey: key, createdAt: z.iso.datetime({ offset: true }), orderDate: name, userName: name,
    volunteerKey: z.strictObject({ ...person, contactType, contact: name }),
    instituteKey: z.strictObject({ instituteName: name, category: instituteCategorySchema }).nullable(),
    historicalInstituteName: text.optional(), historicalInstituteCategory: text.optional(),
    amount: z.int().positive(), status: z.enum(ORDER_STATUS), source: z.enum(ORDER_SOURCE),
    comment: z.string().max(500).regex(/^[^\0]*$/u).nullable(),
    recipients: z.array(link).min(1).max(birthdayLimits.maxRecords),
});
export const birthdayPackageSchema = z.strictObject({
    recipientsFile: z.strictObject({ occasion, recipients: z.array(recipient).min(1).max(birthdayLimits.maxRecords) }),
    ordersFile: z.strictObject({ occasion, orders: z.array(order).min(1).max(birthdayLimits.maxRecords) }),
});
export const birthdayQuerySchema = seniorsImportPreviewQuerySchema;
const issue = z.strictObject({
    code: z.enum(['invalid', 'limit', 'occasion', 'duplicate', 'dangling', 'repeated', 'amount', 'plus', 'home',
        'region', 'senior', 'sameSenior', 'contact', 'user', 'institute', 'snapshot', 'partial', 'unverified', 'existingOrder', 'existingLinks']),
    orderKey: key.optional(), recipientKey: key.optional(), field: z.string().optional(),
    stored: count.optional(), calculated: count.optional(),
});
export const birthdayPreviewResponseSchema = z.strictObject({
    data: z.strictObject({
        ready: z.boolean(), classification: z.enum(['new', 'present', 'partial', 'conflict']),
        eligibleForConfirmation: z.boolean(), confirmation: importConfirmationSchema.optional(),
        completed: birthdayResultSchema.optional(),
        databaseChecked: z.boolean(),
        counts: z.strictObject({ recipients: count, orders: count, links: count, eligiblePluses: count,
            sources: z.record(z.string(), count), existingRecipients: count, existingOrders: count }),
        issues: z.array(issue).max(birthdayLimits.page),
        pagination: z.strictObject({ offset: count, limit: count, total: count }),
    }),
});
