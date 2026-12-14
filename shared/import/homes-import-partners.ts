import { PARTNER_AFFILIATION } from '../constants/partners.js';

const nameWord = /^(?:\p{L}\.|[\p{L}\p{M}]+(?:[-‐‑'’][\p{L}\p{M}]+)*)$/u;
const initialWord = /^\p{L}\.$/u;
const patronymicEnding = /(?:ович|евич|ёвич|ьич|овна|евна|ёвна|ична|инична)$/iu;
const surnameEnding = /(?:ов|ова|ев|ева|ёв|ёва|ин|ина|ын|ына|ский|ская|ской|цкий|цкая|енко|ко|ук|юк|чук|щук|ых|их|ян|янц|дзе|швили|вич|ая|ой)$/iu;

export interface ParsedHomePartner {
  firstName: string;
  patronymic: string | null;
  lastName: string | null;
  position: string;
  affiliation: typeof PARTNER_AFFILIATION.VOLUNTEER_COORDINATOR | typeof PARTNER_AFFILIATION.HOME_REPRESENTATIVE;
}

export function normalizePartnerName(value: string) {
  return value.normalize('NFC').trim().replace(/\s+/gu, ' ').toLowerCase();
}

export type PartnerNameIssue =
  | 'unsafe_characters'
  | 'missing_name_position_separator'
  | 'missing_position'
  | 'unsupported_component_count'
  | 'invalid_name_component'
  | 'unclassified_second_component'
  | 'initial_without_other_name'
  | 'name_component_too_long'
  | 'position_too_long';

export function parseHomePartner(value: string, approvedSecondComponent?: 'lastName'):
  { partner: ParsedHomePartner } | { problem: 'ambiguous' | 'length'; reason: PartnerNameIssue } {
  const input = value.trim().normalize('NFC');
  if (/[\p{Cc}\p{Cf}\p{Cs}]/u.test(input)) return { problem: 'ambiguous', reason: 'unsafe_characters' };
  const match = /^(.*?)\s+[-–—](?:\s+|$)(.*)$/u.exec(input);
  if (!match) return { problem: 'ambiguous', reason: 'missing_name_position_separator' };
  const sourcePosition = match[2].trim();
  if (!sourcePosition) return { problem: 'ambiguous', reason: 'missing_position' };
  const names = match[1].trim().split(/\s+/u);
  if (names.length > 3) return { problem: 'ambiguous', reason: 'unsupported_component_count' };
  if (names.some(name => !nameWord.test(name))) return { problem: 'ambiguous', reason: 'invalid_name_component' };
  if (names.some(name => name.length > 50)) return { problem: 'length', reason: 'name_component_too_long' };
  if (sourcePosition.length > 150) return { problem: 'length', reason: 'position_too_long' };

  const [firstName, second, third] = names;
  let patronymic: string | null = null;
  let lastName: string | null = null;
  if (third) {
    patronymic = second;
    lastName = third;
  } else if (second) {
    if (patronymicEnding.test(second)) patronymic = second;
    else if (surnameEnding.test(second) || approvedSecondComponent === 'lastName') lastName = second;
    else return { problem: 'ambiguous', reason: 'unclassified_second_component' };
  }
  if (!second && initialWord.test(firstName)) return { problem: 'ambiguous', reason: 'initial_without_other_name' };
  const coordinator = sourcePosition.toLowerCase() === 'координатор';
  return { partner: {
    firstName,
    patronymic,
    lastName,
    position: coordinator ? 'волонтер' : sourcePosition,
    affiliation: coordinator ? PARTNER_AFFILIATION.VOLUNTEER_COORDINATOR : PARTNER_AFFILIATION.HOME_REPRESENTATIVE,
  } };
}
