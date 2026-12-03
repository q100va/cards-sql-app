export declare const ADMINISTRATOR_ROLE_NAME = "Administrator";
export declare const reservedAdministrativeOperations: ReadonlySet<string>;
export declare function isOrdinaryMatrixPermissionLocked({ operation, object }: {
    operation: string;
    object: string;
}): boolean;
