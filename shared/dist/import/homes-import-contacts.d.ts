export declare const homeContactFields: {
    readonly website: "website";
    readonly email: "email";
    readonly vKontakte: "vKontakte";
    readonly instagram: "instagram";
    readonly phoneNumber: "phoneNumber";
    readonly otherContact: "otherContact";
};
export declare const partnerContactFields: {
    readonly partnerEmail: "email";
    readonly partnerPhoneNumber: "phoneNumber";
    readonly partnerWhatsApp: "whatsApp";
    readonly partnerVKontakte: "vKontakte";
    readonly partnerTelegramNickname: "telegramNickname";
    readonly partnerTelegramId: "telegramId";
    readonly partnerTelegramPhoneNumber: "telegramPhoneNumber";
    readonly partnerInstagram: "instagram";
    readonly partnerFacebook: "facebook";
    readonly partnerWebsite: "website";
    readonly partnerOtherContact: "otherContact";
};
declare const contactSchemas: {
    email: import("zod").ZodPipe<import("zod").ZodTransform<string, unknown>, import("zod").ZodEmail>;
    phoneNumber: import("zod").ZodPipe<import("zod").ZodTransform<{}, unknown>, import("zod").ZodString>;
    whatsApp: import("zod").ZodPipe<import("zod").ZodTransform<{}, unknown>, import("zod").ZodString>;
    telegramPhoneNumber: import("zod").ZodPipe<import("zod").ZodTransform<{}, unknown>, import("zod").ZodString>;
    telegramId: import("zod").ZodPipe<import("zod").ZodTransform<string, unknown>, import("zod").ZodString>;
    telegramNickname: import("zod").ZodPipe<import("zod").ZodTransform<string, unknown>, import("zod").ZodString>;
    vKontakte: import("zod").ZodPipe<import("zod").ZodTransform<string, unknown>, import("zod").ZodString>;
    instagram: import("zod").ZodPipe<import("zod").ZodTransform<string, unknown>, import("zod").ZodString>;
    facebook: import("zod").ZodPipe<import("zod").ZodTransform<string, unknown>, import("zod").ZodString>;
    otherContact: import("zod").ZodPipe<import("zod").ZodTransform<string, unknown>, import("zod").ZodString>;
};
export type HomesImportContactType = keyof typeof contactSchemas | 'website';
export type ContactSource = string | string[] | null | undefined;
type ContactProblem = 'invalid' | 'idn' | 'length' | 'model';
type ContactResult = {
    content: string;
} | {
    problem: ContactProblem;
};
export declare function normalizeImportContact(type: HomesImportContactType, value: string): ContactResult;
export declare function contactValues(type: HomesImportContactType, source: ContactSource): string[];
export declare function importContactKey(type: HomesImportContactType, content: string): string;
export {};
