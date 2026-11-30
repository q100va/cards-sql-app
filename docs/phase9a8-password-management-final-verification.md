# Phase 9A.8 — Password management final verification

## Bootstrap start date

Bootstrap requires an explicit validated day and stores midnight UTC. Normal Users creation omits the field and the model records the current timestamp. Users editing can filter or view the start date, but its write contract has no start-date field. The API serializes the stored timestamp and the shared Users response schema coerces it to a Date. The original Users table rendered it using the viewer's local timezone, which turns a UTC-midnight selection into the previous day west of UTC. The Users table and its workbook export now format this field in UTC+03:00, the current Moscow offset. Display labels still follow the selected RU or EN locale. Unrelated date columns retain their original behavior.

The start-date fix is presentation-only. Bootstrap stores the same timestamp, its repair operation only fills contacts and search, and offline recovery preserves the target's complete unrelated data. The existing history-era timestamp behavior uses the current Moscow offset consistently. The change does not reinterpret historical Moscow offset transitions.

## Legacy and credential security

The repository has no active Angular caller of `PATCH /api/users/change-password`. My Profile and the mandatory route use the dedicated session route. The administrative dialog uses the dedicated reset route. Remaining legacy references are the backend compatibility route, its credential-private request classification, regression tests and historical reports. The route permits an authorized unflagged actor to change only their own password, with exact current-password verification, rate limits and credential invalidation. Cross-account writes remain disabled. The repository inventory is sufficient to remove the Angular dependency. Before retiring the endpoint, confirm supported external clients and observe sanitized route counts during a deprecation window.

The live bearer gate checks the account, restriction and credential version. Refresh locks the User row before the corresponding refresh session. Self-change checks the credential snapshot under that lock, and reset serializes actor and target in ascending User ID order. The online reset protects accounts with an effective reset grant. The permanent rule is approved. Offline recovery checks the confirmed endpoint and account, requires the maintenance fence, refuses connected clients or lock contention, and rechecks the target and grant before its atomic hash, version, flag, refresh and audit write. Its audit records the offline operator and the target distinctly. The one-time plaintext is released only after commit and explicit reveal. The operator steps and recovery failure procedure are in the [privileged recovery report](phase9a8-privileged-account-recovery.md).

Credential writes opt out of automatic HTTP replay. A rejected write preserves the session unless authentication itself has become stale. An ambiguous outcome offers an explicit fresh sign-in or a deliberate operator follow-up. The reset dialog drops late results on closure, destruction or session change. Client diagnostics omit credential-write responses. Ordinary sign-out revokes its refresh session. An already issued access token can remain valid until its configured expiry when no credential mutation or restriction changes the account version. That is a residual session policy distinction from password replacement. Other tabs can temporarily display stale UI until an authenticated request or refresh observes invalidation. The server remains authoritative.

| Remaining finding | Severity | Evidence and release handling |
| --- | --- | --- |
| Ordinary sign-out leaves an issued access token valid until expiry | Low | `POST /api/session/sign-out` revokes the matching refresh row and clears its cookie. It does not increment the user's credential version. Password changes, resets and restrictions use version invalidation. |
| Other tabs can show stale interface state before the next request or hydration | Low, presentation | The bearer and permission state live within each Angular instance, with no cross-tab broadcast. Authorization still depends on live backend state. |
| External legacy endpoint callers are an open inventory item | Compatibility | The remaining route is self-change only. The repository has no active UI consumer. Confirm external usage before retirement. |
| Hosted maintenance and transport assumptions require deployment confirmation | Deployment prerequisite | Recovery requires a direct PostgreSQL connection whose configured endpoint matches the connected identity, plus a writer fence and backup. The local rehearsal cannot establish hosted topology or permissions. |

## Deployment and rollback runbook

