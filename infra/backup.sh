#!/bin/sh
# Encrypted copy of pb_data. Run from cron or BACKUP_SCRIPT inside PocketBase.
set -eu
SRC="${PB_DATA_DIR:-/pb_data}"
DEST="${BACKUP_DIR:-/backups}"
mkdir -p "$DEST"
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
archive="$DEST/pb-$stamp.tar.gz"
tar -C "$SRC" -czf "$archive" .
if [ -n "${BACKUP_PASSPHRASE:-}" ]; then
  openssl enc -aes-256-cbc -pbkdf2 -salt -pass env:BACKUP_PASSPHRASE -in "$archive" -out "$archive.enc"
  rm -f "$archive"
fi
find "$DEST" -type f -mtime +14 -delete
