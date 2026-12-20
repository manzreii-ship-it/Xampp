import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import { BACKUPS_PATH, DB_PATH, UPLOADS_PATH, db, getAllSettings, setSetting } from '../db.ts';
import {
  authenticateMiddleware,
  getClientIp,
  hashPassword,
  requireRole,
  writeAuditLog,
} from '../security.ts';

export const adminRouter = Router();
adminRouter.use(authenticateMiddleware, requireRole('SUPER_ADMIN'));

// 1. Dashboard stats & Chart.js data
adminRouter.get('/dashboard', (_req, res) => {
  const totalStudents = (db.prepare(`SELECT COUNT(*) AS c FROM students`).get() as { c: number }).c;
  const totalTeachers = (db.prepare(`SELECT COUNT(*) AS c FROM teachers`).get() as { c: number }).c;
  const totalClasses = (db.prepare(`SELECT COUNT(*) AS c FROM classes`).get() as { c: number }).c;
  const totalSubjects = (db.prepare(`SELECT COUNT(*) AS c FROM subjects`).get() as { c: number }).c;
  const totalExams = (db.prepare(`SELECT COUNT(*) AS c FROM exams`).get() as { c: number }).c;
  const activeExams = (db.prepare(`SELECT COUNT(*) AS c FROM exams WHERE status = 'active'`).get() as { c: number }).c;
  const closedExams = (db.prepare(`SELECT COUNT(*) AS c FROM exams WHERE status = 'closed'`).get() as { c: number }).c;
  const upcomingExams = (db.prepare(`SELECT COUNT(*) AS c FROM exams WHERE status IN ('draft', 'published')`).get() as { c: number }).c;

  const recentActivities = db
    .prepare(`SELECT id, username, role_code, action_type, target_entity, details, created_at FROM audit_logs ORDER BY id DESC LIMIT 12`)
    .all();

  const scoreBySubject = db
    .prepare(`
      SELECT s.name AS subject_name, ROUND(AVG(er.final_score), 1) AS avg_score, COUNT(er.id) AS total_results
      FROM exam_results er
      JOIN exams e ON e.id = er.exam_id
      JOIN subjects s ON s.id = e.subject_id
      GROUP BY s.id
      ORDER BY avg_score DESC
      LIMIT 8
    `)
    .all();

  const scoreDistribution = db
    .prepare(`
      SELECT
        SUM(CASE WHEN final_score >= 85 THEN 1 ELSE 0 END) AS s_85_100,
        SUM(CASE WHEN final_score >= 75 AND final_score < 85 THEN 1 ELSE 0 END) AS s_75_84,
        SUM(CASE WHEN final_score >= 60 AND final_score < 75 THEN 1 ELSE 0 END) AS s_60_74,
        SUM(CASE WHEN final_score < 60 THEN 1 ELSE 0 END) AS s_lt_60
      FROM exam_results
    `)
    .get();

  res.json({
    stats: {
      totalStudents,
      totalTeachers,
      totalClasses,
      totalSubjects,
      totalExams,
      activeExams,
      closedExams,
      upcomingExams,
    },
    recentActivities,
    scoreBySubject,
    scoreDistribution,
  });
});

// 2. Manajemen Guru/Pengawas
adminRouter.get('/teachers', (req, res) => {
  const search = String(req.query.search || '').trim();
  const status = String(req.query.status || '').trim();
  let sql = `
    SELECT t.id AS teacher_id, t.nip, t.phone, t.specialization,
           u.id AS user_id, u.username, u.email, u.full_name, u.status, u.last_login_at, u.created_at
    FROM teachers t
    JOIN users u ON u.id = t.user_id
    WHERE 1=1
  `;
  const params: Array<string | number | null> = [];
  if (search) {
    sql += ` AND (u.full_name LIKE ? OR u.username LIKE ? OR COALESCE(t.nip, '') LIKE ?)`;
    params.push(`%${search}%`, `%${search}%`, `%${search}%`);
  }
  if (status === 'active' || status === 'inactive') {
    sql += ` AND u.status = ?`;
    params.push(status);
  }
  sql += ` ORDER BY u.full_name ASC`;
  res.json({ teachers: db.prepare(sql).all(...params) });
});

