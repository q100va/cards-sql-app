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

export const importConfirmationSchema = z.strictObject({
  token: z.string().max(1024).regex(/^cards-import-v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/),
  expiresAt: z.iso.datetime(),
});

export const importReceiptSchema = z.strictObject({
  id: z.uuid(),
  entityType: z.string().regex(/^[a-z][a-z0-9-]{0,31}$/),
  actorUserId: z.number().int().positive(),
  completedAt: z.iso.datetime(),
  policyVersion: z.number().int().positive(),
  recordCount: z.number().int().positive(),
  outcome: z.literal('committed'),
  correlationId: z.uuid(),
});

export const importReceiptResponseSchema = z.strictObject({ data: importReceiptSchema });
export type ImportReceipt = z.infer<typeof importReceiptSchema>;
