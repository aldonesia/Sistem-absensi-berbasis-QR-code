import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getDb } from '../../db/index.js';
import { getLocalDateString } from '../utils/time.js';

const uploadDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../uploads/leave');

/** Retensi bergulir dua bulan kalender, berdasarkan tanggal zona waktu aplikasi. */
export async function purgeOldRecords({ db = null, today = getLocalDateString(), attachmentsDir = uploadDir } = {}) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(today) || Number.isNaN(Date.parse(`${today}T00:00:00Z`)) || new Date(`${today}T00:00:00Z`).toISOString().slice(0, 10) !== today) {
    throw new Error('Tanggal pembersihan tidak valid.');
  }
  db ??= await getDb();

  // Jangan menghapus sebagian data jika migrasi skema belum dijalankan.
  const schema = await db.query("SELECT to_regclass('public.pending_attachment_deletions') AS queue");
  if (!schema.rows[0]?.queue) throw new Error('Migrasi database untuk retensi belum dijalankan.');

  const expiredSessions = await db.query(`WITH deleted AS (
    DELETE FROM sessions WHERE expires_at < CURRENT_TIMESTAMP RETURNING 1
  ) SELECT COUNT(*)::int AS total FROM deleted`);
  const attendance = await db.query(`WITH deleted AS (
    DELETE FROM attendance WHERE attendance_date < ($1::date - INTERVAL '2 months')::date RETURNING 1
  ) SELECT COUNT(*)::int AS total FROM deleted`, [today]);

  // Penghapusan izin dan pencatatan lampiran terjadi dalam satu pernyataan SQL,
  // sehingga file dapat dicoba kembali jika proses berhenti atau unlink gagal.
  const leave = await db.query(`WITH deleted AS (
    DELETE FROM leave_requests WHERE end_date < ($1::date - INTERVAL '2 months')::date RETURNING attachment_path
  ), queued AS (
    INSERT INTO pending_attachment_deletions (attachment_name)
    SELECT DISTINCT attachment_path FROM deleted WHERE attachment_path IS NOT NULL AND attachment_path <> ''
    ON CONFLICT (attachment_name) DO NOTHING RETURNING attachment_name
  ) SELECT COUNT(*)::int AS total FROM deleted`, [today]);

  const pending = await db.query('SELECT attachment_name FROM pending_attachment_deletions ORDER BY queued_at');
  let deletedFiles = 0;
  for (const item of pending.rows) {
    const name = item.attachment_name;
    // Jangan pernah memproses path atau file yang masih digunakan pengajuan lain.
    if (!name || name === '.' || name === '..' || /[\\/]/.test(name) || path.basename(name) !== name) {
      console.error('[RETENTION] Nama lampiran tidak aman; perlu pemeriksaan manual.');
      continue;
    }
    const referenced = await db.query('SELECT 1 FROM leave_requests WHERE attachment_path=$1 LIMIT 1', [name]);
    if (referenced.rows.length) continue;
    try {
      await fs.unlink(path.join(attachmentsDir, name));
      deletedFiles++;
    } catch (error) {
      if (error.code !== 'ENOENT') {
        console.error('[RETENTION] Gagal menghapus lampiran; akan dicoba lagi:', error.code || 'ERROR');
        continue;
      }
    }
    await db.query('DELETE FROM pending_attachment_deletions WHERE attachment_name=$1', [name]);
  }
  return { sessions: Number(expiredSessions.rows[0].total), attendance: Number(attendance.rows[0].total), leave: Number(leave.rows[0].total), attachments: deletedFiles };
}

export function startRetentionJob() {
  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    try {
      const result = await purgeOldRecords();
      console.log(`[RETENTION] Sesi: ${result.sessions}, absensi: ${result.attendance}, izin: ${result.leave}, lampiran: ${result.attachments} dihapus.`);
    } catch (error) {
      console.error('[RETENTION_ERROR]', error.message);
    } finally { running = false; }
  };
  run();
  const timer = setInterval(run, 24 * 60 * 60 * 1000);
  timer.unref();
  return timer;
}
