import { z } from 'zod';
export declare const birthdayLimits: {
    maxLinks: number;
    page: number;
    maxBytes: number;
    maxRecords: number;
    maxDepth: number;
};
export declare const birthdayOperations: string[];
export declare const birthdayPackageSchema: z.ZodObject<{
    recipientsFile: z.ZodObject<{
        occasion: z.ZodObject<{
            type: z.ZodLiteral<1>;
            year: z.ZodInt;
            month: z.ZodInt;
            status: z.ZodEnum<Readonly<{
                OPEN: 1;
                CLOSED: 2;
            }>>;
        }, z.core.$strict>;
        recipients: z.ZodArray<z.ZodObject<{
            recipientKey: z.ZodString;
            seniorKey: z.ZodObject<{
                homeName: z.ZodString;
                birthDate: z.ZodISODate;
                firstName: z.ZodString;
                lastName: z.ZodNullable<z.ZodString>;
                patronymic: z.ZodNullable<z.ZodString>;
            }, z.core.$strict>;
            fullNameSnapshot: z.ZodString;
            daySnapshot: z.ZodNullable<z.ZodInt>;
            monthSnapshot: z.ZodNullable<z.ZodInt>;
            yearSnapshot: z.ZodNullable<z.ZodInt>;
            regionNameSnapshot: z.ZodString;
            homeNameSnapshot: z.ZodString;
            addressSnapshot: z.ZodString;
            category: z.ZodString;
            specialComment: z.ZodString;
            acceptableForSchool: z.ZodBoolean;
            plusAmount: z.ZodInt;
            isAbsent: z.ZodBoolean;
            historicalDetails: z.ZodOptional<z.ZodObject<{
                region: z.ZodString;
                homeName: z.ZodString;
                gender: z.ZodString;
                noAddress: z.ZodBoolean;
                personalNoAddress: z.ZodBoolean;
                isReleased: z.ZodBoolean;
            }, z.core.$strict>>;
        }, z.core.$strict>>;
    }, z.core.$strict>;
    ordersFile: z.ZodObject<{
        occasion: z.ZodObject<{
            type: z.ZodLiteral<1>;
            year: z.ZodInt;
            month: z.ZodInt;
            status: z.ZodEnum<Readonly<{
                OPEN: 1;
                CLOSED: 2;
            }>>;
        }, z.core.$strict>;
        orders: z.ZodArray<z.ZodObject<{
            orderKey: z.ZodString;
            createdAt: z.ZodISODateTime;
            orderDate: z.ZodString;
            userName: z.ZodString;
            volunteerKey: z.ZodObject<{
                contactType: z.ZodEnum<{
                    email: "email";
                    phoneNumber: "phoneNumber";
                    whatsApp: "whatsApp";
                    telegram: "telegram";
                    telegramNickname: "telegramNickname";
                    telegramId: "telegramId";
                    telegramPhoneNumber: "telegramPhoneNumber";
                    vKontakte: "vKontakte";
                    instagram: "instagram";
                    facebook: "facebook";
                    website: "website";
                    otherContact: "otherContact";
                }>;
                contact: z.ZodString;
                firstName: z.ZodString;
                lastName: z.ZodNullable<z.ZodString>;
                patronymic: z.ZodNullable<z.ZodString>;
            }, z.core.$strict>;
            instituteKey: z.ZodNullable<z.ZodObject<{
                instituteName: z.ZodString;
                category: z.ZodUnion<readonly [z.ZodLiteral<1>, z.ZodLiteral<2>, z.ZodLiteral<3>, z.ZodLiteral<4>, z.ZodLiteral<5>, z.ZodLiteral<6>, z.ZodLiteral<7>, z.ZodLiteral<8>, z.ZodLiteral<9>, z.ZodLiteral<10>, z.ZodLiteral<11>, z.ZodLiteral<12>]>;
            }, z.core.$strict>>;
            historicalInstituteName: z.ZodOptional<z.ZodString>;
            historicalInstituteCategory: z.ZodOptional<z.ZodString>;
            amount: z.ZodInt;
            status: z.ZodEnum<{
                readonly PENDING: 1;
                readonly ACCEPTED: 2;
                readonly RETURNED: 3;
                readonly OVERDUE: 4;
            }>;
            source: z.ZodEnum<{
                readonly SUBSCRIPTION: 1;
                readonly WEBSITE: 2;
                readonly VK: 3;
                readonly TELEGRAM: 4;
                readonly INSTAGRAM: 5;
                readonly DOBRORU: 6;
                readonly INFLUENCER: 7;
                readonly OTHER: 8;
            }>;
            comment: z.ZodNullable<z.ZodString>;
            recipients: z.ZodArray<z.ZodObject<{
                recipientKey: z.ZodString;
                homeName: z.ZodString;
                recipientStatus: z.ZodEnum<{
                    readonly PRESENT: 1;
                    readonly ABSENT: 2;
                    readonly DELETED: 3;
                }>;
                historicalSnapshot: z.ZodOptional<z.ZodObject<{
                    address: z.ZodString;
                    fullName: z.ZodString;
                    birthDate: z.ZodString;
                    category: z.ZodString;
                    specialComment: z.ZodString;
                    region: z.ZodString;
                    homeName: z.ZodString;
                    gender: z.ZodString;
                    noAddress: z.ZodBoolean;
                    personalNoAddress: z.ZodBoolean;
                    isReleased: z.ZodBoolean;
                }, z.core.$strict>>;
                residenceException: z.ZodOptional<z.ZodObject<{
                    type: z.ZodString;
                    approved: z.ZodLiteral<true>;
                    orderDate: z.ZodOptional<z.ZodISODate>;
                    periodStart: z.ZodOptional<z.ZodISODate>;
                    periodEnd: z.ZodOptional<z.ZodISODate>;
                    verifiedStay: z.ZodOptional<z.ZodObject<{
                        dateOfStart: z.ZodISODate;
                        dateOfExit: z.ZodNullable<z.ZodISODate>;
                    }, z.core.$strict>>;
                }, z.core.$strict>>;
            }, z.core.$strict>>;
        }, z.core.$strict>>;
    }, z.core.$strict>;
}, z.core.$strict>;
export declare const birthdayQuerySchema: z.ZodObject<{
    issueOffset: z.ZodDefault<z.ZodPipe<z.ZodString, z.ZodTransform<number, string>>>;
}, z.core.$strict>;
export declare const birthdayPreviewResponseSchema: z.ZodObject<{
    data: z.ZodObject<{
        ready: z.ZodBoolean;
        classification: z.ZodEnum<{
            partial: "partial";
            new: "new";
            present: "present";
            conflict: "conflict";
        }>;
        eligibleForConfirmation: z.ZodBoolean;
        confirmation: z.ZodOptional<z.ZodObject<{
            token: z.ZodString;
            expiresAt: z.ZodISODateTime;
        }, z.core.$strict>>;
        completed: z.ZodOptional<z.ZodObject<{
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
        }, z.core.$strict>>;
        databaseChecked: z.ZodBoolean;
        counts: z.ZodObject<{
            recipients: z.ZodInt;
            orders: z.ZodInt;
            links: z.ZodInt;
            eligiblePluses: z.ZodInt;
            sources: z.ZodRecord<z.ZodString, z.ZodInt>;
            existingRecipients: z.ZodInt;
            existingOrders: z.ZodInt;
        }, z.core.$strict>;
        issues: z.ZodArray<z.ZodObject<{
            code: z.ZodEnum<{
                region: "region";
                limit: "limit";
                user: "user";
                contact: "contact";
                amount: "amount";
                occasion: "occasion";
                invalid: "invalid";
                duplicate: "duplicate";
                dangling: "dangling";
                repeated: "repeated";
                plus: "plus";
                home: "home";
                senior: "senior";
                sameSenior: "sameSenior";
                institute: "institute";
                snapshot: "snapshot";
                partial: "partial";
                unverified: "unverified";
                existingOrder: "existingOrder";
                existingLinks: "existingLinks";
            }>;
            orderKey: z.ZodOptional<z.ZodString>;
            recipientKey: z.ZodOptional<z.ZodString>;
            field: z.ZodOptional<z.ZodString>;
            stored: z.ZodOptional<z.ZodInt>;
            calculated: z.ZodOptional<z.ZodInt>;
        }, z.core.$strict>>;
        pagination: z.ZodObject<{
            offset: z.ZodInt;
            limit: z.ZodInt;
            total: z.ZodInt;
        }, z.core.$strict>;
    }, z.core.$strict>;
}, z.core.$strict>;
export type BirthdayPreview = z.infer<typeof birthdayPreviewResponseSchema>['data'];
