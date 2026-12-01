import { z } from 'zod';

export const importIssueSchema = z.strictObject({
  row: z.number().int().positive().optional(),
  field: z.string().max(80).regex(/^\$?[A-Za-z_][A-Za-z0-9_]*(?:\.\$?[A-Za-z_][A-Za-z0-9_]*)*$/).optional(),
  code: z.string().max(80).regex(/^[A-Z][A-Z0-9_]*(?:\.[A-Z][A-Z0-9_]*)*$/),
  severity: z.enum(['error', 'warning']),
});

export const importSourceSummarySchema = z.strictObject({
  sourceValid: z.boolean(),
  totalRecords: z.number().int().nonnegative().nullable(),
  validRecords: z.number().int().nonnegative(),
  invalidRecords: z.number().int().nonnegative(),
  blockingErrors: z.array(importIssueSchema.extend({ severity: z.literal('error') })),
  warnings: z.array(importIssueSchema.extend({ severity: z.literal('warning') })),
});

export type ImportIssue = z.infer<typeof importIssueSchema>;
export type ImportSourceSummary = z.infer<typeof importSourceSummarySchema>;
