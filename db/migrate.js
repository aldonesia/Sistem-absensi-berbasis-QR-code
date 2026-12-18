import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import bcrypt from 'bcryptjs';
import { getDb } from './index.js';
import { getLocalDateString } from '../src/utils/time.js';
import config from '../src/config.js';
import {
  DEFAULT_PASSWORD,
  DEPARTMENTS,
  ADMIN,
  EMPLOYEES,
  SAMPLE_ATTENDANCE
} from './seed_data.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const args = process.argv.slice(2);
const RESEED = args.includes('--reseed');
const CONFIRMED = args.includes('--yes');

/**
 * Database tertanam (PGlite) hanya boleh dibuka SATU proses. Jika server sedang
 * berjalan lalu migrasi/reseed dijalankan dari proses lain (mis. docker compose
 * exec), data bisa RUSAK. Karena itu migrasi ditolak selama server aktif.
 */
async function assertServerNotRunning() {
  let running = false;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 1500);

  try {
    await fetch(`http://127.0.0.1:${config.port}/api/auth/me`, { signal: controller.signal });
    running = true;
  } catch {
    running = false; // tidak ada server yang menjawab: aman
  } finally {
    clearTimeout(timer);
  }

  if (running) {
    console.error(
      `\n✗ Server aplikasi sedang berjalan di port ${config.port}. Migrasi/reseed DIBATALKAN\n` +
      '  agar database tidak rusak. Hentikan server lebih dulu:\n' +
      '    - lokal  : hentikan `npm start` (Ctrl+C), lalu jalankan ulang perintah ini\n' +
      '    - Docker : docker compose down\n' +
      '               docker compose run --rm absensi npm run reseed\n' +
      '               docker compose up -d\n'
    );
    process.exit(1);
  }
}

