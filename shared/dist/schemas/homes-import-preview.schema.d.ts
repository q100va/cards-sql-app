import { z } from 'zod';
export declare const homesImportPreviewQuerySchema: z.ZodObject<{
    homeOffset: z.ZodDefault<z.ZodPipe<z.ZodString, z.ZodTransform<number, string>>>;
    partnerOffset: z.ZodDefault<z.ZodPipe<z.ZodString, z.ZodTransform<number, string>>>;
    issueOffset: z.ZodDefault<z.ZodPipe<z.ZodString, z.ZodTransform<number, string>>>;
}, z.core.$strict>;
export declare const homesImportPreviewResponseSchema: z.ZodObject<{
    data: z.ZodObject<{
        source: z.ZodObject<{
            sourceValid: z.ZodBoolean;
            totalRecords: z.ZodNullable<z.ZodNumber>;
            eligibleRecords: z.ZodNumber;
            validRecords: z.ZodNumber;
            invalidRecords: z.ZodNumber;
            activeHomes: z.ZodNumber;
            restrictedHomes: z.ZodNumber;
            unresolvedRecords: z.ZodNumber;
            eligibleForWriteRecords: z.ZodNumber;
            ineligibleForWriteRecords: z.ZodNumber;
            exclusions: z.ZodArray<z.ZodObject<{
                row: z.ZodNumber;
                homeName: z.ZodNullable<z.ZodString>;
                legacyOid: z.ZodNullable<z.ZodString>;
                slot: z.ZodOptional<z.ZodUnion<readonly [z.ZodLiteral<1>, z.ZodLiteral<2>]>>;
            }, z.core.$strict>>;
        }, z.core.$strict>;
        databaseValidation: z.ZodEnum<{
            not_checked: "not_checked";
            passed: "passed";
            failed: "failed";
        }>;
        geographicDraftsChecked: z.ZodNumber;
        partnerSlotsChecked: z.ZodNumber;
        counts: z.ZodObject<{
            homes: z.ZodNumber;
            addresses: z.ZodNumber;
            homeContacts: z.ZodNumber;
            outdatedNames: z.ZodNumber;
            updateDates: z.ZodNumber;
            partners: z.ZodNumber;
            newPartners: z.ZodNumber;
            reusedPartners: z.ZodNumber;
            partnerContacts: z.ZodNumber;
            coordinations: z.ZodNumber;
        }, z.core.$strict>;
        homes: z.ZodArray<z.ZodObject<{
            source: z.ZodObject<{
                row: z.ZodNumber;
                homeName: z.ZodNullable<z.ZodString>;
                legacyOid: z.ZodNullable<z.ZodString>;
                slot: z.ZodOptional<z.ZodUnion<readonly [z.ZodLiteral<1>, z.ZodLiteral<2>]>>;
            }, z.core.$strict>;
            isRestricted: z.ZodNullable<z.ZodBoolean>;
            geography: z.ZodObject<{
                status: z.ZodEnum<{
                    resolved: "resolved";
                    unresolved: "unresolved";
                    skipped: "skipped";
                }>;
                checks: z.ZodObject<{
                    countryId: z.ZodEnum<{
                        resolved: "resolved";
                        unresolved: "unresolved";
                        skipped: "skipped";
                    }>;
                    region: z.ZodEnum<{
                        resolved: "resolved";
                        unresolved: "unresolved";
                        skipped: "skipped";
                    }>;
                    district: z.ZodEnum<{
                        resolved: "resolved";
                        unresolved: "unresolved";
                        skipped: "skipped";
                    }>;
                    locality: z.ZodEnum<{
                        resolved: "resolved";
                        unresolved: "unresolved";
                        skipped: "skipped";
                    }>;
                    fullPostalAddress: z.ZodEnum<{
                        resolved: "resolved";
                        unresolved: "unresolved";
                        skipped: "skipped";
                    }>;
                }, z.core.$strict>;
                path: z.ZodNullable<z.ZodObject<{
                    countryId: z.ZodNumber;
                    region: z.ZodString;
                    district: z.ZodString;
                    locality: z.ZodString;
                }, z.core.$strict>>;
                references: z.ZodNullable<z.ZodObject<{
                    countryId: z.ZodNullable<z.ZodNumber>;
                    regionId: z.ZodNullable<z.ZodNumber>;
                    districtId: z.ZodNullable<z.ZodNumber>;
                    localityId: z.ZodNullable<z.ZodNumber>;
                }, z.core.$strict>>;
                fullPostalAddress: z.ZodNullable<z.ZodString>;
                isRestricted: z.ZodNullable<z.ZodBoolean>;
            }, z.core.$strict>;
            contacts: z.ZodArray<z.ZodObject<{
                field: z.ZodOptional<z.ZodString>;
                type: z.ZodString;
                masked: z.ZodLiteral<"••••">;
            }, z.core.$strict>>;
            outdatedNames: z.ZodArray<z.ZodString>;
            updateDates: z.ZodArray<z.ZodObject<{
                date: z.ZodISODateTime;
                isLatest: z.ZodBoolean;
            }, z.core.$strict>>;
            firstUpdate: z.ZodNullable<z.ZodISODateTime>;
            lastUpdate: z.ZodNullable<z.ZodISODateTime>;
        }, z.core.$strict>>;
        partners: z.ZodArray<z.ZodObject<{
            key: z.ZodString;
            existingPartnerId: z.ZodNullable<z.ZodNumber>;
            decision: z.ZodEnum<{
                reviewed: "reviewed";
                automatic: "automatic";
                new: "new";
            }>;
            needsReview: z.ZodBoolean;
            members: z.ZodArray<z.ZodObject<{
                row: z.ZodNumber;
                homeName: z.ZodNullable<z.ZodString>;
                legacyOid: z.ZodNullable<z.ZodString>;
                slot: z.ZodOptional<z.ZodUnion<readonly [z.ZodLiteral<1>, z.ZodLiteral<2>]>>;
            }, z.core.$strict>>;
            homeLinks: z.ZodArray<z.ZodObject<{
                legacyOid: z.ZodString;
                slots: z.ZodArray<z.ZodUnion<readonly [z.ZodLiteral<1>, z.ZodLiteral<2>]>>;
            }, z.core.$strict>>;
            selectedPositionSource: z.ZodNullable<z.ZodObject<{
                row: z.ZodNumber;
                homeName: z.ZodNullable<z.ZodString>;
                legacyOid: z.ZodNullable<z.ZodString>;
                slot: z.ZodOptional<z.ZodUnion<readonly [z.ZodLiteral<1>, z.ZodLiteral<2>]>>;
            }, z.core.$strict>>;
            position: z.ZodNullable<z.ZodString>;
            affiliation: z.ZodNullable<z.ZodNumber>;
            contacts: z.ZodArray<z.ZodObject<{
                field: z.ZodOptional<z.ZodString>;
                type: z.ZodString;
                masked: z.ZodLiteral<"••••">;
            }, z.core.$strict>>;
        }, z.core.$strict>>;
        blockingIssues: z.ZodArray<z.ZodObject<{
            code: z.ZodString;
            severity: z.ZodEnum<{
                error: "error";
                warning: "warning";
            }>;
            message: z.ZodString;
            field: z.ZodNullable<z.ZodString>;
            members: z.ZodArray<z.ZodObject<{
                row: z.ZodNumber;
                homeName: z.ZodNullable<z.ZodString>;
                legacyOid: z.ZodNullable<z.ZodString>;
                slot: z.ZodOptional<z.ZodUnion<readonly [z.ZodLiteral<1>, z.ZodLiteral<2>]>>;
            }, z.core.$strict>>;
            memberCount: z.ZodNumber;
            existingPartnerIds: z.ZodArray<z.ZodNumber>;
            existingPartnerCount: z.ZodOptional<z.ZodNumber>;
            candidateCount: z.ZodOptional<z.ZodNumber>;
            geographicCandidates: z.ZodOptional<z.ZodArray<z.ZodObject<{
                id: z.ZodNumber;
                name: z.ZodString;
                isRestricted: z.ZodBoolean;
                parentId: z.ZodNullable<z.ZodNumber>;
            }, z.core.$strict>>>;
            existingHomeIds: z.ZodOptional<z.ZodArray<z.ZodNumber>>;
            expectedHierarchy: z.ZodOptional<z.ZodObject<{
                countryId: z.ZodNullable<z.ZodNumber>;
                regionId: z.ZodNullable<z.ZodNumber>;
                districtId: z.ZodNullable<z.ZodNumber>;
                localityId: z.ZodNullable<z.ZodNumber>;
            }, z.core.$strict>>;
            reason: z.ZodOptional<z.ZodString>;
            fields: z.ZodOptional<z.ZodArray<z.ZodString>>;
            selectedSource: z.ZodOptional<z.ZodObject<{
                row: z.ZodNumber;
                homeName: z.ZodNullable<z.ZodString>;
                legacyOid: z.ZodNullable<z.ZodString>;
                slot: z.ZodOptional<z.ZodUnion<readonly [z.ZodLiteral<1>, z.ZodLiteral<2>]>>;
            }, z.core.$strict>>;
            requestedPartnerId: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
            length: z.ZodOptional<z.ZodNumber>;
            limit: z.ZodOptional<z.ZodNumber>;
        }, z.core.$strict>>;
        warnings: z.ZodArray<z.ZodObject<{
            code: z.ZodString;
            severity: z.ZodEnum<{
                error: "error";
                warning: "warning";
            }>;
            message: z.ZodString;
            field: z.ZodNullable<z.ZodString>;
            members: z.ZodArray<z.ZodObject<{
                row: z.ZodNumber;
                homeName: z.ZodNullable<z.ZodString>;
                legacyOid: z.ZodNullable<z.ZodString>;
                slot: z.ZodOptional<z.ZodUnion<readonly [z.ZodLiteral<1>, z.ZodLiteral<2>]>>;
            }, z.core.$strict>>;
            memberCount: z.ZodNumber;
            existingPartnerIds: z.ZodArray<z.ZodNumber>;
            existingPartnerCount: z.ZodOptional<z.ZodNumber>;
            candidateCount: z.ZodOptional<z.ZodNumber>;
            geographicCandidates: z.ZodOptional<z.ZodArray<z.ZodObject<{
                id: z.ZodNumber;
                name: z.ZodString;
                isRestricted: z.ZodBoolean;
                parentId: z.ZodNullable<z.ZodNumber>;
            }, z.core.$strict>>>;
            existingHomeIds: z.ZodOptional<z.ZodArray<z.ZodNumber>>;
            expectedHierarchy: z.ZodOptional<z.ZodObject<{
                countryId: z.ZodNullable<z.ZodNumber>;
                regionId: z.ZodNullable<z.ZodNumber>;
                districtId: z.ZodNullable<z.ZodNumber>;
                localityId: z.ZodNullable<z.ZodNumber>;
            }, z.core.$strict>>;
            reason: z.ZodOptional<z.ZodString>;
            fields: z.ZodOptional<z.ZodArray<z.ZodString>>;
            selectedSource: z.ZodOptional<z.ZodObject<{
                row: z.ZodNumber;
                homeName: z.ZodNullable<z.ZodString>;
                legacyOid: z.ZodNullable<z.ZodString>;
                slot: z.ZodOptional<z.ZodUnion<readonly [z.ZodLiteral<1>, z.ZodLiteral<2>]>>;
            }, z.core.$strict>>;
            requestedPartnerId: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
            length: z.ZodOptional<z.ZodNumber>;
            limit: z.ZodOptional<z.ZodNumber>;
        }, z.core.$strict>>;
        issueTotals: z.ZodArray<z.ZodObject<{
            code: z.ZodString;
            severity: z.ZodEnum<{
                error: "error";
                warning: "warning";
            }>;
            count: z.ZodNumber;
        }, z.core.$strict>>;
        pagination: z.ZodObject<{
            homes: z.ZodObject<{
                offset: z.ZodNumber;
                limit: z.ZodNumber;
                total: z.ZodNumber;
            }, z.core.$strict>;
            partners: z.ZodObject<{
                offset: z.ZodNumber;
                limit: z.ZodNumber;
                total: z.ZodNumber;
            }, z.core.$strict>;
            blockingIssues: z.ZodObject<{
                offset: z.ZodNumber;
                limit: z.ZodNumber;
                total: z.ZodNumber;
            }, z.core.$strict>;
            warnings: z.ZodObject<{
                offset: z.ZodNumber;
                limit: z.ZodNumber;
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
export type HomesImportPreviewResponse = z.infer<typeof homesImportPreviewResponseSchema>;
