# Phase 9B.5 Angular Data Import Center

The existing CARDS menu exposes **Data Import** when both effective `IMPORT_USERS` and `ADD_NEW_USER` grants are present. The direct `/data-import/users` route uses the same grants and existing session guards. The backend verifies canonical Administrator identity. The section uses the existing layout and lazy loads its entity routes. Users is the first available entity. Future entity routes can add their own forms and authorization without changing the Users workflow.

## Implementation

- `data-import.routes.ts` contains the section layout and Users child route. `app.routes.ts` and the base layout register the guarded route and menu entry.
- `import-file.component.ts` and `import-preview.component.ts` display selection details and the server's shared preview summary. The original `File` goes through the shared upload transport directly as `application/json`. Preview errors use allowlisted, localized issue and field labels. Event handlers invalidate old previews and confirmation when the file changes or the token expires.
- `users-import-api.service.ts` checks the actual shared response envelopes and HTTP statuses. It uses the existing import-specific interceptor safeguards and passes only sanitized errors to the page. `users-import.component.ts` and its template and stylesheet own selection, progress, deliberate confirmation, receipt lookup and results. Before sending a commit, `pending-users-import.ts` saves the opaque request key and SHA-256 fingerprint of the exact upload under the API and actor scope in `sessionStorage`. The fingerprint is used locally to check that a reselected file has identical bytes.
- `imported-credentials.component.ts` handles the first-response credentials. Each password starts masked and has independent reveal, hide and explicit copy controls. A dialog asks before clearing credentials intentionally. Dismissal, navigation, account change and logout clear page state. A late response or a receipt belonging to another actor cannot disclose credentials. Clipboard copies remain in the system clipboard until replaced.
- `public/i18n/en.json` and `ru.json` provide the import text in English and Russian using the existing translation service. The new component, route and menu specifications exercise the workflow alongside the existing auth, interceptor, Users and Roles suites.

The result of a cancelled or interrupted commit remains uncertain. The page restores the pending reference for the same actor after a reload or sign-in in the same tab and presents **Check receipt**. It sends an empty-body lookup with the original key even after confirmation expires or the migration window closes. A receipt resolves the request without returning credentials. A missing receipt keeps the request pending. When the reference includes a fingerprint, **Resume import** allows the Administrator to reselect the original JSON. A matching file requires a fresh preview and explicit confirmation. The page checks again for a receipt after the preview, including when the preview finds conflicting usernames. If the original request commits before the resubmission, the server returns its receipt using the same key. When the resumed request is the first successful commit, its original response can contain the temporary credentials.

### When the original file is unavailable

Keep checking the receipt from the same tab and Administrator account. If the receipt appears, reconcile the import and use ordinary password reset for any credentials that were lost. Try to recover an exact copy of the original file from the approved export location or backup. Editing, reformatting or regenerating a JSON export can change its bytes. Keep the pending reference if the exact copy is unavailable or if the reference predates fingerprint storage. Ask the infrastructure operator to check for an in-flight request and review the authorized database and audit evidence before arranging recovery. A missing receipt alone cannot establish that the first attempt rolled back.

## Local configuration and migration window

Use a dedicated, disposable local PostgreSQL database with synthetic accounts. Confirm the server address, port and database name with `SELECT inet_server_addr(), inet_server_port(), current_database()` before starting the backend or applying a migration. The current backend creates the receipt table during normal initialization of a fresh database. An upgraded database uses `server/migrations/009b4-import-receipts.sql` as described in the [transactional import runbook](phase9b4-transactional-users-import.md).

Use a private local env file for `DB_USERNAME`, `DB_PASSWORD`, `DB_LINK_TEST=127.0.0.1:<port>/<disposable-db>`, `PASSWORD_PEPPER`, `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET`. Set `USERS_IMPORT_DEPLOYMENT_ID` to a unique local identifier and provision an independent 32-byte base64url `USERS_IMPORT_CONFIRMATION_KEY` through the same local configuration. The development frontend targets `http://localhost:8080`. Use the development configuration for manual testing.

From the project root, run `npm run build:shared:once`. To start the local API in PowerShell, set `$env:NODE_ENV='test'`, `$env:PORT='8080'` and `$env:DOTENV_CONFIG_PATH` to the private local env file. Then run `node -r dotenv/config server/server.js`. In a second terminal, run `npm start` and visit `http://localhost:56379`. Keep the existing default allowed origin or include this origin in `ALLOWED_ORIGINS`.

The infrastructure operator opens the migration window with `USERS_IMPORT_ENABLED=true` across every backend replica. The verified Administrator also needs the existing `ADD_NEW_USER` grant and an explicit `IMPORT_USERS` grant in Roles. Close the window by disabling the deployment gate and letting admitted writes drain. Keep both grants on the submitting Administrator while reconciling pending receipts. The backend denies receipt lookup if either grant is revoked or the session becomes ineligible. Revoke temporary import access through Roles after reconciliation under the approved access policy.

## Local acceptance procedure

