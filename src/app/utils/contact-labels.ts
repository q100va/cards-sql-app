import type { ContactType } from '../interfaces/advanced-model';

export const TELEGRAM_CONTACT_TYPES = ['telegramId', 'telegramPhoneNumber', 'telegramNickname'] as const;

export const CONTACT_LABELS = {
  email: 'USER.CONTACTS.EMAIL_LABEL',
  phoneNumber: 'USER.CONTACTS.PHONE_NUMBER_LABEL',
  whatsApp: 'USER.CONTACTS.WHATSAPP_LABEL',
  telegram: 'USER.CONTACTS.TELEGRAM_LABEL',
  telegramId: 'NAV.FILTER.TELEGRAM_ID_OPT',
  telegramPhoneNumber: 'NAV.FILTER.TELEGRAM_PHONE_NUMBER_OPT',
  telegramNickname: 'NAV.FILTER.TELEGRAM_NICKNAME_OPT',
  vKontakte: 'USER.CONTACTS.VKONTAKTE_LABEL',
  instagram: 'USER.CONTACTS.INSTAGRAM_LABEL',
  facebook: 'USER.CONTACTS.FACEBOOK_LABEL',
  website: 'USER.CONTACTS.WEBSITE_LABEL',
  otherContact: 'USER.CONTACTS.OTHER_CONTACT_LABEL',
} as const satisfies Record<ContactType, string>;
