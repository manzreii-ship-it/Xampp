import { Router } from 'express';
import { db, getAllSettings } from '../db.ts';
import { computeEffectiveRemainingSeconds, gradeAndFinalizeAttempt, startOrResumeAttempt } from '../examEngine.ts';
import { authenticateMiddleware, computeWarningLevel, getClientIp, requireRole } from '../security.ts';

export const studentRouter = Router();
studentRouter.use(authenticateMiddleware, requireRole('SISWA'));

function requireStudentId(req: Express.Request): number {
  const sid = req.authUser?.student_id;
  if (!sid) throw new Error('Profil siswa tidak ditemukan.');
  return sid;
}

// Student Dashboard
studentRouter.get('/dashboard', (req, res) => {
  const studentId = requireStudentId(req);
  const profile = db
    .prepare(`
      SELECT s.id, s.nis, s.gender, u.full_name, u.username, c.name AS class_name,
             d.code AS department_code, d.name AS department_name, ay.name AS academic_year
      FROM students s
      JOIN users u ON u.id = s.user_id
      JOIN classes c ON c.id = s.class_id
      JOIN departments d ON d.id = s.department_id
      JOIN academic_years ay ON ay.id = s.academic_year_id
      WHERE s.id = ?
    `)
    .get(studentId);

  const exams = db
    .prepare(`
      SELECT e.id, e.title, e.description, e.duration_minutes, e.question_limit, e.max_attempts, e.status,
             sub.name AS subject_name, sub.code AS subject_code,
             tu.full_name AS teacher_name,
             es.exam_date, es.start_time, es.end_time,
             (SELECT COUNT(*) FROM exam_attempts ea WHERE ea.exam_id = e.id AND ea.student_id = ?) AS used_attempts,
             (SELECT id FROM exam_attempts ea WHERE ea.exam_id = e.id AND ea.student_id = ? AND ea.status = 'in_progress' LIMIT 1) AS active_attempt_id
      FROM exam_participants ep
      JOIN exams e ON e.id = ep.exam_id
      JOIN subjects sub ON sub.id = e.subject_id
      JOIN teachers t ON t.id = e.teacher_id
      JOIN users tu ON tu.id = t.user_id
      LEFT JOIN exam_schedules es ON es.exam_id = e.id
      WHERE ep.student_id = ? AND e.status != 'draft'
      ORDER BY COALESCE(es.exam_date, '9999-12-31') ASC, e.id DESC
    `)
    .all(studentId, studentId, studentId);

  const announcements = db
    .prepare(`SELECT id, title, content, created_at FROM announcements WHERE is_active = 1 AND target_role IN ('ALL', 'SISWA') ORDER BY id DESC LIMIT 6`)
    .all();

  const settings = getAllSettings();
  res.json({ profile, exams, announcements, examRulesText: settings.exam_rules_text || '' });
});

// Available & Scheduled Exams (never exposes exam_token!)
studentRouter.get('/exams', (req, res) => {
  const studentId = requireStudentId(req);
  const exams = db
    .prepare(`
      SELECT e.id, e.title, e.description, e.duration_minutes, e.question_limit, e.max_attempts,
             e.allow_navigation, e.passing_score, e.status,
             sub.name AS subject_name, sub.code AS subject_code,
             tu.full_name AS teacher_name,
             es.exam_date, es.start_time, es.end_time,
             (SELECT COUNT(*) FROM exam_attempts ea WHERE ea.exam_id = e.id AND ea.student_id = ?) AS used_attempts,
             (SELECT id FROM exam_attempts ea WHERE ea.exam_id = e.id AND ea.student_id = ? AND ea.status = 'in_progress' LIMIT 1) AS active_attempt_id
      FROM exam_participants ep
      JOIN exams e ON e.id = ep.exam_id
      JOIN subjects sub ON sub.id = e.subject_id
      JOIN teachers t ON t.id = e.teacher_id
      JOIN users tu ON tu.id = t.user_id
      LEFT JOIN exam_schedules es ON es.exam_id = e.id
      WHERE ep.student_id = ? AND e.status IN ('published', 'active')
      ORDER BY COALESCE(es.exam_date, '9999-12-31') ASC, e.id DESC
    `)
    .all(studentId, studentId, studentId);
  res.json({ exams });
});

