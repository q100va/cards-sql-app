# Phase 9B.3b privileged account blocking

An authorized foundation infrastructure operator runs this procedure during a maintenance window. Obtain explicit approval for the exact account and record the incident or maintenance reference. CARDS application credentials are separate from the deployment credentials used here. Use a named OS account and the approved PostgreSQL maintenance principal on a trusted workstation and private, unrecorded terminal.

## Before maintenance

1. Identify the target by numeric user ID and exact username. Confirm the reason for the restriction under the foundation's approved process.
2. Verify that a different eligible administrator can sign in and reach the application. Obtain confirmation from that administrator directly. Keep access credentials out of tickets and transcripts. An eligible account has the verified Administrator role, is unrestricted, and is not awaiting mandatory password replacement. The CLI checks those database facts, while the operator verifies actual access. Account eligibility cannot establish that the administrator knows their password or can reach CARDS.
3. Take and verify an encrypted, access-controlled database backup. Record the restore point and confirm the restore procedure against a disposable database. Use the approved disaster-recovery process if restoration is necessary. A restore can also restore old restrictions, credential versions, or sessions, so reconcile credential state before reopening traffic.
4. Stop the backend, background jobs, and other database writers. Close connection pools and other database sessions. Fence the deployment against new connections for the duration of the operation. The CLI refuses a busy database and conflicting table locks.

## Run the command

Supply `NODE_ENV=production` and the approved direct PostgreSQL `DATABASE_URL` through deployment secret injection or the protected deployment `DOTENV_CONFIG_PATH`. Preserve the deployment's TLS and server certificate verification settings. Avoid a pooler or forwarding endpoint. Keep connection credentials out of command arguments, terminal transcripts, logs, and tickets. This operation does not require `PASSWORD_PEPPER`.

```bash
node server/scripts/block-privileged-user.mjs
```

1. Compare the displayed configured host, port, and database with the approved destination and retype it exactly.
2. Confirm the maintenance fence with `WRITERS STOPPED`. Compare the connected PostgreSQL address against the expected destination and retype that address. The CLI verifies the connected database and listener port and checks a configured IP against the connected address. With a configured DNS name, deployment TLS and the operator's independent address check establish the endpoint identity.
3. Enter the exact positive numeric user ID and case-sensitive username.
4. Enter the restriction reason at the hidden prompt. The existing user restriction contract requires 5–500 characters after trimming. The prompt also caps input length and rejects control and format characters. Use Enter to submit, Backspace to edit, or Ctrl+C to cancel. The validated reason is stored on the account and is absent from the dedicated audit event and general diagnostics.
5. Review the displayed account ID, username, restriction status, and audit reference. Type `ALTERNATE ADMIN VERIFIED` after confirming the alternate administrator's access. Type `BLOCK PRIVILEGED ACCOUNT` to proceed. Cancelling before commit leaves account and session state unchanged.

## Verify and resume

Expect `Blocking committed (audit reference …)` and exit status 0. Record that reference in the maintenance ticket. Under authorized read-only verification, confirm the target ID, restriction flag and timestamp, incremented credential version, absence of target refresh sessions, and exactly one `privileged_account_blocked` event for the reference. The event records success, the target ID, actual OS user and workstation, and the authenticated PostgreSQL principal. Its application actor ID is null. Avoid selecting or printing hashes, reasons, tokens, or account snapshots.

Restart the backend and other approved services only after reconciliation. Verify service health, confirm the alternate administrator can still sign in, and verify the target remains restricted through the authorized application view. The previous target access and refresh credentials no longer authorize application requests. The existing password hash and mandatory-change flag are preserved.

## Failure and limitations

An incorrect endpoint, noninteractive execution, busy database, invalid identity or reason, cancellation, changed target state, and loss of the eligible alternate prevent a confirmed block. The operation uses the recovery lock order for users, roles, role permissions, refresh sessions, and audit, with immediate refusal when the maintenance lock is unavailable. The CLI bounds other PostgreSQL lock and statement waits. The restriction timestamp comes from the PostgreSQL server. A failed account write, refresh-session deletion, or required audit insert rolls back the transaction.

If commit is uncertain, keep the fence in place. Use the displayed audit reference and the exact target ID to check account state and the dedicated event through the approved read-only procedure. If both confirm success, record the outcome and stop. If the operation is confirmed rolled back, reverify authorization, the backup, alternate access, and database identity before attempting it again. If the evidence is inconclusive, escalate through the foundation's incident procedure. A repeat against an already restricted target refuses without altering its reason, date, version, or sessions or writing another blocking event.

The repository has no immutable Administrator marker. This CLI requires exactly one case-insensitive match for the bootstrap name with the exact spelling `Administrator` and effective `ADD_NEW_USER`, `EDIT_USER`, `ADD_NEW_ROLE`, `EDIT_ROLE`, and `CHANGE_USER_PASSWORD` grants. Target and alternate must use that same role. Ambiguous or incomplete role configurations fail closed. The rule cannot independently establish that a database role was originally created by bootstrap. Review role provenance during incident authorization.

There is no force override for blocking the last eligible administrator. An emergency exception requires a separately approved procedure. Offline unblocking, deletion, demotion, role changes, and the online administrator-management safeguards identified in Phase 9B.3a remain separate. Transactional Users Import and Docker-specific invocation remain deferred. The [privileged password recovery procedure](phase9a8-privileged-account-recovery.md) retains its existing effective reset-authority policy.

## Disposable rehearsal

From the repository root, run the focused verification using the installed PostgreSQL 16 binaries. The harness initializes and verifies its own loopback database and exercises the terminal prompts with synthetic accounts.

```text
node server/tests/bootstrap/deployment.mjs "<PostgreSQL 16 bin directory>" --blocking-focused
```

Omit `--blocking-focused` to include the full administrator bootstrap and privileged password recovery rehearsal.
