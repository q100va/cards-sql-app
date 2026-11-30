# Phase 9A.4 — Self-service password change API

## Files and scope

- `server/routes/session-api.js` mounts the self-scoped endpoint. `server/routes/users-api.js` routes the existing self-change branch through the same handler and retains its administrative permission check.
- `server/security/password-change.js` implements shared self-change validation, throttling, audit and credential snapshot replacement. It uses the existing `lockCredentialUser` and `invalidateCredentials` primitives.
- `server/audit/audit-auth.js` supports transactional success audit writes. `server/security/rate-limit.js` defines shared dedicated limits. `server/middlewares/request-context.js` omits the untrusted user agent from generic model audit context for credential requests.
- `shared/schemas/user.schema.ts` and its generated runtime/declaration artifacts add the strict request shape. `public/i18n/en.json` and `public/i18n/ru.json` add the unchanged-password message.
- Regression changes are in the password-contract, session and rate-limit unit specs, the self-password-change and credential-session integration specs, the shared deterministic lock gate, and the existing bootstrap rehearsal.

The earlier Phase 9A files remain in the working tree. This phase adds no UI, schema migration, operation grant, or temporary credential issuance.

## API contract

`PATCH /api/session/password` takes a strict JSON object containing exactly `currentPassword` and `newPassword`. The required bearer authentication resolves the current, unrestricted account and credential version. The target is always `req.user.id`. Any active role can use this route without an administrative password grant. The existing temporary sign-in lock does not invalidate an otherwise valid authenticated session.

The current password is an exact 1–256-character string. The new password uses the existing trimmed 8–256-character policy with an ASCII letter and digit. Confirmation belongs in the future form. The endpoint verifies the current password against the stored peppered Argon2id hash and checks equality with the normalized proposed password against that same credential. Exact bootstrap passwords may include whitespace and need not satisfy regular-user creation composition.

| Status | Meaning |
| --- | --- |
| 200 | `{ "code": "SUCCESS.UPDATED", "data": null }`. The refresh cookie is cleared using its matching attributes. Fresh sign-in is required. |
| 400 | The new endpoint rejects malformed or unknown request fields with `ERRORS.VALIDATION`. Invalid JSON follows the existing body parser error convention. |
| 401 | Missing, invalid or stale authentication, deleted or restricted account, or credential state lost before its snapshot is read. |
| 422 | Wrong current password uses `ERRORS.USER.CURRENT_PASSWORD_INVALID`. An unchanged new password uses `ERRORS.USER.PASSWORD_UNCHANGED`. The valid session remains usable. |
| 409 | The locked account no longer matches the request's credential snapshot. Returns `ERRORS.USER.PASSWORD_NOT_CHANGED`. |
| 429 | A dedicated password-change limit rejects the attempt with `ERRORS.TOO_MANY_ATTEMPTS` and integer `Retry-After` seconds. The header is exposed on this response to allowed origins. |
| 503 / 500 | Controlled limiter-unavailability or credential persistence errors. The response includes a correlation ID and no raw exception or parameters. |

## Atomic write and privacy

Hash verification, normalized equality checking and hashing run before the transaction. The managed transaction locks the User row, compares the original hash and version with the persisted values, and rechecks restriction and the authorizing credential version. It writes the hash, increments the version, clears `mustChangePassword`, deletes refresh rows and records the success audit before commit. The lock order stays User then refresh rows. No replacement JWTs are issued.

Successful audits use the existing `auth` action and `session` model with event `password_change`, actor and target set to the same authenticated ID, outcome and request correlation ID. A success audit write failure aborts the whole transaction. Authenticated validation failures, incorrect or unchanged credentials, rate limits and conflicts create best-effort rejection events. An unexpected transaction failure records a separate best-effort failure event after rollback. Authentication failures occur before the application can attribute an actor and retain the normal safe HTTP diagnostics. Neither audit path includes entered values, hashes, bearer or cookie material, raw SQL parameters, or the untrusted user agent. The existing credential route error handler also suppresses raw driver and validation details.

