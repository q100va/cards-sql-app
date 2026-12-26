import { z } from 'zod';
export declare const volunteersImportIssuePageSize = 25;
export declare const volunteersImportPreviewQuerySchema: z.ZodObject<{
    issueOffset: z.ZodDefault<z.ZodPipe<z.ZodString, z.ZodTransform<number, string>>>;
}, z.core.$strict>;
export declare const volunteersImportMaxJsonDepth = 16;
export declare const volunteersImportPreviewResponseSchema: z.ZodObject<{
    data: z.ZodObject<{
        sourceValid: z.ZodBoolean;
        databaseValidation: z.ZodEnum<{
            not_checked: "not_checked";
            passed: "passed";
            failed: "failed";
        }>;
        counts: z.ZodObject<{
            totalRecords: z.ZodNullable<z.ZodNumber>;
            addresses: z.ZodNumber;
            resolvedAddresses: z.ZodNumber;
            contacts: z.ZodNumber;
            outdatedNames: z.ZodNumber;
            institutes: z.ZodNumber;
            coordinations: z.ZodNumber;
            resolvedCoordinations: z.ZodNumber;
            subscriptions: z.ZodNumber;
            resolvedSubscriptions: z.ZodNumber;
            manualGeographies: z.ZodNumber;
            eligibleRecords: z.ZodNumber;
            blockingIssues: z.ZodNumber;
            warnings: z.ZodNumber;
        }, z.core.$strict>;
        issues: z.ZodArray<z.ZodObject<{
            row: z.ZodOptional<z.ZodNumber>;
            field: z.ZodOptional<z.ZodString>;
            code: z.ZodString;
            severity: z.ZodEnum<{
                error: "error";
                warning: "warning";
            }>;
            sourceRow: z.ZodOptional<z.ZodNumber>;
            item: z.ZodOptional<z.ZodNumber>;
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
export type VolunteersImportPreviewResponse = z.infer<typeof volunteersImportPreviewResponseSchema>;
