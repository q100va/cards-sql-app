import { z } from 'zod';
import { importReceiptSchema } from './import.schema.js';

const positive = z.int().positive();
export const birthdayCommitCountsSchema = z.strictObject({
  recipients: positive, orders: positive, links: positive, eligiblePluses: z.int().nonnegative(),
});
export const birthdayResultSchema = z.strictObject({
  receipt: importReceiptSchema.extend({ entityType: z.literal('birthdays') }), counts: birthdayCommitCountsSchema,
});
export const birthdayCommitResponseSchema = z.strictObject({ data: birthdayResultSchema.extend({ replayed: z.boolean() }) });
export const birthdayReceiptResponseSchema = z.strictObject({ data: birthdayResultSchema });
export type BirthdayResult = z.infer<typeof birthdayResultSchema>;
