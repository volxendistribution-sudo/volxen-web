#!/usr/bin/env bash
set -euo pipefail
umask 077

: "${SUPABASE_DB_URL:?SUPABASE_DB_URL is required}"
: "${BACKUP_ENCRYPTION_KEY:?BACKUP_ENCRYPTION_KEY is required}"

out_dir="${1:-backups}"
mkdir -p "$out_dir"

stamp="$(date -u +%Y%m%dT%H%M%SZ)"
file="$out_dir/volxen-supabase-$stamp.sql.gz.enc"
tmp="$file.part"

cleanup() {
    rm -f "$tmp"
}
trap cleanup EXIT

pg_dump --dbname="$SUPABASE_DB_URL" \
    --format=plain \
    --no-owner \
    --no-privileges \
    --clean \
    --if-exists \
    | gzip -9 \
    | openssl enc -aes-256-cbc -salt -pbkdf2 -pass env:BACKUP_ENCRYPTION_KEY -out "$tmp"

mv "$tmp" "$file"
trap - EXIT

sha256sum "$file" > "$file.sha256"
printf 'Backup created: %s (%s bytes)\n' "$file" "$(wc -c < "$file")"
