# Panduan Deployment di InfinityFree Shared Hosting

Aplikasi ini dirancang tanpa Node.js, tanpa Redis, tanpa WebSocket daemon, dan tanpa `exec()`/`mysqldump` sehingga berjalan lancar di InfinityFree.

## Langkah Deployment InfinityFree
1. **Buat Akun & Database MySQL**:
   - Masuk ke **InfinityFree Client Area -> Control Panel (VistaPanel)**.
   - Buka menu **MySQL Databases**, buat database baru (mis. `if0_12345678_smart_exam`).
   - Catat **MySQL Hostname** (mis. `sql211.infinityfree.com`), **Username**, **Password**, dan **Database Name**.
2. **Upload File Project**:
   - Gunakan File Manager atau FileZilla FTP menuju folder `/htdocs/`.
   - Unggah seluruh isi folder `smart-exam/` ke `/htdocs/`.
   - Pastikan file `.htaccess` ikut terunggah di `/htdocs/.htaccess`.
3. **Verifikasi Izin Folder**:
   - Pastikan folder `app/config/`, `storage/`, `storage/backups/`, dan `public/uploads/` dapat ditulis (`chmod 755` atau `750`).
4. **Jalankan Web Installer**:
   - Akses `http://subdomain-anda.infinityfreeapp.com/installer/index.php`.
   - Masukkan kredensial MySQL InfinityFree dan buat akun `SUPER_ADMIN` pertama.
5. **Pengaturan Polling Shared Hosting**:
   - Default interval AJAX polling monitoring adalah **5 detik** (dapat dinaikkan menjadi 8–10 detik di **Super Admin -> Pengaturan** jika peserta ujian serentak sangat padat agar hemat CPU/entry process InfinityFree).
6. **Aktifkan SSL/HTTPS**:
   - Gunakan Cloudflare atau InfinityFree Free SSL agar cookie sesi otomatis menggunakan flag `Secure`.
