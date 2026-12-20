-- SMART EXAM - SMK PATRIOT 1 BEKASI
-- Non-Destructive Production Migration (004_production_sync.sql)
-- Menambahkan dukungan penuh:
--   1. Jenis soal baru: TABEL BENAR / SALAH ('true_false_table')
--   2. Gambar untuk setiap pilihan jawaban (question_options.media_url)
--   3. Penyimpanan jawaban baris tabel benar/salah siswa (student_answers.table_answers_json)
-- Aman dijalankan pada database produksi yang sudah memiliki akun SUPER_ADMIN & data ujian.

SET NAMES utf8mb4;

ALTER TABLE questions
  MODIFY COLUMN question_type ENUM('multiple_choice', 'complex_multiple_choice', 'true_false', 'true_false_table', 'essay') NOT NULL;

ALTER TABLE question_options
  ADD COLUMN media_url VARCHAR(255) NULL AFTER option_text;

ALTER TABLE student_answers
  ADD COLUMN table_answers_json TEXT NULL AFTER selected_option_ids_json;

INSERT IGNORE INTO schema_migrations (version) VALUES ('004_production_sync');
