import { PARTNER_AFFILIATION } from '../constants/partners.js';
export interface ParsedHomePartner {
    firstName: string;
    patronymic: string | null;
    lastName: string | null;
    position: string;
    affiliation: typeof PARTNER_AFFILIATION.VOLUNTEER_COORDINATOR | typeof PARTNER_AFFILIATION.HOME_REPRESENTATIVE;
}
export declare function normalizePartnerName(value: string): string;
export type PartnerNameIssue = 'unsafe_characters' | 'missing_name_position_separator' | 'missing_position' | 'unsupported_component_count' | 'invalid_name_component' | 'unclassified_second_component' | 'initial_without_other_name' | 'name_component_too_long' | 'position_too_long';
export declare function parseHomePartner(value: string, approvedSecondComponent?: 'lastName'): {
    partner: ParsedHomePartner;
} | {
    problem: 'ambiguous' | 'length';
    reason: PartnerNameIssue;
};
