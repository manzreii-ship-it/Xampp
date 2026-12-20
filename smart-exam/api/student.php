<?php
declare(strict_types=1);

require_once __DIR__ . '/../app/core/Security.php';
Security::initApiErrorHandling();
require_once __DIR__ . '/../app/core/Database.php';
require_once __DIR__ . '/../app/core/AuthMiddleware.php';
require_once __DIR__ . '/../app/core/AuditLogger.php';
require_once __DIR__ . '/../app/services/ExamEngineService.php';

$action = (string)($_GET['action'] ?? '');
$body = Security::jsonInput();
$pdo = null;

try {
    $pdo = Database::conn();
    $user = AuthMiddleware::requireApiAuth($pdo, ['SISWA']);
    $studentId = (int)($user['student_id'] ?? 0);
    if ($studentId <= 0) {
        Security::jsonResponse(['error' => 'Profil siswa tidak ditemukan.'], 403);
    }
    switch ($action) {
        case 'dashboard':
            $stProf = $pdo->prepare(
                'SELECT s.id, s.nis, s.gender, u.full_name, u.username, u.email, c.name AS class_name,
                        d.code AS department_code, d.name AS department_name, ay.name AS academic_year
                 FROM students s
                 JOIN users u ON u.id = s.user_id
                 JOIN classes c ON c.id = s.class_id
                 JOIN departments d ON d.id = s.department_id
                 JOIN academic_years ay ON ay.id = s.academic_year_id
                 WHERE s.id = ?'
            );
            $stProf->execute([$studentId]);
            $profile = $stProf->fetch();

            $stEx = $pdo->prepare(
                'SELECT e.id, e.title, e.description, e.duration_minutes, e.question_limit, e.max_attempts, e.passing_score, e.status,
                        sub.name AS subject_name, sub.code AS subject_code, tu.full_name AS teacher_name,
                        es.exam_date, es.start_time, es.end_time,
                        (SELECT COUNT(*) FROM exam_attempts ea WHERE ea.exam_id = e.id AND ea.student_id = ?) AS used_attempts,
                        (SELECT id FROM exam_attempts ea WHERE ea.exam_id = e.id AND ea.student_id = ? AND ea.status = "in_progress" LIMIT 1) AS active_attempt_id
                 FROM exam_participants ep
                 JOIN exams e ON e.id = ep.exam_id
                 JOIN subjects sub ON sub.id = e.subject_id
                 JOIN teachers t ON t.id = e.teacher_id
                 JOIN users tu ON tu.id = t.user_id
                 LEFT JOIN exam_schedules es ON es.exam_id = e.id
                 WHERE ep.student_id = ? AND e.status != "draft"
                 ORDER BY COALESCE(es.exam_date, "9999-12-31") ASC, e.id DESC'
            );
            $stEx->execute([$studentId, $studentId, $studentId]);
            $announcements = $pdo->query(
                'SELECT id, title, content, created_at FROM announcements
                 WHERE is_active = 1 AND target_role IN ("ALL", "SISWA")
                 ORDER BY id DESC LIMIT 6'
            )->fetchAll();

            Security::jsonResponse([
                'profile' => $profile,
                'exams' => $stEx->fetchAll(),
                'announcements' => $announcements,
                'examRulesText' => ExamEngineService::getSetting($pdo, 'exam_rules_text', ''),
            ]);

        case 'exams':
            $stEx = $pdo->prepare(
                'SELECT e.id, e.title, e.description, e.duration_minutes, e.question_limit, e.max_attempts,
                        e.allow_navigation, e.passing_score, e.status,
                        sub.name AS subject_name, sub.code AS subject_code, tu.full_name AS teacher_name,
                        es.exam_date, es.start_time, es.end_time,
                        (SELECT COUNT(*) FROM exam_attempts ea WHERE ea.exam_id = e.id AND ea.student_id = ?) AS used_attempts,
                        (SELECT id FROM exam_attempts ea WHERE ea.exam_id = e.id AND ea.student_id = ? AND ea.status = "in_progress" LIMIT 1) AS active_attempt_id
                 FROM exam_participants ep
                 JOIN exams e ON e.id = ep.exam_id
                 JOIN subjects sub ON sub.id = e.subject_id
                 JOIN teachers t ON t.id = e.teacher_id
                 JOIN users tu ON tu.id = t.user_id
                 LEFT JOIN exam_schedules es ON es.exam_id = e.id
                 WHERE ep.student_id = ? AND e.status IN ("published", "active")
                 ORDER BY COALESCE(es.exam_date, "9999-12-31") ASC, e.id DESC'
            );
            $stEx->execute([$studentId, $studentId, $studentId]);
            Security::jsonResponse(['exams' => $stEx->fetchAll()]);

        case 'history':
            $st = $pdo->prepare(
                'SELECT ea.id AS attempt_id, ea.attempt_number, ea.started_at, ea.submitted_at, ea.status,
                        ea.warning_count, ea.warning_level, e.title AS exam_title, sub.name AS subject_name
                 FROM exam_attempts ea
                 JOIN exams e ON e.id = ea.exam_id
                 JOIN subjects sub ON sub.id = e.subject_id
                 WHERE ea.student_id = ? ORDER BY ea.id DESC'
            );
            $st->execute([$studentId]);
            Security::jsonResponse(['history' => $st->fetchAll()]);

        case 'results':
            $st = $pdo->prepare(
                'SELECT er.id, er.correct_count, er.wrong_count, er.unanswered_count,
                        er.objective_score, er.essay_score, er.final_score, er.grading_status, er.updated_at,
                        e.title AS exam_title, e.passing_score, sub.name AS subject_name,
                        ea.started_at, ea.submitted_at
                 FROM exam_results er
                 JOIN exams e ON e.id = er.exam_id
                 JOIN subjects sub ON sub.id = e.subject_id
                 JOIN exam_attempts ea ON ea.id = er.attempt_id
                 WHERE er.student_id = ? AND er.is_published = 1
                 ORDER BY er.updated_at DESC'
            );
            $st->execute([$studentId]);
            Security::jsonResponse(['results' => $st->fetchAll()]);

        case 'start':
            $examId = (int)($body['exam_id'] ?? 0);
            if (empty($body['confirmed'])) {
                Security::jsonResponse(['error' => 'Konfirmasi peraturan ujian wajib dicentang.'], 400);
            }
            $res = ExamEngineService::startOrResumeAttempt(
                $pdo,
                $examId,
                $studentId,
                (int)$user['id'],
                $user['username'],
                (string)($body['token'] ?? ''),
                substr((string)($body['device_fingerprint'] ?? $_SERVER['HTTP_USER_AGENT'] ?? 'browser'), 0, 120)
            );
            Security::jsonResponse($res);

        case 'attempt_data':
            $attemptId = (int)($_GET['attempt_id'] ?? 0);
            $stmt = $pdo->prepare(
                'SELECT ea.*, e.title AS exam_title, e.allow_navigation, sub.name AS subject_name, tu.full_name AS teacher_name
                 FROM exam_attempts ea
                 JOIN exams e ON e.id = ea.exam_id
                 JOIN subjects sub ON sub.id = e.subject_id
                 JOIN teachers t ON t.id = e.teacher_id
                 JOIN users tu ON tu.id = t.user_id
                 WHERE ea.id = ? AND ea.student_id = ?'
            );
            $stmt->execute([$attemptId, $studentId]);
            $attempt = $stmt->fetch();
            if (!$attempt || $attempt['status'] !== 'in_progress') {
                Security::jsonResponse(['error' => 'Sesi ujian tidak aktif atau sudah selesai.'], 409);
            }
            $rem = ExamEngineService::remainingSeconds($pdo, $attemptId);
            if ($rem <= 0) {
                $res = ExamEngineService::gradeAndFinalize($pdo, $attemptId, 'auto_submitted', (int)$user['id'], $user['username'], 'SISWA');
                Security::jsonResponse(['error' => 'Waktu habis dan dikumpulkan otomatis.', 'result' => $res], 409);
            }

            // NEVER select is_correct, internal_explanation, or true_false_table correct keys here!
            $qStmt = $pdo->prepare(
                'SELECT aq.display_order, aq.option_order_json, aq.is_flagged,
                        q.id AS question_id, q.question_type, q.question_text, q.media_url, q.math_formula, q.table_json,
                        sa.selected_option_ids_json, sa.essay_text, sa.table_answers_json, sa.saved_at
                 FROM attempt_questions aq
                 JOIN questions q ON q.id = aq.question_id
                 LEFT JOIN student_answers sa ON sa.attempt_id = aq.attempt_id AND sa.question_id = aq.question_id
                 WHERE aq.attempt_id = ? ORDER BY aq.display_order ASC'
            );
            $qStmt->execute([$attemptId]);
            $rows = $qStmt->fetchAll();

            $optStmt = $pdo->prepare('SELECT id, option_text, media_url FROM question_options WHERE id = ?');
            foreach ($rows as &$r) {
                $ids = json_decode((string)$r['option_order_json'], true) ?: [];
                $opts = [];
                foreach ($ids as $idx => $oid) {
                    $optStmt->execute([$oid]);
                    if ($o = $optStmt->fetch()) {
                        $opts[] = [
                            'id' => (int)$o['id'],
                            'label' => chr(65 + $idx),
                            'text' => $o['option_text'],
                            'media_url' => $o['media_url'] ?? null,
                        ];
                    }
                }
                $r['options'] = $opts;
                $r['is_flagged'] = ((int)$r['is_flagged'] === 1);
                $r['selected_option_ids'] = !empty($r['selected_option_ids_json']) ? (json_decode((string)$r['selected_option_ids_json'], true) ?: []) : [];
                $decodedTbl = !empty($r['table_json']) ? json_decode((string)$r['table_json'], true) : null;
                if ($r['question_type'] === 'true_false_table' && is_array($decodedTbl)) {
                    $safeRows = [];
                    foreach ($decodedTbl as $rowIdx => $tRow) {
                        $safeRows[] = [
                            'index' => (int)$rowIdx,
                            'statement' => (string)($tRow['statement'] ?? ($tRow[0] ?? '')),
                        ];
                    }
                    $r['table_rows'] = $safeRows;
                    $r['table_json'] = null;
                    $savedTbl = !empty($r['table_answers_json']) ? json_decode((string)$r['table_answers_json'], true) : null;
                    $r['table_answers'] = is_array($savedTbl) ? (object)$savedTbl : new stdClass();
                } else {
                    $r['table_json'] = $decodedTbl;
                    $r['table_rows'] = null;
                    $r['table_answers'] = null;
                }
                unset($r['option_order_json'], $r['selected_option_ids_json'], $r['table_answers_json']);
            }
            unset($r);
            $attempt['allow_navigation'] = ((int)$attempt['allow_navigation'] === 1);
            Security::jsonResponse(['attempt' => $attempt, 'remaining_seconds' => $rem, 'questions' => $rows]);

        case 'autosave':
            $attemptId = (int)($body['attempt_id'] ?? 0);
            $qid = (int)($body['question_id'] ?? 0);
            $stmt = $pdo->prepare('SELECT status, session_token FROM exam_attempts WHERE id = ? AND student_id = ?');
            $stmt->execute([$attemptId, $studentId]);
            $att = $stmt->fetch();
            if (!$att || $att['status'] !== 'in_progress') {
                Security::jsonResponse(['error' => 'Ujian sudah dikumpulkan.'], 409);
            }
            if (!empty($body['session_token']) && $body['session_token'] !== $att['session_token']) {
                Security::jsonResponse(['error' => 'Token sesi percobaan tidak valid.'], 403);
            }
            $rem = ExamEngineService::remainingSeconds($pdo, $attemptId);
            if ($rem <= 0) {
                ExamEngineService::gradeAndFinalize($pdo, $attemptId, 'auto_submitted', (int)$user['id'], $user['username'], 'SISWA');
                Security::jsonResponse(['error' => 'Waktu habis dan dikumpulkan otomatis.'], 409);
            }
            $chk = $pdo->prepare('SELECT id FROM attempt_questions WHERE attempt_id = ? AND question_id = ?');
            $chk->execute([$attemptId, $qid]);
            if (!$chk->fetch()) {
                Security::jsonResponse(['error' => 'Soal tidak valid untuk percobaan ini.'], 400);
            }
            if (isset($body['is_flagged'])) {
                $pdo->prepare('UPDATE attempt_questions SET is_flagged = ? WHERE attempt_id = ? AND question_id = ?')
                    ->execute([!empty($body['is_flagged']) ? 1 : 0, $attemptId, $qid]);
            }
            if (array_key_exists('selected_option_ids', $body) || array_key_exists('essay_text', $body) || array_key_exists('table_answers', $body)) {
                $selJson = json_encode(array_map('intval', is_array($body['selected_option_ids'] ?? null) ? $body['selected_option_ids'] : []));
                $essay = array_key_exists('essay_text', $body) && $body['essay_text'] !== null ? (string)$body['essay_text'] : null;
                $tblAnsJson = null;
                if (array_key_exists('table_answers', $body) && is_array($body['table_answers'])) {
                    $cleanAns = [];
                    foreach ($body['table_answers'] as $k => $v) {
                        $idxKey = (string)((int)$k);
                        $valStr = strtoupper(trim((string)$v));
                        if (in_array($valStr, ['BENAR', 'SALAH'], true)) {
                            $cleanAns[$idxKey] = $valStr;
                        }
                    }
                    $tblAnsJson = json_encode($cleanAns ?: new stdClass());
                }
                $pdo->prepare(
                    'INSERT INTO student_answers (attempt_id, question_id, selected_option_ids_json, essay_text, table_answers_json)
                     VALUES (?, ?, ?, ?, ?)
                     ON DUPLICATE KEY UPDATE
                       selected_option_ids_json = VALUES(selected_option_ids_json),
                       essay_text = VALUES(essay_text),
                       table_answers_json = VALUES(table_answers_json)'
                )->execute([$attemptId, $qid, $selJson, $essay, $tblAnsJson]);
            }
            $pdo->prepare('UPDATE exam_attempts SET last_heartbeat_at = NOW(), connection_status = "ONLINE" WHERE id = ?')->execute([$attemptId]);
            Security::jsonResponse(['saved' => true, 'saved_at' => date('H:i:s'), 'remaining_seconds' => $rem]);

        case 'heartbeat':
            $attemptId = (int)($body['attempt_id'] ?? 0);
            $stmt = $pdo->prepare('SELECT id, status FROM exam_attempts WHERE id = ? AND student_id = ?');
            $stmt->execute([$attemptId, $studentId]);
            $att = $stmt->fetch();
            if (!$att) {
                Security::jsonResponse(['error' => 'Percobaan tidak ditemukan.'], 404);
            }
            if ($att['status'] !== 'in_progress') {
                Security::jsonResponse(['status' => $att['status'], 'remaining_seconds' => 0]);
            }
            $rem = ExamEngineService::remainingSeconds($pdo, $attemptId);
            if ($rem <= 0) {
                ExamEngineService::gradeAndFinalize($pdo, $attemptId, 'auto_submitted', (int)$user['id'], $user['username'], 'SISWA');
                Security::jsonResponse(['status' => 'auto_submitted', 'remaining_seconds' => 0]);
            }
            $pdo->prepare('UPDATE exam_attempts SET last_heartbeat_at = NOW(), connection_status = "ONLINE" WHERE id = ?')->execute([$attemptId]);
            Security::jsonResponse(['status' => 'in_progress', 'remaining_seconds' => $rem]);

        case 'security_event':
            $attemptId = (int)($body['attempt_id'] ?? 0);
            $stmt = $pdo->prepare('SELECT id, exam_id, warning_count, status FROM exam_attempts WHERE id = ? AND student_id = ?');
            $stmt->execute([$attemptId, $studentId]);
            $att = $stmt->fetch();
            if (!$att || $att['status'] !== 'in_progress') {
                Security::jsonResponse(['error' => 'Sesi tidak aktif.'], 404);
            }
            $cat = in_array($body['category'] ?? '', ['security', 'network', 'session'], true) ? $body['category'] : 'security';
            $evType = substr((string)($body['event_type'] ?? 'BROWSER_EVENT'), 0, 60);
            $pdo->prepare('INSERT INTO security_events (user_id, exam_id, attempt_id, event_type, category, details) VALUES (?, ?, ?, ?, ?, ?)')
                ->execute([$user['id'], $att['exam_id'], $attemptId, $evType, $cat, substr((string)($body['details'] ?? ''), 0, 300)]);
            $warnCount = (int)$att['warning_count'];
            $warnLevel = ExamEngineService::computeWarningLevel($pdo, $warnCount);
            if ($cat === 'security') {
                $warnCount++;
                $warnLevel = ExamEngineService::computeWarningLevel($pdo, $warnCount);
                $pdo->prepare('UPDATE exam_attempts SET warning_count = ?, warning_level = ? WHERE id = ?')->execute([$warnCount, $warnLevel, $attemptId]);
            } elseif ($cat === 'network' && $evType === 'NETWORK_OFFLINE') {
                $pdo->prepare('UPDATE exam_attempts SET connection_status = "OFFLINE" WHERE id = ?')->execute([$attemptId]);
            } elseif ($cat === 'network' && $evType === 'NETWORK_ONLINE') {
                $pdo->prepare('UPDATE exam_attempts SET connection_status = "ONLINE", last_heartbeat_at = NOW() WHERE id = ?')->execute([$attemptId]);
            }
            Security::jsonResponse(['recorded' => true, 'warning_count' => $warnCount, 'warning_level' => $warnLevel]);

        case 'submit':
            $attemptId = (int)($body['attempt_id'] ?? 0);
            $stmt = $pdo->prepare('SELECT id FROM exam_attempts WHERE id = ? AND student_id = ?');
            $stmt->execute([$attemptId, $studentId]);
            if (!$stmt->fetch()) {
                Security::jsonResponse(['error' => 'Percobaan tidak ditemukan.'], 404);
            }
            $res = ExamEngineService::gradeAndFinalize($pdo, $attemptId, !empty($body['auto']) ? 'auto_submitted' : 'submitted', (int)$user['id'], $user['username'], 'SISWA');
            Security::jsonResponse(['message' => 'Ujian berhasil dikumpulkan.', 'result' => $res]);

        case 'profile_update':
            $currPass = (string)($body['current_password'] ?? '');
            $newPass = (string)($body['new_password'] ?? '');
            $email = trim((string)($body['email'] ?? ''));
            if ($newPass !== '') {
                if (strlen($newPass) < 6) {
                    Security::jsonResponse(['error' => 'Password baru minimal 6 karakter.'], 400);
                }
                $st = $pdo->prepare('SELECT password_hash FROM users WHERE id = ?');
                $st->execute([$user['id']]);
                $uRow = $st->fetch();
                if (!$uRow || !Security::verifyPassword($currPass, $uRow['password_hash'])) {
                    Security::jsonResponse(['error' => 'Password saat ini tidak cocok.'], 400);
                }
                $pdo->prepare('UPDATE users SET email = ?, password_hash = ? WHERE id = ?')
                    ->execute([$email !== '' ? $email : null, Security::hashPassword($newPass), $user['id']]);
            } else {
                $pdo->prepare('UPDATE users SET email = ? WHERE id = ?')
                    ->execute([$email !== '' ? $email : null, $user['id']]);
            }
            Security::jsonResponse(['message' => 'Profil akun diperbarui.']);

        default:
            Security::jsonResponse(['error' => 'Aksi tidak ditemukan.'], 404);
    }
} catch (Throwable $e) {
    Security::logError('api/student:' . $action, $e);
    if ($e instanceof PDOException) {
        Security::jsonResponse(['error' => 'Gagal memproses data ujian siswa di server.'], 500);
    }
    Security::jsonResponse(['error' => $e->getMessage()], 400);
}
