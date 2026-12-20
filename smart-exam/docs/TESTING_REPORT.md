# Laporan Pengujian & Audit Sistem — SMART EXAM SMK PATRIOT 1 BEKASI

**Transparansi Lingkungan Pengujian**:
Container build di lingkungan ini menjalankan **Node.js 22 + Python 3** dan **tidak memiliki binary CLI `php` maupun daemon `mysql`**. Seluruh hasil pengujian dipisahkan secara ketat dan jujur menjadi `PASS`, `FAIL`, `SKIPPED`, dan `NOT TESTED`.

## 1. Ringkasan Pembaruan Perbaikan Import Excel
1. **Perbaikan Inti Backend `DocumentService.php` (Single Source of Truth + Multi-Engine)**:
   - **Deteksi Baris Header Fleksibel (Baris 1–50)**: Mendeteksi otomatis baris header pada urutan kolom apa saja sehingga struktur template dengan baris judul/keterangan + baris kosong di atas header (seperti `Bank_Soal_TKJ_Kelas_10.xlsx`: Baris 1 judul, Baris 2 keterangan, Baris 3 kosong, **Baris 4 header**, **Baris 5–34 = 30 data soal**) maupun template baru (header Baris 1) langsung terbaca tanpa mengubah file Excel pengguna.
   - **Abaikan Worksheet Panduan (`Panduan Format`)**: Worksheet panduan/petunjuk (`panduan_format`, `panduan`, `petunjuk`, `instruksi`, `guide`) dilewati saat memindai sheet soal dan hanya membaca worksheet soal (`Template Bank Soal` atau sheet aktif non-panduan).
   - **Dua Lapisan Pembaca `.xlsx` (PhpSpreadsheet + Fallback DOM/XML OOXML)**: Reader utama memakai `PhpSpreadsheet` (`Xlsx`, `setReadDataOnly(true)`). Jika host mengembalikan error atau gagal menemukan header pada workbook dengan struktur XML tertentu, sistem otomatis beralih ke pembaca OOXML `ZipArchive + DOMDocument/DOMXPath` yang aman terhadap prefix namespace XML dan tetap mempertahankan nomor baris Excel asli (1-based) secara presisi.
   - **Normalisasi Header & Pencocokan Mapel**: Menghapus UTF-8/16 BOM, karakter Unicode tersembunyi (`\u200B`, `\uFEFF`, `\p{Cf}`), NBSP (`\xC2\xA0`), spasi ganda, tab, line break, dan tanda `*:` serta mencocokkan mata pelajaran secara fleksibel (nama, kode, format `Nama (KODE)`, serta fallback ke default dropdown jika dipilih guru).
   - **Diagnostik Server Aman (`storage/logs/excel_import.log`)**: Mencatat jumlah & nama worksheet, sheet panduan yang dilewati, baris header yang ditemukan, daftar kolom yang terbaca, jumlah baris data, valid/tidak valid/duplikat, serta penyebab kegagalan tiap baris tanpa menulis SQL, kredensial, ataupun konfigurasi sensitif.
2. **Keamanan Commit & Preview UI (`api/teacher.php`, `public/assets/js/teacher-portal.js`)**:
   - Memverifikasi relasi `subject_id` aktif sebelum menulis DB, memblokir duplikat, mempertahankan seluruh soal lama, serta membungkus commit ke dalam transaksi DB dengan `rollBack()` otomatis saat gagal.
   - Preview interaktif menampilkan `Total Soal`, `Valid`, `Tidak Valid`, `Duplikat`, nama sheet + nomor baris header, jenis soal, mata pelajaran, pertanyaan, opsi jawaban, kunci jawaban, poin, nomor baris Excel tiap kesalahan, serta tombol `[BATAL]` dan `[KONFIRMASI IMPORT]`.

## 2. Matriks Status Pengujian

| No | Skenario Pengujian | Lingkungan / Metode | Status |
| :--- | :--- | :--- | :--- |
| 1 | Bank Soal: tambah, edit, hapus PG (+ gambar opsi & rumus), B/S, Tabel B/S, Esai | Live Preview Node/SQLite (`tests/run_isolated_tests.mjs`) | **PASS** |
| 2 | Ruang Ujian Siswa: render 4 jenis soal, autosave, pemulihan sesi refresh, proteksi kunci jawaban | Live Preview (`tests/run_isolated_tests.mjs`) | **PASS** |
| 3 | Monitoring real-time & penilaian manual esai + hitung ulang nilai | Live Preview (`tests/run_isolated_tests.mjs`) | **PASS** |
| 4 | Validasi sintaks seluruh JS (`node --check`), parity endpoint `teacher-portal.js` ↔ `api/teacher.php`, cek tag PHP | Audit statis Python + `node --check` | **PASS** |
| 5 | Logo resmi SMK PATRIOT 1 BEKASI utuh byte-for-byte (`IMG-20261219-WA0003`) | Verifikasi hash SHA-256 (`85b03acf...`) | **PASS** |
| 6 | Arsip produksi `SMART-EXAM-SMK-PATRIOT-1-BEKASI.zip` valid, berisi `vendor/`, bebas kredensial/cache, endpoint download `application/zip` | `zipfile.testzip()` + HTTP `/download/...` (`PK` header) | **PASS** |
| 7 | Skenario file `Bank_Soal_TKJ_Kelas_10.xlsx` (Sheet `Template Bank Soal`, abaikan `Panduan Format`, deteksi header baris 4, baca 30 soal baris 5–34, 5 jenis soal, preview, konfirmasi, simpan ke MySQL) | Skrip `tests/run_excel_import_tests.php` + Audit `DocumentService.php` | **NOT TESTED** *(butuh runtime PHP 8.2 + MySQL hosting produksi)* |
| 8 | Download Template Excel -> langsung diisi & diimpor kembali + uji header spasi/kapitalisasi/urutan kolom acak/BOM/baris judul tambahan/sheet kosong/file rusak/tanpa kolom wajib/data tidak lengkap/esai tanpa A–E | Skrip `tests/run_excel_import_tests.php` | **NOT TESTED** *(butuh runtime PHP 8.2 + ZipArchive/PhpSpreadsheet)* |
| 9 | Eksekusi CLI `php -l` dan `php smart-exam/tests/run_tests.php` + `php smart-exam/tests/run_excel_import_tests.php` | CLI sandbox | **SKIPPED** *(binary `php` & `mysql` tidak terpasang di container)* |

## 3. Panduan Uji Cepat di Server PHP 8.2 / InfinityFree
1. Ekstrak ulang isi folder `smart-exam/` dari arsip `SMART-EXAM-SMK-PATRIOT-1-BEKASI.zip` ke hosting (tanpa menimpa `app/config/config.php`, `storage/install.lock`, maupun database MySQL).
2. Login sebagai Guru/Pengawas atau Super Admin, buka **Bank Soal → IMPORT EXCEL**, lalu unggah file `Bank_Soal_TKJ_Kelas_10.xlsx`.
3. Periksa layar preview menampilkan `Sheet: Template Bank Soal (Header Baris 4)`, 30 soal dari baris 5–34, lalu klik `KONFIRMASI IMPORT`.
4. Jika muncul kendala pada file tertentu, periksa file log aman di `smart-exam/storage/logs/excel_import.log`.
