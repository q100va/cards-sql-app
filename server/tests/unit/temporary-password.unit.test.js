import { jest } from '@jest/globals';
import { temporaryPasswordSchema } from '../../../shared/dist/schemas/user.schema.js';

test('independent credentials meet the regular policy and work with Argon2id', async () => {
  const originalPepper = process.env.PASSWORD_PEPPER;
  process.env.PASSWORD_PEPPER = 'synthetic-unit-pepper';
  let helpers;
  try {
    helpers = await import('../../security/passwords.mjs');
  } finally {
    if (originalPepper === undefined) delete process.env.PASSWORD_PEPPER;
    else process.env.PASSWORD_PEPPER = originalPepper;
  }
  const { hashPassword, verify } = helpers;
  const { generateTemporaryPassword } = await import('../../security/temporary-password.js');
  const values = Array.from({ length: 32 }, () => generateTemporaryPassword());
  expect(new Set(values).size).toBe(values.length);
  expect(values.every(value => /^[A-Za-z0-9]{24}$/.test(value) && temporaryPasswordSchema.safeParse(value).success)).toBe(true);
  const hash = await hashPassword(values[0]);
  expect(hash).toMatch(/^\$argon2id\$/);
  expect(await verify(hash, values[0])).toBe(true);
  expect(await verify(hash, values[1])).toBe(false);
});

test('uses cryptographic uniform draws and rejects a full draw without a digit', async () => {
  jest.resetModules();
  const randomInt = jest.fn(bound => randomInt.mock.calls.length === 48 ? bound - 1 : 0);
  jest.unstable_mockModule('node:crypto', () => ({ randomInt }));
  const { generateTemporaryPassword } = await import('../../security/temporary-password.js');
  expect(generateTemporaryPassword()).toMatch(/^[A-Z]{23}[2-9]$/);
  expect(randomInt).toHaveBeenCalledTimes(48);
  expect(new Set(randomInt.mock.calls.map(([bound]) => bound)).size).toBe(1);
});
