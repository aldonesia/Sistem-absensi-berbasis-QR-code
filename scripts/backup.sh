#!/usr/bin/env bash
# Back up the PGlite database and leave attachments from the production stack.
#
#   sudo /opt/presensi/app/scripts/backup.sh
#
# The embedded database (PGlite) must not be copied while the app is writing to it,
# so the app is stopped for a few seconds and always started again afterwards.
# Archives go to $BACKUP_DIR and those older than $KEEP_DAYS days are deleted.
set -euo pipefail

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BACKUP_DIR="${BACKUP_DIR:-/opt/presensi/backups}"
KEEP_DAYS="${KEEP_DAYS:-30}"
COMPOSE=(docker compose -f "$APP_DIR/compose.prod.yaml" --project-directory "$APP_DIR")

mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"

container="$("${COMPOSE[@]}" ps -aq absensi)"
if [ -z "$container" ]; then
  echo "absensi container not found; is the stack deployed?" >&2
  exit 1
fi

stamp="$(date +%Y%m%d-%H%M%S)"
archive="presensi-$stamp.tar.gz"

restart_app() { "${COMPOSE[@]}" start absensi >/dev/null; }
trap restart_app EXIT

"${COMPOSE[@]}" stop -t 30 absensi >/dev/null
docker run --rm --volumes-from "$container" -v "$BACKUP_DIR:/backup" alpine:3.21 \
  tar -czf "/backup/$archive" -C /app data uploads

restart_app
trap - EXIT

# Verify the archive can be read before pruning older ones.
tar -tzf "$BACKUP_DIR/$archive" >/dev/null
chmod 600 "$BACKUP_DIR/$archive"
find "$BACKUP_DIR" -name 'presensi-*.tar.gz' -type f -mtime +"$KEEP_DAYS" -delete

echo "Backup written: $BACKUP_DIR/$archive ($(du -h "$BACKUP_DIR/$archive" | cut -f1))"