adminRouter.post('/teachers', (req, res) => {
  const { full_name, username, email, password, nip, phone, specialization } = req.body || {};
  if (!full_name || !username || !password) {
    res.status(400).json({ error: 'Nama lengkap, username, dan password wajib diisi.' });
    return;
  }
  if (String(password).length < 6) {
    res.status(400).json({ error: 'Password minimal 6 karakter.' });
    return;
  }

  db.exec('BEGIN IMMEDIATE');
  try {
    const role = db.prepare(`SELECT id FROM roles WHERE code = 'GURU_PENGAWAS'`).get() as { id: number };
    const uRes = db
      .prepare(`INSERT INTO users (role_id, username, email, password_hash, full_name, status) VALUES (?, ?, ?, ?, ?, 'active')`)
      .run(role.id, String(username).trim(), email ? String(email).trim() : null, hashPassword(String(password)), String(full_name).trim());
    const userId = Number(uRes.lastInsertRowid);
    const tRes = db
      .prepare(`INSERT INTO teachers (user_id, nip, phone, specialization) VALUES (?, ?, ?, ?)`)
      .run(userId, nip ? String(nip).trim() : null, phone ? String(phone).trim() : null, specialization ? String(specialization).trim() : null);

    writeAuditLog({
      userId: req.authUser!.id,
      username: req.authUser!.username,
      roleCode: req.authUser!.role,
      actionType: 'CREATE_TEACHER',
      targetEntity: 'teacher',
      targetId: Number(tRes.lastInsertRowid),
      details: `Menambahkan Guru/Pengawas: ${String(full_name).trim()} (${String(username).trim()})`,
      ipAddress: getClientIp(req),
    });
    db.exec('COMMIT');
    res.status(201).json({ message: 'Guru/Pengawas berhasil ditambahkan.', id: Number(tRes.lastInsertRowid) });
  } catch (err: unknown) {
    db.exec('ROLLBACK');
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal menambah guru.' });
  }
});

adminRouter.put('/teachers/:id', (req, res) => {
  const teacherId = Number(req.params.id);
  const { full_name, username, email, nip, phone, specialization, status } = req.body || {};
  const row = db.prepare(`SELECT user_id FROM teachers WHERE id = ?`).get(teacherId) as { user_id: number } | undefined;
  if (!row) {
    res.status(404).json({ error: 'Data guru tidak ditemukan.' });
    return;
  }

  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare(`UPDATE users SET full_name = ?, username = ?, email = ?, status = ?, updated_at = datetime('now') WHERE id = ?`).run(
      String(full_name).trim(),
      String(username).trim(),
      email ? String(email).trim() : null,
      status === 'inactive' ? 'inactive' : 'active',
      row.user_id
    );
    db.prepare(`UPDATE teachers SET nip = ?, phone = ?, specialization = ? WHERE id = ?`).run(
      nip ? String(nip).trim() : null,
      phone ? String(phone).trim() : null,
      specialization ? String(specialization).trim() : null,
      teacherId
    );
    writeAuditLog({
      userId: req.authUser!.id,
      username: req.authUser!.username,
      roleCode: req.authUser!.role,
      actionType: 'UPDATE_TEACHER',
      targetEntity: 'teacher',
      targetId: teacherId,
      details: `Memperbarui data Guru/Pengawas: ${String(full_name).trim()}`,
      ipAddress: getClientIp(req),
    });
    db.exec('COMMIT');
    res.json({ message: 'Data guru berhasil diperbarui.' });
  } catch (err: unknown) {
    db.exec('ROLLBACK');
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal memperbarui data guru.' });
  }
});

adminRouter.post('/teachers/:id/reset-password', (req, res) => {
  const teacherId = Number(req.params.id);
  const { new_password } = req.body || {};
  if (!new_password || String(new_password).length < 6) {
    res.status(400).json({ error: 'Password baru minimal 6 karakter.' });
    return;
  }
  const row = db
    .prepare(`SELECT t.user_id, u.username FROM teachers t JOIN users u ON u.id = t.user_id WHERE t.id = ?`)
    .get(teacherId) as { user_id: number; username: string } | undefined;
  if (!row) {
    res.status(404).json({ error: 'Guru tidak ditemukan.' });
    return;
  }
  db.prepare(`UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?`).run(hashPassword(String(new_password)), row.user_id);
  writeAuditLog({
    userId: req.authUser!.id,
    username: req.authUser!.username,
    roleCode: req.authUser!.role,
    actionType: 'RESET_PASSWORD',
    targetEntity: 'user',
    targetId: row.user_id,
    details: `Reset password Guru (${row.username})`,
    ipAddress: getClientIp(req),
  });
  res.json({ message: 'Password guru berhasil direset.' });
});

adminRouter.delete('/teachers/:id', (req, res) => {
  const teacherId = Number(req.params.id);
  const row = db
    .prepare(`SELECT t.user_id, u.full_name FROM teachers t JOIN users u ON u.id = t.user_id WHERE t.id = ?`)
    .get(teacherId) as { user_id: number; full_name: string } | undefined;
  if (!row) {
    res.status(404).json({ error: 'Guru tidak ditemukan.' });
    return;
  }
  try {
    db.prepare(`DELETE FROM users WHERE id = ?`).run(row.user_id);
    writeAuditLog({
      userId: req.authUser!.id,
      username: req.authUser!.username,
      roleCode: req.authUser!.role,
      actionType: 'DELETE_TEACHER',
      targetEntity: 'teacher',
      targetId: teacherId,
      details: `Menghapus akun Guru/Pengawas: ${row.full_name}`,
      ipAddress: getClientIp(req),
    });
    res.json({ message: 'Guru berhasil dihapus.' });
  } catch (err: unknown) {
    res.status(400).json({ error: 'Guru tidak dapat dihapus karena masih terkait dengan data ujian. Nonaktifkan akun sebagai gantinya.' });
  }
});