// Start or Resume Exam
studentRouter.post('/exams/:examId/start', (req, res) => {
  const studentId = requireStudentId(req);
  const examId = Number(req.params.examId);
  const { token, device_fingerprint, confirmed } = req.body || {};

  if (!confirmed) {
    res.status(400).json({ error: 'Konfirmasi peraturan ujian diperlukan sebelum memulai.' });
    return;
  }

  try {
    const result = startOrResumeAttempt({
      examId,
      studentId,
      userId: req.authUser!.id,
      username: req.authUser!.username,
      tokenInput: String(token || ''),
      deviceFingerprint: String(device_fingerprint || req.headers['user-agent'] || 'browser').slice(0, 120),
      ipAddress: getClientIp(req),
    });
    res.json(result);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal memulai ujian.' });
  }
});

// Fetch Exam Attempt Workspace (ZERO answer keys, ZERO internal_explanation!)
studentRouter.get('/attempts/:attemptId', (req, res) => {
  const studentId = requireStudentId(req);
  const attemptId = Number(req.params.attemptId);
  const attempt = db
    .prepare(`
      SELECT ea.*, e.title AS exam_title, e.duration_minutes, e.allow_navigation,
             sub.name AS subject_name, tu.full_name AS teacher_name
      FROM exam_attempts ea
      JOIN exams e ON e.id = ea.exam_id
      JOIN subjects sub ON sub.id = e.subject_id
      JOIN teachers t ON t.id = e.teacher_id
      JOIN users tu ON tu.id = t.user_id
      WHERE ea.id = ? AND ea.student_id = ?
    `)
    .get(attemptId, studentId) as Record<string, unknown> | undefined;

  if (!attempt) {
    res.status(404).json({ error: 'Sesi ujian tidak ditemukan.' });
    return;
  }

  if (attempt.status !== 'in_progress') {
    res.status(409).json({ error: 'Ujian ini sudah dikumpulkan atau diakhiri.', status: attempt.status });
    return;
  }

  const remainingSeconds = computeEffectiveRemainingSeconds(attemptId);
  if (remainingSeconds <= 0) {
    const result = gradeAndFinalizeAttempt(
      attemptId,
      'auto_submitted',
      req.authUser!.id,
      req.authUser!.username,
      'SISWA',
      getClientIp(req)
    );
    res.status(409).json({ error: 'Waktu ujian telah habis dan dikumpulkan otomatis.', status: 'auto_submitted', result });
    return;
  }

  const sessionToken = String(req.headers['x-attempt-token'] || req.query.session_token || '');
  if (sessionToken && sessionToken !== attempt.session_token) {
    db.prepare(`
      INSERT INTO security_events (user_id, exam_id, attempt_id, event_type, category, details)
      VALUES (?, ?, ?, 'INVALID_ATTEMPT_SESSION_TOKEN', 'session', 'Token sesi percobaan tidak cocok')
    `).run(req.authUser!.id, Number(attempt.exam_id), attemptId);
    res.status(403).json({ error: 'Sesi ujian aktif dibuka di tab/perangkat lain. Muat ulang dari halaman ujian.' });
    return;
  }

  const rawQuestions = db
    .prepare(`
      SELECT aq.display_order, aq.option_order_json, aq.is_flagged,
             q.id AS question_id, q.question_type, q.question_text, q.media_url, q.math_formula, q.table_json, q.weight,
             sa.selected_option_ids_json, sa.essay_text, sa.table_answers_json, sa.saved_at
      FROM attempt_questions aq
      JOIN questions q ON q.id = aq.question_id
      LEFT JOIN student_answers sa ON sa.attempt_id = aq.attempt_id AND sa.question_id = aq.question_id
      WHERE aq.attempt_id = ?
      ORDER BY aq.display_order ASC
    `)
    .all(attemptId) as Array<Record<string, unknown>>;

  // Fetch options WITHOUT is_correct, and strip 'correct' keys from true_false_table!
  const getOptionStmt = db.prepare(`SELECT id, option_text, media_url FROM question_options WHERE id = ?`);

  const questions = rawQuestions.map((q) => {
    const orderIds: number[] = q.option_order_json ? JSON.parse(String(q.option_order_json)) : [];
    const options = orderIds
      .map((oid, idx) => {
        const optRow = getOptionStmt.get(oid) as { id: number; option_text: string; media_url: string | null } | undefined;
        if (!optRow) return null;
        return {
          id: optRow.id,
          display_label: String.fromCharCode(65 + idx),
          option_text: optRow.option_text,
          media_url: optRow.media_url || null,
        };
      })
      .filter(Boolean);

    const decodedTbl = q.table_json ? JSON.parse(String(q.table_json)) : null;
    let tableRows: Array<{ index: number; statement: string }> | null = null;
    let safeTableJson = decodedTbl;
    if (q.question_type === 'true_false_table' && Array.isArray(decodedTbl)) {
      tableRows = decodedTbl.map((r: { statement?: string }, idx: number) => ({
        index: idx,
        statement: String(r?.statement || ''),
      }));
      safeTableJson = null;
    }

    return {
      display_order: q.display_order,
      question_id: q.question_id,
      question_type: q.question_type,
      question_text: q.question_text,
      media_url: q.media_url,
      math_formula: q.math_formula,
      table_json: safeTableJson,
      table_rows: tableRows,
      is_flagged: q.is_flagged === 1,
      options,
      saved_answer: {
        selected_option_ids: q.selected_option_ids_json ? JSON.parse(String(q.selected_option_ids_json)) : [],
        essay_text: q.essay_text || '',
        table_answers: q.table_answers_json ? JSON.parse(String(q.table_answers_json)) : {},
        saved_at: q.saved_at || null,
      },
    };
  });

  res.json({
    attempt: {
      id: attempt.id,
      exam_id: attempt.exam_id,
      exam_title: attempt.exam_title,
      subject_name: attempt.subject_name,
      teacher_name: attempt.teacher_name,
      duration_minutes: attempt.duration_minutes,
      extra_minutes: attempt.extra_minutes,
      allow_navigation: attempt.allow_navigation === 1,
      session_token: attempt.session_token,
      warning_count: attempt.warning_count,
      warning_level: attempt.warning_level,
      remaining_seconds: remainingSeconds,
    },
    questions,
  });
});

