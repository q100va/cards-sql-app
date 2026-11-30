# Phase 9A.2 — Credential state and password contracts

## Scope and files

This phase adds storage and validation for the credential state described in the [Phase 9A.1 audit](phase9a1-password-management-audit.md). Existing sessions and authorization retain their current behavior. Password changes, resets, mandatory-change enforcement and import are later phases.

| Area | Files |
| --- | --- |
| Credential persistence | `server/models/user.js`, `server/app.js`, `server/migrations/009a2-user-credential-state.sql`, `server/migrations/sync-users.mjs` |
| Public user DTOs | `server/controllers/ctrl-transform-owner.js` |
| Password contracts and localization | `shared/schemas/auth.schema.ts`, `shared/schemas/user.schema.ts`, corresponding shared runtime artifacts and declarations, `public/i18n/en.json`, `public/i18n/ru.json` |
| Regression checks | `server/tests/unit/password-contracts.unit.test.js`, `server/tests/bootstrap/deployment.mjs`, `server/tests/int/helpers/testEnv.js` |
| Guarded test reset compatibility | `server/scripts/reset-test-db.mjs`, `cypress/safety/reset-fixtures.test.mjs` |

## Schema and migration

The User model has a non-null boolean `mustChangePassword` defaulting to false and a non-null integer `credentialVersion` defaulting to zero. The model validates a nonnegative integer and PostgreSQL checks that each version is at least zero. The versioned SQL migration is the shared definition for the database check. Existing rows get column defaults through PostgreSQL DDL. The migration does not rewrite credentials or change user IDs, roles, contact information, restriction state, permissions, or relationships.

The repository uses ordered Sequelize model synchronization with `force:false` and `alter:false`. There was no versioned migration runner. The SQL file runs with PostgreSQL's existing client tooling and requires the expected ordinary users table and identity/password columns on the application search path. It checks column type, nullability, defaults, generated/identity status and the named, validated check. Missing columns are installed while an exclusive lock is held. An incompatible existing definition aborts the transaction, including preceding DDL. Lock acquisition is bounded at five seconds and statements at 30 seconds. The repeat checks preserve existing credential state.

For a fresh schema, startup creates the Users table within a transaction and then runs the same SQL to install and verify the check. A bounded advisory lock serializes cooperating startup instances for that step. For an existing Users table, startup executes the SQL in verification-only mode under an access-share lock before running normal nondestructive User synchronization. A stale or incompatible schema stops startup. Existing installations must apply the migration before starting this release.

## Existing database deployment procedure

1. Take a verified backup. Choose a low-traffic window or pause writers so the short exclusive schema lock can be acquired. Use the normal deployment secret mechanism to supply PostgreSQL credentials to `psql`. Use the database owner or authorized migration login. Run from the root of the reviewed release.
2. Verify that your configured PostgreSQL connection targets the intended host and database and has the application's search path. Supply `PGHOST`, `PGPORT`, `PGDATABASE`, `PGUSER` and the required TLS settings, or configure the equivalent `PGSERVICE`. Supply credentials through the deployment secret mechanism.

   ```sh
   psql -X --set=ON_ERROR_STOP=1 --command="SELECT current_database(), current_user, inet_server_addr(), inet_server_port(), current_schema(), to_regclass('users');"
   ```

3. Apply the versioned migration before deploying and starting this backend:

   ```sh
   psql -X --set=ON_ERROR_STOP=1 --single-transaction --file=server/migrations/009a2-user-credential-state.sql
   ```

   An error returns a nonzero exit status and rolls back the transaction. For a lock timeout, allow the blocking work to finish or use the scheduled quiet window, verify the target again and retry. For schema drift, compare the diagnosed definition with the intended schema and resolve it through an approved migration. The script does not coerce incompatible columns. The same command can verify a successful application by repeating it.
4. Start this backend and verify startup, sign-in, the Users list/detail and administrator access. On a completely empty database, start the backend first so it can create the schema, then proceed with the existing [administrator bootstrap procedure](phase8h1-initial-deployment-admin-bootstrap.md).

For an application rollback, stop the new backend, redeploy the previous application and leave the additive columns and CHECK in place. The previous insert shape can omit the columns and receive the defaults. Removing the columns would lose future credential state. Once enforcement and mandatory issuance exist in a later release, rollback needs a compatible enforcement path or a coordinated access freeze. The commands above do not perform remote work as part of this phase.

## Password contracts and DTOs

