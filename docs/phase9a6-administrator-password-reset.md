# Phase 9A.6 — Administrator password reset

## API and authorization

`PATCH /api/users/reset-password` accepts the strict JSON body `{ "userId": <positive integer> }`. The response is HTTP 200 with `code: "SUCCESS.UPDATED"` and `data.temporaryPassword` as the only data field. The response carries `Cache-Control: no-store`. Both contracts reject unknown fields, including passwords or credential state in requests.

The route uses the normal business bearer gate and the existing `CHANGE_USER_PASSWORD` operation. The actor must have a current, unrestricted credential and must have completed any mandatory password change. Self-reset returns 422 and directs the user to self-service. An unknown target returns 404. Access to another account with an effective reset grant returns 403. Effective grants use the same live `access: true` permission semantics as business middleware. The protection includes an administrator regardless of role name, numerical ID, restriction or mandatory state.

The legacy `PATCH /api/users/change-password` retains its existing authorized self-change behavior. Cross-account requests return 403 with `ERRORS.USER.PASSWORD_RESET_LEGACY_DISABLED` and leave credentials and sessions unchanged. The existing Angular details dialog still submits a caller-chosen password and can no longer reset another account. Phase 9A.7 must migrate that UI before deployment.

## Generation, transaction and invalidation

The reusable generator draws 24 characters with Node.js `crypto.randomInt` from an ASCII alphabet that excludes whitespace, punctuation and several visually ambiguous characters. Uniform draws avoid modulo bias. Rejecting a whole draw without a letter or digit preserves uniformity across accepted credentials. The shared temporary schema reuses the existing regular-password constraints. The reset service hashes the generated value using the existing Argon2id helper and `PASSWORD_PEPPER`, before taking database locks.

The transaction uses READ COMMITTED and locks actor and target User rows in ascending numeric ID order. It rechecks the actor's current authentication state and the target's credential version and hash. It takes a PostgreSQL SHARE lock on the role-permissions table while checking both live reset grants. The lock stabilizes existing grants and the absence of a target grant through commit. Concurrent resets can share this table lock and acquire User rows in the same order. Existing session paths acquire a single User row before touching RefreshToken rows, and the reset preserves that order. Role permission writes wait for the permission check to commit. A competing credential writer changes the target snapshot and returns a controlled 409 to the losing reset.

The target hash, mandatory flag, credential version, refresh revocation and success audit commit together. Failure of a write or the audit rolls them back together. The mutation preserves contact, address, identity, role, administrative restriction and login-throttle state. The actor's credentials and refresh sessions remain usable. The target's old bearer and refresh credentials fail after commit. The temporary credential permits the restricted session flow until self-change succeeds and the target signs in again.

## Delivery, limits and audit

The committed response is the sole delivery point. The endpoint defines no historical retrieval or automatic mutation retry. If a successful delivery is lost, the operator can explicitly issue another reset and invalidate the prior value. Verify the recipient's identity independently and use an approved private channel. The API sends no email or messages. In Phase 9A.7, hold the value only in ephemeral component state, disclose it only to the operator, support an explicit copy action and clear it on closure or session change. Exclude the credential from analytics, client diagnostics, persistent reports and browser storage.

Authorized reset requests consume separate 15-minute limits for actor (10), IP (30), and eligible target (5), before generation or hashing. These are coarse operational limits against expensive work and repeated disruption. HTTP 429 carries `Retry-After`; the existing CORS response exposes it for allowed origins. The existing production Redis infrastructure shares limits across replicas when configured, using per-process memory insurance on store failure. Without Redis, limits apply per process. An unexpected limiter setup failure returns 503.

The transactional `password_reset` audit stores actor ID, target ID, outcome and correlation ID. Controlled handler failures and rejections record a safe outcome outside the rolled-back transaction, on a best-effort basis. Middleware authentication, permission and validation denials use the ordinary protected HTTP diagnostics. The reset route is classified as credential-private at request, context and error boundaries. Those boundaries omit bodies, headers containing credentials, raw driver exceptions and SQL parameters. The temporary credential is validated before the transaction and sent only after a successful commit.

