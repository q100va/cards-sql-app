# CARDS production deployment checklist

For a later approved cutover on Ubuntu 24.04 with Docker Engine and Compose v2.
Install this directory's files together under `/opt/cards`. No checkout or build
is needed there. Use separate Compose projects and explicit env files. Never
combine the two YAML files or inherit shell overrides such as `COMPOSE_PROFILES`.

## Before cutover

- Confirm capacity on the 2 vCPU, 4 GB, 40 GB host for images, restored data,
  WAL, encrypted backups and rollback. Arrange disk and memory monitoring.
- Preload and verify release image digests against the approved release manifest.
  Candidate tags are `cards-frontend:git-828d1fe`, `cards-backend:git-629979f`
  and `postgres:18.7-bookworm`. Compose never builds or pulls. Keep one backend.
  The original 828d1fe deployment archive targets PG16. Before using this
  configuration, verify the PG18 delivery separately as described below.
- Create root-only `/etc/cards/{restore,compose}.env` from the respective examples
  (0600). Restrict Docker access. Validate with `config --quiet` since rendered
  configuration and container inspection can reveal secrets.
- Securely preserve **PASSWORD_PEPPER byte for byte** outside the database.
  Confirm JWT continuity or planned session invalidation. Keep the same database
  name, app role and password across restore and runtime. Use separate admin
  credentials. Choose lowercase SQL identifiers matching `^[a-z_][a-z0-9_]{0,62}$`
  and avoid reserved database and role names.
- Leave imports off. Review historical receipt recovery before moving. A receipt
  can be bound to the deployment ID, database hostname, port and name. Changing
  to `postgres:5432` can invalidate lookup even if the ID is preserved. Resolve
  pending imports on the source and preserve receipts securely before cutover.

## Network and certificates

1. Confirm direct public ingress on TCP 80/443, DNS A and any published AAAA
   reachability, firewall and available ports. Verify source IP preservation
   through Docker. Express trusts one hop. Nginx replaces forwarded IP, host,
   protocol and port, strips Forwarded and limits supplied HTTPS origins to
   `https://cards.starikam.org`, including blocking backend localhost exceptions.
   A CDN, load balancer or host proxy requires a separate trust review.
2. Before the frontend starts, arrange a host ACME client, account, renewal owner
   and initial HTTP-01 issuance in standalone mode on free port 80. Require the
   Certbot lineage `cards.starikam.org` under `/etc/letsencrypt`. Check the full
   chain, matching private key and relative links from `live` to `archive`.
   Both domain directories mount read-only. Keep key permissions restricted.
3. Create `/var/www/acme` on the host. After launch, configure renewal to use
   that **webroot** on port 80. Only challenge files bypass the HTTPS redirect.
   Schedule and test renewal and alert on failure or impending expiry. On successful
   renewal run `nginx -t` then `nginx -s reload` inside the frontend container.
   Check the served certificate externally. The loopback health check tests SPA
   availability only.

## PostgreSQL 18 delivery on the prepared host

