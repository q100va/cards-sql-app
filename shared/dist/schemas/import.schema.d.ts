import { z } from 'zod';
export declare const importIssueSchema: z.ZodObject<{
    row: z.ZodOptional<z.ZodNumber>;
    field: z.ZodOptional<z.ZodString>;
    code: z.ZodString;
    severity: z.ZodEnum<{
        error: "error";
        warning: "warning";
    }>;
}, z.core.$strict>;
export declare const importSourceSummarySchema: z.ZodObject<{
    sourceValid: z.ZodBoolean;
    totalRecords: z.ZodNullable<z.ZodNumber>;
    validRecords: z.ZodNumber;
    invalidRecords: z.ZodNumber;
    blockingErrors: z.ZodArray<z.ZodObject<{
        row: z.ZodOptional<z.ZodNumber>;
        field: z.ZodOptional<z.ZodString>;
        code: z.ZodString;
        severity: z.ZodLiteral<"error">;
    }, z.core.$strict>>;
    warnings: z.ZodArray<z.ZodObject<{
        row: z.ZodOptional<z.ZodNumber>;
        field: z.ZodOptional<z.ZodString>;
        code: z.ZodString;
        severity: z.ZodLiteral<"warning">;
    }, z.core.$strict>>;
}, z.core.$strict>;
export type ImportIssue = z.infer<typeof importIssueSchema>;
export type ImportSourceSummary = z.infer<typeof importSourceSummarySchema>;
