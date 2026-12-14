import { z } from 'zod';
import { importReceiptSchema } from './import.schema.js';
const count = z.number().int().nonnegative();
const receipt = importReceiptSchema.extend({ entityType: z.literal('homes') });
export const homesImportCommitCountsSchema = z.strictObject({
    homes: count, addresses: count, homeContacts: count, outdatedNames: count, updateDates: count,
    newPartners: count, reusedPartners: count, partnerContacts: count, coordinations: count,
    homeSearchRows: count, partnerSearchRows: count, exclusions: count,
});
const result = z.strictObject({ receipt, counts: homesImportCommitCountsSchema });
export const homesImportCommitResponseSchema = z.strictObject({ data: result.extend({ replayed: z.boolean() }) });
export const homesImportReceiptResponseSchema = z.strictObject({ data: result });
