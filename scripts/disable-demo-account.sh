#!/usr/bin/env bash
# Deactivate the built-in simulation account (SIMULASI/DEMO), whose password is
# hard-coded in db/migrate.js. It is hidden from the admin dashboard, so it can
# only be switched off here. Later migrations do not re-activate it.
#
#   sudo /opt/presensi/app/scripts/disable-demo-account.sh
#
# PGlite allows one process at a time, so the app is stopped briefly.
set -euo pipefail

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
COMPOSE=(docker compose -f "$APP_DIR/compose.prod.yaml" --project-directory "$APP_DIR")

restart_app() { "${COMPOSE[@]}" start absensi >/dev/null; }
trap restart_app EXIT

"${COMPOSE[@]}" stop -t 30 absensi >/dev/null
"${COMPOSE[@]}" run --rm --no-deps -T --entrypoint node absensi -e "
import('/app/db/index.js').then(async ({ getDb }) => {
  const db = await getDb();
  const r = await db.query(
    \"UPDATE employees SET status = 'INACTIVE', admin_access = NULL, updated_at = CURRENT_TIMESTAMP \" +
    \"WHERE UPPER(employee_number) = 'SIMULASI/DEMO' RETURNING employee_number, status\");
  await db.query(
    \"UPDATE sessions SET revoked_at = CURRENT_TIMESTAMP WHERE revoked_at IS NULL AND employee_id IN \" +
    \"(SELECT id FROM employees WHERE UPPER(employee_number) = 'SIMULASI/DEMO')\");
  await db.close();
  console.log(r.rows.length ? 'Demo account deactivated: ' + JSON.stringify(r.rows[0]) : 'Demo account not found (nothing to do).');
  process.exit(0);
}).catch((e) => { console.error(e); process.exit(1); });
"