// 3. Manajemen Siswa
adminRouter.get('/students', (req, res) => {
  const search = String(req.query.search || '').trim();
  const classId = Number(req.query.class_id || 0);
  const deptId = Number(req.query.department_id || 0);
  let sql = `
    SELECT s.id AS student_id, s.nis, s.gender, s.class_id, s.department_id, s.academic_year_id,
           c.name AS class_name, d.code AS department_code, d.name AS department_name, ay.name AS academic_year_name,
           u.id AS user_id, u.username, u.email, u.full_name, u.status, u.last_login_at
    FROM students s
    JOIN users u ON u.id = s.user_id
    JOIN classes c ON c.id = s.class_id
    JOIN departments d ON d.id = s.department_id
    JOIN academic_years ay ON ay.id = s.academic_year_id
    WHERE 1=1
  `;
  const params: Array<string | number | null> = [];
  if (search) {
    sql += ` AND (s.nis LIKE ? OR u.full_name LIKE ? OR u.username LIKE ?)`;
    params.push(`%${search}%`, `%${search}%`, `%${search}%`);
  }
  if (classId > 0) {
    sql += ` AND s.class_id = ?`;
    params.push(classId);
  }
  if (deptId > 0) {
    sql += ` AND s.department_id = ?`;
    params.push(deptId);
  }
  sql += ` ORDER BY c.name ASC, u.full_name ASC`;
  res.json({ students: db.prepare(sql).all(...params) });
});

adminRouter.post('/students', (req, res) => {
  const { nis, full_name, username, email, password, gender, class_id, department_id, academic_year_id } = req.body || {};
  if (!nis || !full_name || !username || !password || !class_id || !department_id || !academic_year_id) {
    res.status(400).json({ error: 'Seluruh data wajib siswa harus diisi.' });
    return;
  }
  db.exec('BEGIN IMMEDIATE');
  try {
    const role = db.prepare(`SELECT id FROM roles WHERE code = 'SISWA'`).get() as { id: number };
    const uRes = db
      .prepare(`INSERT INTO users (role_id, username, email, password_hash, full_name, status) VALUES (?, ?, ?, ?, ?, 'active')`)
      .run(role.id, String(username).trim(), email ? String(email).trim() : null, hashPassword(String(password)), String(full_name).trim());
    const userId = Number(uRes.lastInsertRowid);
    const sRes = db
      .prepare(`
        INSERT INTO students (user_id, nis, gender, class_id, department_id, academic_year_id)
        VALUES (?, ?, ?, ?, ?, ?)
      `)
      .run(userId, String(nis).trim(), gender === 'P' ? 'P' : 'L', Number(class_id), Number(department_id), Number(academic_year_id));

    writeAuditLog({
      userId: req.authUser!.id,
      username: req.authUser!.username,
      roleCode: req.authUser!.role,
      actionType: 'CREATE_STUDENT',
      targetEntity: 'student',
      targetId: Number(sRes.lastInsertRowid),
      details: `Menambahkan siswa ${String(full_name).trim()} (NIS: ${String(nis).trim()})`,
      ipAddress: getClientIp(req),
    });
    db.exec('COMMIT');
    res.status(201).json({ message: 'Siswa berhasil ditambahkan.', id: Number(sRes.lastInsertRowid) });
  } catch (err: unknown) {
    db.exec('ROLLBACK');
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal menambahkan siswa.' });
  }
});

adminRouter.put('/students/:id', (req, res) => {
  const studentId = Number(req.params.id);
  const { nis, full_name, username, email, gender, class_id, department_id, academic_year_id, status } = req.body || {};
  const row = db.prepare(`SELECT user_id FROM students WHERE id = ?`).get(studentId) as { user_id: number } | undefined;
  if (!row) {
    res.status(404).json({ error: 'Siswa tidak ditemukan.' });
    return;
  }

  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare(`UPDATE users SET full_name = ?, username = ?, email = ?, status = ?, updated_at = datetime('now') WHERE id = ?`).run(
      String(full_name).trim(),
      String(username).trim(),
      email ? String(email).trim() : null,
      status === 'inactive' ? 'inactive' : 'active',
      row.user_id
    );
    db.prepare(`UPDATE students SET nis = ?, gender = ?, class_id = ?, department_id = ?, academic_year_id = ? WHERE id = ?`).run(
      String(nis).trim(),
      gender === 'P' ? 'P' : 'L',
      Number(class_id),
      Number(department_id),
      Number(academic_year_id),
      studentId
    );
    writeAuditLog({
      userId: req.authUser!.id,
      username: req.authUser!.username,
      roleCode: req.authUser!.role,
      actionType: 'UPDATE_STUDENT',
      targetEntity: 'student',
      targetId: studentId,
      details: `Memperbarui siswa ${String(full_name).trim()} (NIS: ${String(nis).trim()})`,
      ipAddress: getClientIp(req),
    });
    db.exec('COMMIT');
    res.json({ message: 'Data siswa berhasil diperbarui.' });
  } catch (err: unknown) {
    db.exec('ROLLBACK');
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal memperbarui siswa.' });
  }
});

