import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { purgeOldRecords } from '../src/jobs/purgeOldRecords.js';

const db = new PGlite();
const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'absensi-retention-test-'));
try {
  await db.exec(await fs.readFile(new URL('../db/schema.sql', import.meta.url), 'utf8'));
  await db.query("INSERT INTO employees (employee_number,name,email,password_hash) VALUES ('TEST','Test','test@example.test','hash')");
  await db.query("INSERT INTO sessions (employee_id,session_token_hash,expires_at) VALUES (1,'expired',CURRENT_TIMESTAMP - INTERVAL '1 day'), (1,'valid',CURRENT_TIMESTAMP + INTERVAL '1 day')");
  await db.query("INSERT INTO attendance (employee_id,attendance_date) VALUES (1,'2026-10-17'),(1,'2026-10-18'),(1,'2026-12-18')");
  await db.query(`INSERT INTO leave_requests (employee_id,leave_type,start_date,end_date,attachment_path,status) VALUES
    (1,'SAKIT','2026-10-16','2026-10-17','old.pdf','APPROVED'),
    (1,'IZIN','2026-10-17','2026-10-18','keep.pdf','APPROVED'),
    (1,'SAKIT','2026-10-10','2026-10-10','retry.pdf','APPROVED'),
    (1,'SAKIT','2026-10-10','2026-10-10','shared.pdf','APPROVED'),
    (1,'SAKIT','2026-12-01','2026-12-01','shared.pdf','APPROVED')`);
  for (const filename of ['old.pdf','keep.pdf','shared.pdf']) await fs.writeFile(path.join(dir,filename),'test');
  await fs.mkdir(path.join(dir,'retry.pdf')); // gagal dihapus sebagai file, harus dicoba kembali
  const result = await purgeOldRecords({ db, today:'2026-12-18', attachmentsDir:dir });
  assert.deepEqual(result, {sessions:1,attendance:1,leave:3,attachments:1});
  assert.equal((await db.query('SELECT COUNT(*)::int AS n FROM attendance')).rows[0].n,2);
  assert.equal((await db.query('SELECT COUNT(*)::int AS n FROM leave_requests')).rows[0].n,2);
  assert.equal((await db.query('SELECT COUNT(*)::int AS n FROM sessions')).rows[0].n,1);
  await assert.rejects(fs.access(path.join(dir,'old.pdf')));
  await fs.access(path.join(dir,'keep.pdf')); await fs.access(path.join(dir,'shared.pdf'));
  assert.equal((await db.query('SELECT COUNT(*)::int AS n FROM pending_attachment_deletions')).rows[0].n,2);
  await fs.rmdir(path.join(dir,'retry.pdf')); await fs.writeFile(path.join(dir,'retry.pdf'),'test');
  const retry = await purgeOldRecords({ db, today:'2026-12-18', attachmentsDir:dir });
  assert.equal(retry.attachments,1); await assert.rejects(fs.access(path.join(dir,'retry.pdf')));
  await fs.access(path.join(dir,'shared.pdf'));
  console.log('LULUS: sesi kedaluwarsa, batas dua bulan, izin, lampiran bersama, dan percobaan ulang.');
} finally {
  await db.close();
  await fs.rm(dir, {recursive:true, force:true});
}
