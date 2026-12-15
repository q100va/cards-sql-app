import {
  bulkUpdateSchema, seniorImportPhotoLinkSchema, seniorPreSchema, seniorRowSchema,
} from '../../../shared/dist/schemas/senior.schema.js';

const legacy = 'https://WWW.VK.COM/album/Photo%2FOne?Size=Large&next=vk.com#Caption';
const normalized = 'https://vk.ru/album/Photo%2FOne?Size=Large&next=vk.com#Caption';
const senior = { nursingHome: 'Fixture Home', firstName: 'Fixture', homeId: 1, gender: 'female', photoLink: legacy };

test('normalizes imported photo URLs in the worksheet, comparison, and bulk update inputs', () => {
  expect(seniorRowSchema.parse(senior).photoLink).toBe(normalized);
  expect(seniorPreSchema.parse({ ...senior, dayBirthday: null, monthBirthday: null, yearBirthday: null,
    dateOfConsent: null })).toMatchObject({ photoLink: normalized });

  const result = bulkUpdateSchema.parse({
    admitted: [senior], removed: [{ ...senior, id: 2 }],
    updated: [{ seniorId: 3, changes: { photoLink: legacy } }], homeId: 1, dateOfUpdate: '2026-01-01',
  });
  expect(result.admitted[0].photoLink).toBe(normalized);
  expect(result.updated[0].changes.photoLink).toBe(normalized);
  expect(result.removed[0].photoLink).toBe(legacy);
});

test('retains other photo values and the existing limits', () => {
  const unrelated = 'https://example.test/photos?vk.com#Caption';
  expect(seniorImportPhotoLinkSchema.parse(unrelated)).toBe(unrelated);
  expect(seniorImportPhotoLinkSchema.parse('   ')).toBeNull();
  expect(seniorImportPhotoLinkSchema.safeParse('x'.repeat(501)).success).toBe(false);
});
