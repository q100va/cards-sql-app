import { z } from 'zod';
export declare const mongoHomeDateSchema: z.ZodObject<{
    $date: z.ZodUnion<readonly [z.ZodString, z.ZodObject<{
        $numberLong: z.ZodString;
    }, z.core.$strict>]>;
}, z.core.$strict>;
export declare function normalizeHomeUpdateDates(history: unknown[] | undefined, lastUpdate: unknown): {
    dates: Date[];
    invalidFields: string[];
    sentinelFields: string[];
};
export declare function homeRestrictionDate(latestUpdate: Date): Date;
