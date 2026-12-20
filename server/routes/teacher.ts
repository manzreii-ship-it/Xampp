import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import { UPLOADS_PATH, db, getAllSettings } from '../db.ts';
import { computeEffectiveRemainingSeconds, gradeAndFinalizeAttempt, recalculateAttemptResult } from '../examEngine.ts';
import { authenticateMiddleware, getClientIp, requireRole, writeAuditLog } from '../security.ts';

export const teacherRouter = Router();
teacherRouter.use(authenticateMiddleware, requireRole('SUPER_ADMIN', 'GURU_PENGAWAS'));

// Helper: verify teacher ownership of exam/subject unless SUPER_ADMIN
function canManageExam(authUser: Express.Request['authUser'], examId: number): boolean {
  if (!authUser) return false;
  if (authUser.role === 'SUPER_ADMIN') return true;
  const row = db.prepare(`SELECT teacher_id FROM exams WHERE id = ?`).get(examId) as { teacher_id: number } | undefined;
  return Boolean(row && authUser.teacher_id && row.teacher_id === authUser.teacher_id);
}

// Reference lists for dropdowns (scoped appropriately)
teacherRouter.get('/references', (req, res) => {
  const u = req.authUser!;
  const subjectsSql =
    u.role === 'SUPER_ADMIN'
      ? `SELECT s.*, c.name AS class_name, d.code AS department_code FROM subjects s LEFT JOIN classes c ON c.id = s.class_id LEFT JOIN departments d ON d.id = s.department_id ORDER BY s.name ASC`
      : `SELECT s.*, c.name AS class_name, d.code AS department_code FROM subjects s LEFT JOIN classes c ON c.id = s.class_id LEFT JOIN departments d ON d.id = s.department_id WHERE s.teacher_id = ? OR s.teacher_id IS NULL ORDER BY s.name ASC`;
  const subjects = u.role === 'SUPER_ADMIN' ? db.prepare(subjectsSql).all() : db.prepare(subjectsSql).all(u.teacher_id || -1);
  const classes = db.prepare(`SELECT c.*, d.code AS department_code FROM classes c JOIN departments d ON d.id = c.department_id ORDER BY c.name ASC`).all();
  const departments = db.prepare(`SELECT * FROM departments WHERE status = 'active' ORDER BY code ASC`).all();
  const teachers = db.prepare(`SELECT t.id, u.full_name FROM teachers t JOIN users u ON u.id = t.user_id ORDER BY u.full_name ASC`).all();
  const academicYears = db.prepare(`SELECT * FROM academic_years ORDER BY name DESC`).all();
  const semesters = db.prepare(`SELECT * FROM semesters ORDER BY id ASC`).all();
  res.json({ subjects, classes, departments, teachers, academicYears, semesters });
});

// Teacher Dashboard
teacherRouter.get('/dashboard', (req, res) => {
  const u = req.authUser!;
  const whereTeacher = u.role === 'SUPER_ADMIN' ? '' : `WHERE e.teacher_id = ${Number(u.teacher_id || -1)}`;
  const activeExams = (db.prepare(`SELECT COUNT(*) AS c FROM exams e ${whereTeacher ? whereTeacher + " AND e.status='active'" : "WHERE e.status='active'"}`).get() as { c: number }).c;
  const upcomingExams = (db.prepare(`SELECT COUNT(*) AS c FROM exams e ${whereTeacher ? whereTeacher + " AND e.status IN ('draft','published')" : "WHERE e.status IN ('draft','published')"}`).get() as { c: number }).c;
  const closedExams = (db.prepare(`SELECT COUNT(*) AS c FROM exams e ${whereTeacher ? whereTeacher + " AND e.status='closed'" : "WHERE e.status='closed'"}`).get() as { c: number }).c;

  const participantCount = (
    db
      .prepare(`
        SELECT COUNT(*) AS c FROM exam_participants ep
        JOIN exams e ON e.id = ep.exam_id
        ${whereTeacher}
      `)
      .get() as { c: number }
  ).c;

  const recentExams = db
    .prepare(`
      SELECT e.*, s.name AS subject_name, es.exam_date, es.start_time, es.end_time,
             (SELECT COUNT(*) FROM exam_participants ep WHERE ep.exam_id = e.id) AS participant_count
      FROM exams e
      JOIN subjects s ON s.id = e.subject_id
      LEFT JOIN exam_schedules es ON es.exam_id = e.id
      ${whereTeacher}
      ORDER BY e.id DESC LIMIT 6
    `)
    .all();

  const recentLogs = db
    .prepare(`SELECT * FROM audit_logs WHERE user_id = ? ORDER BY id DESC LIMIT 10`)
    .all(u.id);

  res.json({
    stats: { activeExams, upcomingExams, closedExams, participantCount },
    recentExams,
    recentLogs,
  });
});

