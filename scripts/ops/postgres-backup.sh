#!/usr/bin/env bash
# libpq reads PGHOST, PGPORT, PGDATABASE, PGUSER and an operator-owned PGPASSFILE.
set -euo pipefail
umask 077
: "${PGDATABASE:?Set PGDATABASE}"
: "${BACKUP_PRIMARY_DIR:?Set the private primary backup directory}"
: "${BACKUP_OFFSITE_DIR:?Set the independent mounted backup directory}"
: "${BACKUP_RECIPIENT:?Set the backup encryption key fingerprint}"
[[ "$BACKUP_RECIPIENT" =~ ^[[:xdigit:]]{40,64}$ ]] || { echo "An exact GPG fingerprint is required" >&2; exit 2; }

primary=$(realpath -e -- "$BACKUP_PRIMARY_DIR")
offsite=$(realpath -e -- "$BACKUP_OFFSITE_DIR")
if [[ "$primary/" == "$offsite/"* || "$offsite/" == "$primary/"* ]]; then
  echo "Backup destinations must be separate directories" >&2
  exit 2
fi
for destination in "$primary" "$offsite"; do
  [[ -d "$destination" && -w "$destination" ]] || exit 2
done

stamp=$(date -u '+%Y-%m-%dT%H:%M:%SZ')
name="duohealth-$(date -u '+%Y%m%dT%H%M%S%N')-$$.pgdump.gpg"
local_temp=$(mktemp -- "$primary/.incoming.XXXXXXXX")
remote_temp=
receipt_temp=
remote_receipt=
trap 'rm -f -- "$local_temp" ${remote_temp:+"$remote_temp"} ${receipt_temp:+"$receipt_temp"} ${remote_receipt:+"$remote_receipt"}' EXIT
pg_dump --no-password --format=custom --no-owner --no-acl --lock-wait-timeout=10s |
  gpg --quiet --batch --trust-model always --recipient "$BACKUP_RECIPIENT" --encrypt > "$local_temp"
test -s "$local_temp"
digest=$(sha256sum < "$local_temp")
digest=${digest%% *}
remote_temp=$(mktemp -- "$offsite/.incoming.XXXXXXXX")
cat -- "$local_temp" > "$remote_temp"
printf '%s  %s\n' "$digest" "$remote_temp" | sha256sum --check --status
sync "$local_temp" "$remote_temp"
mv -- "$remote_temp" "$offsite/$name"
mv -- "$local_temp" "$primary/$name"

# Replace the monitoring receipt only after the second durable destination was reached.
receipt_temp=$(mktemp -- "$primary/.receipt.XXXXXXXX")
printf '{"snapshotAt":"%s","copies":2,"file":"%s","sha256":"%s"}\n' "$stamp" "$name" "$digest" > "$receipt_temp"
remote_receipt=$(mktemp -- "$offsite/.receipt.XXXXXXXX")
cat -- "$receipt_temp" > "$remote_receipt"
sync "$receipt_temp" "$remote_receipt"
mv -- "$remote_receipt" "$offsite/$name.json"
mv -- "$receipt_temp" "$primary/last-success.json"
printf '%s\n' "$name"