adminRouter.post('/students/:id/reset-password', (req, res) => {
  const studentId = Number(req.params.id);
  const { new_password } = req.body || {};
  if (!new_password || String(new_password).length < 6) {
    res.status(400).json({ error: 'Password baru minimal 6 karakter.' });
    return;
  }
  const row = db
    .prepare(`SELECT s.user_id, s.nis FROM students s WHERE s.id = ?`)
    .get(studentId) as { user_id: number; nis: string } | undefined;
  if (!row) {
    res.status(404).json({ error: 'Siswa tidak ditemukan.' });
    return;
  }
  db.prepare(`UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?`).run(hashPassword(String(new_password)), row.user_id);
  writeAuditLog({
    userId: req.authUser!.id,
    username: req.authUser!.username,
    roleCode: req.authUser!.role,
    actionType: 'RESET_PASSWORD',
    targetEntity: 'student',
    targetId: studentId,
    details: `Reset password siswa NIS ${row.nis}`,
    ipAddress: getClientIp(req),
  });
  res.json({ message: 'Password siswa berhasil direset.' });
});

adminRouter.delete('/students/:id', (req, res) => {
  const studentId = Number(req.params.id);
  const row = db
    .prepare(`SELECT s.user_id, s.nis, u.full_name FROM students s JOIN users u ON u.id = s.user_id WHERE s.id = ?`)
    .get(studentId) as { user_id: number; nis: string; full_name: string } | undefined;
  if (!row) {
    res.status(404).json({ error: 'Siswa tidak ditemukan.' });
    return;
  }
  db.prepare(`DELETE FROM users WHERE id = ?`).run(row.user_id);
  writeAuditLog({
    userId: req.authUser!.id,
    username: req.authUser!.username,
    roleCode: req.authUser!.role,
    actionType: 'DELETE_STUDENT',
    targetEntity: 'student',
    targetId: studentId,
    details: `Menghapus siswa ${row.full_name} (NIS: ${row.nis})`,
    ipAddress: getClientIp(req),
  });
  res.json({ message: 'Siswa berhasil dihapus.' });
});

// Import Siswa CSV (format: nis,full_name,username,password,gender,class_name,department_code,academic_year)
adminRouter.post('/students/import', (req, res) => {
  const { rows } = req.body || {};
  if (!Array.isArray(rows) || rows.length === 0) {
    res.status(400).json({ error: 'Data import siswa kosong.' });
    return;
  }
  const role = db.prepare(`SELECT id FROM roles WHERE code = 'SISWA'`).get() as { id: number };
  let imported = 0;
  const errors: string[] = [];

  db.exec('BEGIN IMMEDIATE');
  try {
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      const nis = String(r.nis || '').trim();
      const fullName = String(r.full_name || '').trim();
      const username = String(r.username || nis).trim();
      const password = String(r.password || '').trim();
      const gender = String(r.gender || 'L').trim().toUpperCase() === 'P' ? 'P' : 'L';
      const className = String(r.class_name || '').trim();
      const deptCode = String(r.department_code || '').trim();
      const yearName = String(r.academic_year || '').trim();

      if (!nis || !fullName || !password || !className || !deptCode) {
        errors.push(`Baris ${i + 1}: Data wajib (NIS/Nama/Password/Kelas/Jurusan) belum lengkap.`);
        continue;
      }

      const cls = db.prepare(`SELECT id FROM classes WHERE LOWER(name) = LOWER(?)`).get(className) as { id: number } | undefined;
      const dept = db.prepare(`SELECT id FROM departments WHERE LOWER(code) = LOWER(?)`).get(deptCode) as { id: number } | undefined;
      const yr = yearName
        ? (db.prepare(`SELECT id FROM academic_years WHERE name = ?`).get(yearName) as { id: number } | undefined)
        : (db.prepare(`SELECT id FROM academic_years WHERE is_active = 1 LIMIT 1`).get() as { id: number } | undefined);

      if (!cls || !dept || !yr) {
        errors.push(`Baris ${i + 1} (${nis}): Kelas/Jurusan/Tahun Ajaran tidak ditemukan.`);
        continue;
      }

      try {
        const uRes = db
          .prepare(`INSERT INTO users (role_id, username, password_hash, full_name, status) VALUES (?, ?, ?, ?, 'active')`)
          .run(role.id, username, hashPassword(password), fullName);
        db.prepare(`INSERT INTO students (user_id, nis, gender, class_id, department_id, academic_year_id) VALUES (?, ?, ?, ?, ?, ?)`).run(
          Number(uRes.lastInsertRowid),
          nis,
          gender,
          cls.id,
          dept.id,
          yr.id
        );
        imported++;
      } catch (e: unknown) {
        errors.push(`Baris ${i + 1} (${nis}): ${e instanceof Error ? e.message : 'Duplikat data'}`);
      }
    }

    writeAuditLog({
      userId: req.authUser!.id,
      username: req.authUser!.username,
      roleCode: req.authUser!.role,
      actionType: 'IMPORT_STUDENTS',
      targetEntity: 'student',
      details: `Import ${imported} siswa (${errors.length} gagal)`,
      ipAddress: getClientIp(req),
    });
    db.exec('COMMIT');
    res.json({ message: `${imported} siswa berhasil diimpor.`, imported, errors });
  } catch (err: unknown) {
    db.exec('ROLLBACK');
    res.status(400).json({ error: err instanceof Error ? err.message : 'Import siswa gagal.' });
  }
});