// ==================== BANK SOAL ====================
teacherRouter.get('/questions', (req, res) => {
  const u = req.authUser!;
  const subjectId = Number(req.query.subject_id || 0);
  const qType = String(req.query.question_type || '').trim();
  const category = String(req.query.category || '').trim();
  const search = String(req.query.search || '').trim();

  let sql = `
    SELECT q.*, s.name AS subject_name, s.code AS subject_code
    FROM questions q
    JOIN subjects s ON s.id = q.subject_id
    WHERE 1=1
  `;
  const params: Array<string | number | null> = [];

  if (u.role !== 'SUPER_ADMIN') {
    sql += ` AND (q.created_by_teacher_id = ? OR s.teacher_id = ?)`;
    params.push(u.teacher_id || -1, u.teacher_id || -1);
  }
  if (subjectId > 0) {
    sql += ` AND q.subject_id = ?`;
    params.push(subjectId);
  }
  if (qType) {
    sql += ` AND q.question_type = ?`;
    params.push(qType);
  }
  if (category) {
    sql += ` AND q.category LIKE ?`;
    params.push(`%${category}%`);
  }
  if (search) {
    sql += ` AND (q.question_text LIKE ? OR q.category LIKE ?)`;
    params.push(`%${search}%`, `%${search}%`);
  }
  sql += ` ORDER BY q.id DESC`;

  const questions = db.prepare(sql).all(...params) as Array<Record<string, unknown>>;
  const getOpts = db.prepare(`SELECT * FROM question_options WHERE question_id = ? ORDER BY sort_order ASC, id ASC`);
  for (const q of questions) {
    q.options = getOpts.all(Number(q.id));
  }
  res.json({ questions });
});

