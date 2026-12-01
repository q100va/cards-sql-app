import { User, UserAddress, UserContact, UserSearch } from '../models/index.js';
import { saveOwnerContactsAndAddress } from './ctrl-create-owner-contacts-address.js';
import { buildUserSearchContent } from './ctrl-user-search-content.js';

/** Persist a validated new user inside the caller's transaction. */
export async function persistNewUser(draft, { passwordHash, roleId, dateOfStart, mustChangePassword, credentialVersion }, transaction) {
  if (!transaction) throw new TypeError('User creation requires a transaction.');

  const user = await User.create({
    userName: draft.userName,
    password: passwordHash,
    firstName: draft.firstName,
    patronymic: draft.patronymic,
    lastName: draft.lastName,
    roleId,
    comment: draft.comment,
    isRestricted: draft.isRestricted,
    causeOfRestriction: draft.causeOfRestriction,
    dateOfRestriction: draft.dateOfRestriction,
    dateOfStart,
    mustChangePassword,
    credentialVersion,
  }, { transaction });

  await saveOwnerContactsAndAddress('user', user, draft, { UserContact, UserAddress }, transaction);
  const content = await buildUserSearchContent(user.id, transaction);
  await UserSearch.create({ userId: user.id, content }, { transaction });

  return user;
}
