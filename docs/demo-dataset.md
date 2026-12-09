# CARDS portfolio demo dataset

The seed prepares synthetic English-language business data for the isolated `cards-demo` deployment. The demo is available at `https://cards-demo-czt9.onrender.com` and uses `https://cards-demo-api.onrender.com`. The database target is the `neondb` database on the specific direct endpoint the product owner verifies in the Neon console. Review the role matrix below before deployment.

## Dataset and workflows

| Entity | New records |
| --- | ---: |
| Ordinary roles | 5 |
| Staff users | 4 |
| Country | 1 if Russia is absent, otherwise 0 |
| Regions, districts, localities | 6, 12, 18 |
| Homes | 12 |
| Residents | 150 |
| Volunteers | 35 |
| Partners | 10 |
| Home coordinations and home update dates | 18, 48 |
| Occasions | 17 |
| Orders and order recipient assignments | 60, 135 |
| Recipient snapshots | Derived from birthday month and business eligibility |

The existing Administrator brings the initial total to five users. The separately provisioned DemoReviewer brings it to six. The seed creates the five ordinary roles and their normalized permission rows first, then the geographic hierarchy and four staff accounts. Partners precede homes and home coordinations. Resident and volunteer records precede occasions, birthday recipient snapshots and orders. The final report includes committed counts for addresses, contacts, search rows, snapshots, volunteer relationships and history. Credential tables and the Administrator's original records are preserved.

| Supporting data | New rows |
| --- | ---: |
| User contacts, addresses and searches | 16, 4, 4 |
| Home contacts, addresses and searches | 24, 13, 17 |
| Former home names | 3 |
| Resident searches | 150 |
| Partner contacts, addresses and searches | 30, 10, 12 |
| Volunteer contacts, addresses and searches | 70, 35, 35 |
| Volunteer subscriptions, cooperations and institutes | 12, 7, 9 |

A December fixture has 148 birthday recipient snapshots. The seed reports the actual committed snapshot count because the rolling month selection repeats different birthday months at other times of year.

The dataset includes active, restricted and closed homes, and residents with different ages, interests, restrictions and exit dates. Three homes have former names and one has a former address in the same locality. Home updates have one latest entry per facility. Volunteers include individuals and institutional contacts with subscriptions and cooperation assignments. The seed uses the existing birthday recipient generator and order allocator for fifteen birthday months spanning historical, current and upcoming activity. Two New Year occasions remain available as calendar examples because the current recipient generator supports birthdays only. Orders represent pending, accepted, returned and overdue states. Closed occasions retain their history. Reports can show distributions by occasion and period, school orders and current recipient statistics.

The seed reuses the shared Zod drafts, permission synchronization and normalization, the production temporary-password generator and Argon2id helper, `persistNewUser`, owner contact and address persistence, search builders, and volunteer search refresh. It sends explicit region and facility filters to the allocator and limits each order to one recipient per home. The seed translates generated display suffixes for Latin-script resident names. Age values avoid the current generator's Russian-only milestone notes. Existing bilingual search-index tokens are retained for ordinary search behavior.

