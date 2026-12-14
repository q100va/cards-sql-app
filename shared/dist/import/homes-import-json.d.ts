/** Check raw JSON after JSON.parse, which otherwise accepts duplicate object keys. */
export declare function inspectHomesImportJson(json: string, maxDepth: number): "IMPORT.NESTING_LIMIT" | "IMPORT.DUPLICATE_KEY" | undefined;
