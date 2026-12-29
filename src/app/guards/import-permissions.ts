import { birthdayOperations } from '../../../shared/schemas/birthdays-import.schema';
import { ADMINISTRATOR_ROLE_NAME } from '../../../shared/constants/administration';
import type { AuthUser } from '../../../shared/schemas/auth.schema';
import type { AuthService } from '../services/auth.service';

const usersImportOperations = ['IMPORT_USERS', 'ADD_NEW_USER'];
const homesImportOperations = ['IMPORT_HOMES', 'ADD_NEW_HOME', 'ADD_NEW_PARTNER', 'EDIT_PARTNER'];
const seniorsImportOperations = ['IMPORT_SENIORS', 'ADD_NEW_SENIOR'];
const volunteersImportOperations = ['IMPORT_VOLUNTEERS', 'ADD_NEW_VOLUNTEER'];

export function canImportUsers(auth: AuthService): boolean {
  return usersImportOperations.every(operation => auth.has(operation));
}

export function canImportHomes(auth: AuthService, user: AuthUser | null): boolean {
  return user?.roleName === ADMINISTRATOR_ROLE_NAME && !user.mustChangePassword &&
    homesImportOperations.every(operation => auth.has(operation));
}

export function canImportSeniors(auth: AuthService, user: AuthUser | null): boolean {
  return user?.roleName === ADMINISTRATOR_ROLE_NAME && !user.mustChangePassword &&
    seniorsImportOperations.every(operation => auth.has(operation));
}

export function canImportVolunteers(auth: AuthService, user: AuthUser | null): boolean {
  return user?.roleName === ADMINISTRATOR_ROLE_NAME && !user.mustChangePassword &&
    volunteersImportOperations.every(operation => auth.has(operation));
}

export function canPreviewBirthdays(auth: AuthService, user: AuthUser | null): boolean {
  return user?.roleName === ADMINISTRATOR_ROLE_NAME && !user.mustChangePassword &&
    birthdayOperations.every(operation => auth.has(operation));
}

export function canImportAny(auth: AuthService, user: AuthUser | null): boolean {
  return canImportUsers(auth) || canImportHomes(auth, user) || canImportSeniors(auth, user) ||
    canImportVolunteers(auth, user) || canPreviewBirthdays(auth, user);
}
