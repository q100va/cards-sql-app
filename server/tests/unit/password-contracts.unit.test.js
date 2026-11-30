import { adminPasswordResetResponseSchema, adminPasswordResetSchema, changePasswordSchema, selfPasswordChangeSchema, updateUserDataSchema, userDraftSchema } from '../../../shared/dist/schemas/user.schema.js';
import { signInReqSchema } from '../../../shared/dist/schemas/auth.schema.js';
import { Sequelize } from 'sequelize';
import UserModel from '../../models/user.js';

const change = (newPassword, currentPassword) => ({
  userId: 1, newPassword, ...(currentPassword === undefined ? {} : { currentPassword }),
});

test('the User model defaults credential state and rejects an invalid version before persistence', async () => {
  const sequelize = new Sequelize('postgres://fixture:fixture@127.0.0.1:1/test_fixture', { logging: false });
  const User = UserModel(sequelize);
  const attributes = {
    userName: 'synthetic', firstName: 'Synthetic', lastName: 'User', password: 'fixture',
  };
  try {
    const user = User.build(attributes);
    expect(user.mustChangePassword).toBe(false);
    expect(user.credentialVersion).toBe(0);
    await expect(user.validate()).resolves.toBe(user);
    await expect(User.build({ ...attributes, credentialVersion: -1 }).validate()).rejects.toThrow();
    await expect(User.build({ ...attributes, credentialVersion: 1.5 }).validate()).rejects.toThrow();
    await expect(User.build({ ...attributes, credentialVersion: null }).validate()).rejects.toThrow();
  } finally {
    await sequelize.close();
  }
});
const signIn = password => ({ userName: 'synthetic', password });
const passwordOfLength = length => 'Aa1' + 'x'.repeat(length - 3);

test('administrator reset contracts allow only the target and the exact credential response', () => {
  const request = { userId: 1 };
  expect(adminPasswordResetSchema.parse(request)).toEqual(request);
  for (const field of ['password', 'newPassword', 'passwordHash', 'credentialVersion', 'mustChangePassword', 'role']) {
    expect(adminPasswordResetSchema.safeParse({ ...request, [field]: 'unexpected' }).success).toBe(false);
  }
  const response = { code: 'SUCCESS.UPDATED', data: { temporaryPassword: passwordOfLength(24) } };
  expect(adminPasswordResetResponseSchema.parse(response)).toEqual(response);
  expect(adminPasswordResetResponseSchema.safeParse({ ...response, auditId: 1 }).success).toBe(false);
  expect(adminPasswordResetResponseSchema.safeParse({
    ...response, data: { ...response.data, token: 'unexpected' },
  }).success).toBe(false);
});

