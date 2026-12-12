#!/usr/bin/env bash
# Restore into a freshly created drill database on an isolated PostgreSQL instance.
set -euo pipefail
umask 077
: "${PGDATABASE:?Set PGDATABASE}"
[[ "$PGDATABASE" =~ ^duohealth_restore_[a-z0-9_]+$ ]] || { echo "Use a dedicated restore database" >&2; exit 2; }
[[ $# == 2 && "$2" =~ ^[a-f0-9]{64}$ ]] || { echo "Usage: $0 ENCRYPTED_DUMP EXPECTED_SHA256" >&2; exit 2; }
actual=$(sha256sum < "$1")
[[ "${actual%% *}" == "$2" ]] || { echo "Backup checksum mismatch" >&2; exit 2; }
occupied=$(psql --no-password -XAt -v ON_ERROR_STOP=1 -c "select exists (
  select from pg_tables where schemaname not in ('pg_catalog','information_schema')
)")
[[ "$occupied" == "f" ]] || { echo "Restore target contains tables" >&2; exit 2; }

# Verify GPG integrity before any SQL enters the target transaction.
gpg --quiet --batch --decrypt -- "$1" >/dev/null

# A pipe cannot seek in PostgreSQL's custom format. pg_restore reads it sequentially.
gpg --quiet --batch --decrypt -- "$1" |
  pg_restore --no-password --exit-on-error --single-transaction --no-owner --no-acl --dbname "$PGDATABASE"
