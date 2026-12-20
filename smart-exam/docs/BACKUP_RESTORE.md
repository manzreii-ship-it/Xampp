# Dokumentasi Backup & Pemulihan Database

## Arsitektur Backup Aman
- File backup tidak pernah disimpan di dalam folder `public/` sehingga tidak dapat diakses langsung melalui URL.
- Seluruh file SQL backup disimpan di direktori privat `storage/backups/` yang diblokir oleh `.htaccess`.
- Hanya pengguna dengan role **SUPER_ADMIN** yang diizinkan membuat, mengunduh, melihat riwayat, dan memulihkan backup.

## Membuat & Mengunduh Backup
1. Masuk sebagai `SUPER_ADMIN` -> buka menu **Backup Database**.
2. Klik **Buat Backup Sekarang**. `BackupService` akan mengekspor seluruh struktur tabel dan baris data menggunakan PDO (tanpa memerlukan akses shell `mysqldump`).
3. Metadata backup (nama file, ukuran, timestamp server, status, pembuat) dicatat ke tabel `backups_metadata` dan `audit_logs`.
4. Gunakan tombol **Unduh** untuk menyimpan salinan arsip ke komputer sekolah.

## Memulihkan (Restore) Database
1. Pilih titik backup pada tabel riwayat dan klik **Pulihkan**.
2. Konfirmasi pada modal dialog. Sistem memulihkan tabel secara berurutan dengan menonaktifkan sementara pemeriksaan foreign key lalu mengaktifkannya kembali setelah selesai, serta mencatat tindakan di `audit_logs`.
