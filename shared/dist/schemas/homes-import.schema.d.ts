import { z } from 'zod';
import { PARTNER_AFFILIATION } from '../constants/partners.js';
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
        affiliation: typeof PARTNER_AFFILIATION.VOLUNTEER_COORDINATOR | typeof PARTNER_AFFILIATION.HOME_REPRESENTATIVE;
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
            affiliation: typeof PARTNER_AFFILIATION.VOLUNTEER_COORDINATOR | typeof PARTNER_AFFILIATION.HOME_REPRESENTATIVE;
        };
        contacts: ImportContact[];
    }[];
    coordinations: {
        legacyOid: string;
        slot: 1 | 2;
        isRestricted: false;
        isRecoverable: true;
    }[];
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
    updateDates: {
        date: Date;
        userId: number;
        isLatest: boolean;
    }[];
    legacyOid: string;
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
export declare const homesImportPackageSchema: z.ZodObject<{
    version: z.ZodLiteral<1>;
    relationships: z.ZodArray<z.ZodObject<{
        homeId: z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>;
        partnerId: z.ZodString;
    }, z.core.$strict>>;
    separations: z.ZodDefault<z.ZodArray<z.ZodObject<{
        partnerId: z.ZodString;
        from: z.ZodUnion<readonly [z.ZodObject<{
            partnerId: z.ZodString;
        }, z.core.$strict>, z.ZodObject<{
            existingPartnerId: z.ZodNumber;
        }, z.core.$strict>]>;
    }, z.core.$strict>>>;
    homes: z.ZodArray<z.ZodObject<{
        homeName: z.ZodPipe<z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>, z.ZodString>;
        officialName: z.ZodPipe<z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>, z.ZodString>;
        noAddress: z.ZodBoolean;
        specialHome: z.ZodBoolean;
        acceptableForSchool: z.ZodBoolean;
        comment: z.ZodPipe<z.ZodOptional<z.ZodNullable<z.ZodPipe<z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>, z.ZodString>>>, z.ZodTransform<string | null, string | null | undefined>>;
        infoNote: z.ZodPipe<z.ZodOptional<z.ZodNullable<z.ZodPipe<z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>, z.ZodString>>>, z.ZodTransform<string | null, string | null | undefined>>;
        isActive: z.ZodBoolean;
        id: z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>;
        address: z.ZodObject<{
            countryId: z.ZodOptional<z.ZodLiteral<19 | 143>>;
            region: z.ZodPipe<z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>, z.ZodString>;
            district: z.ZodPipe<z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>, z.ZodString>;
            locality: z.ZodPipe<z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>, z.ZodString>;
            postalCode: z.ZodPipe<z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>, z.ZodString>;
            postalName: z.ZodPipe<z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>, z.ZodString>;
            postalAddressPart: z.ZodPipe<z.ZodOptional<z.ZodNullable<z.ZodPipe<z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>, z.ZodString>>>, z.ZodTransform<string | null, string | null | undefined>>;
        }, z.core.$strict>;
        contacts: z.ZodDefault<z.ZodArray<z.ZodObject<{
            type: z.ZodEnum<{
                email: "email";
                phoneNumber: "phoneNumber";
                vKontakte: "vKontakte";
                instagram: "instagram";
                website: "website";
                otherContact: "otherContact";
            }>;
            content: z.ZodString;
        }, z.core.$strict>>>;
        outdatedNames: z.ZodDefault<z.ZodArray<z.ZodPipe<z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>, z.ZodString>>>;
        updateDates: z.ZodArray<z.ZodISODateTime>;
    }, z.core.$strict>>;
    partners: z.ZodArray<z.ZodObject<{
        id: z.ZodString;
        existingPartnerId: z.ZodOptional<z.ZodNumber>;
        firstName: z.ZodString;
        lastName: z.ZodPipe<z.ZodOptional<z.ZodNullable<z.ZodString>>, z.ZodTransform<string | null, string | null | undefined>>;
        patronymic: z.ZodPipe<z.ZodOptional<z.ZodNullable<z.ZodString>>, z.ZodTransform<string | null, string | null | undefined>>;
        position: z.ZodPipe<z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>, z.ZodString>;
        affiliation: z.ZodLiteral<1 | 2>;
        dateOfStart: z.ZodISODateTime;
        contacts: z.ZodDefault<z.ZodArray<z.ZodObject<{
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
        }, z.core.$strict>>>;
    }, z.core.$strict>>;
}, z.core.$strict>;
export type HomesImportPackage = z.input<typeof homesImportPackageSchema>;
export declare function parseHomesImportPackage(input: string | Uint8Array): {
    homes: never[];
    partners: never[];
    relationships: never[];
    separations: never[];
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
        eligibleRecords: number;
        validRecords: number;
        invalidRecords: number;
        blockingErrors: Issue[];
        warnings: Issue[];
        totalRecords: number | null;
        excluded: SourceRef[];
        epochAffectedHomes: SourceRef[];
        epochOnlyHomes: SourceRef[];
    };
    diagnostics: {
        geographicDrafts: GeographicDraft[];
        partnerIdentityConflicts: IdentityConflict[];
    };
    partnerResolution: {
        institutionalContactKeys: string[];
        partnerDrafts: CandidateSource[];
        homeDrafts: MappedImportHome[];
        sourceRows: SourceRef[];
        homeContactOccurrences: Map<string, string[]>;
    };
    homes: {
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
        };
        legacyOid: string;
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
    }[];
    partners: {
        id: string;
        existingPartnerId: number | undefined;
        contacts: ImportContact[];
        partner: {
            dateOfStart: Date;
            comment: null;
            isRestricted: boolean;
            causeOfRestriction: null;
            dateOfRestriction: null;
            firstName: string;
            lastName: string | null;
            patronymic: string | null;
            position: string;
            affiliation: 1 | 2;
        };
    }[];
    relationships: {
        homeId: string;
        partnerId: string;
    }[];
    separations: {
        partnerId: string;
        from: {
            partnerId: string;
        } | {
            existingPartnerId: number;
        };
    }[];
};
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
