# Phase 9C.4 — Homes partner identity resolution

> Historical record of the legacy workflow. Paths and settings below identify the earlier evidence. Use the [current production checklist](homes-partners-production-import-checklist.md) for the single-file importer.

**Phases 9C.4 and 9C.4a are complete.** The owner-run production partner diagnostic passed and the 9C.5 preview uses the authoritative inputs below. [Production geography closeout](phase9c3a-final-geographic-remediation.md#production-acceptance) · [Preview endpoint](phase9c5-homes-import-preview.md)

## Authoritative inputs

| Input | SHA-256 |
| --- | --- |
| [Geography-corrected source](../private-imports/homes-geography-approved-output/houses_contacts_iof.geography-corrected.json) | `9f5fdf9cb76b83378813d590c9f5bb17bf7ef494ded90b60df5c2bfd15451531` |
| [Owner-approved partner resolutions v2](../private-imports/homes-geography-approved-output/homes-partner-resolutions.v2.json) | `2f8f17891477fd659e76aa3dafe0751c09af55a847125415eca757e8060b6db9` |

The v2 input preserves the [rebound v1 file](../private-imports/homes-geography-approved-output/homes-partner-resolutions.v1.rebound.json), its eight owner-approved identities and 17 distinct home links, and all seven per-slot surname classifications. Each classification still refers to an unclassified two-component name in the bound source. V2 records `project-owner-approved` provenance and the SHA-256 digests of the preceding v1 artifact and the exact owner-review report.

## Resolver behavior

`resolveHomePartners(sourceBytes, { transaction, resolutionBytes })` reads existing partners and contacts in two queries using the caller's transaction. Stored names and contacts, including restricted rows, are compared with the same normalization rules as the source. A strong automatic link requires matching first name and surname, a person-specific normalized contact, and compatible name components. Institutional contacts and channels shared across incompatible source names provide no corroboration. Name-only similarities, matching initials and conflicting evidence are surfaced for review. The resolver checks entire groups, including weak transitive links, competing owners and restricted contacts.

Both supported approval versions can specify a group, an existing partner ID for that group, or a distinct pair between a source slot and another source slot or existing partner. The reader checks the source digest, hashes the exact approval bytes and scopes every decision to legacy ObjectId and slot. Existing targets must still be present, active and compatible in the live snapshot. Separate reviewed identities stay separate. [Resolver](../server/import/resolve-home-partners.js) · [Approval input](../server/import/home-partner-resolutions.js)

New proposals use the most complete compatible display name. The earliest associated home date sets the partner start date and determines the selected position and affiliation, with ObjectId and slot as tie-breakers. Contacts are deduplicated by type and normalized value. Multiple partner slots at the same home produce one home link and a warning. A reused partner keeps all stored fields and receives only proposals for missing contacts. Restricted-only matches block the batch.

The sanitized `summary` contains source references, candidate IDs, issue reasons, decisions and counts. Private contact values are confined to internal mapping and the successful `plan`. Any blocking source or identity issue withholds that plan. The ordinary source parser's diagnostics retain their existing privacy boundary.

## Owner-approved reconciliation

The [initial profile](../private-imports/homes-partner-resolution-source-profile.json) found 102 name-only pairs across 87 slots and 307 provisional identities against an empty simulated existing-partner catalogue. The owner approved three pair links in the [numbered review report](../private-imports/homes-partner-identity-owner-review.md), G02 A/B and G21 A/C and B/C. The existing G21 A/B automatic link remains in its expanded group. The other 99 decisions are scoped to the exact reviewed pairs.

The [v2 source-only profile](../private-imports/homes-partner-resolution-source-profile.v2.json) produced 305 identities, 359 source slots, 359 home links, and 401 partner contacts after per-identity, per-type normalization and deduplication. It reported zero unresolved pairs and zero blockers and returned an internal import plan. One position conflict remains a nonblocking warning under the existing selection rule. The verification compared the complete before and after identity partitions. The only added links are the three approved pairs, every prior link is retained, and all 99 separated pairs remain in different identities. The verification also checked each slot and its exact home association and contact-key union. The authoritative source and preceding approvals were unchanged.

## Owner-run production diagnostics

Run from the project root in your Windows PowerShell window. Enter the Render production `DATABASE_URL` only at the masked prompt. If Node.js is outside `PATH`, add `-NodePath` with the full path to `node.exe`.

```powershell
$endpoint = (Get-Content -Raw -LiteralPath '.\private-imports\homes-geography-final-neon-diagnostics.json' | ConvertFrom-Json).connection.endpoint
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File '.\private-imports\Start-HomesGeography.ps1' -Partners -ExpectedEndpoint $endpoint
```

The launcher validates the corrected source, v2 approvals, source-only acceptance and the endpoint recorded in the accepted geographic report. It uses the same certificate-verified Neon connection, channel-binding enforcement when required by the URL, and verified `REPEATABLE READ, READ ONLY` snapshot as the geography diagnostic. Only partner and partner-contact reads are added to the existing session checks. The runner rolls back before it writes `private-imports/homes-partner-production-diagnostics.json`. The report contains counts, source references, candidate IDs and issue codes. Raw contact values and internal plan records stay out of the report. Live blockers still produce a report and cause a nonzero exit for review. Move an existing report before a repeat run.

## Production acceptance

The owner completed the production check and submitted the report for closeout. Its SHA-256 is `9cbc0157b940fe5298a54acea0bcab1e4987f5151e06369eec20589217c7c743`. The source and resolution digests match the local authoritative files. The linked geography report (`4332b014f5af23d719704b5b230a6590c86b85b8aa9948ca46f6552cb261194a`) and v2 source profile (`b0726515973b501ac950a494e02fa623d6c61694c98e3939e6b5df4fc0798766`) match their recorded digests. All 305 proposal objects match the source-only profile. [Private production diagnostic](../private-imports/homes-partner-production-diagnostics.json)

| Check | Actual production result |
| --- | ---: |
| Source slots | 359 |
| Provisional identities | 305 |
| Reusable existing partners | 0 |
| Proposed new partners | 305 |
| Distinct home–partner links | 359 |
| Proposed partner contacts after deduplication | 401 |
| Applied surname classifications | 7 |
| Blocking issues | 0 |
| Nonblocking position warnings | 1 |
| Existing partner rows / contact rows read | 0 / 0 |
| Partner catalogue queries | 2 |
| Runner duration | 711 ms |
| Database writes | 0 |

The internal plan was available. The report confirms the exact direct endpoint from the accepted geographic check, database `neondb`, port 5432, TLS, and the active Russia reference (country ID 143). The session default and the transaction both reported read-only, the transaction reported repeatable read, and rollback succeeded. The runner verifies the certificate and hostname and requires channel binding when specified by the connection URL. The sanitized report confirms TLS and transaction state. Channel-binding enforcement was verified in the runner code. The database role had Homes write privileges, making the verified session and transaction protections material to acceptance. [Connection safeguards](../server/import/run-home-geography-diagnostics.js)

## Verification

- The v2 source profile and resolution artifact reproduced byte-for-byte from the checksummed source, previous approvals and owner-review report using `node .\private-imports\reconcile-approved-home-partners.mjs --verify`.
- All 711 server unit tests and 50 disposable PostgreSQL integration tests passed. The partner tests cover approved group extension, exact-pair separation, conflicting live owners and unchanged row counts.
- The masked PowerShell handoff and partner reader passed against the disposable TLS database, including a blocked diagnostic that still wrote a sanitized report. A synthetic mismatched endpoint was rejected before the production runner could connect.
