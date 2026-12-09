# CARDS HTTP API

[openapi.json](openapi.json) is the generated OpenAPI 3.1 specification. It covers all 114 existing API operations across 18 groups and four development documentation operations. Express also handles implicit HEAD and OPTIONS requests and serves static files. Those framework behaviors are outside the explicit route inventory.

## Generate and check locally

From the repository root with Node.js 22 and development dependencies installed, run:

```text
npm run openapi:generate
npm run openapi:check
npm run openapi:test
```

Generation and checking compile the shared TypeScript schemas, then inspect route source and load the compiled shared contracts. They need no application process, database, secrets or network. The check validates the OpenAPI 3.1 structure, JSON Schema components and local references. It also checks unique operation IDs, required path parameters, exact route inventory coverage and artifact freshness.

The generator uses Zod 4's built-in JSON Schema conversion for both request and serialized response shapes. The team considered the Zod 4-compatible `@asteasolutions/zod-to-openapi` v8. Native conversion keeps the existing shared schemas as the source and avoids a schema registration dependency. Ajv, `ajv-formats` and `@apidevtools/openapi-schemas` validate the artifact offline. [Zod JSON Schema](https://zod.dev/json-schema) · [zod-to-openapi](https://github.com/asteasolutions/zod-to-openapi)

## Use the local Swagger UI

With the usual CARDS local development configuration and database, use the following PowerShell commands at the repository root:

```powershell
$env:NODE_ENV = 'development'
$env:OPENAPI_UI_ENABLED = 'true'
$env:PORT = '8080'
npm run server
```

Open [Swagger UI](http://localhost:8080/api-docs) or fetch the [JSON specification](http://localhost:8080/api-docs/openapi.json). All four documentation routes require this explicit opt-in, the exact Host `localhost:8080` and a direct loopback connection. They return HTTP 404 in production, even with the opt-in set. The JSON file lives outside the public static assets. Swagger UI and its assets are development-only. The UI disables persistent authorization and remote validation, and its interactive requests are confined to the same origin.

## Authentication and permissions

Operations declare bearer JWT access, refresh-cookie access or public access as applicable. Sign-in returns an access JWT in JSON and sets the refresh JWT in the HttpOnly `rt` cookie scoped to `/api/session`. The default lifetimes are 15 minutes and 30 days, respectively. The cookie is SameSite=Lax in development and Secure with SameSite=None in production. Use the same local browser session to exercise refresh and sign-out. A restricted account cannot obtain ordinary access. An account with mandatory password replacement must use the restricted credential workflow before calling ordinary authenticated endpoints. Each operation protected by grants documents them in `x-permissions`. Canonical Administrator identity is marked separately with `x-administrator-only`.

Users Import requires canonical Administrator identity plus `IMPORT_USERS` and `ADD_NEW_USER`. Preview and commit require the migration gate. Preserve the original UTF-8 JSON file and send its exact bytes, including whitespace. A successful preview issues a confirmation valid for 15 minutes. Use the same actor and idempotency key for a resumed commit. HTTP 201 can disclose temporary credentials once. HTTP 200 replay and receipt lookups return a receipt only. A missing receipt describes what was visible at lookup time. Receipt lookup remains available after the migration gate closes. Use synthetic files and credentials when exercising local documentation, and use a file-preserving HTTP client for preview and commit so the JSON is sent byte-for-byte.

## Document an endpoint

1. Implement and mount the route normally. The source inventory reads standard Express mount and route registrations, including direct app registrations before global parsers.
2. Add its contract entry in [contracts.mjs](../../server/openapi/contracts.mjs). Read the actual route, middleware, controller and tests for status codes, envelopes, content types, headers and conditional authorization. Point to exported shared Zod contracts for request and response shapes. Add a small explicit wire schema for an inline projection or a transport shape that lacks a shared contract.
3. For future entity imports, document only the routes that exist. Describe the actual source schema, media and byte rules, authorization, feature gates, commit and replay statuses, safe errors, receipts and caching. Keep any examples synthetic and omit credential, confirmation and idempotency values.
4. Regenerate the JSON, run the check and add focused assertions for new transport or security behavior.

## Wire schema limits

- Input components describe HTTP values before normalization. Output components describe serialized values. Dates serialize as ISO timestamps, `undefined` is omitted and strict objects keep their extra-property restrictions. Untyped source values receive explicit descriptions. Unknown conversions require a deliberate wire override.
- Explicit transport descriptions cover XLSX downloads and ranges, compact lookup projections, header-driven behavior, the inline senior-list comparator and the Users Import upload and replay branches. Report responses are JSON row and column data.
- The generator preserves structural unions, nullability and optional fields. Zod refinements and cross-field business checks can exceed the structural schema. For example, monthly occasions require a month and other types require its omission in queries or null in drafts. Owner restrictions couple the reason and date to restriction state, and closing a home requires the closure date. Order filters compare date, age and household bounds, constrain address filters and validate the selected gender proportions. Report frequency controls which month or quarter arrays apply.
- Runtime checks remain authoritative for normalization, actor ownership, eligibility, database state, role grants, duplicate JSON keys, and exact-byte import binding. Error codes describe known application failures. Dynamic audit payloads and application-specific error metadata can vary by action. Source inventory does not execute middleware to infer these rules or generated Express routes.
