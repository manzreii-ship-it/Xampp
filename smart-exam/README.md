# SMART EXAM — SMK PATRIOT 1 BEKASI

Sistem Manajemen Ujian Sekolah Mandiri berbasis **PHP 8.2 + PDO + MySQL/MariaDB** yang dirancang khusus untuk **SMK PATRIOT 1 BEKASI** dan kompatibel penuh dengan shared hosting **InfinityFree**.

## Role Pengguna (Eksklusif 3 Role)
1. **SUPER_ADMIN**: Kendali penuh manajemen sekolah, guru/pengawas, siswa, kelas, jurusan (TKJ, TKR, TP, TITL, dapat ditambah/diedit), mata pelajaran, tahun ajaran, semester, ujian, monitoring, bank soal, hasil ujian, security logs, audit logs, pengaturan, logo resmi, migrasi, dan backup/restore database.
2. **GURU_PENGAWAS**: Mengelola bank soal (**Pilihan Ganda** dengan gambar soal, gambar pilihan A–E, & rumus matematika; **PG Kompleks**; **Esai**; **Benar / Salah**; serta **Tabel Benar / Salah** multi-baris), **Import/Export Excel (`.xlsx`) & Word (`.docx`)** dengan pratinjau & edit interaktif sebelum simpan permanen, membuat & menjadwalkan ujian, memantau ujian secara real-time via AJAX polling, meninjau peringatan browser, dan melakukan penilaian esai.
3. **SISWA**: Mengakses jadwal ujian, memulai ujian dengan token dan konfirmasi peraturan, mengerjakan seluruh jenis soal termasuk tabel interaktif Benar/Salah dengan pengacakan per percobaan, autosave, timer server, logout terkonfirmasi, dan melihat hasil ujian yang telah dipublikasikan.

## Struktur Direktori
- `app/config/` — Konfigurasi database & aplikasi (`config.example.php`)
- `app/core/` — PDO Database (`Asia/Jakarta`), Security (CSRF, password_hash, rate limiting), AuthMiddleware, Migrator, AuditLogger
- `app/services/` — `ExamEngineService`, `DocumentService` (`.xlsx`/`.docx` template, validasi, preview, export), dan `BackupService`
- `api/` — Endpoint JSON terautentikasi & terotorisasi (`admin.php`, `teacher.php`, `student.php`, `monitoring.php`, `auth.php`, `backup.php`)
- `modules/` — Portal `super-admin`, `guru-pengawas`, dan `siswa`
- `database/` — `schema.sql`, `seed.sql`, serta migrasi non-destruktif `migrations/001..004_production_sync.sql`
- `installer/` — Web installer satu kali untuk bootstrap `SUPER_ADMIN` pertama
- `public/assets/` — CSS, JS, dan logo resmi sekolah (`public/assets/images/logo-sekolah.jpg`)
- `vendor/` — Library PHP terbundel (**PhpSpreadsheet 2.4.10** & **PHPWord 1.4.0** beserta PSR/ZipStream dependencies, siap unggah ke InfinityFree tanpa Composer)
- `storage/` — Direktori privat untuk backup, log, dan lock installer (terlindungi `.htaccess`)

## Dokumentasi Lengkap
- `docs/INSTALASI.md`
- `docs/DEPLOYMENT_INFINITYFREE.md`
- `docs/UPGRADE_INFINITYFREE.md`
- `docs/SUPER_ADMIN_SETUP.md`
- `docs/BACKUP_RESTORE.md`
- `docs/KEAMANAN.md`
- `docs/TESTING_REPORT.md`
