#!/usr/bin/env bash
set -euo pipefail
: "${OPS_GATEWAY_URL:?Set OPS_GATEWAY_URL}"
: "${OPS_ADMIN_KEY:?Set OPS_ADMIN_KEY}"
[[ "$OPS_ADMIN_KEY" != *$'\n'* && "$OPS_ADMIN_KEY" != *$'\r'* ]] || exit 2
base=${OPS_GATEWAY_URL%/}
if ! curl -qfsS --max-time 8 "$base/ready" | jq -e '.status == "ready"' >/dev/null; then
  echo 'CRITICAL: gateway or database schema not ready'
  exit 1
fi
if ! backup=$(
  printf 'X-Admin-Key: %s\n' "$OPS_ADMIN_KEY" |
    curl -qfsS --max-time 8 --header @- "$base/v1/admin/operations" |
    jq -er '.backup.status | select(. == "ok" or . == "stale" or . == "unconfigured" or . == "unavailable" or . == "invalid")'
); then
  echo 'CRITICAL: operations endpoint unavailable'
  exit 1
fi
if [[ "$backup" != "ok" ]]; then
  printf 'CRITICAL: backup receipt %s\n' "$backup"
  exit 1
fi
echo 'OK: gateway ready and backup receipt current'
