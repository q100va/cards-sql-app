#!/usr/bin/env bash
# Shared by upload.sh and check-delivery.sh. Exit 0 is reserved for confirmed delivery.
set -euo pipefail
umask 077
export LC_ALL=C

fail() {
    printf 'Backup Hub: %s\n' "$1" >&2
    exit "${2:-1}"
}

report_state() {
    local state
    state=$(jq -r .state delivery.json)
    printf 'Backup Hub: id=%s state=%s\n' "$backup_id" "$state"
    case "$state" in
        delivered) exit 0 ;;
        accepted)  exit 10 ;;
        pending)   exit 11 ;;
        failed)    fail 'Administrator intervention required.' 20 ;;
        *)         fail 'Invalid local state.' ;;
    esac
}

lock_backup() {
    [[ ! -L ${1%/} && -d $1 ]] || fail 'Expected a completed backup directory.'
    cd -P -- "$1" || fail 'Cannot open backup directory.'
    exec 9<.
    flock -n 9 || fail 'Backup is busy. Retry later.' 75
    file="${PWD##*/}.dump.age"
    [[ ${#file} -le 200 && $file =~ ^cards-postgres-[0-9]{8}T[0-9]{6,15}Z\.dump\.age$ ]] ||
        fail 'Expected a timestamped cards-postgres backup.'
    shopt -s nullglob dotglob
}

# Only under the directory lock. Validate all entries before removing any.
clean_hub_work() {
    local dir entry
    for dir in "$@"; do
        [[ $dir =~ ^\.hub\.[a-zA-Z0-9]{8}$ && ! -L $dir && -d $dir && -O $dir &&
           $(stat -c %a -- "$dir") == 700 ]] || fail 'Ambiguous Hub staging directory. Review manually.'
        for entry in "$dir"/*; do
            [[ ( $entry == "$dir/response" || $entry == "$dir/metadata" ) &&
               ! -L $entry && -f $entry && -O $entry && $(stat -c %a:%h -- "$entry") == 600:1 ]] ||
                fail 'Unexpected Hub staging contents. Review manually.'
        done
    done
    for dir in "$@"; do
        rm -f -- "$dir/response" "$dir/metadata"
        rmdir -- "$dir"
    done
}

open_backup() {
    local key_file protocol host
    if [[ ${1:-} == --test-port ]]; then
        [[ $# == 3 && $2 =~ ^[1-9][0-9]{0,4}$ && $2 -le 65535 ]] || fail 'Invalid loopback test port.'
        protocol=http
        host=127.0.0.1:$2
        key_file=${BACKUP_HUB_TEST_KEY_FILE:-}
        shift 2
    else
        protocol=https
        host=backup.starikam.org
        key_file=${BACKUP_HUB_KEY_FILE:-}
    fi
    [[ $# == 1 ]] || fail 'Expected [--test-port PORT] BACKUP_DIRECTORY.'
    base="$protocol://$host/api/v1/backup"
    [[ -f $key_file && ! -L $key_file && -O $key_file && -r $key_file &&
       $(stat -c %a -- "$key_file") =~ ^[46]00$ ]] || fail 'Use an owner-only API key file (0400 or 0600).'

    # Keep the key out of exported variables, command lines and curl diagnostics.
    unset hub_key
    if IFS= read -r -d '' hub_key < "$key_file"; then fail 'Invalid API key file.'; fi
    hub_key=${hub_key%$'\n'}
    [[ $hub_key =~ ^[[:graph:]]+$ ]] || fail 'Expected one API key line.'

    validate_backup "$1"
    work=$(mktemp -d .hub.XXXXXXXX)
    trap 'clean_hub_work "$work"' EXIT
    trap 'exit 130' INT
    trap 'exit 143' TERM
}

validate_backup() {
    lock_backup "$1"
    local entry
    for entry in *; do
        [[ $entry == .hub.* ]] && continue
        [[ ! -L $entry && -f $entry ]] || fail 'Unexpected backup directory entry.'
        [[ $entry == "$file" || $entry == "$file.sha256" || $entry == delivery.json ]] ||
            fail 'Unexpected backup file.'
    done
    [[ -s $file && -s $file.sha256 ]] || fail 'Missing or empty archive or checksum.'
    size=$(stat -c %s "$file")
    [[ $size -gt 32 && $(head -c 32 "$file") == $'age-encryption.org/v1\n-> X25519 ' ]] ||
        fail 'Expected the binary age archive produced by backup.sh.'
    checksum=$(sha256sum -- "$file")
    [[ $(<"$file.sha256") == "$checksum" ]] || fail 'Encrypted archive checksum mismatch.'
    sha=${checksum%% *}

    if [[ -e delivery.json ]]; then
        backup_id=$(jq -ers --arg base "$base" --arg file "$file" --arg sha "$sha" --argjson size "$size" '
            select(length == 1) | .[0] |
            select(.base == $base and .filename == $file and .sha256 == $sha and .size == $size
                and .accepted == true and (.duplicate | type == "boolean")
                and (.state | IN("accepted","pending","delivered","failed"))
                and (.state != "delivered" or (.status == "ok" and .queued == false))
                and (.backup_id | type == "string" and test("^[A-Za-z0-9][A-Za-z0-9_-]{0,127}\\z"))) |
            .backup_id' delivery.json 2>/dev/null) || fail 'Invalid or conflicting local delivery metadata.'
    fi
    clean_hub_work .hub.*
}

if [[ ${BASH_SOURCE[0]} == "$0" ]]; then
    [[ $# == 2 && $1 == --recover ]] || fail 'Expected --recover BACKUP_DIRECTORY.'
    base=https://backup.starikam.org/api/v1/backup
    validate_backup "$2"
    exit 0
fi

hub_request() {
    local endpoint=$1 timeout=$2 attempt code rc reason
    shift 2
    for attempt in 1 2 3; do
        if (( attempt > 1 && $# > 0 )); then
            [[ -f $file && ! -L $file && $(sha256sum -- "$file") == "$checksum" ]] ||
                fail 'Archive changed before retry.'
        fi
        : > "$work/response"
        rc=0
        code=$(printf 'X-Api-Key: %s\n' "$hub_key" |
            curl -q --silent --globoff --noproxy '*' --max-redirs 0 --header @- \
                --connect-timeout 10 --max-time "$timeout" --max-filesize 65536 \
                --output "$work/response" --write-out '%{http_code}' "$@" "$base/$endpoint") || rc=$?
        if (( rc )); then
            case "$rc" in
                6|7|18|28|52|55|56|92) reason="Transient transport failure ($rc)" ;;
                *) fail "Transport failure ($rc)." ;;
            esac
        else
            case "$code" in
                2??)
                    if [[ -s $work/response ]]; then return 0; fi
                    reason='Empty Hub response'
                    ;;
                401|403) fail "Authentication or authorization failure (HTTP $code)." ;;
                404) fail 'Missing or inaccessible backup or endpoint (HTTP 404).' ;;
                409) fail 'Retry metadata conflict (HTTP 409).' ;;
                413) fail 'Archive exceeds Hub size limit (HTTP 413).' ;;
                422) fail 'Invalid upload metadata (HTTP 422).' ;;
                408|429|500|502|503|504|507) reason="Temporary service or storage failure (HTTP $code)" ;;
                *) fail "Unexpected HTTP $code. Redirects are disabled." ;;
            esac
        fi
        (( attempt < 3 )) || fail "$reason. Retry later." 75
        sleep "$attempt"
    done
}
