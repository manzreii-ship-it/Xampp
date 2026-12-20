<?php
declare(strict_types=1);

class ExamEngineService
{
    public static function getSetting(PDO $pdo, string $key, string $default = ''): string
    {
        $stmt = $pdo->prepare('SELECT setting_value FROM system_settings WHERE setting_key = ?');
        $stmt->execute([$key]);
        $row = $stmt->fetch();
        return $row ? (string)$row['setting_value'] : $default;
    }

    public static function getAllSettings(PDO $pdo): array
    {
        $rows = $pdo->query('SELECT setting_key, setting_value FROM system_settings')->fetchAll();
        $out = [];
        foreach ($rows as $r) {
            $out[$r['setting_key']] = $r['setting_value'];
        }
        return $out;
    }

    public static function computeWarningLevel(PDO $pdo, int $count): string
    {
        $t1 = (int)self::getSetting($pdo, 'warning_threshold_1', '1');
        $t2 = (int)self::getSetting($pdo, 'warning_threshold_2', '2');
        $t3 = (int)self::getSetting($pdo, 'warning_threshold_3', '3');
        if ($count >= $t3) return 'PERLU PEMERIKSAAN PENGAWAS';
        if ($count >= $t2) return 'PERLU PERHATIAN';
        if ($count >= $t1) return 'PERINGATAN';
        return 'NORMAL';
    }

    public static function remainingSeconds(PDO $pdo, int $attemptId): int
    {
        $stmt = $pdo->prepare('SELECT expires_at, extra_minutes, status FROM exam_attempts WHERE id = ?');
        $stmt->execute([$attemptId]);
        $row = $stmt->fetch();
        if (!$row || $row['status'] !== 'in_progress') {
            return 0;
        }
        $endTs = strtotime($row['expires_at']) + ((int)$row['extra_minutes'] * 60);
        return max(0, $endTs - time());
    }