// 4. Manajemen Jurusan
adminRouter.get('/departments', (_req, res) => {
  const departments = db
    .prepare(`
      SELECT d.*,
             (SELECT COUNT(*) FROM classes c WHERE c.department_id = d.id) AS class_count,
             (SELECT COUNT(*) FROM students s WHERE s.department_id = d.id) AS student_count
      FROM departments d ORDER BY d.code ASC
    `)
    .all();
  res.json({ departments });
});

adminRouter.post('/departments', (req, res) => {
  const { code, name, description } = req.body || {};
  if (!code || !name) {
    res.status(400).json({ error: 'Kode dan nama jurusan wajib diisi.' });
    return;
  }
  try {
    const r = db
      .prepare(`INSERT INTO departments (code, name, description) VALUES (?, ?, ?)`)
      .run(String(code).trim().toUpperCase(), String(name).trim(), description ? String(description).trim() : null);
    writeAuditLog({
      userId: req.authUser!.id,
      username: req.authUser!.username,
      roleCode: req.authUser!.role,
      actionType: 'CREATE_DEPARTMENT',
      targetEntity: 'department',
      targetId: Number(r.lastInsertRowid),
      details: `Menambah jurusan ${String(code).trim().toUpperCase()} - ${String(name).trim()}`,
      ipAddress: getClientIp(req),
    });
    res.status(201).json({ message: 'Jurusan berhasil ditambahkan.' });
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal menambah jurusan.' });
  }
});

adminRouter.put('/departments/:id', (req, res) => {
  const id = Number(req.params.id);
  const { code, name, description, status } = req.body || {};
  db.prepare(`UPDATE departments SET code = ?, name = ?, description = ?, status = ? WHERE id = ?`).run(
    String(code).trim().toUpperCase(),
    String(name).trim(),
    description ? String(description).trim() : null,
    status === 'inactive' ? 'inactive' : 'active',
    id
  );
  res.json({ message: 'Jurusan berhasil diperbarui.' });
});

adminRouter.delete('/departments/:id', (req, res) => {
  try {
    db.prepare(`DELETE FROM departments WHERE id = ?`).run(Number(req.params.id));
    res.json({ message: 'Jurusan berhasil dihapus.' });
  } catch {
    res.status(400).json({ error: 'Jurusan masih digunakan oleh kelas atau siswa.' });
  }
});

// 5. Manajemen Kelas
adminRouter.get('/classes', (_req, res) => {
  const classes = db
    .prepare(`
      SELECT c.*, d.code AS department_code, d.name AS department_name, ay.name AS academic_year_name,
             (SELECT COUNT(*) FROM students s WHERE s.class_id = c.id) AS student_count
      FROM classes c
      JOIN departments d ON d.id = c.department_id
      LEFT JOIN academic_years ay ON ay.id = c.academic_year_id
      ORDER BY c.name ASC
    `)
    .all();
  res.json({ classes });
});

adminRouter.post('/classes', (req, res) => {
  const { name, grade_level, department_id, academic_year_id } = req.body || {};
  if (!name || !grade_level || !department_id) {
    res.status(400).json({ error: 'Nama kelas, tingkat, dan jurusan wajib diisi.' });
    return;
  }
  try {
    db.prepare(`INSERT INTO classes (name, grade_level, department_id, academic_year_id) VALUES (?, ?, ?, ?)`).run(
      String(name).trim(),
      String(grade_level).trim(),
      Number(department_id),
      academic_year_id ? Number(academic_year_id) : null
    );
    res.status(201).json({ message: 'Kelas berhasil ditambahkan.' });
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal menambah kelas.' });
  }
});

adminRouter.put('/classes/:id', (req, res) => {
  const { name, grade_level, department_id, academic_year_id } = req.body || {};
  db.prepare(`UPDATE classes SET name = ?, grade_level = ?, department_id = ?, academic_year_id = ? WHERE id = ?`).run(
    String(name).trim(),
    String(grade_level).trim(),
    Number(department_id),
    academic_year_id ? Number(academic_year_id) : null,
    Number(req.params.id)
  );
  res.json({ message: 'Kelas berhasil diperbarui.' });
});

adminRouter.delete('/classes/:id', (req, res) => {
  try {
    db.prepare(`DELETE FROM classes WHERE id = ?`).run(Number(req.params.id));
    res.json({ message: 'Kelas berhasil dihapus.' });
  } catch {
    res.status(400).json({ error: 'Kelas masih memiliki siswa terdaftar.' });
  }
});

// 6. Manajemen Mata Pelajaran
adminRouter.get('/subjects', (_req, res) => {
  const subjects = db
    .prepare(`
      SELECT s.*, u.full_name AS teacher_name, c.name AS class_name, d.code AS department_code
      FROM subjects s
      LEFT JOIN teachers t ON t.id = s.teacher_id
      LEFT JOIN users u ON u.id = t.user_id
      LEFT JOIN classes c ON c.id = s.class_id
      LEFT JOIN departments d ON d.id = s.department_id
      ORDER BY s.name ASC
    `)
    .all();
  res.json({ subjects });
});

