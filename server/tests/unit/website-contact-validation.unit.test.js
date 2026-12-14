import { Sequelize } from 'sequelize';
import { emailSchema, websiteSchema } from '../../../shared/dist/schemas/common.schema.js';
import { updateHomeDataSchema } from '../../../shared/dist/schemas/home.schema.js';
import { normalizeWebsiteUrl } from '../../../shared/dist/schemas/website-url.js';
import { regularExpression } from '../../models/contact-validation.js';
import HomeContactModel from '../../models/home-contact.js';

const modelWebsite = regularExpression('website');

test.each([
  ['https://bücher.de/a,b?q=x;y', 'https://xn--bcher-kva.de/a,b?q=x;y'],
  ['https://xn--bcher-kva.de/path', 'https://xn--bcher-kva.de/path'],
  ['пример.рф', 'xn--e1afmkfd.xn--p1ai'],
  ['https://example.xn--p1ai/', 'https://example.xn--p1ai/'],
  ['HTTPS://WWW.Example.COM/path#section', 'https://www.example.com/path#section'],
  ['example.test', 'example.test'],
  ['http://one-two.example.test/path%20name', 'http://one-two.example.test/path%20name'],
])('validates and normalizes %s through the shared website policy', (value, normalized) => {
  expect(normalizeWebsiteUrl(value)).toBe(normalized);
  expect(websiteSchema.parse('  ' + value + '  ')).toBe(value);
  expect(modelWebsite.test(value)).toBe(true);
  expect(modelWebsite.test(normalized)).toBe(true);
});

test.each([
  'https://-label.example', 'https://label-.example', 'https://foo_bar.example', 'https://a..example',
  'https://example.test.', 'https://' + 'l'.repeat(64) + '.example',
  'https://' + Array(5).fill('l'.repeat(63)).join('.') + '.example',
  'https://xn--a.example', 'https://xn--0.example', 'https://xn--a-ecp.example',
  'https://example.xn--', 'https://example.xn--hello-',
  'ftp://example.test/path', 'javascript:example.test', 'https:/example.test', '//example.test',
  'https://user:password@example.test/path', 'https://@example.test', 'https://example.test:443/path',
  'https://example%2etest', 'https://example.test\\path', 'http://127.0.0.1/', 'https://localhost/',
  'https://example.test?query=x', 'example.test#hash', 'https://example.test/path\u0000',
])('rejects invalid or unsupported website input %s consistently', value => {
  expect(normalizeWebsiteUrl(value)).toBeNull();
  expect(websiteSchema.safeParse(value).success).toBe(false);
  expect(modelWebsite.test(value)).toBe(false);
});

test('ordinary Home contact edits accept imported Punycode, Unicode edits, and Instagram through model validation', async () => {
  const value = normalizeWebsiteUrl('https://пример.рф/');
  const editedContactData = updateHomeDataSchema.parse({
    id: 1,
    changingData: {
      main: null, address: null, coordinations: null,
      contacts: { website: [value, 'https://пример.рф/new-page'], instagram: ['example_org'] },
    },
    restoringData: { addresses: null, officialNames: null, contacts: null, coordinations: null },
    outdatingData: { address: null, officialName: null, contacts: null, coordinations: null },
    deletingData: { officialNames: null, addresses: null, contacts: null, coordinations: null },
  });
  const sequelize = new Sequelize('postgres://fixture:fixture@127.0.0.1:1/test_fixture', { logging: false });
  try {
    const HomeContact = HomeContactModel(sequelize);
    for (const [type, values] of Object.entries(editedContactData.changingData.contacts)) {
      for (const content of values) await expect(HomeContact.build({ type, content }).validate()).resolves.toBeDefined();
    }
    await expect(HomeContact.build({ type: 'website', content: 'https://user@example.test' }).validate()).rejects.toThrow();
  } finally {
    await sequelize.close();
  }
});

test('email and other contact formats retain their previous validation rules', () => {
  expect(emailSchema.parse(' Test@Example.com ')).toBe('test@example.com');
  expect(regularExpression('email').test('test@example.xn--p1ai')).toBe(false);
  expect(regularExpression('email').test("first'last@example.com")).toBe(false);
  expect(regularExpression('phoneNumber', '+79001234567').test('+79001234567')).toBe(true);
  expect(regularExpression('instagram').test('example_org')).toBe(true);
  expect(regularExpression('instagram').test('invalid..handle')).toBe(false);
});