The [official Debian image](https://hub.docker.com/_/postgres) was verified for Linux amd64.
Use the exact minor tag above for offline loading. Check identity against the
trusted manifest before use. Docker's image store can report the index or config ID.

| Identity | SHA-256 |
|---|---|
| Index / local Docker Desktop ID | `d010eedf02d9fddccef1645e12d6ea4154b2b412606e130bc2149740613fcbc0` |
| linux/amd64 manifest | `6cac465fdb2d06f43c6ea5460c735aeab0040349dde4999a13b5f50ac48cf774` |
| linux/amd64 config | `5b9bcddf45e758327235af3257ad7bab2dcccd904a35e8e3c1028d1b5238aafa` |

For the planned incremental delivery, retain all three existing images and the
old deployment directory. Verify the installed application IDs against the
828d1fe manifest. Transfer just the PG18 image and the updated deployment files
with a new manifest and independently trusted checksums. Stage separately and
verify before switching directories. Preserve existing configuration and TLS
material. Do not run the PG16 Compose files against this release.

Mount one external volume at `/var/lib/postgresql`. Both services use
`PGDATA=/var/lib/postgresql/18/docker`. The old child mount at
`/var/lib/postgresql/data` would leave the new database outside that mount.
Never attach a PG16 volume, move cluster files or edit PG_VERSION. Check the
sole volume name and destination with Docker inspect and compare
`SHOW data_directory` at both stages. See the Russian runbook §§6–7.

## Isolated migration and first start

Use these commands only in the approved migration window, from `/opt/cards`.

1. Freeze source writes, retain the rollback database and verify the final
   encrypted custom dump, matching checksum, offline age identity, PostgreSQL 18
   compatibility, extensions and grants. For Neon use a direct unpooled TLS
   connection with verified hostname and PostgreSQL 18 clients. Inspect the
   archive inventory privately before restoring. Stop on provider-owned objects,
   unexpected schemas, policies, external role references or incomplete access.
   Do not import cluster roles. The restore uses the local application role and
   omits source owners, ACLs and tablespaces. Reconcile grants separately.
2. Provision a **fresh empty external volume** named `cards-pg18-<unique UTC stamp>`. Set only
   `CARDS_RESTORE_VOLUME` to that name in `restore.env`. Verify no other container
   uses it. Run `docker compose --env-file /etc/cards/restore.env -f compose.restore.yaml up -d --wait`.
   This creates an empty database and limited role only. The restore script
   requires `network_mode: none` and `cards.restore-target=true`. Never give the
   production service that label or relax the guard. The restore service refuses
   any nonempty volume on startup. After an interrupted attempt, keep that volume
   offline and start again with a new one.

   **Before restoring**, verify the application database using the exact check in
   the Russian runbook §6.2. Expect `UTF8|C.UTF-8|C.UTF-8|b|C.UTF-8|1|GMT`
   (encoding, collation, ctype, builtin provider, locale, version, time zone).
   Stop on any difference. The original `pg18-c1161b9` restore configuration
   used image defaults. Apply the separately verified configuration update before
   initializing a fresh volume. Changing initdb arguments cannot change an existing cluster.
3. Run `bash ops/backup/restore.sh ARCHIVE.dump.age IDENTITY TARGET_CONTAINER EMPTY_DATABASE APP_ROLE`
   on the recovery host with the isolated container ID. Reconcile schema, owners,
   counts, sequences, receipts and mappings. Source ACLs are omitted. Stop on
   any mismatch. The PostgreSQL version guard alone cannot prove a successful restore.
4. Run `docker compose --env-file /etc/cards/restore.env -f compose.restore.yaml down`.
   Confirm the container is gone and the external volume is intact and unused.
   **Never mount one data directory in two running servers.** Only now set
   `CARDS_POSTGRES_VOLUME` in `compose.env` to the verified volume name.
5. Start and check the database alone with
   `docker compose --env-file /etc/cards/compose.env -f compose.yaml up -d --wait postgres`.
   Confirm application credentials, TLS prerequisites, backup readiness and
   migration approval. Complete the birthday checks below before starting the API.
   First backend startup can synchronize tables and credential
   state and purge old audit entries. Approve the retention period and permission
   sync policy first. Do not bootstrap an administrator.
6. Only after approval, use
   `docker compose --env-file /etc/cards/compose.env -f compose.yaml --profile application up -d --wait`.
   Explicit service targeting can bypass profiles. Profiles also do not stop
   existing containers from restarting. Verify HTTPS, redirects, client IP,
   sign-in and read access before reopening writes.

Keep the frozen source available through acceptance. After writes start, plan
reconciliation before any switch back. PG16 cannot run a PG18 cluster and is
not a supported downgrade target for this dump.

## Birthday history on a populated database

- After 009e3, verify migration `010-birthday-import.sql` as the application
  owner. If pending, extract it from the verified backend image with
  `docker run --rm --pull never --network none --entrypoint cat cards-backend:git-629979f /app/server/migrations/010-birthday-import.sql > 010-birthday-import.sql`.
  Verify SHA-256 `0c039407ca2760b2c87c87325ba7dde786b61d716f53b64387fc51d0884b60d0`
  for this candidate, then apply it to the isolated
  target with `psql -X -1 -v ON_ERROR_STOP=1 -f 010-birthday-import.sql` using
  the verified target connection. Never rely on startup sync to alter tables.
- Confirm the restored source keys, history JSON, links, plus totals and
  birthday receipt counts and environment bindings. Verify unique indexes
  on the occasion-scoped recipient and order keys and birthday request digest.
  If the database identity changes, retain the original receipts and reconcile
  against the source. Never rewrite bindings or replay imports to recover history.
- Review restored grants. If managed operations are missing, authorize one
  backend start with `PERMS_SYNC_ON_BOOT=true`, then reset it to `false` and
  recreate the backend. Sync adds missing grants unchecked and can remove
  obsolete operations. Verify the canonical Administrator's explicit
  `IMPORT_ORDERS`, `ADD_NEW_OCCASION`, `ADD_NEW_RECIPIENT` and `ADD_NEW_ORDER`
  grants before authorizing imports or receipt recovery.
- Keep `BIRTHDAYS_IMPORT_ENABLED=false` and retain `BIRTHDAYS_IMPORT_DEPLOYMENT_ID`
  for recovery. New imports require `true` and a distinct
  `BIRTHDAYS_IMPORT_CONFIRMATION_KEY` as specified in `compose.env.example`.
  Preview and commit accept a combined request up to 10 MiB. Receipt POSTs
  require an empty body.

## Backup service

Configure the separate backup service from `ops/backup/backup.env.example`
with project `cards-production`, service `postgres`, matching database,
`/opt/cards/compose.yaml` and `/etc/cards/compose.env`. Provide a private
backup directory, age recipient, separately held recovery identity and approved
off-host delivery credentials. Verify delivery and isolated recovery before
enabling deletion.
