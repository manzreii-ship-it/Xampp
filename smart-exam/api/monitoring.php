<?php
declare(strict_types=1);

require_once __DIR__ . '/../app/core/Security.php';
Security::initApiErrorHandling();
require_once __DIR__ . '/../app/core/Database.php';
require_once __DIR__ . '/../app/core/AuthMiddleware.php';
require_once __DIR__ . '/../app/core/AuditLogger.php';
require_once __DIR__ . '/../app/services/ExamEngineService.php';

$action = (string)($_GET['action'] ?? 'poll');
$body = Security::jsonInput();
$pdo = null;

function assertMonitoringExamOwnership(PDO $pdo, array $user, int $examId): void
{
    if ($user['role'] === 'SUPER_ADMIN') {
        return;
    }
    $stmt = $pdo->prepare('SELECT teacher_id FROM exams WHERE id = ?');
    $stmt->execute([$examId]);
    $row = $stmt->fetch();
    if (!$row || (int)$row['teacher_id'] !== (int)($user['teacher_id'] ?? -1)) {
        Security::jsonResponse(['error' => 'Anda tidak berwenang memantau ujian ini.'], 403);
    }
}

try {
    $pdo = Database::conn();
    $user = AuthMiddleware::requireApiAuth($pdo, ['SUPER_ADMIN', 'GURU_PENGAWAS']);
    if ($action === 'poll') {
        $examId = (int)($_GET['exam_id'] ?? 0);
        assertMonitoringExamOwnership($pdo, $user, $examId);

        $exStmt = $pdo->prepare('SELECT id, title, duration_minutes, question_limit, status, exam_token FROM exams WHERE id = ?');
        $exStmt->execute([$examId]);
        $exam = $exStmt->fetch();

        $stmt = $pdo->prepare(
            'SELECT s.id AS student_id, s.nis, u.id AS user_id, u.full_name, c.name AS class_name,
                    ea.id AS attempt_id, ea.started_at, ea.expires_at, ea.extra_minutes, ea.submitted_at,
                    ea.status AS attempt_status, ea.connection_status, ea.last_heartbeat_at, ea.warning_count, ea.warning_level,
                    (SELECT COUNT(*) FROM attempt_questions aq WHERE aq.attempt_id = ea.id) AS total_questions,
                    (SELECT COUNT(*) FROM student_answers sa WHERE sa.attempt_id = ea.id AND (
                        (sa.selected_option_ids_json IS NOT NULL AND sa.selected_option_ids_json != "[]")
                        OR (sa.essay_text IS NOT NULL AND TRIM(sa.essay_text) != "")
                        OR (sa.table_answers_json IS NOT NULL AND sa.table_answers_json != "{}" AND sa.table_answers_json != "[]")
                    )) AS answered_questions
             FROM exam_participants ep
             JOIN students s ON s.id = ep.student_id
             JOIN users u ON u.id = s.user_id
             JOIN classes c ON c.id = s.class_id
             LEFT JOIN exam_attempts ea ON ea.exam_id = ep.exam_id AND ea.student_id = s.id
                AND ea.id = (SELECT MAX(id) FROM exam_attempts WHERE exam_id = ep.exam_id AND student_id = s.id)
             WHERE ep.exam_id = ?
             ORDER BY c.name ASC, u.full_name ASC'
        );
        $stmt->execute([$examId]);
        $rows = $stmt->fetchAll();

        $now = time();
        foreach ($rows as &$r) {
            $rem = 0;
            $liveStatus = 'BELUM MULAI';
            $connDisp = 'OFFLINE';
            if (!empty($r['attempt_id'])) {
                if ($r['attempt_status'] === 'in_progress') {
                    $rem = ExamEngineService::remainingSeconds($pdo, (int)$r['attempt_id']);
                    if ($rem <= 0) {
                        ExamEngineService::gradeAndFinalize($pdo, (int)$r['attempt_id'], 'auto_submitted');
                        $r['attempt_status'] = 'auto_submitted';
                        $liveStatus = 'SELESAI';
                        $connDisp = 'OFFLINE';
                    } else {
                        $liveStatus = 'SEDANG MENGERJAKAN';
                        $lastHb = !empty($r['last_heartbeat_at']) ? strtotime($r['last_heartbeat_at']) : 0;
                        if ($r['connection_status'] === 'OFFLINE' || ($now - $lastHb) > 25) {
                            $connDisp = 'TERPUTUS';
                        } else {
                            $connDisp = 'ONLINE';
                        }
                    }
                } else {
                    $liveStatus = 'SELESAI';
                    $connDisp = 'OFFLINE';
                }
            }
            $r['remaining_seconds'] = $rem;
            $r['live_status'] = $liveStatus;
            $r['connection_display'] = $connDisp;
        }

        $evStmt = $pdo->prepare(
            'SELECT se.*, u.full_name, s.nis
             FROM security_events se
             JOIN users u ON u.id = se.user_id
             LEFT JOIN students s ON s.user_id = u.id
             WHERE se.exam_id = ?
             ORDER BY se.id DESC LIMIT 30'
        );
        $evStmt->execute([$examId]);
        $pollSec = (int)ExamEngineService::getSetting($pdo, 'polling_interval_sec', '5');

        Security::jsonResponse([
            'exam' => $exam,
            'participants' => $rows,
            'events' => $evStmt->fetchAll(),
            'pollingIntervalSec' => max(3, $pollSec),
            'server_time' => date('c'),
        ]);
    }

    if ($action === 'extra_time') {
        $attemptId = (int)($body['attempt_id'] ?? 0);
        $minutes = (int)($body['minutes'] ?? 0);
        $reason = trim((string)($body['reason'] ?? ''));
        if ($minutes < 1 || $minutes > 120 || strlen($reason) < 3) {
            Security::jsonResponse(['error' => 'Tambahan waktu (1-120 menit) dan alasan minimal 3 karakter wajib diisi.'], 400);
        }
        $st = $pdo->prepare('SELECT exam_id, status FROM exam_attempts WHERE id = ?');
        $st->execute([$attemptId]);
        $att = $st->fetch();
        if (!$att) {
            Security::jsonResponse(['error' => 'Percobaan tidak ditemukan.'], 404);
        }
        assertMonitoringExamOwnership($pdo, $user, (int)$att['exam_id']);
        if ($att['status'] !== 'in_progress') {
            Security::jsonResponse(['error' => 'Ujian peserta sudah selesai.'], 400);
        }
        $pdo->prepare('UPDATE exam_attempts SET extra_minutes = extra_minutes + ? WHERE id = ?')->execute([$minutes, $attemptId]);
        AuditLogger::log($pdo, (int)$user['id'], $user['username'], $user['role'], 'ADD_EXTRA_TIME', 'exam_attempt', $attemptId, "+{$minutes} menit: {$reason}");
        Security::jsonResponse(['message' => "Waktu ujian ditambah +{$minutes} menit."]);
    }

    if ($action === 'force_end') {
        $attemptId = (int)($body['attempt_id'] ?? 0);
        $reason = trim((string)($body['reason'] ?? ''));
        $st = $pdo->prepare('SELECT exam_id FROM exam_attempts WHERE id = ?');
        $st->execute([$attemptId]);
        $att = $st->fetch();
        if (!$att) {
            Security::jsonResponse(['error' => 'Percobaan tidak ditemukan.'], 404);
        }
        assertMonitoringExamOwnership($pdo, $user, (int)$att['exam_id']);
        $res = ExamEngineService::gradeAndFinalize($pdo, $attemptId, 'terminated', (int)$user['id'], $user['username'], $user['role']);
        if ($reason !== '') {
            AuditLogger::log($pdo, (int)$user['id'], $user['username'], $user['role'], 'FORCE_END_REASON', 'exam_attempt', $attemptId, 'Alasan: ' . $reason);
        }
        Security::jsonResponse(['message' => 'Ujian peserta dihentikan dan dinilai.', 'result' => $res]);
    }

    if ($action === 'review_event') {
        $eventId = (int)($body['event_id'] ?? 0);
        $status = in_array($body['review_status'] ?? '', ['reviewed', 'excused', 'flagged'], true) ? $body['review_status'] : 'reviewed';
        $note = trim((string)($body['reviewer_note'] ?? ''));
        $st = $pdo->prepare('SELECT exam_id FROM security_events WHERE id = ?');
        $st->execute([$eventId]);
        $ev = $st->fetch();
        if (!$ev) {
            Security::jsonResponse(['error' => 'Kejadian tidak ditemukan.'], 404);
        }
        if (!empty($ev['exam_id'])) {
            assertMonitoringExamOwnership($pdo, $user, (int)$ev['exam_id']);
        }
        $pdo->prepare('UPDATE security_events SET review_status = ?, reviewer_note = ?, reviewed_by = ?, reviewed_at = NOW() WHERE id = ?')
            ->execute([$status, $note !== '' ? $note : null, $user['id'], $eventId]);
        AuditLogger::log($pdo, (int)$user['id'], $user['username'], $user['role'], 'REVIEW_SECURITY_EVENT', 'security_event', $eventId, "{$status}: {$note}");
        Security::jsonResponse(['message' => 'Status kejadian berhasil diperbarui.']);
    }

    Security::jsonResponse(['error' => 'Aksi monitoring tidak dikenal.'], 404);
} catch (Throwable $e) {
    Security::logError('api/monitoring:' . $action, $e);
    if ($e instanceof PDOException) {
        Security::jsonResponse(['error' => 'Gagal mengambil data monitoring dari database.'], 500);
    }
    Security::jsonResponse(['error' => $e->getMessage()], 400);
}
