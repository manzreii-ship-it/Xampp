-- SMART EXAM - SMK PATRIOT 1 BEKASI
-- Non-Destructive Production Migration (003_production_sync.sql)
-- Aman dijalankan pada database produksi yang sudah memiliki akun SUPER_ADMIN.
-- Hanya menyinkronkan aset logo resmi SMK Patriot 1 Bekasi (.jpg) bila masih memakai default lama.

SET NAMES utf8mb4;

INSERT IGNORE INTO system_settings (setting_key, setting_value) VALUES
('logo_url', 'public/assets/images/logo-sekolah.jpg');

UPDATE system_settings
SET setting_value = 'public/assets/images/logo-sekolah.jpg'
WHERE setting_key = 'logo_url'
  AND (
    setting_value = 'public/assets/images/logo-placeholder.svg'
    OR setting_value = 'public/assets/images/logo-sekolah.png'
    OR setting_value = ''
  );

INSERT IGNORE INTO schema_migrations (version) VALUES ('003_production_sync');