All personal and organization records, street addresses, contacts and notes are synthetic. Localities use actual Russian geography and English names or transliteration. Area postcodes are geographic data. The street and facility combinations are fictional. Reserved example domains and the nonworking NANPA range `+1 202 555 0100–0199` supply contacts. Telegram IDs are synthetic, noncanonical zero-padded fixture strings. The seed sends no communications. [NANPA 555 line numbers](https://nanpa.com/numbering/555-line-numbers)

Geographic references include the [Moscow Region municipality directory](https://mosreg.ru/pravitelstvo/podvedomstvennye-organizacii/organy-mestnogo-samoupravleniya), [Tver municipality register](https://69.rosstat.gov.ru/list_of_municipalities), [Yaroslavl district legislation](https://www.duma.yar.ru/activity/laws/z_24_069), [Vladimir municipality register](https://33.rosstat.gov.ru/list_of_municipalities), [Pronsk district composition](https://www.adminpronsk.ryazan.gov.ru/department/about/), and [Novgorod region planning data](https://leskom.nov.ru/images/uploads/lesnoy/Lesplan.pdf#page=4).

## Approval and backup

1. Have the product owner approve the permission matrix below. In the Neon console, select the project named `cards-demo`, the branch used by the demo backend, and `neondb`. Independently record the **direct** compute hostname from that project and compare it with the demo backend configuration. Apply the same verification when provisioning the marker, backing up, and running the seed. [Neon connection guidance](https://neon.com/faqs)
2. Take and verify a fresh, access-restricted backup of the isolated demo database before any writes, including marker setup. For a logical backup, use `pg_dump` against the independently verified direct host and database with `-Fc`, `-W` and `PGSSLMODE=verify-full`. Use `pg_restore --list` to check the archive and store it securely because it contains the existing Administrator's credential hash and records. The seed has no reset or automated cleanup operation.
3. In a fresh interactive PowerShell session from the repository root, prepare the explicit target and an independent database marker. Keep this shell open for the dry-run and apply commands.

```powershell
$demoHost = (Read-Host 'Direct hostname verified in the cards-demo project').Trim().ToLowerInvariant()
$env:CARDS_DEMO_APPROVED_TARGET = "${demoHost}:5432/neondb"
$demoMarkerBytes = New-Object byte[] 16
$demoRandom = [Security.Cryptography.RandomNumberGenerator]::Create()
try { $demoRandom.GetBytes($demoMarkerBytes) } finally { $demoRandom.Dispose() }
$env:CARDS_DEMO_DATABASE_MARKER = [BitConverter]::ToString($demoMarkerBytes).Replace('-', '').ToLowerInvariant()
"COMMENT ON DATABASE neondb IS 'cards-demo:$env:CARDS_DEMO_DATABASE_MARKER';" | Set-Clipboard
```

Check the existing database comment in the console before setting the marker. If there is unrelated metadata, stop and have the owner decide how to retain it. As the database owner, paste and run the clipboard SQL in the **verified demo** SQL Editor. Clear the clipboard afterwards. This sets a database identity comment, with no table or data migration.

## Dry-run and apply

Use the demo project's direct PostgreSQL connection URL. The CLI requires certificate verification for Neon, an exact host, port and database match, and the independent database marker. Supply credentials from the operator's secret manager in the temporary process environment. The script reads the shell configuration and redirects dotenv to the operating system null device.

```powershell
$env:NODE_ENV = 'production'
$demoDirectUrl = [Net.NetworkCredential]::new('', (Read-Host 'Demo direct DATABASE_URL' -AsSecureString)).Password
$env:DATABASE_URL = $demoDirectUrl -replace '([?&]sslmode=)require(?=&|$)', '$1verify-full'
Remove-Variable demoDirectUrl
npm run seed:demo -- --dry-run
```

If the copied URL lacks an SSL option, include `sslmode=verify-full` when supplying it. Leave `channel_binding=require` enabled if present. Retype the endpoint shown by the command. The dry-run queries inside a read-only transaction and reports the plan only after verifying the endpoint, marker and Administrator-only baseline.

When the product owner has approved the matrix, the dry-run has passed and the backup has been verified, pause the demo backend, scheduled jobs and other database writers. Run the following in the same session.

```powershell
$env:PASSWORD_PEPPER = [Net.NetworkCredential]::new('', (Read-Host 'PASSWORD_PEPPER from the demo backend' -AsSecureString)).Password
npm run seed:demo -- --apply
```

Retype the verified endpoint and enter `SEED DEMO DATA` when prompted. Use only the pepper configured for the demo backend. The script rechecks identity and the baseline inside the write transaction, fences the application tables, and commits the dataset together. Rolling back leaves business rows, the Administrator and sessions intact. Generated identity sequences may have gaps after a rollback. If the outcome is uncertain, inspect the database and printed target before retrying. A target with seeded or otherwise unexpected business records is refused before inserts, with no deletion or overwrite.

After the command exits, clear the shell credentials and resume the demo backend.

```powershell
'DATABASE_URL', 'PASSWORD_PEPPER', 'CARDS_DEMO_DATABASE_MARKER', 'CARDS_DEMO_APPROVED_TARGET', 'NODE_ENV' |
  ForEach-Object { Remove-Item -LiteralPath "Env:$_" -ErrorAction SilentlyContinue }
```

## Provision the reviewer separately

1. Sign in to the demo as the existing Administrator. In Users, create `demo-reviewer` with the DemoReviewer role, a fictional name, a reserved email such as `reviewer@cards-demo.example.org`, and an operator-generated strong password kept private for setup. Use unused fictional numbers such as `+12025550195` and `+12025550196` for required phones and `#0000001` as the test-only Telegram field. Confirm the assigned role before issuing a credential.
2. Use **Reset Password** on the new ordinary user to obtain the existing one-time temporary credential. Deliver it via an approved secure channel. Require the reviewer to complete mandatory password replacement and sign in again. The four staff records have distinct roles and unusable undisclosed initial credentials. An authorized operator can use the same reset workflow for an intended staff participant.
3. In a separate session, confirm the reviewer can browse homes, seniors, volunteers, partners, geography, occasions, recipient lists, orders, reports and statistics. Check the current birthday period and a historical period, including a general or school report. Confirm that Roles, Audit and Data Import are unavailable. The reviewer retains ordinary self-service password replacement. Product data can be viewed through the permitted read APIs only.
4. As Administrator, compare the seed counts with the report and confirm the existing account, grants and contacts. Check Russia ID 143, latest home updates and the recipient totals against assigned orders. The application serves synthetic data only after this verification.

## Existing workflow limits

The permit-by-operation backend rules stay in force. The Occasions page now uses the API's existing read grant, while creation, lifecycle changes and recipient mutations continue to require their own grants. The current order allocator can reject requests that omit explicit region and facility filters. For a live order-creation walkthrough, select both filters. The demo seed uses this supported filtered path. The current application calendar also bounds how far the rolling seed can create campaigns.

The volunteer read grants also authorize the existing user-choice lookup for volunteer records. That lookup can include the existing Administrator's display name and username. Confirm those values are suitable for reviewer visibility. The Roles administration page, audit log and ordinary Users operations retain their own permission checks.

## Local verification

The seed integration suite passed all three cases against an identity-verified disposable PostgreSQL cluster, including the real Administrator bootstrap, read-only dry-run, rollback, repeat refusal, and reviewer provisioning and API access. The five existing roles, occasions, recipients, orders and reports suites passed 72 cases in a separate disposable cluster. The focused backend unit and Angular suites each passed 32 tests. The published matrix matches all 96 managed operation codes.

On Windows with PostgreSQL 16 installed in the default location, rerun the seed suite through the disposable fixture harness:

```powershell
node server/tests/bootstrap/deployment.mjs 'C:/Program Files/PostgreSQL/16/bin' --integration-focused --runTestsByPath server/tests/int/demo-dataset.int.test.js
```

## Complete proposed permission matrix

The columns show enabled grants after FULL/LIMITED normalization. A dash means the operation is denied. Administrator grants are preserved exactly as stored. Each ordinary role receives all managed permission rows and loses every Administrator-only grant. DemoReviewer has no business mutation grants. `ALL_OPS_REPORTS` appears when every report grant is enabled because the existing Reports group contains only read operations.

| Operation | Coordinator | Manager | Distributor | Dobroru | DemoReviewer |
| --- | --- | --- | --- | --- | --- |
| `ALL_OPS_TOPONYMS` | — | — | — | — | — |
| `ADD_NEW_TOPONYM` | — | — | — | — | — |
| `VIEW_TOPONYM` | Yes | Yes | — | — | Yes |
| `EDIT_TOPONYM` | — | — | — | — | — |
| `DELETE_TOPONYM` | — | — | — | — | — |
| `BLOCK_TOPONYM` | — | — | — | — | — |
| `DOWNLOAD_TEMPLATE_FOR_TOPONYM` | — | — | — | — | — |
| `UPLOAD_LIST_OF_TOPONYMS` | — | — | — | — | — |
| `VIEW_LIMITED_TOPONYMS_LIST` | Yes | Yes | Yes | Yes | Yes |
| `VIEW_FULL_TOPONYMS_LIST` | Yes | Yes | — | — | Yes |
| `ALL_OPS_USERS` | — | — | — | — | — |
| `ADD_NEW_USER` | — | — | — | — | — |
| `VIEW_USER` | — | — | — | — | — |
| `EDIT_USER` | — | — | — | — | — |
| `CHANGE_USER_PASSWORD` | — | — | — | — | — |
| `DELETE_USER` | — | — | — | — | — |
| `BLOCK_USER` | — | — | — | — | — |
| `UNBLOCK_USER` | — | — | — | — | — |
| `VIEW_LIMITED_USERS_LIST` | — | — | — | — | — |
| `VIEW_FULL_USERS_LIST` | — | — | — | — | — |
| `ALL_OPS_ROLES` | — | — | — | — | — |
| `ADD_NEW_ROLE` | — | — | — | — | — |
| `EDIT_ROLE` | — | — | — | — | — |
| `DELETE_ROLE` | — | — | — | — | — |
| `VIEW_AUDIT_LOG` | — | — | — | — | — |
| `VIEW_LIMITED_ROLES_LIST` | — | — | — | — | — |
| `VIEW_FULL_ROLES_LIST` | — | — | — | — | — |
| `ALL_OPS_HOMES` | — | — | — | — | — |
| `ADD_NEW_HOME` | Yes | — | — | — | — |
| `VIEW_HOME` | Yes | Yes | Yes | — | Yes |
| `EDIT_HOME` | Yes | — | — | — | — |
| `DELETE_HOME` | — | — | — | — | — |
| `BLOCK_HOME` | — | — | — | — | — |
| `UNBLOCK_HOME` | — | — | — | — | — |
| `DOWNLOAD_HOMES_TABLE` | — | — | — | — | — |
| `VIEW_LIMITED_HOMES_LIST` | Yes | Yes | Yes | — | Yes |
| `VIEW_FULL_HOMES_LIST` | Yes | Yes | Yes | — | Yes |
| `ALL_OPS_PARTNERS` | — | — | — | — | — |
| `ADD_NEW_PARTNER` | Yes | — | — | — | — |
| `VIEW_PARTNER` | Yes | Yes | — | — | Yes |
| `EDIT_PARTNER` | Yes | — | — | — | — |
| `DELETE_PARTNER` | — | — | — | — | — |
| `BLOCK_PARTNER` | — | — | — | — | — |
| `UNBLOCK_PARTNER` | — | — | — | — | — |
| `VIEW_LIMITED_PARTNERS_LIST` | Yes | Yes | — | — | Yes |
| `VIEW_FULL_PARTNERS_LIST` | Yes | Yes | — | — | Yes |
| `ALL_OPS_SENIORS` | — | — | — | — | — |
| `ADD_NEW_SENIOR` | Yes | — | — | — | — |
| `VIEW_SENIOR` | Yes | Yes | — | — | Yes |
| `EDIT_SENIOR` | Yes | — | — | — | — |
| `DELETE_SENIOR` | — | — | — | — | — |
| `BLOCK_SENIOR` | Yes | — | — | — | — |
| `UNBLOCK_SENIOR` | Yes | — | — | — | — |
| `DOWNLOAD_TEMPLATE_FOR_SENIOR` | — | — | — | — | — |
| `UPLOAD_LIST_OF_SENIORS` | — | — | — | — | — |
| `VIEW_LIMITED_SENIORS_LIST` | Yes | Yes | — | — | Yes |
| `VIEW_FULL_SENIORS_LIST` | Yes | Yes | — | — | Yes |
| `ALL_OPS_VOLUNTEERS` | — | — | — | — | — |
| `ADD_NEW_VOLUNTEER` | — | — | Yes | — | — |
| `VIEW_VOLUNTEER` | — | Yes | Yes | — | Yes |
| `EDIT_VOLUNTEER` | — | — | Yes | — | — |
| `DELETE_VOLUNTEER` | — | — | — | — | — |
| `BLOCK_VOLUNTEER` | — | — | — | — | — |
| `UNBLOCK_VOLUNTEER` | — | — | — | — | — |
| `UPLOAD_LIST_OF_VOLUNTEERS` | — | — | — | — | — |
| `VIEW_LIMITED_VOLUNTEERS_LIST` | — | Yes | Yes | Yes | Yes |
| `VIEW_FULL_VOLUNTEERS_LIST` | — | Yes | Yes | — | Yes |
| `ALL_OPS_ORDERS` | — | — | — | — | — |
| `ADD_NEW_ORDER` | — | Yes | Yes | Yes | — |
| `VIEW_ORDER` | — | Yes | Yes | Yes | Yes |
| `EDIT_ORDER` | — | Yes | Yes | — | — |
| `DELETE_ORDER` | — | — | — | — | — |
| `FULL_FILTER_NEW_ORDER` | — | Yes | Yes | — | — |
| `EDIT_ORDER_RECIPIENTS` | — | Yes | Yes | — | — |
| `VIEW_LIMITED_ORDERS_LIST` | — | Yes | Yes | Yes | Yes |
| `VIEW_FULL_ORDERS_LIST` | — | Yes | Yes | — | Yes |
| `ALL_OPS_OCCASIONS` | — | — | — | — | — |
| `ADD_NEW_OCCASION` | — | Yes | — | — | — |
| `DELETE_OCCASION` | — | — | — | — | — |
| `BLOCK_OCCASION` | — | Yes | — | — | — |
| `UNBLOCK_OCCASION` | — | Yes | — | — | — |
| `VIEW_LIMITED_OCCASIONS_LIST` | Yes | Yes | Yes | Yes | Yes |
| `VIEW_FULL_OCCASIONS_LIST` | Yes | Yes | Yes | — | Yes |
| `ALL_OPS_RECIPIENTS` | — | — | — | — | — |
| `ADD_NEW_RECIPIENT` | — | — | — | — | — |
| `DELETE_RECIPIENT` | — | — | — | — | — |
| `CREATE_RECIPIENTS_LIST` | — | Yes | — | — | — |
| `EDIT_RECIPIENTS_LIST` | — | Yes | — | — | — |
| `CLEAR_RECIPIENTS_LIST` | — | — | — | — | — |
| `VIEW_LIMITED_RECIPIENTS_LIST` | Yes | Yes | Yes | — | Yes |
| `VIEW_FULL_RECIPIENTS_LIST` | Yes | Yes | Yes | — | Yes |
| `ALL_OPS_REPORTS` | — | Yes | — | — | Yes |
| `VIEW_CURRENT_STATISTIC` | Yes | Yes | — | — | Yes |
| `VIEW_LIMITED_REPORTS` | — | Yes | — | — | Yes |
| `VIEW_FULL_REPORTS` | — | Yes | — | — | Yes |
| `IMPORT_USERS` | — | — | — | — | — |
