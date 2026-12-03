import { z } from 'zod';
import {
  emailSchema, phoneNumberSchema, telegramIdSchema, telegramNicknameSchema,
} from './common.schema.js';
import { importConfirmationSchema, importIssueSchema, importReceiptSchema, importSourceSummarySchema, type ImportSourceSummary } from './import.schema.js';
import { temporaryPasswordSchema, userBlockingSchema, userDraftSchema, type UserDraft } from './user.schema.js';

export const usersImportRoles = ['Distributor', 'Manager', 'Dobroru', 'Coordinator'] as const;
const importRole = z.enum(usersImportRoles);

export const USERS_IMPORT_PREVIEW_ISSUE = {
  missingRole: 'USERS_IMPORT.MISSING_ROLE',
  protectedRole: 'USERS_IMPORT.PROTECTED_ROLE',
  existingUsername: 'USERS_IMPORT.EXISTING_USERNAME',
  equivalentUsername: 'USERS_IMPORT.DATABASE_EQUIVALENT_USERNAME',
} as const;

export const usersImportPreviewSchema = importSourceSummarySchema.extend({
  databaseValidation: z.enum(['not_checked', 'failed', 'passed']),
  databaseErrors: z.array(importIssueSchema.extend({ severity: z.literal('error') })),
  roleSummary: z.array(z.strictObject({
    roleName: importRole,
    records: z.number().int().positive(),
    status: z.enum(['allowed', 'missing', 'protected']),
  })),
  eligibleForConfirmation: z.boolean(),
  confirmation: importConfirmationSchema.optional(),
});

export const usersImportPreviewResponseSchema = z.strictObject({ data: usersImportPreviewSchema }).refine(
  ({ data }) => Boolean(data.confirmation) === data.eligibleForConfirmation &&
    (!data.confirmation || (data.sourceValid && data.databaseValidation === 'passed')),
);

const usersImportReceipt = importReceiptSchema.extend({ entityType: z.literal('users') });
export const usersImportReceiptResponseSchema = z.strictObject({ data: usersImportReceipt });
export const usersImportCommitResponseSchema = z.strictObject({
  data: z.discriminatedUnion('replayed', [
    z.strictObject({ receipt: usersImportReceipt, replayed: z.literal(true) }),
    z.strictObject({
      receipt: usersImportReceipt,
      replayed: z.literal(false),
      credentials: z.array(z.strictObject({
        userName: userDraftSchema.shape.userName,
        temporaryPassword: temporaryPasswordSchema,
        isRestricted: z.boolean(),
      })).min(1).max(100),
    }),
  ]),
}).refine(({ data }) => data.replayed || data.credentials.length === data.receipt.recordCount);

export const USERS_IMPORT_ISSUE = {
  fileTooLarge: 'IMPORT.FILE_TOO_LARGE',
  invalidJson: 'IMPORT.INVALID_JSON',
  duplicateKey: 'IMPORT.DUPLICATE_KEY',
  nestingLimit: 'IMPORT.NESTING_LIMIT',
  invalidRoot: 'IMPORT.INVALID_ROOT',
  emptyArray: 'IMPORT.EMPTY_ARRAY',
  recordLimit: 'IMPORT.RECORD_LIMIT',
  invalidRow: 'IMPORT.INVALID_ROW',
  required: 'IMPORT.REQUIRED',
  invalidType: 'IMPORT.INVALID_TYPE',
  unsupportedField: 'IMPORT.UNSUPPORTED_FIELD',
  normalized: 'IMPORT.NORMALIZED',
  invalidUsername: 'USERS_IMPORT.INVALID_USERNAME',
  duplicateUsername: 'USERS_IMPORT.DUPLICATE_USERNAME',
  invalidName: 'USERS_IMPORT.INVALID_NAME',
  invalidContact: 'USERS_IMPORT.INVALID_CONTACT',
  invalidDate: 'USERS_IMPORT.INVALID_DATE',
  unsupportedRole: 'USERS_IMPORT.UNSUPPORTED_ROLE',
  administratorExcluded: 'USERS_IMPORT.ADMINISTRATOR_EXCLUDED',
  invalidRestrictionCause: 'USERS_IMPORT.INVALID_RESTRICTION_CAUSE',
  inconsistentRestriction: 'USERS_IMPORT.INCONSISTENT_RESTRICTION',
} as const;
const issueCode = USERS_IMPORT_ISSUE;
type IssueCode = typeof issueCode[keyof typeof issueCode];