adminRouter.post('/subjects', (req, res) => {
  const { code, name, teacher_id, class_id, department_id, status } = req.body || {};
  if (!code || !name) {
    res.status(400).json({ error: 'Kode dan nama mata pelajaran wajib diisi.' });
    return;
  }
  try {
    db.prepare(`INSERT INTO subjects (code, name, teacher_id, class_id, department_id, status) VALUES (?, ?, ?, ?, ?, ?)`).run(
      String(code).trim().toUpperCase(),
      String(name).trim(),
      teacher_id ? Number(teacher_id) : null,
      class_id ? Number(class_id) : null,
      department_id ? Number(department_id) : null,
      status === 'inactive' ? 'inactive' : 'active'
    );
    res.status(201).json({ message: 'Mata pelajaran berhasil ditambahkan.' });
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal menambah mata pelajaran.' });
  }
});

adminRouter.put('/subjects/:id', (req, res) => {
  const { code, name, teacher_id, class_id, department_id, status } = req.body || {};
  db.prepare(`UPDATE subjects SET code = ?, name = ?, teacher_id = ?, class_id = ?, department_id = ?, status = ? WHERE id = ?`).run(
    String(code).trim().toUpperCase(),
    String(name).trim(),
    teacher_id ? Number(teacher_id) : null,
    class_id ? Number(class_id) : null,
    department_id ? Number(department_id) : null,
    status === 'inactive' ? 'inactive' : 'active',
    Number(req.params.id)
  );
  res.json({ message: 'Mata pelajaran berhasil diperbarui.' });
});

adminRouter.delete('/subjects/:id', (req, res) => {
  try {
    db.prepare(`DELETE FROM subjects WHERE id = ?`).run(Number(req.params.id));
    res.json({ message: 'Mata pelajaran berhasil dihapus.' });
  } catch {
    res.status(400).json({ error: 'Mata pelajaran masih digunakan dalam ujian atau bank soal.' });
  }
});

// 7. Tahun Ajaran & Semester
adminRouter.get('/academic-years', (_req, res) => {
  res.json({ academicYears: db.prepare(`SELECT * FROM academic_years ORDER BY name DESC`).all() });
});

adminRouter.post('/academic-years', (req, res) => {
  const { name, is_active } = req.body || {};
  if (!name) {
    res.status(400).json({ error: 'Nama tahun ajaran wajib diisi.' });
    return;
  }
  db.exec('BEGIN IMMEDIATE');
  try {
    if (is_active) db.prepare(`UPDATE academic_years SET is_active = 0`).run();
    const r = db.prepare(`INSERT INTO academic_years (name, is_active) VALUES (?, ?)`).run(String(name).trim(), is_active ? 1 : 0);
    const yId = Number(r.lastInsertRowid);
    db.prepare(`INSERT OR IGNORE INTO semesters (academic_year_id, name, is_active) VALUES (?, 'Ganjil', 0)`).run(yId);
    db.prepare(`INSERT OR IGNORE INTO semesters (academic_year_id, name, is_active) VALUES (?, 'Genap', 0)`).run(yId);
    db.exec('COMMIT');
    res.status(201).json({ message: 'Tahun ajaran berhasil ditambahkan.' });
  } catch (err: unknown) {
    db.exec('ROLLBACK');
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal menambah tahun ajaran.' });
  }
});

adminRouter.post('/academic-years/:id/activate', (req, res) => {
  const id = Number(req.params.id);
  db.exec('BEGIN IMMEDIATE');
  db.prepare(`UPDATE academic_years SET is_active = 0`).run();
  db.prepare(`UPDATE academic_years SET is_active = 1 WHERE id = ?`).run(id);
  db.exec('COMMIT');
  res.json({ message: 'Tahun ajaran aktif diperbarui.' });
});

adminRouter.get('/semesters', (_req, res) => {
  const semesters = db
    .prepare(`
      SELECT sem.*, ay.name AS academic_year_name
      FROM semesters sem
      JOIN academic_years ay ON ay.id = sem.academic_year_id
      ORDER BY ay.name DESC, sem.id ASC
    `)
    .all();
  res.json({ semesters });
});

adminRouter.post('/semesters', (req, res) => {
  const { academic_year_id, name, is_active } = req.body || {};
  if (!academic_year_id || !name) {
    res.status(400).json({ error: 'Tahun ajaran dan nama semester wajib diisi.' });
    return;
  }
  db.exec('BEGIN IMMEDIATE');
  try {
    if (is_active) db.prepare(`UPDATE semesters SET is_active = 0`).run();
    db.prepare(`INSERT INTO semesters (academic_year_id, name, is_active) VALUES (?, ?, ?)`).run(
      Number(academic_year_id),
      String(name).trim(),
      is_active ? 1 : 0
    );
    db.exec('COMMIT');
    res.status(201).json({ message: 'Semester berhasil ditambahkan.' });
  } catch (err: unknown) {
    db.exec('ROLLBACK');
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal menambah semester.' });
  }
});

