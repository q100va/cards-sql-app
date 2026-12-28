#!/usr/bin/env bash
# Usage: bash restore.sh ARCHIVE.dump.age IDENTITY TARGET_CONTAINER EMPTY_DATABASE APP_ROLE
# Provision a standalone --network none PostgreSQL container with
# --label cards.restore-target=true. Grant the app role CONNECT and USAGE, CREATE
# on public in a fresh database. Keep the identity on the recovery host.
set -euo pipefail
umask 077

fail() { printf 'Restore: %s\n' "$1" >&2; exit 1; }
[[ $# == 5 ]] || fail 'Expected archive, identity, target container, database and application role.'
archive=$1
identity=$2
database=$4
role=$5
[[ -f $archive && -f $archive.sha256 && -f $identity ]] || fail 'Missing archive, checksum or identity.'
[[ $database =~ ^[a-z_][a-z0-9_]{0,62}$ && ! $database =~ ^(postgres|template0|template1)$ ]] ||
    fail 'Supply an explicit application database.'
[[ $role =~ ^[a-z_][a-z0-9_]{0,62}$ ]] || fail 'Invalid application role.'

# Compare this file only. Never let the sidecar select a different path.
file=$(basename -- "$archive")
[[ $file =~ ^cards-postgres-[0-9]+T[0-9]+Z\.dump\.age$ ]] || fail 'Unexpected archive filename.'
actual=$(cd "$(dirname -- "$archive")" && sha256sum -- "$file")
[[ $(<"$archive.sha256") == "$actual" ]] || fail 'Encrypted archive checksum mismatch.'

target=$(docker container inspect --format '{{.Id}}' -- "$3")
[[ $target =~ ^[0-9a-f]{64}$ ]] || fail 'Expected a single target container.'
guard=$(docker inspect --format '{{index .Config.Labels "cards.restore-target"}} {{.HostConfig.NetworkMode}}' "$target")
[[ $guard == 'true none' ]] || fail 'Target must be explicitly labeled and network-isolated.'

connection=(--host=/var/run/postgresql --username=postgres --no-password --dbname="$database")
run=(docker exec -i --user postgres "$target")
ready=$("${run[@]}" psql -XAt -v ON_ERROR_STOP=1 -v role="$role" "${connection[@]}" <<'SQL'
SELECT NOT rolsuper AND NOT rolcreatedb AND NOT rolcreaterole AND NOT rolreplication AND NOT rolbypassrls AND rolcanlogin
   AND has_database_privilege(oid, current_database(), 'CONNECT')
   AND has_schema_privilege(oid, 'public', 'USAGE')
   AND has_schema_privilege(oid, 'public', 'CREATE')
   AND NOT EXISTS (SELECT FROM pg_namespace WHERE nspname !~ '^pg_' AND nspname NOT IN ('public','information_schema'))
   AND NOT EXISTS (SELECT FROM pg_class WHERE relnamespace = 'public'::regnamespace)
   AND NOT EXISTS (SELECT FROM pg_proc WHERE pronamespace = 'public'::regnamespace)
   AND NOT EXISTS (SELECT FROM pg_type WHERE typnamespace = 'public'::regnamespace)
   AND NOT EXISTS (SELECT FROM pg_extension WHERE extname <> 'plpgsql')
   AND NOT EXISTS (SELECT FROM pg_largeobject_metadata)
FROM pg_roles WHERE rolname = :'role';
SQL
)
[[ $ready == t ]] || fail 'Expected an empty database and a provisioned non-superuser role.'

# Restore as the application owner, without bringing source ACLs or roles across.
if ! age --decrypt --identity "$identity" -- "$archive" |
    "${run[@]}" pg_restore "${connection[@]}" --role="$role" --format=custom \
        --no-owner --no-privileges --no-tablespaces --single-transaction --exit-on-error 2>/dev/null; then
    fail 'Decryption or transactional restore failed.'
fi
printf 'Restored %s into %s.\n' "$file" "$database"
