import { z } from 'zod';
import { positiveInt } from './common.schema.js';
import { importReceiptSchema } from './import.schema.js';

const count = z.number().int().nonnegative();
const receipt = importReceiptSchema.extend({ entityType: z.literal('volunteers') });

export const volunteersImportCommitCountsSchema = z.strictObject({
  volunteers: positiveInt,
  addresses: count,
  contacts: positiveInt,
  outdatedNames: count,
  institutes: count,
  coordinations: positiveInt,
  subscriptions: count,
  activeSearches: positiveInt,
  restrictedSearches: count,
  manualGeographies: count,
  volunteerMappings: positiveInt,
  instituteMappings: count,
});

export const volunteersImportMappingsSchema = z.strictObject({
  volunteers: z.array(z.strictObject({
    sourceRow: positiveInt,
    volunteerId: positiveInt,
  })).min(1),
  institutes: z.array(z.strictObject({
    sourceRow: positiveInt,
    instituteIndex: count.describe('Zero-based institute position in the retained source row.'),
    instituteId: positiveInt,
  })),
});

const result = z.strictObject({ receipt, counts: volunteersImportCommitCountsSchema, mappings: volunteersImportMappingsSchema });
export const volunteersImportCommitResponseSchema = z.strictObject({ data: result.extend({ replayed: z.boolean() }) });
export const volunteersImportReceiptResponseSchema = z.strictObject({ data: result });

export type VolunteersImportCommitCounts = z.infer<typeof volunteersImportCommitCountsSchema>;
export type VolunteersImportMappings = z.infer<typeof volunteersImportMappingsSchema>;
export type VolunteersImportCommitResponse = z.infer<typeof volunteersImportCommitResponseSchema>;
export type VolunteersImportReceiptResponse = z.infer<typeof volunteersImportReceiptResponseSchema>;
