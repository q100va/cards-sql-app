export const ADMINISTRATOR_ROLE_NAME = 'Administrator';
export const reservedAdministrativeOperations: ReadonlySet<string> = new Set([
  'ADD_NEW_USER', 'EDIT_USER', 'DELETE_USER', 'BLOCK_USER', 'UNBLOCK_USER',
  'CHANGE_USER_PASSWORD', 'ADD_NEW_ROLE', 'EDIT_ROLE', 'DELETE_ROLE', 'IMPORT_USERS',
]);

export function isOrdinaryMatrixPermissionLocked({ operation, object }: { operation: string; object: string }): boolean {
  return operation === 'ALL_OPS_USERS' || object === 'roles';
}
