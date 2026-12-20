import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const DATA_DIR = path.resolve(process.cwd(), 'storage', 'data');
const BACKUP_DIR = path.resolve(process.cwd(), 'storage', 'backups');
const UPLOAD_DIR = path.resolve(process.cwd(), 'storage', 'uploads');

for (const dir of [DATA_DIR, BACKUP_DIR, UPLOAD_DIR]) {
  fs.mkdirSync(dir, { recursive: true });
}

export const DB_PATH = process.env.SMART_EXAM_DB_PATH
  ? path.resolve(process.env.SMART_EXAM_DB_PATH)
  : path.join(DATA_DIR, 'smart_exam.sqlite');
export const BACKUPS_PATH = BACKUP_DIR;
export const UPLOADS_PATH = UPLOAD_DIR;

export const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

export function initDatabase(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS roles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE CHECK (code IN ('SUPER_ADMIN', 'GURU_PENGAWAS', 'SISWA')),
      name TEXT NOT NULL,
      description TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      role_id INTEGER NOT NULL REFERENCES roles(id) ON DELETE RESTRICT,
      username TEXT NOT NULL UNIQUE,
      email TEXT UNIQUE,
      password_hash TEXT NOT NULL,
      full_name TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
      last_login_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS departments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      description TEXT,
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS academic_years (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      is_active INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS semesters (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      academic_year_id INTEGER NOT NULL REFERENCES academic_years(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(academic_year_id, name)
    );

    CREATE TABLE IF NOT EXISTS classes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      department_id INTEGER NOT NULL REFERENCES departments(id) ON DELETE RESTRICT,
      academic_year_id INTEGER REFERENCES academic_years(id) ON DELETE SET NULL,
      name TEXT NOT NULL UNIQUE,
      grade_level TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS teachers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
      nip TEXT UNIQUE,
      phone TEXT,
      specialization TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS students (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
      nis TEXT NOT NULL UNIQUE,
      gender TEXT NOT NULL CHECK (gender IN ('L', 'P')),
      class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE RESTRICT,
      department_id INTEGER NOT NULL REFERENCES departments(id) ON DELETE RESTRICT,
      academic_year_id INTEGER NOT NULL REFERENCES academic_years(id) ON DELETE RESTRICT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS subjects (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      teacher_id INTEGER REFERENCES teachers(id) ON DELETE SET NULL,
      class_id INTEGER REFERENCES classes(id) ON DELETE SET NULL,
      department_id INTEGER REFERENCES departments(id) ON DELETE SET NULL,
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS exams (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      description TEXT,
      subject_id INTEGER NOT NULL REFERENCES subjects(id) ON DELETE RESTRICT,
      class_id INTEGER REFERENCES classes(id) ON DELETE SET NULL,
      department_id INTEGER REFERENCES departments(id) ON DELETE SET NULL,
      teacher_id INTEGER NOT NULL REFERENCES teachers(id) ON DELETE RESTRICT,
      academic_year_id INTEGER REFERENCES academic_years(id) ON DELETE SET NULL,
      semester_id INTEGER REFERENCES semesters(id) ON DELETE SET NULL,
      duration_minutes INTEGER NOT NULL DEFAULT 60,
      question_limit INTEGER NOT NULL DEFAULT 20,
      exam_token TEXT NOT NULL,
      max_attempts INTEGER NOT NULL DEFAULT 1,
      shuffle_questions INTEGER NOT NULL DEFAULT 1,
      shuffle_options INTEGER NOT NULL DEFAULT 1,
      allow_navigation INTEGER NOT NULL DEFAULT 1,
      passing_score REAL NOT NULL DEFAULT 75,
      results_published INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'active', 'closed')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS exam_schedules (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      exam_id INTEGER NOT NULL UNIQUE REFERENCES exams(id) ON DELETE CASCADE,
      exam_date TEXT NOT NULL,
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS questions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      subject_id INTEGER NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
      created_by_teacher_id INTEGER REFERENCES teachers(id) ON DELETE SET NULL,
      category TEXT DEFAULT 'Umum',
      question_type TEXT NOT NULL CHECK (question_type IN ('multiple_choice', 'complex_multiple_choice', 'true_false', 'true_false_table', 'essay')),
      question_text TEXT NOT NULL,
      media_url TEXT,
      math_formula TEXT,
      table_json TEXT,
      weight REAL NOT NULL DEFAULT 1.0,
      internal_explanation TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS question_options (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      question_id INTEGER NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
      option_label TEXT NOT NULL,
      option_text TEXT NOT NULL,
      media_url TEXT,
      is_correct INTEGER NOT NULL DEFAULT 0,
      sort_order INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS exam_questions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      exam_id INTEGER NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
      question_id INTEGER NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
      sort_order INTEGER NOT NULL DEFAULT 0,
      UNIQUE(exam_id, question_id)
    );

    CREATE TABLE IF NOT EXISTS exam_participants (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      exam_id INTEGER NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      added_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(exam_id, student_id)
    );

    CREATE TABLE IF NOT EXISTS exam_attempts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      exam_id INTEGER NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      attempt_number INTEGER NOT NULL DEFAULT 1,
      session_token TEXT NOT NULL UNIQUE,
      device_fingerprint TEXT,
      ip_address TEXT,
      started_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      extra_minutes INTEGER NOT NULL DEFAULT 0,
      submitted_at TEXT,
      last_heartbeat_at TEXT,
      connection_status TEXT NOT NULL DEFAULT 'ONLINE' CHECK (connection_status IN ('ONLINE', 'OFFLINE', 'TERPUTUS')),
      status TEXT NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress', 'submitted', 'auto_submitted', 'terminated')),
      warning_count INTEGER NOT NULL DEFAULT 0,
      warning_level TEXT NOT NULL DEFAULT 'NORMAL' CHECK (warning_level IN ('NORMAL', 'PERINGATAN', 'PERLU PERHATIAN', 'PERLU PEMERIKSAAN PENGAWAS')),
      UNIQUE(exam_id, student_id, attempt_number)
    );

    CREATE TABLE IF NOT EXISTS attempt_questions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      attempt_id INTEGER NOT NULL REFERENCES exam_attempts(id) ON DELETE CASCADE,
      question_id INTEGER NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
      display_order INTEGER NOT NULL,
      option_order_json TEXT,
      is_flagged INTEGER NOT NULL DEFAULT 0,
      UNIQUE(attempt_id, question_id)
    );

    CREATE TABLE IF NOT EXISTS student_answers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      attempt_id INTEGER NOT NULL REFERENCES exam_attempts(id) ON DELETE CASCADE,
      question_id INTEGER NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
      selected_option_ids_json TEXT,
      essay_text TEXT,
      table_answers_json TEXT,
      is_correct INTEGER,
      score_awarded REAL DEFAULT 0,
      graded_by_teacher_id INTEGER REFERENCES teachers(id) ON DELETE SET NULL,
      grading_note TEXT,
      saved_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(attempt_id, question_id)
    );

    CREATE TABLE IF NOT EXISTS exam_results (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      attempt_id INTEGER NOT NULL UNIQUE REFERENCES exam_attempts(id) ON DELETE CASCADE,
      exam_id INTEGER NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      correct_count INTEGER NOT NULL DEFAULT 0,
      wrong_count INTEGER NOT NULL DEFAULT 0,
      unanswered_count INTEGER NOT NULL DEFAULT 0,
      objective_score REAL NOT NULL DEFAULT 0,
      essay_score REAL NOT NULL DEFAULT 0,
      final_score REAL NOT NULL DEFAULT 0,
      max_possible_score REAL NOT NULL DEFAULT 100,
      is_published INTEGER NOT NULL DEFAULT 0,
      grading_status TEXT NOT NULL DEFAULT 'graded' CHECK (grading_status IN ('pending_essay', 'graded')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS security_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      exam_id INTEGER REFERENCES exams(id) ON DELETE CASCADE,
      attempt_id INTEGER REFERENCES exam_attempts(id) ON DELETE CASCADE,
      event_type TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'security' CHECK (category IN ('security', 'network', 'session', 'auth')),
      details TEXT,
      review_status TEXT NOT NULL DEFAULT 'pending' CHECK (review_status IN ('pending', 'reviewed', 'excused', 'flagged')),
      reviewer_note TEXT,
      reviewed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      reviewed_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      username TEXT,
      role_code TEXT,
      action_type TEXT NOT NULL,
      target_entity TEXT,
      target_id TEXT,
      details TEXT,
      ip_address TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS login_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      username_attempted TEXT NOT NULL,
      success INTEGER NOT NULL DEFAULT 0,
      ip_address TEXT,
      user_agent TEXT,
      failure_reason TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS user_sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id TEXT NOT NULL UNIQUE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      csrf_token TEXT NOT NULL,
      ip_address TEXT,
      user_agent TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      expires_at TEXT NOT NULL,
      last_activity_at TEXT NOT NULL DEFAULT (datetime('now')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS announcements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      content TEXT NOT NULL,
      target_role TEXT NOT NULL DEFAULT 'ALL',
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS system_settings (
      setting_key TEXT PRIMARY KEY,
      setting_value TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS backups_metadata (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      filename TEXT NOT NULL UNIQUE,
      file_size INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'completed' CHECK (status IN ('completed', 'restored', 'failed')),
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS login_rate_limits (
      rate_key TEXT PRIMARY KEY,
      attempt_count INTEGER NOT NULL DEFAULT 0,
      first_attempt_at TEXT NOT NULL,
      locked_until TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_users_role ON users(role_id);
    CREATE INDEX IF NOT EXISTS idx_students_class ON students(class_id);
    CREATE INDEX IF NOT EXISTS idx_exams_teacher ON exams(teacher_id);
    CREATE INDEX IF NOT EXISTS idx_questions_subject ON questions(subject_id);
    CREATE INDEX IF NOT EXISTS idx_attempts_exam_student ON exam_attempts(exam_id, student_id);
    CREATE INDEX IF NOT EXISTS idx_answers_attempt ON student_answers(attempt_id);
    CREATE INDEX IF NOT EXISTS idx_security_exam ON security_events(exam_id, attempt_id);
    CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_sessions_user ON user_sessions(user_id, is_active);
  `);

  // Seed strict 3 roles only
  const insertRole = db.prepare(`INSERT OR IGNORE INTO roles (code, name, description) VALUES (?, ?, ?)`);
  insertRole.run('SUPER_ADMIN', 'Super Administrator', 'Kendali penuh terhadap seluruh sistem SMART EXAM SMK PATRIOT 1 BEKASI');
  insertRole.run('GURU_PENGAWAS', 'Guru & Pengawas Ujian', 'Mengelola bank soal, ujian, peserta, monitoring, dan penilaian sesuai kewenangan');
  insertRole.run('SISWA', 'Siswa Peserta Ujian', 'Mengakses jadwal, ujian, dan hasil ujian milik sendiri');

  // Seed default departments (editable by SUPER_ADMIN)
  const insertDept = db.prepare(`INSERT OR IGNORE INTO departments (code, name, description) VALUES (?, ?, ?)`);
  insertDept.run('TKJ', 'Teknik Komputer dan Jaringan', 'Kompetensi Keahlian TKJ SMK Patriot 1 Bekasi');
  insertDept.run('TKR', 'Teknik Kendaraan Ringan', 'Kompetensi Keahlian TKR SMK Patriot 1 Bekasi');
  insertDept.run('TP', 'Teknik Pemesinan', 'Kompetensi Keahlian TP SMK Patriot 1 Bekasi');
  insertDept.run('TITL', 'Teknik Instalasi Tenaga Listrik', 'Kompetensi Keahlian TITL SMK Patriot 1 Bekasi');

  // Seed initial academic year and semester if empty
  const yearCount = db.prepare(`SELECT COUNT(*) AS cnt FROM academic_years`).get() as { cnt: number };
  if (yearCount.cnt === 0) {
    const res = db.prepare(`INSERT INTO academic_years (name, is_active) VALUES ('2026/2027', 1)`).run();
    const yearId = Number(res.lastInsertRowid);
    db.prepare(`INSERT INTO semesters (academic_year_id, name, is_active) VALUES (?, 'Ganjil', 1)`).run(yearId);
    db.prepare(`INSERT INTO semesters (academic_year_id, name, is_active) VALUES (?, 'Genap', 0)`).run(yearId);

    const tkj = db.prepare(`SELECT id FROM departments WHERE code = 'TKJ'`).get() as { id: number };
    const tkr = db.prepare(`SELECT id FROM departments WHERE code = 'TKR'`).get() as { id: number };
    const tp = db.prepare(`SELECT id FROM departments WHERE code = 'TP'`).get() as { id: number };
    const titl = db.prepare(`SELECT id FROM departments WHERE code = 'TITL'`).get() as { id: number };
    const insertClass = db.prepare(`INSERT OR IGNORE INTO classes (department_id, academic_year_id, name, grade_level) VALUES (?, ?, ?, ?)`);
    insertClass.run(tkj.id, yearId, 'XII TKJ 1', 'XII');
    insertClass.run(tkr.id, yearId, 'XII TKR 1', 'XII');
    insertClass.run(tp.id, yearId, 'XII TP 1', 'XII');
    insertClass.run(titl.id, yearId, 'XII TITL 1', 'XII');
  }

  // Seed default system settings
  const defaultSettings: Record<string, string> = {
    school_name: 'SMK PATRIOT 1 BEKASI',
    app_name: 'SMART EXAM',
    school_address: 'Jl. Kalibaru Timur No. 1, Medan Satria, Kota Bekasi, Jawa Barat',
    school_npsn: '20223112',
    logo_url: '/assets/images/logo-sekolah.jpg',
    logo_is_custom: '0',
    warning_threshold_1: '1',
    warning_threshold_2: '2',
    warning_threshold_3: '3',
    polling_interval_sec: '5',
    session_timeout_minutes: '180',
    bootstrap_locked: '0',
    exam_rules_text:
      '1. Pastikan koneksi internet stabil dan perangkat memiliki daya baterai cukup.\n2. Dilarang membuka tab lain, mencari jawaban di browser, atau keluar dari mode layar penuh.\n3. Setiap perpindahan tab atau kehilangan fokus layar tercatat oleh sistem untuk ditinjau Pengawas.\n4. Jawaban tersimpan otomatis secara berkala dan ujian akan terkumpul otomatis saat waktu habis.',
  };

  const upsertSetting = db.prepare(`INSERT OR IGNORE INTO system_settings (setting_key, setting_value) VALUES (?, ?)`);
  for (const [k, v] of Object.entries(defaultSettings)) {
    upsertSetting.run(k, v);
  }
  db.prepare(`UPDATE system_settings SET setting_value = '/assets/images/logo-sekolah.jpg' WHERE setting_key = 'logo_url' AND (setting_value = '/assets/images/logo-placeholder.svg' OR setting_value = '/assets/images/logo-sekolah.png')`).run();

  // Non-destructive migrations for existing SQLite databases
  const optCols = db.prepare(`PRAGMA table_info(question_options)`).all() as Array<{ name: string }>;
  if (!optCols.some((c) => c.name === 'media_url')) {
    db.exec(`ALTER TABLE question_options ADD COLUMN media_url TEXT`);
  }
  const ansCols = db.prepare(`PRAGMA table_info(student_answers)`).all() as Array<{ name: string }>;
  if (!ansCols.some((c) => c.name === 'table_answers_json')) {
    db.exec(`ALTER TABLE student_answers ADD COLUMN table_answers_json TEXT`);
  }
  const qSchema = db.prepare(`SELECT sql FROM sqlite_master WHERE type='table' AND name='questions'`).get() as { sql: string } | undefined;
  if (qSchema?.sql && !qSchema.sql.includes('true_false_table')) {
    db.exec(`
      PRAGMA foreign_keys = OFF;
      BEGIN IMMEDIATE;
      CREATE TABLE questions_v2 (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        subject_id INTEGER NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
        created_by_teacher_id INTEGER REFERENCES teachers(id) ON DELETE SET NULL,
        category TEXT DEFAULT 'Umum',
        question_type TEXT NOT NULL CHECK (question_type IN ('multiple_choice', 'complex_multiple_choice', 'true_false', 'true_false_table', 'essay')),
        question_text TEXT NOT NULL,
        media_url TEXT,
        math_formula TEXT,
        table_json TEXT,
        weight REAL NOT NULL DEFAULT 1.0,
        internal_explanation TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      INSERT INTO questions_v2 (id, subject_id, created_by_teacher_id, category, question_type, question_text, media_url, math_formula, table_json, weight, internal_explanation, created_at, updated_at)
      SELECT id, subject_id, created_by_teacher_id, category, question_type, question_text, media_url, math_formula, table_json, weight, internal_explanation, created_at, updated_at FROM questions;
      DROP TABLE questions;
      ALTER TABLE questions_v2 RENAME TO questions;
      CREATE INDEX IF NOT EXISTS idx_questions_subject ON questions(subject_id);
      COMMIT;
      PRAGMA foreign_keys = ON;
    `);
  }
}

export function getSetting(key: string, fallback = ''): string {
  const row = db.prepare(`SELECT setting_value FROM system_settings WHERE setting_key = ?`).get(key) as { setting_value: string } | undefined;
  return row ? row.setting_value : fallback;
}

export function setSetting(key: string, value: string): void {
  db.prepare(`
    INSERT INTO system_settings (setting_key, setting_value, updated_at)
    VALUES (?, ?, datetime('now'))
    ON CONFLICT(setting_key) DO UPDATE SET setting_value = excluded.setting_value, updated_at = datetime('now')
  `).run(key, value);
}

export function getAllSettings(): Record<string, string> {
  const rows = db.prepare(`SELECT setting_key, setting_value FROM system_settings`).all() as Array<{ setting_key: string; setting_value: string }>;
  const out: Record<string, string> = {};
  for (const r of rows) out[r.setting_key] = r.setting_value;
  return out;
}

export function isBootstrapComplete(): boolean {
  const row = db.prepare(`
    SELECT COUNT(*) AS cnt FROM users u
    JOIN roles r ON r.id = u.role_id
    WHERE r.code = 'SUPER_ADMIN'
  `).get() as { cnt: number };
  return row.cnt > 0 || getSetting('bootstrap_locked', '0') === '1';
}
