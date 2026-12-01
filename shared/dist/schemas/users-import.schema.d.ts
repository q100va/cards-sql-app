import { z } from 'zod';
import type { ImportSourceSummary } from './import.schema.js';
import { type UserDraft } from './user.schema.js';
export declare const usersImportRoles: readonly ["Distributor", "Manager", "Dobroru", "Coordinator"];
export declare const USERS_IMPORT_ISSUE: {
    readonly fileTooLarge: "IMPORT.FILE_TOO_LARGE";
    readonly invalidJson: "IMPORT.INVALID_JSON";
    readonly duplicateKey: "IMPORT.DUPLICATE_KEY";
    readonly nestingLimit: "IMPORT.NESTING_LIMIT";
    readonly invalidRoot: "IMPORT.INVALID_ROOT";
    readonly emptyArray: "IMPORT.EMPTY_ARRAY";
    readonly recordLimit: "IMPORT.RECORD_LIMIT";
    readonly invalidRow: "IMPORT.INVALID_ROW";
    readonly required: "IMPORT.REQUIRED";
    readonly invalidType: "IMPORT.INVALID_TYPE";
    readonly unsupportedField: "IMPORT.UNSUPPORTED_FIELD";
    readonly normalized: "IMPORT.NORMALIZED";
    readonly invalidUsername: "USERS_IMPORT.INVALID_USERNAME";
    readonly duplicateUsername: "USERS_IMPORT.DUPLICATE_USERNAME";
    readonly invalidName: "USERS_IMPORT.INVALID_NAME";
    readonly invalidContact: "USERS_IMPORT.INVALID_CONTACT";
    readonly invalidDate: "USERS_IMPORT.INVALID_DATE";
    readonly unsupportedRole: "USERS_IMPORT.UNSUPPORTED_ROLE";
    readonly administratorExcluded: "USERS_IMPORT.ADMINISTRATOR_EXCLUDED";
    readonly invalidRestrictionCause: "USERS_IMPORT.INVALID_RESTRICTION_CAUSE";
    readonly inconsistentRestriction: "USERS_IMPORT.INCONSISTENT_RESTRICTION";
};
export declare const legacyUserSourceSchema: z.ZodObject<{
    userName: z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>;
    firstName: z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>;
    lastName: z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>;
    date_created: z.ZodObject<{
        $date: z.ZodPipe<z.ZodString, z.ZodTransform<Date, string>>;
    }, z.core.$strict>;
    role: z.ZodPipe<z.ZodString, z.ZodTransform<"Coordinator" | "Distributor" | "Manager" | "Dobroru", string>>;
    isRestricted: z.ZodBoolean;
    causeOfRestriction: z.ZodOptional<z.ZodNullable<z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>>>;
    dateOfRestriction: z.ZodOptional<z.ZodNullable<z.ZodPipe<z.ZodString, z.ZodTransform<Date, string>>>>;
    phoneNumber: z.ZodPipe<z.ZodString, z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>>;
    email: z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>;
    telegramId: z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>;
    telegramNickname: z.ZodOptional<z.ZodNullable<z.ZodPipe<z.ZodPipe<z.ZodString, z.ZodTransform<string | null, string>>, z.ZodNullable<z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>>>>>;
    id: z.ZodOptional<z.ZodUnknown>;
    _id: z.ZodOptional<z.ZodUnknown>;
    __v: z.ZodOptional<z.ZodUnknown>;
    address: z.ZodOptional<z.ZodUnknown>;
}, z.core.$strict>;
type DraftContacts = UserDraft['draftContacts'];
export interface MappedImportUser {
    userName: string;
    firstName: string;
    lastName: string;
    dateOfStart: Date;
    roleName: typeof usersImportRoles[number];
    isRestricted: boolean;
    causeOfRestriction: string | null;
    dateOfRestriction: Date | null;
    patronymic: null;
    comment: null;
    draftAddress: UserDraft['draftAddress'];
    draftContacts: DraftContacts;
}
export interface UsersImportLimits {
    maxBytes: number;
    maxRecords: number;
    maxDepth: number;
}
export declare const defaultUsersImportLimits: Readonly<UsersImportLimits>;
export type UsersImportSourceResult = {
    summary: ImportSourceSummary & {
        sourceValid: true;
    };
    mappedUsers: MappedImportUser[];
} | {
    summary: ImportSourceSummary & {
        sourceValid: false;
    };
    mappedUsers: null;
};
/** Only summary is suitable for diagnostics. Mappings contain user data for later persistence. */
export declare function parseUsersImportSource(text: string, overrides?: Partial<UsersImportLimits>): UsersImportSourceResult;
export {};
