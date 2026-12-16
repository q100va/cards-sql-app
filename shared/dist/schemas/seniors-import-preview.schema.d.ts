import { z } from 'zod';
export declare const defaultSeniorsImportLimits: {
    maxBytes: number;
    maxRecords: number;
    maxDepth: number;
};
export declare const seniorsImportIssuePageSize = 25;
export declare const seniorsImportPreviewQuerySchema: z.ZodObject<{
    issueOffset: z.ZodDefault<z.ZodPipe<z.ZodString, z.ZodTransform<number, string>>>;
}, z.core.$strict>;
export declare const seniorsImportPreviewResponseSchema: z.ZodObject<{
    data: z.ZodObject<{
        sourceValid: z.ZodBoolean;
        databaseValidation: z.ZodEnum<{
            not_checked: "not_checked";
            passed: "passed";
            failed: "failed";
        }>;
        counts: z.ZodObject<{
            totalRecords: z.ZodNullable<z.ZodNumber>;
            legacyIds: z.ZodNumber;
            resolvedRecords: z.ZodNumber;
            resolvedHomes: z.ZodNumber;
            eligibleRecords: z.ZodNumber;
        }, z.core.$strict>;
        issues: z.ZodArray<z.ZodObject<{
            row: z.ZodOptional<z.ZodNumber>;
            field: z.ZodOptional<z.ZodString>;
            code: z.ZodString;
            severity: z.ZodLiteral<"error">;
            message: z.ZodString;
        }, z.core.$strict>>;
        pagination: z.ZodObject<{
            issues: z.ZodObject<{
                offset: z.ZodNumber;
                limit: z.ZodLiteral<25>;
                total: z.ZodNumber;
            }, z.core.$strict>;
        }, z.core.$strict>;
        eligibleForConfirmation: z.ZodBoolean;
        confirmation: z.ZodOptional<z.ZodObject<{
            token: z.ZodString;
            expiresAt: z.ZodISODateTime;
        }, z.core.$strict>>;
    }, z.core.$strict>;
}, z.core.$strict>;