// Autosave Answer (with attempt + question ownership validation & server time check)
studentRouter.post('/attempts/:attemptId/answer', (req, res) => {
  const studentId = requireStudentId(req);
  const attemptId = Number(req.params.attemptId);
  const { question_id, selected_option_ids, essay_text, table_answers, is_flagged, session_token } = req.body || {};

  const attempt = db
    .prepare(`SELECT id, exam_id, status, session_token FROM exam_attempts WHERE id = ? AND student_id = ?`)
    .get(attemptId, studentId) as { id: number; exam_id: number; status: string; session_token: string } | undefined;

  if (!attempt) {
    res.status(404).json({ error: 'Percobaan ujian tidak ditemukan.' });
    return;
  }
  if (attempt.status !== 'in_progress') {
    res.status(409).json({ error: 'Ujian sudah dikumpulkan.' });
    return;
  }
  if (session_token && session_token !== attempt.session_token) {
    res.status(403).json({ error: 'Token sesi percobaan tidak valid.' });
    return;
  }

  const remaining = computeEffectiveRemainingSeconds(attemptId);
  if (remaining <= 0) {
    gradeAndFinalizeAttempt(attemptId, 'auto_submitted', req.authUser!.id, req.authUser!.username, 'SISWA', getClientIp(req));
    res.status(409).json({ error: 'Waktu habis. Ujian telah dikumpulkan otomatis.' });
    return;
  }

  const validQ = db
    .prepare(`SELECT question_id FROM attempt_questions WHERE attempt_id = ? AND question_id = ?`)
    .get(attemptId, Number(question_id));
  if (!validQ) {
    res.status(400).json({ error: 'Soal bukan bagian dari percobaan ujian ini.' });
    return;
  }

  if (typeof is_flagged === 'boolean') {
    db.prepare(`UPDATE attempt_questions SET is_flagged = ? WHERE attempt_id = ? AND question_id = ?`).run(
      is_flagged ? 1 : 0,
      attemptId,
      Number(question_id)
    );
  }

  if (selected_option_ids !== undefined || essay_text !== undefined || table_answers !== undefined) {
    const cleanOptIds = Array.isArray(selected_option_ids) ? selected_option_ids.map(Number) : [];
    let cleanTableAnsJson: string | null = null;
    if (table_answers && typeof table_answers === 'object' && !Array.isArray(table_answers)) {
      const sanitized: Record<string, string> = {};
      for (const [k, v] of Object.entries(table_answers)) {
        const val = String(v).trim().toUpperCase();
        if (val === 'BENAR' || val === 'SALAH') {
          sanitized[String(Number(k))] = val;
        }
      }
      cleanTableAnsJson = JSON.stringify(sanitized);
    }
    db.prepare(`
      INSERT INTO student_answers (attempt_id, question_id, selected_option_ids_json, essay_text, table_answers_json, saved_at)
      VALUES (?, ?, ?, ?, ?, datetime('now'))
      ON CONFLICT(attempt_id, question_id) DO UPDATE SET
        selected_option_ids_json = excluded.selected_option_ids_json,
        essay_text = excluded.essay_text,
        table_answers_json = excluded.table_answers_json,
        saved_at = datetime('now')
    `).run(
      attemptId,
      Number(question_id),
      JSON.stringify(cleanOptIds),
      essay_text !== undefined ? String(essay_text) : null,
      cleanTableAnsJson
    );
  }

  db.prepare(`UPDATE exam_attempts SET last_heartbeat_at = datetime('now'), connection_status = 'ONLINE' WHERE id = ?`).run(attemptId);

  res.json({ saved: true, saved_at: new Date().toISOString(), remaining_seconds: remaining });
});

