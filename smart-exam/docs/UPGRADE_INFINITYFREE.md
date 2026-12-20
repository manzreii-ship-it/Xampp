# Panduan Upgrade Non-Destruktif di InfinityFree — SMART EXAM SMK PATRIOT 1 BEKASI

Gunakan panduan ini jika Anda **sudah memasang** SMART EXAM di hosting InfinityFree dan ingin memperbarui sistem (termasuk Bank Soal 4+ tipe termasuk **Tabel Benar/Salah**, gambar per pilihan jawaban A–E, **Import/Export Excel `.xlsx` & Word `.docx`** dengan pratinjau interaktif, Ruang Ujian Siswa terproteksi kunci, Logout anti-cache Guru & Siswa, sinkronisasi `Asia/Jakarta` `+07:00`, dan logo resmi SMK PATRIOT 1 BEKASI) **tanpa menghapus database, soal, siswa, guru, atau akun `SUPER_ADMIN` yang sudah ada**.

## Prinsip Keamanan Upgrade
- **JANGAN menghapus atau menimpa** `app/config/config.php` di server.
- **JANGAN menghapus** `storage/install.lock` dan **JANGAN menjalankan ulang** `installer/index.php`.
- **JANGAN mengimpor ulang `database/schema.sql` dengan opsi DROP**. Seluruh database lama, siswa, guru, kelas, jurusan, ujian, dan akun `SUPER_ADMIN` tetap utuh.

## Langkah Upgrade (Melalui File Manager / FTP InfinityFree)
1. Unduh dan ekstrak `SMART-EXAM-SMK-PATRIOT-1-BEKASI.zip` di perangkat Anda.
2. Pastikan di dalam hasil ekstrak **TIDAK** ada file `app/config/config.php` atau `storage/install.lock`.
3. Unggah & timpa folder berikut ke direktori web (`htdocs/` atau subfolder SMART EXAM) Anda:
   - `api/`
   - `app/` (tidak menimpa `app/config/config.php` karena ZIP hanya menyertakan `config.example.php`)
   - `database/` (menyertakan migrasi non-destruktif `migrations/001..004_production_sync.sql`)
   - `modules/`
   - `public/` (termasuk `public/assets/images/logo-sekolah.jpg`, `app.css`, `app.js`, `admin-portal.js`, `teacher-portal.js`, `student-portal.js`, `exam-engine.js`)
   - `vendor/` (**wajib diunggah**: berisi PhpSpreadsheet & PHPWord siap pakai tanpa perlu menjalankan Composer di hosting)
   - `index.php`, `login.php`, `logout.php`, `.htaccess`
4. Buka halaman login dan masuk menggunakan akun yang sudah ada (`SUPER_ADMIN`, `GURU_PENGAWAS`, atau `SISWA`).
5. Seluruh aset CSS/JS/Logo otomatis memakai parameter versi `?v=<filemtime>` (`Security::assetUrl`), sehingga browser langsung memuat tampilan baru tanpa tertahan cache lama.
6. Saat pertama kali diakses setelah update, `app/core/Migrator.php` otomatis menjalankan migrasi non-destruktif hingga `004_production_sync.sql`:
   - Menambahkan tipe `true_false_table` ke `questions.question_type` (via `ALTER TABLE ... MODIFY COLUMN`).
   - Menambahkan kolom `question_options.media_url` untuk upload gambar pilihan A–E.
   - Menambahkan kolom `student_answers.table_answers_json` untuk penyimpanan otomatis jawaban Tabel Benar/Salah.
7. Anda dapat memeriksa status migrasi aktif di menu **D. Sistem → Backup & Migrasi** pada portal `SUPER_ADMIN`.
8. **Checklist Ekstensi PHP Hosting** (untuk fitur Excel/Word `.xlsx`/`.docx`): pastikan ekstensi `pdo_mysql`, `zip` (`ZipArchive`), `xml`, `dom`, `gd` (opsional untuk menyisipkan logo di Excel/Word), `mbstring`, dan `fileinfo` aktif di panel PHP hosting InfinityFree. Jika `gd` tidak aktif, sistem mengekspor header teks resmi sekolah secara otomatis tanpa crash.
9. Detail error aman tercatat di `storage/logs/app.log` (terlindungi `.htaccess` agar tidak dapat dibuka langsung via browser).