const unsafeIdentityCharacters = /[\p{Cc}\p{Cf}\p{Cs}]/u;
const unsupportedTextCharacters = /[\u0000\p{Cs}]/u;
const unexpectedPhoneCharacter = /[^+0-9(). -]/;
const timestamp = /^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?(Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)(?![\s\S])/;

function validatedString(schema: z.ZodType<string>, code: IssueCode) {
  return z.string().transform((value, ctx) => {
    const parsed = schema.safeParse(value);
    if (parsed.success) return parsed.data;
    ctx.addIssue({ code: 'custom', message: code });
    return z.NEVER;
  });
}

function strictTimestamp(utcOnly: boolean) {
  return z.string().transform((value, ctx) => {
    const match = timestamp.exec(value);
    if (match && !match[1].startsWith('0000') && match[2] !== '-00:00' && (!utcOnly || match[2] === 'Z')) {
      const calendarDay = new Date(`${match[1]}T00:00:00.000Z`);
      const instant = new Date(value);
      if (Number.isFinite(+calendarDay) && calendarDay.toISOString().slice(0, 10) === match[1] &&
          instant.getUTCFullYear() >= 1 && instant.getUTCFullYear() <= 9999) return instant;
    }
    ctx.addIssue({ code: 'custom', message: issueCode.invalidDate });
    return z.NEVER;
  });
}

const userName = validatedString(userDraftSchema.shape.userName, issueCode.invalidUsername)
  .refine(value => !unsafeIdentityCharacters.test(value), issueCode.invalidUsername);

export const legacyUserSourceSchema = z.strictObject({
  userName,
  firstName: validatedString(userDraftSchema.shape.firstName, issueCode.invalidName)
    .refine(value => !unsafeIdentityCharacters.test(value), issueCode.invalidName),
  lastName: validatedString(userDraftSchema.shape.lastName, issueCode.invalidName)
    .refine(value => !unsafeIdentityCharacters.test(value), issueCode.invalidName),
  date_created: z.strictObject({ $date: strictTimestamp(true) }),
  role: z.string().transform((value, ctx) => {
    const role = importRole.safeParse(value);
    if (role.success) return role.data;
    ctx.addIssue({
      code: 'custom',
      message: value.trim().toLowerCase() === 'administrator' ? issueCode.administratorExcluded : issueCode.unsupportedRole,
    });
    return z.NEVER;
  }),
  isRestricted: z.boolean(),
  causeOfRestriction: validatedString(userBlockingSchema.shape.causeOfRestriction, issueCode.invalidRestrictionCause)
    .refine(value => !unsupportedTextCharacters.test(value), issueCode.invalidRestrictionCause).nullish(),
  dateOfRestriction: strictTimestamp(false).nullish(),
  phoneNumber: z.string().refine(value => !unexpectedPhoneCharacter.test(value), issueCode.invalidContact)
    .pipe(validatedString(phoneNumberSchema, issueCode.invalidContact)),
  // The persistent UserContact email validator also excludes apostrophes.
  email: validatedString(emailSchema, issueCode.invalidContact)
    .refine(value => !value.includes("'"), issueCode.invalidContact),
  telegramId: validatedString(telegramIdSchema, issueCode.invalidContact),
  telegramNickname: z.string().transform(value => value.trim() || null)
    .pipe(validatedString(telegramNicknameSchema, issueCode.invalidContact).nullable()).nullish(),
  id: z.unknown().optional(),
  _id: z.unknown().optional(),
  __v: z.unknown().optional(),
  address: z.unknown().optional(),
}).superRefine((user, ctx) => {
  for (const field of ['causeOfRestriction', 'dateOfRestriction'] as const) {
    if (user.isRestricted !== (user[field] != null)) {
      ctx.addIssue({ code: 'custom', path: [field], message: issueCode.inconsistentRestriction });
    }
  }
});

