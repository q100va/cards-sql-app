import { z } from 'zod';
export declare const birthdayCommitCountsSchema: z.ZodObject<{
    recipients: z.ZodInt;
    orders: z.ZodInt;
    links: z.ZodInt;
    eligiblePluses: z.ZodInt;
}, z.core.$strict>;
export declare const birthdayResultSchema: z.ZodObject<{
    receipt: z.ZodObject<{
        id: z.ZodUUID;
        actorUserId: z.ZodNumber;
        completedAt: z.ZodISODateTime;
        policyVersion: z.ZodNumber;
        recordCount: z.ZodNumber;
        outcome: z.ZodLiteral<"committed">;
        correlationId: z.ZodUUID;
        entityType: z.ZodLiteral<"birthdays">;
    }, z.core.$strict>;
    counts: z.ZodObject<{
        recipients: z.ZodInt;
        orders: z.ZodInt;
        links: z.ZodInt;
        eligiblePluses: z.ZodInt;
    }, z.core.$strict>;
}, z.core.$strict>;
export declare const birthdayCommitResponseSchema: z.ZodObject<{
    data: z.ZodObject<{
        receipt: z.ZodObject<{
            id: z.ZodUUID;
            actorUserId: z.ZodNumber;
            completedAt: z.ZodISODateTime;
            policyVersion: z.ZodNumber;
            recordCount: z.ZodNumber;
            outcome: z.ZodLiteral<"committed">;
            correlationId: z.ZodUUID;
            entityType: z.ZodLiteral<"birthdays">;
        }, z.core.$strict>;
        counts: z.ZodObject<{
            recipients: z.ZodInt;
            orders: z.ZodInt;
            links: z.ZodInt;
            eligiblePluses: z.ZodInt;
        }, z.core.$strict>;
        replayed: z.ZodBoolean;
    }, z.core.$strict>;
}, z.core.$strict>;
export declare const birthdayReceiptResponseSchema: z.ZodObject<{
    data: z.ZodObject<{
        receipt: z.ZodObject<{
            id: z.ZodUUID;
            actorUserId: z.ZodNumber;
            completedAt: z.ZodISODateTime;
            policyVersion: z.ZodNumber;
            recordCount: z.ZodNumber;
            outcome: z.ZodLiteral<"committed">;
            correlationId: z.ZodUUID;
            entityType: z.ZodLiteral<"birthdays">;
        }, z.core.$strict>;
        counts: z.ZodObject<{
            recipients: z.ZodInt;
            orders: z.ZodInt;
            links: z.ZodInt;
            eligiblePluses: z.ZodInt;
        }, z.core.$strict>;
    }, z.core.$strict>;
}, z.core.$strict>;
export type BirthdayResult = z.infer<typeof birthdayResultSchema>;
