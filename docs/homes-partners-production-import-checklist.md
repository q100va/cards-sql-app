# Homes and Partners production import checklist

Use this checklist in the approved import window for the intended target. The Phase 9C.8 rehearsal ran on disposable PostgreSQL. [Rehearsal evidence and receipt design](phase9c6-homes-import-commit.md#disposable-postgresql-rehearsal)

## Current approved packages

| Target | Private directory | Homes | Coordination links | Exclusions |
| --- | --- | ---: | ---: | ---: |
| Owner-approved existing catalogue | `private-imports/homes-additional-four-approved-output/` | 4 | 4 | 0 |
| Clean production catalogue | `private-imports/homes-production-all-approved-output/` | 536 | 362 | 0 |

| Package | File within its private directory | Verified SHA-256 |
| --- | --- | --- |
| Additional four source | `houses_contacts_iof.additional-four.json` | `7a08cc755b2036f8dc68b539c514ca9c2a3bd72c26bb01ae1f0d983cad7caf5c` |
| Additional four v2 | `homes-partner-resolutions.v2.additional-four.json` | `5439a8e8586f07c428a24b3444818d55708725b8388063bac310421569948fe7` |
| Full production source | `houses_contacts_iof.geography-corrected.production.all.json` | `fd1e07106a3409487e3048f094d10358403d31afc74cc0e5d87325dd2a738037` |
| Full production v2 | `homes-partner-resolutions.v2.production.all.json` | `f7367f5ce949236d5ab0b2997ad58b4a77fbb4cec117cbd86cd427ccbb0f900f` |

- [x] **Verify both private packages.** Both `SHA256SUMS.txt` manifests, the v1 and v2 source bindings, and the owner-review chains passed verification. Offline plans with in-memory reference fixtures matched the counts above. Each plan has one Home in country 19 (Belarus). The additional package had zero offline warnings and the full package had 132. Git ignores both directories and tracks nothing under `private-imports/`.
- [ ] **Confirm the target and reviewed separation.** The additional batch keeps the two partners separate using existing Partner ID 165. Confirm that the target still has ID 165 with the owner-approved name in the additional package's private review. The full batch uses its own legacy source-slot pair and is approved for a clean catalogue. Validate live geography, postal formatting, and Partner decisions in the authorized Preview for the selected target.
- [ ] **Pin the matching Render approval.** Keep `HOMES_IMPORT_ENABLED=false` until the authorized Preview window. Use a stable `HOMES_IMPORT_DEPLOYMENT_ID` and a dedicated 32-byte base64url `HOMES_IMPORT_CONFIRMATION_KEY`. Upload the exact matching v2 file as a Render Secret File. Set `HOMES_IMPORT_RESOLUTION_FILE` to `/etc/secrets/homes-partner-resolutions.v2.additional-four.json` or `/etc/secrets/homes-partner-resolutions.v2.production.all.json` and set `HOMES_IMPORT_RESOLUTION_SHA256` to that file's digest above. Set `HOMES_IMPORT_MAINTENANCE=true` for the authorized import window. [Render secret files](https://render.com/docs/configure-environment-variables#secret-files)

## Historical production package

- [x] **Verify the private package.** The five files are in `private-imports/homes-production-approved-output/`. Git ignores each file, and `git ls-files -- private-imports/` returned no paths. Both resolutions bind to the production source. The v2 approval binds to the production v1 bytes and the original owner-review bytes. The sole removed identity group linked the retired ЯСЕНЕВО slot to the retained МОСКВА_НОВОЯСЕНЕВСКИЙ slot. The remaining identity decisions match the historical approvals.
- [x] **Verify the production counts offline.** The source and approved Partner plan produced 536 source records, 4 unchanged exclusions, 532 eligible Homes, and 358 Home–Partner coordination links. The approved merges preserve the combined update dates, and ТОРЧИНО has a valid address, coordinator, and contact in the plan. After applying the v2 resolutions, the offline review reported zero blockers and 132 source warnings. The target Preview still needs to verify live geography and Partner decisions.

Verified SHA-256 digests for files in `private-imports/homes-production-approved-output/`

| File | SHA-256 |
| --- | --- |
| `houses_contacts_iof.geography-corrected.production.json` | `379bf7c72e0fa58896e5d77163e011c3625ec920c529c05a4fbaca89fda9c737` |
| `homes-partner-resolutions.v1.rebound.production.json` | `51acfe8d6190e64c8d4c229e482c980e36783b9329a64fc6bcce07ede0407eb5` |
| `homes-partner-resolutions.v2.production.json` | `22a16dc1a513a5a6373c3c882ea021eec2948714b26897eddab927cf95cc34c8` |
| `homes-geography-source-changes.production.json` | `b1ac121402a50bafe860bf96e8a967b5d389361041af0032c28a66bec4c41256` |
| `homes-geography-source-validation.production.json` | `f21a7a4c9975de34e218f62888e6cd28d00493aadcae4f67a452a28a221282e4` |

## Temporary Render and Neon deployment

- [ ] **Verify isolation before pushing.** Confirm the release branch and that any automatic deployment from it targets only the temporary Render service. Verify its dedicated Neon branch, endpoint, database and role. Use a direct TLS connection for `DATABASE_URL`, migrations and backups. Keep the endpoint and deployment ID stable through receipt recovery. [Neon connections](https://neon.com/docs/connect/connection-pooling#choose-a-connection)
- [ ] **Back up and prepare the schema.** Pause writers and verify an encrypted, restorable Neon backup before migrations. On the initialized temporary database, apply `server/migrations/009a2-user-credential-state.sql` only if the credential schema is missing and `server/migrations/009b4-import-receipts.sql` only if the base receipt schema is missing. Then apply `server/migrations/009c6-homes-import-receipts.sql`. Use `psql -X --single-transaction --set=ON_ERROR_STOP=1 --file=<migration>` for each required file. Verify the credential schema and both receipt unique indexes. [Credential checks](phase9a8-password-management-final-verification.md#deployment-and-rollback-runbook) · [Receipt migration](phase9c6-homes-import-commit.md#admission-and-maintenance-window)
- [ ] **Set the temporary service environment.** Use `NODE_ENV=production`, the temporary `DATABASE_URL`, and the service’s `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` and `PASSWORD_PEPPER`. Preserve its existing pepper for existing accounts. Set `ALLOWED_ORIGINS` if serving a separate temporary frontend and `REDIS_URL` if using shared rate limits. Set `HOMES_IMPORT_ENABLED=false` and `HOMES_IMPORT_MAINTENANCE=true` for the initial deploy. Configure a stable `HOMES_IMPORT_DEPLOYMENT_ID`, a dedicated 32-byte base64url `HOMES_IMPORT_CONFIRMATION_KEY`, and `HOMES_IMPORT_RESOLUTION_SHA256` from the approved digest. Put the exact v2 approval in a Render Secret File and set `HOMES_IMPORT_RESOLUTION_FILE=/etc/secrets/homes-partner-resolutions.v2.json`. Verify the file digest after deployment. [Render secrets](https://render.com/docs/configure-environment-variables#secret-files) · [Import configuration](phase9c5-homes-import-preview.md#configuration)
- [ ] **Deploy and verify the temporary API and UI.** Use Node 22 and `node server/server.js` for the API. Check `/healthz`, the deployed commit, and operator access before opening the import gate. The repo's `npm run build:demo` selects `https://cards-demo-api.onrender.com`. Use that build only if this is the approved temporary API. The default build targets the foundation API at `https://cards-sql-app.onrender.com`. Confirm the temporary Render build command and verify the frontend's API target before using the UI. [Demo environment](../src/environments/environment.demo.ts) · [Production environment](../src/environments/environment.prod.ts)

## Before the import

- [ ] **Approve the target and operators.** Record the release, database host, port and name, approved backout point, window, import operator and recovery owner. Confirm the receipt schema and both unique indexes from the release, current geography and user 1. Verify the operator has live canonical Administrator access and `IMPORT_HOMES`, `ADD_NEW_HOME`, `ADD_NEW_PARTNER` and `EDIT_PARTNER`. Keep the dedicated confirmation key private and `HOMES_IMPORT_DEPLOYMENT_ID` stable. [Configuration](phase9c5-homes-import-preview.md#configuration)
- [ ] **Verify logging privacy.** Confirm import sessions, gateways and tracing or SQL audit extensions suppress uploaded JSON, contact values, SQL statements and parameters, and sensitive headers. Verify failing-query logging as well as normal logging. Use a private client session without verbose request capture. [PostgreSQL logging controls](https://www.postgresql.org/docs/16/runtime-config-logging.html)
- [ ] **Pause and drain writers.** Set `HOMES_IMPORT_MAINTENANCE=true` on every API instance. Drain in-flight writes and pause relevant jobs, scripts and direct SQL for Homes, Partners, Seniors and Toponyms. Record baseline catalogue and search counts. Hold the pause until reconciliation is signed off.
- [ ] **Verify a recoverable backup.** Take the final encrypted PostgreSQL backup after the writer pause. Record its identity, recovery point and authorized custodian. Verify restoration to an isolated target and confirm the receipt and audit tables are included. Review intervening writes with the recovery owner before any production restore. [PostgreSQL backup](https://www.postgresql.org/docs/16/app-pgdump.html) · [PostgreSQL restore](https://www.postgresql.org/docs/16/app-pgrestore.html)

## Preview, Commit and reconcile

- [ ] **Preview the pinned batch.** Confirm the file path and SHA-256 pins for the approved target and the deployed `HOMES_IMPORT_RESOLUTION_SHA256`. Set `HOMES_IMPORT_ENABLED=true`, open **Data Import → Homes and Partners**, and select the approved JSON file. Review the counts, exclusions, warnings, geographic results and Partner reuse decisions. Continue with zero blockers and a fresh confirmation for the approved proposal.
- [ ] **Commit once.** Choose **Review and import** and confirm from the same authorized account. The UI sends the original bytes, confirmation and idempotency key. Keep the browser tab available until reconciliation is complete. [API behavior](phase9c6-homes-import-commit.md#receipt-recovery)
- [ ] **Reconcile before reopening writes.** Record the receipt UUID and correlation ID. Compare the stored graph and receipt with the selected package counts and approved Preview. Verify country 19 persists on the Belarus address, generated foreign keys and search rows are correct, and the receipt has one sanitized `import_completed` audit event. Spot-check preserved Partner scalars on reuse. [Historical rehearsal counts](phase9c6-homes-import-commit.md#disposable-postgresql-rehearsal)

## Recovery and closeout

- [ ] **Resolve uncertain outcomes.** Keep the writer pause in place after a lost response or `OUTCOME_UNCERTAIN`. In the same browser tab, use **Check receipt** with the original account and current authorization. A missing receipt is inconclusive until the request has settled. After rollback is confirmed, choose **Resume import**, reselect the original file, and run a fresh Preview before confirming again. An authorized operator can verify receipt metadata read-only by UUID or exact source digest if the browser reference or original actor is unavailable or the database binding differs. Refer a committed discrepancy or unresolved receipt to the recovery owner. [Receipt recovery](phase9c6-homes-import-commit.md#receipt-recovery)
- [ ] **Close the window.** Record operator and product sign-off, the backup reference, final counts, and any exceptions. Disable `HOMES_IMPORT_ENABLED`, clear maintenance mode on every instance, and resume paused writers. Receipt lookup remains available to the authorized actor.