type ValidatedLegacyUser = z.output<typeof legacyUserSourceSchema>;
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

function mapUser(user: ValidatedLegacyUser): MappedImportUser {
  return {
    userName: user.userName,
    firstName: user.firstName,
    lastName: user.lastName,
    dateOfStart: user.date_created.$date,
    roleName: user.role,
    isRestricted: user.isRestricted,
    causeOfRestriction: user.causeOfRestriction ?? null,
    dateOfRestriction: user.dateOfRestriction ?? null,
    patronymic: null,
    comment: null,
    draftAddress: { countryId: null, regionId: null, districtId: null, localityId: null },
    draftContacts: {
      phoneNumber: [user.phoneNumber],
      whatsApp: [user.phoneNumber],
      telegramPhoneNumber: [user.phoneNumber],
      email: [user.email],
      telegramId: [user.telegramId],
      telegramNickname: user.telegramNickname ? [user.telegramNickname] : [],
      vKontakte: [], instagram: [], facebook: [], website: [], otherContact: [],
    },
  };
}

export interface UsersImportLimits {
  maxBytes: number;
  maxRecords: number;
  maxDepth: number;
}

export const defaultUsersImportLimits: Readonly<UsersImportLimits> = Object.freeze({
  maxBytes: 1024 * 1024,
  maxRecords: 100,
  maxDepth: 16,
});

export type UsersImportSourceResult =
  | { summary: ImportSourceSummary & { sourceValid: true }; mappedUsers: MappedImportUser[] }
  | { summary: ImportSourceSummary & { sourceValid: false }; mappedUsers: null };

type BlockingIssue = ImportSourceSummary['blockingErrors'][number];
type Warning = ImportSourceSummary['warnings'][number];

function fileFailure(code: IssueCode, totalRecords: number | null = null): UsersImportSourceResult {
  return {
    summary: { sourceValid: false, totalRecords, validRecords: 0, invalidRecords: 0,
      blockingErrors: [{ code, severity: 'error' }], warnings: [] },
    mappedUsers: null,
  };
}

