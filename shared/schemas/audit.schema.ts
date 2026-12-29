import { z } from 'zod';
import { homesImportCommitCountsSchema } from './homes-import-commit.schema.js';
import { birthdayCommitCountsSchema } from './birthdays-import-commit.schema.js';
import { importReceiptSchema } from './import.schema.js';
import { seniorsImportCommitCountsSchema } from './seniors-import-commit.schema.js';
import { volunteersImportCommitCountsSchema } from './volunteers-import-commit.schema.js';

export const auditActionSchema = z.enum([
  'create',
  'update',
  'delete',
  'auth',
]);

export const auditQuerySchema = z
  .object({
    model: z
      .string()
      .trim()
      .min(1)
      .max(64)
      .optional(),

    entityId: z
      .string()
      .trim()
      .min(1)
      .max(64)
      .optional(),

    action: auditActionSchema.optional(),

    correlationId: z
      .string()
      .trim()
      .min(1)
      .max(128)
      .optional(),

    userId: z.coerce
      .number()
      .int()
      .positive()
      .optional(),

    from: z.coerce
      .date()
      .optional(),

    to: z.coerce
      .date()
      .optional(),

    limit: z.coerce
      .number()
      .int()
      .min(1)
      .max(100)
      .default(10),

    offset: z.coerce
      .number()
      .int()
      .min(0)
      .default(0),
  })
  .strict();

// Diff:
// - create: { after: Record<string, unknown> }
// - delete: { before: Record<string, unknown> }
// - update: { changed: Record<string, [unknown, unknown]> }
// - auth: { event: string, reason?: string, details?: Record<string, unknown> }

export const auditDiffCreateSchema = z
  .object({
    after: z.record(
      z.string(),
      z.unknown(),
    ),
  })
  .strict();

export const auditDiffDeleteSchema = z
  .object({
    before: z.record(
      z.string(),
      z.unknown(),
    ),
  })
  .strict();

export const auditDiffUpdateSchema = z
  .object({
    changed: z.record(
      z.string(),
      z.tuple([
        z.unknown(),
        z.unknown(),
      ]),
    ),
  })
  .strict();

export const auditDiffAuthSchema = z
  .object({
    event: z
      .string()
      .trim()
      .min(1)
      .refine(event => event !== 'import_completed'),

    reason: z
      .string()
      .trim()
      .min(1)
      .optional(),

    details: z
      .record(
        z.string(),
        z.unknown(),
      )
      .optional(),
  })
  .strict();

const completion = {
  event: z.literal('import_completed'),
  outcome: importReceiptSchema.shape.outcome,
  recordCount: z.number().int().nonnegative(),
};
const detailedCompletion = { ...completion, policyVersion: importReceiptSchema.shape.policyVersion };

export const auditDiffImportSchema = z.discriminatedUnion('entityType', [
  z.strictObject({ ...completion, entityType: z.literal('users') }),
  z.strictObject({ ...detailedCompletion, entityType: z.literal('homes'), counts: homesImportCommitCountsSchema }),
  z.strictObject({ ...detailedCompletion, entityType: z.literal('seniors'), counts: seniorsImportCommitCountsSchema }),
  z.strictObject({ ...detailedCompletion, entityType: z.literal('birthdays'), counts: birthdayCommitCountsSchema }),
  z.strictObject({ ...detailedCompletion, entityType: z.literal('volunteers'), counts: volunteersImportCommitCountsSchema }),
]).refine(diff => {
  switch (diff.entityType) {
    case 'users': return true;
    case 'homes': return diff.recordCount === diff.counts.homes;
    case 'seniors': return diff.recordCount === diff.counts.seniors;
    case 'birthdays': return diff.recordCount === diff.counts.recipients;
    case 'volunteers': return diff.recordCount === diff.counts.volunteers;
  }
}, { path: ['recordCount'], message: 'Import total must match the entity count' });

export type AuditImportDiff = z.infer<typeof auditDiffImportSchema>;

export const auditDiffSchema = z.union([
  auditDiffImportSchema,
  auditDiffCreateSchema,
  auditDiffDeleteSchema,
  auditDiffUpdateSchema,
  auditDiffAuthSchema,
]);

export const auditItemSchema = z
  .object({
    id: z.union([
      z.string(),
      z.number(),
    ]),

    action: auditActionSchema,

    model: z
      .string()
      .trim()
      .min(1)
      .max(64),

    entityId: z
      .string()
      .trim()
      .max(64)
      .nullable(),

    diff: auditDiffSchema,

    actorUserId: z
      .number()
      .int()
      .positive()
      .nullable(),

    correlationId: z
      .string()
      .trim()
      .max(128)
      .nullable(),

    ip: z
      .string()
      .trim()
      .max(64)
      .nullable(),

    userAgent: z
      .string()
      .trim()
      .nullable(),

    createdAt: z.coerce.date(),
  })
  .strict()
  .refine(({ model, action, diff }) => 'entityType' in diff
    ? model === 'import_receipts' && action === 'create'
    : model !== 'import_receipts', { path: ['diff'], message: 'Invalid import audit record' });

export const auditPageSchema = z
  .object({
    rows: z.array(
      auditItemSchema,
    ),
    count: z
      .number()
      .int()
      .nonnegative(),
  })
  .strict();

export type AuditItem =
  z.infer<typeof auditItemSchema>;

export type AuditPage =
  z.infer<typeof auditPageSchema>;
