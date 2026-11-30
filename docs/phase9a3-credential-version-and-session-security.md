# Phase 9A.3 — Credential version and session security

## Inventory and implementation

| Path | Credential/session behavior |
| --- | --- |
| `server/controllers/token.js` | Both tokens carry the current persisted integer `credentialVersion`. Existing HS256, issuer, audience, secrets, TTL settings, cookie flags, and response envelopes are retained. Issuance rejects invalid model state. |
| `server/middlewares/check-auth.js` | Required and optional authentication validate the signature, identity claims and version. A single User primary-key lookup joins the current Role for its name and selects only authentication fields. Deleted, restricted, stale or invalid-role accounts fail closed, including on a lookup error. Optional auth leaves the request anonymous. No production caller of optional auth was found. |
| `server/middlewares/require-permission.js` and protected routers | The existing live grant lookup now receives the current stored role ID. Role and grant changes affect the next request without a version increment. Users, reports, downloads and other routers using the same required middleware receive this protection. The protected workbook route has no separate bearer implementation. |
| `server/routes/session-api.js` | Sign-in verifies Argon2 outside the transaction, then locks the user and rechecks username, password hash, version, current restriction and timed lock. Login success resets temporary failure state and issues the session inside that transaction. Failed attempts update current throttle state under the same user lock. Automatic administrative restriction increments version and revokes refresh rows atomically. |
| `server/routes/session-api.js` refresh and logout | Refresh validates the signed version, locks the user first, checks current authorization state, then locks and rotates the matching persisted row. Logout clears the cookie and coordinates revocation of its presented refresh row using the same order. The previously recorded successor remains independent, as in the existing logout design. |
| `server/routes/users-api.js` | Normal account creation starts with version zero. The existing mixed-purpose password endpoint preserves its permission and self-verification contract. It hashes outside the transaction and, under the user lock, compares both the stored credential version and verified hash snapshot. Password, version and refresh deletion commit together. Self-change also verifies that the authorizing request still represents that version. Mandatory state is preserved. |
| `server/routes/users-api.js` restriction, role and deletion | Both manual block and general update with restriction increment the version and remove refresh rows. Unblock leaves the invalidating version in place. The general update takes the same user lock before changing role or restriction. Deletion locks the user before checking dependencies and deleting refresh rows and the account. The database row update serializes the dedicated unblock path with issuance. A timed sign-in lock remains a distinct state and does not revoke otherwise valid sessions. |
| Bootstrap and isolated test reset | Bootstrap creates new default-version credentials. Existing-admin repair touches contacts/search only. The guarded Cypress reset uses the shared credential protocol if a seed user already exists. No real reset was executed. |

The shared transaction primitives are in `server/security/credential-state.js`. No new permissions or frontend response contracts were introduced. Existing Users DTO masking from 9A.2 is retained. Test fixtures now use persisted actors rather than bearer identities that do not exist.

Other changed files include the diagnostic boundary in `server/logging/request-path.js`, `server/middlewares/request-logger.js`, `server/middlewares/error-handler.js` and `server/audit/audit-auth.js`, and the guarded fixture path in `server/scripts/reset-test-db.mjs`. Coverage changes are in `server/tests/int/credential-session.int.test.js`, the integration token factory and endpoint specs, the auth/token/session/audit unit specs, the Cypress reset fixture spec, and `server/tests/bootstrap/deployment.mjs`. The uncommitted Phase 9A.2 migration and password contracts remain in the working tree.

## JWT and transaction contract

`credentialVersion` is a JSON integer from zero through the PostgreSQL integer maximum. A missing, negative, fractional, string or stale value is rejected. Refresh and access validation have no legacy fallback. Authentication failures use 401. Successfully authenticated users lacking a required grant still receive 403. A credential write that loses the target snapshot race returns the existing password-not-changed conflict.

The lock order is **user row, then refresh token rows**, held through commit. The User lock targets only the joined User table. Password verification and hashing run before acquiring the lock. Under the lock, sign-in and replacement compare their snapshots, while refresh verifies the version in its signed cookie against the freshly locked row. A password or administrative restriction that commits first prevents stale issuance. If issuance commits first, the later mutation increments the version and revokes those refresh rows. Requests authenticated after commit reject the former token on their next request. A request already authenticated and executing can finish. Logout retains per-presented-refresh-token semantics and access-token expiration behavior for ordinary logout.

## Diagnostics