// JSON.parse establishes grammar first. This pass sees the original property
// tokens, including keys JSON.parse would overwrite and escape-equivalent keys.
function inspectJsonStructure(text: string, maxDepth: number): IssueCode | undefined {
  const containers: ({ keys: Set<string>; expectingKey: boolean } | null)[] = [];
  for (const [token] of text.matchAll(/"[^"\\]*(?:\\[\s\S][^"\\]*)*"|[{}\[\],]/g)) {
    const parent = containers.at(-1);
    switch (token) {
      case '{':
      case '[':
        if (containers.length === maxDepth) return issueCode.nestingLimit;
        containers.push(token === '{' ? { keys: new Set(), expectingKey: true } : null);
        break;
      case '}':
      case ']':
        containers.pop();
        break;
      case ',':
        if (parent) parent.expectingKey = true;
        break;
      default:
        if (parent?.expectingKey) {
          const key: string = JSON.parse(token);
          if (parent.keys.has(key)) return issueCode.duplicateKey;
          parent.keys.add(key);
          parent.expectingKey = false;
        }
    }
  }
  return undefined;
}

const fieldPaths = new Set([...Object.keys(legacyUserSourceSchema.shape), 'date_created.$date']);
const knownCodes = new Set<string>(Object.values(issueCode));

function rowIssue(issue: z.core.$ZodIssue, source: unknown, row: number): BlockingIssue {
  const path = issue.path.join('.');
  const field = fieldPaths.has(path) ? path : undefined;
  let code: IssueCode;
  if (issue.code === 'unrecognized_keys') {
    code = issueCode.unsupportedField;
  } else if (!field) {
    code = issueCode.invalidRow;
  } else if (issue.code === 'invalid_type') {
    const value = field === 'date_created.$date'
      ? (source as { date_created: { $date?: unknown } }).date_created.$date
      : (source as Record<string, unknown>)[field];
    code = value === undefined ? issueCode.required : issueCode.invalidType;
  } else if (issue.code === 'custom' && knownCodes.has(issue.message)) {
    code = issue.message as IssueCode;
  } else {
    code = issueCode.invalidType;
  }
  return { row, ...(field && { field }), code, severity: 'error' };
}

const normalizedFields = [
  'userName', 'firstName', 'lastName', 'email', 'phoneNumber', 'telegramId', 'telegramNickname', 'causeOfRestriction',
] as const;

/** Only summary is suitable for diagnostics. Mappings contain user data for later persistence. */
export function parseUsersImportSource(text: string, overrides: Partial<UsersImportLimits> = {}): UsersImportSourceResult {
  const { maxBytes, maxRecords, maxDepth } = { ...defaultUsersImportLimits, ...overrides };
  if ([maxBytes, maxRecords, maxDepth].some(limit => !Number.isSafeInteger(limit) || limit < 1)) {
    throw new RangeError('Users import limits must be positive safe integers.');
  }
  if (text.length > maxBytes || new TextEncoder().encode(text).byteLength > maxBytes) {
    return fileFailure(issueCode.fileTooLarge);
  }

  const json = text.replace(/^\uFEFF/, '');
  let source: unknown;
  try {
    source = JSON.parse(json);
  } catch {
    return fileFailure(issueCode.invalidJson);
  }
  if (!Array.isArray(source)) return fileFailure(issueCode.invalidRoot);
  if (!source.length) return fileFailure(issueCode.emptyArray, 0);
  if (source.length > maxRecords) return fileFailure(issueCode.recordLimit, source.length);
  const structureError = inspectJsonStructure(json, maxDepth);
  if (structureError) return fileFailure(structureError, source.length);

  const blockingErrors: BlockingIssue[] = [];
  const warnings: Warning[] = [];
  const mappedUsers: MappedImportUser[] = [];
  const usernameRows = new Map<string, number[]>();
  source.forEach((raw: unknown, index) => {
    const row = index + 1;
    const parsed = legacyUserSourceSchema.safeParse(raw);
    const candidate = parsed.success
      ? parsed.data.userName
      : userName.safeParse((raw as { userName?: unknown } | null)?.userName).data;
    if (candidate !== undefined) {
      const key = candidate.toLowerCase();
      const matches = usernameRows.get(key) ?? [];
      matches.push(row);
      usernameRows.set(key, matches);
    }
    if (!parsed.success) {
      blockingErrors.push(...parsed.error.issues.map(issue => rowIssue(issue, raw, row)));
      return;
    }
    const validated = parsed.data;
    for (const field of normalizedFields) {
      if ((raw as Record<string, unknown>)[field] !== validated[field]) {
        warnings.push({ row, field, code: issueCode.normalized, severity: 'warning' });
      }
    }
    mappedUsers.push(mapUser(validated));
  });

  for (const rows of usernameRows.values()) {
    if (rows.length < 2) continue;
    for (const row of rows) {
      blockingErrors.push({ row, field: 'userName', code: issueCode.duplicateUsername, severity: 'error' });
    }
  }
  const invalidRecords = new Set(blockingErrors.map(issue => issue.row)).size;
  const summary = {
    totalRecords: source.length,
    validRecords: source.length - invalidRecords,
    invalidRecords,
    blockingErrors,
    warnings,
  };
  return invalidRecords
    ? { summary: { ...summary, sourceValid: false }, mappedUsers: null }
    : { summary: { ...summary, sourceValid: true }, mappedUsers };
}