1. Record the release version, the current migration state and the intended PostgreSQL host, database and principal. Prepare an approved maintenance window and a recovery operator. Fence public access and stop all backend replicas, jobs and writers. Take and verify an encrypted database backup. Rehearse its restoration to a separate disposable database. Preserve the established `PASSWORD_PEPPER` and manage signing keys through the approved secret store.
2. Run the credential migration against the verified database. Supply connection and TLS settings through the established deployment secret mechanism. Use `psql --single-transaction --set=ON_ERROR_STOP=1 --file=server/migrations/009a2-user-credential-state.sql`. Run a separate verification pass with `cards.verify_credential_state=on` on the migration connection. Verify `mustChangePassword` is non-null boolean defaulting to false, `credentialVersion` is non-null integer defaulting to zero, and the nonnegative check is present and validated. Stop and investigate schema drift or lock failures before resuming.
3. With traffic still fenced, deploy the backend that validates live credential state and returns the required mandatory-change flag, then deploy the corresponding Angular bundle. Confirm the active versions before reopening traffic. Plan for one-time re-login. Pre-version tokens lack the required credential claim and are rejected. Verify the original administrator with the existing password through the supported sign-in flow. Check identity and permissions without printing tokens or response bodies. Check health, Users access, profile access without administrative permissions, voluntary password change, generated reset, mandatory change, fresh sign-in, and rejection of old tokens. Use authorized designated smoke-test accounts and keep temporary values out of artifacts.
4. If privileged recovery is needed, use the direct PostgreSQL endpoint and the approved offline procedure. Use the deployment secret mechanism and a private, unrecorded terminal. Keep writer access fenced through commit and disclosure. Disconnect other database clients, including backup and monitoring processes. Confirm the configured endpoint, the PostgreSQL identity and the exact account. Restart only after the CLI exits and the audit is verified.
5. If rollback is needed, fence traffic and writers before changing application versions. Prefer a known version that understands credential versions and the mandatory flag. Retain the additive columns and current hashes. Coordinate backend and frontend together. Before any rollback to a version that can accept old credentials or bypass mandatory state, obtain an explicit security decision and rotate **both** JWT signing keys across replicas. Do not restore retired keys. Revoke refresh sessions during the controlled rollback, require fresh sign-in, and use the maintenance fence to prevent access by accounts that would otherwise lose mandatory enforcement. Restoring a database backup can also restore older hashes and sessions. Use the approved disaster-recovery plan, key rotation and fresh credential operations before reopening. Never rotate `PASSWORD_PEPPER` as a rollback shortcut.

## Final verification

All targets in this report are disposable loopback systems with synthetic fixtures. Browser output is held in memory, with fixed counters and spec source locations emitted to diagnostics. Screenshots and video are disabled for credential workflows.

| Check | Result |
| --- | --- |
| Backend unit | 444/444 across 47 suites |
| Backend integration | 264/264 across 23 suites |
| Focused backend integration | 87/87 across 8 suites |
| Angular ChromeHeadless | 753/753 |
| Bootstrap input | 12/12 |
| Bootstrap, migration and offline recovery rehearsal | Passed |
| Cypress safety | 208/208 |
| Cypress stub browser regression | 3/3 with screenshots and video disabled |
| Cypress real-stack browser | 1/1 end-to-end journey with screenshots and video disabled |
| Two real Chromium tabs and committed response loss | Passed against Angular and Express on disposable PostgreSQL |
| Production initial bundle | 5,005,751 bytes |
| Growth from Phase 9A.7 | 252 bytes |
| Headroom below the approved 5,500,000-byte error budget | 494,249 bytes |

The initial warning threshold remains 2 MB, and the existing warning still fires. App and shared TypeScript and the optimized production build passed. The exact size sums the emitted initial scripts, styles and module preloads from the production entry point.

The bootstrap rehearsal compared the full stored User snapshot before and after repair. Offline recovery compared all unrelated target fields, including the start timestamp, and the associated roles, grants, contacts and addresses. Angular's idle and auth integration regressions passed, including stale recovery completion, mandatory-state hydration, duplicate-write prevention and dismissal of a pending reset dialog.

The first live browser fixtures inserted extra accounts without the minimum User contact data. The API returned the bootstrap row, but Angular correctly rejected the full list against the Users DTO. The fixtures now include the required synthetic contacts. The repository schema was preserved.

The final real-stack run signed in as the actual bootstrapped administrator, checked its effective reset authority, displayed the leap-day, New Year and DST-boundary dates in Los Angeles and Moscow, switched RU/EN, and opened the Roles view and user cards. It verified online privileged-target refusal, one-time reset disclosure, rejection of two previous access and refresh sessions, and continued sign-in denial for an administratively restricted target after its reset. It then verified the mandatory route, direct business API denial, voluntary password change through an ordinary user's My Profile, and fresh sign-in after both changes. A prior attempt did not reliably close the parent details dialog after the nested reset dialog. The final test closes both with their explicit controls and waits for their removal.

The two-tab run hydrated separate Angular instances from the same browser profile. After a confirmed change in the first tab, the second sent one stale password request and received 401. Its reload returned to sign-in. The first tab then made a real password change whose successful response was dropped at the browser transport boundary. The browser showed the uncertainty path, disabled repeat submission and could sign in with the new password. Exactly three credential writes reached the observed sequence, including the rejected stale write. The test uses a temporary Chromium profile with requests limited to the verified loopback frontend and API.

The final browser harness uses the existing Cypress live-mode database allowlist, explicit reset authorization and run-identity checks. The password spec requires a separate opt-in and leaves the ordinary live allowlist unchanged. From the repository root, set `CYPRESS_CACHE_FOLDER` to the installed pinned Cypress cache and run `node server/tests/bootstrap/deployment.mjs "<PostgreSQL 16 bin directory>" --password-browser`. It provisions and removes its own fixture database and binds the browser frontend and API to localhost.
