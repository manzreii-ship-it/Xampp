-- SMART EXAM - SMK PATRIOT 1 BEKASI
-- Non-Destructive Production Migration (001_production_sync.sql)
-- Aman dijalankan pada database produksi yang sudah memiliki akun SUPER_ADMIN.
-- TIDAK menghapus data, TIDAK mereset tabel, dan TIDAK menimpa konfigurasi/akun yang sudah ada.

SET NAMES utf8mb4;
SET FOREIGN_KEY_CHECKS = 0;

CREATE TABLE IF NOT EXISTS schema_migrations (
  version VARCHAR(80) PRIMARY KEY,
  applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS login_rate_limits (
  rate_key VARCHAR(180) PRIMARY KEY,
  attempt_count INT UNSIGNED NOT NULL DEFAULT 0,
  first_attempt_at DATETIME NOT NULL,
  locked_until DATETIME NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO roles (code, name, description) VALUES
('SUPER_ADMIN', 'Super Administrator', 'Kendali penuh terhadap seluruh sistem SMART EXAM SMK PATRIOT 1 BEKASI'),
('GURU_PENGAWAS', 'Guru & Pengawas Ujian', 'Mengelola bank soal, ujian, peserta, monitoring, dan penilaian'),
('SISWA', 'Siswa Peserta Ujian', 'Mengakses jadwal, ujian, dan hasil ujian milik sendiri');

INSERT IGNORE INTO departments (code, name, description) VALUES
('TKJ', 'Teknik Komputer dan Jaringan', 'Kompetensi Keahlian TKJ SMK Patriot 1 Bekasi'),
('TKR', 'Teknik Kendaraan Ringan', 'Kompetensi Keahlian TKR SMK Patriot 1 Bekasi'),
('TP', 'Teknik Pemesinan', 'Kompetensi Keahlian TP SMK Patriot 1 Bekasi'),
('TITL', 'Teknik Instalasi Tenaga Listrik', 'Kompetensi Keahlian TITL SMK Patriot 1 Bekasi');

INSERT IGNORE INTO academic_years (id, name, is_active) VALUES (1, '2026/2027', 1);
INSERT IGNORE INTO semesters (academic_year_id, name, is_active) VALUES
(1, 'Ganjil', 1),
(1, 'Genap', 0);

INSERT IGNORE INTO system_settings (setting_key, setting_value) VALUES
('school_name', 'SMK PATRIOT 1 BEKASI'),
('app_name', 'SMART EXAM'),
('school_address', 'Jl. Kalibaru Timur No. 1, Medan Satria, Kota Bekasi, Jawa Barat'),
('school_npsn', '20223112'),
('logo_url', 'public/assets/images/logo-placeholder.svg'),
('warning_threshold_1', '1'),
('warning_threshold_2', '2'),
('warning_threshold_3', '3'),
('polling_interval_sec', '5'),
('session_timeout_minutes', '180'),
('exam_rules_text', '1. Pastikan koneksi internet stabil.\n2. Dilarang membuka tab lain atau keluar dari mode layar penuh.\n3. Perpindahan tab tercatat untuk ditinjau Pengawas.\n4. Jawaban tersimpan otomatis dan dikumpulkan otomatis saat waktu habis.');

INSERT IGNORE INTO schema_migrations (version) VALUES ('001_production_sync');

SET FOREIGN_KEY_CHECKS = 1;
