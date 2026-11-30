# Phase 9A.8 — Privileged account recovery

The product owner permanently approved the prohibition on online password resets for accounts with effective `CHANGE_USER_PASSWORD` authority. The existing API and UI restrictions continue to apply. The supported exception is the offline operator CLI. It is outside the HTTP application.

## Operator procedure

1. Confirm the recovery authorization and the target account with the authorized requester. Record the maintenance or incident reference in the operational ticket. Use a named OS account on a trusted operator workstation and the approved database principal from the deployment secret mechanism. The recovery audit records the actual OS user, workstation hostname and connected PostgreSQL session user. It leaves the application actor ID empty and records the target separately.
2. Take and verify an encrypted, access-controlled database backup before recovery. Record its restore point and rehearse restoration against a separate disposable database through the established DBA process. Keep the backup and operational ticket free of plaintext credentials. Use the approved secret source to set `NODE_ENV=production`, the direct PostgreSQL `DATABASE_URL` and the existing `PASSWORD_PEPPER`. Use the deployment's TLS and certificate verification settings. Open a private local terminal without session recording, output redirection or transcription. Supply secrets through deployment injection or `DOTENV_CONFIG_PATH`.
3. Stop the backend instances, workers, scheduled tasks and all other database writers. Fence their access for the maintenance window. If writes occurred since the backup, take and verify the final backup now. Disconnect backup, monitoring and other sessions from the target database. The CLI rejects other sessions visible on the target database and refuses busy credential tables. Keep the maintenance fence in place until the CLI exits.
4. Run `node server/scripts/recover-privileged-password.mjs` with no arguments. Verify the displayed configured host, port and database against the approved target. Retype the full target and enter `WRITERS STOPPED` after checking the outage. Review the PostgreSQL address printed by the CLI. Enter the precise numeric account ID and case-sensitive username. Type `RECOVER PRIVILEGED PASSWORD` only after verifying the target and authorization.
5. Wait for the commit announcement and record its audit reference. In the private terminal, type `REVEAL TEMPORARY PASSWORD` to display the value. Verify the recipient independently and deliver it through an approved private channel. Avoid recording it in the ticket, chat history, screenshots or reports. Safely close the terminal once delivery is complete.
6. Restore application access after the CLI exits. Verify the recovery audit and target state through approved read-only operational checks. For an unrestricted account, the recipient signs in with the temporary password, replaces it at the mandatory password page and signs in again. Existing sessions no longer authorize requests. The administrator continues to be protected from online reset. A restricted account stays restricted and follows the separate authorized restriction workflow.

## Transaction and failure recovery

The CLI reuses the regular 24-character generator, Argon2id helper and credential-state mutation. It checks the confirmed endpoint against PostgreSQL identity information before the write and again within the transaction. The initial account lookup captures its hash, version, role and restriction state. Hashing occurs after confirmation and before taking locks. The transaction acquires non-waiting exclusive locks in User, Role, RolePermission, RefreshToken and AuditLog order, then locks the target User row, verifies its current identity and live reset grant, and compares the credential snapshot. The same grant lookup determines the online prohibition. The CLI refuses a conflicting writer or a stale snapshot.

The target password hash, mandatory flag, incremented credential version, refresh-session deletion and dedicated `privileged_password_recovery` event commit together. The event contains the target ID, authenticated database principal, OS operator and workstation context, outcome and a correlation reference. Credential operations preserve all unrelated account and relationship fields. Database errors are reported through fixed safe diagnostics.

Cancellation before commit leaves the account unchanged. If the transaction outcome is uncertain, check the audit reference or the target's latest recovery event and credential state through the authorized DBA procedure before attempting another write. When recovery committed and disclosure failed or the value was lost, repeat the entire authorized maintenance procedure deliberately. The repeat increments the version, revokes sessions and invalidates the prior temporary password. The value from a previous recovery cannot be retrieved. Keep backups for disaster recovery under the established restore process. An ordinary failed or cancelled recovery uses transaction rollback.

## Administrator bootstrap start date

First-time production bootstrap now prompts for `Date of start (YYYY-MM-DD)` and stores the validated calendar date at midnight UTC. The operator supplies the actual start date. Invalid calendar dates, including an invalid leap day, are rejected before credential input or writes. The existing `--repair-existing` contact and search operation preserves the stored date.

## Files and verification

- Recovery entry point in `server/scripts/recover-privileged-password.mjs`.
- Shared effective grant lookup in `server/security/password-reset-authority.js` and its existing online reset consumer in `server/security/password-reset.js`.
- Start-date prompt in `server/scripts/bootstrap-admin.mjs` and disposable regression in `server/tests/bootstrap/deployment.mjs`.
- Operator start-date instructions in `docs/phase8h1-initial-deployment-admin-bootstrap.md`.

Verification uses synthetic fixtures and identity-verified disposable loopback PostgreSQL only. No hosted account recovery or deployment is part of this work.

| Check | Result |
| --- | --- |
| Full backend unit suite | 444/444 across 47 suites |
| Focused online reset, mandatory change and credential-session integration | 34/34 across 3 suites |
| Bootstrap hidden input | 12/12 |
| Bootstrap, migration and offline recovery rehearsal | Passed |
| Git whitespace and staging | Whitespace checks passed. Git index empty. |

The recovery rehearsal checked nonproduction and noninteractive rejection, invalid secret configuration, cancellation, endpoint mismatch, incorrect username, ordinary-account denial, active database connections, an in-progress credential writer and a changed credential snapshot. Forced User update and audit insert failures preserved the original hash, version, mandatory flag and sessions. The success cases checked explicit disclosure, a dedicated audit with distinct operator and target, unchanged account and relationship data, old access and refresh rejection, temporary sign-in, mandatory change and fresh normal access. A restricted account remained restricted through a deliberately repeated recovery after a lost disclosure.

The first rehearsals failed the busy-database assertion because the redirected terminal fixture closed input while the CLI was checking PostgreSQL. The final run kept that input open until the process exited. The production-mode gate also rejected a child without the test-only terminal shim.