async function runMigration() {
  console.log('--- Memulai Migrasi Database ---');

  if (RESEED && !CONFIRMED) {
    console.error(
      '\n⚠ --reseed MENGHAPUS SEMUA data (pegawai, absensi, izin, sesi, audit log) lalu\n' +
      '  mengisi ulang dengan data awal. Gunakan:  npm run reseed\n'
    );
    process.exit(1);
  }

  await assertServerNotRunning();

  const db = await getDb();

  // 1. Eksekusi Schema DDL
  const schemaPath = path.resolve(__dirname, 'schema.sql');
  const schemaSql = fs.readFileSync(schemaPath, 'utf8');
  await db.exec(schemaSql);
  console.log('✓ Skema database berhasil dibuat.');

  // 1b. Reseed: kosongkan seluruh data agar diganti data awal
  if (RESEED) {
    await db.query(`
      TRUNCATE TABLE access_migrations, audit_logs, leave_requests, attendance, sessions,
                     qr_tokens, employees, departments
      RESTART IDENTITY CASCADE
    `);
    console.log('✓ Seluruh data lama dihapus (--reseed).');
  }

  // 2. Cek apakah seeder sudah pernah dijalankan
  const checkDep = await db.query('SELECT COUNT(*) as count FROM departments');
  const depCount = parseInt(checkDep.rows[0].count, 10);

  if (depCount === 0) {
    console.log('--- Mengisi Data Awal (Seeding) ---');

    // Departemen
    for (const dep of DEPARTMENTS) {
      await db.query(
        'INSERT INTO departments (name, code) VALUES ($1, $2)',
        [dep.name, dep.code]
      );
    }
    console.log(`✓ ${DEPARTMENTS.length} departemen berhasil ditambahkan.`);

    const depRes = await db.query('SELECT id, code FROM departments');
    const depMap = {};
    depRes.rows.forEach(d => { depMap[d.code] = d.id; });

    // Akun: admin + guru & tendik (kata sandi awal sama untuk semua)
    const hashedPassword = await bcrypt.hash(DEFAULT_PASSWORD, 10);

    const accounts = [
      { ...ADMIN, role: 'ADMIN' },
      ...EMPLOYEES.map(e => ({ ...e, role: 'EMPLOYEE' }))
    ];

    for (const acc of accounts) {
      await db.query(`
        INSERT INTO employees (employee_number, name, email, password_hash, department_id, position, role, status)
        VALUES ($1, $2, $3, $4, $5, $6, $7, 'ACTIVE')
      `, [acc.num, acc.name, acc.email, hashedPassword, depMap[acc.dep], acc.pos, acc.role]);
    }
    console.log(
      `✓ ${accounts.length} akun dibuat (1 admin + ${EMPLOYEES.length} guru & tendik). ` +
      `Kata sandi awal semua akun: ${DEFAULT_PASSWORD}`
    );

    // Contoh absensi hari ini agar layar TV langsung berisi data saat demo
    if (String(process.env.SEED_SAMPLE_ATTENDANCE ?? 'true').toLowerCase() !== 'false') {
      const empRes = await db.query(
        'SELECT id, employee_number FROM employees WHERE role = $1',
        ['EMPLOYEE']
      );
      const todayStr = getLocalDateString();
      let created = 0;

      for (const sample of SAMPLE_ATTENDANCE) {
        const emp = empRes.rows.find(e => e.employee_number === sample.num);
        if (!emp) continue;

        const status = sample.time <= config.checkInLimit ? 'ON_TIME' : 'LATE';

        await db.query(`
          INSERT INTO attendance (employee_id, attendance_date, check_in_time, check_in_status)
          VALUES ($1, $2, $3, $4)
        `, [emp.id, todayStr, sample.time, status]);
        created += 1;
      }
      console.log(`✓ Contoh absensi hari ini (${created} orang) berhasil disemai.`);
    }
  } else {
    console.log('ℹ Data seeder sudah tersedia sebelumnya.');
  }

  // Tandai setiap penetapan awal secara terpisah agar hak yang dicabut
  // tidak diberikan kembali saat migrasi berikutnya.
  const assignments = [
    ['025/SPALFASS', 'Andhika Sholehudin Dewantara, S.Sos.', 'SUPER_ADMIN'],
    ['001/SPALFASS', "Muhammad Ma'ruf, M.Pd.", 'ADMIN'],
    ['002/SPALFASS', 'Arik Indrayani, S.Si, M.Pd.', 'ADMIN'],
    ['003/SPALFASS', 'Ahmad Farhan Ahshoni, S.Pd.', 'ADMIN'],
    ['004/SPALFASS', 'Imam Hanafi, M.Pd.', 'ADMIN']
  ];
  for (const [number, name, access] of assignments) {
    const key = `initial_admin_access_v1:${number}`;
    const done = await db.query('SELECT name FROM access_migrations WHERE name = $1', [key]);
    if (done.rows.length) continue;
    const match = await db.query("SELECT id FROM employees WHERE UPPER(employee_number) = UPPER($1) AND LOWER(TRIM(name)) = LOWER(TRIM($2)) AND role = 'EMPLOYEE'", [number, name]);
    if (!match.rows.length) continue;
    await db.query('UPDATE employees SET admin_access = $1 WHERE id = $2 AND admin_access IS NULL', [access, match.rows[0].id]);
    await db.query('INSERT INTO access_migrations (name) VALUES ($1) ON CONFLICT DO NOTHING', [key]);
  }

  // Akun khusus simulasi: tetapkan kata sandi awal sekali saja.
  const demoKey = 'simulation_account_password_v1';
  const demoDone = await db.query('SELECT name FROM access_migrations WHERE name=$1', [demoKey]);
  if (!demoDone.rows.length) {
    const demoHash = await bcrypt.hash('12345**', 12);
    await db.query(`INSERT INTO employees (employee_number, name, email, password_hash, position, role, status, registration_completed)
      SELECT $1::text, $2::text, $3::text, $4::text, $5::text, 'EMPLOYEE', 'ACTIVE', TRUE
      WHERE NOT EXISTS (SELECT 1 FROM employees WHERE LOWER(employee_number)=LOWER($1::text) OR LOWER(email)=LOWER($3::text))
      ON CONFLICT DO NOTHING`, ['SIMULASI/DEMO', 'Akun Simulasi', 'simulasi@demo.local', demoHash, 'Simulasi']);
    await db.query("UPDATE employees SET password_hash=$1, registration_completed=TRUE WHERE employee_number=$2 AND name=$3 AND email=$4", [demoHash, 'SIMULASI/DEMO', 'Akun Simulasi', 'simulasi@demo.local']);
    await db.query('INSERT INTO access_migrations (name) VALUES ($1) ON CONFLICT DO NOTHING', [demoKey]);
  }

  // Akses super admin untuk akun simulasi hanya diaktifkan secara eksplisit.
  if (process.env.ENABLE_SIMULATION_SUPER_ADMIN === 'true') {
    const accessKey = 'simulation_super_admin_v1';
    const applied = await db.query('SELECT name FROM access_migrations WHERE name=$1', [accessKey]);
    if (!applied.rows.length) {
      const result = await db.query("UPDATE employees SET admin_access='SUPER_ADMIN' WHERE employee_number=$1 AND name=$2 AND email=$3 AND role='EMPLOYEE' RETURNING id", ['SIMULASI/DEMO', 'Akun Simulasi', 'simulasi@demo.local']);
      if (result.rows.length) await db.query('INSERT INTO access_migrations (name) VALUES ($1) ON CONFLICT DO NOTHING', [accessKey]);
    }
  }

  console.log('--- Migrasi Selesai Sukses ---');
}

runMigration()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('Gagal migrasi database:', err);
    process.exit(1);
  });
