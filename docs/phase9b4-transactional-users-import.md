# Phase 9B.4 transactional Users Import

Users Import creates all accounts in a single PostgreSQL transaction. The credentials are available only in the first successful commit response. A persistent, credential-free receipt lets the submitting Administrator determine whether a request committed after a lost response.

## Deployment and access

Apply `server/migrations/009b4-import-receipts.sql` with `psql --single-transaction --set=ON_ERROR_STOP=1` under the established deployment migration procedure. Initialization also creates the additive `import_receipts` table and unique index on fresh databases using the existing Sequelize sync convention. Receipts live independently of the audit retention window. Preserve them with the database backups because deleting them also removes idempotency history. There is no receipt cleanup job in this phase.

- Set `USERS_IMPORT_CONFIRMATION_KEY` to an independently generated 32-byte secret encoded as unpadded base64url. Load it through the deployment secret mechanism on all backend replicas. Rotate it through that mechanism and expect outstanding previews to require a new preview. Receipt lookup and matching committed requests use stored digests and can still reconcile after rotation.
- Set `USERS_IMPORT_DEPLOYMENT_ID` to a stable, unique identifier for this deployment using 1 to 128 ASCII letters, digits, dots, underscores or hyphens, beginning with a letter or digit. Coordinate matching settings and database endpoints across its replicas, and give every environment a distinct identifier. The token also binds the configured PostgreSQL host, port and database.
- `USERS_IMPORT_ENABLED=true` opens preview and commit. Omit it or use `false` outside the approved import window. Apply the setting consistently across every replica and ensure writes admitted under the old setting have drained before declaring the window closed. Runtime checks use each process’s configuration. Receipt lookup does not depend on the gate or signing key.
- All three endpoints require authentication, a live verified canonical Administrator role, `IMPORT_USERS`, and `ADD_NEW_USER`. Existing restricted-account, credential-version and mandatory-password-change behavior applies. Receipts are visible only to the submitting actor. Revocation of either grant, loss of verified Administrator status, restriction, or mandatory password change blocks lookup. A fresh session for the same actor can reconcile after an ordinary credential change once the actor again satisfies the access policy.

## API

Each endpoint is authenticated and returns `Cache-Control: no-store`. The two upload endpoints accept the raw UTF-8 JSON array as `application/json`, optionally with `charset=utf-8`. Use identity content encoding, preserve every byte for confirmation and commit, and omit filenames or multipart metadata. Limits remain 1 MiB, 100 records, and 16 levels of JSON nesting. Duplicate source property names are rejected by the existing parser. The routes apply the existing import actor and IP rate limits before reading uploads. The commit endpoint also limits concurrent hashing work per server process.

| Endpoint | Request | Successful response |
| --- | --- | --- |
| `POST /api/users/import/preview` | Original JSON bytes | `200` with the existing summary and a `confirmation` containing `token` and UTC `expiresAt` only when eligible |
| `POST /api/users/import/commit` | Original bytes, `Import-Confirmation`, and `Idempotency-Key` headers | `201` with `data.receipt`, `data.replayed=false`, and `data.credentials` with `userName`, `temporaryPassword` and `isRestricted` in source order. An identical committed request returns `200` with `data.receipt` and `data.replayed=true`. |
| `POST /api/users/import/receipt` | `Idempotency-Key` header and an empty body | `200` with the safe receipt as `data` or `404` when no committed receipt is visible to this actor |

Use a new random UUID or other high-entropy value as the idempotency key for a newly intended import. Keys are case-sensitive opaque strings of 16 to 128 letters, digits, underscores and hyphens. Keep keys and tokens out of URL parameters, telemetry, access logs and error reporting. Use the same key and exact bytes for an explicitly requested replay. Angular's auth interceptor does not automatically retry import requests or send their HTTP failures to diagnostics. The Phase 9B.5 client should also handle errors locally and omit all file, key, token and credential contents from application telemetry.

The token is `cards-import-v1.<payload>.<signature>`, where the payload is base64url JSON and the signature is HMAC-SHA256 over the format prefix and encoded payload. It expires after 15 minutes. It binds the exact upload SHA-256, entity, actor ID and credential version, deployment/database identity, contract and policy version, and a digest of the canonical Administrator and resolved target role identities and their current stored effective grants. Role descriptions and disabled display flags do not affect effective authority and are outside the reviewed digest. There is no raw source or credential content in the token. Preview runs in a read-only repeatable-read transaction and does not persist tokens or files.

## Commit, receipts and reconciliation

Commit checks for an existing actor-scoped receipt before requiring a current preview. Same key and same exact bytes return only the receipt, including when the token expired or is omitted. Same key with different bytes fails with `ERRORS.USERS_IMPORT.IDEMPOTENCY_CONFLICT`. A fresh commit requires an unexpired matching token. Gate closure denies commits including replays. Use the receipt endpoint after closure. A new key never overwrites existing accounts.

Before opening the write transaction, the server validates the source and prepares at most two active batches per process, each hashing one credential at a time with the existing peppered Argon2id helper. It checks that all generated 24-character passwords are distinct within the batch. `persistNewUser` retains historical start and restriction state, creates required contacts and the current UserSearch row, omits an empty address, sets `mustChangePassword=true` and `credentialVersion=0`, and creates no sessions. Ordinary user creation continues to use its existing contract and audit behavior.

The write transaction uses Phase 9B.3c ordering. It locks the actor user row before taking the shared role and role-permission table fence, then rechecks the live actor, feature gate, idempotency, confirmation, resolved target roles, effective grants and PostgreSQL username conflicts. The actor lock serializes writes using the same actor and the unique receipt index enforces entity, actor and key scope at the database level. The PostgreSQL case-insensitive username index arbitrates remaining races with other imports and ordinary creation. The database provides username insertion order for intersecting batches. A conflict rolls back every write. Only the approved source roles Distributor, Manager, Dobroru and Coordinator are accepted. Any stored effective reserved grant makes an otherwise approved target role ineligible.

