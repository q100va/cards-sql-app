import { z } from 'zod';
import { type HomesImportContactType } from '../import/homes-import-contacts.js';
import { type PartnerNameIssue } from '../import/homes-import-partners.js';
declare const slots: readonly [1, 2];
type Slot = typeof slots[number];
declare const postalDraftSourceSchema: z.ZodObject<{
    countryId: z.ZodOptional<z.ZodLiteral<19 | 143>>;
    region: z.ZodPipe<z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>, z.ZodString>;
    district: z.ZodPipe<z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>, z.ZodString>;
    locality: z.ZodPipe<z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>, z.ZodString>;
    postalCode: z.ZodPipe<z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>, z.ZodString>;
    postalName: z.ZodPipe<z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>, z.ZodString>;
    postalAddressPart: z.ZodPipe<z.ZodOptional<z.ZodNullable<z.ZodPipe<z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>, z.ZodString>>>, z.ZodTransform<string | null, string | null | undefined>>;
}, z.core.$strip>;
declare const sourceFields: z.ZodObject<{
    note: z.ZodOptional<z.ZodUnknown>;
    officialWebsite: z.ZodOptional<z.ZodUnknown>;
    officialAddress: z.ZodOptional<z.ZodUnknown>;
    address: z.ZodOptional<z.ZodUnknown>;
    adminComment: z.ZodOptional<z.ZodUnknown>;
    dateLastUpdateClone: z.ZodOptional<z.ZodUnknown>;
    isDisabled: z.ZodOptional<z.ZodUnknown>;
    __v: z.ZodOptional<z.ZodUnknown>;
    contact: z.ZodOptional<z.ZodNullable<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>>;
    partnerEmail: z.ZodOptional<z.ZodNullable<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>>;
    partnerPhoneNumber: z.ZodOptional<z.ZodNullable<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>>;
    partnerWhatsApp: z.ZodOptional<z.ZodNullable<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>>;
    partnerVKontakte: z.ZodOptional<z.ZodNullable<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>>;
    partnerTelegramNickname: z.ZodOptional<z.ZodNullable<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>>;
    partnerTelegramId: z.ZodOptional<z.ZodNullable<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>>;
    partnerTelegramPhoneNumber: z.ZodOptional<z.ZodNullable<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>>;
    partnerInstagram: z.ZodOptional<z.ZodNullable<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>>;
    partnerFacebook: z.ZodOptional<z.ZodNullable<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>>;
    partnerWebsite: z.ZodOptional<z.ZodNullable<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>>;
    partnerOtherContact: z.ZodOptional<z.ZodNullable<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>>;
    partnerEmail2: z.ZodOptional<z.ZodNullable<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>>;
    partnerPhoneNumber2: z.ZodOptional<z.ZodNullable<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>>;
    partnerWhatsApp2: z.ZodOptional<z.ZodNullable<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>>;
    partnerVKontakte2: z.ZodOptional<z.ZodNullable<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>>;
    partnerTelegramNickname2: z.ZodOptional<z.ZodNullable<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>>;
    partnerTelegramId2: z.ZodOptional<z.ZodNullable<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>>;
    partnerTelegramPhoneNumber2: z.ZodOptional<z.ZodNullable<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>>;
    partnerInstagram2: z.ZodOptional<z.ZodNullable<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>>;
    partnerFacebook2: z.ZodOptional<z.ZodNullable<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>>;
    partnerWebsite2: z.ZodOptional<z.ZodNullable<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>>;
    partnerOtherContact2: z.ZodOptional<z.ZodNullable<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>>;
    email: z.ZodOptional<z.ZodNullable<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>>;
    phoneNumber: z.ZodOptional<z.ZodNullable<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>>;
    vKontakte: z.ZodOptional<z.ZodNullable<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>>;
    instagram: z.ZodOptional<z.ZodNullable<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>>;
    website: z.ZodOptional<z.ZodNullable<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>>;
    otherContact: z.ZodOptional<z.ZodNullable<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>>;
    oldName: z.ZodPipe<z.ZodOptional<z.ZodNullable<z.ZodPipe<z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>, z.ZodString>>>, z.ZodTransform<string | null, string | null | undefined>>;
    nameContact: z.ZodPipe<z.ZodOptional<z.ZodNullable<z.ZodPipe<z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>, z.ZodString>>>, z.ZodTransform<string | null, string | null | undefined>>;
    nameContact2: z.ZodPipe<z.ZodOptional<z.ZodNullable<z.ZodPipe<z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>, z.ZodString>>>, z.ZodTransform<string | null, string | null | undefined>>;
    countryId: z.ZodOptional<z.ZodLiteral<19 | 143>>;
    region: z.ZodPipe<z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>, z.ZodString>;
    district: z.ZodPipe<z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>, z.ZodString>;
    locality: z.ZodPipe<z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>, z.ZodString>;
    postalCode: z.ZodPipe<z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>, z.ZodString>;
    postalName: z.ZodPipe<z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>, z.ZodString>;
    postalAddressPart: z.ZodPipe<z.ZodOptional<z.ZodNullable<z.ZodPipe<z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>, z.ZodString>>>, z.ZodTransform<string | null, string | null | undefined>>;
    _id: z.ZodObject<{
        $oid: z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>;
    }, z.core.$strict>;
    homeName: z.ZodPipe<z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>, z.ZodString>;
    officialName: z.ZodPipe<z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>, z.ZodString>;
    isActive: z.ZodBoolean;
    noAddress: z.ZodBoolean;
    specialHome: z.ZodBoolean;
    acceptableForSchool: z.ZodBoolean;
    comment: z.ZodPipe<z.ZodOptional<z.ZodNullable<z.ZodPipe<z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>, z.ZodString>>>, z.ZodTransform<string | null, string | null | undefined>>;
    infoNote: z.ZodPipe<z.ZodOptional<z.ZodNullable<z.ZodPipe<z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>, z.ZodString>>>, z.ZodTransform<string | null, string | null | undefined>>;
}, z.core.$strict>;
export declare const legacyHomeSourceSchema: z.ZodObject<{
    note: z.ZodOptional<z.ZodUnknown>;
    officialWebsite: z.ZodOptional<z.ZodUnknown>;
    officialAddress: z.ZodOptional<z.ZodUnknown>;
    address: z.ZodOptional<z.ZodUnknown>;
    adminComment: z.ZodOptional<z.ZodUnknown>;
    dateLastUpdateClone: z.ZodOptional<z.ZodUnknown>;
    isDisabled: z.ZodOptional<z.ZodUnknown>;
    __v: z.ZodOptional<z.ZodUnknown>;
    contact: z.ZodOptional<z.ZodNullable<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>>;
    partnerEmail: z.ZodOptional<z.ZodNullable<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>>;
    partnerPhoneNumber: z.ZodOptional<z.ZodNullable<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>>;
    partnerWhatsApp: z.ZodOptional<z.ZodNullable<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>>;
    partnerVKontakte: z.ZodOptional<z.ZodNullable<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>>;
    partnerTelegramNickname: z.ZodOptional<z.ZodNullable<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>>;
    partnerTelegramId: z.ZodOptional<z.ZodNullable<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>>;
    partnerTelegramPhoneNumber: z.ZodOptional<z.ZodNullable<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>>;
    partnerInstagram: z.ZodOptional<z.ZodNullable<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>>;
    partnerFacebook: z.ZodOptional<z.ZodNullable<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>>;
    partnerWebsite: z.ZodOptional<z.ZodNullable<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>>;
    partnerOtherContact: z.ZodOptional<z.ZodNullable<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>>;
    partnerEmail2: z.ZodOptional<z.ZodNullable<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>>;
    partnerPhoneNumber2: z.ZodOptional<z.ZodNullable<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>>;
    partnerWhatsApp2: z.ZodOptional<z.ZodNullable<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>>;
    partnerVKontakte2: z.ZodOptional<z.ZodNullable<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>>;
    partnerTelegramNickname2: z.ZodOptional<z.ZodNullable<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>>;
    partnerTelegramId2: z.ZodOptional<z.ZodNullable<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>>;
    partnerTelegramPhoneNumber2: z.ZodOptional<z.ZodNullable<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>>;
    partnerInstagram2: z.ZodOptional<z.ZodNullable<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>>;
    partnerFacebook2: z.ZodOptional<z.ZodNullable<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>>;
    partnerWebsite2: z.ZodOptional<z.ZodNullable<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>>;
    partnerOtherContact2: z.ZodOptional<z.ZodNullable<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>>;
    email: z.ZodOptional<z.ZodNullable<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>>;
    phoneNumber: z.ZodOptional<z.ZodNullable<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>>;
    vKontakte: z.ZodOptional<z.ZodNullable<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>>;
    instagram: z.ZodOptional<z.ZodNullable<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>>;
    website: z.ZodOptional<z.ZodNullable<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>>;
    otherContact: z.ZodOptional<z.ZodNullable<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>>;
    oldName: z.ZodPipe<z.ZodOptional<z.ZodNullable<z.ZodPipe<z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>, z.ZodString>>>, z.ZodTransform<string | null, string | null | undefined>>;
    nameContact: z.ZodPipe<z.ZodOptional<z.ZodNullable<z.ZodPipe<z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>, z.ZodString>>>, z.ZodTransform<string | null, string | null | undefined>>;
    nameContact2: z.ZodPipe<z.ZodOptional<z.ZodNullable<z.ZodPipe<z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>, z.ZodString>>>, z.ZodTransform<string | null, string | null | undefined>>;
    countryId: z.ZodOptional<z.ZodLiteral<19 | 143>>;
    region: z.ZodPipe<z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>, z.ZodString>;
    district: z.ZodPipe<z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>, z.ZodString>;
    locality: z.ZodPipe<z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>, z.ZodString>;
    postalCode: z.ZodPipe<z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>, z.ZodString>;
    postalName: z.ZodPipe<z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>, z.ZodString>;
    postalAddressPart: z.ZodPipe<z.ZodOptional<z.ZodNullable<z.ZodPipe<z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>, z.ZodString>>>, z.ZodTransform<string | null, string | null | undefined>>;
    _id: z.ZodObject<{
        $oid: z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>;
    }, z.core.$strict>;
    homeName: z.ZodPipe<z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>, z.ZodString>;
    officialName: z.ZodPipe<z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>, z.ZodString>;
    isActive: z.ZodBoolean;
    noAddress: z.ZodBoolean;
    specialHome: z.ZodBoolean;
    acceptableForSchool: z.ZodBoolean;
    comment: z.ZodPipe<z.ZodOptional<z.ZodNullable<z.ZodPipe<z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>, z.ZodString>>>, z.ZodTransform<string | null, string | null | undefined>>;
    infoNote: z.ZodPipe<z.ZodOptional<z.ZodNullable<z.ZodPipe<z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>, z.ZodString>>>, z.ZodTransform<string | null, string | null | undefined>>;
    datesOfUpdates: z.ZodOptional<z.ZodArray<z.ZodObject<{
        $date: z.ZodUnion<readonly [z.ZodString, z.ZodObject<{
            $numberLong: z.ZodString;
        }, z.core.$strict>]>;
    }, z.core.$strict>>>;
    dateLastUpdate: z.ZodOptional<z.ZodNullable<z.ZodObject<{
        $date: z.ZodUnion<readonly [z.ZodString, z.ZodObject<{
            $numberLong: z.ZodString;
        }, z.core.$strict>]>;
    }, z.core.$strict>>>;
}, z.core.$strict>;
type LegacyHome = z.output<typeof sourceFields>;
type SourceRef = {
    row: number;
    homeName: string | null;
    legacyOid: string | null;
};
type Issue = Partial<SourceRef> & {
    code: string;
    severity: 'error' | 'warning';
    field?: string;
    slot?: Slot;
    reason?: PartnerNameIssue;
};
type RowIssue = (issueCode: string, field: string, severity?: Issue['severity'], detail?: Pick<Issue, 'slot' | 'reason'>) => void;
type ImportContact = {
    type: HomesImportContactType;
    content: string;
    isRestricted: false;
};
declare function mapPartner(source: LegacyHome, slot: Slot, earliest: Date | undefined, issue: RowIssue, approvedSecondComponent?: 'lastName'): {
    legacyOid: string;
    slot: 1 | 2;
    identity: {
        firstName: string;
        patronymic: string | null;
        lastName: string | null;
        contactKeys: string[];
    };
    partner: {
        comment: null;
        dateOfStart: Date | null;
        isRestricted: false;
        causeOfRestriction: null;
        dateOfRestriction: null;
        firstName: string;
        patronymic: string | null;
        lastName: string | null;
        position: string;
        affiliation: 1 | 2;
    };
    contacts: ImportContact[];
} | null;
declare function mapPostalDraft(source: z.output<typeof postalDraftSourceSchema>): {
    isRestricted: false;
    isRecoverable: true;
    countryId: 19 | 143;
    postalCode: string;
    postalAddressPart: string | null;
    postalName: string;
    region: string;
    district: string;
    locality: string;
};
declare function mapHomeSource(source: LegacyHome, dates: Date[], issue: RowIssue, surnameClassifications: ReadonlySet<string>, contactOccurrences: string[]): {
    legacyOid: string;
    home: {
        homeName: string;
        officialName: string;
        noAddress: boolean;
        specialHome: boolean;
        acceptableForSchool: boolean;
        comment: string | null;
        infoNote: string | null;
        dateOfStart: Date;
        isRestricted: boolean;
        causeOfRestriction: string | null;
        dateOfRestriction: Date | null;
        isClose: false;
        dateOfClose: null;
    } | null;
    address: {
        isRestricted: false;
        isRecoverable: true;
        countryId: 19 | 143;
        postalCode: string;
        postalAddressPart: string | null;
        postalName: string;
        region: string;
        district: string;
        locality: string;
    };
    homeContacts: ImportContact[];
    outdatedNames: {
        officialName: string;
    }[];
    updateDates: {
        date: Date;
        userId: number;
        isLatest: boolean;
    }[];
    partners: {
        legacyOid: string;
        slot: 1 | 2;
        identity: {
            firstName: string;
            patronymic: string | null;
            lastName: string | null;
            contactKeys: string[];
        };
        partner: {
            comment: null;
            dateOfStart: Date | null;
            isRestricted: false;
            causeOfRestriction: null;
            dateOfRestriction: null;
            firstName: string;
            patronymic: string | null;
            lastName: string | null;
            position: string;
            affiliation: 1 | 2;
        };
        contacts: ImportContact[];
    }[];
    coordinations: {
        legacyOid: string;
        slot: 1 | 2;
        isRestricted: false;
        isRecoverable: true;
    }[];
};
type HomeDraft = ReturnType<typeof mapHomeSource>;
type MappedImportHome = HomeDraft & {
    home: NonNullable<HomeDraft['home']>;
};
type CandidateSource = {
    candidate: NonNullable<ReturnType<typeof mapPartner>>;
    source: SourceRef;
};
type IdentityConflictReason = 'different_names' | 'incomplete_name' | 'conflicting_patronymics' | 'conflicting_positions';
type IdentityConflict = {
    reason: IdentityConflictReason;
    members: (SourceRef & {
        slot: Slot;
    })[];
};
type GeographicDraft = SourceRef & {
    homeName: string;
    legacyOid: string;
    address: ReturnType<typeof mapPostalDraft>;
};
interface HomesImportLimits {
    maxBytes: number;
    maxRecords: number;
    maxDepth: number;
}
export declare const defaultHomesImportLimits: Readonly<HomesImportLimits>;
/** Report only summary. Mapped records contain contact values. */
export declare function parseHomesImportSource(input: string | Uint8Array, overrides?: Partial<HomesImportLimits>): {
    summary: {
        sourceValid: boolean;
        totalRecords: number | null;
        eligibleRecords: number;
        validRecords: number;
        invalidRecords: number;
        excluded: SourceRef[];
        epochAffectedHomes: SourceRef[];
        epochOnlyHomes: SourceRef[];
        blockingErrors: Issue[];
        warnings: Issue[];
    };
    diagnostics: {
        geographicDrafts: GeographicDraft[];
        partnerIdentityConflicts: IdentityConflict[];
    };
    mappedHomes: null;
} | {
    summary: {
        sourceValid: boolean;
        totalRecords: number;
        eligibleRecords: number;
        validRecords: number;
        invalidRecords: number;
        excluded: SourceRef[];
        epochAffectedHomes: SourceRef[];
        epochOnlyHomes: SourceRef[];
        blockingErrors: Issue[];
        warnings: Issue[];
    };
    diagnostics: {
        geographicDrafts: GeographicDraft[];
        partnerIdentityConflicts: IdentityConflict[];
    };
    mappedHomes: MappedImportHome[] | null;
};
/** Internal partner-planning input. The caller verifies source-bound classifications before passing them here. */
export declare function prepareHomesPartnerResolutionSource(input: string | Uint8Array, surnameClassifications?: ReadonlySet<string>): {
    summary: {
        sourceValid: boolean;
        totalRecords: number | null;
        eligibleRecords: number;
        validRecords: number;
        invalidRecords: number;
        excluded: SourceRef[];
        epochAffectedHomes: SourceRef[];
        epochOnlyHomes: SourceRef[];
        blockingErrors: Issue[];
        warnings: Issue[];
    };
    diagnostics: {
        geographicDrafts: GeographicDraft[];
        partnerIdentityConflicts: IdentityConflict[];
    };
    partnerResolution: {
        partnerDrafts: CandidateSource[];
        institutionalContactKeys: string[];
        homeDrafts: MappedImportHome[];
        sourceRows: SourceRef[];
        homeContactOccurrences: Map<string, string[]>;
    };
    mappedHomes: null;
} | {
    summary: {
        sourceValid: boolean;
        totalRecords: number;
        eligibleRecords: number;
        validRecords: number;
        invalidRecords: number;
        excluded: SourceRef[];
        epochAffectedHomes: SourceRef[];
        epochOnlyHomes: SourceRef[];
        blockingErrors: Issue[];
        warnings: Issue[];
    };
    diagnostics: {
        geographicDrafts: GeographicDraft[];
        partnerIdentityConflicts: IdentityConflict[];
    };
    partnerResolution: {
        partnerDrafts: CandidateSource[];
        institutionalContactKeys: string[];
        homeDrafts: MappedImportHome[];
        sourceRows: SourceRef[];
        homeContactOccurrences: Map<string, string[]>;
    };
    mappedHomes: MappedImportHome[] | null;
};
export {};
