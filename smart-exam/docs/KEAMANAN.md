# Dokumentasi Arsitektur Keamanan Aplikasi

1. **Autentikasi & Manajemen Sesi**:
   - Hashing password menggunakan `password_hash()` (`scrypt` pada runtime Node.js preview) dan verifikasi `password_verify()`.
   - `session_regenerate_id(true)` dijalankan saat login berhasil untuk mencegah session fixation.
   - Cookie sesi menggunakan `HttpOnly`, `SameSite`, dan `Secure` ketika HTTPS aktif.
   - Rate limiting login memblokir percobaan gagal beruntun selama 5 menit setelah 5 kali kegagalan, disertai pencatatan `login_history`.
2. **Proteksi CSRF & XSS**:
   - Setiap permintaan `POST/PUT/PATCH/DELETE` wajib menyertakan header `X-CSRF-Token` yang diverifikasi dengan `hash_equals()`.
   - Seluruh output HTML di-escape menggunakan `htmlspecialchars(..., ENT_QUOTES, 'UTF-8')`.
3. **Database & Proteksi SQL Injection**:
   - Seluruh kueri menggunakan PDO prepared statements (`ATTR_EMULATE_PREPARES => false`) / parameterized queries.
4. **Otorisasi, RBAC & Anti-IDOR**:
   - Middleware memverifikasi sesi aktif di database dan memvalidasi role (`SUPER_ADMIN`, `GURU_PENGAWAS`, `SISWA`) di setiap endpoint.
   - Guru hanya dapat mengakses ujian/soal miliknya; Siswa hanya dapat mengakses ujian yang ditugaskan dan hasil miliknya sendiri setelah dipublikasikan.
5. **Keamanan Mesin Ujian**:
   - Kunci jawaban (`is_correct`) dan pembahasan internal (`internal_explanation`) tidak pernah dikirim ke browser siswa.
   - Urutan soal dan opsi diacak per percobaan dan disimpan di `attempt_questions` sehingga refresh halaman tetap konsisten.
   - Penilaian dilakukan di sisi server dalam transaksi database.
   - Kejadian browser (`visibilitychange`, `blur`, `fullscreenchange`) dibedakan dari gangguan jaringan (`offline`/`online`) dan dicatat ke `security_events` dengan ambang batas yang dapat dikonfigurasi.
