import {
  emailSchema, facebookSchema, instagramSchema, otherContactSchema, phoneNumberSchema,
  telegramIdSchema, telegramNicknameSchema, vKontakteSchema,
} from '../schemas/common.schema.js';
import { normalizeWebsiteUrl } from '../schemas/website-url.js';
import { normalizeVkContactUrl } from '../schemas/vk-contact.js';

export const homeContactFields = {
  website: 'website',
  email: 'email',
  vKontakte: 'vKontakte',
  instagram: 'instagram',
  phoneNumber: 'phoneNumber',
  otherContact: 'otherContact',
} as const;

export const partnerContactFields = {
  partnerEmail: 'email',
  partnerPhoneNumber: 'phoneNumber',
  partnerWhatsApp: 'whatsApp',
  partnerVKontakte: 'vKontakte',
  partnerTelegramNickname: 'telegramNickname',
  partnerTelegramId: 'telegramId',
  partnerTelegramPhoneNumber: 'telegramPhoneNumber',
  partnerInstagram: 'instagram',
  partnerFacebook: 'facebook',
  partnerWebsite: 'website',
  partnerOtherContact: 'otherContact',
} as const;

const contactSchemas = {
  email: emailSchema,
  phoneNumber: phoneNumberSchema,
  whatsApp: phoneNumberSchema,
  telegramPhoneNumber: phoneNumberSchema,
  telegramId: telegramIdSchema,
  telegramNickname: telegramNicknameSchema,
  vKontakte: vKontakteSchema,
  instagram: instagramSchema,
  facebook: facebookSchema,
  otherContact: otherContactSchema,
};

export type HomesImportContactType = keyof typeof contactSchemas | 'website';
export type ContactSource = string | string[] | null | undefined;

const phoneTypes = new Set<HomesImportContactType>(['phoneNumber', 'whatsApp', 'telegramPhoneNumber']);
const handleHosts = {
  instagram: ['instagram.com', 'www.instagram.com'],
  facebook: ['facebook.com', 'www.facebook.com'],
  telegramNickname: ['t.me', 'telegram.me'],
};
const modelEmail = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;
const unsafeContact = /[\p{Cc}\p{Cf}\p{Cs}]/u;
const unsafeFreeText = /[\u0000\p{Cs}]/u;

type ContactProblem = 'invalid' | 'idn' | 'length' | 'model';
type ContactResult = { content: string } | { problem: ContactProblem };

function parseWeb(value: string): URL | null {
  if (/[\s\\]/u.test(value) || /^(?:\/\/|https?:\/{0,1}(?!\/))/i.test(value)) return null;
  try {
    const url = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(value) ? value : 'https://' + value);
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password && !url.port ? url : null;
  } catch {
    return null;
  }
}

function asciiEmail(value: string): string | null {
  const match = /^([^@]+)@([^@]+)$/.exec(value);
  if (!match || /[\/:?#%@\\]/.test(match[2])) return null;
  const domain = parseWeb(match[2]);
  return domain ? match[1] + '@' + domain.hostname : null;
}

function providerHandle(type: keyof typeof handleHosts, value: string): string {
  if (!value.includes('/')) return value;
  const url = parseWeb(value);
  const match = url && /^\/([A-Za-z0-9_.]+)\/?$/.exec(url.pathname);
  if (!url || !match || url.search || url.hash || !handleHosts[type].includes(url.hostname)) return value;
  return type === 'telegramNickname' ? '@' + match[1] : match[1];
}

export function normalizeImportContact(type: HomesImportContactType, value: string): ContactResult {
  const trimmed = value.trim();
  const vk = type === 'vKontakte' || type === 'website' || type === 'otherContact' ? normalizeVkContactUrl(trimmed) : null;
  let content = vk ?? trimmed.normalize('NFC');
  if (type === 'website') {
    const normalized = normalizeWebsiteUrl(content);
    if (!normalized) return { problem: 'invalid' };
    return normalized.length > 255 ? { problem: 'length' } : { content: normalized };
  }
  if ((type === 'otherContact' ? unsafeFreeText : unsafeContact).test(content)) return { problem: 'invalid' };
  if (phoneTypes.has(type) && /[^+0-9(). \t\u00a0\u202f-]/u.test(content)) return { problem: 'invalid' };
  if (type === 'email') {
    const normalized = asciiEmail(content);
    if (!normalized) return { problem: 'invalid' };
    if (normalized.split('@')[1]?.split('.').at(-1)?.startsWith('xn--')) return { problem: 'idn' };
    content = normalized;
  }
  if (type === 'telegramNickname' || type === 'instagram' || type === 'facebook') {
    content = providerHandle(type, content);
  }
  const result = contactSchemas[type].safeParse(content);
  if (content.length > (type === 'email' ? 254 : 255) ||
      (type === 'email' && content.split('@')[0].length > 64)) return { problem: 'length' };
  if (!result.success) return { problem: 'invalid' };
  if (type === 'email' && !modelEmail.test(result.data)) return { problem: 'model' };
  return { content: result.data };
}

export function contactValues(type: HomesImportContactType, source: ContactSource): string[] {
  if (source == null) return [];
  const values = Array.isArray(source) ? source : [source];
  return values.flatMap(value => {
    if (type === 'otherContact') return [value.trim()];
    if (type === 'website' || type === 'vKontakte') {
      // Delimiters can be part of a URL path or query. Split only before an explicit next URL.
      const links = value.split(/\r\n?|\n|[,;]\s+(?=https?:\/\/)|\s+(?=https?:\/\/)/i).map(part => part.trim());
      return type === 'website' ? links : links.flatMap(part =>
        normalizeVkContactUrl(part) ? [part] : part.split(/[,;]+/).map(handle => handle.trim()));
    }
    const parts = value.split(/[\r\n;,]+/).map(part => part.trim());
    if (phoneTypes.has(type)) return parts.flatMap(part => part.split(/\s+(?=\+\d)/));
    if (type === 'email') return parts.flatMap(part => {
      const words = part.split(/\s+/);
      return words.every(word => word.includes('@')) ? words : [part];
    });
    return parts;
  });
}

export function importContactKey(type: HomesImportContactType, content: string): string {
  const kind = phoneTypes.has(type) ? 'phone' : type;
  if (type === 'vKontakte') {
    const url = normalizeVkContactUrl(content);
    const handle = url && /^(?:https?:\/\/)?vk\.ru\/([A-Za-z0-9_.]+)\/?$/.exec(url)?.[1];
    return kind + ':' + (handle ? handle.toLowerCase() : url ?? content.toLowerCase());
  }
  const key = type === 'telegramNickname' || type === 'instagram' || type === 'facebook'
    ? content.toLowerCase()
    : content;
  return kind + ':' + key;
}
