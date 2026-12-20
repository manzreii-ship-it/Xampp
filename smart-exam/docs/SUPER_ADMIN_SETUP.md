# Dokumentasi Pembuatan & Penguncian SUPER_ADMIN Pertama

1. **Tanpa Password Default**: Aplikasi tidak menyertakan password bawaan atau akun backdoor untuk `SUPER_ADMIN`.
2. **Proses Bootstrap Satu Kali**:
   - Sebelum `SUPER_ADMIN` pertama dibuat, sistem mengarahkan ke `/installer/index.php` (atau layar Bootstrap pada aplikasi live).
   - Server memvalidasi username (>= 4 karakter) dan password (>= 8 karakter) lalu menyimpannya dengan `password_hash(..., PASSWORD_DEFAULT)`.
3. **Penguncian Permanen**:
   - Setelah berhasil, installer menuliskan file `storage/install.lock` dan menyetel `bootstrap_locked = 1` di tabel `system_settings`.
   - Setiap akses ulang ke `/installer/index.php` akan ditolak dengan HTTP `403 Forbidden`.
   - Sebagai langkah pengamanan tambahan setelah instalasi selesai di produksi, Anda dapat menghapus folder `installer/` dari server.
4. **Anti-Eskalasi Role**:
   - Tidak ada halaman registrasi publik untuk `SUPER_ADMIN`.
   - Penambahan Guru/Pengawas dan Siswa hanya dapat dilakukan oleh `SUPER_ADMIN` yang terautentikasi.