    public static function startOrResumeAttempt(
        PDO $pdo,
        int $examId,
        int $studentId,
        int $userId,
        string $username,
        string $tokenInput,
        string $fingerprint
    ): array {
        $pdo->beginTransaction();
        try {
            $stmt = $pdo->prepare(
                'SELECT e.*, es.exam_date, es.start_time, es.end_time
                 FROM exams e
                 LEFT JOIN exam_schedules es ON es.exam_id = e.id
                 WHERE e.id = ? FOR UPDATE'
            );
            $stmt->execute([$examId]);
            $exam = $stmt->fetch();
            if (!$exam || !in_array($exam['status'], ['published', 'active'], true)) {
                throw new RuntimeException('Ujian tidak tersedia atau belum dibuka.');
            }

            $partStmt = $pdo->prepare('SELECT id FROM exam_participants WHERE exam_id = ? AND student_id = ?');
            $partStmt->execute([$examId, $studentId]);
            if (!$partStmt->fetch()) {
                throw new RuntimeException('Anda tidak terdaftar sebagai peserta ujian ini.');
            }

            if (!empty($exam['exam_date']) && !empty($exam['start_time']) && !empty($exam['end_time'])) {
                $now = time();
                $startTs = strtotime($exam['exam_date'] . ' ' . $exam['start_time']);
                $endTs   = strtotime($exam['exam_date'] . ' ' . $exam['end_time']);
                if ($startTs !== false && $now < $startTs) {
                    throw new RuntimeException('Jadwal ujian belum dimulai.');
                }
                if ($endTs !== false && $now > $endTs) {
                    throw new RuntimeException('Jadwal ujian telah berakhir.');
                }
            }

            $actStmt = $pdo->prepare(
                'SELECT * FROM exam_attempts WHERE exam_id = ? AND student_id = ? AND status = "in_progress" LIMIT 1 FOR UPDATE'
            );
            $actStmt->execute([$examId, $studentId]);
            $active = $actStmt->fetch();

            if ($active) {
                $endTs = strtotime($active['expires_at']) + ((int)$active['extra_minutes'] * 60);
                if (time() >= $endTs) {
                    $pdo->commit();
                    self::gradeAndFinalize($pdo, (int)$active['id'], 'auto_submitted', $userId, $username, 'SISWA');
                    throw new RuntimeException('Waktu pengerjaan telah habis dan ujian dikumpulkan otomatis.');
                }
                if (!empty($active['device_fingerprint']) && $active['device_fingerprint'] !== $fingerprint) {
                    $nextWarn = (int)$active['warning_count'] + 1;
                    $level = self::computeWarningLevel($pdo, $nextWarn);
                    $pdo->prepare('UPDATE exam_attempts SET warning_count = ?, warning_level = ?, device_fingerprint = ?, last_heartbeat_at = NOW(), connection_status = "ONLINE" WHERE id = ?')
                        ->execute([$nextWarn, $level, $fingerprint, $active['id']]);
                    $pdo->prepare('INSERT INTO security_events (user_id, exam_id, attempt_id, event_type, category, details) VALUES (?, ?, ?, "DEVICE_OR_SESSION_CHANGE", "session", "Pemulihan sesi dari perangkat/browser berbeda")')
                        ->execute([$userId, $examId, $active['id']]);
                } else {
                    $pdo->prepare('UPDATE exam_attempts SET last_heartbeat_at = NOW(), connection_status = "ONLINE" WHERE id = ?')->execute([$active['id']]);
                }
                $pdo->commit();
                return ['attempt' => $active, 'resumed' => true, 'remaining_seconds' => max(0, $endTs - time())];
            }

            if (strtoupper(trim($tokenInput)) !== strtoupper(trim($exam['exam_token']))) {
                throw new RuntimeException('Token ujian tidak valid.');
            }

            $cntStmt = $pdo->prepare('SELECT COUNT(*) AS cnt FROM exam_attempts WHERE exam_id = ? AND student_id = ?');
            $cntStmt->execute([$examId, $studentId]);
            $used = (int)$cntStmt->fetch()['cnt'];
            if ($used >= (int)$exam['max_attempts']) {
                throw new RuntimeException('Batas maksimal percobaan ujian telah tercapai.');
            }

            $qStmt = $pdo->prepare(
                'SELECT q.id, q.question_type FROM exam_questions eq
                 JOIN questions q ON q.id = eq.question_id
                 WHERE eq.exam_id = ? ORDER BY eq.sort_order ASC, eq.id ASC'
            );
            $qStmt->execute([$examId]);
            $questions = $qStmt->fetchAll();
            if (empty($questions)) {
                throw new RuntimeException('Belum ada soal yang ditautkan ke ujian ini.');
            }
            if ((int)$exam['shuffle_questions'] === 1) {
                shuffle($questions);
            }
            if ((int)$exam['question_limit'] > 0 && count($questions) > (int)$exam['question_limit']) {
                $questions = array_slice($questions, 0, (int)$exam['question_limit']);
            }

            $sessionToken = bin2hex(random_bytes(24));
            $startedAt = date('Y-m-d H:i:s');
            $expiresAt = date('Y-m-d H:i:s', time() + ((int)$exam['duration_minutes'] * 60));

            $insAttempt = $pdo->prepare(
                'INSERT INTO exam_attempts (exam_id, student_id, attempt_number, session_token, device_fingerprint, ip_address, started_at, expires_at, last_heartbeat_at, connection_status, status)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, NOW(), "ONLINE", "in_progress")'
            );
            $insAttempt->execute([
                $examId, $studentId, $used + 1, $sessionToken, $fingerprint, Security::clientIp(), $startedAt, $expiresAt
            ]);
            $attemptId = (int)$pdo->lastInsertId();

            $insAq = $pdo->prepare('INSERT INTO attempt_questions (attempt_id, question_id, display_order, option_order_json) VALUES (?, ?, ?, ?)');
            $optStmt = $pdo->prepare('SELECT id FROM question_options WHERE question_id = ? ORDER BY sort_order ASC, id ASC');

            foreach ($questions as $idx => $q) {
                $optStmt->execute([$q['id']]);
                $optIds = array_map(static fn($r) => (int)$r['id'], $optStmt->fetchAll());
                if ((int)$exam['shuffle_options'] === 1 && $q['question_type'] !== 'true_false') {
                    shuffle($optIds);
                }
                $insAq->execute([$attemptId, $q['id'], $idx + 1, json_encode($optIds)]);
            }

            AuditLogger::log($pdo, $userId, $username, 'SISWA', 'START_EXAM', 'exam_attempt', $attemptId, 'Memulai ujian ' . $exam['title']);
            $pdo->commit();

            return [
                'attempt' => [
                    'id' => $attemptId,
                    'session_token' => $sessionToken,
                    'started_at' => $startedAt,
                    'expires_at' => $expiresAt,
                ],
                'resumed' => false,
                'remaining_seconds' => (int)$exam['duration_minutes'] * 60,
            ];
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            throw $e;
        }
    }

