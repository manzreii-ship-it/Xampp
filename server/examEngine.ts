import crypto from 'node:crypto';
import { db } from './db.ts';
import { computeWarningLevel, writeAuditLog } from './security.ts';

function shuffleArray<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function computeEffectiveRemainingSeconds(attemptId: number): number {
  const row = db
    .prepare(`SELECT expires_at, extra_minutes, status FROM exam_attempts WHERE id = ?`)
    .get(attemptId) as { expires_at: string; extra_minutes: number; status: string } | undefined;
  if (!row || row.status !== 'in_progress') return 0;
  const endMs = new Date(row.expires_at).getTime() + row.extra_minutes * 60 * 1000;
  return Math.max(0, Math.floor((endMs - Date.now()) / 1000));
}

export function gradeAndFinalizeAttempt(
  attemptId: number,
  mode: 'submitted' | 'auto_submitted' | 'terminated',
  actorUserId?: number,
  actorUsername?: string,
  actorRole?: string,
  ipAddress?: string
): {
  attemptId: number;
  correctCount: number;
  wrongCount: number;
  unansweredCount: number;
  objectiveScore: number;
  essayScore: number;
  finalScore: number;
  maxPossibleScore: number;
  gradingStatus: 'pending_essay' | 'graded';
} {
  db.exec('BEGIN IMMEDIATE');
  try {
    const attempt = db
      .prepare(`
        SELECT a.*, e.results_published, e.title AS exam_title
        FROM exam_attempts a
        JOIN exams e ON e.id = a.exam_id
        WHERE a.id = ?
      `)
      .get(attemptId) as
      | {
          id: number;
          exam_id: number;
          student_id: number;
          status: string;
          results_published: number;
          exam_title: string;
        }
      | undefined;

    if (!attempt) {
      throw new Error('Percobaan ujian tidak ditemukan.');
    }

    // Prevent double submission if already finalized
    if (attempt.status !== 'in_progress') {
      const existing = db.prepare(`SELECT * FROM exam_results WHERE attempt_id = ?`).get(attemptId) as
        | {
            correct_count: number;
            wrong_count: number;
            unanswered_count: number;
            objective_score: number;
            essay_score: number;
            final_score: number;
            max_possible_score: number;
            grading_status: 'pending_essay' | 'graded';
          }
        | undefined;
      db.exec('COMMIT');
      if (existing) {
        return {
          attemptId,
          correctCount: existing.correct_count,
          wrongCount: existing.wrong_count,
          unansweredCount: existing.unanswered_count,
          objectiveScore: existing.objective_score,
          essayScore: existing.essay_score,
          finalScore: existing.final_score,
          maxPossibleScore: existing.max_possible_score,
          gradingStatus: existing.grading_status,
        };
      }
    }

    const attemptQuestions = db
      .prepare(`
        SELECT aq.question_id, q.question_type, q.table_json, q.weight
        FROM attempt_questions aq
        JOIN questions q ON q.id = aq.question_id
        WHERE aq.attempt_id = ?
        ORDER BY aq.display_order ASC
      `)
      .all(attemptId) as Array<{
      question_id: number;
      question_type: 'multiple_choice' | 'complex_multiple_choice' | 'true_false' | 'true_false_table' | 'essay';
      table_json: string | null;
      weight: number;
    }>;

    let correctCount = 0;
    let wrongCount = 0;
    let unansweredCount = 0;
    let objectiveEarned = 0;
    let essayEarned = 0;
    let totalPossibleWeight = 0;
    let hasEssay = false;

    const updateAnswerScore = db.prepare(`
      UPDATE student_answers
      SET is_correct = ?, score_awarded = ?
      WHERE attempt_id = ? AND question_id = ?
    `);

    for (const aq of attemptQuestions) {
      totalPossibleWeight += aq.weight;

      const ans = db
        .prepare(`SELECT * FROM student_answers WHERE attempt_id = ? AND question_id = ?`)
        .get(attemptId, aq.question_id) as
        | {
            selected_option_ids_json: string | null;
            essay_text: string | null;
            table_answers_json: string | null;
            score_awarded: number | null;
          }
        | undefined;

      if (aq.question_type === 'essay') {
        hasEssay = true;
        if (!ans || !ans.essay_text || ans.essay_text.trim() === '') {
          unansweredCount++;
        } else {
          essayEarned += Number(ans.score_awarded || 0);
        }
        continue;
      }

      if (aq.question_type === 'true_false_table') {
        const expectedRows: Array<{ statement?: string; correct?: string }> = aq.table_json ? JSON.parse(aq.table_json) : [];
        const stuMap: Record<string, string> = ans?.table_answers_json ? JSON.parse(ans.table_answers_json) : {};
        const answeredEntries = Object.values(stuMap).filter((v) => v === 'BENAR' || v === 'SALAH');
        if (!expectedRows.length || answeredEntries.length === 0) {
          unansweredCount++;
          if (ans) updateAnswerScore.run(0, 0, attemptId, aq.question_id);
          continue;
        }
        let hits = 0;
        expectedRows.forEach((row, rIdx) => {
          const expected = String(row.correct || '').toUpperCase();
          const given = String(stuMap[String(rIdx)] || '').toUpperCase();
          if (expected && given === expected) hits++;
        });
        const totalRows = expectedRows.length;
        const awarded = Number(((aq.weight * hits) / totalRows).toFixed(2));
        if (hits === totalRows) {
          correctCount++;
          updateAnswerScore.run(1, awarded, attemptId, aq.question_id);
        } else {
          wrongCount++;
          updateAnswerScore.run(0, awarded, attemptId, aq.question_id);
        }
        objectiveEarned += awarded;
        continue;
      }

      const selectedIds: number[] = ans?.selected_option_ids_json ? JSON.parse(ans.selected_option_ids_json) : [];
      if (!selectedIds || selectedIds.length === 0) {
        unansweredCount++;
        if (ans) {
          updateAnswerScore.run(0, 0, attemptId, aq.question_id);
        }
        continue;
      }

      const correctOptions = db
        .prepare(`SELECT id FROM question_options WHERE question_id = ? AND is_correct = 1`)
        .all(aq.question_id) as Array<{ id: number }>;
      const correctSet = new Set(correctOptions.map((o) => o.id));
      const selectedSet = new Set(selectedIds.map(Number));

      if (aq.question_type === 'multiple_choice' || aq.question_type === 'true_false') {
        const isRight = selectedSet.size === 1 && correctSet.has([...selectedSet][0]);
        if (isRight) {
          correctCount++;
          objectiveEarned += aq.weight;
          updateAnswerScore.run(1, aq.weight, attemptId, aq.question_id);
        } else {
          wrongCount++;
          updateAnswerScore.run(0, 0, attemptId, aq.question_id);
        }
      } else if (aq.question_type === 'complex_multiple_choice') {
        // Proportional scoring for complex multiple choice: +1 per right, -0.5 per wrong, clamped to [0, 1]
        let hits = 0;
        let falsePositives = 0;
        for (const sid of selectedSet) {
          if (correctSet.has(sid)) hits++;
          else falsePositives++;
        }
        const totalCorrect = Math.max(1, correctSet.size);
        const ratio = Math.max(0, (hits - falsePositives * 0.5) / totalCorrect);
        const awarded = Number((aq.weight * ratio).toFixed(2));
        if (hits === totalCorrect && falsePositives === 0) {
          correctCount++;
          updateAnswerScore.run(1, awarded, attemptId, aq.question_id);
        } else {
          wrongCount++;
          updateAnswerScore.run(0, awarded, attemptId, aq.question_id);
        }
        objectiveEarned += awarded;
      }
    }

    const maxBase = totalPossibleWeight > 0 ? totalPossibleWeight : 1;
    const objectiveScore = Number(((objectiveEarned / maxBase) * 100).toFixed(2));
    const essayScore = Number(((essayEarned / maxBase) * 100).toFixed(2));
    const finalScore = Number((((objectiveEarned + essayEarned) / maxBase) * 100).toFixed(2));
    const gradingStatus: 'pending_essay' | 'graded' = hasEssay ? 'pending_essay' : 'graded';

    db.prepare(`
      UPDATE exam_attempts
      SET status = ?, submitted_at = datetime('now'), connection_status = 'OFFLINE'
      WHERE id = ?
    `).run(mode, attemptId);

    db.prepare(`
      INSERT INTO exam_results (
        attempt_id, exam_id, student_id, correct_count, wrong_count, unanswered_count,
        objective_score, essay_score, final_score, max_possible_score, is_published, grading_status, updated_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 100, ?, ?, datetime('now'))
      ON CONFLICT(attempt_id) DO UPDATE SET
        correct_count = excluded.correct_count,
        wrong_count = excluded.wrong_count,
        unanswered_count = excluded.unanswered_count,
        objective_score = excluded.objective_score,
        essay_score = excluded.essay_score,
        final_score = excluded.final_score,
        grading_status = excluded.grading_status,
        updated_at = datetime('now')
    `).run(
      attemptId,
      attempt.exam_id,
      attempt.student_id,
      correctCount,
      wrongCount,
      unansweredCount,
      objectiveScore,
      essayScore,
      finalScore,
      attempt.results_published,
      gradingStatus
    );

    if (actorUserId) {
      writeAuditLog({
        userId: actorUserId,
        username: actorUsername,
        roleCode: actorRole,
        actionType: mode === 'terminated' ? 'FORCE_END_EXAM' : mode === 'auto_submitted' ? 'AUTO_SUBMIT_EXAM' : 'SUBMIT_EXAM',
        targetEntity: 'exam_attempt',
        targetId: attemptId,
        details: `Ujian "${attempt.exam_title}" diselesaikan (${mode}) dengan nilai awal ${finalScore}`,
        ipAddress,
      });
    }

    db.exec('COMMIT');

    return {
      attemptId,
      correctCount,
      wrongCount,
      unansweredCount,
      objectiveScore,
      essayScore,
      finalScore,
      maxPossibleScore: 100,
      gradingStatus,
    };
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function recalculateAttemptResult(attemptId: number): void {
  const attempt = db.prepare(`SELECT * FROM exam_attempts WHERE id = ?`).get(attemptId) as
    | { id: number; exam_id: number; student_id: number }
    | undefined;
  if (!attempt) return;

  const attemptQuestions = db
    .prepare(`
      SELECT aq.question_id, q.question_type, q.weight
      FROM attempt_questions aq
      JOIN questions q ON q.id = aq.question_id
      WHERE aq.attempt_id = ?
    `)
    .all(attemptId) as Array<{ question_id: number; question_type: string; weight: number }>;

  let totalWeight = 0;
  let objectiveEarned = 0;
  let essayEarned = 0;
  let correctCount = 0;
  let wrongCount = 0;
  let unansweredCount = 0;

  for (const aq of attemptQuestions) {
    totalWeight += aq.weight;
    const ans = db
      .prepare(`SELECT selected_option_ids_json, essay_text, table_answers_json, is_correct, score_awarded FROM student_answers WHERE attempt_id = ? AND question_id = ?`)
      .get(attemptId, aq.question_id) as
      | { selected_option_ids_json: string | null; essay_text: string | null; table_answers_json: string | null; is_correct: number | null; score_awarded: number | null }
      | undefined;

    if (!ans) {
      unansweredCount++;
      continue;
    }

    if (aq.question_type === 'essay') {
      if (!ans.essay_text || ans.essay_text.trim() === '') {
        unansweredCount++;
      } else {
        const awarded = Number(ans.score_awarded || 0);
        essayEarned += awarded;
        if (awarded >= aq.weight * 0.6) correctCount++;
        else wrongCount++;
      }
    } else if (aq.question_type === 'true_false_table') {
      const tblMap: Record<string, string> = ans.table_answers_json ? JSON.parse(ans.table_answers_json) : {};
      if (Object.keys(tblMap).length === 0) unansweredCount++;
      else if (ans.is_correct === 1) correctCount++;
      else wrongCount++;
      objectiveEarned += Number(ans.score_awarded || 0);
    } else {
      const sel: number[] = ans.selected_option_ids_json ? JSON.parse(ans.selected_option_ids_json) : [];
      if (sel.length === 0) unansweredCount++;
      else if (ans.is_correct === 1) correctCount++;
      else wrongCount++;
      objectiveEarned += Number(ans.score_awarded || 0);
    }
  }

  const maxBase = totalWeight > 0 ? totalWeight : 1;
  const objectiveScore = Number(((objectiveEarned / maxBase) * 100).toFixed(2));
  const essayScore = Number(((essayEarned / maxBase) * 100).toFixed(2));
  const finalScore = Number((((objectiveEarned + essayEarned) / maxBase) * 100).toFixed(2));

  db.prepare(`
    UPDATE exam_results
    SET correct_count = ?, wrong_count = ?, unanswered_count = ?,
        objective_score = ?, essay_score = ?, final_score = ?,
        grading_status = 'graded', updated_at = datetime('now')
    WHERE attempt_id = ?
  `).run(correctCount, wrongCount, unansweredCount, objectiveScore, essayScore, finalScore, attemptId);
}

export function startOrResumeAttempt(params: {
  examId: number;
  studentId: number;
  userId: number;
  username: string;
  tokenInput: string;
  deviceFingerprint: string;
  ipAddress: string;
}): {
  attempt: {
    id: number;
    session_token: string;
    started_at: string;
    expires_at: string;
    extra_minutes: number;
    warning_count: number;
    warning_level: string;
    remaining_seconds: number;
  };
  resumed: boolean;
} {
  db.exec('BEGIN IMMEDIATE');
  try {
    const exam = db
      .prepare(`
        SELECT e.*, es.exam_date, es.start_time, es.end_time
        FROM exams e
        LEFT JOIN exam_schedules es ON es.exam_id = e.id
        WHERE e.id = ?
      `)
      .get(params.examId) as
      | {
          id: number;
          title: string;
          status: string;
          exam_token: string;
          duration_minutes: number;
          question_limit: number;
          max_attempts: number;
          shuffle_questions: number;
          shuffle_options: number;
          exam_date: string | null;
          start_time: string | null;
          end_time: string | null;
        }
      | undefined;

    if (!exam) throw new Error('Ujian tidak ditemukan.');
    if (!['published', 'active'].includes(exam.status)) {
      throw new Error('Ujian belum dibuka atau sudah ditutup.');
    }

    // Validate participant
    const participant = db
      .prepare(`SELECT id FROM exam_participants WHERE exam_id = ? AND student_id = ?`)
      .get(params.examId, params.studentId);
    if (!participant) {
      throw new Error('Anda tidak terdaftar sebagai peserta ujian ini.');
    }

    // Validate schedule window if configured
    if (exam.exam_date && exam.start_time && exam.end_time) {
      const now = new Date();
      const startDt = new Date(`${exam.exam_date}T${exam.start_time}:00`);
      const endDt = new Date(`${exam.exam_date}T${exam.end_time}:59`);
      if (!isNaN(startDt.getTime()) && now < startDt) {
        throw new Error(`Ujian belum dimulai. Jadwal mulai: ${exam.exam_date} ${exam.start_time}.`);
      }
      if (!isNaN(endDt.getTime()) && now > endDt) {
        throw new Error(`Jadwal ujian telah berakhir pada ${exam.exam_date} ${exam.end_time}.`);
      }
    }

    // Check existing in_progress attempt
    const activeAttempt = db
      .prepare(`SELECT * FROM exam_attempts WHERE exam_id = ? AND student_id = ? AND status = 'in_progress'`)
      .get(params.examId, params.studentId) as
      | {
          id: number;
          session_token: string;
          device_fingerprint: string | null;
          started_at: string;
          expires_at: string;
          extra_minutes: number;
          warning_count: number;
          warning_level: string;
        }
      | undefined;

    if (activeAttempt) {
      // Check if time already expired
      const endMs = new Date(activeAttempt.expires_at).getTime() + activeAttempt.extra_minutes * 60 * 1000;
      if (Date.now() >= endMs) {
        db.exec('COMMIT');
        gradeAndFinalizeAttempt(activeAttempt.id, 'auto_submitted', params.userId, params.username, 'SISWA', params.ipAddress);
        throw new Error('Waktu pengerjaan ujian Anda telah habis dan dikumpulkan otomatis oleh sistem.');
      }

      // Check device change or re-login
      if (activeAttempt.device_fingerprint && activeAttempt.device_fingerprint !== params.deviceFingerprint) {
        const nextWarn = activeAttempt.warning_count + 1;
        const level = computeWarningLevel(nextWarn);
        db.prepare(`
          UPDATE exam_attempts SET warning_count = ?, warning_level = ?, device_fingerprint = ?, last_heartbeat_at = datetime('now'), connection_status = 'ONLINE'
          WHERE id = ?
        `).run(nextWarn, level, params.deviceFingerprint, activeAttempt.id);
        db.prepare(`
          INSERT INTO security_events (user_id, exam_id, attempt_id, event_type, category, details)
          VALUES (?, ?, ?, 'DEVICE_OR_SESSION_CHANGE', 'session', ?)
        `).run(params.userId, params.examId, activeAttempt.id, 'Terdeteksi pemulihan sesi dari browser/perangkat berbeda');
      } else {
        db.prepare(`
          UPDATE exam_attempts SET last_heartbeat_at = datetime('now'), connection_status = 'ONLINE'
          WHERE id = ?
        `).run(activeAttempt.id);
      }

      db.exec('COMMIT');
      const remainingSeconds = Math.max(0, Math.floor((endMs - Date.now()) / 1000));
      return {
        attempt: {
          id: activeAttempt.id,
          session_token: activeAttempt.session_token,
          started_at: activeAttempt.started_at,
          expires_at: activeAttempt.expires_at,
          extra_minutes: activeAttempt.extra_minutes,
          warning_count: activeAttempt.warning_count,
          warning_level: activeAttempt.warning_level,
          remaining_seconds: remainingSeconds,
        },
        resumed: true,
      };
    }

    // Validate token for new attempt
    if (params.tokenInput.trim().toUpperCase() !== exam.exam_token.trim().toUpperCase()) {
      throw new Error('Token ujian tidak valid.');
    }

    // Validate attempt count limit
    const attemptsCountRow = db
      .prepare(`SELECT COUNT(*) AS cnt FROM exam_attempts WHERE exam_id = ? AND student_id = ?`)
      .get(params.examId, params.studentId) as { cnt: number };

    if (attemptsCountRow.cnt >= exam.max_attempts) {
      throw new Error(`Anda telah mencapai batas maksimal percobaan (${exam.max_attempts}x) untuk ujian ini.`);
    }

    // Fetch exam questions
    let examQuestions = db
      .prepare(`
        SELECT q.id, q.question_type
        FROM exam_questions eq
        JOIN questions q ON q.id = eq.question_id
        WHERE eq.exam_id = ?
        ORDER BY eq.sort_order ASC, eq.id ASC
      `)
      .all(params.examId) as Array<{ id: number; question_type: string }>;

    if (examQuestions.length === 0) {
      throw new Error('Ujian ini belum memiliki butir soal yang ditugaskan oleh Guru.');
    }

    if (exam.shuffle_questions === 1) {
      examQuestions = shuffleArray(examQuestions);
    }

    if (exam.question_limit > 0 && examQuestions.length > exam.question_limit) {
      examQuestions = examQuestions.slice(0, exam.question_limit);
    }

    const attemptNumber = attemptsCountRow.cnt + 1;
    const sessionToken = crypto.randomBytes(24).toString('hex');
    const startedAt = new Date().toISOString();
    const expiresAt = new Date(Date.now() + exam.duration_minutes * 60 * 1000).toISOString();

    const insertAttempt = db
      .prepare(`
        INSERT INTO exam_attempts (
          exam_id, student_id, attempt_number, session_token, device_fingerprint, ip_address,
          started_at, expires_at, extra_minutes, last_heartbeat_at, connection_status, status
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, datetime('now'), 'ONLINE', 'in_progress')
      `)
      .run(
        params.examId,
        params.studentId,
        attemptNumber,
        sessionToken,
        params.deviceFingerprint,
        params.ipAddress,
        startedAt,
        expiresAt
      );

    const attemptId = Number(insertAttempt.lastInsertRowid);

    const insertAq = db.prepare(`
      INSERT INTO attempt_questions (attempt_id, question_id, display_order, option_order_json, is_flagged)
      VALUES (?, ?, ?, ?, 0)
    `);

    const getOptions = db.prepare(`SELECT id FROM question_options WHERE question_id = ? ORDER BY sort_order ASC, id ASC`);

    examQuestions.forEach((q, idx) => {
      const opts = getOptions.all(q.id) as Array<{ id: number }>;
      const optIds = opts.map((o) => o.id);
      const finalOptIds = exam.shuffle_options === 1 && q.question_type !== 'true_false' ? shuffleArray(optIds) : optIds;
      insertAq.run(attemptId, q.id, idx + 1, JSON.stringify(finalOptIds));
    });

    writeAuditLog({
      userId: params.userId,
      username: params.username,
      roleCode: 'SISWA',
      actionType: 'START_EXAM',
      targetEntity: 'exam_attempt',
      targetId: attemptId,
      details: `Memulai ujian "${exam.title}" (Percobaan #${attemptNumber}, ${examQuestions.length} soal)`,
      ipAddress: params.ipAddress,
    });

    db.exec('COMMIT');

    return {
      attempt: {
        id: attemptId,
        session_token: sessionToken,
        started_at: startedAt,
        expires_at: expiresAt,
        extra_minutes: 0,
        warning_count: 0,
        warning_level: 'NORMAL',
        remaining_seconds: exam.duration_minutes * 60,
      },
      resumed: false,
    };
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
