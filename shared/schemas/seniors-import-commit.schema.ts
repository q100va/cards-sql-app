import { z } from 'zod';
import { importReceiptSchema } from './import.schema.js';

const count = z.number().int().positive();
const receipt = importReceiptSchema.extend({ entityType: z.literal('seniors') });

export const seniorsImportCommitCountsSchema = z.strictObject({ seniors: count, mappings: count });

const result = z.strictObject({ receipt, counts: seniorsImportCommitCountsSchema });
export const seniorsImportCommitResponseSchema = z.strictObject({ data: result.extend({ replayed: z.boolean() }) });
export const seniorsImportReceiptResponseSchema = z.strictObject({ data: result });