Both self-change paths spend at most five attempts per actor and 20 per source IP in 15 minutes, using the existing production Redis configuration and its insurance behavior. Only validly shaped authenticated requests enter the handler's credential work. The actor bucket is checked first. Rejected attempts do not modify sign-in failure counters, temporary locks, or administrative restrictions.

## Compatibility and follow-on work

The existing `PATCH /api/users/change-password` keeps `CHANGE_USER_PASSWORD` and its current request contract. Its self branch shares the new handler, including unchanged-password rejection, rate limits, current-password verification, version checks, transactional audit, session invalidation and cookie clearing. It preserves the legacy path's mandatory flag behavior. The new session endpoint clears the flag. Cross-account administrators retain the existing caller-chosen password workflow and authorization. That branch shares snapshot replacement and preserves the target's restriction and mandatory state. Plan to retire the mixed route when the dedicated admin workflow and its Angular consumers are migrated in Phase 9A.6 or 9A.7.

The API portion of ordinary self-service is implemented. My Profile, unchanged-password UX, separate administrator reset/delivery, and temporary credential issuance remain later work. Phase 9A.5 should permit a valid flagged session to use `/api/session/me` and `PATCH /api/session/password`, and preserve sign-in, constrained refresh and sign-out. Protected business and permission endpoints should default to denied for flagged accounts. Phase 9A.5 must address frontend hydration before an unconditional permissions request or a protected-route redirect. Existing ordinary accounts remain compatible. Phase 9A.3 stale-token and credential race regressions remain the baseline.

## Verification

All database tests use synthetic data and identity-verified disposable loopback PostgreSQL clusters. No remote service was contacted.

| Check | Result |
| --- | --- |
| Focused password contracts, auth, token, session and limiter unit checks | 87/87 passed. |
| Full backend unit | 440/440 passed, nine more than Phase 9A.3. |
| Full PostgreSQL integration | 246/246 passed across 21 suites, including the 233 Phase 9A.3 cases and all 13 new cases. |
| Focused PostgreSQL integration | The corrected focused run and the repeat after the full suite both passed 52/52 across self-change, credential concurrency, session and Users API suites, including 13 new self-service cases. |
| Concurrency and audit | Competing self-changes produced one success and one conflict. Both commit orders against sign-in and refresh passed. A concurrent restriction prevented the change. Forced refresh-deletion failure and failure after inserting the success audit rolled back the credential and session state and left no success audit. The resulting diagnostics excluded the synthetic credential and SQL parameter markers. |
| Frontend | 726/726 passed in headless Chrome. |
| Cypress safety | 207/207 passed. |
| Bootstrap | 12/12 hidden-input tests. Disposable fresh bootstrap, existing repair and legacy migration rehearsal passed. The production-mode bootstrap password with surrounding whitespace worked on the new endpoint. The matching Secure cookie was cleared, the old bearer rejected, and fresh sign-in succeeded. |
| TypeScript and production bundle | App and shared TypeScript passed. Production build remained at 4.99 MB initial size under the unchanged 5 MB error budget. The existing 2 MB warning remains. |
| Whitespace and cleanup | `git diff --check` and individual new-file checks passed. The final runner exited successfully and removed its disposable database. |

The first focused unit run reported 22 session fixture failures because its auth-schema mock omitted the real shared current-password validator. Removing the redundant schema mock restored the real contracts. The next full unit run reported three outdated limiter-inventory assertions. Those assertions now verify all six buckets, including the two new Redis insurance buckets. The initial focused PostgreSQL run passed 12/13. Its IP test tried to prefill the bucket through an unsupported multi-point argument to the wrapper. The fixture now makes one consume call per point.

Run the isolated backend checks from the repository root on Windows:

```powershell
node server/tests/bootstrap/deployment.mjs 'C:\Program Files\PostgreSQL\16\bin' --integration
node server/tests/bootstrap/deployment.mjs 'C:\Program Files\PostgreSQL\16\bin' --integration-focused
```