Credential endpoints redact raw errors and validation details in both request and error logging. Responses retain controlled status, code and correlation ID. Authentication audit write failures log the event and correlation ID. Model audit continues to omit password data. Review covered password hashes and database error parameters, JWTs, refresh rows, cookie and authorization headers. Credential mutation errors map to existing safe API codes.

## Deployment and rollback

1. Apply and verify the Phase 9A.2 migration using its [operator procedure](phase9a2-credential-state-and-password-contracts.md#existing-database-deployment-procedure).
2. Schedule a coordinated backend cutover. Drain earlier replicas and any other credential writers before enabling traffic on the new build. Mixed-version operation could issue versionless tokens or write credentials without incrementing versions.
3. Start the new backend, verify health and sign in again. All versionless access and refresh JWTs fail on their next authentication. Browser recovery follows the existing re-login flow and valid sign-ins issue versioned pairs. Existing accounts keep their passwords, roles and permissions.
4. Verify representative Users, permission, report and protected workbook endpoints. Secure handling and TTL settings remain as before.

Keep the additive database columns on rollback. Older backends cannot enforce versions and may accept still-valid JWTs under existing signing keys. If rollback is unavoidable, coordinate it with a fresh session cutover and rotate both JWT signing keys through the deployment's secret procedure before admitting traffic. Keep temporary credential issuance disabled.

## Verification and Phase 9A.4 prerequisites

The concurrency regression uses production Sequelize hooks to pause independent requests before their User lock. It exercises both password-versus-sign-in and password-versus-refresh commit orders, concurrent self-change, restriction versus issuance, refresh rejection, rollback, live role/grant checks and protected endpoint lookup timing. All database runs use synthetic data in identity-verified disposable loopback clusters.

| Check | Result |
| --- | --- |
| Focused auth, token, session, and logging unit tests | 79/79 passed. |
| Full backend unit | 431/431 passed. The 9A.2 baseline grew by 16 cases. |
| Full PostgreSQL integration | 233/233 passed across 20 suites on the clean rerun. This includes the 217 baseline cases and 16 credential-session cases. |
| Focused PostgreSQL integration | 39/39 passed across Users API, session API and 16 credential-session cases. Both commit orders passed for password versus sign-in and refresh. Concurrent self-change produced one success and one conflict. Restriction invalidated already issued credentials, including after unblock. |
| Focused protected downloads | 13/13 passed, including all five workbook contracts. |
| Rollback and logging | A simulated refresh deletion failure rolled back the PostgreSQL password update and version increment, preserved the previous session, and returned a safe error with a correlation ID. The synthetic raw SQL parameter marker was absent from logged errors. |
| Live account lookup | One User/Role lookup per request. In five local samples each during the full rerun, median/max were 2.03/2.55 ms for `/api/auth/permissions` and 1.70/1.81 ms for `/api/roles/get-roles`. The dedicated timing run measured medians of 3.48 and 3.13 ms respectively. These are ORM lookup timings on disposable loopback databases. |
| Bootstrap and migration | Rehearsal passed, including admin login with all 95 grants, Users list/detail, repeat migration and repair. Hidden-input checks passed 12/12. |
| Frontend and Cypress safety | 726/726 frontend and 207/207 Cypress safety. |
| App and shared TypeScript | Both passed. |
| Production build | Passed at 4.99 MB initial size, under the unchanged 5 MB error budget. The existing 2 MB warning remains. |
| Whitespace and cleanup | `git diff --check` and individual checks of the new files passed. The final full/focused runner exited successfully and removed its disposable cluster. |

The first focused integration runner finished its assertions, then timed out waiting for the temporary Windows PostgreSQL instance to stop. Shutdown subsequently completed and the owned directory was removed. The runner now allows up to 240 seconds for shutdown.

The initial full integration run passed 212/217 assertions. The five download cases created an allowed token and a denied token for the same persisted actor. The current role correctly applied to both requests. The fixture now gives each role a distinct user, and the original assertions pass in the focused rerun.

F1 and F2 are addressed for the current application session and credential paths, with the commit orderings verified above. F3 was addressed in 9A.2. Remaining work includes a dedicated self-service endpoint, unchanged-password rejection, endpoint throttling, separate administrator reset, mandatory-change enforcement and UI, individually delivered temporary credentials, import, session family behavior and multi-tab synchronization. Phase 9A.4 should reuse this lock/version primitive and the shared password contracts. Confirm which pre-change session routes remain available and treat authorization and 403 behavior explicitly before enabling temporary users.
