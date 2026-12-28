#!/usr/bin/env bash
# BACKUP_HUB_KEY_FILE=/secure/hub.key bash upload.sh /backups/cards-postgres-...Z
# Loopback only: BACKUP_HUB_TEST_KEY_FILE=... bash upload.sh --test-port PORT DIR
set +x
set +a
source "$(dirname "$0")/hub.sh" || exit 1
open_backup "$@"
if [[ -e delivery.json ]]; then report_state; fi

# Each attempt reopens the same encrypted file. The digest also identifies retries.
hub_request stream 3600 --request POST --upload-file "$file" \
    --header 'Content-Type: application/octet-stream' \
    --header "X-Backup-Filename: $file" \
    --header "X-Backup-Sha256: $sha" \
    --header "Idempotency-Key: $sha"

# Simple-mode response assumptions: flat filename, sha256 and size (integer bytes).
# Persist only verified fields, never the raw response or the API key.
jq -es --arg base "$base" --arg file "$file" --arg sha "$sha" --argjson size "$size" '
    select(length == 1) | .[0] |
    select(.accepted == true and .filename == $file and .sha256 == $sha and .size == $size) |
    select((has("duplicate") | not) or (.duplicate | type == "boolean")) |
    .backup_id |= (if type == "number" and . > 0 and . <= 9007199254740991 and floor == .
                   then tostring else . end) |
    select(.backup_id | type == "string" and test("^[A-Za-z0-9][A-Za-z0-9_-]{0,127}\\z")) |
    {base: $base, accepted, backup_id, filename, sha256, size, duplicate: (.duplicate // false), state: "accepted"}
' "$work/response" > "$work/metadata" 2>/dev/null || fail 'Invalid or mismatched upload response.'
mv -T -- "$work/metadata" delivery.json
backup_id=$(jq -r .backup_id delivery.json)
report_state
