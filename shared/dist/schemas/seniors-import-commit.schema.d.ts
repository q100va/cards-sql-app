import { z } from 'zod';
export declare const seniorsImportCommitCountsSchema: z.ZodObject<{
    seniors: z.ZodNumber;
    mappings: z.ZodNumber;
}, z.core.$strict>;
export declare const seniorsImportCommitResponseSchema: z.ZodObject<{
    data: z.ZodObject<{
        receipt: z.ZodObject<{
            id: z.ZodUUID;
            actorUserId: z.ZodNumber;
            completedAt: z.ZodISODateTime;
            policyVersion: z.ZodNumber;
            recordCount: z.ZodNumber;
            outcome: z.ZodLiteral<"committed">;
            correlationId: z.ZodUUID;
            entityType: z.ZodLiteral<"seniors">;
        }, z.core.$strict>;
        counts: z.ZodObject<{
            seniors: z.ZodNumber;
            mappings: z.ZodNumber;
        }, z.core.$strict>;
        replayed: z.ZodBoolean;
    }, z.core.$strict>;
}, z.core.$strict>;
export declare const seniorsImportReceiptResponseSchema: z.ZodObject<{
    data: z.ZodObject<{
        receipt: z.ZodObject<{
            id: z.ZodUUID;
            actorUserId: z.ZodNumber;
            completedAt: z.ZodISODateTime;
            policyVersion: z.ZodNumber;
            recordCount: z.ZodNumber;
            outcome: z.ZodLiteral<"committed">;
            correlationId: z.ZodUUID;
            entityType: z.ZodLiteral<"seniors">;
        }, z.core.$strict>;
        counts: z.ZodObject<{
            seniors: z.ZodNumber;
            mappings: z.ZodNumber;
        }, z.core.$strict>;
    }, z.core.$strict>;
}, z.core.$strict>;