// Heartbeat & Server Time Sync
studentRouter.post('/attempts/:attemptId/heartbeat', (req, res) => {
  const studentId = requireStudentId(req);
  const attemptId = Number(req.params.attemptId);
  const attempt = db.prepare(`SELECT id, status FROM exam_attempts WHERE id = ? AND student_id = ?`).get(attemptId, studentId) as
    | { id: number; status: string }
    | undefined;
  if (!attempt) {
    res.status(404).json({ error: 'Percobaan tidak ditemukan.' });
    return;
  }
  if (attempt.status !== 'in_progress') {
    res.json({ status: attempt.status, remaining_seconds: 0 });
    return;
  }

  const remaining = computeEffectiveRemainingSeconds(attemptId);
  if (remaining <= 0) {
    gradeAndFinalizeAttempt(attemptId, 'auto_submitted', req.authUser!.id, req.authUser!.username, 'SISWA', getClientIp(req));
    res.json({ status: 'auto_submitted', remaining_seconds: 0 });
    return;
  }

  db.prepare(`UPDATE exam_attempts SET last_heartbeat_at = datetime('now'), connection_status = 'ONLINE' WHERE id = ?`).run(attemptId);
  res.json({ status: 'in_progress', remaining_seconds: remaining });
});

// Anti-cheating Browser Security & Network Event Reporter
studentRouter.post('/attempts/:attemptId/security-event', (req, res) => {
  const studentId = requireStudentId(req);
  const attemptId = Number(req.params.attemptId);
  const { event_type, category, details } = req.body || {};

  const attempt = db
    .prepare(`SELECT id, exam_id, status, warning_count FROM exam_attempts WHERE id = ? AND student_id = ?`)
    .get(attemptId, studentId) as { id: number; exam_id: number; status: string; warning_count: number } | undefined;

  if (!attempt || attempt.status !== 'in_progress') {
    res.status(404).json({ error: 'Sesi ujian aktif tidak ditemukan.' });
    return;
  }

  const cat = ['security', 'network', 'session'].includes(category) ? category : 'security';
  const cleanType = String(event_type || 'BROWSER_EVENT').slice(0, 60);
  const cleanDetails = String(details || '').slice(0, 300);

  db.prepare(`
    INSERT INTO security_events (user_id, exam_id, attempt_id, event_type, category, details)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(req.authUser!.id, attempt.exam_id, attemptId, cleanType, cat, cleanDetails);

  // Network disruptions are tracked separately and DO NOT penalize security warning count!
  let nextWarningCount = attempt.warning_count;
  let warningLevel = computeWarningLevel(nextWarningCount);

  if (cat === 'security') {
    nextWarningCount = attempt.warning_count + 1;
    warningLevel = computeWarningLevel(nextWarningCount);
    db.prepare(`UPDATE exam_attempts SET warning_count = ?, warning_level = ? WHERE id = ?`).run(
      nextWarningCount,
      warningLevel,
      attemptId
    );
  } else if (cat === 'network' && cleanType === 'NETWORK_OFFLINE') {
    db.prepare(`UPDATE exam_attempts SET connection_status = 'OFFLINE' WHERE id = ?`).run(attemptId);
  } else if (cat === 'network' && cleanType === 'NETWORK_ONLINE') {
    db.prepare(`UPDATE exam_attempts SET connection_status = 'ONLINE', last_heartbeat_at = datetime('now') WHERE id = ?`).run(attemptId);
  }

  res.json({
    recorded: true,
    warning_count: nextWarningCount,
    warning_level: warningLevel,
  });
});

// Submit Exam (transaction-safe, prevents double submit)
studentRouter.post('/attempts/:attemptId/submit', (req, res) => {
  const studentId = requireStudentId(req);
  const attemptId = Number(req.params.attemptId);
  const attempt = db.prepare(`SELECT id, status FROM exam_attempts WHERE id = ? AND student_id = ?`).get(attemptId, studentId) as
    | { id: number; status: string }
    | undefined;
  if (!attempt) {
    res.status(404).json({ error: 'Percobaan ujian tidak ditemukan.' });
    return;
  }

  const mode = req.body?.auto ? 'auto_submitted' : 'submitted';
  const result = gradeAndFinalizeAttempt(
    attemptId,
    mode,
    req.authUser!.id,
    req.authUser!.username,
    'SISWA',
    getClientIp(req)
  );
  res.json({ message: 'Ujian berhasil dikumpulkan.', result });
});

// Student Exam History
studentRouter.get('/history', (req, res) => {
  const studentId = requireStudentId(req);
  const history = db
    .prepare(`
      SELECT ea.id AS attempt_id, ea.attempt_number, ea.started_at, ea.submitted_at, ea.status,
             ea.warning_count, ea.warning_level,
             e.title AS exam_title, sub.name AS subject_name
      FROM exam_attempts ea
      JOIN exams e ON e.id = ea.exam_id
      JOIN subjects sub ON sub.id = e.subject_id
      WHERE ea.student_id = ?
      ORDER BY ea.id DESC
    `)
    .all(studentId);
  res.json({ history });
});

// Student Published Results ONLY (strictly own + published)
studentRouter.get('/results', (req, res) => {
  const studentId = requireStudentId(req);
  const results = db
    .prepare(`
      SELECT er.id, er.correct_count, er.wrong_count, er.unanswered_count,
             er.objective_score, er.essay_score, er.final_score, er.grading_status, er.updated_at,
             e.title AS exam_title, e.passing_score, sub.name AS subject_name,
             ea.started_at, ea.submitted_at
      FROM exam_results er
      JOIN exams e ON e.id = er.exam_id
      JOIN subjects sub ON sub.id = e.subject_id
      JOIN exam_attempts ea ON ea.id = er.attempt_id
      WHERE er.student_id = ? AND er.is_published = 1
      ORDER BY er.updated_at DESC
    `)
    .all(studentId);
  res.json({ results });
});