Regular creation and change use the existing single new-password schema. It trims first and then requires 8–256 characters, an ASCII letter and a digit. The new maximum has RU and EN validation messages. The existing minimum and composition messages remain. Sign-in and the current-password field share an exact-string 1–256 validator. The change route still permits omission for the existing administrator path and performs its existing current-password check for self-change. Exact bootstrap entry, its 12–256 boundary, Argon2id, and pepper handling retain their existing behavior.

Create, general update including its nested main fields, and the existing password-change schemas already use strict allowlists. The tests verify both new fields are rejected there. Ordinary Users list, detail and update responses share the user serializer, which explicitly removes the credential state fields. Their response schemas remain strict. Existing password exclusions and all auth response shapes remain intact.

## Verification

The full and focused integration runner provisions its own disposable PostgreSQL cluster and verifies host, port, database and owned data directory before writes. It supplies a private synthetic integration environment file to the existing Jest setup. The default setup still uses its existing test environment file. It enforces loopback and a dedicated test database name. The migration rehearsal uses a separate owned loopback cluster.

The guarded Cypress test reset now uses ordinary synchronization after its existing authorized schema recreation and installs the same migration before seeding. The reset workflow was exercised through its isolated fixtures.

| Check | Result |
| --- | --- |
| Backend unit and focused password | 415/415 full unit and 23/23 focused. The baseline grew by 15 contract and model cases. |
| Backend integration | 217/217 across 19 suites on the identity-verified disposable loopback database. The separate Users API rerun passed 16/16. |
| Frontend | 726/726 in headless Chrome. |
| Hidden bootstrap input | 12/12. |
| Bootstrap and PostgreSQL 16 migration rehearsal | Fresh startup created 41 tables. Bootstrapping and in-place repair passed. After removing only the new columns from the synthetic schema, the new backend refused startup and left the legacy table untouched. A conflicting column definition rolled back preceding DDL. A held table lock produced a bounded failure and no change. |
| Preservation and repeat | Applying the actual operator SQL gave existing rows false/zero defaults and preserved the original user, hash, role, grants, contacts and search data. An insert using the previous writer's column set received both defaults. Repeat application preserved the snapshot. Negative raw SQL updates failed on fresh and migrated schemas. The administrator signed in after migration with all 95 grants, and the Users views passed their existing validators. |
| Cypress safety | 207/207. |
| App and shared TypeScript | Both passed. |
| Production build | Passed with a 4.99 MB initial bundle under the unchanged 5 MB error budget. Angular retains its existing warning at 2 MB. |
| Whitespace | `git diff --check` passed. New files also passed individual whitespace checks. |

Run the bootstrap and migration rehearsal from the repository root on Windows:

```powershell
node --test server/tests/bootstrap/password.test.mjs
node server/tests/bootstrap/deployment.mjs 'C:\Program Files\PostgreSQL\16\bin'
node server/tests/bootstrap/deployment.mjs 'C:\Program Files\PostgreSQL\16\bin' --integration
```

All database verification used synthetic data. The baseline application release was not deployed as part of rollback verification. Compatibility was exercised with the previous column set and the current backend startup prerequisite.

## Phase 9A.1 findings and Phase 9A.3 prerequisites

- **F1 remains open.** The new version is stored only. Current bearer middleware still accepts previously issued access JWTs until expiration and uses the role in the token.
- **F2 remains open.** Existing password writes, login issuance and refresh rotation still lack the shared credential locking/version protocol.
- **F3 is addressed.** New-password length matches the sign-in maximum and the current password is exact.
- **F4–F7 remain open.** Self-service authorization and UI, password equality checks, credential-specific throttling and telemetry, temporary issuance/enforcement and session/tab lifecycle belong to later phases.
- **F8 migration prerequisite is addressed.** Repeat the production bundle check when adding the future UI.

Phase 9A.3 should verify the migration is installed before developing or enabling version-aware token handling. Decide the legacy JWT transition, force-relogin behavior, and transaction lock order across user and refresh rows. Specify safe errors, actor and target audit metadata, and rate-limit keys before introducing the independent self-change endpoint. Existing hash, reset grants, role semantics and the bootstrap admin's normal access are compatibility fixtures.

The current password and frontend architecture decisions are confirmed. Open product decisions still include temporary credential lifetime and one-time delivery, peer/last-administrator recovery, timed-lock behavior after reset, multi-tab notification and whether to add standalone logout-all. No such decisions are required to install these columns.