    public static function gradeAndFinalize(
        PDO $pdo,
        int $attemptId,
        string $mode = 'submitted',
        ?int $actorUserId = null,
        ?string $actorUsername = null,
        ?string $actorRole = null
    ): array {
        $pdo->beginTransaction();
        try {
            $stmt = $pdo->prepare('SELECT a.*, e.results_published, e.title AS exam_title FROM exam_attempts a JOIN exams e ON e.id = a.exam_id WHERE a.id = ? FOR UPDATE');
            $stmt->execute([$attemptId]);
            $attempt = $stmt->fetch();
            if (!$attempt) {
                throw new RuntimeException('Percobaan ujian tidak ditemukan.');
            }
            if ($attempt['status'] !== 'in_progress') {
                $resStmt = $pdo->prepare('SELECT * FROM exam_results WHERE attempt_id = ?');
                $resStmt->execute([$attemptId]);
                $existing = $resStmt->fetch();
                $pdo->commit();
                return $existing ?: [];
            }

            $qStmt = $pdo->prepare(
                'SELECT aq.question_id, q.question_type, q.weight, q.table_json
                 FROM attempt_questions aq
                 JOIN questions q ON q.id = aq.question_id
                 WHERE aq.attempt_id = ? ORDER BY aq.display_order ASC'
            );
            $qStmt->execute([$attemptId]);
            $items = $qStmt->fetchAll();

            $correct = 0; $wrong = 0; $unanswered = 0;
            $objEarned = 0.0; $essayEarned = 0.0; $totalWeight = 0.0; $hasEssay = false;

            $ansStmt = $pdo->prepare('SELECT selected_option_ids_json, table_answers_json, essay_text, score_awarded FROM student_answers WHERE attempt_id = ? AND question_id = ?');
            $keyStmt = $pdo->prepare('SELECT id FROM question_options WHERE question_id = ? AND is_correct = 1');
            $updAns  = $pdo->prepare('UPDATE student_answers SET is_correct = ?, score_awarded = ? WHERE attempt_id = ? AND question_id = ?');

            foreach ($items as $it) {
                $w = (float)$it['weight'];
                $totalWeight += $w;
                $ansStmt->execute([$attemptId, $it['question_id']]);
                $ans = $ansStmt->fetch();

                if ($it['question_type'] === 'essay') {
                    $hasEssay = true;
                    if (!$ans || trim((string)$ans['essay_text']) === '') {
                        $unanswered++;
                    } else {
                        $essayEarned += (float)$ans['score_awarded'];
                    }
                    continue;
                }

                if ($it['question_type'] === 'true_false_table') {
                    $rowsDef = !empty($it['table_json']) ? (json_decode((string)$it['table_json'], true) ?: []) : [];
                    $stuAns = $ans && !empty($ans['table_answers_json']) ? (json_decode((string)$ans['table_answers_json'], true) ?: []) : [];
                    if (empty($stuAns) || empty($rowsDef)) {
                        $unanswered++;
                        continue;
                    }
                    $totalRows = count($rowsDef);
                    $matches = 0;
                    foreach ($rowsDef as $rIdx => $rowDef) {
                        $expected = strtoupper(trim((string)($rowDef['correct'] ?? '')));
                        $given = strtoupper(trim((string)($stuAns[(string)$rIdx] ?? $stuAns[$rIdx] ?? '')));
                        if ($expected !== '' && $given === $expected) {
                            $matches++;
                        }
                    }
                    $awarded = round($w * ($matches / max(1, $totalRows)), 2);
                    if ($matches === $totalRows) {
                        $correct++;
                        $updAns->execute([1, $w, $attemptId, $it['question_id']]);
                        $objEarned += $w;
                    } else {
                        $wrong++;
                        $updAns->execute([0, $awarded, $attemptId, $it['question_id']]);
                        $objEarned += $awarded;
                    }
                    continue;
                }

                $selected = $ans && !empty($ans['selected_option_ids_json']) ? json_decode($ans['selected_option_ids_json'], true) : [];
                if (empty($selected)) {
                    $unanswered++;
                    continue;
                }

                $keyStmt->execute([$it['question_id']]);
                $correctIds = array_map(static fn($r) => (int)$r['id'], $keyStmt->fetchAll());
                $selectedInts = array_map('intval', $selected);

                if ($it['question_type'] === 'multiple_choice' || $it['question_type'] === 'true_false') {
                    $ok = count($selectedInts) === 1 && in_array($selectedInts[0], $correctIds, true);
                    if ($ok) {
                        $correct++;
                        $objEarned += $w;
                        $updAns->execute([1, $w, $attemptId, $it['question_id']]);
                    } else {
                        $wrong++;
                        $updAns->execute([0, 0, $attemptId, $it['question_id']]);
                    }
                } else {
                    $hits = count(array_intersect($selectedInts, $correctIds));
                    $fp = count(array_diff($selectedInts, $correctIds));
                    $denom = max(1, count($correctIds));
                    $ratio = max(0.0, ($hits - ($fp * 0.5)) / $denom);
                    $awarded = round($w * $ratio, 2);
                    if ($hits === $denom && $fp === 0) {
                        $correct++;
                        $updAns->execute([1, $awarded, $attemptId, $it['question_id']]);
                    } else {
                        $wrong++;
                        $updAns->execute([0, $awarded, $attemptId, $it['question_id']]);
                    }
                    $objEarned += $awarded;
                }
            }

            $base = $totalWeight > 0 ? $totalWeight : 1.0;
            $objScore = round(($objEarned / $base) * 100, 2);
            $essScore = round(($essayEarned / $base) * 100, 2);
            $finalScore = round((($objEarned + $essayEarned) / $base) * 100, 2);
            $gStatus = $hasEssay ? 'pending_essay' : 'graded';

            $pdo->prepare('UPDATE exam_attempts SET status = ?, submitted_at = NOW(), connection_status = "OFFLINE" WHERE id = ?')
                ->execute([$mode, $attemptId]);

            $pdo->prepare(
                'INSERT INTO exam_results (attempt_id, exam_id, student_id, correct_count, wrong_count, unanswered_count, objective_score, essay_score, final_score, is_published, grading_status)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                 ON DUPLICATE KEY UPDATE
                   correct_count = VALUES(correct_count), wrong_count = VALUES(wrong_count), unanswered_count = VALUES(unanswered_count),
                   objective_score = VALUES(objective_score), essay_score = VALUES(essay_score), final_score = VALUES(final_score), grading_status = VALUES(grading_status)'
            )->execute([
                $attemptId, $attempt['exam_id'], $attempt['student_id'], $correct, $wrong, $unanswered,
                $objScore, $essScore, $finalScore, $attempt['results_published'], $gStatus
            ]);

            if ($actorUserId) {
                AuditLogger::log($pdo, $actorUserId, $actorUsername, $actorRole, 'FINALIZE_EXAM_' . strtoupper($mode), 'exam_attempt', $attemptId, 'Nilai: ' . $finalScore);
            }

            $pdo->commit();
            return [
                'attempt_id' => $attemptId,
                'correct_count' => $correct,
                'wrong_count' => $wrong,
                'unanswered_count' => $unanswered,
                'final_score' => $finalScore,
                'grading_status' => $gStatus,
            ];
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            throw $e;
        }
    }

