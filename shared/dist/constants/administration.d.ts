export declare const ADMINISTRATOR_ROLE_NAME = "Administrator";
export declare const optInAdministrativeOperations: ReadonlySet<string>;
export declare const reservedAdministrativeOperations: ReadonlySet<string>;
export declare function isOrdinaryMatrixPermissionLocked({ operation, object }: {
    operation: string;
    object: string;
}): boolean;
