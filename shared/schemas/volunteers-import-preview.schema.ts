import { z } from 'zod';
import { positiveInt } from './common.schema.js';
import { importConfirmationSchema, importIssueSchema } from './import.schema.js';
import { seniorsImportIssuePageSize, seniorsImportPreviewQuerySchema } from './seniors-import-preview.schema.js';

export const volunteersImportIssuePageSize = seniorsImportIssuePageSize;
export const volunteersImportPreviewQuerySchema = seniorsImportPreviewQuerySchema;
export const volunteersImportMaxJsonDepth = 16;

const count = z.number().int().nonnegative();
export const volunteersImportPreviewResponseSchema = z.strictObject({ data: z.strictObject({
  sourceValid: z.boolean(),
  databaseValidation: z.enum(['not_checked', 'passed', 'failed']),
  counts: z.strictObject({
    totalRecords: count.nullable(), addresses: count, resolvedAddresses: count, contacts: count,
    outdatedNames: count, institutes: count, coordinations: count, resolvedCoordinations: count,
    subscriptions: count, resolvedSubscriptions: count, manualGeographies: count.describe('Batch rows requiring manual geography acknowledgement.'),
    eligibleRecords: count, blockingIssues: count, warnings: count,
  }),
  issues: z.array(importIssueSchema.extend({ sourceRow: positiveInt.optional(), item: positiveInt.optional(), message: z.string().max(220) })),
  pagination: z.strictObject({ issues: z.strictObject({ offset: count, limit: z.literal(volunteersImportIssuePageSize), total: count }) }),
  eligibleForConfirmation: z.boolean(),
  confirmation: importConfirmationSchema.optional(),
}) });

export type VolunteersImportPreviewResponse = z.infer<typeof volunteersImportPreviewResponseSchema>;
