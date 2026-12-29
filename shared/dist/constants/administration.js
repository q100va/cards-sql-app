export const ADMINISTRATOR_ROLE_NAME = 'Administrator';
export const optInAdministrativeOperations = new Set([
    'IMPORT_USERS', 'IMPORT_HOMES', 'IMPORT_SENIORS', 'IMPORT_VOLUNTEERS', 'IMPORT_ORDERS',
]);
export const reservedAdministrativeOperations = new Set([
    'ADD_NEW_USER', 'EDIT_USER', 'DELETE_USER', 'BLOCK_USER', 'UNBLOCK_USER',
    'CHANGE_USER_PASSWORD', 'ADD_NEW_ROLE', 'EDIT_ROLE', 'DELETE_ROLE', ...optInAdministrativeOperations,
]);
export function isOrdinaryMatrixPermissionLocked({ operation, object }) {
    return operation === 'ALL_OPS_USERS' || object === 'roles';
}
