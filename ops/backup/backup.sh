#!/usr/bin/env bash
# Usage: bash backup.sh POSTGRES_CONTAINER DATABASE /absolute/backup/directory age1...
set -euo pipefail
umask 077

fail() { printf 'Backup: %s\n' "$1" >&2; exit 1; }
print_name=false
if [[ ${1:-} == --print-name ]]; then print_name=true; shift; fi
[[ $# == 4 ]] || fail 'Expected container, database, destination directory and age recipient.'
container=$1
database=$2
[[ $database =~ ^[a-z_][a-z0-9_]{0,62}$ && ! $database =~ ^(postgres|template0|template1)$ ]] ||
    fail 'Supply an explicit application database.'
[[ $3 == /* ]] || fail 'Use an absolute destination path.'
[[ $4 == age1* ]] || fail 'Supply an age public recipient.'

repo=$(realpath "$(dirname "$0")/../..")
destination=$(realpath -m -- "$3")
[[ $destination != "$repo" && $destination != "$repo/"* ]] || fail 'Choose a destination outside the repository.'
mkdir -p -- "$destination"
exec 9<"$destination"
flock -n 9 || fail 'Another backup is running in this destination.'

name=cards-postgres-$(date -u +%Y%m%dT%H%M%S%NZ)
file=$name.dump.age
stage=$(mktemp -d "$destination/.cards-incomplete.XXXXXXXX")
trap 'rm -rf -- "$stage"' EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

# Use the server's matching client and local peer authentication. Only ciphertext
# reaches disk. A failed pg_dump can still yield a valid age stream, hence pipefail.
if ! docker exec --user postgres -- "$container" pg_dump --host=/var/run/postgresql \
    --username=postgres --no-password --dbname="$database" --format=custom \
    --no-privileges --no-tablespaces |
    age --encrypt --recipient "$4" > "$stage/$file"; then
    fail 'Dump or encryption failed. Nothing published.'
fi
(
    cd "$stage"
    sha256sum -- "$file" > "$file.sha256"
)
size=$(stat -c %s "$stage/$file")

# Publish the pair together by renaming within the destination filesystem.
mv -T --no-clobber -- "$stage" "$destination/$name"
[[ ! -d $stage ]] || fail 'Backup name already exists.'
if $print_name; then
    printf '%s\n' "$name"
else
    printf 'Published %s/%s/%s (%s encrypted bytes)\n' "$destination" "$name" "$file" "$size"
fi
