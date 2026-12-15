import { changingContactsSchema, vKontakteControlSchema } from '../../../shared/dist/schemas/common.schema.js';
import { normalizeVkContactUrl, vkContactLink } from '../../../shared/dist/schemas/vk-contact.js';
import { contactValues, importContactKey, normalizeImportContact } from '../../../shared/dist/import/homes-import-contacts.js';
import { collectFlatContacts } from '../../controllers/ctrl-create-owner-contacts-address.js';
import { regularExpression } from '../../models/contact-validation.js';

const suffix = '/Cafe\u0301/a%2FB?q=vk.com;A,B#Fragment';
const legacy = `HTTPS://WWW.VK.COM${suffix}`;
const canonical = `https://vk.ru${suffix}`;

test('normalizes VK links in validation and storage inputs while retaining the exact URL suffix', () => {
  const contacts = { vKontakte: [legacy, canonical], website: [legacy], otherContact: [legacy, 'Note: vk.com'] };
  expect(vKontakteControlSchema.parse(` ${legacy} `)).toBe(canonical);
  expect(changingContactsSchema.parse(contacts)).toEqual({
    vKontakte: [canonical, canonical], website: [canonical], otherContact: [canonical, 'Note: vk.com'],
  });
  expect(collectFlatContacts(contacts)).toEqual([
    { type: 'vKontakte', content: canonical }, { type: 'website', content: canonical },
    { type: 'otherContact', content: canonical }, { type: 'otherContact', content: 'Note: vk.com' },
  ]);
  expect(regularExpression('vKontakte').test(canonical)).toBe(true);
  expect(normalizeVkContactUrl(canonical)).toBe(canonical);
  expect(vkContactLink('example_team')).toBe('https://vk.ru/example_team');
  expect(vkContactLink(`vk.com${suffix}`)).toBe(canonical);
});

test.each([
  'https://vk.com.example.test/path', 'https://notvk.com/path', 'https://example.test/vk.com#q',
  'https://vk.com@example.test/path', 'https://example.test@vk.com/path', 'https://vk.com:8080/path',
  'https://vK.com/path', 'https://vk.com\\@example.test', 'ftp://vk.com/path', 'Note: vk.com/profile',
])('leaves unrelated or malformed contact values alone (%s)', value => {
  expect(normalizeVkContactUrl(value)).toBeNull();
  expect(vKontakteControlSchema.safeParse(value).success).toBe(false);
});

test('imports VK paths and keeps equivalent bare handles and simple profile links matched', () => {
  expect(contactValues('vKontakte', `${legacy}; https://vk.ru/example_team`)).toEqual([legacy, 'https://vk.ru/example_team']);
  expect(contactValues('vKontakte', 'example_team; second_team')).toEqual(['example_team', 'second_team']);
  expect(normalizeImportContact('vKontakte', legacy)).toEqual({ content: canonical });
  expect(normalizeImportContact('website', legacy)).toEqual({ content: canonical });
  expect(normalizeImportContact('otherContact', legacy)).toEqual({ content: canonical });
  expect(importContactKey('vKontakte', 'https://vk.com/Example_Team/')).toBe(importContactKey('vKontakte', 'example_team'));
  expect(importContactKey('vKontakte', 'https://vk.ru/page?q=C')).not.toBe(importContactKey('vKontakte', 'https://vk.ru/page?q=c'));
});
