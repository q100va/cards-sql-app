# Homes and Partners production import checklist

## Approved production file

Select `homes-production-all.prepared.v1.json` from the authorized private location. The package works from any local folder. [Format and conversion instructions](homes-partners-import-format.md)

| Homes | Coordination links | Exclusions |
| ---: | ---: | ---: |
| 536 | 362 | 0 |

Verified package SHA-256 `23a7f645597d5b12cf6dbd83764b18de1234929d494c6599ab43d4bfc9c8279c`. The digest is recorded for provenance. Preview calculates the digest on upload.

Offline Preview with local reference fixtures resolved 536 addresses and found 310 new partners, 408 partner contacts, 89 separation warnings and zero blockers. The authorized target Preview must verify its current references and catalogue.

## Prepare the window

- [ ] Confirm the deployment and its dedicated database, branch and role. Verify the API target in the frontend and wait for all API instances and workers serving catalogue writes to run the current release. For an initialized target, verify the credential state and receipt schema, including both unique receipt indexes. Apply applicable existing migrations in order (`009a2-user-credential-state.sql`, `009b4-import-receipts.sql`, `009c6-homes-import-receipts.sql`) only if missing. This release adds no migration. [Receipt migration and recovery design](phase9c6-homes-import-commit.md)
- [ ] Configure Render once with the intended `DATABASE_URL` and normal production session settings. Set `HOMES_IMPORT_ENABLED=true` on approved deployments, with a stable `HOMES_IMPORT_DEPLOYMENT_ID` and a dedicated 32-byte base64url `HOMES_IMPORT_CONFIRMATION_KEY`. Keep the deployment ID and database binding stable through receipt recovery. Routine imports use the same settings. The retired `HOMES_IMPORT_MAINTENANCE` variable can be removed at the next configuration update.
- [ ] Confirm user 1 exists. Confirm the operator is a live canonical Administrator with `IMPORT_HOMES`, `ADD_NEW_HOME`, `ADD_NEW_PARTNER` and `EDIT_PARTNER`. Verify application, gateway, tracing and database settings suppress request bodies, contact values, SQL parameters and sensitive headers, including on failures.
- [ ] For the production migration, pause out-of-band jobs and direct SQL that write to the affected catalogue. Use a quiet period for large batches. Record baseline counts. Take an encrypted database backup and verify its restoration on an isolated target. Record the recovery point and authorized owner.

## Preview, commit and reconcile

- [ ] In **Data Import → Homes and Partners**, choose the single approved JSON file. Verify the expected counts, resolved geography including Belarus, the intended partner decisions and zero blockers. Review warnings and use a fresh confirmation.
- [ ] Choose **Review and import** and confirm once. Commit automatically fences affected application writes in PostgreSQL. Reads stay available. If another transaction holds the lock past the timeout, the import returns Busy and can be retried after contention clears. Record the receipt UUID and correlation ID. Reconcile homes, addresses, history, contacts, coordination links, search projections and the sanitized audit event with Preview and the receipt. Confirm any reused partner scalars were preserved.
- [ ] After an uncertain response, use **Check receipt** in the same browser and authorized account. A missing receipt is inconclusive until the request settles. After confirmed rollback, reselect the original file and Preview again. An authorized recovery operator can verify receipt metadata by UUID or exact upload digest if the original actor is unavailable. Resolve discrepancies before approving any restore.
- [ ] Record sign-off and the backup and receipt references, then resume paused jobs. The application write fence releases automatically when the Commit transaction ends. Receipt recovery remains available to the authorized actor even if the deployment flag is later disabled.

## Catalogue write coordination

Homes, Seniors and Volunteers Commits share one PostgreSQL transaction lock across all API instances using the same database. Only one of these imports can commit at a time. The lock order is the catalogue gate, authorization (including the users table for Volunteers), geographic references, entity tables and receipts. Ordinary writes through Homes, Partners, Seniors, Volunteers and Toponyms share the gate until their transactions end. They return HTTP 503 with `ERRORS.CATALOGUE_IMPORT.BUSY` while Commit holds it. Commit returns HTTP 409 Busy when a conflicting transaction outlasts its lock timeout. Reads and receipt checks continue, and PostgreSQL releases the gate at Commit or rollback.

Native table locks still fence overlapping writes from clients outside the application gate. Keep direct SQL and out-of-band jobs that do multi-step catalogue updates coordinated with large migrations. Roll out the same version to every API instance before using the shared gate.

## Preserved legacy verification

The following historical digests identify earlier inputs. Keep the originals in the authorized private storage location.

The prior offline checks verified both manifests, the source bindings and owner-review chains. The additional-four plan had four homes, four links and zero warnings. The legacy full plan had 536 homes, 362 links and 132 source warnings. Each included one Belarus address and zero exclusions.

| Package | File | Verified SHA-256 |
| --- | --- | --- |
| Additional four source | `houses_contacts_iof.additional-four.json` | `7a08cc755b2036f8dc68b539c514ca9c2a3bd72c26bb01ae1f0d983cad7caf5c` |
| Additional four v2 | `homes-partner-resolutions.v2.additional-four.json` | `5439a8e8586f07c428a24b3444818d55708725b8388063bac310421569948fe7` |
| Full production source | `houses_contacts_iof.geography-corrected.production.all.json` | `fd1e07106a3409487e3048f094d10358403d31afc74cc0e5d87325dd2a738037` |
| Full production v2 | `homes-partner-resolutions.v2.production.all.json` | `f7367f5ce949236d5ab0b2997ad58b4a77fbb4cec117cbd86cd427ccbb0f900f` |

### Earlier production snapshot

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