1. With the local gate closed, prepare a synthetic verified Administrator using the existing [administrator bootstrap procedure](phase8h1-initial-deployment-admin-bootstrap.md), pointed at the verified disposable database. Complete mandatory password change and sign in again. Create the ordinary `Distributor` role if missing, keeping its reserved grants off. Grant `IMPORT_USERS` to the canonical Administrator through Roles.
2. As an ordinary user, confirm the menu entry is absent and that direct navigation to `/data-import/users` is denied. Repeat with the Administrator while `IMPORT_USERS` is off, then enable the grant and refresh the session. Verify that Data Import is visible and preview reports the closed deployment gate. Restart the local API with `USERS_IMPORT_ENABLED=true`, keeping its database and signing configuration the same.
3. Save the synthetic example below as `synthetic-users.json` in UTF-8. Open Data Import, select it, and verify the local filename and size. Use **Preview file** and check the source, database, and confirmation-expiration results. Replace it with malformed JSON or an oversized file to verify no import button is enabled. Then select the valid example, preview again, open the confirmation, cancel once, and verify that no commit request was sent. Wait out the 15-minute token on a separate attempt and verify that a new preview is required.
4. Confirm the valid import deliberately. Verify the progress display, committed count, receipt ID and audit reference. Confirm passwords are masked and that reveal, hide and copy are individual actions. Cancel **Clear credentials and finish** once, then confirm it. Repeat in both languages. Attempt to preview the same completed usernames under a new intent and verify that the database conflict blocks commit.
5. For reconciliation, use a synthetic file with several fresh usernames so the request remains in flight long enough to reload. Submit it, reload after the commit request appears in the browser's Network panel, and verify the UI does not send a second commit. Use **Check receipt**. If no receipt appears, use **Resume import**. Select a copy with altered whitespace and verify it is rejected. Then select the byte-identical original and run a fresh preview. Verify that an eventual receipt resolves the request without credentials, or that an eligible preview allows explicit confirmation using the original request key. Before a separate receipt lookup, close the feature gate and use the same actor and tab. Repeat the reload check with a different actor and verify that actor cannot see the pending reference. Clear any retained browser network captures with synthetic responses after testing.
6. Sign in as an unrestricted synthetic imported user using their disclosed password. Verify mandatory password change and fresh sign-in after replacement. For a separate restricted fixture, include `isRestricted: true`, a synthetic restriction reason, and a valid `dateOfRestriction`. Verify that the restricted account remains blocked and that the import result labels it correctly.

```json
[
  {
    "userName": "import-test-001",
    "firstName": "Synthetic",
    "lastName": "Fixture",
    "role": "Distributor",
    "isRestricted": false,
    "date_created": {"$date": "2022-06-13T12:28:01.662Z"},
    "phoneNumber": "+12125550101",
    "email": "import-test-001@example.test",
    "telegramId": "#1234567"
  }
]
```

## Limits

Reconciliation from the UI depends on the original tab's session storage and the original eligible actor. Resume additionally requires an exact copy of the source file and a saved fingerprint. A storage failure blocks a fresh commit because the browser cannot keep its recovery reference. Clearing page state removes visible credentials from the application. The browser, its developer tools and the operating system clipboard have independent lifecycles.

Dependent legacy collections reference users by username, as confirmed by the product owner. The approved Users mapping stays in place. Future dependent imports must resolve usernames to PostgreSQL user IDs using the established uniqueness semantics.

## Automated verification

- 128 focused Angular tests passed in Chrome Headless, covering the import UI, authentication, permissions, interceptors, Users and Roles.
- All 34 import preview and commit tests passed against an identity-verified disposable loopback PostgreSQL database.
- Shared compilation, Angular application and spec TypeScript checks, RU/EN translation key parity, and Git whitespace checks passed.
- The production build passed with lazy Data Import chunks. Initial chunks totaled 5,040,439 bytes, leaving 459,561 bytes below the 5.5 MB error budget. The existing 2 MB warning still applies.
- Automated verification used synthetic data.

The Phase 9B.6 interrupted-recovery correction passed 63 focused Angular tests and all 34 import integration tests on disposable loopback PostgreSQL. Application and spec TypeScript checks passed.

## Phase 9B.6 manual acceptance results

The product owner confirmed the following manual results. The procedure above remains available for future local checks.

- Local configuration, receipt indexes, and Data Import Center access were verified.
- A valid source file previewed successfully. Invalid and duplicate usernames were rejected.
- Transactional import succeeded and preserved historical dates. PostgreSQL persistence was verified for the user, contacts, UserSearch entry, receipt, and audit record.
- Temporary-password authentication and mandatory password change succeeded. The credential version increased from `0` to `1`. A restricted imported account was denied login.
- An interrupted import was explicitly resumed and completed. Russian and English localization were verified.

The product owner reported that the interrupted-import recovery correction was committed and pushed. Phase 9B is complete and ready for the next entity import. Dependent MongoDB collections use usernames to reference users. Future imports should resolve those usernames to PostgreSQL user IDs using the established username uniqueness semantics. [Transactional import and relationship handoff](phase9b4-transactional-users-import.md#legacy-relationship-handoff)
