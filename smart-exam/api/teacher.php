<?php
declare(strict_types=1);

require_once __DIR__ . '/../app/core/Security.php';
Security::initApiErrorHandling();
require_once __DIR__ . '/../app/core/Database.php';
require_once __DIR__ . '/../app/core/AuthMiddleware.php';
require_once __DIR__ . '/../app/core/AuditLogger.php';
require_once __DIR__ . '/../app/services/ExamEngineService.php';
require_once __DIR__ . '/../app/services/DocumentService.php';

$action = (string)($_GET['action'] ?? '');
$body = Security::jsonInput();
$pdo = null;

function assertExamOwnership(PDO $pdo, array $user, int $examId): void
{
    if ($user['role'] === 'SUPER_ADMIN') {
        return;
    }
    $stmt = $pdo->prepare('SELECT teacher_id FROM exams WHERE id = ?');
    $stmt->execute([$examId]);
    $row = $stmt->fetch();
    if (!$row || (int)$row['teacher_id'] !== (int)($user['teacher_id'] ?? -1)) {
        Security::jsonResponse(['error' => 'Anda tidak berwenang mengakses ujian ini.'], 403);
    }
}

function parseCsvRows(string $filePath): array
{
    $raw = file_get_contents($filePath);
    if ($raw === false) {
        return [];
    }
    $raw = preg_replace('/^\xEF\xBB\xBF/', '', $raw) ?? $raw;
    $lines = preg_split('/\r\n|\n|\r/', trim($raw)) ?: [];
    if (empty($lines)) {
        return [];
    }
    $first = $lines[0];
    $delim = ',';
    if (substr_count($first, "\t") > substr_count($first, ',') && substr_count($first, "\t") > substr_count($first, ';')) {
        $delim = "\t";
    } elseif (substr_count($first, ';') > substr_count($first, ',')) {
        $delim = ';';
    }
    $rows = [];
    $fh = fopen('php://memory', 'r+');
    fwrite($fh, $raw);
    rewind($fh);
    while (($data = fgetcsv($fh, 0, $delim)) !== false) {
        $cleaned = array_map(static fn($v) => DocumentService::cleanExcelCellText($v), $data);
        if (array_filter($cleaned, static fn($v) => $v !== '')) {
            $rows[] = $cleaned;
        }
    }
    fclose($fh);
    return $rows;
}