## Future import and deployment prerequisites

The generator and hashing helpers are independent of HTTP. A future JSON import can keep a batch-scoped set of keyed fingerprints, using a fresh in-memory key and one fingerprint per accepted value. On a duplicate fingerprint, redraw before hashing or issuing the value. Discard the set and key when the batch ends. Keep plaintext out of database fields, batch reports and logs. Import and batch delivery are separate work.

The product owner must approve the final peer-administrator reset policy before deployment. For privileged recovery, use a separately reviewed offline runbook with verified authority and a controlled operational environment. That procedure should change the hash using the established helper, update mandatory state and version, revoke sessions and audit the change atomically. Keep database backups and an independent authorized recovery path available. There is no online exception for the initial administrator.

Deployment also requires the Phase 9A.7 administrator UI migration and a usable password-change completion flow for recipients. The candidate leaves the restricted shell, My Profile and final browser password form in their prior state.

## Files changed

- Users route in `server/routes/users-api.js` and credential privacy classification in `server/logging/request-path.js`.
- Reset, generation and shared limiter behavior in `server/security/{password-reset,temporary-password,credential-limit,password-change,rate-limit}.js`.
- Contracts in `shared/schemas/user.schema.ts` and `shared/dist/schemas/user.schema.{js,d.ts}`.
- Error translations in `public/i18n/{en,ru}.json`.
- Tests in `server/tests/unit/{temporary-password,password-contracts,rate-limit}.unit.test.js` and `server/tests/int/{admin-password-reset,self-password-change}.int.test.js`. Disposable verification extends `server/tests/int/helpers/credential-lock-gate.js` and `server/tests/bootstrap/deployment.mjs`.

## Verification

All credentials used for verification are synthetic. PostgreSQL verification uses disposable loopback clusters. No remote environment or real account was contacted.

| Check | Result |
| --- | --- |
| Focused backend unit | 32/32 across generator, contracts and limiter suites |
| Full backend unit | 444/444 across 47 suites on the final run |
| Full backend integration | 264/264 across 23 suites |
| Focused backend integration | 87/87 across 8 suites on the final run |
| Administrator reset integration | 13/13 on the final reset-only run |
| Angular full suite | 735/735 on rerun |
| Cypress safety | 207/207 |
| Bootstrap hidden input | 12/12 |
| Bootstrap and migration rehearsal | Passed on the second disposable PostgreSQL cluster |
| Shared and app TypeScript | Passed on rerun |
| Production build | 4,995,157 initial bytes, with 4,843 bytes below the unchanged 5 MB error budget. Existing warnings remain. |
| Git whitespace and staging | Tracked and new-file whitespace checks passed. The index is empty. |

The first TypeScript and Angular runs rejected an incompatible Zod pipeline input type. The temporary schema now builds from the same regular-password string schema as the existing trimmed password contract. The first full backend unit run had 27 failed tests and one generator suite that could not initialize. The tests needed a synthetic pepper, updated limiter inventories and the existing session mock boundary. An intermediate run passed 442 tests and failed two helper tests while a transaction-wrapper edit was present. The final reset uses explicit transaction isolation without modifying that helper.

The first bootstrap rehearsal stopped during the legacy schema prerequisite and migration stage. The harness reported the stage without printing database internals. The rerun passed the migration drift, lock failure, legacy writer, repeat migration and production-mode administrator access checks.

The initial focused integration run passed 84 tests and failed two reset cases. The reset-only run reproduced both failures. The success audit assertion expected the wrong correlation header and repeated synthetic logins reused a user agent until its bucket blocked the later audit-failure case. The final tests use the actual `X-Request-Id` header and distinct synthetic user agents.
