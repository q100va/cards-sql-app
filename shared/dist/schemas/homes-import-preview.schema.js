import { z } from 'zod';
import { importConfirmationSchema } from './import.schema.js';
const count = z.number().int().nonnegative();
const id = z.number().int().positive();
const storedText = (maxLength) => z.string().refine(value => [...value].length <= maxLength).meta({ maxLength });
const reference = z.strictObject({ row: id, homeName: z.string().max(50).nullable(),
    legacyOid: z.string().regex(/^[a-f0-9]{24}$/).nullable(), slot: z.union([z.literal(1), z.literal(2)]).optional() });
const hierarchy = z.strictObject({ countryId: id.nullable(), regionId: id.nullable(), districtId: id.nullable(), localityId: id.nullable() });
const checks = z.enum(['resolved', 'unresolved', 'skipped']);
const checkStates = z.strictObject({ countryId: checks, region: checks, district: checks, locality: checks, fullPostalAddress: checks });
const contacts = z.array(z.strictObject({ field: z.string().max(80).optional(),
    type: z.string().max(40), masked: z.literal('••••') }));
const page = z.strictObject({ offset: count, limit: id, total: count });
const issue = z.strictObject({
    code: z.string().max(100).regex(/^[A-Z][A-Z0-9_]*(?:\.[A-Z][A-Z0-9_]*)*$/), severity: z.enum(['error', 'warning']),
    message: z.string().max(220), field: z.string().max(100).nullable(), members: z.array(reference), memberCount: count,
    existingPartnerIds: z.array(id), existingPartnerCount: count.optional(), candidateCount: count.optional(),
    geographicCandidates: z.array(z.strictObject({ id, name: storedText(255), isRestricted: z.boolean(), parentId: id.nullable() })).optional(),
    existingHomeIds: z.array(id).optional(), expectedHierarchy: hierarchy.optional(),
    reason: z.string().max(100).optional(), fields: z.array(z.string().max(80)).optional(),
    selectedSource: reference.optional(), requestedPartnerId: id.nullable().optional(), length: count.optional(), limit: count.optional(),
});
const offset = z.string().regex(/^(?:0|[1-9]\d{0,8})$/).transform(Number).default(0);
export const homesImportPreviewQuerySchema = z.strictObject({ homeOffset: offset, partnerOffset: offset, issueOffset: offset });
export const homesImportPreviewResponseSchema = z.strictObject({ data: z.strictObject({
        source: z.strictObject({ sourceValid: z.boolean(), totalRecords: count.nullable(), eligibleRecords: count,
            validRecords: count, invalidRecords: count, activeHomes: count, restrictedHomes: count,
            unresolvedRecords: count, eligibleForWriteRecords: count, ineligibleForWriteRecords: count, exclusions: z.array(reference) }),
        databaseValidation: z.enum(['not_checked', 'passed', 'failed']), geographicDraftsChecked: count, partnerSlotsChecked: count,
        counts: z.strictObject({ homes: count, addresses: count, homeContacts: count, outdatedNames: count, updateDates: count,
            partners: count, newPartners: count, reusedPartners: count, partnerContacts: count, coordinations: count }),
        homes: z.array(z.strictObject({ source: reference, isRestricted: z.boolean().nullable(),
            geography: z.strictObject({ status: checks, checks: checkStates, path: z.strictObject({ countryId: id,
                    region: z.string(), district: z.string(), locality: z.string() }).nullable(), references: hierarchy.nullable(),
                fullPostalAddress: storedText(255).nullable(), isRestricted: z.boolean().nullable() }), contacts,
            outdatedNames: z.array(z.string().max(500)), updateDates: z.array(z.strictObject({ date: z.iso.datetime(), isLatest: z.boolean() })),
            firstUpdate: z.iso.datetime().nullable(), lastUpdate: z.iso.datetime().nullable() })),
        partners: z.array(z.strictObject({ key: z.string().max(50), existingPartnerId: id.nullable(),
            decision: z.enum(['reviewed', 'automatic', 'new']), needsReview: z.boolean(), members: z.array(reference),
            homeLinks: z.array(z.strictObject({ legacyOid: z.string().regex(/^[a-f0-9]{24}$/), slots: z.array(z.union([z.literal(1), z.literal(2)])) })),
            selectedPositionSource: reference.nullable(), position: storedText(150).nullable(), affiliation: id.nullable(), contacts })),
        blockingIssues: z.array(issue), warnings: z.array(issue),
        issueTotals: z.array(z.strictObject({ code: z.string(), severity: z.enum(['error', 'warning']), count })),
        pagination: z.strictObject({ homes: page, partners: page, blockingIssues: page, warnings: page }),
        eligibleForConfirmation: z.boolean(), confirmation: importConfirmationSchema.optional(),
    }) });