describe('password contracts', () => {
  test.each([[7, false, true], [8, true, true], [256, true, true], [257, false, false]])(
    'checks %i characters against create, change and verification bounds',
    (length, validNew, validCurrent) => {
      const password = passwordOfLength(length);
      expect(userDraftSchema.shape.password.safeParse(password).success).toBe(validNew);
      expect(changePasswordSchema.safeParse(change(password)).success).toBe(validNew);
      expect(selfPasswordChangeSchema.safeParse({ currentPassword: 'x', newPassword: password }).success).toBe(validNew);
      expect(changePasswordSchema.safeParse(change('Synthetic1', password)).success).toBe(validCurrent);
      expect(selfPasswordChangeSchema.safeParse({ currentPassword: password, newPassword: 'Synthetic1' }).success).toBe(validCurrent);
      expect(signInReqSchema.safeParse(signIn(password)).success).toBe(validCurrent);
    },
  );

  test.each(['12345678', 'abcdefgh', '\u00e9\u00e9\u00e912345'])('rejects new passwords missing required composition', (password) => {
    expect(userDraftSchema.shape.password.safeParse(password).success).toBe(false);
    expect(changePasswordSchema.safeParse(change(password)).success).toBe(false);
    expect(selfPasswordChangeSchema.safeParse({ currentPassword: 'x', newPassword: password }).success).toBe(false);
  });

  test.each([' x ', ' ', '#'])('keeps current passwords exact without new-password composition', (current) => {
    expect(signInReqSchema.parse(signIn(current)).password).toBe(current);
    expect(changePasswordSchema.parse(change(' Synthetic1 ', current))).toEqual({
      userId: 1, newPassword: 'Synthetic1', currentPassword: current,
    });
    expect(userDraftSchema.shape.password.parse(' Synthetic1 ')).toBe('Synthetic1');
    expect(selfPasswordChangeSchema.parse({ currentPassword: current, newPassword: ' Synthetic1 ' })).toEqual({
      currentPassword: current, newPassword: 'Synthetic1',
    });
  });

  test('empty current passwords fail while the legacy reset request may omit it', () => {
    expect(changePasswordSchema.safeParse(change('Synthetic1', '')).success).toBe(false);
    expect(signInReqSchema.safeParse(signIn('')).success).toBe(false);
    expect(changePasswordSchema.safeParse(change('Synthetic1')).success).toBe(true);
  });

  test('over-limit new passwords retain a translatable issue', () => {
    const result = userDraftSchema.shape.password.safeParse(passwordOfLength(257));
    expect(result.error.issues).toEqual([expect.objectContaining({
      message: 'FORM_VALIDATION.USER.MAX_PASSWORD',
    })]);
  });

  test.each(['mustChangePassword', 'credentialVersion'])('rejects %s on writable user endpoints', (field) => {
    const draft = {
      id: null, userName: 'synthetic', password: 'Synthetic1', firstName: 'Synthetic',
      lastName: 'User', patronymic: null, roleId: 1, isRestricted: false, comment: null,
      causeOfRestriction: null, dateOfRestriction: null,
      draftAddress: { countryId: null, regionId: null, districtId: null, localityId: null },
      draftContacts: {
        email: ['synthetic@example.test'], phoneNumber: ['+12025550101'],
        telegramId: ['#1234567'], telegramPhoneNumber: ['+12025550102'],
        whatsApp: [], telegramNickname: [], vKontakte: [], instagram: [], facebook: [], website: [],
        otherContact: [],
      },
    };
    const update = {
      id: 1, changingData: { main: { firstName: 'Synthetic' }, address: null, contacts: null },
      restoringData: { addresses: null, names: null, userNames: null, contacts: null },
      outdatingData: { address: null, names: null, userName: null, contacts: null },
      deletingData: { userNames: null, names: null, addresses: null, contacts: null },
    };
    expect(userDraftSchema.safeParse(draft).success).toBe(true);
    expect(updateUserDataSchema.safeParse(update).success).toBe(true);
    expect(userDraftSchema.safeParse({ ...draft, [field]: 1 }).success).toBe(false);
    expect(updateUserDataSchema.safeParse({ ...update, [field]: 1 }).success).toBe(false);
    expect(updateUserDataSchema.safeParse({
      ...update, changingData: { ...update.changingData, main: { firstName: 'Synthetic', [field]: 1 } },
    }).success).toBe(false);
    expect(changePasswordSchema.safeParse({ ...change('Synthetic1'), [field]: 1 }).success).toBe(false);
  });
});

test.each([
  { newPassword: 'Synthetic1' }, { currentPassword: 'x' },
  { currentPassword: 4, newPassword: 'Synthetic1' },
  { currentPassword: 'x', newPassword: 4 },
  { currentPassword: 'x', newPassword: 'Synthetic1', userId: 42 },
  { currentPassword: 'x', newPassword: 'Synthetic1', credentialVersion: 0 },
  { currentPassword: 'x', newPassword: 'Synthetic1', roleId: 1, mustChangePassword: false },
])('the self-change request rejects missing, invalid or extra fields', body => {
  expect(selfPasswordChangeSchema.safeParse(body).success).toBe(false);
});
