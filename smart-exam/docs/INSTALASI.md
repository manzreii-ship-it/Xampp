# Panduan Instalasi — SMART EXAM SMK PATRIOT 1 BEKASI

## Prasyarat Server
- PHP 8.2 (atau minimal PHP 8.1) dengan ekstensi `pdo_mysql`, `json`, `mbstring`, `fileinfo`.
- MySQL 5.7+ / MySQL 8.0+ atau MariaDB 10.4+.
- Web server Apache dengan `mod_rewrite` aktif (untuk perlindungan `.htaccess`).

## Langkah Instalasi
1. Ekstrak seluruh isi file ZIP ke root direktori web (`htdocs/` pada InfinityFree atau `public_html/` pada cPanel).
2. Pastikan file `public/assets/images/logo-placeholder.svg` (atau logo resmi asli sekolah yang Anda unggah melalui menu Pengaturan) tersedia.
3. Buat database MySQL kosong melalui panel hosting.
4. Buka browser dan akses `https://domain-anda.com/installer/index.php`.
5. Masukkan kredensial database (`Host`, `Database`, `Username`, `Password`) serta tentukan akun **SUPER_ADMIN pertama** beserta password kuat (minimal 8 karakter).
6. Klik **Pasang Sistem & Kunci Installer**. Sistem otomatis membuat 26+ tabel, mengisi data awal jurusan & tahun ajaran, membuat akun `SUPER_ADMIN`, menulis `app/config/config.php`, dan mengunci installer dengan `storage/install.lock`.
7. Login melalui `/login.php` dan unggah file logo asli sekolah pada menu **Pengaturan**.
