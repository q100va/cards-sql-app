# Phase 9C.3a final geographic remediation

> Historical record of the legacy workflow. Paths and settings below identify the earlier evidence. Use the [current production checklist](homes-partners-production-import-checklist.md) for the single-file importer.

The owner approved the v2 source proposal, committed the guarded changes to 12 production district rows, and ran the final read-only check. **Phase 9C.3a is complete.** The owner explicitly waived the separate CSV backup. The original district values remain in the checksummed district reference plan and guarded reverse SQL. The original export and original version 1 partner resolution file are preserved.

## Production acceptance

The [owner-run final report](../private-imports/homes-geography-final-neon-diagnostics.json) verified 12 district rows and resolved **533 of 533 homes**. It recorded zero unresolved homes, reference ID mismatches, ambiguous matches, address overflows, issues and database writes. Five resolver queries took 861 ms. The longest address was 152 characters against the 255-character column limit. The connection verified TLS and country 143 (`Россия`). The `REPEATABLE READ, READ ONLY` transaction was verified and rolled back. Report SHA-256 is `4332b014f5af23d719704b5b230a6590c86b85b8aa9948ca46f6552cb261194a`. The report binds the approved source and district plan checksums below.

## Approval artifacts

| Artifact | Contents |
| --- | --- |
| [Source proposal v2](../private-imports/homes-geography-source-proposal.v2.json) | 114 homes and 124 field edits, with original and replacement values and reference IDs |
| [Source approval v2](../private-imports/homes-geography-source-approval.v2.json) | Owner approval for all 114 homes and 124 edits. The [original pending file](../private-imports/homes-geography-source-approval.v2.pending.json) is preserved. |
| [District reference plan](../private-imports/homes-geography-district-reference-plan.v2.json) | Exact old and proposed names, postal labels, IDs, regions and restrictions for 12 rows |
| [District dependency inventory](../private-imports/homes-geography-district-dependencies.sql) | Read-only before and after inspection |
| [District update](../private-imports/homes-geography-apply-districts.sql) and [rollback](../private-imports/homes-geography-rollback-districts.sql) | Guarded transactions that leave the final decision to the operator |

The immutable source proposal SHA-256 is `4f1e22a471bd2117408e9be28daef089338213a17bb3173793953d457617c5bc`. The district plan SHA-256 is `8fb153f8049e9dce10b429efc41d4c6f903099104c11d07eea2a7c11fa58457a`. The files bind the original export and the reviewed reconciliation and production investigation hashes. The 104 previously reviewed proposals and 110 field edits are identical. БЕЛОЯРСКИЙ and НИЖНЕВАРТОВСК use the owner-confirmed `Ханты-Мансийский автономный округ - Югра` (81). The ten additions account for 14 edits. The three numbered locality names retain their parenthetical numbers, and the three city-based addresses retain their postal codes, postal names and neighborhood text.

## Reference update procedure after authorization

