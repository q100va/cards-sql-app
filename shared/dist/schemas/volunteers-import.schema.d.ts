import { z } from 'zod';
export declare const defaultVolunteersImportLimits: {
    maxRecords: number;
    maxBytes: number;
};
export declare const preparedVolunteerSchema: z.ZodObject<{
    sourceRow: z.ZodNumber;
    mergedSourceRows: z.ZodOptional<z.ZodArray<z.ZodNumber>>;
    firstName: z.ZodType<string, unknown, z.core.$ZodTypeInternals<string, unknown>>;
    patronymic: z.ZodType<string | null, unknown, z.core.$ZodTypeInternals<string | null, unknown>>;
    lastName: z.ZodType<string | null, unknown, z.core.$ZodTypeInternals<string | null, unknown>>;
    dateOfStart: z.ZodISODateTime;
    comment: z.ZodType<string | null, unknown, z.core.$ZodTypeInternals<string | null, unknown>>;
    isRestricted: z.ZodBoolean;
    causeOfRestriction: z.ZodType<string | null, unknown, z.core.$ZodTypeInternals<string | null, unknown>>;
    dateOfRestriction: z.ZodNullable<z.ZodUnion<readonly [z.ZodISODate, z.ZodISODateTime]>>;
    dateOfRestrictionOnImport: z.ZodOptional<z.ZodLiteral<true>>;
    address: z.ZodNullable<z.ZodObject<{
        country: z.ZodType<string | null, unknown, z.core.$ZodTypeInternals<string | null, unknown>>;
        region: z.ZodType<string | null, unknown, z.core.$ZodTypeInternals<string | null, unknown>>;
        district: z.ZodType<string | null, unknown, z.core.$ZodTypeInternals<string | null, unknown>>;
        locality: z.ZodType<string | null, unknown, z.core.$ZodTypeInternals<string | null, unknown>>;
        countryId: z.ZodNullable<z.ZodNumber>;
    }, z.core.$strict>>;
    manualGeography: z.ZodOptional<z.ZodObject<{
        country: z.ZodType<string | null, unknown, z.core.$ZodTypeInternals<string | null, unknown>>;
        region: z.ZodType<string | null, unknown, z.core.$ZodTypeInternals<string | null, unknown>>;
        district: z.ZodType<string | null, unknown, z.core.$ZodTypeInternals<string | null, unknown>>;
        locality: z.ZodType<string | null, unknown, z.core.$ZodTypeInternals<string | null, unknown>>;
    }, z.core.$strict>>;
    contacts: z.ZodArray<z.ZodObject<{
        type: z.ZodEnum<{
            email: "email";
            phoneNumber: "phoneNumber";
            whatsApp: "whatsApp";
            telegramNickname: "telegramNickname";
            telegramId: "telegramId";
            telegramPhoneNumber: "telegramPhoneNumber";
            vKontakte: "vKontakte";
            instagram: "instagram";
            facebook: "facebook";
            website: "website";
            otherContact: "otherContact";
        }>;
        content: z.ZodString;
        isRestricted: z.ZodBoolean;
    }, z.core.$strict>>;
    outdatedNames: z.ZodArray<z.ZodObject<{
        firstName: z.ZodType<string, unknown, z.core.$ZodTypeInternals<string, unknown>>;
        patronymic: z.ZodType<string | null, unknown, z.core.$ZodTypeInternals<string | null, unknown>>;
        lastName: z.ZodType<string | null, unknown, z.core.$ZodTypeInternals<string | null, unknown>>;
    }, z.core.$strict>>;
    institutes: z.ZodArray<z.ZodObject<{
        instituteName: z.ZodType<string, unknown, z.core.$ZodTypeInternals<string, unknown>>;
        category: z.ZodUnion<readonly [z.ZodLiteral<1>, z.ZodLiteral<2>, z.ZodLiteral<3>, z.ZodLiteral<4>, z.ZodLiteral<5>, z.ZodLiteral<6>, z.ZodLiteral<7>, z.ZodLiteral<8>, z.ZodLiteral<9>, z.ZodLiteral<10>, z.ZodLiteral<11>, z.ZodLiteral<12>]>;
        isRestricted: z.ZodBoolean;
        isDeletable: z.ZodBoolean;
    }, z.core.$strict>>;
    coordinators: z.ZodArray<z.ZodType<string, unknown, z.core.$ZodTypeInternals<string, unknown>>>;
    publishers: z.ZodArray<z.ZodType<string, unknown, z.core.$ZodTypeInternals<string, unknown>>>;
}, z.core.$strict>;
export declare const volunteersImportPayloadSchema: z.ZodArray<z.ZodObject<{
    sourceRow: z.ZodNumber;
    mergedSourceRows: z.ZodOptional<z.ZodArray<z.ZodNumber>>;
    firstName: z.ZodType<string, unknown, z.core.$ZodTypeInternals<string, unknown>>;
    patronymic: z.ZodType<string | null, unknown, z.core.$ZodTypeInternals<string | null, unknown>>;
    lastName: z.ZodType<string | null, unknown, z.core.$ZodTypeInternals<string | null, unknown>>;
    dateOfStart: z.ZodISODateTime;
    comment: z.ZodType<string | null, unknown, z.core.$ZodTypeInternals<string | null, unknown>>;
    isRestricted: z.ZodBoolean;
    causeOfRestriction: z.ZodType<string | null, unknown, z.core.$ZodTypeInternals<string | null, unknown>>;
    dateOfRestriction: z.ZodNullable<z.ZodUnion<readonly [z.ZodISODate, z.ZodISODateTime]>>;
    dateOfRestrictionOnImport: z.ZodOptional<z.ZodLiteral<true>>;
    address: z.ZodNullable<z.ZodObject<{
        country: z.ZodType<string | null, unknown, z.core.$ZodTypeInternals<string | null, unknown>>;
        region: z.ZodType<string | null, unknown, z.core.$ZodTypeInternals<string | null, unknown>>;
        district: z.ZodType<string | null, unknown, z.core.$ZodTypeInternals<string | null, unknown>>;
        locality: z.ZodType<string | null, unknown, z.core.$ZodTypeInternals<string | null, unknown>>;
        countryId: z.ZodNullable<z.ZodNumber>;
    }, z.core.$strict>>;
    manualGeography: z.ZodOptional<z.ZodObject<{
        country: z.ZodType<string | null, unknown, z.core.$ZodTypeInternals<string | null, unknown>>;
        region: z.ZodType<string | null, unknown, z.core.$ZodTypeInternals<string | null, unknown>>;
        district: z.ZodType<string | null, unknown, z.core.$ZodTypeInternals<string | null, unknown>>;
        locality: z.ZodType<string | null, unknown, z.core.$ZodTypeInternals<string | null, unknown>>;
    }, z.core.$strict>>;
    contacts: z.ZodArray<z.ZodObject<{
        type: z.ZodEnum<{
            email: "email";
            phoneNumber: "phoneNumber";
            whatsApp: "whatsApp";
            telegramNickname: "telegramNickname";
            telegramId: "telegramId";
            telegramPhoneNumber: "telegramPhoneNumber";
            vKontakte: "vKontakte";
            instagram: "instagram";
            facebook: "facebook";
            website: "website";
            otherContact: "otherContact";
        }>;
        content: z.ZodString;
        isRestricted: z.ZodBoolean;
    }, z.core.$strict>>;
    outdatedNames: z.ZodArray<z.ZodObject<{
        firstName: z.ZodType<string, unknown, z.core.$ZodTypeInternals<string, unknown>>;
        patronymic: z.ZodType<string | null, unknown, z.core.$ZodTypeInternals<string | null, unknown>>;
        lastName: z.ZodType<string | null, unknown, z.core.$ZodTypeInternals<string | null, unknown>>;
    }, z.core.$strict>>;
    institutes: z.ZodArray<z.ZodObject<{
        instituteName: z.ZodType<string, unknown, z.core.$ZodTypeInternals<string, unknown>>;
        category: z.ZodUnion<readonly [z.ZodLiteral<1>, z.ZodLiteral<2>, z.ZodLiteral<3>, z.ZodLiteral<4>, z.ZodLiteral<5>, z.ZodLiteral<6>, z.ZodLiteral<7>, z.ZodLiteral<8>, z.ZodLiteral<9>, z.ZodLiteral<10>, z.ZodLiteral<11>, z.ZodLiteral<12>]>;
        isRestricted: z.ZodBoolean;
        isDeletable: z.ZodBoolean;
    }, z.core.$strict>>;
    coordinators: z.ZodArray<z.ZodType<string, unknown, z.core.$ZodTypeInternals<string, unknown>>>;
    publishers: z.ZodArray<z.ZodType<string, unknown, z.core.$ZodTypeInternals<string, unknown>>>;
}, z.core.$strict>>;
export type PreparedVolunteer = z.infer<typeof preparedVolunteerSchema>;
export type VolunteersImportPayload = z.infer<typeof volunteersImportPayloadSchema>;
