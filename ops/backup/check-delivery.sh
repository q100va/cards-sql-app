#!/usr/bin/env bash
# Use the same key file and directory as upload.sh. Re-run to resume pending delivery.
# Exits: 0 delivered, 10 accepted, 11 pending, 20 failed, 75 busy/transient, 1 invalid.
set +x
set +a
source "$(dirname "$0")/hub.sh" || exit 1
open_backup "$@"
[[ -e delivery.json ]] || fail 'No verified upload metadata. Run upload.sh first.'
if jq -e '.state == "delivered"' delivery.json >/dev/null; then report_state; fi

interval=${BACKUP_HUB_POLL_SECONDS:-60}
polls=${BACKUP_HUB_MAX_POLLS:-5}
[[ $interval =~ ^[1-9][0-9]{0,3}$ && $polls =~ ^[1-9][0-9]{0,2}$ ]] ||
    fail 'Use 1–9999 seconds and 1–999 polls.'
for ((poll = 1; poll <= polls; poll++)); do
    hub_request "$backup_id" 30
    jq -es --slurpfile saved delivery.json '
        select(length == 1) | .[0] |
        select((has("backup_id") | not) or (.backup_id | tostring) == $saved[0].backup_id) |
        select((.queued | type == "boolean") and (.status | type == "string" and test("^[a-z_]{1,32}\\z"))) |
        (if .status == "blocked" or .status == "failed" then "failed"
         elif .queued then "pending"
         elif .status == "ok" then "delivered"
         elif .status == "error" or .status == "partial" then "failed"
         else empty end) as $state |
        $saved[0] + {status, queued, state: $state} +
        (if $state == "delivered" then {confirmed_at: (now | floor)} else {} end)
    ' "$work/response" > "$work/metadata" 2>/dev/null || fail "Invalid status response for id=$backup_id."
    mv -T -- "$work/metadata" delivery.json
    if jq -e '.state != "pending"' delivery.json >/dev/null || (( poll == polls )); then
        report_state
    fi
    sleep "$interval"
done