1. In the Neon Console verify the `cards` project, `production` branch, the exact direct endpoint recorded in the reviewed investigation, and database `neondb`. Use an interactive `psql` session with the authorized maintenance role. Enter the password at the prompt. PostgreSQL `psql` 16.4 is installed at `C:\Program Files\PostgreSQL\16\bin\psql.exe`. Start it from the project root with TLS certificate verification and required channel binding. If the bundled trust store cannot validate Neon, supply the trusted CA bundle as `sslrootcert`. [PostgreSQL connection options](https://www.postgresql.org/docs/16/libpq-connect.html) · [psql options and commands](https://www.postgresql.org/docs/16/app-psql.html)

   ```powershell
   $plan = Get-Content -Raw -LiteralPath '.\private-imports\homes-geography-district-reference-plan.v2.json' | ConvertFrom-Json
   $endpoint = (Get-Content -Raw -LiteralPath '.\private-imports\homes-geography-reference-investigation.json' | ConvertFrom-Json).connection.endpoint
   if ($endpoint -ne $plan.reviewedEndpoint -or $plan.database -ne 'neondb') { throw 'Unexpected destination' }
   $role = Read-Host 'Authorized maintenance role name'
   & 'C:\Program Files\PostgreSQL\16\bin\psql.exe' -X -n -W -v ON_ERROR_STOP=1 -U $role -d "host=$endpoint port=5432 dbname=neondb sslmode=verify-full sslrootcert=system channel_binding=require gssencmode=disable connect_timeout=10"
   ```

2. Check `\conninfo` and `SELECT current_database();`, and set the client encoding with `\encoding UTF8`. Review the foreign keys, triggers, address counts, stored home postal fingerprints and search counts using `\i private-imports/homes-geography-district-dependencies.sql`. Save the before output privately. Review additional triggers before proceeding because the rollback restores the district labels themselves.
3. Back up the 12 original records using a new private filename. Run the following as a single `psql` line in the verified session. Confirm `COPY 12`, record the file SHA-256 and verify that the exact old labels match the reference plan. Retain the existing database recovery point if available.

   ```sql
   \copy (SELECT id, "regionId", name, "shortName", "postName", "shortPostName", "isRestricted", "updatedAt" FROM public.districts WHERE id IN (28,48,57,90,1716,1731,1745,1773,2596,2598,2601,2605) ORDER BY id) TO 'private-imports/homes-geography-districts-before.csv' WITH (FORMAT csv, HEADER true)
   ```

4. Run `\i private-imports/homes-geography-apply-districts.sql`. The script locks concurrent district writes for the transaction, checks all old values, rejects same-region long- or short-name conflicts and updates only `name` and `shortName`. Compare all 12 returned rows with the plan and use `COMMIT;` only after review. Use `ROLLBACK;` for a failed guard, unexpected output or an aborted change. The transaction has a bounded idle timeout.
5. Run the dependency inventory again in a new snapshot. Verify the new district names, identical reference and address counts, and identical formatted-address fingerprints. If reversal is authorized after commit, run `\i private-imports/homes-geography-rollback-districts.sql`, verify all returned values against the backup, and then commit. The reverse transaction checks the exact corrected state before restoring the old labels.

### Dependent behavior

The model links district IDs to localities and home, partner, user and volunteer addresses. The update preserves these IDs and their parent relations. The home postal renderer uses district `shortPostName`, together with the region and locality postal labels, so the district display-name corrections leave existing formatted addresses unchanged. The inventory checks this with hashes and does not print stored addresses.

Toponym listings query the reference tables through the API. Reload open address forms and detail pages so their client-side state shows the new labels. Existing home and partner search strings contain district display tokens. The inventory reports stale token counts without returning search content. Direct district SQL does not call the application search refresh routines. If stale rows are found, record the affected scope and arrange a separately authorized targeted search refresh using the existing search builders. Review user, volunteer and senior search projections for owners linked through the same district or home. [Postal formatter](../server/controllers/form-full-post-address.js) · [Search token builder](../server/controllers/ctrl-search-string.js)

## Corrected source and final read-only check after authorization

1. Review the immutable v2 source proposal and set `approvalStatus` to `approved` in the separate v2 approval file. The utility verifies the full set of 114 entries and the exact 124 old and new values against the checksummed inputs.
2. Run `node .\private-imports\prepare-homes-geography-source.mjs --apply`. This creates `private-imports/homes-geography-approved-output/` with a new source JSON, a field-level change report and a rebound copy of the eight partner groups and seven name classifications. It verifies every other field, all postal codes and postal names, exclusions, ObjectIds and record order. The corrected source SHA-256 is issued with the approved output.
3. Once the reference update has committed and the approved source copy exists, run the final validation from the project root. Paste the Render production `DATABASE_URL` only at the masked prompt.

   ```powershell
   $endpoint = (Get-Content -Raw -LiteralPath '.\private-imports\homes-geography-reference-investigation.json' | ConvertFrom-Json).connection.endpoint
   powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File '.\private-imports\Start-HomesGeography.ps1' -Final -ExpectedEndpoint $endpoint
   ```

The final runner verifies the approved source, its report and rebound partner file. It checks all 12 live district rows inside the verified `REPEATABLE READ, READ ONLY` transaction, uses the existing strict resolver, and compares the 114 remediated homes' resolved IDs with the approved IDs. It rolls back and writes `private-imports/homes-geography-final-neon-diagnostics.json`. The production run met all acceptance criteria.

### Local issuance completed

The [corrected source](../private-imports/homes-geography-approved-output/houses_contacts_iof.geography-corrected.json) has SHA-256 `9f5fdf9cb76b83378813d590c9f5bb17bf7ef494ded90b60df5c2bfd15451531`. The [field-level change report](../private-imports/homes-geography-approved-output/homes-geography-source-changes.json) records 104 district, 14 locality, three region and three postal-address-part edits. An independent comparison verified the original record and ObjectId order and every other field value.

The [source-only validation](../private-imports/homes-geography-approved-output/homes-geography-source-validation.json) found 537 records, four exclusions and 533 geographic drafts. The raw parser reported 17 identity flags and seven name-classification flags. All 24 are covered by the [rebound partner approvals](../private-imports/homes-geography-approved-output/homes-partner-resolutions.v1.rebound.json), whose decision content is unchanged. The remaining source warnings are 129 epoch sentinels and three duplicate contacts. The geography-corrected source and the rebound approvals are the authoritative inputs for Phase 9C.4.

## Verification completed before owner review

- All 693 server unit tests passed across 55 suites. The normalizer test covers the 12 reviewed city names, case variants, canonical inputs, the other district designations and the `Городец` name boundary.
- All 30 Homes, Toponyms and geography integration tests passed on disposable PostgreSQL. The dedicated TLS fixture also exercised exact-value and database guards, a competing district name, uncommitted rollback, the guarded reverse script, unchanged dependency and formatted-address counts, and final resolution of 533 synthetic drafts with zero issues.
- The source utility and the final launcher both refused to proceed without the pending approval and issued no corrected source or production report.
