# Homes and Partners import file

Upload one UTF-8 JSON object with `version: 1`, at most 1,000 homes, and a maximum file size of 2 MiB. The OpenAPI request schema is `homes-import.homesImportPackageSchema.input`. The server checks the original bytes for duplicate keys, nesting and size before validating the package.

- **Homes** use a unique, file-local 24-digit hexadecimal `id`. Use structured addresses with `countryId` 143 (Russia) or 19 (Belarus), region, district, locality, six-digit postal code, postal name and optional address detail. Preview resolves every reference within its parent. Each home includes at least one update timestamp in UTC with milliseconds, for example `2025-01-01T00:00:00.000Z`. The earliest and latest updates drive the existing start and restriction rules. Contacts use typed values and historical names are an array.
- **Partners** use a unique file-local `id` containing letters, digits, underscores or hyphens. Omit `existingPartnerId` to request a new record. Supply the target database ID to request reuse, with the expected name and incoming contacts. Preview verifies that the current target is active and that the submitted identity is compatible. The existing record keeps its scalar fields. Eligible new contacts are appended.
- **Relationships** list each `{ "homeId": "…", "partnerId": "…" }` pair once. To share a partner, use the same file-local partner ID for each home. Every partner must have at least one link.
- **Separations** record the explicit decision to keep identities distinct. Use `{ "partnerId": "first", "from": { "partnerId": "second" } }` for two file-local identities or `{ "partnerId": "first", "from": { "existingPartnerId": 165 } }` for a specific catalogue identity. Preview checks catalogue references and blocks restricted partners or restricted contact evidence. Similar names and contacts trigger review instead of creating a link automatically.

IDs used for homes and new partners only identify entities within the file. The database generates record IDs at Commit. The receipt records counts and recovery metadata.

## Convert an approved legacy batch

Run from a checkout with shared schemas built. Supply the approved legacy source and v2 decision file from any authorized location. The tool checks the exact source binding, translates the earlier decisions, and checks that the resulting package produces the same persistence plan. It creates a new file and reports only counts and the output digest.

```sh
node server/scripts/convert-homes-import.mjs --source "<private path>/approved-source.json" --resolutions "<private path>/approved-v2.json" --out "<private path>/homes-prepared.v1.json"
```

For a legacy batch naming existing Partner IDs, supply `--catalogue "<private path>/partner-snapshot.json"` with `partners` and `contacts` arrays from the approved offline snapshot. Keep that snapshot confidential. The tool performs no database queries. During an authorized Preview the server independently validates the current target database.