try {
    $pdo = Database::conn();
    $user = AuthMiddleware::requireApiAuth($pdo, ['SUPER_ADMIN', 'GURU_PENGAWAS']);
    switch ($action) {
        case 'dashboard':
            $tid = (int)($user['teacher_id'] ?? -1);
            $isAdmin = ($user['role'] === 'SUPER_ADMIN');
            $where = $isAdmin ? '' : 'WHERE e.teacher_id = ?';
            $p = $isAdmin ? [] : [$tid];

            $stAct = $pdo->prepare('SELECT COUNT(*) FROM exams e ' . ($where ? $where . " AND e.status='active'" : "WHERE e.status='active'"));
            $stAct->execute($p);
            $stUp = $pdo->prepare('SELECT COUNT(*) FROM exams e ' . ($where ? $where . " AND e.status IN ('draft','published')" : "WHERE e.status IN ('draft','published')"));
            $stUp->execute($p);
            $stCl = $pdo->prepare('SELECT COUNT(*) FROM exams e ' . ($where ? $where . " AND e.status='closed'" : "WHERE e.status='closed'"));
            $stCl->execute($p);
            $stPart = $pdo->prepare("SELECT COUNT(*) FROM exam_participants ep JOIN exams e ON e.id = ep.exam_id {$where}");
            $stPart->execute($p);

            $qSql = $isAdmin
                ? 'SELECT COUNT(*) FROM questions'
                : 'SELECT COUNT(*) FROM questions q JOIN subjects s ON s.id=q.subject_id WHERE q.created_by_teacher_id = ? OR s.teacher_id = ?';
            $stQ = $pdo->prepare($qSql);
            $stQ->execute($isAdmin ? [] : [$tid, $tid]);

            $recSql = "SELECT e.*, s.name AS subject_name, es.exam_date, es.start_time, es.end_time,
                              (SELECT COUNT(*) FROM exam_participants ep WHERE ep.exam_id = e.id) AS participant_count,
                              (SELECT COUNT(*) FROM exam_questions eq WHERE eq.exam_id = e.id) AS question_count
                       FROM exams e
                       JOIN subjects s ON s.id = e.subject_id
                       LEFT JOIN exam_schedules es ON es.exam_id = e.id
                       {$where}
                       ORDER BY e.id DESC LIMIT 6";
            $stRec = $pdo->prepare($recSql);
            $stRec->execute($p);

            $stLog = $pdo->prepare('SELECT * FROM audit_logs WHERE user_id = ? ORDER BY id DESC LIMIT 8');
            $stLog->execute([$user['id']]);

            Security::jsonResponse([
                'stats' => [
                    'activeExams' => (int)$stAct->fetchColumn(),
                    'upcomingExams' => (int)$stUp->fetchColumn(),
                    'closedExams' => (int)$stCl->fetchColumn(),
                    'participantCount' => (int)$stPart->fetchColumn(),
                    'questionCount' => (int)$stQ->fetchColumn(),
                ],
                'recentExams' => $stRec->fetchAll(),
                'recentLogs' => $stLog->fetchAll(),
            ]);

        case 'references':
            $tid = (int)($user['teacher_id'] ?? -1);
            if ($user['role'] === 'SUPER_ADMIN') {
                $subjects = $pdo->query("SELECT s.*, c.name AS class_name, d.code AS department_code, 1 AS is_assigned FROM subjects s LEFT JOIN classes c ON c.id=s.class_id LEFT JOIN departments d ON d.id=s.department_id WHERE s.status='active' ORDER BY s.name ASC")->fetchAll();
            } else {
                $stSub = $pdo->prepare(
                    "SELECT s.*, c.name AS class_name, d.code AS department_code,
                            CASE WHEN s.teacher_id = ? THEN 1 ELSE 0 END AS is_assigned
                     FROM subjects s
                     LEFT JOIN classes c ON c.id = s.class_id
                     LEFT JOIN departments d ON d.id = s.department_id
                     WHERE s.status = 'active'
                     ORDER BY is_assigned DESC, s.name ASC"
                );
                $stSub->execute([$tid]);
                $subjects = $stSub->fetchAll();
            }
            $classes = $pdo->query('SELECT c.*, d.code AS department_code FROM classes c JOIN departments d ON d.id=c.department_id ORDER BY c.name ASC')->fetchAll();
            $departments = $pdo->query("SELECT * FROM departments WHERE status='active' ORDER BY code ASC")->fetchAll();
            $teachers = $pdo->query('SELECT t.id, u.full_name FROM teachers t JOIN users u ON u.id=t.user_id ORDER BY u.full_name ASC')->fetchAll();
            $academicYears = $pdo->query('SELECT * FROM academic_years ORDER BY name DESC')->fetchAll();
            $semesters = $pdo->query('SELECT * FROM semesters ORDER BY id ASC')->fetchAll();
            Security::jsonResponse([
                'subjects' => $subjects,
                'classes' => $classes,
                'departments' => $departments,
                'teachers' => $teachers,
                'academicYears' => $academicYears,
                'semesters' => $semesters,
            ]);

        // ==================== BANK SOAL ====================
        case 'questions_list':
            $subjectId = (int)($_GET['subject_id'] ?? 0);
            $qType = trim((string)($_GET['question_type'] ?? ''));
            $search = trim((string)($_GET['search'] ?? ''));

            $sql = 'SELECT q.*, s.name AS subject_name, s.code AS subject_code
                    FROM questions q JOIN subjects s ON s.id = q.subject_id WHERE 1=1';
            $params = [];
            if ($user['role'] !== 'SUPER_ADMIN') {
                $sql .= ' AND (q.created_by_teacher_id = ? OR s.teacher_id = ?)';
                $tid = (int)($user['teacher_id'] ?? -1);
                $params[] = $tid;
                $params[] = $tid;
            }
            if ($subjectId > 0) {
                $sql .= ' AND q.subject_id = ?';
                $params[] = $subjectId;
            }
            if ($qType !== '') {
                $sql .= ' AND q.question_type = ?';
                $params[] = $qType;
            }
            if ($search !== '') {
                $sql .= ' AND (q.question_text LIKE ? OR q.category LIKE ?)';
                $like = '%' . $search . '%';
                $params[] = $like;
                $params[] = $like;
            }
            $sql .= ' ORDER BY q.id DESC';
            $stmt = $pdo->prepare($sql);
            $stmt->execute($params);
            $questions = $stmt->fetchAll();
            $optStmt = $pdo->prepare('SELECT * FROM question_options WHERE question_id = ? ORDER BY sort_order ASC, id ASC');
            foreach ($questions as &$q) {
                $optStmt->execute([$q['id']]);
                $q['options'] = $optStmt->fetchAll();
            }
            Security::jsonResponse(['questions' => $questions]);

        case 'question_upload_image':
            $uploadDir = __DIR__ . '/../public/uploads';
            if (!is_dir($uploadDir)) {
                mkdir($uploadDir, 0755, true);
            }
            if (!empty($_FILES['image']) && $_FILES['image']['error'] === UPLOAD_ERR_OK) {
                if ((int)$_FILES['image']['size'] > 2097152) {
                    Security::jsonResponse(['error' => 'Ukuran gambar maksimal 2 MB.'], 400);
                }
                $ext = Security::detectImageExtension($_FILES['image']['tmp_name']);
                if ($ext === null) {
                    Security::jsonResponse(['error' => 'Format gambar harus PNG, JPG, atau WEBP.'], 400);
                }
                $name = 'qimg-' . time() . '-' . bin2hex(random_bytes(4)) . '.' . $ext;
                $dest = $uploadDir . DIRECTORY_SEPARATOR . $name;
                if (!move_uploaded_file($_FILES['image']['tmp_name'], $dest)) {
                    Security::jsonResponse(['error' => 'Gagal menyimpan gambar.'], 500);
                }
                Security::jsonResponse(['url' => 'public/uploads/' . $name]);
            }
            $dataUrl = (string)($body['data_url'] ?? '');
            if (preg_match('/^data:(image\/(?:png|jpeg|jpg|webp));base64,([A-Za-z0-9+\/=]+)$/', $dataUrl, $m)) {
                $raw = base64_decode($m[2], true);
                if ($raw === false || strlen($raw) > 2097152) {
                    Security::jsonResponse(['error' => 'Ukuran gambar maksimal 2 MB.'], 400);
                }
                $ext = str_contains($m[1], 'png') ? 'png' : (str_contains($m[1], 'webp') ? 'webp' : 'jpg');
                $name = 'qimg-' . time() . '-' . bin2hex(random_bytes(4)) . '.' . $ext;
                file_put_contents($uploadDir . DIRECTORY_SEPARATOR . $name, $raw);
                Security::jsonResponse(['url' => 'public/uploads/' . $name]);
            }
            Security::jsonResponse(['error' => 'File gambar tidak ditemukan.'], 400);

        case 'question_create':
            $subjectId = (int)($body['subject_id'] ?? 0);
            $qType = (string)($body['question_type'] ?? '');
            $qText = trim((string)($body['question_text'] ?? ''));
            $allowedTypes = ['multiple_choice', 'complex_multiple_choice', 'true_false', 'true_false_table', 'essay'];
            if ($subjectId <= 0 || !in_array($qType, $allowedTypes, true) || $qText === '') {
                Security::jsonResponse(['error' => 'Mata pelajaran, jenis soal, dan isi soal wajib diisi.'], 400);
            }
            $opts = is_array($body['options'] ?? null) ? $body['options'] : [];
            $tableJsonVal = null;
            if ($qType === 'true_false_table') {
                $rawRows = is_array($body['table_rows'] ?? null)
                    ? $body['table_rows']
                    : (is_array($body['table_json'] ?? null) ? $body['table_json'] : []);
                $cleanRows = [];
                foreach ($rawRows as $r) {
                    $st = trim((string)($r['statement'] ?? ($r[0] ?? '')));
                    $cor = strtoupper(trim((string)($r['correct'] ?? ($r[1] ?? ''))));
                    if ($cor === 'B' || $cor === 'TRUE' || $cor === 'T') $cor = 'BENAR';
                    if ($cor === 'S' || $cor === 'FALSE' || $cor === 'F') $cor = 'SALAH';
                    if ($st === '' || !in_array($cor, ['BENAR', 'SALAH'], true)) {
                        Security::jsonResponse(['error' => 'Setiap baris Tabel Benar/Salah wajib memiliki pernyataan dan kunci BENAR atau SALAH.'], 400);
                    }
                    $cleanRows[] = ['statement' => $st, 'correct' => $cor];
                }
                if (empty($cleanRows)) {
                    Security::jsonResponse(['error' => 'Tabel Benar/Salah wajib memiliki minimal 1 baris pernyataan.'], 400);
                }
                $tableJsonVal = json_encode($cleanRows, JSON_UNESCAPED_UNICODE);
            } elseif (!empty($body['table_json'])) {
                $tableJsonVal = is_string($body['table_json']) ? $body['table_json'] : json_encode($body['table_json'], JSON_UNESCAPED_UNICODE);
            }
            if (in_array($qType, ['multiple_choice', 'complex_multiple_choice', 'true_false'], true)) {
                $validOpts = array_filter($opts, static fn($o) => trim((string)($o['text'] ?? '')) !== '' || !empty($o['media_url']));
                if (count($validOpts) < 2) {
                    Security::jsonResponse(['error' => 'Minimal 2 opsi jawaban harus diisi.'], 400);
                }
                $hasKey = false;
                foreach ($validOpts as $vo) {
                    if (!empty($vo['is_correct'])) { $hasKey = true; break; }
                }
                if (!$hasKey) {
                    Security::jsonResponse(['error' => 'Pilih minimal satu kunci jawaban yang benar.'], 400);
                }
            }
            $pdo->beginTransaction();
            $stmt = $pdo->prepare(
                'INSERT INTO questions (subject_id, created_by_teacher_id, category, question_type, question_text, media_url, math_formula, table_json, weight, internal_explanation)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
            );
            $stmt->execute([
                $subjectId,
                $user['teacher_id'] ?: null,
                trim((string)($body['category'] ?? 'Umum')) ?: 'Umum',
                $qType,
                $qText,
                !empty($body['media_url']) ? trim((string)$body['media_url']) : null,
                !empty($body['math_formula']) ? trim((string)$body['math_formula']) : null,
                $tableJsonVal,
                max(0.5, (float)($body['weight'] ?? 1.0)),
                !empty($body['internal_explanation']) ? trim((string)$body['internal_explanation']) : null,
            ]);
            $qid = (int)$pdo->lastInsertId();
            if (in_array($qType, ['multiple_choice', 'complex_multiple_choice', 'true_false'], true) && !empty($opts)) {
                $insOpt = $pdo->prepare('INSERT INTO question_options (question_id, option_label, option_text, media_url, is_correct, sort_order) VALUES (?, ?, ?, ?, ?, ?)');
                foreach ($opts as $idx => $o) {
                    $txt = trim((string)($o['text'] ?? ''));
                    $optMedia = !empty($o['media_url']) ? trim((string)$o['media_url']) : null;
                    if ($txt === '' && $optMedia === null) { continue; }
                    $insOpt->execute([$qid, $o['label'] ?? chr(65 + $idx), $txt !== '' ? $txt : '[Gambar]', $optMedia, !empty($o['is_correct']) ? 1 : 0, $idx + 1]);
                }
            }
            AuditLogger::log($pdo, (int)$user['id'], $user['username'], $user['role'], 'CREATE_QUESTION', 'question', $qid, 'Membuat soal ' . $qType);
            $pdo->commit();
            Security::jsonResponse(['message' => 'Soal disimpan ke Bank Soal.', 'id' => $qid], 201);

        case 'question_update':
            $qid = (int)($body['id'] ?? 0);
            $chk = $pdo->prepare('SELECT created_by_teacher_id FROM questions WHERE id = ?');
            $chk->execute([$qid]);
            $exQ = $chk->fetch();
            if (!$exQ) {
                Security::jsonResponse(['error' => 'Soal tidak ditemukan.'], 404);
            }
            if ($user['role'] !== 'SUPER_ADMIN' && !empty($exQ['created_by_teacher_id']) && (int)$exQ['created_by_teacher_id'] !== (int)$user['teacher_id']) {
                Security::jsonResponse(['error' => 'Anda tidak berwenang mengubah soal guru lain.'], 403);
            }
            $subjectId = (int)($body['subject_id'] ?? 0);
            $qType = (string)($body['question_type'] ?? '');
            $qText = trim((string)($body['question_text'] ?? ''));
            $allowedTypes = ['multiple_choice', 'complex_multiple_choice', 'true_false', 'true_false_table', 'essay'];
            if ($subjectId <= 0 || !in_array($qType, $allowedTypes, true) || $qText === '') {
                Security::jsonResponse(['error' => 'Data soal tidak lengkap.'], 400);
            }
            $opts = is_array($body['options'] ?? null) ? $body['options'] : [];
            $tableJsonVal = null;
            if ($qType === 'true_false_table') {
                $rawRows = is_array($body['table_rows'] ?? null)
                    ? $body['table_rows']
                    : (is_array($body['table_json'] ?? null) ? $body['table_json'] : []);
                $cleanRows = [];
                foreach ($rawRows as $r) {
                    $st = trim((string)($r['statement'] ?? ($r[0] ?? '')));
                    $cor = strtoupper(trim((string)($r['correct'] ?? ($r[1] ?? ''))));
                    if ($cor === 'B' || $cor === 'TRUE' || $cor === 'T') $cor = 'BENAR';
                    if ($cor === 'S' || $cor === 'FALSE' || $cor === 'F') $cor = 'SALAH';
                    if ($st === '' || !in_array($cor, ['BENAR', 'SALAH'], true)) {
                        Security::jsonResponse(['error' => 'Setiap baris Tabel Benar/Salah wajib memiliki pernyataan dan kunci BENAR atau SALAH.'], 400);
                    }
                    $cleanRows[] = ['statement' => $st, 'correct' => $cor];
                }
                if (empty($cleanRows)) {
                    Security::jsonResponse(['error' => 'Tabel Benar/Salah wajib memiliki minimal 1 baris pernyataan.'], 400);
                }
                $tableJsonVal = json_encode($cleanRows, JSON_UNESCAPED_UNICODE);
            } elseif (!empty($body['table_json'])) {
                $tableJsonVal = is_string($body['table_json']) ? $body['table_json'] : json_encode($body['table_json'], JSON_UNESCAPED_UNICODE);
            }
            if (in_array($qType, ['multiple_choice', 'complex_multiple_choice', 'true_false'], true)) {
                $validOpts = array_filter($opts, static fn($o) => trim((string)($o['text'] ?? '')) !== '' || !empty($o['media_url']));
                if (count($validOpts) < 2) {
                    Security::jsonResponse(['error' => 'Minimal 2 opsi jawaban harus diisi.'], 400);
                }
                $hasKey = false;
                foreach ($validOpts as $vo) {
                    if (!empty($vo['is_correct'])) { $hasKey = true; break; }
                }
                if (!$hasKey) {
                    Security::jsonResponse(['error' => 'Pilih minimal satu kunci jawaban yang benar.'], 400);
                }
            }
            $pdo->beginTransaction();
            $pdo->prepare(
                'UPDATE questions SET subject_id = ?, category = ?, question_type = ?, question_text = ?,
                        media_url = ?, math_formula = ?, table_json = ?, weight = ?, internal_explanation = ?
                 WHERE id = ?'
            )->execute([
                $subjectId,
                trim((string)($body['category'] ?? 'Umum')) ?: 'Umum',
                $qType,
                $qText,
                !empty($body['media_url']) ? trim((string)$body['media_url']) : null,
                !empty($body['math_formula']) ? trim((string)$body['math_formula']) : null,
                $tableJsonVal,
                max(0.5, (float)($body['weight'] ?? 1.0)),
                !empty($body['internal_explanation']) ? trim((string)$body['internal_explanation']) : null,
                $qid,
            ]);
            $pdo->prepare('DELETE FROM question_options WHERE question_id = ?')->execute([$qid]);
            if (in_array($qType, ['multiple_choice', 'complex_multiple_choice', 'true_false'], true) && !empty($opts)) {
                $insOpt = $pdo->prepare('INSERT INTO question_options (question_id, option_label, option_text, media_url, is_correct, sort_order) VALUES (?, ?, ?, ?, ?, ?)');
                foreach ($opts as $idx => $o) {
                    $txt = trim((string)($o['text'] ?? ''));
                    $optMedia = !empty($o['media_url']) ? trim((string)$o['media_url']) : null;
                    if ($txt === '' && $optMedia === null) { continue; }
                    $insOpt->execute([$qid, $o['label'] ?? chr(65 + $idx), $txt !== '' ? $txt : '[Gambar]', $optMedia, !empty($o['is_correct']) ? 1 : 0, $idx + 1]);
                }
            }
            AuditLogger::log($pdo, (int)$user['id'], $user['username'], $user['role'], 'UPDATE_QUESTION', 'question', $qid, 'Memperbarui butir soal #' . $qid);
            $pdo->commit();
            Security::jsonResponse(['message' => 'Soal berhasil diperbarui.']);

        case 'question_delete':
            $qid = (int)($body['id'] ?? 0);
            $chk = $pdo->prepare('SELECT created_by_teacher_id FROM questions WHERE id = ?');
            $chk->execute([$qid]);
            $exQ = $chk->fetch();
            if (!$exQ) {
                Security::jsonResponse(['error' => 'Soal tidak ditemukan.'], 404);
            }
            if ($user['role'] !== 'SUPER_ADMIN' && !empty($exQ['created_by_teacher_id']) && (int)$exQ['created_by_teacher_id'] !== (int)$user['teacher_id']) {
                Security::jsonResponse(['error' => 'Anda tidak berwenang menghapus soal ini.'], 403);
            }
            $pdo->prepare('DELETE FROM questions WHERE id = ?')->execute([$qid]);
            AuditLogger::log($pdo, (int)$user['id'], $user['username'], $user['role'], 'DELETE_QUESTION', 'question', $qid, 'Menghapus soal #' . $qid);
            Security::jsonResponse(['message' => 'Soal dihapus.']);

        case 'questions_import':
            $subjectId = (int)($body['subject_id'] ?? 0);
            $questions = $body['questions'] ?? [];
            if ($subjectId <= 0 || !is_array($questions) || empty($questions)) {
                Security::jsonResponse(['error' => 'Mata pelajaran dan daftar soal wajib diisi.'], 400);
            }
            $pdo->beginTransaction();
            $insQ = $pdo->prepare('INSERT INTO questions (subject_id, created_by_teacher_id, category, question_type, question_text, table_json, weight, internal_explanation) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
            $insOpt = $pdo->prepare('INSERT INTO question_options (question_id, option_label, option_text, media_url, is_correct, sort_order) VALUES (?, ?, ?, ?, ?, ?)');
            $count = 0;
            foreach ($questions as $q) {
                $qText = trim((string)($q['question_text'] ?? ''));
                $qType = (string)($q['question_type'] ?? 'multiple_choice');
                if ($qText === '' || !in_array($qType, ['multiple_choice', 'complex_multiple_choice', 'true_false', 'true_false_table', 'essay'], true)) {
                    continue;
                }
                $tbl = $qType === 'true_false_table' && !empty($q['table_rows']) ? json_encode($q['table_rows'], JSON_UNESCAPED_UNICODE) : null;
                $insQ->execute([
                    $subjectId,
                    $user['teacher_id'] ?: null,
                    trim((string)($q['category'] ?? 'Import')) ?: 'Import',
                    $qType,
                    $qText,
                    $tbl,
                    max(0.5, (float)($q['weight'] ?? 1.0)),
                    !empty($q['internal_explanation']) ? trim((string)$q['internal_explanation']) : null,
                ]);
                $newQid = (int)$pdo->lastInsertId();
                if (in_array($qType, ['multiple_choice', 'complex_multiple_choice', 'true_false'], true) && !empty($q['options']) && is_array($q['options'])) {
                    foreach ($q['options'] as $idx => $o) {
                        $insOpt->execute([$newQid, $o['label'] ?? chr(65 + $idx), trim((string)($o['text'] ?? '')), !empty($o['media_url']) ? trim((string)$o['media_url']) : null, !empty($o['is_correct']) ? 1 : 0, $idx + 1]);
                    }
                }
                $count++;
            }
            AuditLogger::log($pdo, (int)$user['id'], $user['username'], $user['role'], 'IMPORT_QUESTIONS', 'question', $subjectId, "Impor {$count} soal");
            $pdo->commit();
            Security::jsonResponse(['message' => "{$count} soal berhasil diimpor.", 'imported' => $count]);

        case 'questions_template_excel':
            $subjects = $pdo->query("SELECT id, name, code FROM subjects WHERE status='active' ORDER BY name ASC")->fetchAll();
            DocumentService::streamExcelTemplate($pdo, $subjects);
            exit;

        case 'questions_template_word':
            DocumentService::streamWordTemplate($pdo);
            exit;

        case 'questions_import_excel_preview':
            if (empty($_FILES['file'])) {
                Security::jsonResponse(['error' => 'Pilih file Microsoft Excel (.xlsx) yang valid.'], 400);
            }
            $tmpPath = DocumentService::validateUploadedDocument($_FILES['file'], 'xlsx');
            $subjects = $pdo->query("SELECT id, name, code FROM subjects WHERE status='active' ORDER BY name ASC")->fetchAll();
            $defaultSubjectId = (int)($_POST['subject_id'] ?? 0);
            $preview = DocumentService::parseExcelForPreview($pdo, $tmpPath, $subjects, $defaultSubjectId);
            Security::jsonResponse($preview);

        case 'questions_import_word_preview':
            $subjectId = (int)($_POST['subject_id'] ?? 0);
            if ($subjectId <= 0) {
                Security::jsonResponse(['error' => 'Pilih mata pelajaran tujuan untuk soal Word terlebih dahulu.'], 400);
            }
            if (empty($_FILES['file'])) {
                Security::jsonResponse(['error' => 'Pilih file Microsoft Word (.docx) yang valid.'], 400);
            }
            $tmpPath = DocumentService::validateUploadedDocument($_FILES['file'], 'docx');
            $subjects = $pdo->query("SELECT id, name, code FROM subjects WHERE status='active' ORDER BY name ASC")->fetchAll();
            $preview = DocumentService::parseWordForPreview($pdo, $tmpPath, $subjectId, $subjects);
            Security::jsonResponse($preview);

        case 'questions_import_commit':
            $rawItems = $body['items'] ?? ($body['questions'] ?? []);
            $fallbackSubjectId = (int)($body['subject_id'] ?? 0);
            if (!is_array($rawItems) || empty($rawItems)) {
                Security::jsonResponse(['error' => 'Tidak ada daftar soal untuk disimpan.'], 400);
            }
            $existingFp = DocumentService::existingQuestionFingerprints($pdo);
            $activeSubIds = array_flip($pdo->query("SELECT id FROM subjects WHERE status='active'")->fetchAll(PDO::FETCH_COLUMN));
            $batchFp = [];
            $validated = [];
            $failedReasons = [];
            foreach ($rawItems as $idx => $item) {
                if (!is_array($item)) {
                    continue;
                }
                if (empty($item['subject_id']) && $fallbackSubjectId > 0) {
                    $item['subject_id'] = $fallbackSubjectId;
                }
                $chk = DocumentService::validateNormalizedQuestion($item, $existingFp, $batchFp);
                $sid = (int)($chk['subject_id'] ?? 0);
                if (!empty($chk['valid']) && !isset($activeSubIds[$sid])) {
                    $chk['valid'] = false;
                    $chk['errors'][] = 'Mata pelajaran ID #' . $sid . ' tidak ditemukan atau tidak aktif.';
                }
                if (!empty($chk['valid'])) {
                    $validated[] = $chk;
                } else {
                    $rowNum = $chk['row_number'] ?? ($idx + 1);
                    $failedReasons[] = "Baris Excel #{$rowNum}: " . implode('; ', $chk['errors']);
                }
            }
            if (empty($validated)) {
                Security::jsonResponse([
                    'error' => 'Tidak ada soal valid untuk disimpan. ' . (!empty($failedReasons) ? $failedReasons[0] : ''),
                    'errors' => $failedReasons,
                ], 400);
            }

            $pdo->beginTransaction();
            try {
                $insQ = $pdo->prepare(
                    'INSERT INTO questions (subject_id, created_by_teacher_id, category, question_type, question_text, table_json, weight, internal_explanation)
                     VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
                );
                $insOpt = $pdo->prepare(
                    'INSERT INTO question_options (question_id, option_label, option_text, media_url, is_correct, sort_order)
                     VALUES (?, ?, ?, ?, ?, ?)'
                );
                $imported = 0;
                foreach ($validated as $q) {
                    $tbl = $q['question_type'] === 'true_false_table'
                        ? json_encode($q['table_rows'], JSON_UNESCAPED_UNICODE)
                        : null;
                    $expl = trim((string)($q['internal_explanation'] ?? ''));
                    $insQ->execute([
                        (int)$q['subject_id'],
                        $user['teacher_id'] ?: null,
                        trim((string)($q['category'] ?? 'Import')) ?: 'Import',
                        $q['question_type'],
                        $q['question_text'],
                        $tbl,
                        (float)$q['weight'],
                        $expl !== '' ? $expl : null,
                    ]);
                    $newQid = (int)$pdo->lastInsertId();
                    if (in_array($q['question_type'], ['multiple_choice', 'complex_multiple_choice', 'true_false'], true)) {
                        foreach ($q['options'] as $oIdx => $o) {
                            $insOpt->execute([
                                $newQid,
                                $o['label'],
                                $o['text'],
                                null,
                                !empty($o['is_correct']) ? 1 : 0,
                                $oIdx + 1,
                            ]);
                        }
                    }
                    $imported++;
                }
                AuditLogger::log($pdo, (int)$user['id'], $user['username'], $user['role'], 'IMPORT_QUESTIONS_COMMIT', 'question', null, "Berhasil impor {$imported} soal valid (" . count($failedReasons) . ' dilewati)');
                $pdo->commit();
            } catch (Throwable $e) {
                if ($pdo->inTransaction()) {
                    $pdo->rollBack();
                }
                throw $e;
            }
            Security::jsonResponse([
                'message' => "{$imported} soal valid berhasil disimpan ke Bank Soal." . (count($failedReasons) ? ' ' . count($failedReasons) . ' baris tidak valid dilewati.' : ''),
                'imported' => $imported,
                'skipped' => count($failedReasons),
                'errors' => $failedReasons,
            ]);

        case 'questions_import_file':
            $subjectId = (int)($_POST['subject_id'] ?? 0);
            if (empty($_FILES['file']) || ($_FILES['file']['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK) {
                Security::jsonResponse(['error' => 'Pilih file Excel (.xlsx) atau CSV (.csv) yang valid.'], 400);
            }
            $origName = strtolower((string)$_FILES['file']['name']);
            $subjects = $pdo->query("SELECT id, name, code FROM subjects WHERE status='active' ORDER BY name ASC")->fetchAll();
            if (str_ends_with($origName, '.xlsx')) {
                $tmpPath = DocumentService::validateUploadedDocument($_FILES['file'], 'xlsx');
                $preview = DocumentService::parseExcelForPreview($pdo, $tmpPath, $subjects, $subjectId);
            } elseif (str_ends_with($origName, '.csv')) {
                $matrix = parseCsvRows((string)$_FILES['file']['tmp_name']);
                $preview = DocumentService::parseMatrixForPreview($pdo, $matrix, $subjects, $subjectId, 'CSV');
            } else {
                Security::jsonResponse(['error' => 'Format file wajib .xlsx atau .csv.'], 400);
            }

            $validItems = array_values(array_filter($preview['items'] ?? [], static fn($it) => !empty($it['valid'])));
            if (empty($validItems)) {
                $firstErr = $preview['items'][0]['errors'][0] ?? 'Pastikan header dan kolom wajib sesuai template.';
                Security::jsonResponse(['error' => 'Tidak ada soal valid untuk diimpor. ' . $firstErr], 400);
            }

            $pdo->beginTransaction();
            try {
                $insQ = $pdo->prepare('INSERT INTO questions (subject_id, created_by_teacher_id, category, question_type, question_text, table_json, weight, internal_explanation) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
                $insOpt = $pdo->prepare('INSERT INTO question_options (question_id, option_label, option_text, media_url, is_correct, sort_order) VALUES (?, ?, ?, ?, ?, ?)');
                $count = 0;
                foreach ($validItems as $q) {
                    $tbl = $q['question_type'] === 'true_false_table'
                        ? json_encode($q['table_rows'] ?? [], JSON_UNESCAPED_UNICODE)
                        : null;
                    $insQ->execute([
                        (int)$q['subject_id'],
                        $user['teacher_id'] ?: null,
                        trim((string)($q['category'] ?? 'Import')) ?: 'Import',
                        $q['question_type'],
                        $q['question_text'],
                        $tbl,
                        (float)$q['weight'],
                        !empty($q['internal_explanation']) ? trim((string)$q['internal_explanation']) : null,
                    ]);
                    $newQid = (int)$pdo->lastInsertId();
                    if (in_array($q['question_type'], ['multiple_choice', 'complex_multiple_choice', 'true_false'], true)) {
                        foreach ($q['options'] ?? [] as $idx => $o) {
                            $insOpt->execute([$newQid, $o['label'], $o['text'], null, !empty($o['is_correct']) ? 1 : 0, $idx + 1]);
                        }
                    }
                    $count++;
                }
                AuditLogger::log($pdo, (int)$user['id'], $user['username'], $user['role'], 'IMPORT_QUESTIONS_FILE', 'question', $subjectId ?: null, "Impor file {$origName}: {$count} soal valid");
                $pdo->commit();
            } catch (Throwable $e) {
                if ($pdo->inTransaction()) {
                    $pdo->rollBack();
                }
                throw $e;
            }
            $skipped = (int)(($preview['summary']['total'] ?? $count) - $count);
            Security::jsonResponse([
                'message' => "{$count} soal valid berhasil diimpor dari file." . ($skipped > 0 ? " {$skipped} baris bermasalah/duplikat dilewati." : ''),
                'imported' => $count,
                'skipped' => $skipped,
            ]);

        case 'questions_template_csv':
            header('Content-Type: text/csv; charset=utf-8');
            header('Content-Disposition: attachment; filename="template-import-soal-smart-exam.csv"');
            echo "\xEF\xBB\xBF";
            $out = fopen('php://output', 'w');
            fputcsv($out, ['question_type', 'category', 'question_text', 'option_a', 'option_b', 'option_c', 'option_d', 'option_e', 'correct', 'weight', 'internal_explanation']);
            fputcsv($out, ['multiple_choice', 'Jaringan Dasar', 'Protokol standar untuk akses terminal jarak jauh terenkripsi adalah?', 'SSH', 'Telnet', 'HTTP', 'FTP', '', 'A', '2', 'SSH menggunakan enkripsi pada port 22']);
            fputcsv($out, ['complex_multiple_choice', 'Routing', 'Pilih dua protokol routing dinamis!', 'OSPF', 'RIP', 'ARP', 'DNS', '', 'A,B', '3', 'OSPF dan RIP adalah routing dinamis']);
            fputcsv($out, ['true_false', 'Kelistrikan', 'Arus listrik searah disingkat DC.', 'Benar', 'Salah', '', '', '', 'A', '1', 'DC = Direct Current']);
            fputcsv($out, ['essay', 'Analisis', 'Jelaskan fungsi utama firewall pada jaringan sekolah!', '', '', '', '', '', '', '5', 'Menyaring lalu lintas jaringan berdasarkan aturan keamanan']);
            fclose($out);
            exit;

        case 'questions_export_excel':
        case 'questions_export_word':
        case 'questions_export':
            $subjectId = (int)($_GET['subject_id'] ?? 0);
            $qType = trim((string)($_GET['question_type'] ?? ''));
            $search = trim((string)($_GET['search'] ?? ''));
            $includeKeys = !isset($_GET['include_keys']) || $_GET['include_keys'] !== '0';
            $sql = 'SELECT q.*, s.name AS subject_name
                    FROM questions q JOIN subjects s ON s.id = q.subject_id WHERE 1=1';
            $params = [];
            if ($user['role'] !== 'SUPER_ADMIN') {
                $sql .= ' AND (q.created_by_teacher_id = ? OR s.teacher_id = ?)';
                $tid = (int)($user['teacher_id'] ?? -1);
                $params[] = $tid;
                $params[] = $tid;
            }
            if ($subjectId > 0) { $sql .= ' AND q.subject_id = ?'; $params[] = $subjectId; }
            if ($qType !== '') { $sql .= ' AND q.question_type = ?'; $params[] = $qType; }
            if ($search !== '') {
                $sql .= ' AND (q.question_text LIKE ? OR q.category LIKE ?)';
                $like = '%' . $search . '%';
                $params[] = $like;
                $params[] = $like;
            }
            $sql .= ' ORDER BY s.name ASC, q.id ASC';
            $stmt = $pdo->prepare($sql);
            $stmt->execute($params);
            $rows = $stmt->fetchAll();

            $optStmt = $pdo->prepare('SELECT option_label, option_text, media_url, is_correct FROM question_options WHERE question_id = ? ORDER BY sort_order ASC, id ASC');
            foreach ($rows as &$r) {
                $optStmt->execute([$r['id']]);
                $r['options'] = $optStmt->fetchAll();
            }
            unset($r);

            $filterParts = [];
            if ($subjectId > 0) {
                $stSubj = $pdo->prepare('SELECT name FROM subjects WHERE id = ?');
                $stSubj->execute([$subjectId]);
                $filterParts[] = 'Mapel: ' . ((string)$stSubj->fetchColumn() ?: '#' . $subjectId);
            } else {
                $filterParts[] = 'Semua Mapel';
            }
            if ($qType !== '') {
                $filterParts[] = 'Jenis: ' . DocumentService::questionTypeDisplay($qType);
            }
            $filterLabel = implode(' · ', $filterParts);

            if ($action === 'questions_export_excel') {
                AuditLogger::log($pdo, (int)$user['id'], $user['username'], $user['role'], 'EXPORT_QUESTIONS_EXCEL', 'question', $subjectId ?: null, $filterLabel);
                DocumentService::streamExcelExport($pdo, $rows, $includeKeys, $filterLabel);
                exit;
            }
            if ($action === 'questions_export_word') {
                AuditLogger::log($pdo, (int)$user['id'], $user['username'], $user['role'], 'EXPORT_QUESTIONS_WORD', 'question', $subjectId ?: null, $filterLabel);
                DocumentService::streamWordExport($pdo, $rows, $includeKeys, $filterLabel);
                exit;
            }

            header('Content-Type: text/csv; charset=utf-8');
            header('Content-Disposition: attachment; filename="bank-soal-smart-exam.csv"');
            echo "\xEF\xBB\xBF";
            $out = fopen('php://output', 'w');
            fputcsv($out, ['subject_name', 'question_type', 'category', 'question_text', 'option_a', 'option_b', 'option_c', 'option_d', 'option_e', 'correct', 'weight', 'internal_explanation']);
            foreach ($rows as $r) {
                $byLbl = ['A' => '', 'B' => '', 'C' => '', 'D' => '', 'E' => ''];
                $cors = [];
                foreach ($r['options'] as $o) {
                    $lbl = strtoupper((string)$o['option_label']);
                    if (array_key_exists($lbl, $byLbl)) {
                        $byLbl[$lbl] = (string)$o['option_text'];
                    }
                    if ((int)$o['is_correct'] === 1) {
                        $cors[] = $lbl;
                    }
                }
                fputcsv($out, [
                    $r['subject_name'], $r['question_type'], $r['category'], $r['question_text'],
                    $byLbl['A'], $byLbl['B'], $byLbl['C'], $byLbl['D'], $byLbl['E'],
                    implode(',', $cors), $r['weight'], $r['internal_explanation'] ?? ''
                ]);
            }
            fclose($out);
            exit;

        // ==================== MANAJEMEN UJIAN ====================
        case 'exams_list':
            $sql = 'SELECT e.*, s.name AS subject_name, s.code AS subject_code,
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
                    WHERE 1=1';
            $params = [];
            if ($user['role'] !== 'SUPER_ADMIN') {
                $sql .= ' AND e.teacher_id = ?';
                $params[] = (int)($user['teacher_id'] ?? -1);
            }
            $sql .= ' ORDER BY e.id DESC';
            $stmt = $pdo->prepare($sql);
            $stmt->execute($params);
            Security::jsonResponse(['exams' => $stmt->fetchAll()]);

        case 'exam_create':
            $tid = ($user['role'] === 'SUPER_ADMIN' && !empty($body['teacher_id'])) ? (int)$body['teacher_id'] : (int)($user['teacher_id'] ?? 0);
            $title = trim((string)($body['title'] ?? ''));
            $subjectId = (int)($body['subject_id'] ?? 0);
            if ($title === '' || $subjectId <= 0 || $tid <= 0) {
                Security::jsonResponse(['error' => 'Judul ujian, mata pelajaran, dan guru pengawas wajib ditentukan.'], 400);
            }
            $token = !empty($body['exam_token']) ? strtoupper(trim((string)$body['exam_token'])) : strtoupper(bin2hex(random_bytes(3)));
            $status = in_array($body['status'] ?? 'draft', ['draft', 'published', 'active', 'closed'], true) ? $body['status'] : 'draft';

            $pdo->beginTransaction();
            $stmt = $pdo->prepare(
                'INSERT INTO exams (title, description, subject_id, class_id, department_id, teacher_id, duration_minutes, question_limit, exam_token, max_attempts, shuffle_questions, shuffle_options, allow_navigation, passing_score, status)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
            );
            $stmt->execute([
                $title,
                !empty($body['description']) ? trim((string)$body['description']) : null,
                $subjectId,
                !empty($body['class_id']) ? (int)$body['class_id'] : null,
                !empty($body['department_id']) ? (int)$body['department_id'] : null,
                $tid,
                max(5, (int)($body['duration_minutes'] ?? 60)),
                max(1, (int)($body['question_limit'] ?? 20)),
                $token,
                max(1, (int)($body['max_attempts'] ?? 1)),
                !empty($body['shuffle_questions']) ? 1 : 0,
                !empty($body['shuffle_options']) ? 1 : 0,
                !empty($body['allow_navigation']) ? 1 : 0,
                (float)($body['passing_score'] ?? 75),
                $status,
            ]);
            $examId = (int)$pdo->lastInsertId();
            if (!empty($body['exam_date']) && !empty($body['start_time']) && !empty($body['end_time'])) {
                $pdo->prepare('INSERT INTO exam_schedules (exam_id, exam_date, start_time, end_time) VALUES (?, ?, ?, ?)')
                    ->execute([$examId, $body['exam_date'], $body['start_time'], $body['end_time']]);
            }
            if (!empty($body['auto_enroll_class']) && !empty($body['class_id'])) {
                $stList = $pdo->prepare('SELECT id FROM students WHERE class_id = ?');
                $stList->execute([(int)$body['class_id']]);
                $insPart = $pdo->prepare('INSERT IGNORE INTO exam_participants (exam_id, student_id) VALUES (?, ?)');
                foreach ($stList->fetchAll() as $st) {
                    $insPart->execute([$examId, $st['id']]);
                }
            }
            AuditLogger::log($pdo, (int)$user['id'], $user['username'], $user['role'], 'CREATE_EXAM', 'exam', $examId, "Buat ujian {$title}");
            $pdo->commit();
            Security::jsonResponse(['message' => 'Ujian berhasil dibuat.', 'id' => $examId, 'exam_token' => $token], 201);

        case 'exam_update':
            $examId = (int)($body['id'] ?? 0);
            assertExamOwnership($pdo, $user, $examId);
            $title = trim((string)($body['title'] ?? ''));
            $subjectId = (int)($body['subject_id'] ?? 0);
            $token = strtoupper(trim((string)($body['exam_token'] ?? '')));
            if ($title === '' || $subjectId <= 0 || $token === '') {
                Security::jsonResponse(['error' => 'Judul ujian, mata pelajaran, dan token wajib diisi.'], 400);
            }
            $status = in_array($body['status'] ?? 'draft', ['draft', 'published', 'active', 'closed'], true) ? $body['status'] : 'draft';

            $pdo->beginTransaction();
            $pdo->prepare(
                'UPDATE exams SET title = ?, description = ?, subject_id = ?, class_id = ?, department_id = ?,
                        duration_minutes = ?, question_limit = ?, exam_token = ?, max_attempts = ?,
                        shuffle_questions = ?, shuffle_options = ?, allow_navigation = ?, passing_score = ?, status = ?
                 WHERE id = ?'
            )->execute([
                $title,
                !empty($body['description']) ? trim((string)$body['description']) : null,
                $subjectId,
                !empty($body['class_id']) ? (int)$body['class_id'] : null,
                !empty($body['department_id']) ? (int)$body['department_id'] : null,
                max(5, (int)($body['duration_minutes'] ?? 60)),
                max(1, (int)($body['question_limit'] ?? 20)),
                $token,
                max(1, (int)($body['max_attempts'] ?? 1)),
                !empty($body['shuffle_questions']) ? 1 : 0,
                !empty($body['shuffle_options']) ? 1 : 0,
                !empty($body['allow_navigation']) ? 1 : 0,
                (float)($body['passing_score'] ?? 75),
                $status,
                $examId,
            ]);
            if (!empty($body['exam_date']) && !empty($body['start_time']) && !empty($body['end_time'])) {
                $pdo->prepare(
                    'INSERT INTO exam_schedules (exam_id, exam_date, start_time, end_time) VALUES (?, ?, ?, ?)
                     ON DUPLICATE KEY UPDATE exam_date = VALUES(exam_date), start_time = VALUES(start_time), end_time = VALUES(end_time)'
                )->execute([$examId, $body['exam_date'], $body['start_time'], $body['end_time']]);
            } elseif (array_key_exists('exam_date', $body) && trim((string)$body['exam_date']) === '') {
                $pdo->prepare('DELETE FROM exam_schedules WHERE exam_id = ?')->execute([$examId]);
            }
            AuditLogger::log($pdo, (int)$user['id'], $user['username'], $user['role'], 'UPDATE_EXAM', 'exam', $examId, "Perbarui ujian {$title} ({$status})");
            $pdo->commit();
            Security::jsonResponse(['message' => 'Ujian berhasil diperbarui.']);

        case 'exam_delete':
            $examId = (int)($body['id'] ?? 0);
            assertExamOwnership($pdo, $user, $examId);
            $pdo->prepare('DELETE FROM exams WHERE id = ?')->execute([$examId]);
            AuditLogger::log($pdo, (int)$user['id'], $user['username'], $user['role'], 'DELETE_EXAM', 'exam', $examId);
            Security::jsonResponse(['message' => 'Ujian berhasil dihapus.']);

        case 'exam_questions_get':
            $examId = (int)($_GET['exam_id'] ?? 0);
            assertExamOwnership($pdo, $user, $examId);
            $st = $pdo->prepare(
                'SELECT eq.id AS link_id, eq.sort_order, q.*
                 FROM exam_questions eq JOIN questions q ON q.id = eq.question_id
                 WHERE eq.exam_id = ? ORDER BY eq.sort_order ASC, eq.id ASC'
            );
            $st->execute([$examId]);
            Security::jsonResponse(['assigned' => $st->fetchAll()]);

        case 'exam_questions_save':
            $examId = (int)($body['exam_id'] ?? 0);
            assertExamOwnership($pdo, $user, $examId);
            $qIds = array_values(array_unique(array_filter(array_map('intval', $body['question_ids'] ?? []), static fn($v) => $v > 0)));
            $pdo->beginTransaction();
            $pdo->prepare('DELETE FROM exam_questions WHERE exam_id = ?')->execute([$examId]);
            $ins = $pdo->prepare('INSERT IGNORE INTO exam_questions (exam_id, question_id, sort_order) VALUES (?, ?, ?)');
            foreach ($qIds as $idx => $qid) {
                $ins->execute([$examId, $qid, $idx + 1]);
            }
            $pdo->commit();
            Security::jsonResponse(['message' => count($qIds) . ' soal berhasil ditautkan ke ujian.']);

        case 'exam_participants_get':
            $examId = (int)($_GET['exam_id'] ?? 0);
            assertExamOwnership($pdo, $user, $examId);
            $stPart = $pdo->prepare(
                'SELECT ep.id AS participant_id, s.id AS student_id, s.nis, u.full_name, c.name AS class_name, d.code AS department_code,
                        (SELECT status FROM exam_attempts ea WHERE ea.exam_id = ep.exam_id AND ea.student_id = s.id ORDER BY ea.id DESC LIMIT 1) AS attempt_status
                 FROM exam_participants ep
                 JOIN students s ON s.id = ep.student_id
                 JOIN users u ON u.id = s.user_id
                 JOIN classes c ON c.id = s.class_id
                 JOIN departments d ON d.id = s.department_id
                 WHERE ep.exam_id = ? ORDER BY c.name ASC, u.full_name ASC'
            );
            $stPart->execute([$examId]);
            $stAvail = $pdo->prepare(
                'SELECT s.id AS student_id, s.nis, u.full_name, c.name AS class_name, s.class_id
                 FROM students s JOIN users u ON u.id = s.user_id JOIN classes c ON c.id = s.class_id
                 WHERE u.status = "active" AND s.id NOT IN (SELECT student_id FROM exam_participants WHERE exam_id = ?)
                 ORDER BY c.name ASC, u.full_name ASC'
            );
            $stAvail->execute([$examId]);
            Security::jsonResponse(['participants' => $stPart->fetchAll(), 'availableStudents' => $stAvail->fetchAll()]);

        case 'exam_participants_add':
            $examId = (int)($body['exam_id'] ?? 0);
            assertExamOwnership($pdo, $user, $examId);
            $ids = array_filter(array_map('intval', $body['student_ids'] ?? []), static fn($v) => $v > 0);
            if (!empty($body['class_id'])) {
                $st = $pdo->prepare('SELECT id FROM students WHERE class_id = ?');
                $st->execute([(int)$body['class_id']]);
                $ids = array_map(static fn($r) => (int)$r['id'], $st->fetchAll());
            }
            $ins = $pdo->prepare('INSERT IGNORE INTO exam_participants (exam_id, student_id) VALUES (?, ?)');
            foreach ($ids as $sid) {
                $ins->execute([$examId, $sid]);
            }
            Security::jsonResponse(['message' => count($ids) . ' peserta ditambahkan ke ujian.']);

        case 'exam_participants_remove':
            $examId = (int)($body['exam_id'] ?? 0);
            $studentId = (int)($body['student_id'] ?? 0);
            assertExamOwnership($pdo, $user, $examId);
            $chk = $pdo->prepare('SELECT id FROM exam_attempts WHERE exam_id = ? AND student_id = ? LIMIT 1');
            $chk->execute([$examId, $studentId]);
            if ($chk->fetch()) {
                Security::jsonResponse(['error' => 'Peserta tidak dapat dihapus karena sudah memulai percobaan ujian.'], 400);
            }
            $pdo->prepare('DELETE FROM exam_participants WHERE exam_id = ? AND student_id = ?')->execute([$examId, $studentId]);
            Security::jsonResponse(['message' => 'Peserta dihapus dari ujian.']);

        // ==================== HASIL UJIAN, PENILAIAN ESAI & LAPORAN ====================
        case 'results_list':
            $examId = (int)($_GET['exam_id'] ?? 0);
            $classId = (int)($_GET['class_id'] ?? 0);
            $deptId = (int)($_GET['department_id'] ?? 0);
            $subjectId = (int)($_GET['subject_id'] ?? 0);

            $sql = 'SELECT er.*, e.title AS exam_title, e.passing_score, e.results_published,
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
                    WHERE 1=1';
            $params = [];
            if ($user['role'] !== 'SUPER_ADMIN') {
                $sql .= ' AND e.teacher_id = ?';
                $params[] = (int)($user['teacher_id'] ?? -1);
            }
            if ($examId > 0) { $sql .= ' AND er.exam_id = ?'; $params[] = $examId; }
            if ($classId > 0) { $sql .= ' AND s.class_id = ?'; $params[] = $classId; }
            if ($deptId > 0) { $sql .= ' AND s.department_id = ?'; $params[] = $deptId; }
            if ($subjectId > 0) { $sql .= ' AND e.subject_id = ?'; $params[] = $subjectId; }
            $sql .= ' ORDER BY er.updated_at DESC';

            $stmt = $pdo->prepare($sql);
            $stmt->execute($params);
            Security::jsonResponse(['results' => $stmt->fetchAll()]);

        case 'attempt_answers_get':
            $attemptId = (int)($_GET['attempt_id'] ?? 0);
            $attSt = $pdo->prepare('SELECT exam_id FROM exam_attempts WHERE id = ?');
            $attSt->execute([$attemptId]);
            $att = $attSt->fetch();
            if (!$att) {
                Security::jsonResponse(['error' => 'Percobaan ujian tidak ditemukan.'], 404);
            }
            assertExamOwnership($pdo, $user, (int)$att['exam_id']);

            $ansSt = $pdo->prepare(
                'SELECT aq.display_order, q.id AS question_id, q.question_type, q.question_text, q.table_json, q.weight,
                        sa.selected_option_ids_json, sa.essay_text, sa.table_answers_json, sa.is_correct, sa.score_awarded, sa.grading_note, sa.saved_at
                 FROM attempt_questions aq
                 JOIN questions q ON q.id = aq.question_id
                 LEFT JOIN student_answers sa ON sa.attempt_id = aq.attempt_id AND sa.question_id = aq.question_id
                 WHERE aq.attempt_id = ?
                 ORDER BY aq.display_order ASC'
            );
            $ansSt->execute([$attemptId]);
            $evSt = $pdo->prepare('SELECT * FROM security_events WHERE attempt_id = ? ORDER BY id DESC');
            $evSt->execute([$attemptId]);
            Security::jsonResponse(['answers' => $ansSt->fetchAll(), 'events' => $evSt->fetchAll()]);

        case 'attempt_grade':
            $attemptId = (int)($body['attempt_id'] ?? 0);
            $grades = $body['grades'] ?? [];
            $attSt = $pdo->prepare('SELECT exam_id FROM exam_attempts WHERE id = ?');
            $attSt->execute([$attemptId]);
            $att = $attSt->fetch();
            if (!$att) {
                Security::jsonResponse(['error' => 'Percobaan ujian tidak ditemukan.'], 404);
            }
            assertExamOwnership($pdo, $user, (int)$att['exam_id']);
            if (!is_array($grades)) {
                Security::jsonResponse(['error' => 'Format penilaian tidak valid.'], 400);
            }

            $pdo->beginTransaction();
            $upsert = $pdo->prepare(
                'INSERT INTO student_answers (attempt_id, question_id, score_awarded, graded_by_teacher_id, grading_note)
                 VALUES (?, ?, ?, ?, ?)
                 ON DUPLICATE KEY UPDATE
                   score_awarded = VALUES(score_awarded),
                   graded_by_teacher_id = VALUES(graded_by_teacher_id),
                   grading_note = VALUES(grading_note)'
            );
            foreach ($grades as $g) {
                $upsert->execute([
                    $attemptId,
                    (int)$g['question_id'],
                    max(0.0, (float)($g['score_awarded'] ?? 0)),
                    $user['teacher_id'] ?: null,
                    !empty($g['grading_note']) ? trim((string)$g['grading_note']) : null,
                ]);
            }
            $recalc = ExamEngineService::recalculateAttemptResult($pdo, $attemptId);
            AuditLogger::log($pdo, (int)$user['id'], $user['username'], $user['role'], 'GRADE_ESSAY', 'exam_attempt', $attemptId, 'Nilai akhir: ' . $recalc['final_score']);
            $pdo->commit();
            Security::jsonResponse(['message' => 'Nilai esai disimpan dan dihitung ulang.', 'result' => $recalc]);

        case 'publish_results':
            $examId = (int)($body['exam_id'] ?? 0);
            assertExamOwnership($pdo, $user, $examId);
            $pub = !empty($body['publish']) ? 1 : 0;
            $pdo->prepare('UPDATE exams SET results_published = ? WHERE id = ?')->execute([$pub, $examId]);
            $pdo->prepare('UPDATE exam_results SET is_published = ? WHERE exam_id = ?')->execute([$pub, $examId]);
            AuditLogger::log($pdo, (int)$user['id'], $user['username'], $user['role'], $pub ? 'PUBLISH_RESULTS' : 'UNPUBLISH_RESULTS', 'exam', $examId);
            Security::jsonResponse(['message' => $pub ? 'Hasil ujian dipublikasikan ke siswa.' : 'Publikasi hasil ditarik.']);

        case 'report_export':
            $examId = (int)($_GET['exam_id'] ?? 0);
            $classId = (int)($_GET['class_id'] ?? 0);
            $sql = 'SELECT s.nis, u.full_name AS student_name, c.name AS class_name, d.code AS dept_code,
                           e.title AS exam_title, sub.name AS subject_name,
                           er.correct_count, er.wrong_count, er.unanswered_count,
                           er.objective_score, er.essay_score, er.final_score, e.passing_score, er.grading_status
                    FROM exam_results er
                    JOIN exams e ON e.id = er.exam_id
                    JOIN subjects sub ON sub.id = e.subject_id
                    JOIN students s ON s.id = er.student_id
                    JOIN users u ON u.id = s.user_id
                    JOIN classes c ON c.id = s.class_id
                    JOIN departments d ON d.id = s.department_id
                    WHERE 1=1';
            $params = [];
            if ($user['role'] !== 'SUPER_ADMIN') {
                $sql .= ' AND e.teacher_id = ?';
                $params[] = (int)($user['teacher_id'] ?? -1);
            }
            if ($examId > 0) { $sql .= ' AND er.exam_id = ?'; $params[] = $examId; }
            if ($classId > 0) { $sql .= ' AND s.class_id = ?'; $params[] = $classId; }
            $sql .= ' ORDER BY c.name ASC, u.full_name ASC';
            $st = $pdo->prepare($sql);
            $st->execute($params);
            $rows = $st->fetchAll();

            header('Content-Type: text/csv; charset=utf-8');
            header('Content-Disposition: attachment; filename="laporan-nilai-smart-exam.csv"');
            echo "\xEF\xBB\xBF";
            $out = fopen('php://output', 'w');
            fputcsv($out, ['NIS', 'Nama Siswa', 'Kelas', 'Jurusan', 'Judul Ujian', 'Mata Pelajaran', 'Benar', 'Salah', 'Kosong', 'Skor Objektif', 'Skor Esai', 'Nilai Akhir', 'KKM', 'Keterangan']);
            foreach ($rows as $r) {
                $ket = ((float)$r['final_score'] >= (float)$r['passing_score']) ? 'TUNTAS' : 'BELUM TUNTAS';
                fputcsv($out, [
                    $r['nis'], $r['student_name'], $r['class_name'], $r['dept_code'],
                    $r['exam_title'], $r['subject_name'], $r['correct_count'], $r['wrong_count'], $r['unanswered_count'],
                    $r['objective_score'], $r['essay_score'], $r['final_score'], $r['passing_score'], $ket,
                ]);
            }
            fclose($out);
            exit;

        case 'profile_get':
            Security::jsonResponse(['user' => $user]);

        case 'profile_update':
            $fullName = trim((string)($body['full_name'] ?? ''));
            $email = trim((string)($body['email'] ?? ''));
            $currPass = (string)($body['current_password'] ?? '');
            $newPass = (string)($body['new_password'] ?? '');
            if ($fullName === '') {
                Security::jsonResponse(['error' => 'Nama lengkap wajib diisi.'], 400);
            }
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
                $pdo->prepare('UPDATE users SET full_name = ?, email = ?, password_hash = ? WHERE id = ?')
                    ->execute([$fullName, $email !== '' ? $email : null, Security::hashPassword($newPass), $user['id']]);
            } else {
                $pdo->prepare('UPDATE users SET full_name = ?, email = ? WHERE id = ?')
                    ->execute([$fullName, $email !== '' ? $email : null, $user['id']]);
            }
            Security::jsonResponse(['message' => 'Profil berhasil diperbarui.']);

        default:
            Security::jsonResponse(['error' => 'Aksi tidak ditemukan.'], 404);
    }
} catch (Throwable $e) {
    if ($pdo instanceof PDO && $pdo->inTransaction()) {
        $pdo->rollBack();
    }
    Security::logError('api/teacher:' . $action, $e);
    if ($e instanceof PDOException) {
        if ((string)$e->getCode() === '23000') {
            Security::jsonResponse(['error' => 'Data duplikat atau sedang digunakan oleh ujian lain.'], 409);
        }
        Security::jsonResponse(['error' => 'Gagal memproses query database.'], 500);
    }
    Security::jsonResponse(['error' => $e->getMessage()], 400);
}