    public static function recalculateAttemptResult(PDO $pdo, int $attemptId): array
    {
        $qStmt = $pdo->prepare(
            'SELECT aq.question_id, q.question_type, q.weight,
                    sa.selected_option_ids_json, sa.table_answers_json, sa.essay_text, sa.score_awarded, sa.graded_by_teacher_id
             FROM attempt_questions aq
             JOIN questions q ON q.id = aq.question_id
             LEFT JOIN student_answers sa ON sa.attempt_id = aq.attempt_id AND sa.question_id = aq.question_id
             WHERE aq.attempt_id = ?'
        );
        $qStmt->execute([$attemptId]);
        $rows = $qStmt->fetchAll();

        $totalWeight = 0.0;
        $objEarned = 0.0;
        $essayEarned = 0.0;
        $correct = 0;
        $wrong = 0;
        $unanswered = 0;
        $pendingEssay = false;

        foreach ($rows as $r) {
            $w = (float)$r['weight'];
            $totalWeight += $w;
            if ($r['question_type'] === 'essay') {
                if (trim((string)($r['essay_text'] ?? '')) === '') {
                    $unanswered++;
                } elseif ($r['graded_by_teacher_id'] === null) {
                    $pendingEssay = true;
                }
                $essayEarned += (float)($r['score_awarded'] ?? 0);
            } elseif ($r['question_type'] === 'true_false_table') {
                $tAns = !empty($r['table_answers_json']) ? (json_decode((string)$r['table_answers_json'], true) ?: []) : [];
                if (empty($tAns)) {
                    $unanswered++;
                } else {
                    $award = (float)($r['score_awarded'] ?? 0);
                    $objEarned += $award;
                    if ($award >= $w) {
                        $correct++;
                    } else {
                        $wrong++;
                    }
                }
            } else {
                $sel = !empty($r['selected_option_ids_json']) ? json_decode((string)$r['selected_option_ids_json'], true) : [];
                if (empty($sel)) {
                    $unanswered++;
                } else {
                    $award = (float)($r['score_awarded'] ?? 0);
                    $objEarned += $award;
                    if ($award >= $w) {
                        $correct++;
                    } else {
                        $wrong++;
                    }
                }
            }
        }

        $base = $totalWeight > 0 ? $totalWeight : 1.0;
        $objScore = round(($objEarned / $base) * 100, 2);
        $essScore = round(($essayEarned / $base) * 100, 2);
        $finalScore = round((($objEarned + $essayEarned) / $base) * 100, 2);
        $status = $pendingEssay ? 'pending_essay' : 'graded';

        $pdo->prepare(
            'UPDATE exam_results
             SET correct_count = ?, wrong_count = ?, unanswered_count = ?,
                 objective_score = ?, essay_score = ?, final_score = ?, grading_status = ?
             WHERE attempt_id = ?'
        )->execute([$correct, $wrong, $unanswered, $objScore, $essScore, $finalScore, $status, $attemptId]);

        return [
            'objective_score' => $objScore,
            'essay_score' => $essScore,
            'final_score' => $finalScore,
            'grading_status' => $status,
        ];
    }
}