adminRouter.post('/semesters/:id/activate', (req, res) => {
  const id = Number(req.params.id);
  db.exec('BEGIN IMMEDIATE');
  db.prepare(`UPDATE semesters SET is_active = 0`).run();
  db.prepare(`UPDATE semesters SET is_active = 1 WHERE id = ?`).run(id);
  db.exec('COMMIT');
  res.json({ message: 'Semester aktif diperbarui.' });
});

// 8. Pengumuman
adminRouter.get('/announcements', (_req, res) => {
  res.json({ announcements: db.prepare(`SELECT * FROM announcements ORDER BY id DESC`).all() });
});

adminRouter.post('/announcements', (req, res) => {
  const { title, content, target_role } = req.body || {};
  if (!title || !content) {
    res.status(400).json({ error: 'Judul dan isi pengumuman wajib diisi.' });
    return;
  }
  db.prepare(`INSERT INTO announcements (title, content, target_role, created_by) VALUES (?, ?, ?, ?)`).run(
    String(title).trim(),
    String(content).trim(),
    String(target_role || 'ALL'),
    req.authUser!.id
  );
  res.status(201).json({ message: 'Pengumuman berhasil dipublikasikan.' });
});

adminRouter.delete('/announcements/:id', (req, res) => {
  db.prepare(`DELETE FROM announcements WHERE id = ?`).run(Number(req.params.id));
  res.json({ message: 'Pengumuman dihapus.' });
});

// 9. Security Logs & Audit Logs & Login History
adminRouter.get('/security-logs', (req, res) => {
  const status = String(req.query.status || '').trim();
  let sql = `
    SELECT se.*, u.username, u.full_name, e.title AS exam_title
    FROM security_events se
    JOIN users u ON u.id = se.user_id
    LEFT JOIN exams e ON e.id = se.exam_id
    WHERE 1=1
  `;
  const params: Array<string | number | null> = [];
  if (status) {
    sql += ` AND se.review_status = ?`;
    params.push(status);
  }
  sql += ` ORDER BY se.id DESC LIMIT 200`;
  const events = db.prepare(sql).all(...params);
  const loginHistory = db.prepare(`SELECT * FROM login_history ORDER BY id DESC LIMIT 100`).all();
  res.json({ events, loginHistory });
});

adminRouter.get('/audit-logs', (req, res) => {
  const action = String(req.query.action || '').trim();
  let sql = `SELECT * FROM audit_logs WHERE 1=1`;
  const params: Array<string | number | null> = [];
  if (action) {
    sql += ` AND action_type LIKE ?`;
    params.push(`%${action}%`);
  }
  sql += ` ORDER BY id DESC LIMIT 300`;
  res.json({ logs: db.prepare(sql).all(...params) });
});

// 10. Pengaturan & Logo Upload
adminRouter.get('/settings', (_req, res) => {
  res.json({ settings: getAllSettings() });
});

adminRouter.put('/settings', (req, res) => {
  const allowedKeys = [
    'school_name',
    'school_address',
    'school_npsn',
    'warning_threshold_1',
    'warning_threshold_2',
    'warning_threshold_3',
    'polling_interval_sec',
    'session_timeout_minutes',
    'exam_rules_text',
  ];
  const body = req.body || {};
  for (const k of allowedKeys) {
    if (body[k] !== undefined) {
      setSetting(k, String(body[k]));
    }
  }
  writeAuditLog({
    userId: req.authUser!.id,
    username: req.authUser!.username,
    roleCode: req.authUser!.role,
    actionType: 'UPDATE_SETTINGS',
    targetEntity: 'system_settings',
    details: 'Memperbarui konfigurasi aplikasi dan ambang batas peringatan ujian',
    ipAddress: getClientIp(req),
  });
  res.json({ message: 'Pengaturan sistem berhasil disimpan.', settings: getAllSettings() });
});

