import { z } from 'zod';
import { importConfirmationSchema, importIssueSchema } from './import.schema.js';
export const defaultSeniorsImportLimits = { maxBytes: 10 * 1024 * 1024, maxRecords: 5_000, maxDepth: 16 };
export const seniorsImportIssuePageSize = 25;
export const seniorsImportPreviewQuerySchema = z.strictObject({
    issueOffset: z.string().regex(/^(?:0|[1-9]\d{0,8})$/).transform(Number).default(0),
});
const count = z.number().int().nonnegative();
export const seniorsImportPreviewResponseSchema = z.strictObject({ data: z.strictObject({
        sourceValid: z.boolean(),
        databaseValidation: z.enum(['not_checked', 'passed', 'failed']),
        counts: z.strictObject({
            totalRecords: count.nullable(), legacyIds: count, resolvedRecords: count, resolvedHomes: count, eligibleRecords: count,
        }),
        issues: z.array(importIssueSchema.extend({ severity: z.literal('error'), message: z.string().max(220) })),
        pagination: z.strictObject({ issues: z.strictObject({ offset: count, limit: z.literal(seniorsImportIssuePageSize), total: count }) }),
        eligibleForConfirmation: z.boolean(),
        confirmation: importConfirmationSchema.optional(),
    }) });
