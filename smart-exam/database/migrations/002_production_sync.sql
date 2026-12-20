-- SMART EXAM - SMK PATRIOT 1 BEKASI
-- Non-Destructive Production Migration (002_production_sync.sql)
-- Aman dijalankan pada database produksi yang sudah memiliki akun SUPER_ADMIN.
-- Hanya menyinkronkan aset logo resmi jika masih menggunakan placeholder, tanpa menghapus/mengubah data akun.

SET NAMES utf8mb4;

INSERT IGNORE INTO system_settings (setting_key, setting_value) VALUES
('logo_url', 'public/assets/images/logo-sekolah.png');

UPDATE system_settings
SET setting_value = 'public/assets/images/logo-sekolah.png'
WHERE setting_key = 'logo_url'
  AND (setting_value = 'public/assets/images/logo-placeholder.svg' OR setting_value = '');

INSERT IGNORE INTO schema_migrations (version) VALUES ('002_production_sync');
