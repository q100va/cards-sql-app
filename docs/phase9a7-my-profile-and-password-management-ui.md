# Phase 9A.7 — My Profile and password management UI

## Profile and voluntary password change

The authenticated account menu links to the lazy `/my-profile` route. The route uses ordinary authentication and requires no Users list or reset grant. The root navigation keeps the Users landing page for people who can view it and sends other authenticated users to My Profile. The profile reads username, first and last name, and role name from the existing session identity. The session contract contains no contact information, patronymic or address for this page. There is no identity lookup with a caller-supplied ID, contact editing or credential-state display.

The Security section opens a shared reactive PasswordFormComponent. It uses the existing password policy and compares confirmation against the normalized new value. The current password is sent exactly as entered. The new password is normalized through the same shared schema used by the API. The form supports separate visibility toggles, autofill hints, localized validation, pending feedback and duplicate-submit prevention.

The self-service request sends only `currentPassword` and effective `newPassword` to `PATCH /api/session/password`. A confirmed success clears the form and the current auth generation, invalidates pending recovery and permission work, and sends the user to sign-in. The sign-in page reads and consumes a credential-free in-memory marker to render the localized success notice. The client relies on the server to clear the refresh cookie. It neither sends another credential write nor signs in with the new password automatically.

Wrong-current and unchanged-password errors keep the session active. Rate-limit feedback uses `Retry-After` when present. Invalid requests and credential conflicts display controlled feedback. Stale authentication offers an explicit fresh sign-in path. A connection loss, malformed success or unexpected server response may follow a committed change. The form clears its credentials and offers fresh sign-in in that case, with submission disabled for that form instance.

## Mandatory password change

The lazy `/session/password-change` destination presents the same form in the session layout. The page explains the restriction and offers English, Russian and sign-out controls. The existing auth guards continue to keep flagged accounts outside the business layout and skip permission loading. The form keeps restricted sessions usable after ordinary rejections and uses the same confirmed-success lifecycle as voluntary change.

## Administrator reset and temporary credential delivery

The Users details action sends the current user to My Profile for their own password. Reset of another account requires the live `CHANGE_USER_PASSWORD` grant in the UI and API. The lazy reset dialog identifies the target and requires explicit confirmation that the old password and sessions will stop working. It sends only `userId` to `PATCH /api/users/reset-password` and validates the strict shared response. The server remains responsible for protecting privileged targets. The old Angular caller-chosen cross-account flow has been removed. The legacy backend route is retained by the previous phase for self-change compatibility.

The dialog initially renders a mask in place of the temporary value. Reveal and clipboard copy require separate explicit actions. Copy feedback contains no credential. The dialog identifies the only point of disclosure and explains recipient verification, mandatory change and the lost-password procedure. The response stays in local component memory. Closure, destruction and a change of authenticated session clear it and stop the subscription. Closing during the request may leave a committed reset. The pending and uncertain states explain that possibility and require a deliberate decision before any further reset.

Both credential writes opt out of auth recovery and client HTTP error telemetry. The credential forms render only known error codes and numeric retry guidance. The frontend keeps no credential in a toast, URL, router state, browser storage, persistent report or download. Explicit copy places a value on the operating system clipboard, where the operator controls its subsequent use.

## Files changed

- Route and account menu in `src/app/app.routes.ts` and `src/app/shared/base-layout/base-layout.component.html`.
- Lazy pages in `src/app/pages/my-profile/` and `src/app/pages/mandatory-password/`. Shared form and session write in `src/app/shared/password-management/`.
- Reset action and lazy dialog in `src/app/pages/user-details/` and the shared owner details template and base component under `src/app/shared/dialogs/details-dialogs/advanced-details/`.
- User service, auth service, auth interceptor and HTTP error interceptor under `src/app/`.
- English and Russian messages in `public/i18n/`. Stub browser regressions in `cypress/e2e/password-management.stub.cy.ts` and the dedicated stub allowlist and registration assertions in `cypress/safety/`.
- Budget in `angular.json`. Angular regressions beside the form, profile, dialog, router, services and interceptor.

## Budget approval and verification

The product owner approved changing the initial production `maximumError` from 5 MB to 5.5 MB in `angular.json`. The initial warning remains 2 MB and the other budgets and optimization settings are preserved. My Profile, the mandatory page, the shared password form and the reset dialog load on demand. The implementation uses existing Angular, Material and PrimeNG dependencies. The comparison baseline is 4,995,157 initial bytes from Phase 9A.6.

| Production measurement | Bytes |
| --- | ---: |
| Phase 9A.6 initial bundle | 4,995,157 |
| Phase 9A.7 initial bundle | 5,005,499 |
| Growth | 10,342 |
| Approved initial error budget | 5,500,000 |
| Remaining headroom | 494,501 |

The final optimized production build passed. The exact initial size is the sum of emitted initial stylesheets, scripts and module preloads. The existing 2 MB warning still fires. The build reported separate lazy chunks for My Profile, mandatory password change and administrator reset.

| Verification | Result |
| --- | --- |
| Shared and app TypeScript | Passed |
| Full backend unit | 444/444 across 47 suites |
| Full backend integration | 264/264 across 23 suites |
| Focused backend integration | 87/87 across 8 suites |
| Focused Angular | 99/99 in ChromeHeadless |
| Full Angular | 753/753 in ChromeHeadless |
| Cypress safety | 207/207 on rerun |
| Cypress browser | 3/3 in headless Electron 138 on both final stub runs |
| Bootstrap input | 12/12 |
| Bootstrap and migration rehearsal | Passed on disposable loopback PostgreSQL |
| Git whitespace and staging | Passed, with an empty index |

The first app type check rejected `DestroyRef.destroyed`, which the installed Angular version does not expose. The dialog now uses an explicit destruction callback. The first production template compilation rejected an alias in an Angular else-if and object spread inside an event binding. The alias is now in a nested conditional and the visibility update runs in TypeScript.

The first rendered full Angular run passed 747 tests and failed the existing User Details save preflight fixture because its auth double lacked the current-user snapshot method. The fixture now implements the current auth interface and retains its original save assertions. Three Cypress safety checks rejected changes to the frozen scenario lists. The new scenarios moved to a separate stub-only allowlisted spec. The checks retain the original cases and verify the three additional registrations without expanding the live allowlist.

Cypress initially inherited `ELECTRON_RUN_AS_NODE` and could not start. Clearing it in the child shell allowed the pinned Cypress 15.20.0 binary to run. The first browser attempt needed the existing cold-load sign-in readiness wait. Later runs detected that the business-layout toast disappeared and that a current-navigation marker could be missed when sign-in mounted from the business layout. The page now consumes the one-time notice from in-memory auth state. The reset close assertion uses the dialog's explicit close action selector. The final browser runner disables hot reload while exercising the flows.

The browser scenarios covered voluntary change through My Profile, mandatory change, and administrator reset confirmation and disclosure. They used a localhost E2E build and synthetic API responses. Real-stack browser verification remains part of Phase 9A.8. Backend integration and migration verification used disposable local PostgreSQL clusters.

## Follow-up and deployment

Phase 9A.8 should audit remaining legacy API clients, rehearse the browser journeys against an isolated real stack and check how other tabs present stale sessions. Backend credential versions already deny old sessions. Other tabs update their local UI on their next relevant request or refresh because there is no cross-tab sign-out broadcast.

The privileged-account reset policy still requires explicit product-owner approval before deployment. The separately requested bootstrap `dateOfStart` input remains follow-up work. JSON import and personal-information editing are outside this phase.