// Upload official school logo (base64 data URI validated strictly for PNG/JPEG/SVG/WEBP <= 2MB)
adminRouter.post('/settings/logo', (req, res) => {
  const { data_url, filename } = req.body || {};
  if (!data_url || typeof data_url !== 'string') {
    res.status(400).json({ error: 'File logo tidak ditemukan.' });
    return;
  }

  const match = data_url.match(/^data:(image\/(?:png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!match) {
    res.status(400).json({ error: 'Format logo harus PNG, JPG, atau WEBP.' });
    return;
  }

  const buffer = Buffer.from(match[2], 'base64');
  if (buffer.length > 2 * 1024 * 1024) {
    res.status(400).json({ error: 'Ukuran logo maksimal 2 MB.' });
    return;
  }

  const ext = match[1].includes('png') ? 'png' : match[1].includes('webp') ? 'webp' : 'jpg';
  const safeName = `school-logo-${Date.now()}.${ext}`;
  const targetPath = path.resolve(UPLOADS_PATH, safeName);
  if (!targetPath.startsWith(UPLOADS_PATH + path.sep)) {
    res.status(400).json({ error: 'Path file tidak valid.' });
    return;
  }

  fs.writeFileSync(targetPath, buffer);
  const publicUrl = `/api/uploads/${safeName}`;
  setSetting('logo_url', publicUrl);
  setSetting('logo_is_custom', '1');

  writeAuditLog({
    userId: req.authUser!.id,
    username: req.authUser!.username,
    roleCode: req.authUser!.role,
    actionType: 'UPLOAD_SCHOOL_LOGO',
    targetEntity: 'system_settings',
    details: `Mengunggah logo resmi sekolah (${filename || safeName})`,
    ipAddress: getClientIp(req),
  });

  res.json({ message: 'Logo resmi sekolah berhasil dipasang.', logoUrl: publicUrl });
});

// 11. Backup & Restore Database (strictly SUPER_ADMIN only, files outside public webroot)
adminRouter.get('/backups', (_req, res) => {
  const backups = db
    .prepare(`
      SELECT b.*, u.username AS creator_username, u.full_name AS creator_name
      FROM backups_metadata b
      LEFT JOIN users u ON u.id = b.created_by
      ORDER BY b.id DESC
    `)
    .all();
  res.json({ backups });
});

adminRouter.post('/backups', (req, res) => {
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const filename = `smart_exam_backup_${timestamp}.sqlite`;
  const targetFile = path.resolve(BACKUPS_PATH, filename);
  if (!targetFile.startsWith(BACKUPS_PATH + path.sep)) {
    res.status(400).json({ error: 'Nama file backup tidak valid.' });
    return;
  }

  // Safely copy SQLite database after checkpointing WAL
  db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
  fs.copyFileSync(DB_PATH, targetFile);
  const stat = fs.statSync(targetFile);

  const ins = db
    .prepare(`INSERT INTO backups_metadata (filename, file_size, status, created_by) VALUES (?, ?, 'completed', ?)`)
    .run(filename, stat.size, req.authUser!.id);

  writeAuditLog({
    userId: req.authUser!.id,
    username: req.authUser!.username,
    roleCode: req.authUser!.role,
    actionType: 'CREATE_BACKUP',
    targetEntity: 'backup',
    targetId: Number(ins.lastInsertRowid),
    details: `Membuat backup database: ${filename} (${stat.size} bytes)`,
    ipAddress: getClientIp(req),
  });

  res.status(201).json({ message: 'Backup database berhasil dibuat.', filename, file_size: stat.size });
});

adminRouter.get('/backups/:id/download', (req, res) => {
  const row = db.prepare(`SELECT * FROM backups_metadata WHERE id = ?`).get(Number(req.params.id)) as
    | { filename: string }
    | undefined;
  if (!row) {
    res.status(404).json({ error: 'File backup tidak ditemukan.' });
    return;
  }
  const filePath = path.resolve(BACKUPS_PATH, row.filename);
  if (!filePath.startsWith(BACKUPS_PATH + path.sep) || !fs.existsSync(filePath)) {
    res.status(404).json({ error: 'File fisik backup tidak ditemukan di server.' });
    return;
  }
  res.download(filePath, row.filename);
});

adminRouter.post('/backups/:id/restore', (req, res) => {
  const backupId = Number(req.params.id);
  const row = db.prepare(`SELECT * FROM backups_metadata WHERE id = ?`).get(backupId) as
    | { id: number; filename: string }
    | undefined;
  if (!row) {
    res.status(404).json({ error: 'Backup tidak ditemukan.' });
    return;
  }
  const filePath = path.resolve(BACKUPS_PATH, row.filename);
  if (!filePath.startsWith(BACKUPS_PATH + path.sep) || !fs.existsSync(filePath)) {
    res.status(404).json({ error: 'File fisik backup tidak tersedia.' });
    return;
  }

  // Create safety pre-restore snapshot first
  const safetyName = `pre_restore_${Date.now()}.sqlite`;
  const safetyPath = path.resolve(BACKUPS_PATH, safetyName);
  db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
  fs.copyFileSync(DB_PATH, safetyPath);

  // Restore using SQLite VACUUM INTO / attach copy so active DB handle stays valid
  const escaped = filePath.replace(/'/g, "''");
  db.exec('PRAGMA foreign_keys = OFF;');
  try {
    db.exec(`ATTACH DATABASE '${escaped}' AS restore_src;`);
    const tables = db
      .prepare(`SELECT name FROM restore_src.sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'`)
      .all() as Array<{ name: string }>;
    for (const t of tables) {
      if (t.name === 'backups_metadata') continue;
      db.exec(`DELETE FROM main."${t.name}";`);
      db.exec(`INSERT INTO main."${t.name}" SELECT * FROM restore_src."${t.name}";`);
    }
    db.exec(`DETACH DATABASE restore_src;`);
    db.exec('PRAGMA foreign_keys = ON;');

    db.prepare(`UPDATE backups_metadata SET status = 'restored' WHERE id = ?`).run(backupId);
    writeAuditLog({
      userId: req.authUser!.id,
      username: req.authUser!.username,
      roleCode: req.authUser!.role,
      actionType: 'RESTORE_BACKUP',
      targetEntity: 'backup',
      targetId: backupId,
      details: `Memulihkan database dari backup ${row.filename}`,
      ipAddress: getClientIp(req),
    });

    res.json({ message: `Database berhasil dipulihkan dari ${row.filename}.` });
  } catch (err: unknown) {
    db.exec('PRAGMA foreign_keys = ON;');
    res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal memulihkan database.' });
  }
});
