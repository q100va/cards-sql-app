# Phase 9C.3 — Homes geographic address validation

> Historical record of the legacy workflow. Paths and settings below identify the earlier evidence. Use the [current production checklist](homes-partners-production-import-checklist.md) for the single-file importer.

**Completed.** The initial validation and follow-up remediation are recorded below. The final production run resolved all 533 homes with no geographic issues or database writes. [Phase 9C.3a production acceptance](phase9c3a-final-geographic-remediation.md#production-acceptance)

## Source and approved partner handoff

The linked file `C:/Users/Owner/Downloads/houses_contacts_iof.json` matches the checksum expected for `houses_contacts_iof(2).json`. The file was read in place.

| Item | Result |
| --- | --- |
| Authoritative source SHA-256 | `4fcaf38b808b6ab57cd6da4263b56f726042d477490f6009cc3faca3a38c7ab7` |
| Source records | 537 |
| Named exclusions | 4 |
| Eligible homes and independently usable postal drafts | 533 |
| Source-only partner blockers | 24, all covered by the owner's recorded decisions |
| Remaining unreviewed source issues | 0 blocking issues. The file has 129 epoch-sentinel warnings and 3 duplicate-contact warnings. |
| Corrected position groups | All 3 groups have consistent mapped positions and affiliations. |

The Git-ignored `private-imports/homes-partner-resolutions.v1.json` is bound to this SHA-256 and identifies approvals by legacy Home ObjectId and slot. It verifies eight approved identity groups covering 17 distinct home/slot pairs and seven surname classifications. Phase 9C.4 will apply those classifications while preserving absent name components as null. The existing source-only parser continues to report the reviewed exceptions until that phase consumes the input. The input checksum is `a19e8e2007d4561a56f88c62be5201b18c4550e47464465e2673bda56c116d36`.

## Authoritative geographic run

The owner verified `current_database()` as `neondb` in the Neon SQL Editor and approved the `production` branch of the Neon project `cards`. Use the Render production backend `DATABASE_URL`. The geographic runner requires a hostname verified independently from that connection string and uses port 5432.

| Check | Authoritative result |
| --- | --- |
| Approved database name | `neondb` |
| Production connection identity | Verified in the owner-run check. The sanitized local report records the pinned production endpoint and verified TLS. |
| Drafts available | 533 |
| Drafts evaluated against the destination | 533 |
| Resolved or unresolved address counts | 419 resolved, 114 unresolved |
| Unresolved geographic fields | 104 missing districts, 3 wrong-parent districts, 5 missing localities, 2 wrong-parent localities |
| Countries, regions and ambiguous matches | All 533 countries and regions matched as supplied. No ambiguous matches. The three region assignments need reconciliation against the district and locality hierarchy. |
| Rendered address lengths and performance | Maximum 152 characters. Seven resolver queries in 4,129 ms. |
| Transaction | Verified `REPEATABLE READ, READ ONLY` and rolled back |
| Destination database writes | 0 |

## Manual Neon connection handoff

In Neon Console, open **Connect** for the `cards` project and select the `production` branch, its production compute and the `neondb` database. Select the same direct or pooled mode as Render. Copy only the hostname shown there, including `-pooler` when applicable. The launcher requires this independently verified hostname in `-ExpectedEndpoint`. [Neon connection details](https://neon.com/docs/connect/connect-from-any-app)

From the project root, run this in a Windows PowerShell window you control, replacing the placeholder with that hostname.

```powershell
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File ".\private-imports\Start-HomesGeography.ps1" -ExpectedEndpoint "<verified-production-hostname>"
```

Paste the Render production `DATABASE_URL` only at the masked prompt. The launcher passes its UTF-8 bytes to Node through redirected standard input and clears the temporary buffers. The connection string stays out of command arguments, environment configuration and the report. If Node.js is unavailable on PATH, supply the full path to `node.exe` with `-NodePath`. A successful run writes the sanitized report to `private-imports/homes-geography-neon-diagnostics.json`. Move an existing report before a repeat run.

Before connecting, the runner requires an exact hostname match after DNS case normalization and checks for the database `neondb`. It verifies the PostgreSQL certificate against the pinned hostname, then checks `current_database()` and country ID 143 on the same dedicated connection. It sets and verifies the read-only session default and uses a `REPEATABLE READ, READ ONLY` transaction with a 30-second statement timeout and a 10-second connection timeout. Sequelize logging is disabled. The runner rolls back and closes the connection on success or failure. It uses local model definitions without starting the application.

### Connection diagnostics

Paste the raw Render value at the masked prompt. The original `TARGET_INVALID` combined the scheme, hostname, port, database, role/password presence and URL fragment checks. The launcher and runner now use these sanitized codes:

| Code | Meaning |
| --- | --- |
| `UNSUPPORTED_URL_SCHEME` | Use a `postgres:` or `postgresql:` URI. |
| `INVALID_NEON_HOSTNAME` | The host must be a valid DNS hostname under `neon.tech`. |
| `INVALID_APPROVED_ENDPOINT` | `-ExpectedEndpoint` is missing or malformed. Supply only the verified Neon compute hostname. |
| `UNEXPECTED_NEON_ENDPOINT` | The Render URI hostname differs from the production hostname supplied in `-ExpectedEndpoint`. Verify both the compute and the direct or pooled mode in Neon Console. |
| `UNSUPPORTED_POOLED_ENDPOINT` | The pooled connection could not establish or retain the required read-only session and transaction on one backend. A retry with a direct connection requires a URI and an independently verified direct hostname for the same production compute. |
| `UNEXPECTED_DATABASE_NAME` | The URI or the server identifies a database other than `neondb`, or the URI database component is missing or malformed. |
| `UNEXPECTED_PORT` | Use port 5432 or omit it. |
| `UNSUPPORTED_CONNECTION_PARAMETERS` | The query parameters contain an unknown option, a duplicate, a weaker TLS mode, or disabled channel binding. Supported values are `sslmode=require`, `sslmode=verify-ca`, `sslmode=verify-full`, `channel_binding=prefer` and `channel_binding=require`. The runner verifies the TLS certificate and hostname in all cases. |
| `INVALID_TARGET_CREDENTIALS`, `UNSUPPORTED_URL_FRAGMENT`, `INPUT_INVALID` | The role/password components are missing or malformed, a URL fragment was included, or the pasted value could not be read as a connection URI. |
| `CHANNEL_BINDING_UNVERIFIED` | The URI requested required channel binding and the server did not offer it. Keep the requirement when obtaining a compatible Neon URI. |

The runner connects to the pinned direct or `-pooler` hostname and enforces channel binding when the URI requires it. It checks the same backend, read-only settings and isolation again before rollback. Query-specific settings use `SET LOCAL`. [Neon transaction pooling and session settings](https://neon.com/docs/connect/connection-pooling)

The issue report includes each unresolved home's source region, district and locality verbatim, joined to the original JSON by ObjectId, plus safe candidate details. The lookup operates on the parsed postal drafts.

## Resolver and disposable PostgreSQL evidence

The resolver uses deterministic NFC, whitespace, case and `е/ё` normalization. It matches each region, district and locality in its verified parent scope. Type names, distinguishing numbers and parenthetical qualifiers are retained. If a normalized name is missing from its expected scope, a batched reference-name read distinguishes a missing name from a candidate under the wrong parent. Ambiguous and restricted matches produce separate issues. Checks that depend on an unresolved parent are marked skipped.

The existing postal formatter consumes the loaded references, so it issues no per-address queries. Country, region, district, locality and the effective address-column limit take five reads for a fully resolved batch. Missing in-scope names can add one slim diagnostic read per level, for a maximum of eight. The resolver checks the live column width and measures Unicode characters as PostgreSQL does. Overflow is reported without truncation.

| Synthetic integration case | Evaluated | Resolved | Unresolved | Resolver queries | Maximum formatted length |
| --- | ---: | ---: | ---: | ---: | ---: |
| 533 drafts across two geographic branches, with unrelated partner issues | 533 | 533 | 0 | 5 | 71 |
| Wrong parent, restricted and missing locality, and formatted-address overflow | 5 | 1 | 4 | 6 | 287, against a 255-character limit |

The integration harness verified the disposable PostgreSQL database `test_phase9a2_0287349d73` at `127.0.0.1:62855` using the reported database, address, port and temporary data directory. The tests asserted read-only transaction mode and identical before/after counts for reference, home, partner, contact, coordination, audit and receipt tables. Only synthetic fixture setup wrote to the disposable cluster. The production reference tables were untouched.

## Files and verification

- Added the [resolver](../server/import/resolve-home-geography.js), [unit tests](../server/tests/unit/resolve-home-geography.unit.test.js), [isolated integration tests](../server/tests/int/home-geography.int.test.js), and this report.
- Updated the [postal formatter](../server/controllers/ctrl-create-owner-contacts-address.js), [toponym normalization export](../server/controllers/correct-toponym-name.js), [Git ignore rules](../.gitignore), and [Phase 9C specification](phase9c-homes-partners-import-plan.md).
- Added the [dedicated read-only connection](../server/import/run-home-geography-diagnostics.js) and [input and error sanitization tests](../server/tests/unit/home-geography-connection.unit.test.js). The versioned partner input, PowerShell launcher, CLI runner and synthetic TLS harness are in the Git-ignored private import directory.
- Shared TypeScript compilation passed in Phase 9C.3. The full server unit suite now passes 658 tests across 53 suites, including resolver, endpoint pinning, granular connection-input and pooled-session regressions. The Phase 9C.3 disposable Homes, Toponyms and geographic integration suites passed all 30 tests.
- A separate disposable PostgreSQL TLS test verified the same PowerShell handoff and dedicated connection path with synthetic credentials. It resolved one synthetic address, rejected a wrong password, an untrusted certificate and a mismatched hostname, and verified connection cleanup after country validation failed. The test confirmed read-only transaction settings and unchanged fixture row counts.
- The disposable TLS harness also verified that the PowerShell launcher passes the hostname separately from stdin and exercised the pooled-endpoint policy against its fixture. The actual PowerShell launcher and private runner reported the expected sanitized code for nine synthetic input failures, including a different Neon compute and an unapproved pooled hostname.

## Phase 9C.3a geographic source reconciliation

The [local baseline report](../private-imports/homes-geography-neon-diagnostics.json) accounts for 107 district-level failures across 88 source region-and-district groups in 45 regions, plus seven locality-level failures. The reconciliation runner binds all 114 entries to legacy Home ObjectIds using the same checksummed source snapshot.

- For missing districts, it reads exact destination district names in the expected region and checks candidate localities through `districtId`. The comparison covers word order, common administrative designations and abbreviations. Repeated originals are grouped by source region and district.
- For БЕЛОЯРСКИЙ, НИЖНЕВАРТОВСК and МОСКВА_ПАРКОВАЯ, it also checks the report-listed district candidates outside the source region and reads their current canonical region and locality values. Proposed region changes require manual review.
- For ДВИНСКОЙ, ЗАОЗЕРЬЕ, МЕЗЕНЬ, ШЕБЕКИНО, БОРИСОГЛЕБСК, СВЕТЛОГОРСК and СТАРЫЙ_ОСКОЛ, locality checks stay within the resolved district. The runner compares locality types, numbering, qualifiers and close spelling. It records whether a plausible reference exists within scope and leaves uncertain matches for review.

Run the reconciliation from the project root using the endpoint recorded by the successful validation.

```powershell
$endpoint = (Get-Content -Raw -LiteralPath '.\private-imports\homes-geography-neon-diagnostics.json' | ConvertFrom-Json).connection.endpoint
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File '.\private-imports\Start-HomesGeography.ps1' -Reconcile -ExpectedEndpoint $endpoint
```

Paste the Render production `DATABASE_URL` at the masked prompt. After the read-only transaction rolls back, the runner writes `private-imports/homes-geography-corrections-proposed.json` and `private-imports/homes-geography-corrections-proposed.md`. The JSON contains the original values, exact candidate names and IDs, locality evidence, candidate counts, and review status per home.

All 666 server unit tests passed across 54 suites. The disposable PostgreSQL TLS harness verified real reconciliation reads, artifact generation, and unchanged fixture counts. A synthetic run through the PowerShell launcher and private runner verified that reconciliation rejects a hostname different from the successful baseline before connecting.

### Owner review and remaining references

The completed reconciliation produced 104 corrections for owner review. Of these, 89 have verified hierarchies and 15 were flagged for manual review. Ten homes have no proposed correction. Four of the ten share two apparent reference data defects.

| District ID | Region ID | Locality ID | Current district name | Proposed district name |
| ---: | ---: | ---: | --- | --- |
| 90 | 28 | 2082 | а Благовещенск городской округ город | Благовещенск городской округ город |
| 1773 | 25 | 95848 | а Спасск-Дальний городской округ город | Спасск-Дальний городской округ город |

The district import preprocessor calls `correctDistrictName`. Its `городской округ город` pattern also matches the beginning of `городской округ города`. Removing the match leaves the final `а` from `города`. Running the two original source labels through the current function reproduces both malformed names exactly and yields `г.о. города …` as the generated `shortName`. This establishes a plausible origin for the rows. The stored `shortPostName` is derived separately from the import postal name and type, so it requires a database read. The separate [draft reference corrections](../private-imports/homes-geography-district-reference-corrections-proposed.json) are pending owner review.

The [six source postal records](../private-imports/homes-geography-remaining-postal-addresses.json) contain the verbatim structured fields, original `address` and `officialAddress`.

| Home | Last verified reference scope | Proposed investigation or postal review |
| --- | --- | --- |
| ДВИНСКОЙ | Архангельская область (29), Верхнетоемский район (137) | Look for the settlement within the district inventory. The municipal report identifies Двинской as the center of Двинское. [Municipal report](https://xn--80adjqpehot2a5ia.xn--p1ai/tinybrowser/files/obrazovanie/publich_doklad/2023/pd-23-1.pdf#page=3) |
| ЗАОЗЕРЬЕ | Архангельская область (29), Мезенский район (141) | Check the exact village in this district. The municipal cadastral notice lists Заозерье in Мезенский округ. [Municipal cadastral notice](https://mezen.ru/tinybrowser/files/2025/kumi/izveschenie-o-nachale-vypolneniya-kkr_mo.pdf#page=9) |
| МЕЗЕНЬ | Архангельская область (29), Мезенский район (141) | Check city type and coverage. Rosstat lists Мезень as the administrative center of Мезенский муниципальный округ. [Rosstat municipality list](https://29.rosstat.gov.ru/list_of_municipalities) |
| МЕХЗАВОД | Самарская область (63), candidate Самара городской округ (1908) | If the audit verifies a unique eligible Самара city reference, review `пос. Мехзавод, вн. р-н Красноглинский, кв-л 15, д. 20В` as the address part. The district administration publishes addresses in Мехзавод under Самара. [Красноглинский district administration](https://admkrgl.ru/tosy_rajona/) |
| БОРИСОГЛЕБСК | Воронежская область (36), Борисоглебский городской округ (389) | If the audit verifies a unique eligible Борисоглебск city reference, review `пос. Водострой, д. 10` as the address part. The federal labor inspectorate lists both Borisoglebsk and Vodostroy in the institution address. [Labor inspectorate schedule](https://git36.rostrud.gov.ru/upload/iblock/4f7/prilozhenie_prilozhenie_grafik_profilakticheskikh_vizitov_na_2025_god.xlsx_1_k_prikaz_ot_dlya_4002229v1_.pdf#page=104) |
| СВЕТЛОГОРСК | Калининградская область (39), Светлогорский городской округ (614) | If the audit verifies a unique eligible Светлогорск city reference, review `пос. Отрадное, ул. Фрунзе, д. 6` as the address part. The institution publishes both Светлогорск and Отрадное in its address. [Institution website](https://www.mechta-39.ru/) |

The follow-up reuses the recorded production endpoint and writes `private-imports/homes-geography-reference-investigation.json` after rollback. It scans the district table for similar leading fragments and abbreviated labels, records all four stored name fields, and checks whether a suggested name already exists in the same region. The locality queries preserve the checked parent scopes. A proposed city address includes the full rendering from the existing postal formatter and its measured length for manual review.

```powershell
$endpoint = (Get-Content -Raw -LiteralPath '.\private-imports\homes-geography-neon-diagnostics.json' | ConvertFrom-Json).connection.endpoint
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File '.\private-imports\Start-HomesGeography.ps1' -Investigate -ExpectedEndpoint $endpoint
```

### Explicit approval for a corrected source copy

The [final remediation and approval procedure](phase9c3a-final-geographic-remediation.md) supersedes the v1 instructions below. The v1 file remains as the record of the initial 104 proposals.

The [pending field-level approval file](../private-imports/homes-geography-source-approval.v1.json) lists 110 proposed edits for 104 homes, comprising 99 district, eight locality and three region edits. The owner can approve the listed changes by setting `approvalStatus` to `approved`. To approve a subset, remove the other entries or individual changes before setting that status. Each retained edit must match the checksummed reconciliation proposal and the original source value.

Once approval is recorded, `node .\private-imports\prepare-homes-geography-source.mjs --apply` writes a new source copy, a field-level change report with the new SHA-256, and a rebound copy of the partner resolution input under `private-imports/homes-geography-approved-output/`. The utility validates the original source and approval checksums, verifies all other fields and the original record order, and rechecks the eight partner groups covering 17 home/slot pairs and seven surname classifications before rebinding their checksum. The separate reference defects and six postal investigations are outside the 104-entry approval file.
