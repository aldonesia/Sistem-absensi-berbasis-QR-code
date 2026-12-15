/**
 * DATA AWAL (SEEDER) - SMP AL FALAH ASSALAM, TAHUN AJARAN 2026/2027
 * Sumber: "Data Base Guru & Tendik SMP Alfalah Assalam" (25 orang).
 *
 * Dipakai oleh db/migrate.js saat database masih kosong atau saat
 * `npm run reseed`. Untuk mengubah daftar, cukup edit berkas ini.
 */

// Kata sandi awal SEMUA akun (admin & pegawai). Ubah per-akun lewat
// Dashboard Admin > Pegawai > Reset Password.
export const DEFAULT_PASSWORD =
  process.env.SEED_DEFAULT_PASSWORD || 'password123';

// Departemen / unit
export const DEPARTMENTS = [
  { code: 'PIMPINAN', name: 'Pimpinan Sekolah' },
  { code: 'GURU', name: 'Tenaga Pengajar / Guru' },
  { code: 'TU', name: 'Tata Usaha & Administrasi' }
];

// Akun administrator (tidak termasuk dalam daftar guru & tendik)
export const ADMIN = {
  num: 'ADMIN01',
  name: 'Administrator',
  email: 'admin@company.com',
  dep: 'TU',
  pos: 'Admin Presensi'
};

// ID Number 001..025 -> dipakai sebagai NIP / NIK untuk login.
// Email hanya penanda (wajib & unik di database); ubah lewat Dashboard Admin
// jika pegawai ingin login memakai email sungguhan.
const STAFF = [
  ['001', "Muhammad Ma'ruf, M.Pd.", 'Kepala Sekolah'],
  ['002', 'Arik Indrayani, S.Si, M.Pd.', 'Wakil Kepala Sekolah Kurikulum'],
  ['003', 'Ahmad Farhan Ahshoni, S.Pd.', 'Wakil Kepala Sekolah Kesiswaan'],
  ['004', 'Imam Hanafi, M.Pd.', 'Wakil Kepala Sekolah Sarana Prasarana'],
  ['005', 'H. Ahmad Dakhoir, S.Ag., M.Pd.', "Koordinator Al Qur'an YPI Alfalah Assalam"],
  ['006', 'Siti Maftuchah, S.Pd.', 'Guru Bahasa Inggris'],
  ['007', 'Masfiyatul Ulfa, S.T.', 'Guru Ilmu Pengetahuan Alam'],
  ['008', 'Rinik Fauziyah, S.Pd.', 'Guru Ilmu Pengetahuan Sosial'],
  ['009', 'Zulfiah S, S.Pd.', 'Guru Bahasa Inggris'],
  ['010', 'Naini Agustin Ningtiyas, S.Pd.', 'Guru Seni Budaya'],
  ['011', 'Tri Pangestuti Rahayu, S.Pd.', 'Guru Bahasa Indonesia'],
  ['012', 'Eko Hari Purnomo, S.Pd.', 'Guru Ilmu Pengetahuan Alam'],
  ['013', 'Ainur Rochmah, S.Pd.', "Guru Baca Qur'an"],
  ['014', 'Muhammad Muhajir, S.Pd.I.', 'Guru Pendidikan Islam dan Budi Pekerti'],
  ['015', 'Aulia Bigguna, S.Pd.I.', 'Guru Bahasa Arab'],
  ['016', 'Inneke Kusheriyanti, S.Psi.', 'Guru Bimbingan Konseling'],
  ['017', 'Fatichatul Chasanah, S.Pd.I.', 'Guru Matematika'],
  ['018', 'Mauludiyah, S.H.I.', "Guru Baca Qur'an"],
  ['019', 'Tutty Salafiah, S.Pd.', "Guru Baca Qur'an"],
  ['020', 'Muhammad Amron Nadhif, S.Pd.', "Guru Baca Qur'an"],
  ['021', 'Muhammad Iqbal Bustanil Firdaus, S.Pd.', 'Guru Bahasa Indonesia'],
  ['022', 'Warindra Binggo Firdanam, S.Pd.', 'Guru PJOK'],
  ['023', 'Fina Rahmah, S.Pd.', "Guru Baca Qur'an"],
  ['024', 'Rahmat Fathul Aghfar S.Pd.', 'Guru Bahasa Jawa'],
  ['025', 'Andhika Sholehudin Dewantara, S.Sos.', 'Kepala Tata Usaha']
];

function departmentFor(position) {
  if (/^(Kepala Sekolah|Wakil Kepala Sekolah)/.test(position)) return 'PIMPINAN';
  if (/Tata Usaha/.test(position)) return 'TU';
  return 'GURU';
}

export const EMPLOYEES = STAFF.map(([id, name, pos]) => ({
  num: `${id}/SPALFASS`,
  name,
  email: `${id}@spalfass.local`,
  dep: departmentFor(pos),
  pos
}));

// Dua akun pegawai untuk tombol "Akun demo" di halaman login (login cepat).
// Jika diganti, sesuaikan juga tombolnya di public/login.html.
export const QUICK_LOGIN_EMPLOYEES = ['006/SPALFASS', '012/SPALFASS'];

// Contoh absensi hari ini agar layar TV langsung berisi data saat demo.
// Tidak diberikan ke akun login cepat supaya keduanya bisa mencoba scan.
// Nonaktifkan dengan SEED_SAMPLE_ATTENDANCE=false di .env.
// Status (tepat waktu / terlambat) dihitung dari CHECK_IN_LIMIT.
export const SAMPLE_ATTENDANCE = [
  { num: '001/SPALFASS', time: '06:41:14' },
  { num: '002/SPALFASS', time: '06:47:20' },
  { num: '003/SPALFASS', time: '06:52:35' },
  { num: '004/SPALFASS', time: '06:56:02' },
  { num: '005/SPALFASS', time: '06:58:50' },
  { num: '008/SPALFASS', time: '07:12:21' }
];