teacherRouter.post('/questions/upload-image', (req, res) => {
  const { data_url } = req.body || {};
  if (!data_url || typeof data_url !== 'string') {
    res.status(400).json({ error: 'Gambar tidak ditemukan.' });
    return;
  }
  const match = data_url.match(/^data:(image\/(?:png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!match) {
    res.status(400).json({ error: 'Format gambar harus PNG, JPG, atau WEBP.' });
    return;
  }
  const buf = Buffer.from(match[2], 'base64');
  if (buf.length > 2 * 1024 * 1024) {
    res.status(400).json({ error: 'Ukuran gambar maksimal 2 MB.' });
    return;
  }
  const ext = match[1].includes('png') ? 'png' : match[1].includes('webp') ? 'webp' : 'jpg';
  const filename = `qimg-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.${ext}`;
  const target = path.resolve(UPLOADS_PATH, filename);
  if (!target.startsWith(UPLOADS_PATH + path.sep)) {
    res.status(400).json({ error: 'Path tidak valid.' });
    return;
  }
  fs.writeFileSync(target, buf);
  res.json({ url: `/api/uploads/${filename}` });
});

teacherRouter.post('/questions', (req, res) => {
  const u = req.authUser!;
  const { subject_id, category, question_type, question_text, media_url, math_formula, table_json, table_rows, weight, internal_explanation, options } =
    req.body || {};

  if (!subject_id || !question_type || !question_text) {
    res.status(400).json({ error: 'Mata pelajaran, jenis soal, dan isi soal wajib diisi.' });
    return;
  }

  let tableVal: string | null = null;
  if (question_type === 'true_false_table') {
    const rawRows = Array.isArray(table_rows) ? table_rows : Array.isArray(table_json) ? table_json : [];
    const cleanRows = rawRows
      .map((r: { statement?: string; correct?: string }) => ({
        statement: String(r?.statement || '').trim(),
        correct: String(r?.correct || '').trim().toUpperCase(),
      }))
      .filter((r: { statement: string; correct: string }) => r.statement && (r.correct === 'BENAR' || r.correct === 'SALAH'));
    if (!cleanRows.length) {
      res.status(400).json({ error: 'Tabel Benar/Salah wajib memiliki minimal 1 baris pernyataan.' });
      return;
    }
    tableVal = JSON.stringify(cleanRows);
  } else if (table_json) {
    tableVal = typeof table_json === 'string' ? table_json : JSON.stringify(table_json);
  }

  db.exec('BEGIN IMMEDIATE');
  try {
    const ins = db
      .prepare(`
        INSERT INTO questions (
          subject_id, created_by_teacher_id, category, question_type, question_text,
          media_url, math_formula, table_json, weight, internal_explanation
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        Number(subject_id),
        u.teacher_id || null,
        category ? String(category).trim() : 'Umum',
        question_type,
        String(question_text).trim(),
        media_url ? String(media_url).trim() : null,
        math_formula ? String(math_formula).trim() : null,
        tableVal,
        Number(weight || 1),
        internal_explanation ? String(internal_explanation).trim() : null
      );

    const questionId = Number(ins.lastInsertRowid);

    if (question_type !== 'essay' && question_type !== 'true_false_table' && Array.isArray(options)) {
      const insOpt = db.prepare(`
        INSERT INTO question_options (question_id, option_label, option_text, media_url, is_correct, sort_order)
        VALUES (?, ?, ?, ?, ?, ?)
      `);
      options.forEach((opt: { label?: string; text?: string; media_url?: string | null; is_correct?: boolean }, idx: number) => {
        insOpt.run(
          questionId,
          opt.label || String.fromCharCode(65 + idx),
          String(opt.text || '').trim() || '[Gambar]',
          opt.media_url ? String(opt.media_url).trim() : null,
          opt.is_correct ? 1 : 0,
          idx + 1
        );
      });
    }

    writeAuditLog({
      userId: u.id,
      username: u.username,
      roleCode: u.role,
      actionType: 'CREATE_QUESTION',
      targetEntity: 'question',
      targetId: questionId,
      details: `Membuat soal ${question_type} pada mapel ID ${subject_id}`,
      ipAddress: getClientIp(req),
    });

    db.exec('COMMIT');
    res.status(201).json({ message: 'Soal berhasil disimpan ke Bank Soal.', id: questionId });
  } catch (err: unknown) {
    db.exec('ROLLBACK');
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal menyimpan soal.' });
  }
});

teacherRouter.put('/questions/:id', (req, res) => {
  const u = req.authUser!;
  const questionId = Number(req.params.id);
  const { subject_id, category, question_type, question_text, media_url, math_formula, table_json, table_rows, weight, internal_explanation, options } =
    req.body || {};

  const existing = db.prepare(`SELECT created_by_teacher_id FROM questions WHERE id = ?`).get(questionId) as
    | { created_by_teacher_id: number | null }
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Soal tidak ditemukan.' });
    return;
  }
  if (u.role !== 'SUPER_ADMIN' && existing.created_by_teacher_id && existing.created_by_teacher_id !== u.teacher_id) {
    res.status(403).json({ error: 'Anda tidak berwenang mengubah soal guru lain.' });
    return;
  }

  let tableVal: string | null = null;
  if (question_type === 'true_false_table') {
    const rawRows = Array.isArray(table_rows) ? table_rows : Array.isArray(table_json) ? table_json : [];
    const cleanRows = rawRows
      .map((r: { statement?: string; correct?: string }) => ({
        statement: String(r?.statement || '').trim(),
        correct: String(r?.correct || '').trim().toUpperCase(),
      }))
      .filter((r: { statement: string; correct: string }) => r.statement && (r.correct === 'BENAR' || r.correct === 'SALAH'));
    tableVal = JSON.stringify(cleanRows);
  } else if (table_json) {
    tableVal = typeof table_json === 'string' ? table_json : JSON.stringify(table_json);
  }

  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare(`
      UPDATE questions
      SET subject_id = ?, category = ?, question_type = ?, question_text = ?,
          media_url = ?, math_formula = ?, table_json = ?, weight = ?, internal_explanation = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(
      Number(subject_id),
      category ? String(category).trim() : 'Umum',
      question_type,
      String(question_text).trim(),
      media_url ? String(media_url).trim() : null,
      math_formula ? String(math_formula).trim() : null,
      tableVal,
      Number(weight || 1),
      internal_explanation ? String(internal_explanation).trim() : null,
      questionId
    );

    db.prepare(`DELETE FROM question_options WHERE question_id = ?`).run(questionId);
    if (question_type !== 'essay' && question_type !== 'true_false_table' && Array.isArray(options)) {
      const insOpt = db.prepare(`
        INSERT INTO question_options (question_id, option_label, option_text, media_url, is_correct, sort_order)
        VALUES (?, ?, ?, ?, ?, ?)
      `);
      options.forEach((opt: { label?: string; text?: string; media_url?: string | null; is_correct?: boolean }, idx: number) => {
        insOpt.run(
          questionId,
          opt.label || String.fromCharCode(65 + idx),
          String(opt.text || '').trim() || '[Gambar]',
          opt.media_url ? String(opt.media_url).trim() : null,
          opt.is_correct ? 1 : 0,
          idx + 1
        );
      });
    }

    writeAuditLog({
      userId: u.id,
      username: u.username,
      roleCode: u.role,
      actionType: 'UPDATE_QUESTION',
      targetEntity: 'question',
      targetId: questionId,
      details: `Memperbarui butir soal #${questionId}`,
      ipAddress: getClientIp(req),
    });

    db.exec('COMMIT');
    res.json({ message: 'Soal berhasil diperbarui.' });
  } catch (err: unknown) {
    db.exec('ROLLBACK');
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal memperbarui soal.' });
  }
});

teacherRouter.delete('/questions/:id', (req, res) => {
  const u = req.authUser!;
  const questionId = Number(req.params.id);
  const existing = db.prepare(`SELECT created_by_teacher_id FROM questions WHERE id = ?`).get(questionId) as
    | { created_by_teacher_id: number | null }
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Soal tidak ditemukan.' });
    return;
  }
  if (u.role !== 'SUPER_ADMIN' && existing.created_by_teacher_id && existing.created_by_teacher_id !== u.teacher_id) {
    res.status(403).json({ error: 'Anda tidak berwenang menghapus soal ini.' });
    return;
  }
  db.prepare(`DELETE FROM questions WHERE id = ?`).run(questionId);
  writeAuditLog({
    userId: u.id,
    username: u.username,
    roleCode: u.role,
    actionType: 'DELETE_QUESTION',
    targetEntity: 'question',
    targetId: questionId,
    details: `Menghapus butir soal #${questionId}`,
    ipAddress: getClientIp(req),
  });
  res.json({ message: 'Soal dihapus.' });
});

// Import questions JSON/CSV batch
teacherRouter.post('/questions/import', (req, res) => {
  const u = req.authUser!;
  const { subject_id, questions } = req.body || {};
  if (!subject_id || !Array.isArray(questions) || questions.length === 0) {
    res.status(400).json({ error: 'Mata pelajaran dan daftar soal wajib diisi.' });
    return;
  }

  db.exec('BEGIN IMMEDIATE');
  try {
    let count = 0;
    for (const q of questions) {
      if (!q.question_text || !q.question_type) continue;
      const ins = db
        .prepare(`
          INSERT INTO questions (subject_id, created_by_teacher_id, category, question_type, question_text, weight, internal_explanation)
          VALUES (?, ?, ?, ?, ?, ?, ?)
        `)
        .run(
          Number(subject_id),
          u.teacher_id || null,
          q.category || 'Import',
          q.question_type,
          String(q.question_text).trim(),
          Number(q.weight || 1),
          q.internal_explanation || null
        );
      const qId = Number(ins.lastInsertRowid);
      if (q.question_type !== 'essay' && Array.isArray(q.options)) {
        const insOpt = db.prepare(`INSERT INTO question_options (question_id, option_label, option_text, is_correct, sort_order) VALUES (?, ?, ?, ?, ?)`);
        q.options.forEach((opt: { label?: string; text: string; is_correct?: boolean }, idx: number) => {
          insOpt.run(qId, opt.label || String.fromCharCode(65 + idx), String(opt.text || ''), opt.is_correct ? 1 : 0, idx + 1);
        });
      }
      count++;
    }
    db.exec('COMMIT');
    res.json({ message: `${count} soal berhasil diimpor.`, imported: count });
  } catch (err: unknown) {
    db.exec('ROLLBACK');
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal impor soal.' });
  }
});

// ==================== EXAMS ====================
teacherRouter.get('/exams', (req, res) => {
  const u = req.authUser!;
  let sql = `
    SELECT e.*, s.name AS subject_name, s.code AS subject_code,
           c.name AS class_name, d.code AS department_code,
           tu.full_name AS teacher_name,
           es.exam_date, es.start_time, es.end_time,
           (SELECT COUNT(*) FROM exam_questions eq WHERE eq.exam_id = e.id) AS assigned_question_count,
           (SELECT COUNT(*) FROM exam_participants ep WHERE ep.exam_id = e.id) AS participant_count
    FROM exams e
    JOIN subjects s ON s.id = e.subject_id
    LEFT JOIN classes c ON c.id = e.class_id
    LEFT JOIN departments d ON d.id = e.department_id
    JOIN teachers t ON t.id = e.teacher_id
    JOIN users tu ON tu.id = t.user_id
    LEFT JOIN exam_schedules es ON es.exam_id = e.id
    WHERE 1=1
  `;
  const params: Array<string | number | null> = [];
  if (u.role !== 'SUPER_ADMIN') {
    sql += ` AND e.teacher_id = ?`;
    params.push(u.teacher_id || -1);
  }
  sql += ` ORDER BY e.id DESC`;
  res.json({ exams: db.prepare(sql).all(...params) });
});

teacherRouter.post('/exams', (req, res) => {
  const u = req.authUser!;
  const b = req.body || {};
  const teacherId = u.role === 'SUPER_ADMIN' && b.teacher_id ? Number(b.teacher_id) : u.teacher_id;
  if (!b.title || !b.subject_id || !teacherId) {
    res.status(400).json({ error: 'Judul ujian, mata pelajaran, dan guru pengawas wajib ditentukan.' });
    return;
  }

  const token = b.exam_token ? String(b.exam_token).trim().toUpperCase() : crypto.randomBytes(3).toString('hex').toUpperCase();

  db.exec('BEGIN IMMEDIATE');
  try {
    const ins = db
      .prepare(`
        INSERT INTO exams (
          title, description, subject_id, class_id, department_id, teacher_id,
          academic_year_id, semester_id, duration_minutes, question_limit, exam_token,
          max_attempts, shuffle_questions, shuffle_options, allow_navigation, passing_score, status
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        String(b.title).trim(),
        b.description ? String(b.description).trim() : null,
        Number(b.subject_id),
        b.class_id ? Number(b.class_id) : null,
        b.department_id ? Number(b.department_id) : null,
        teacherId,
        b.academic_year_id ? Number(b.academic_year_id) : null,
        b.semester_id ? Number(b.semester_id) : null,
        Math.max(5, Number(b.duration_minutes || 60)),
        Math.max(1, Number(b.question_limit || 20)),
        token,
        Math.max(1, Number(b.max_attempts || 1)),
        b.shuffle_questions === false || b.shuffle_questions === 0 ? 0 : 1,
        b.shuffle_options === false || b.shuffle_options === 0 ? 0 : 1,
        b.allow_navigation === false || b.allow_navigation === 0 ? 0 : 1,
        Number(b.passing_score || 75),
        ['draft', 'published', 'active', 'closed'].includes(b.status) ? b.status : 'draft'
      );

    const examId = Number(ins.lastInsertRowid);

    if (b.exam_date && b.start_time && b.end_time) {
      db.prepare(`INSERT INTO exam_schedules (exam_id, exam_date, start_time, end_time) VALUES (?, ?, ?, ?)`).run(
        examId,
        String(b.exam_date),
        String(b.start_time),
        String(b.end_time)
      );
    }

    // Optional auto-enroll class students
    if (b.auto_enroll_class && b.class_id) {
      const classStudents = db.prepare(`SELECT id FROM students WHERE class_id = ?`).all(Number(b.class_id)) as Array<{ id: number }>;
      const insPart = db.prepare(`INSERT OR IGNORE INTO exam_participants (exam_id, student_id) VALUES (?, ?)`);
      for (const st of classStudents) insPart.run(examId, st.id);
    }

    writeAuditLog({
      userId: u.id,
      username: u.username,
      roleCode: u.role,
      actionType: 'CREATE_EXAM',
      targetEntity: 'exam',
      targetId: examId,
      details: `Membuat ujian "${String(b.title).trim()}" (Token: ${token})`,
      ipAddress: getClientIp(req),
    });

    db.exec('COMMIT');
    res.status(201).json({ message: 'Ujian berhasil dibuat.', id: examId, exam_token: token });
  } catch (err: unknown) {
    db.exec('ROLLBACK');
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal membuat ujian.' });
  }
});

teacherRouter.put('/exams/:id', (req, res) => {
  const u = req.authUser!;
  const examId = Number(req.params.id);
  if (!canManageExam(u, examId)) {
    res.status(403).json({ error: 'Anda tidak berwenang mengubah ujian ini.' });
    return;
  }
  const b = req.body || {};
  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare(`
      UPDATE exams SET
        title = ?, description = ?, subject_id = ?, class_id = ?, department_id = ?,
        duration_minutes = ?, question_limit = ?, exam_token = ?, max_attempts = ?,
        shuffle_questions = ?, shuffle_options = ?, allow_navigation = ?, passing_score = ?,
        status = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(
      String(b.title).trim(),
      b.description ? String(b.description).trim() : null,
      Number(b.subject_id),
      b.class_id ? Number(b.class_id) : null,
      b.department_id ? Number(b.department_id) : null,
      Math.max(5, Number(b.duration_minutes || 60)),
      Math.max(1, Number(b.question_limit || 20)),
      String(b.exam_token || '').trim().toUpperCase(),
      Math.max(1, Number(b.max_attempts || 1)),
      b.shuffle_questions ? 1 : 0,
      b.shuffle_options ? 1 : 0,
      b.allow_navigation ? 1 : 0,
      Number(b.passing_score || 75),
      ['draft', 'published', 'active', 'closed'].includes(b.status) ? b.status : 'draft',
      examId
    );

    if (b.exam_date && b.start_time && b.end_time) {
      db.prepare(`
        INSERT INTO exam_schedules (exam_id, exam_date, start_time, end_time) VALUES (?, ?, ?, ?)
        ON CONFLICT(exam_id) DO UPDATE SET exam_date = excluded.exam_date, start_time = excluded.start_time, end_time = excluded.end_time
      `).run(examId, String(b.exam_date), String(b.start_time), String(b.end_time));
    }

    writeAuditLog({
      userId: u.id,
      username: u.username,
      roleCode: u.role,
      actionType: 'UPDATE_EXAM',
      targetEntity: 'exam',
      targetId: examId,
      details: `Memperbarui konfigurasi ujian "${String(b.title).trim()}" (Status: ${b.status})`,
      ipAddress: getClientIp(req),
    });

    db.exec('COMMIT');
    res.json({ message: 'Ujian berhasil diperbarui.' });
  } catch (err: unknown) {
    db.exec('ROLLBACK');
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal memperbarui ujian.' });
  }
});

teacherRouter.delete('/exams/:id', (req, res) => {
  const u = req.authUser!;
  const examId = Number(req.params.id);
  if (!canManageExam(u, examId)) {
    res.status(403).json({ error: 'Anda tidak berwenang menghapus ujian ini.' });
    return;
  }
  const ex = db.prepare(`SELECT title FROM exams WHERE id = ?`).get(examId) as { title: string } | undefined;
  db.prepare(`DELETE FROM exams WHERE id = ?`).run(examId);
  writeAuditLog({
    userId: u.id,
    username: u.username,
    roleCode: u.role,
    actionType: 'DELETE_EXAM',
    targetEntity: 'exam',
    targetId: examId,
    details: `Menghapus ujian "${ex?.title || examId}"`,
    ipAddress: getClientIp(req),
  });
  res.json({ message: 'Ujian berhasil dihapus.' });
});

// Assign questions from bank to exam
teacherRouter.get('/exams/:id/questions', (req, res) => {
  const examId = Number(req.params.id);
  if (!canManageExam(req.authUser, examId)) {
    res.status(403).json({ error: 'Akses ditolak.' });
    return;
  }
  const assigned = db
    .prepare(`
      SELECT eq.id AS link_id, eq.sort_order, q.*
      FROM exam_questions eq
      JOIN questions q ON q.id = eq.question_id
      WHERE eq.exam_id = ?
      ORDER BY eq.sort_order ASC, eq.id ASC
    `)
    .all(examId);
  res.json({ assigned });
});

teacherRouter.post('/exams/:id/questions', (req, res) => {
  const examId = Number(req.params.id);
  if (!canManageExam(req.authUser, examId)) {
    res.status(403).json({ error: 'Akses ditolak.' });
    return;
  }
  const { question_ids } = req.body || {};
  if (!Array.isArray(question_ids)) {
    res.status(400).json({ error: 'Daftar ID soal harus berupa array.' });
    return;
  }
  db.exec('BEGIN IMMEDIATE');
  db.prepare(`DELETE FROM exam_questions WHERE exam_id = ?`).run(examId);
  const ins = db.prepare(`INSERT OR IGNORE INTO exam_questions (exam_id, question_id, sort_order) VALUES (?, ?, ?)`);
  question_ids.forEach((qid: number, idx: number) => ins.run(examId, Number(qid), idx + 1));
  db.exec('COMMIT');
  res.json({ message: `${question_ids.length} soal berhasil ditautkan ke ujian.` });
});

// Manage exam participants
teacherRouter.get('/exams/:id/participants', (req, res) => {
  const examId = Number(req.params.id);
  if (!canManageExam(req.authUser, examId)) {
    res.status(403).json({ error: 'Akses ditolak.' });
    return;
  }
  const participants = db
    .prepare(`
      SELECT ep.id AS participant_id, s.id AS student_id, s.nis, u.full_name, c.name AS class_name, d.code AS department_code,
             (SELECT status FROM exam_attempts ea WHERE ea.exam_id = ep.exam_id AND ea.student_id = s.id ORDER BY ea.id DESC LIMIT 1) AS attempt_status,
             (SELECT COUNT(*) FROM student_answers sa JOIN exam_attempts ea ON ea.id = sa.attempt_id WHERE ea.exam_id = ep.exam_id AND ea.student_id = s.id) AS answered_count
      FROM exam_participants ep
      JOIN students s ON s.id = ep.student_id
      JOIN users u ON u.id = s.user_id
      JOIN classes c ON c.id = s.class_id
      JOIN departments d ON d.id = s.department_id
      WHERE ep.exam_id = ?
      ORDER BY c.name ASC, u.full_name ASC
    `)
    .all(examId);

  const availableStudents = db
    .prepare(`
      SELECT s.id AS student_id, s.nis, u.full_name, c.name AS class_name, s.class_id
      FROM students s
      JOIN users u ON u.id = s.user_id
      JOIN classes c ON c.id = s.class_id
      WHERE u.status = 'active'
        AND s.id NOT IN (SELECT student_id FROM exam_participants WHERE exam_id = ?)
      ORDER BY c.name ASC, u.full_name ASC
    `)
    .all(examId);

  res.json({ participants, availableStudents });
});

teacherRouter.post('/exams/:id/participants', (req, res) => {
  const examId = Number(req.params.id);
  if (!canManageExam(req.authUser, examId)) {
    res.status(403).json({ error: 'Akses ditolak.' });
    return;
  }
  const { student_ids, class_id } = req.body || {};
  let ids: number[] = Array.isArray(student_ids) ? student_ids.map(Number) : [];
  if (class_id) {
    const classStudents = db.prepare(`SELECT id FROM students WHERE class_id = ?`).all(Number(class_id)) as Array<{ id: number }>;
    ids = classStudents.map((s) => s.id);
  }
  const ins = db.prepare(`INSERT OR IGNORE INTO exam_participants (exam_id, student_id) VALUES (?, ?)`);
  for (const sid of ids) ins.run(examId, sid);
  res.json({ message: `${ids.length} peserta ditambahkan.` });
});

teacherRouter.delete('/exams/:id/participants/:studentId', (req, res) => {
  const examId = Number(req.params.id);
  const studentId = Number(req.params.studentId);
  if (!canManageExam(req.authUser, examId)) {
    res.status(403).json({ error: 'Akses ditolak.' });
    return;
  }
  const started = db.prepare(`SELECT id FROM exam_attempts WHERE exam_id = ? AND student_id = ?`).get(examId, studentId);
  if (started) {
    res.status(400).json({ error: 'Peserta tidak dapat dihapus karena sudah memulai percobaan ujian.' });
    return;
  }
  db.prepare(`DELETE FROM exam_participants WHERE exam_id = ? AND student_id = ?`).run(examId, studentId);
  res.json({ message: 'Peserta dihapus dari daftar ujian.' });
});

// ==================== REAL-TIME MONITORING (AJAX POLLING) ====================
teacherRouter.get('/monitoring/:examId', (req, res) => {
  const examId = Number(req.params.examId);
  if (!canManageExam(req.authUser, examId)) {
    res.status(403).json({ error: 'Akses ditolak.' });
    return;
  }

  const exam = db.prepare(`SELECT id, title, duration_minutes, question_limit, status, exam_token FROM exams WHERE id = ?`).get(examId);
  const rows = db
    .prepare(`
      SELECT s.id AS student_id, s.nis, u.id AS user_id, u.full_name, c.name AS class_name,
             ea.id AS attempt_id, ea.started_at, ea.expires_at, ea.extra_minutes,
             ea.submitted_at, ea.last_heartbeat_at, ea.connection_status, ea.status AS attempt_status,
             ea.warning_count, ea.warning_level,
             (SELECT COUNT(*) FROM attempt_questions aq WHERE aq.attempt_id = ea.id) AS total_questions,
             (SELECT COUNT(*) FROM student_answers sa WHERE sa.attempt_id = ea.id AND (
                (sa.selected_option_ids_json IS NOT NULL AND sa.selected_option_ids_json != '[]')
                OR (sa.essay_text IS NOT NULL AND TRIM(sa.essay_text) != '')
                OR (sa.table_answers_json IS NOT NULL AND sa.table_answers_json != '{}' AND sa.table_answers_json != '[]')
             )) AS answered_questions
      FROM exam_participants ep
      JOIN students s ON s.id = ep.student_id
      JOIN users u ON u.id = s.user_id
      JOIN classes c ON c.id = s.class_id
      LEFT JOIN exam_attempts ea ON ea.exam_id = ep.exam_id AND ea.student_id = s.id
        AND ea.id = (SELECT MAX(id) FROM exam_attempts WHERE exam_id = ep.exam_id AND student_id = s.id)
      WHERE ep.exam_id = ?
      ORDER BY c.name ASC, u.full_name ASC
    `)
    .all(examId) as Array<Record<string, unknown>>;

  const now = Date.now();
  const participants = rows.map((r) => {
    let remainingSeconds = 0;
    let liveStatus = 'BELUM MULAI';
    let connection = 'OFFLINE';

    if (r.attempt_id) {
      if (r.attempt_status === 'in_progress') {
        remainingSeconds = computeEffectiveRemainingSeconds(Number(r.attempt_id));
        if (remainingSeconds <= 0) {
          gradeAndFinalizeAttempt(Number(r.attempt_id), 'auto_submitted');
          liveStatus = 'SELESAI';
          connection = 'OFFLINE';
        } else {
          liveStatus = 'SEDANG MENGERJAKAN';
          const lastHb = r.last_heartbeat_at ? new Date(String(r.last_heartbeat_at).replace(' ', 'T') + 'Z').getTime() : 0;
          if (r.connection_status === 'OFFLINE') {
            connection = 'TERPUTUS';
          } else if (now - lastHb > 25000) {
            connection = 'TERPUTUS';
          } else {
            connection = 'ONLINE';
          }
        }
      } else {
        liveStatus = 'SELESAI';
        connection = 'OFFLINE';
      }
    }

    return {
      ...r,
      remaining_seconds: remainingSeconds,
      live_status: liveStatus,
      connection_display: connection,
    };
  });

  const recentEvents = db
    .prepare(`
      SELECT se.*, u.full_name, s.nis
      FROM security_events se
      JOIN users u ON u.id = se.user_id
      LEFT JOIN students s ON s.user_id = u.id
      WHERE se.exam_id = ?
      ORDER BY se.id DESC LIMIT 30
    `)
    .all(examId);

  const settings = getAllSettings();
  res.json({
    exam,
    participants,
    recentEvents,
    pollingIntervalSec: Number(settings.polling_interval_sec || 5),
    serverTime: new Date().toISOString(),
  });
});

// Add extra time with mandatory reason
teacherRouter.post('/monitoring/attempts/:attemptId/extra-time', (req, res) => {
  const attemptId = Number(req.params.attemptId);
  const { minutes, reason } = req.body || {};
  const mins = Number(minutes);
  if (!mins || mins < 1 || mins > 120 || !reason || String(reason).trim().length < 3) {
    res.status(400).json({ error: 'Tambahan waktu (1-120 menit) dan alasan wajib diisi.' });
    return;
  }

  const attempt = db.prepare(`SELECT exam_id, status FROM exam_attempts WHERE id = ?`).get(attemptId) as
    | { exam_id: number; status: string }
    | undefined;
  if (!attempt || !canManageExam(req.authUser, attempt.exam_id)) {
    res.status(403).json({ error: 'Akses ditolak.' });
    return;
  }
  if (attempt.status !== 'in_progress') {
    res.status(400).json({ error: 'Ujian peserta sudah selesai.' });
    return;
  }

  db.prepare(`UPDATE exam_attempts SET extra_minutes = extra_minutes + ? WHERE id = ?`).run(mins, attemptId);
  writeAuditLog({
    userId: req.authUser!.id,
    username: req.authUser!.username,
    roleCode: req.authUser!.role,
    actionType: 'ADD_EXTRA_TIME',
    targetEntity: 'exam_attempt',
    targetId: attemptId,
    details: `Menambah waktu +${mins} menit. Alasan: ${String(reason).trim()}`,
    ipAddress: getClientIp(req),
  });

  res.json({ message: `Waktu ujian peserta ditambah ${mins} menit.` });
});

// Force end exam with confirmation
teacherRouter.post('/monitoring/attempts/:attemptId/force-end', (req, res) => {
  const attemptId = Number(req.params.attemptId);
  const { reason } = req.body || {};
  const attempt = db.prepare(`SELECT exam_id FROM exam_attempts WHERE id = ?`).get(attemptId) as { exam_id: number } | undefined;
  if (!attempt || !canManageExam(req.authUser, attempt.exam_id)) {
    res.status(403).json({ error: 'Akses ditolak.' });
    return;
  }
  const result = gradeAndFinalizeAttempt(
    attemptId,
    'terminated',
    req.authUser!.id,
    req.authUser!.username,
    req.authUser!.role,
    getClientIp(req)
  );
  if (reason) {
    writeAuditLog({
      userId: req.authUser!.id,
      username: req.authUser!.username,
      roleCode: req.authUser!.role,
      actionType: 'FORCE_END_REASON',
      targetEntity: 'exam_attempt',
      targetId: attemptId,
      details: `Alasan penghentian ujian: ${String(reason).trim()}`,
      ipAddress: getClientIp(req),
    });
  }
  res.json({ message: 'Ujian peserta berhasil dihentikan dan dinilai.', result });
});

// View saved answers of an attempt
teacherRouter.get('/monitoring/attempts/:attemptId/answers', (req, res) => {
  const attemptId = Number(req.params.attemptId);
  const attempt = db.prepare(`SELECT exam_id FROM exam_attempts WHERE id = ?`).get(attemptId) as { exam_id: number } | undefined;
  if (!attempt || !canManageExam(req.authUser, attempt.exam_id)) {
    res.status(403).json({ error: 'Akses ditolak.' });
    return;
  }
  const answers = db
    .prepare(`
      SELECT aq.display_order, q.id AS question_id, q.question_type, q.question_text, q.table_json, q.weight,
             sa.selected_option_ids_json, sa.essay_text, sa.table_answers_json, sa.is_correct, sa.score_awarded, sa.grading_note, sa.saved_at
      FROM attempt_questions aq
      JOIN questions q ON q.id = aq.question_id
      LEFT JOIN student_answers sa ON sa.attempt_id = aq.attempt_id AND sa.question_id = aq.question_id
      WHERE aq.attempt_id = ?
      ORDER BY aq.display_order ASC
    `)
    .all(attemptId);
  const events = db.prepare(`SELECT * FROM security_events WHERE attempt_id = ? ORDER BY id DESC`).all(attemptId);
  res.json({ answers, events });
});

// Review security event & add proctor note
teacherRouter.post('/security-events/:eventId/review', (req, res) => {
  const eventId = Number(req.params.eventId);
  const { review_status, reviewer_note } = req.body || {};
  const ev = db.prepare(`SELECT exam_id FROM security_events WHERE id = ?`).get(eventId) as { exam_id: number | null } | undefined;
  if (!ev) {
    res.status(404).json({ error: 'Kejadian tidak ditemukan.' });
    return;
  }
  if (ev.exam_id && !canManageExam(req.authUser, ev.exam_id)) {
    res.status(403).json({ error: 'Akses ditolak.' });
    return;
  }
  db.prepare(`
    UPDATE security_events
    SET review_status = ?, reviewer_note = ?, reviewed_by = ?, reviewed_at = datetime('now')
    WHERE id = ?
  `).run(
    ['reviewed', 'excused', 'flagged'].includes(review_status) ? review_status : 'reviewed',
    reviewer_note ? String(reviewer_note).trim() : null,
    req.authUser!.id,
    eventId
  );

  writeAuditLog({
    userId: req.authUser!.id,
    username: req.authUser!.username,
    roleCode: req.authUser!.role,
    actionType: 'REVIEW_SECURITY_EVENT',
    targetEntity: 'security_event',
    targetId: eventId,
    details: `Meninjau kejadian keamanan (${review_status}): ${reviewer_note || '-'}`,
    ipAddress: getClientIp(req),
  });
  res.json({ message: 'Status kejadian berhasil diperbarui.' });
});

// ==================== RESULTS & GRADING ====================
teacherRouter.get('/results', (req, res) => {
  const u = req.authUser!;
  const examId = Number(req.query.exam_id || 0);
  const classId = Number(req.query.class_id || 0);
  const deptId = Number(req.query.department_id || 0);
  const subjectId = Number(req.query.subject_id || 0);

  let sql = `
    SELECT er.*, e.title AS exam_title, e.passing_score, e.results_published,
           sub.name AS subject_name, s.nis, u.full_name AS student_name,
           c.name AS class_name, d.code AS department_code,
           ea.started_at, ea.submitted_at, ea.status AS attempt_status, ea.warning_count, ea.warning_level
    FROM exam_results er
    JOIN exam_attempts ea ON ea.id = er.attempt_id
    JOIN exams e ON e.id = er.exam_id
    JOIN subjects sub ON sub.id = e.subject_id
    JOIN students s ON s.id = er.student_id
    JOIN users u ON u.id = s.user_id
    JOIN classes c ON c.id = s.class_id
    JOIN departments d ON d.id = s.department_id
    WHERE 1=1
  `;
  const params: Array<string | number | null> = [];
  if (u.role !== 'SUPER_ADMIN') {
    sql += ` AND e.teacher_id = ?`;
    params.push(u.teacher_id || -1);
  }
  if (examId > 0) {
    sql += ` AND er.exam_id = ?`;
    params.push(examId);
  }
  if (classId > 0) {
    sql += ` AND s.class_id = ?`;
    params.push(classId);
  }
  if (deptId > 0) {
    sql += ` AND s.department_id = ?`;
    params.push(deptId);
  }
  if (subjectId > 0) {
    sql += ` AND e.subject_id = ?`;
    params.push(subjectId);
  }
  sql += ` ORDER BY er.updated_at DESC`;

  res.json({ results: db.prepare(sql).all(...params) });
});

// Grade essay / adjust score with audit
teacherRouter.post('/results/attempt/:attemptId/grade', (req, res) => {
  const attemptId = Number(req.params.attemptId);
  const { grades } = req.body || {};
  const attempt = db.prepare(`SELECT exam_id FROM exam_attempts WHERE id = ?`).get(attemptId) as { exam_id: number } | undefined;
  if (!attempt || !canManageExam(req.authUser, attempt.exam_id)) {
    res.status(403).json({ error: 'Akses ditolak.' });
    return;
  }
  if (!Array.isArray(grades)) {
    res.status(400).json({ error: 'Data penilaian tidak valid.' });
    return;
  }

  db.exec('BEGIN IMMEDIATE');
  try {
    for (const g of grades) {
      db.prepare(`
        INSERT INTO student_answers (attempt_id, question_id, score_awarded, graded_by_teacher_id, grading_note)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(attempt_id, question_id) DO UPDATE SET
          score_awarded = excluded.score_awarded,
          graded_by_teacher_id = excluded.graded_by_teacher_id,
          grading_note = excluded.grading_note
      `).run(
        attemptId,
        Number(g.question_id),
        Math.max(0, Number(g.score_awarded || 0)),
        req.authUser!.teacher_id || null,
        g.grading_note ? String(g.grading_note).trim() : null
      );
    }

    recalculateAttemptResult(attemptId);

    writeAuditLog({
      userId: req.authUser!.id,
      username: req.authUser!.username,
      roleCode: req.authUser!.role,
      actionType: 'GRADE_OR_CORRECT_SCORE',
      targetEntity: 'exam_attempt',
      targetId: attemptId,
      details: `Melakukan penilaian esai / koreksi nilai pada percobaan #${attemptId}`,
      ipAddress: getClientIp(req),
    });

    db.exec('COMMIT');
    res.json({ message: 'Nilai berhasil diperbarui dan dihitung ulang.' });
  } catch (err: unknown) {
    db.exec('ROLLBACK');
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal menyimpan nilai.' });
  }
});

// Publish / Unpublish exam results
teacherRouter.post('/exams/:id/publish-results', (req, res) => {
  const examId = Number(req.params.id);
  if (!canManageExam(req.authUser, examId)) {
    res.status(403).json({ error: 'Akses ditolak.' });
    return;
  }
  const publish = req.body?.publish ? 1 : 0;
  db.exec('BEGIN IMMEDIATE');
  db.prepare(`UPDATE exams SET results_published = ? WHERE id = ?`).run(publish, examId);
  db.prepare(`UPDATE exam_results SET is_published = ? WHERE exam_id = ?`).run(publish, examId);
  writeAuditLog({
    userId: req.authUser!.id,
    username: req.authUser!.username,
    roleCode: req.authUser!.role,
    actionType: publish ? 'PUBLISH_RESULTS' : 'UNPUBLISH_RESULTS',
    targetEntity: 'exam',
    targetId: examId,
    details: `${publish ? 'Mempublikasikan' : 'Menarik publikasi'} hasil ujian #${examId}`,
    ipAddress: getClientIp(req),
  });
  db.exec('COMMIT');
  res.json({ message: publish ? 'Hasil ujian berhasil dipublikasikan ke siswa.' : 'Publikasi hasil ujian ditarik.' });
});