The receipt stores the actor, opaque import ID, version, count, completion timestamp, correlation and SHA-256 request and key digests. The public receipt omits both digests. The one required dedicated `import_completed` audit event records outcome, aggregate count and references in the same transaction as accounts and receipt. The import suppresses duplicate generic audit snapshots for its own writes so contact values, account snapshots, password hashes and request digests stay out of the audit. Audit failure rolls back the whole batch. An import correlation ID is generated by the server and links the receipt and sanitized diagnostics.

| Failure | Operator response |
| --- | --- |
| Invalid or expired confirmation, deployment mismatch, or stale role state | Preview the original bytes again under current conditions and obtain a fresh confirmation. |
| Existing username or idempotency conflict | Investigate the account or reconcile the existing key. Correct the source deliberately before any new request. |
| `ERRORS.USERS_IMPORT.BUSY` or rate limiting | Wait. Preserve the original exact bytes and key, and reconcile before deciding whether to retry. |
| Disconnected client or `ERRORS.USERS_IMPORT.OUTCOME_UNCERTAIN` | Query the receipt endpoint using the original key and the same authorized actor. A `404` means no receipt was visible when checked and an in-flight commit may still finish. Reconcile again if execution is still uncertain. Avoid automatic replay. |
| Committed receipt with lost credential delivery | Use the existing ordinary password reset for the affected accounts. The system cannot recover the original passwords. Restricted accounts remain restricted. |

New write errors are returned with fixed codes and correlation only. Generic statement and parser exceptions are not forwarded. Use the original `201` response only in the authorized operator’s memory, deliver credentials individually through the approved secure channel, then clear them. Never save the response, record it in telemetry, or reuse the replay response as a credential source.

## Legacy relationship handoff

The product owner confirmed that dependent legacy MongoDB collections reference users by username. The approved Users source accepts and discards optional `id` and `_id` fields. Users Import requires no legacy user ID mapping table. Future dependent imports must look up the approved username against PostgreSQL using the same case-insensitive `lower("userName")` semantics and column collation as the uniqueness index, then use the returned PostgreSQL user ID for foreign keys. Validate unresolved references and any username rename history during the dependent entity's preview and recheck them inside its commit transaction.

For other entity types that later require a verified legacy ID mapping, the extension point remains the entity-specific write callback inside `executeImportTransaction`. Keep any such mapping outside public receipts and audits.

## Phase 9B.5

The Angular Data Import Center implements this workflow. See the [Phase 9B.5 report and local acceptance steps](phase9b5-data-import-center.md).

## Changed files

- Added `server/import/authorization.js`, `confirmation.js`, `receipts.js`, `transaction.js`, `transport.js` and `users-access.js`, plus `server/controllers/commit-users-import.js`.
- Added `server/models/import-receipt.js` and `server/migrations/009b4-import-receipts.sql`. Registered the model in `server/models/index.js` and startup in `server/app.js`.
- Extended `server/routes/users-import-preview-api.js`, `server/controllers/preview-users-import.js`, the shared creation and contact/address controllers, and the Administrator and Users Import role policy modules.
- Updated the server CORS, request-path, logging, correlation and error middleware, and client-log sanitizer. Updated the Angular HTTP interceptors and diagnostics path helper to protect import traffic.
- Extended `shared/schemas/import.schema.ts` and `users-import.schema.ts` and rebuilt their `shared/dist/schemas` JavaScript and declarations.
- Added the transactional import integration suite and updated the preview, logger, and Angular interceptor tests.

## Automated verification

| Check | Result |
| --- | --- |
| PostgreSQL import commit and preview | 34 passed across two suites. Includes a 25-user import, five injected persistence failures, live permission revocation, overlapping imports, concurrent ordinary creation, receipt reconciliation, credential lifecycle and rerunnable migration. |
| PostgreSQL regressions | 92 passed across eight Users, Roles, password reset, self-service change, mandatory change, credential-session, session API and client-log suites. |
| Server unit suite | 525 passed across 48 suites, including existing source parsing and mapping. |
| Angular HTTP interceptors | 18 passed in Chrome Headless, including import diagnostic suppression and no automatic replay. |
| Compilation and whitespace | Shared compilation, Angular application and spec TypeScript checks, and Git whitespace checks passed. |

Automated database verification used only identity-verified disposable loopback clusters and synthetic fixtures. No production database was accessed, no real legacy data was imported, and no real credentials were generated. Existing authorization, password, session, and privacy regression tests passed.

## Phase 9B.6 manual acceptance

The product owner confirmed the following manual results in the local environment.

- Local configuration and receipt indexes were verified. The Data Import Center was accessible, a valid file previewed successfully, and an invalid username was rejected.
- A transactional import succeeded. PostgreSQL contained the user, contacts, UserSearch entry, receipt, and audit record. Historical dates were preserved, and duplicate usernames were rejected.
- An imported user authenticated with the temporary password and completed the mandatory password change. The credential version increased from `0` to `1`. A restricted imported account was denied login.
- An interrupted import was explicitly resumed and completed. Russian and English localization were verified. The product owner reported that the interrupted-import recovery correction was committed and pushed.

Phase 9B is complete and ready for the next entity import. Dependent MongoDB collections reference users by username. Resolve those references to PostgreSQL user IDs using the existing case-insensitive username uniqueness semantics and column collation. [Angular acceptance record](phase9b5-data-import-center.md#phase-9b6-manual-acceptance-results)
