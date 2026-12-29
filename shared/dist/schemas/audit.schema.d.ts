import { z } from 'zod';
export declare const auditActionSchema: z.ZodEnum<{
    create: "create";
    update: "update";
    delete: "delete";
    auth: "auth";
}>;
export declare const auditQuerySchema: z.ZodObject<{
    model: z.ZodOptional<z.ZodString>;
    entityId: z.ZodOptional<z.ZodString>;
    action: z.ZodOptional<z.ZodEnum<{
        create: "create";
        update: "update";
        delete: "delete";
        auth: "auth";
    }>>;
    correlationId: z.ZodOptional<z.ZodString>;
    userId: z.ZodOptional<z.ZodCoercedNumber<unknown>>;
    from: z.ZodOptional<z.ZodCoercedDate<unknown>>;
    to: z.ZodOptional<z.ZodCoercedDate<unknown>>;
    limit: z.ZodDefault<z.ZodCoercedNumber<unknown>>;
    offset: z.ZodDefault<z.ZodCoercedNumber<unknown>>;
}, z.core.$strict>;
export declare const auditDiffCreateSchema: z.ZodObject<{
    after: z.ZodRecord<z.ZodString, z.ZodUnknown>;
}, z.core.$strict>;
export declare const auditDiffDeleteSchema: z.ZodObject<{
    before: z.ZodRecord<z.ZodString, z.ZodUnknown>;
}, z.core.$strict>;
export declare const auditDiffUpdateSchema: z.ZodObject<{
    changed: z.ZodRecord<z.ZodString, z.ZodTuple<[z.ZodUnknown, z.ZodUnknown], null>>;
}, z.core.$strict>;
export declare const auditDiffAuthSchema: z.ZodObject<{
    event: z.ZodString;
    reason: z.ZodOptional<z.ZodString>;
    details: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodUnknown>>;
}, z.core.$strict>;
export declare const auditDiffImportSchema: z.ZodDiscriminatedUnion<[z.ZodObject<{
    entityType: z.ZodLiteral<"users">;
    event: z.ZodLiteral<"import_completed">;
    outcome: z.ZodLiteral<"committed">;
    recordCount: z.ZodNumber;
}, z.core.$strict>, z.ZodObject<{
    entityType: z.ZodLiteral<"homes">;
    counts: z.ZodObject<{
        homes: z.ZodNumber;
        addresses: z.ZodNumber;
        homeContacts: z.ZodNumber;
        outdatedNames: z.ZodNumber;
        updateDates: z.ZodNumber;
        newPartners: z.ZodNumber;
        reusedPartners: z.ZodNumber;
        partnerContacts: z.ZodNumber;
        coordinations: z.ZodNumber;
        homeSearchRows: z.ZodNumber;
        partnerSearchRows: z.ZodNumber;
        exclusions: z.ZodNumber;
    }, z.core.$strict>;
    policyVersion: z.ZodNumber;
    event: z.ZodLiteral<"import_completed">;
    outcome: z.ZodLiteral<"committed">;
    recordCount: z.ZodNumber;
}, z.core.$strict>, z.ZodObject<{
    entityType: z.ZodLiteral<"seniors">;
    counts: z.ZodObject<{
        seniors: z.ZodNumber;
        mappings: z.ZodNumber;
    }, z.core.$strict>;
    policyVersion: z.ZodNumber;
    event: z.ZodLiteral<"import_completed">;
    outcome: z.ZodLiteral<"committed">;
    recordCount: z.ZodNumber;
}, z.core.$strict>, z.ZodObject<{
    entityType: z.ZodLiteral<"birthdays">;
    counts: z.ZodObject<{
        recipients: z.ZodInt;
        orders: z.ZodInt;
        links: z.ZodInt;
        eligiblePluses: z.ZodInt;
    }, z.core.$strict>;
    policyVersion: z.ZodNumber;
    event: z.ZodLiteral<"import_completed">;
    outcome: z.ZodLiteral<"committed">;
    recordCount: z.ZodNumber;
}, z.core.$strict>, z.ZodObject<{
    entityType: z.ZodLiteral<"volunteers">;
    counts: z.ZodObject<{
        volunteers: z.ZodNumber;
        addresses: z.ZodNumber;
        contacts: z.ZodNumber;
        outdatedNames: z.ZodNumber;
        institutes: z.ZodNumber;
        coordinations: z.ZodNumber;
        subscriptions: z.ZodNumber;
        activeSearches: z.ZodNumber;
        restrictedSearches: z.ZodNumber;
        manualGeographies: z.ZodNumber;
        volunteerMappings: z.ZodNumber;
        instituteMappings: z.ZodNumber;
    }, z.core.$strict>;
    policyVersion: z.ZodNumber;
    event: z.ZodLiteral<"import_completed">;
    outcome: z.ZodLiteral<"committed">;
    recordCount: z.ZodNumber;
}, z.core.$strict>], "entityType">;
export type AuditImportDiff = z.infer<typeof auditDiffImportSchema>;
export declare const auditDiffSchema: z.ZodUnion<readonly [z.ZodDiscriminatedUnion<[z.ZodObject<{
    entityType: z.ZodLiteral<"users">;
    event: z.ZodLiteral<"import_completed">;
    outcome: z.ZodLiteral<"committed">;
    recordCount: z.ZodNumber;
}, z.core.$strict>, z.ZodObject<{
    entityType: z.ZodLiteral<"homes">;
    counts: z.ZodObject<{
        homes: z.ZodNumber;
        addresses: z.ZodNumber;
        homeContacts: z.ZodNumber;
        outdatedNames: z.ZodNumber;
        updateDates: z.ZodNumber;
        newPartners: z.ZodNumber;
        reusedPartners: z.ZodNumber;
        partnerContacts: z.ZodNumber;
        coordinations: z.ZodNumber;
        homeSearchRows: z.ZodNumber;
        partnerSearchRows: z.ZodNumber;
        exclusions: z.ZodNumber;
    }, z.core.$strict>;
    policyVersion: z.ZodNumber;
    event: z.ZodLiteral<"import_completed">;
    outcome: z.ZodLiteral<"committed">;
    recordCount: z.ZodNumber;
}, z.core.$strict>, z.ZodObject<{
    entityType: z.ZodLiteral<"seniors">;
    counts: z.ZodObject<{
        seniors: z.ZodNumber;
        mappings: z.ZodNumber;
    }, z.core.$strict>;
    policyVersion: z.ZodNumber;
    event: z.ZodLiteral<"import_completed">;
    outcome: z.ZodLiteral<"committed">;
    recordCount: z.ZodNumber;
}, z.core.$strict>, z.ZodObject<{
    entityType: z.ZodLiteral<"birthdays">;
    counts: z.ZodObject<{
        recipients: z.ZodInt;
        orders: z.ZodInt;
        links: z.ZodInt;
        eligiblePluses: z.ZodInt;
    }, z.core.$strict>;
    policyVersion: z.ZodNumber;
    event: z.ZodLiteral<"import_completed">;
    outcome: z.ZodLiteral<"committed">;
    recordCount: z.ZodNumber;
}, z.core.$strict>, z.ZodObject<{
    entityType: z.ZodLiteral<"volunteers">;
    counts: z.ZodObject<{
        volunteers: z.ZodNumber;
        addresses: z.ZodNumber;
        contacts: z.ZodNumber;
        outdatedNames: z.ZodNumber;
        institutes: z.ZodNumber;
        coordinations: z.ZodNumber;
        subscriptions: z.ZodNumber;
        activeSearches: z.ZodNumber;
        restrictedSearches: z.ZodNumber;
        manualGeographies: z.ZodNumber;
        volunteerMappings: z.ZodNumber;
        instituteMappings: z.ZodNumber;
    }, z.core.$strict>;
    policyVersion: z.ZodNumber;
    event: z.ZodLiteral<"import_completed">;
    outcome: z.ZodLiteral<"committed">;
    recordCount: z.ZodNumber;
}, z.core.$strict>], "entityType">, z.ZodObject<{
    after: z.ZodRecord<z.ZodString, z.ZodUnknown>;
}, z.core.$strict>, z.ZodObject<{
    before: z.ZodRecord<z.ZodString, z.ZodUnknown>;
}, z.core.$strict>, z.ZodObject<{
    changed: z.ZodRecord<z.ZodString, z.ZodTuple<[z.ZodUnknown, z.ZodUnknown], null>>;
}, z.core.$strict>, z.ZodObject<{
    event: z.ZodString;
    reason: z.ZodOptional<z.ZodString>;
    details: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodUnknown>>;
}, z.core.$strict>]>;
export declare const auditItemSchema: z.ZodObject<{
    id: z.ZodUnion<readonly [z.ZodString, z.ZodNumber]>;
    action: z.ZodEnum<{
        create: "create";
        update: "update";
        delete: "delete";
        auth: "auth";
    }>;
    model: z.ZodString;
    entityId: z.ZodNullable<z.ZodString>;
    diff: z.ZodUnion<readonly [z.ZodDiscriminatedUnion<[z.ZodObject<{
        entityType: z.ZodLiteral<"users">;
        event: z.ZodLiteral<"import_completed">;
        outcome: z.ZodLiteral<"committed">;
        recordCount: z.ZodNumber;
    }, z.core.$strict>, z.ZodObject<{
        entityType: z.ZodLiteral<"homes">;
        counts: z.ZodObject<{
            homes: z.ZodNumber;
            addresses: z.ZodNumber;
            homeContacts: z.ZodNumber;
            outdatedNames: z.ZodNumber;
            updateDates: z.ZodNumber;
            newPartners: z.ZodNumber;
            reusedPartners: z.ZodNumber;
            partnerContacts: z.ZodNumber;
            coordinations: z.ZodNumber;
            homeSearchRows: z.ZodNumber;
            partnerSearchRows: z.ZodNumber;
            exclusions: z.ZodNumber;
        }, z.core.$strict>;
        policyVersion: z.ZodNumber;
        event: z.ZodLiteral<"import_completed">;
        outcome: z.ZodLiteral<"committed">;
        recordCount: z.ZodNumber;
    }, z.core.$strict>, z.ZodObject<{
        entityType: z.ZodLiteral<"seniors">;
        counts: z.ZodObject<{
            seniors: z.ZodNumber;
            mappings: z.ZodNumber;
        }, z.core.$strict>;
        policyVersion: z.ZodNumber;
        event: z.ZodLiteral<"import_completed">;
        outcome: z.ZodLiteral<"committed">;
        recordCount: z.ZodNumber;
    }, z.core.$strict>, z.ZodObject<{
        entityType: z.ZodLiteral<"birthdays">;
        counts: z.ZodObject<{
            recipients: z.ZodInt;
            orders: z.ZodInt;
            links: z.ZodInt;
            eligiblePluses: z.ZodInt;
        }, z.core.$strict>;
        policyVersion: z.ZodNumber;
        event: z.ZodLiteral<"import_completed">;
        outcome: z.ZodLiteral<"committed">;
        recordCount: z.ZodNumber;
    }, z.core.$strict>, z.ZodObject<{
        entityType: z.ZodLiteral<"volunteers">;
        counts: z.ZodObject<{
            volunteers: z.ZodNumber;
            addresses: z.ZodNumber;
            contacts: z.ZodNumber;
            outdatedNames: z.ZodNumber;
            institutes: z.ZodNumber;
            coordinations: z.ZodNumber;
            subscriptions: z.ZodNumber;
            activeSearches: z.ZodNumber;
            restrictedSearches: z.ZodNumber;
            manualGeographies: z.ZodNumber;
            volunteerMappings: z.ZodNumber;
            instituteMappings: z.ZodNumber;
        }, z.core.$strict>;
        policyVersion: z.ZodNumber;
        event: z.ZodLiteral<"import_completed">;
        outcome: z.ZodLiteral<"committed">;
        recordCount: z.ZodNumber;
    }, z.core.$strict>], "entityType">, z.ZodObject<{
        after: z.ZodRecord<z.ZodString, z.ZodUnknown>;
    }, z.core.$strict>, z.ZodObject<{
        before: z.ZodRecord<z.ZodString, z.ZodUnknown>;
    }, z.core.$strict>, z.ZodObject<{
        changed: z.ZodRecord<z.ZodString, z.ZodTuple<[z.ZodUnknown, z.ZodUnknown], null>>;
    }, z.core.$strict>, z.ZodObject<{
        event: z.ZodString;
        reason: z.ZodOptional<z.ZodString>;
        details: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodUnknown>>;
    }, z.core.$strict>]>;
    actorUserId: z.ZodNullable<z.ZodNumber>;
    correlationId: z.ZodNullable<z.ZodString>;
    ip: z.ZodNullable<z.ZodString>;
    userAgent: z.ZodNullable<z.ZodString>;
    createdAt: z.ZodCoercedDate<unknown>;
}, z.core.$strict>;
export declare const auditPageSchema: z.ZodObject<{
    rows: z.ZodArray<z.ZodObject<{
        id: z.ZodUnion<readonly [z.ZodString, z.ZodNumber]>;
        action: z.ZodEnum<{
            create: "create";
            update: "update";
            delete: "delete";
            auth: "auth";
        }>;
        model: z.ZodString;
        entityId: z.ZodNullable<z.ZodString>;
        diff: z.ZodUnion<readonly [z.ZodDiscriminatedUnion<[z.ZodObject<{
            entityType: z.ZodLiteral<"users">;
            event: z.ZodLiteral<"import_completed">;
            outcome: z.ZodLiteral<"committed">;
            recordCount: z.ZodNumber;
        }, z.core.$strict>, z.ZodObject<{
            entityType: z.ZodLiteral<"homes">;
            counts: z.ZodObject<{
                homes: z.ZodNumber;
                addresses: z.ZodNumber;
                homeContacts: z.ZodNumber;
                outdatedNames: z.ZodNumber;
                updateDates: z.ZodNumber;
                newPartners: z.ZodNumber;
                reusedPartners: z.ZodNumber;
                partnerContacts: z.ZodNumber;
                coordinations: z.ZodNumber;
                homeSearchRows: z.ZodNumber;
                partnerSearchRows: z.ZodNumber;
                exclusions: z.ZodNumber;
            }, z.core.$strict>;
            policyVersion: z.ZodNumber;
            event: z.ZodLiteral<"import_completed">;
            outcome: z.ZodLiteral<"committed">;
            recordCount: z.ZodNumber;
        }, z.core.$strict>, z.ZodObject<{
            entityType: z.ZodLiteral<"seniors">;
            counts: z.ZodObject<{
                seniors: z.ZodNumber;
                mappings: z.ZodNumber;
            }, z.core.$strict>;
            policyVersion: z.ZodNumber;
            event: z.ZodLiteral<"import_completed">;
            outcome: z.ZodLiteral<"committed">;
            recordCount: z.ZodNumber;
        }, z.core.$strict>, z.ZodObject<{
            entityType: z.ZodLiteral<"birthdays">;
            counts: z.ZodObject<{
                recipients: z.ZodInt;
                orders: z.ZodInt;
                links: z.ZodInt;
                eligiblePluses: z.ZodInt;
            }, z.core.$strict>;
            policyVersion: z.ZodNumber;
            event: z.ZodLiteral<"import_completed">;
            outcome: z.ZodLiteral<"committed">;
            recordCount: z.ZodNumber;
        }, z.core.$strict>, z.ZodObject<{
            entityType: z.ZodLiteral<"volunteers">;
            counts: z.ZodObject<{
                volunteers: z.ZodNumber;
                addresses: z.ZodNumber;
                contacts: z.ZodNumber;
                outdatedNames: z.ZodNumber;
                institutes: z.ZodNumber;
                coordinations: z.ZodNumber;
                subscriptions: z.ZodNumber;
                activeSearches: z.ZodNumber;
                restrictedSearches: z.ZodNumber;
                manualGeographies: z.ZodNumber;
                volunteerMappings: z.ZodNumber;
                instituteMappings: z.ZodNumber;
            }, z.core.$strict>;
            policyVersion: z.ZodNumber;
            event: z.ZodLiteral<"import_completed">;
            outcome: z.ZodLiteral<"committed">;
            recordCount: z.ZodNumber;
        }, z.core.$strict>], "entityType">, z.ZodObject<{
            after: z.ZodRecord<z.ZodString, z.ZodUnknown>;
        }, z.core.$strict>, z.ZodObject<{
            before: z.ZodRecord<z.ZodString, z.ZodUnknown>;
        }, z.core.$strict>, z.ZodObject<{
            changed: z.ZodRecord<z.ZodString, z.ZodTuple<[z.ZodUnknown, z.ZodUnknown], null>>;
        }, z.core.$strict>, z.ZodObject<{
            event: z.ZodString;
            reason: z.ZodOptional<z.ZodString>;
            details: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodUnknown>>;
        }, z.core.$strict>]>;
        actorUserId: z.ZodNullable<z.ZodNumber>;
        correlationId: z.ZodNullable<z.ZodString>;
        ip: z.ZodNullable<z.ZodString>;
        userAgent: z.ZodNullable<z.ZodString>;
        createdAt: z.ZodCoercedDate<unknown>;
    }, z.core.$strict>>;
    count: z.ZodNumber;
}, z.core.$strict>;
export type AuditItem = z.infer<typeof auditItemSchema>;
export type AuditPage = z.infer<typeof auditPageSchema>;
