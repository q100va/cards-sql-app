# CARDS — Greeting Card Management

CARDS is a full-stack web application I independently designed and developed for **Starost v radost**, a nonprofit foundation in Moscow, Russia. It supports the **Grandchildren by Correspondence: Send a Greeting Card** program, which connects volunteers with nursing-home residents through birthday and holiday greetings.

## Live Demo

**[Open the CARDS live demo](https://cards-demo-czt9.onrender.com/)**

The demo uses an isolated PostgreSQL database seeded with fully synthetic data. A restricted, read-only reviewer account can browse permitted records and reports. Demo credentials are provided separately.

The demo backend runs on Render’s free tier. The first request after inactivity may take about a minute while the service starts. [Render free-tier documentation](https://render.com/docs/free#spinning-down-on-idle)

## Project Scope

I gathered requirements with foundation staff, made the architecture decisions, implemented the Angular frontend and Express backend, migrated the data model from MongoDB to PostgreSQL, and tested and deployed releases. The project translates the foundation’s coordination workflows into tools for tracking requests, confirmations, and residents who still need a greeting.

- **Records and search** — Manage nursing homes, residents, partners, volunteers, staff, and their contacts. Search, filter, sort, and paginate records.
- **Greeting-card coordination** — Track occasions, recipient lists, volunteer orders, and confirmations.
- **Reports and exports** — Review participation and coverage, generate operational reports, and export data through authorized workflows.
- **Staff interface** — English and Russian localization with layouts for desktop and smaller screens.
- **Operations** — Server-enforced permissions, audit logging, and correlated diagnostics.

### Demonstration Dataset

The seed integration test verified **12 nursing homes, 150 residents, 35 volunteers, 10 partners, 17 occasions, and 60 orders** on disposable PostgreSQL. It also verified **135 order-recipient assignments**, four synthetic staff users, and five ordinary roles. The December test fixture generated **148 birthday recipient snapshots**. That count varies with the months seeded. [Demo dataset and role matrix](docs/demo-dataset.md) · [Seed test assertions](server/tests/int/demo-dataset.int.test.js)

## Architecture

| Layer | Implementation |
| --- | --- |
| Frontend | Angular, TypeScript, RxJS, Angular Material, and PrimeNG |
| HTTP API | Node.js and Express with REST endpoints, structured errors, and server-side authorization |
| Shared contracts | Zod schemas for runtime validation and inferred TypeScript request and response types |
| Persistence | PostgreSQL through Sequelize, with relational constraints and transactions |
| Observability | Pino logs, request correlation, and application audit records |

The Angular HTTP services consume typed API contracts and validate responses for schema-backed endpoints. The Express API uses the compiled versions of the shared schemas to validate input before calling business logic. The OpenAPI generator uses those contracts plus explicit definitions for wire formats such as workbook downloads.

### MongoDB to PostgreSQL

I migrated the application from its earlier MongoDB data model to PostgreSQL, redesigning relationships and adapting queries for the relational schema. The current backend uses foreign keys, database uniqueness constraints, and transactions to protect workflows that span multiple records. The transactional Users Import handles legacy user JSON. Dependent legacy collections reference those users by username and need separate import workflows to resolve PostgreSQL foreign keys. [Migration handoff](docs/phase9b4-transactional-users-import.md#legacy-relationship-handoff)

## Security and Password Management

- **Passwords** — Argon2id hashes use a deployment-managed pepper. Users can change their own password. Authorized administrators can issue a temporary password for an eligible account, which must be replaced before normal access resumes.
- **Sessions** — The API issues short-lived access JWTs and rotates refresh credentials through an HttpOnly cookie. Password changes and resets increment the account’s credential version and revoke its refresh sessions. Tokens issued under the old version are rejected. Ordinary sign-out revokes the current refresh session, while its access token can remain valid until expiry.
- **Authorization** — The server checks live account state and effective permissions. Reserved user and role administration requires verified canonical Administrator identity and the relevant grant. Accounts with effective password-reset authority are protected from online reset. Authorized operators can recover privileged credentials through an interactive, audited offline procedure. [Administrator safeguards](docs/phase9b3c-administrator-only-security.md) · [Offline recovery](docs/phase9a8-privileged-account-recovery.md)
- **Privacy** — Credential-sensitive paths redact or omit sensitive values from diagnostics. Keep secrets in private environment configuration and use synthetic or appropriately anonymized data in public documentation, screenshots, and demos.

## Transactional Users Import

The Data Import Center supports legacy Users JSON during an approved migration window. It requires verified Administrator identity and the corresponding import and user-creation grants.

1. **Preview** checks the source, eligible roles, and database conflicts without writing records.
2. **Confirm** uses a short-lived signed confirmation bound to the exact upload bytes and the submitting account. The Administrator explicitly submits the commit.
3. **Commit** rechecks authorization and conflicts, then writes the users, related records, receipt, and import audit event in one PostgreSQL transaction. The actor-scoped idempotency key prevents duplicate imports.
4. **Recover** uses the original key to check the receipt, including after the migration window closes. If a receipt is missing, the outcome remains uncertain. Where the original file can be verified, the Administrator can reselect it, preview again, and explicitly resume. A committed receipt or replay never discloses temporary passwords a second time.

[Backend import workflow](docs/phase9b4-transactional-users-import.md) · [Data Import Center and acceptance results](docs/phase9b5-data-import-center.md)

## API Documentation

- [API documentation and local workflow](docs/api/README.md)
- [Generated OpenAPI 3.1 specification](docs/api/openapi.json)

With the local development setup below, set `OPENAPI_UI_ENABLED=true` alongside `NODE_ENV=development` and start the API on port `8080` using `npm run server`. Open [Swagger UI](http://localhost:8080/api-docs). The UI requires a direct loopback connection to the exact host `localhost:8080`. Its routes return 404 in production.

Run `npm run openapi:check` to check the generated specification against the route inventory and shared contracts. The API documentation also describes regeneration and the OpenAPI test command.

## Local Development

1. Use **Node.js 22.x**, npm, and a local PostgreSQL instance. Run `npm ci` from the repository root.
2. Create a private `.env` at the repository root with `NODE_ENV=development`, `DB_USERNAME`, `DB_PASSWORD`, and `DB_LINK`. Use a host, port, and database path such as `localhost:5432/cards_dev` for `DB_LINK`. The backend builds the connection URI. Supply local `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, and `PASSWORD_PEPPER` values.
3. Compile the shared contracts and start the backend. Start Angular in a separate terminal.

   ```bash
   npm run build:shared:once
   npm run server
   # In a separate terminal
   npm start
   ```

4. Open [the local Angular app](http://localhost:56379/). Angular development uses the API on port `8080`. A fresh database needs a first Administrator. Once the local API has initialized the schema, stop it and follow the [bootstrap runbook](docs/phase8h1-initial-deployment-admin-bootstrap.md) in a separate interactive terminal. The bootstrap CLI requires `NODE_ENV=production` and a `DATABASE_URL` for the same verified local database. Use the same `PASSWORD_PEPPER` as the local API, then restart the API in development mode.

## Testing

These results come from recorded runs at the milestones shown. Counts refer to separate runs and should be read independently.

| Scope | Recorded result |
| --- | --- |
| Historical full Angular suite | **758 passed** after the password-management UI fixes. [Phase 9A.9](docs/phase9a9-password-management-ui-polish.md) |
| Historical full backend suites | **525 unit tests passed** at [Phase 9B.4](docs/phase9b4-transactional-users-import.md) and **264 integration tests passed** at [Phase 9A.8](docs/phase9a8-password-management-final-verification.md). |
| Historical Cypress verification | **3 password-management stub scenarios** and **208 safety checks** passed. [Phase 9A.9](docs/phase9a9-password-management-ui-polish.md) |
| Focused Users Import recovery | **63 Angular tests** and **34 import integration tests** passed. [Phase 9B.6](docs/phase9b5-data-import-center.md#automated-verification) |
| Recent portfolio verification | **265 focused Angular tests passed**. The demo build passed with a **5,040,445-byte** initial bundle under the 5.5 MB error budget. The 2 MB warning threshold still applies. [Portfolio UI audit](docs/portfolio-ui-polish.md) |

The [Phase 7 closure review](docs/frontend-phase7j-closure-review.md) records the earlier 722-test frontend baseline and stub permission checks. The [Users Import acceptance record](docs/phase9b5-data-import-center.md#phase-9b6-manual-acceptance-results) lists separate manual checks by the product owner.

```bash
npm run build:shared:once
npm run test:unit
npm test -- --watch=false --browsers=ChromeHeadless
npm run e2e:stub:run
npm run test:e2e:safety
```

ChromeHeadless needs a local Chrome or Chromium installation. The stub Cypress runner starts its own frontend and uses intercepted API responses. For PostgreSQL integration tests, run `npm run test:int` from the repository root after compiling the shared contracts. The runner uses a private `server/.env.test` by default and loads its values with precedence over existing variables. Set `DB_LINK_TEST`, `DB_USERNAME`, `DB_PASSWORD`, and synthetic JWT and pepper secrets. The integration suite requires a dedicated loopback database with a name beginning `test_` and truncates its tables between cases. Live Cypress uses [separate guarded fixtures and authorization](docs/cypress-phase-c7c-live-orchestration.md).

## Deployment

The backend has been deployed on **Render** with **Neon PostgreSQL**. The project has also used **Vercel** frontend previews. The portfolio demo uses its own Angular build configuration, API, database, and deployment secrets.

| Build | Configuration |
| --- | --- |
| `npm run build` | Optimized production build using the production API configuration |
| `npm run build:demo` | Optimized demo build using `src/environments/environment.demo.ts` and the demo API |

Both builds emit the browser application to `dist/cards-sql-app/browser`. Publish the output from the intended build and configure the frontend host to serve Angular’s entry point for deep links.

### Backend environment

| Variable | Purpose |
| --- | --- |
| `NODE_ENV` | Set to `production` for deployed database, logging, and cookie behavior. |
| `DATABASE_URL` | Connection URI injected for the verified database target. |
| `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `PASSWORD_PEPPER` | Required deployment secrets. Retain continuity across releases. |
| `ALLOWED_ORIGINS` | Exact frontend origins for credentialed cross-origin API access, comma-separated. |
| `PORT` | HTTP listener port. Defaults to `8080`. |
| `REDIS_URL` | Configure when instances need shared rate limits. Otherwise the runtime uses process-local limits. |
| `LOG_LEVEL` | Optional production logging level. |
| `JWT_ACCESS_TTL_SEC`, `JWT_REFRESH_TTL_SEC` | Optional token lifetimes, in seconds. |
| `AUDIT_RETENTION_DAYS` | Optional audit retention period. Defaults to 180 days. Verify the effective policy before startup. |
| `PERMS_SYNC_ON_BOOT` | Defaults to enabled. Set to `false` when the release procedure manages permission synchronization separately. |

Production refresh cookies are HttpOnly, Secure, and SameSite=None, with the `/api/session` path. Keep each deployment’s secrets and operational data private.

### Startup and schema verification

The backend entry point is `node server/server.js`. Before listening, it authenticates to PostgreSQL, synchronizes model schema with `force: false` and `alter: false`, runs audit retention catch-up, and synchronizes role permissions unless disabled. Startup can create missing schema objects and indexes. Use reviewed migrations for existing-column conversions. Retention can delete old audit records at startup and on its schedule.

Verify database identity and rehearse restoring a backup on a disposable target before a release. Compare the schema before and after candidate startup. After deployment, check `/healthz`, sign in through the intended frontend, and exercise a representative authorized workflow.

### Protected templates

Backend releases include the following files in `server/protected-templates/`. The download route checks the permission for each file. The Angular build excludes spreadsheets.

- `template-countries.xlsx`
- `template-regions.xlsx`
- `template-districts.xlsx`
- `template-localities.xlsx`
- `template-seniors.xlsx`

## Current Limits and Roadmap

The recipient-list generator currently supports birthdays. Related-record shortcuts and recipient sending are unimplemented and hidden in the interface. Transactional import is available for Users and for Homes and Partners through Data Import. [Demo workflow limits](docs/demo-dataset.md#existing-workflow-limits) · [Table action audit](docs/portfolio-ui-polish.md#table-action-audit)

Every data import feature must ship a complete administrator-facing workflow in Data Import, from file selection and preview through explicit commit, results, receipt lookup and recovery. The UI must support EN/RU, live permission checks and private handling of source files and confirmations. Administrators must be able to complete the workflow without scripts or manual token handling.

Potential follow-up work includes imports for dependent legacy entities, volunteer email reminders, improvements to deployment automation, and continued accessibility and cross-browser testing.

Seniors Import must use the shared `seniorImportPhotoLinkSchema` so VK photo URLs retain their paths, queries, and fragments when the hostname changes to `vk.ru`. [Senior import schemas](shared/schemas/senior.schema.ts)

## Acknowledgements

Thank you to the staff and volunteers of **Starost v radost**, whose feedback shaped the requirements and daily workflows.

## License and Data Usage

The software license is unspecified. Obtain the relevant software and data-use permissions before reuse.
