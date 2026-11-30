# Phase 9A.5 — Mandatory password change enforcement

## Authentication contract

`POST /api/session/sign-in` returns a required boolean at `data.user.mustChangePassword`. `GET /api/session/me` returns it at `data.mustChangePassword`. The response envelopes and refresh response remain compatible with their existing shapes. Angular restores the session by calling `/me` after refresh and resolves the flag before permission loading or protected navigation.

The flag comes from the persisted account. Ordinary Users responses and write contracts retain their existing field scope. The authenticated user response contains neither the credential version nor password or refresh secrets.

## Server authorization and route inventory

The default bearer middleware validates the signed token, live account, role, restriction and credential version on each request. Live lookup failures deny authentication. An otherwise valid flagged caller receives HTTP 403 and `{ "code": "ERRORS.PASSWORD_CHANGE_REQUIRED", "data": null }` before business permissions, request validation or handlers run. The gate also applies to administrators and to a flag set after token issuance. A source inventory found 103 mounted business handlers using the default gate.

| Mounted route | Authorization for a flagged account |
| --- | --- |
| `/api/session` | Explicit allowance for password sign-in, cookie-backed refresh and sign-out. Only `GET /me` and `PATCH /password` use the expressly permitted bearer middleware. Both still require a live, unrestricted account with a current credential version and role. |
| `/api/users` | Business gate for reads, writes, administrative restriction and the legacy `PATCH /change-password`. |
| `/api/roles`, `/api/auth` | Business gate for role definitions, operations and permission discovery. |
| `/api/homes`, `/api/seniors`, `/api/partners`, `/api/volunteers` | Business gate for directory, contact, search and write operations. |
| `/api/toponyms`, `/api/occasions`, `/api/recipients` | Business gate for lookup, recipient generation and linked operations. |
| `/api/orders`, `/api/reports` | Business gate for order requests, workbook source data, reporting and statistics. |
| `/api/files` | Business gate for protected template downloads. Direct public spreadsheet access remains blocked. |
| `/api/audit` | Business gate for audit access. |
| `/api/client-logs` | Intentionally public bounded telemetry ingestion. Returns no business data and performs no bearer authorization. |
| `/healthz`, public static assets, CORS preflight | Intentionally public health, presentation and protocol behavior. |

Refresh verifies the signed cookie, active refresh session and current account snapshot. It rotates the session without changing the password flag. Sign-out revokes the corresponding refresh session and clears its cookie. The unused optional bearer helper treats flagged callers as anonymous and clears their request user context.

## Angular behavior

Sign-in and restoration place flagged accounts on the localized `/session/password-change` route. The auth service clears previously loaded permissions, skips permission fetches and holds the flag for the current session generation. Late permission results cannot restore those permissions. Business and permission guards route to the same destination, while the destination sends anonymous users to sign-in and unflagged users to the application root.

The interceptor detects the dedicated 403 without refreshing or routing to generic forbidden. If recovery of a 401 discovers a flagged account, protected business requests are blocked before retry. The dedicated password-change request can still use normal 401 recovery. Ordinary 401 and permission-denied 403 behavior remains covered by the auth regressions.

The lazy route displays the requirement and provides sign-out. This phase ships the API enforcement and transitional shell. A browser password form and My Profile are follow-up work.

## Credential lifecycle

The Phase 9A.4 password transaction continues to verify the exact current password and apply the existing replacement policy. It clears the flag, increments the credential version, revokes refresh sessions and records the success audit atomically. The response clears the refresh cookie. Old access and refresh credentials are rejected and a fresh sign-in restores access according to the assigned role. Wrong current passwords, unchanged passwords, rate-limited requests and rolled-back transactions preserve mandatory state.

## Files changed in this phase

- Server gate and auth responses in `server/middlewares/check-auth.js` and `server/routes/session-api.js`.
- Contract source and generated output in `shared/schemas/auth.schema.ts` and `shared/dist/schemas/auth.schema.{js,d.ts}`.
- Angular auth flow in `src/app/services/auth.service.ts`, `src/app/interceptors/auth.interceptor.ts`, `src/app/guards/{auth-ready,auth,route-perms}.guard.ts`, `src/app/app.routes.ts` and `src/app/pages/sign-in/sign-in.component.ts`.
- Restricted-session shell in `src/app/pages/mandatory-password/mandatory-password.component.ts` and text in `public/i18n/{en,ru}.json`.
- Backend verification in `server/tests/bootstrap/deployment.mjs`, `server/tests/unit/{check-auth,session-api}.unit.test.js` and `server/tests/int/{mandatory-password,self-password-change,credential-session}.int.test.js`.
- Angular regression cases and fixture updates under `src/app` in `app.routes.spec.ts`, `guards/route-perms.guard.spec.ts`, `services/{auth,idle}.service.spec.ts`, `interceptors/auth.interceptor.spec.ts`, `interceptors/auth-flow.integration.spec.ts` and `pages/sign-in/sign-in.component.spec.ts`.
- Other Angular fixtures under `src/app` in `pages/home-details/home-details.component.spec.ts`, `pages/partner-details/partner-details.component.spec.ts`, `pages/partner-details/partner-details.save-intent.spec.ts`, `pages/reports/reports.component.spec.ts` and `testing/reset.spec-fixtures.ts`. Cypress auth fixtures in `cypress/e2e/sign-in.cy.ts`, `cypress/support/commands.ts` and `cypress/safety/stub-auth-contracts.test.mjs`.

## Verification

| Check | Result |
| --- | --- |
| Backend auth and session unit | 59/59 across 3 suites |
| Backend full unit | 441/441 across 46 suites |
| Backend full integration | 251/251 across 22 suites |
| Backend focused integration | 51/51 across the initial 5 suites. The final focused run passed 74/74 across 7 suites, including mandatory change, self-service change, credential concurrency, permissions and protected downloads. |
| Self-service password integration rerun | 13/13, including explicit flag assertions after rate limiting and rejected password changes |
| Angular focused authentication, routing, idle and sign-in | 63/63 |
| Angular full suite rerun | 735/735 |
| Cypress safety | 207/207 |
| Bootstrap hidden input | 12/12 |
| Bootstrap, migration and real session rehearsal | Passed on a disposable loopback PostgreSQL cluster |
| App and shared TypeScript | Passed |
| Production build | 4.99 MB initial (4,994,973 bytes), under the unchanged 5 MB error budget. Existing warnings remain. |
| Whitespace and staging | `git diff --check` and new-file whitespace checks passed. Git index was empty. |

The initial full Angular run stopped on an outdated sign-in auth test double. The first rerun passed 722 tests and failed all 13 permission guard tests because their shared test double lacked the current-user stream. Both test doubles were updated. A self-service verification rerun initially pointed at a missing PostgreSQL 17 installation and stopped at cluster initialization. The rerun with the installed PostgreSQL 16 binaries passed.

Database verification used synthetic records and disposable loopback clusters. No remote environment was contacted.

## Follow-up and deployment

Deploy the server before the Angular bundle so the API can supply the required boolean before the new client validates it. Enforced accounts need the password-change UI or an authorized API client to finish the flow. Keep temporary credential issuance out of the browser rollout until that path is usable.

Administrator reset needs its own authorized workflow covering temporary credential handling, atomic flag and version updates, session revocation and safe audit. My Profile needs a password form backed by `PATCH /api/session/password`, followed by a fresh sign-in on success. The legacy Users route remains behind business authorization. Temporary credential issuance and any retirement of the legacy route belong to subsequent phases.
