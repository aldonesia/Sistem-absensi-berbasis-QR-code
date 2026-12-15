# Catatan: data Guru & Tendik SMP Alfalah Assalam

Salin semua file di zip ini ke proyek (timpa file lama, struktur folder sama).
Tidak ada dependensi baru dan tidak ada perubahan skema database.

## File BARU
- db/seed_data.js   -> daftar 25 guru & tendik (edit di sini jika ada perubahan)

## File DIUBAH
- db/migrate.js, package.json, .env.example
- src/services/authService.js  (login tidak sensitif huruf besar/kecil)
- public/login.html, public/admin.html
- tests/integration_test.js, readme.md

## PENTING: seeder hanya jalan pada database KOSONG
Jika database Anda sudah berisi data dummy lama, jalankan sekali:
    npm run reseed
(Docker: docker compose exec absensi npm run reseed)
Perintah ini MENGHAPUS semua pegawai, absensi, izin, sesi, dan audit log,
lalu mengisi ulang dengan data baru. Tanpa ini, data dummy lama tetap ada.

## Isi data
- 1 admin + 25 guru & tendik (sesuai PDF). Semua kata sandi awal: password123
  (ubah default lewat SEED_DEFAULT_PASSWORD di .env sebelum database dibuat,
   atau per akun lewat Dashboard Admin > Pegawai > Reset Password).
- Login memakai ID Number, mis. 006/SPALFASS (huruf besar/kecil bebas), atau email.
- Email guru/tendik hanya penanda: 001@spalfass.local ... 025@spalfass.local
  (data sumber tidak memuat email). Ubah lewat Dashboard Admin > Pegawai > Edit.
- Departemen: Pimpinan Sekolah (4), Tenaga Pengajar / Guru (20), Tata Usaha & Administrasi.
- Akun demo (login cepat): Administrator (admin@company.com),
  Siti Maftuchah (006/SPALFASS), Eko Hari Purnomo (012/SPALFASS).
  Keduanya belum absen hari ini sehingga bisa mencoba scan.
- Contoh absensi hari ini untuk layar TV (6 orang): matikan dengan
  SEED_SAMPLE_ATTENDANCE=false di .env.

## Tambahan: NIK / username mengikuti file (001/SPALFASS)
NIK = ID Number persis seperti di file, dan itu juga username login.
- Contoh di layar login dan form Tambah Pegawai diganti ke format baru
  (001/SPALFASS), bukan EMP001 / EMP007 lagi.
- NIK dianggap sama walau huruf besar/kecil berbeda (026/spalfass = 026/SPALFASS)
  agar tidak ada dua akun yang bentrok saat login. Berlaku juga terhadap akun admin.
- Tes baru: Test 12b (NIK duplikat beda huruf ditolak). Total 33 tes lulus.
- Ekspor ZIP laporan sudah aman untuk NIK bergaris miring (/ diganti _ pada nama file).

## Perbaikan: reseed di Docker merusak database (WAJIB BACA)
Database aplikasi tertanam di dalam proses server dan hanya boleh dibuka SATU proses.
Menjalankan `docker compose exec absensi npm run reseed` saat server hidup (cara yang
sebelumnya saya sarankan) terbukti MERUSAK database: login gagal untuk semua password.
- db/migrate.js kini menolak berjalan selama server aktif (pengaman otomatis).
- Cara yang benar untuk mengganti data dummy di Docker:
      docker compose down -v
      docker compose up -d --build
  (data lama dihapus, lalu seeder mengisi data guru & tendik otomatis).
  Tanpa menghapus volume:  docker compose down
                           docker compose run --rm absensi npm run reseed
                           docker compose up -d
- Jika database Anda sudah terlanjur dijalankan dengan cara lama, anggap rusak: pakai
  `docker compose down -v` di atas.
- readme.md bagian 9 sudah diperbarui.

## Fitur: ZIP laporan PDF per pegawai
Sebelumnya hanya bisa mengunduh ZIP semua pegawai. Sekarang di bagian "Rekap bulanan":
1. Dropdown "Pegawai": pilih satu pegawai, tabel menampilkan pegawai itu saja, dan tombol
   menjadi "Unduh ZIP pegawai terpilih". Pilih "Semua pegawai" untuk ZIP semuanya.
2. Tombol "ZIP" pada setiap baris tabel rekap: unduh langsung laporan pegawai di baris itu.
3. Tombol "Laporan ZIP per pegawai" di toolbar kini menggulir ke bagian rekap dan
   memfokuskan dropdown pegawai.
- Nama file: laporan-kehadiran-2026-12-006_SPALFASS_Siti Maftuchah, S.Pd.zip
- Endpoint /api/admin/attendance/monthly menerima parameter employeeId.
- File berubah: src/routes/admin.js, public/admin.html, public/js/admin.js,
  public/css/admin.css, tests/integration_test.js (Test 12a). Total 34 tes lulus.
