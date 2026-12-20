<?php
declare(strict_types=1);

require_once __DIR__ . '/../app/core/Security.php';
Security::initApiErrorHandling();
require_once __DIR__ . '/../app/core/Database.php';
require_once __DIR__ . '/../app/core/AuthMiddleware.php';
require_once __DIR__ . '/../app/core/AuditLogger.php';
require_once __DIR__ . '/../app/services/ExamEngineService.php';

$pdo = null;
try {
    $pdo = Database::conn();
    $user = AuthMiddleware::requireApiAuth($pdo, ['SUPER_ADMIN']);
    $action = (string)($_GET['action'] ?? '');
    $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
    $body = Security::jsonInput();

    switch ($action) {
        case 'dashboard':
            $stats = [
                'students'      => (int)$pdo->query('SELECT COUNT(*) FROM students')->fetchColumn(),
                'teachers'      => (int)$pdo->query('SELECT COUNT(*) FROM teachers')->fetchColumn(),
                'classes'       => (int)$pdo->query('SELECT COUNT(*) FROM classes')->fetchColumn(),
                'departments'   => (int)$pdo->query("SELECT COUNT(*) FROM departments WHERE status='active'")->fetchColumn(),
                'subjects'      => (int)$pdo->query('SELECT COUNT(*) FROM subjects')->fetchColumn(),
                'exams'         => (int)$pdo->query('SELECT COUNT(*) FROM exams')->fetchColumn(),
                'active'        => (int)$pdo->query("SELECT COUNT(*) FROM exams WHERE status='active'")->fetchColumn(),
                'closed'        => (int)$pdo->query("SELECT COUNT(*) FROM exams WHERE status='closed'")->fetchColumn(),
                'upcoming'      => (int)$pdo->query("SELECT COUNT(*) FROM exams WHERE status IN ('draft','published')")->fetchColumn(),
                'activeSessions'=> (int)$pdo->query('SELECT COUNT(*) FROM user_sessions WHERE is_active = 1 AND expires_at > NOW()')->fetchColumn(),
                'pendingEssays' => (int)$pdo->query("SELECT COUNT(*) FROM exam_results WHERE grading_status='pending_essay'")->fetchColumn(),
            ];
            $logs = $pdo->query('SELECT id, username, role_code, action_type, target_entity, details, created_at FROM audit_logs ORDER BY id DESC LIMIT 12')->fetchAll();
            $chart = $pdo->query(
                'SELECT s.name AS subject_name, ROUND(AVG(er.final_score), 1) AS avg_score, COUNT(er.id) AS total_results
                 FROM exam_results er
                 JOIN exams e ON e.id = er.exam_id
                 JOIN subjects s ON s.id = e.subject_id
                 GROUP BY s.id, s.name
                 ORDER BY avg_score DESC
                 LIMIT 8'
            )->fetchAll();
            $dist = $pdo->query(
                'SELECT
                   COALESCE(SUM(CASE WHEN final_score >= 85 THEN 1 ELSE 0 END), 0) AS s_85_100,
                   COALESCE(SUM(CASE WHEN final_score >= 75 AND final_score < 85 THEN 1 ELSE 0 END), 0) AS s_75_84,
                   COALESCE(SUM(CASE WHEN final_score >= 60 AND final_score < 75 THEN 1 ELSE 0 END), 0) AS s_60_74,
                   COALESCE(SUM(CASE WHEN final_score < 60 THEN 1 ELSE 0 END), 0) AS s_lt_60
                 FROM exam_results'
            )->fetch() ?: ['s_85_100' => 0, 's_75_84' => 0, 's_60_74' => 0, 's_lt_60' => 0];
            Security::jsonResponse([
                'stats' => $stats,
                'recentLogs' => $logs ?: [],
                'scoreBySubject' => $chart ?: [],
                'scoreDistribution' => $dist,
                'schoolName' => ExamEngineService::getSetting($pdo, 'school_name', 'SMK PATRIOT 1 BEKASI'),
                'serverTime' => date('c'),
            ]);

        // ==================== GURU / PENGAWAS ====================
        case 'teachers_list':
            $search = trim((string)($_GET['search'] ?? ''));
            $status = trim((string)($_GET['status'] ?? ''));
            $fetchAll = ($_GET['all'] ?? '') === '1';
            $where = ' WHERE 1=1';
            $params = [];
            if ($search !== '') {
                $where .= ' AND (u.full_name LIKE ? OR u.username LIKE ? OR COALESCE(t.nip, "") LIKE ?)';
                $like = '%' . $search . '%';
                $params[] = $like;
                $params[] = $like;
                $params[] = $like;
            }
            if (in_array($status, ['active', 'inactive'], true)) {
                $where .= ' AND u.status = ?';
                $params[] = $status;
            }

            if ($fetchAll) {
                $sql = 'SELECT t.id AS teacher_id, t.nip, t.phone, t.specialization,
                               u.id AS user_id, u.username, u.email, u.full_name, u.status, u.last_login_at, u.created_at
                        FROM teachers t
                        JOIN users u ON u.id = t.user_id' . $where . ' ORDER BY u.full_name ASC';
                $stmt = $pdo->prepare($sql);
                $stmt->execute($params);
                Security::jsonResponse(['teachers' => $stmt->fetchAll()]);
            }

            $cntStmt = $pdo->prepare('SELECT COUNT(*) FROM teachers t JOIN users u ON u.id = t.user_id' . $where);
            $cntStmt->execute($params);
            $total = (int)$cntStmt->fetchColumn();

            $perPage = min(100, max(5, (int)($_GET['per_page'] ?? 10)));
            $totalPages = max(1, (int)ceil($total / $perPage));
            $page = min($totalPages, max(1, (int)($_GET['page'] ?? 1)));
            $offset = ($page - 1) * $perPage;

            $sql = 'SELECT t.id AS teacher_id, t.nip, t.phone, t.specialization,
                           u.id AS user_id, u.username, u.email, u.full_name, u.status, u.last_login_at, u.created_at
                    FROM teachers t
                    JOIN users u ON u.id = t.user_id' . $where . ' ORDER BY u.full_name ASC LIMIT ? OFFSET ?';
            $stmt = $pdo->prepare($sql);
            $idx = 1;
            foreach ($params as $p) {
                $stmt->bindValue($idx++, $p);
            }
            $stmt->bindValue($idx++, $perPage, PDO::PARAM_INT);
            $stmt->bindValue($idx++, $offset, PDO::PARAM_INT);
            $stmt->execute();
            Security::jsonResponse([
                'teachers' => $stmt->fetchAll(),
                'pagination' => [
                    'total' => $total,
                    'page' => $page,
                    'per_page' => $perPage,
                    'total_pages' => $totalPages,
                ],
            ]);

        case 'teacher_detail':
            $tid = (int)($_GET['teacher_id'] ?? 0);
            $st = $pdo->prepare(
                'SELECT t.id AS teacher_id, t.nip, t.phone, t.specialization,
                        u.id AS user_id, u.username, u.email, u.full_name, u.status, u.last_login_at, u.created_at
                 FROM teachers t JOIN users u ON u.id = t.user_id WHERE t.id = ?'
            );
            $st->execute([$tid]);
            $teacher = $st->fetch();
            if (!$teacher) {
                Security::jsonResponse(['error' => 'Guru tidak ditemukan.'], 404);
            }
            $stSub = $pdo->prepare('SELECT s.code, s.name, c.name AS class_name, d.code AS department_code FROM subjects s LEFT JOIN classes c ON c.id=s.class_id LEFT JOIN departments d ON d.id=s.department_id WHERE s.teacher_id = ?');
            $stSub->execute([$tid]);
            $stEx = $pdo->prepare('SELECT id, title, exam_token, status FROM exams WHERE teacher_id = ? ORDER BY id DESC LIMIT 10');
            $stEx->execute([$tid]);
            Security::jsonResponse(['teacher' => $teacher, 'subjects' => $stSub->fetchAll(), 'exams' => $stEx->fetchAll()]);

        case 'teacher_create':
            $fullName = trim((string)($body['full_name'] ?? ''));
            $username = trim((string)($body['username'] ?? ''));
            $password = (string)($body['password'] ?? '');
            $email = trim((string)($body['email'] ?? ''));
            if ($fullName === '' || strlen($username) < 3 || strlen($password) < 6) {
                Security::jsonResponse(['error' => 'Nama lengkap, username (min. 3 karakter), dan password (min. 6 karakter) wajib diisi.'], 400);
            }
            $pdo->beginTransaction();
            $roleId = (int)$pdo->query("SELECT id FROM roles WHERE code='GURU_PENGAWAS'")->fetchColumn();
            $stmtU = $pdo->prepare('INSERT INTO users (role_id, username, email, password_hash, full_name, status) VALUES (?, ?, ?, ?, ?, "active")');
            $stmtU->execute([$roleId, $username, $email !== '' ? $email : null, Security::hashPassword($password), $fullName]);
            $uid = (int)$pdo->lastInsertId();
            $pdo->prepare('INSERT INTO teachers (user_id, nip, phone, specialization) VALUES (?, ?, ?, ?)')->execute([
                $uid,
                trim((string)($body['nip'] ?? '')) ?: null,
                trim((string)($body['phone'] ?? '')) ?: null,
                trim((string)($body['specialization'] ?? '')) ?: null,
            ]);
            $tid = (int)$pdo->lastInsertId();
            AuditLogger::log($pdo, (int)$user['id'], $user['username'], $user['role'], 'CREATE_TEACHER', 'teacher', $tid, 'Tambah guru ' . $fullName);
            $pdo->commit();
            Security::jsonResponse(['message' => 'Guru/Pengawas berhasil ditambahkan.', 'id' => $tid], 201);

        case 'teacher_update':
            $tid = (int)($body['teacher_id'] ?? 0);
            $fullName = trim((string)($body['full_name'] ?? ''));
            $username = trim((string)($body['username'] ?? ''));
            $email = trim((string)($body['email'] ?? ''));
            $status = ($body['status'] ?? 'active') === 'inactive' ? 'inactive' : 'active';
            if ($tid <= 0 || $fullName === '' || strlen($username) < 3) {
                Security::jsonResponse(['error' => 'Data guru tidak valid.'], 400);
            }
            $row = $pdo->prepare('SELECT user_id FROM teachers WHERE id = ?');
            $row->execute([$tid]);
            $t = $row->fetch();
            if (!$t) {
                Security::jsonResponse(['error' => 'Data guru tidak ditemukan.'], 404);
            }
            $pdo->beginTransaction();
            $pdo->prepare('UPDATE users SET full_name = ?, username = ?, email = ?, status = ? WHERE id = ?')
                ->execute([$fullName, $username, $email !== '' ? $email : null, $status, $t['user_id']]);
            $pdo->prepare('UPDATE teachers SET nip = ?, phone = ?, specialization = ? WHERE id = ?')->execute([
                trim((string)($body['nip'] ?? '')) ?: null,
                trim((string)($body['phone'] ?? '')) ?: null,
                trim((string)($body['specialization'] ?? '')) ?: null,
                $tid,
            ]);
            if ($status === 'inactive') {
                $pdo->prepare('UPDATE user_sessions SET is_active = 0 WHERE user_id = ?')->execute([$t['user_id']]);
            }
            AuditLogger::log($pdo, (int)$user['id'], $user['username'], $user['role'], 'UPDATE_TEACHER', 'teacher', $tid, 'Perbarui guru ' . $fullName);
            $pdo->commit();
            Security::jsonResponse(['message' => 'Data guru berhasil diperbarui.']);

        case 'teacher_toggle':
            $uid = (int)($body['user_id'] ?? 0);
            $next = ($body['status'] ?? 'active') === 'inactive' ? 'inactive' : 'active';
            $pdo->prepare('UPDATE users SET status = ? WHERE id = ?')->execute([$next, $uid]);
            if ($next === 'inactive') {
                $pdo->prepare('UPDATE user_sessions SET is_active = 0 WHERE user_id = ?')->execute([$uid]);
            }
            AuditLogger::log($pdo, (int)$user['id'], $user['username'], $user['role'], 'TOGGLE_TEACHER', 'user', $uid, 'Status: ' . $next);
            Security::jsonResponse(['message' => 'Status akun guru diperbarui.']);

        case 'teacher_reset_password':
            $tid = (int)($body['teacher_id'] ?? 0);
            $newPass = (string)($body['new_password'] ?? '');
            if (strlen($newPass) < 6) {
                Security::jsonResponse(['error' => 'Password baru minimal 6 karakter.'], 400);
            }
            $st = $pdo->prepare('SELECT t.user_id, u.username FROM teachers t JOIN users u ON u.id=t.user_id WHERE t.id = ?');
            $st->execute([$tid]);
            $t = $st->fetch();
            if (!$t) {
                Security::jsonResponse(['error' => 'Guru tidak ditemukan.'], 404);
            }
            $pdo->prepare('UPDATE users SET password_hash = ? WHERE id = ?')->execute([Security::hashPassword($newPass), $t['user_id']]);
            AuditLogger::log($pdo, (int)$user['id'], $user['username'], $user['role'], 'RESET_PASSWORD', 'user', $t['user_id'], 'Reset password guru ' . $t['username']);
            Security::jsonResponse(['message' => 'Password guru berhasil direset.']);

        case 'teacher_delete':
            $tid = (int)($body['teacher_id'] ?? 0);
            $st = $pdo->prepare('SELECT t.user_id, u.full_name FROM teachers t JOIN users u ON u.id=t.user_id WHERE t.id = ?');
            $st->execute([$tid]);
            $t = $st->fetch();
            if (!$t) {
                Security::jsonResponse(['error' => 'Guru tidak ditemukan.'], 404);
            }
            try {
                $pdo->prepare('DELETE FROM users WHERE id = ?')->execute([$t['user_id']]);
                AuditLogger::log($pdo, (int)$user['id'], $user['username'], $user['role'], 'DELETE_TEACHER', 'teacher', $tid, 'Hapus guru ' . $t['full_name']);
                Security::jsonResponse(['message' => 'Akun guru berhasil dihapus.']);
            } catch (Throwable) {
                Security::jsonResponse(['error' => 'Guru tidak dapat dihapus karena masih memiliki ujian terkait. Nonaktifkan akun sebagai gantinya.'], 400);
            }

        // ==================== SISWA ====================
        case 'students_list':
            $search = trim((string)($_GET['search'] ?? ''));
            $classId = (int)($_GET['class_id'] ?? 0);
            $deptId = (int)($_GET['department_id'] ?? 0);
            $joins = ' FROM students s
                       JOIN users u ON u.id = s.user_id
                       JOIN classes c ON c.id = s.class_id
                       JOIN departments d ON d.id = s.department_id
                       JOIN academic_years ay ON ay.id = s.academic_year_id';
            $where = ' WHERE 1=1';
            $params = [];
            if ($search !== '') {
                $where .= ' AND (s.nis LIKE ? OR u.full_name LIKE ? OR u.username LIKE ?)';
                $like = '%' . $search . '%';
                $params[] = $like;
                $params[] = $like;
                $params[] = $like;
            }
            if ($classId > 0) {
                $where .= ' AND s.class_id = ?';
                $params[] = $classId;
            }
            if ($deptId > 0) {
                $where .= ' AND s.department_id = ?';
                $params[] = $deptId;
            }

            $cntStmt = $pdo->prepare('SELECT COUNT(*)' . $joins . $where);
            $cntStmt->execute($params);
            $total = (int)$cntStmt->fetchColumn();

            $perPage = min(100, max(5, (int)($_GET['per_page'] ?? 12)));
            $totalPages = max(1, (int)ceil($total / $perPage));
            $page = min($totalPages, max(1, (int)($_GET['page'] ?? 1)));
            $offset = ($page - 1) * $perPage;

            $sql = 'SELECT s.id AS student_id, s.nis, s.gender, s.class_id, s.department_id, s.academic_year_id,
                           c.name AS class_name, d.code AS department_code, d.name AS department_name, ay.name AS academic_year_name,
                           u.id AS user_id, u.username, u.email, u.full_name, u.status, u.last_login_at'
                   . $joins . $where . ' ORDER BY c.name ASC, u.full_name ASC LIMIT ? OFFSET ?';
            $stmt = $pdo->prepare($sql);
            $idx = 1;
            foreach ($params as $p) {
                $stmt->bindValue($idx++, $p);
            }
            $stmt->bindValue($idx++, $perPage, PDO::PARAM_INT);
            $stmt->bindValue($idx++, $offset, PDO::PARAM_INT);
            $stmt->execute();
            Security::jsonResponse([
                'students' => $stmt->fetchAll(),
                'pagination' => [
                    'total' => $total,
                    'page' => $page,
                    'per_page' => $perPage,
                    'total_pages' => $totalPages,
                ],
            ]);

        case 'student_detail':
            $sid = (int)($_GET['student_id'] ?? 0);
            $st = $pdo->prepare(
                'SELECT s.id AS student_id, s.nis, s.gender, u.id AS user_id, u.username, u.email, u.full_name, u.status, u.last_login_at, u.created_at,
                        c.name AS class_name, d.code AS department_code, d.name AS department_name, ay.name AS academic_year_name
                 FROM students s
                 JOIN users u ON u.id = s.user_id
                 JOIN classes c ON c.id = s.class_id
                 JOIN departments d ON d.id = s.department_id
                 JOIN academic_years ay ON ay.id = s.academic_year_id
                 WHERE s.id = ?'
            );
            $st->execute([$sid]);
            $student = $st->fetch();
            if (!$student) {
                Security::jsonResponse(['error' => 'Siswa tidak ditemukan.'], 404);
            }
            $stAtt = $pdo->prepare(
                'SELECT ea.id, ea.status, ea.started_at, ea.submitted_at, ea.warning_count, e.title AS exam_title, er.final_score
                 FROM exam_attempts ea
                 JOIN exams e ON e.id = ea.exam_id
                 LEFT JOIN exam_results er ON er.attempt_id = ea.id
                 WHERE ea.student_id = ? ORDER BY ea.id DESC LIMIT 10'
            );
            $stAtt->execute([$sid]);
            Security::jsonResponse(['student' => $student, 'attempts' => $stAtt->fetchAll()]);

        case 'student_create':
            $nis = trim((string)($body['nis'] ?? ''));
            $fullName = trim((string)($body['full_name'] ?? ''));
            $username = trim((string)($body['username'] ?? ''));
            $password = (string)($body['password'] ?? '');
            $email = trim((string)($body['email'] ?? ''));
            $classId = (int)($body['class_id'] ?? 0);
            $deptId = (int)($body['department_id'] ?? 0);
            $yearId = (int)($body['academic_year_id'] ?? 0);
            if ($nis === '' || $fullName === '' || $username === '' || strlen($password) < 6 || $classId <= 0 || $deptId <= 0 || $yearId <= 0) {
                Security::jsonResponse(['error' => 'Seluruh data wajib siswa (NIS, Nama, Username, Password min. 6, Kelas, Jurusan, Tahun Ajaran) harus diisi.'], 400);
            }
            $pdo->beginTransaction();
            $roleId = (int)$pdo->query("SELECT id FROM roles WHERE code='SISWA'")->fetchColumn();
            $stmtU = $pdo->prepare('INSERT INTO users (role_id, username, email, password_hash, full_name, status) VALUES (?, ?, ?, ?, ?, "active")');
            $stmtU->execute([$roleId, $username, $email !== '' ? $email : null, Security::hashPassword($password), $fullName]);
            $uid = (int)$pdo->lastInsertId();
            $pdo->prepare('INSERT INTO students (user_id, nis, gender, class_id, department_id, academic_year_id) VALUES (?, ?, ?, ?, ?, ?)')->execute([
                $uid, $nis, ($body['gender'] ?? 'L') === 'P' ? 'P' : 'L', $classId, $deptId, $yearId,
            ]);
            $sid = (int)$pdo->lastInsertId();
            AuditLogger::log($pdo, (int)$user['id'], $user['username'], $user['role'], 'CREATE_STUDENT', 'student', $sid, 'Tambah siswa NIS ' . $nis);
            $pdo->commit();
            Security::jsonResponse(['message' => 'Siswa berhasil ditambahkan.', 'id' => $sid], 201);

        case 'student_update':
            $sid = (int)($body['student_id'] ?? 0);
            $nis = trim((string)($body['nis'] ?? ''));
            $fullName = trim((string)($body['full_name'] ?? ''));
            $username = trim((string)($body['username'] ?? ''));
            $email = trim((string)($body['email'] ?? ''));
            $status = ($body['status'] ?? 'active') === 'inactive' ? 'inactive' : 'active';
            $classId = (int)($body['class_id'] ?? 0);
            $deptId = (int)($body['department_id'] ?? 0);
            $yearId = (int)($body['academic_year_id'] ?? 0);
            if ($sid <= 0 || $nis === '' || $fullName === '' || $username === '' || $classId <= 0 || $deptId <= 0 || $yearId <= 0) {
                Security::jsonResponse(['error' => 'Data siswa tidak lengkap.'], 400);
            }
            $row = $pdo->prepare('SELECT user_id FROM students WHERE id = ?');
            $row->execute([$sid]);
            $st = $row->fetch();
            if (!$st) {
                Security::jsonResponse(['error' => 'Siswa tidak ditemukan.'], 404);
            }
            $pdo->beginTransaction();
            $pdo->prepare('UPDATE users SET full_name = ?, username = ?, email = ?, status = ? WHERE id = ?')
                ->execute([$fullName, $username, $email !== '' ? $email : null, $status, $st['user_id']]);
            $pdo->prepare('UPDATE students SET nis = ?, gender = ?, class_id = ?, department_id = ?, academic_year_id = ? WHERE id = ?')
                ->execute([$nis, ($body['gender'] ?? 'L') === 'P' ? 'P' : 'L', $classId, $deptId, $yearId, $sid]);
            if ($status === 'inactive') {
                $pdo->prepare('UPDATE user_sessions SET is_active = 0 WHERE user_id = ?')->execute([$st['user_id']]);
            }
            AuditLogger::log($pdo, (int)$user['id'], $user['username'], $user['role'], 'UPDATE_STUDENT', 'student', $sid, 'Perbarui siswa NIS ' . $nis);
            $pdo->commit();
            Security::jsonResponse(['message' => 'Data siswa berhasil diperbarui.']);

        case 'student_toggle':
            $uid = (int)($body['user_id'] ?? 0);
            $next = ($body['status'] ?? 'active') === 'inactive' ? 'inactive' : 'active';
            $pdo->prepare('UPDATE users SET status = ? WHERE id = ?')->execute([$next, $uid]);
            if ($next === 'inactive') {
                $pdo->prepare('UPDATE user_sessions SET is_active = 0 WHERE user_id = ?')->execute([$uid]);
            }
            AuditLogger::log($pdo, (int)$user['id'], $user['username'], $user['role'], 'TOGGLE_STUDENT', 'user', $uid, 'Status: ' . $next);
            Security::jsonResponse(['message' => 'Status akun siswa diperbarui.']);

        case 'student_reset_password':
            $sid = (int)($body['student_id'] ?? 0);
            $newPass = (string)($body['new_password'] ?? '');
            if (strlen($newPass) < 6) {
                Security::jsonResponse(['error' => 'Password baru minimal 6 karakter.'], 400);
            }
            $st = $pdo->prepare('SELECT user_id, nis FROM students WHERE id = ?');
            $st->execute([$sid]);
            $s = $st->fetch();
            if (!$s) {
                Security::jsonResponse(['error' => 'Siswa tidak ditemukan.'], 404);
            }
            $pdo->prepare('UPDATE users SET password_hash = ? WHERE id = ?')->execute([Security::hashPassword($newPass), $s['user_id']]);
            AuditLogger::log($pdo, (int)$user['id'], $user['username'], $user['role'], 'RESET_PASSWORD', 'student', $sid, 'Reset password siswa NIS ' . $s['nis']);
            Security::jsonResponse(['message' => 'Password siswa berhasil direset.']);

        case 'student_delete':
            $sid = (int)($body['student_id'] ?? 0);
            $st = $pdo->prepare('SELECT s.user_id, s.nis, u.full_name FROM students s JOIN users u ON u.id=s.user_id WHERE s.id = ?');
            $st->execute([$sid]);
            $s = $st->fetch();
            if (!$s) {
                Security::jsonResponse(['error' => 'Siswa tidak ditemukan.'], 404);
            }
            $pdo->prepare('DELETE FROM users WHERE id = ?')->execute([$s['user_id']]);
            AuditLogger::log($pdo, (int)$user['id'], $user['username'], $user['role'], 'DELETE_STUDENT', 'student', $sid, 'Hapus siswa ' . $s['full_name'] . ' (' . $s['nis'] . ')');
            Security::jsonResponse(['message' => 'Siswa berhasil dihapus.']);

        case 'students_import':
            $rows = $body['rows'] ?? [];
            if (!is_array($rows) || empty($rows)) {
                Security::jsonResponse(['error' => 'Data import siswa kosong.'], 400);
            }
            $roleId = (int)$pdo->query("SELECT id FROM roles WHERE code='SISWA'")->fetchColumn();
            $clsLookup = $pdo->prepare('SELECT id FROM classes WHERE LOWER(name) = LOWER(?) LIMIT 1');
            $deptLookup = $pdo->prepare('SELECT id FROM departments WHERE LOWER(code) = LOWER(?) LIMIT 1');
            $yrLookup = $pdo->prepare('SELECT id FROM academic_years WHERE name = ? LIMIT 1');
            $yrActive = $pdo->query('SELECT id FROM academic_years WHERE is_active = 1 LIMIT 1')->fetch();
            $insUser = $pdo->prepare('INSERT INTO users (role_id, username, password_hash, full_name, status) VALUES (?, ?, ?, ?, "active")');
            $insStud = $pdo->prepare('INSERT INTO students (user_id, nis, gender, class_id, department_id, academic_year_id) VALUES (?, ?, ?, ?, ?, ?)');

            $imported = 0;
            $errors = [];
            foreach ($rows as $idx => $r) {
                $nis = trim((string)($r['nis'] ?? ''));
                $fullName = trim((string)($r['full_name'] ?? ''));
                $uname = trim((string)($r['username'] ?? $nis));
                $pass = trim((string)($r['password'] ?? ''));
                $gender = strtoupper(trim((string)($r['gender'] ?? 'L'))) === 'P' ? 'P' : 'L';
                $clsName = trim((string)($r['class_name'] ?? ''));
                $deptCode = trim((string)($r['department_code'] ?? ''));
                $yrName = trim((string)($r['academic_year'] ?? ''));

                if ($nis === '' || $fullName === '' || $pass === '' || $clsName === '' || $deptCode === '') {
                    $errors[] = 'Baris ' . ($idx + 1) . ': Data wajib (NIS/Nama/Password/Kelas/Jurusan) belum lengkap.';
                    continue;
                }
                $clsLookup->execute([$clsName]);
                $cls = $clsLookup->fetch();
                $deptLookup->execute([$deptCode]);
                $dept = $deptLookup->fetch();
                if ($yrName !== '') {
                    $yrLookup->execute([$yrName]);
                    $yr = $yrLookup->fetch();
                } else {
                    $yr = $yrActive;
                }
                if (!$cls || !$dept || !$yr) {
                    $errors[] = "Baris " . ($idx + 1) . " ({$nis}): Kelas/Jurusan/Tahun Ajaran tidak ditemukan.";
                    continue;
                }

                try {
                    $pdo->beginTransaction();
                    $insUser->execute([$roleId, $uname, Security::hashPassword($pass), $fullName]);
                    $uid = (int)$pdo->lastInsertId();
                    $insStud->execute([$uid, $nis, $gender, (int)$cls['id'], (int)$dept['id'], (int)$yr['id']]);
                    $pdo->commit();
                    $imported++;
                } catch (Throwable $ex) {
                    if ($pdo->inTransaction()) $pdo->rollBack();
                    $errors[] = "Baris " . ($idx + 1) . " ({$nis}): Gagal menyimpan (duplikat NIS/Username).";
                }
            }
            AuditLogger::log($pdo, (int)$user['id'], $user['username'], $user['role'], 'IMPORT_STUDENTS', 'student', null, "Import {$imported} siswa (" . count($errors) . " gagal)");
            Security::jsonResponse(['message' => "{$imported} siswa berhasil diimpor.", 'imported' => $imported, 'errors' => $errors]);

        case 'students_export':
            $search = trim((string)($_GET['search'] ?? ''));
            $classId = (int)($_GET['class_id'] ?? 0);
            $deptId = (int)($_GET['department_id'] ?? 0);
            $sql = 'SELECT s.nis, u.full_name, u.username, s.gender, c.name AS class_name, d.code AS department_code, ay.name AS academic_year, u.status
                    FROM students s
                    JOIN users u ON u.id = s.user_id
                    JOIN classes c ON c.id = s.class_id
                    JOIN departments d ON d.id = s.department_id
                    JOIN academic_years ay ON ay.id = s.academic_year_id
                    WHERE 1=1';
            $params = [];
            if ($search !== '') {
                $sql .= ' AND (s.nis LIKE ? OR u.full_name LIKE ? OR u.username LIKE ?)';
                $like = '%' . $search . '%';
                $params[] = $like;
                $params[] = $like;
                $params[] = $like;
            }
            if ($classId > 0) {
                $sql .= ' AND s.class_id = ?';
                $params[] = $classId;
            }
            if ($deptId > 0) {
                $sql .= ' AND s.department_id = ?';
                $params[] = $deptId;
            }
            $sql .= ' ORDER BY c.name ASC, u.full_name ASC';
            $stmt = $pdo->prepare($sql);
            $stmt->execute($params);
            $rows = $stmt->fetchAll();

            header('Content-Type: text/csv; charset=utf-8');
            header('Content-Disposition: attachment; filename="daftar-siswa-smk-patriot-1-bekasi.csv"');
            echo "\xEF\xBB\xBF";
            $out = fopen('php://output', 'w');
            fputcsv($out, ['NIS', 'Nama Lengkap', 'Username', 'Gender', 'Kelas', 'Jurusan', 'Tahun Ajaran', 'Status']);
            foreach ($rows as $r) {
                fputcsv($out, [$r['nis'], $r['full_name'], $r['username'], $r['gender'], $r['class_name'], $r['department_code'], $r['academic_year'], $r['status']]);
            }
            fclose($out);
            exit;

        // ==================== JURUSAN ====================
        case 'departments_list':
            $rows = $pdo->query(
                'SELECT d.*,
                        (SELECT COUNT(*) FROM classes c WHERE c.department_id = d.id) AS class_count,
                        (SELECT COUNT(*) FROM students s WHERE s.department_id = d.id) AS student_count
                 FROM departments d ORDER BY d.code ASC'
            )->fetchAll();
            Security::jsonResponse(['departments' => $rows]);

        case 'department_create':
            $code = strtoupper(trim((string)($body['code'] ?? '')));
            $name = trim((string)($body['name'] ?? ''));
            if ($code === '' || $name === '') {
                Security::jsonResponse(['error' => 'Kode dan nama jurusan wajib diisi.'], 400);
            }
            $pdo->prepare('INSERT INTO departments (code, name, description) VALUES (?, ?, ?)')->execute([
                $code, $name, trim((string)($body['description'] ?? '')) ?: null,
            ]);
            AuditLogger::log($pdo, (int)$user['id'], $user['username'], $user['role'], 'CREATE_DEPARTMENT', 'department', $pdo->lastInsertId(), $code . ' - ' . $name);
            Security::jsonResponse(['message' => 'Jurusan berhasil ditambahkan.'], 201);

        case 'department_update':
            $id = (int)($body['id'] ?? 0);
            $code = strtoupper(trim((string)($body['code'] ?? '')));
            $name = trim((string)($body['name'] ?? ''));
            $status = ($body['status'] ?? 'active') === 'inactive' ? 'inactive' : 'active';
            if ($id <= 0 || $code === '' || $name === '') {
                Security::jsonResponse(['error' => 'Data jurusan tidak lengkap.'], 400);
            }
            $pdo->prepare('UPDATE departments SET code = ?, name = ?, description = ?, status = ? WHERE id = ?')->execute([
                $code, $name, trim((string)($body['description'] ?? '')) ?: null, $status, $id,
            ]);
            AuditLogger::log($pdo, (int)$user['id'], $user['username'], $user['role'], 'UPDATE_DEPARTMENT', 'department', $id, $code);
            Security::jsonResponse(['message' => 'Jurusan berhasil diperbarui.']);

        case 'department_delete':
            $id = (int)($body['id'] ?? 0);
            try {
                $pdo->prepare('DELETE FROM departments WHERE id = ?')->execute([$id]);
                AuditLogger::log($pdo, (int)$user['id'], $user['username'], $user['role'], 'DELETE_DEPARTMENT', 'department', $id);
                Security::jsonResponse(['message' => 'Jurusan berhasil dihapus.']);
            } catch (Throwable) {
                Security::jsonResponse(['error' => 'Jurusan masih digunakan oleh kelas atau siswa.'], 400);
            }

        // ==================== KELAS & PENGELOMPOKAN SISWA ====================
        case 'classes_list':
            $rows = $pdo->query(
                'SELECT c.*, d.code AS department_code, d.name AS department_name, ay.name AS academic_year_name,
                        (SELECT COUNT(*) FROM students s WHERE s.class_id = c.id) AS student_count
                 FROM classes c
                 JOIN departments d ON d.id = c.department_id
                 LEFT JOIN academic_years ay ON ay.id = c.academic_year_id
                 ORDER BY c.name ASC'
            )->fetchAll();
            Security::jsonResponse(['classes' => $rows]);

        case 'class_create':
            $name = trim((string)($body['name'] ?? ''));
            $grade = trim((string)($body['grade_level'] ?? 'XII'));
            $deptId = (int)($body['department_id'] ?? 0);
            $yrId = !empty($body['academic_year_id']) ? (int)$body['academic_year_id'] : null;
            if ($name === '' || $deptId <= 0) {
                Security::jsonResponse(['error' => 'Nama kelas, tingkat, dan jurusan wajib diisi.'], 400);
            }
            $pdo->prepare('INSERT INTO classes (name, grade_level, department_id, academic_year_id) VALUES (?, ?, ?, ?)')
                ->execute([$name, $grade, $deptId, $yrId]);
            AuditLogger::log($pdo, (int)$user['id'], $user['username'], $user['role'], 'CREATE_CLASS', 'class', $pdo->lastInsertId(), $name);
            Security::jsonResponse(['message' => 'Kelas berhasil ditambahkan.'], 201);

        case 'class_update':
            $id = (int)($body['id'] ?? 0);
            $name = trim((string)($body['name'] ?? ''));
            $grade = trim((string)($body['grade_level'] ?? 'XII'));
            $deptId = (int)($body['department_id'] ?? 0);
            $yrId = !empty($body['academic_year_id']) ? (int)$body['academic_year_id'] : null;
            if ($id <= 0 || $name === '' || $deptId <= 0) {
                Security::jsonResponse(['error' => 'Data kelas tidak valid.'], 400);
            }
            $pdo->prepare('UPDATE classes SET name = ?, grade_level = ?, department_id = ?, academic_year_id = ? WHERE id = ?')
                ->execute([$name, $grade, $deptId, $yrId, $id]);
            AuditLogger::log($pdo, (int)$user['id'], $user['username'], $user['role'], 'UPDATE_CLASS', 'class', $id, $name);
            Security::jsonResponse(['message' => 'Kelas berhasil diperbarui.']);

        case 'class_delete':
            $id = (int)($body['id'] ?? 0);
            try {
                $pdo->prepare('DELETE FROM classes WHERE id = ?')->execute([$id]);
                AuditLogger::log($pdo, (int)$user['id'], $user['username'], $user['role'], 'DELETE_CLASS', 'class', $id);
                Security::jsonResponse(['message' => 'Kelas berhasil dihapus.']);
            } catch (Throwable) {
                Security::jsonResponse(['error' => 'Kelas masih memiliki siswa terdaftar. Pindahkan siswa terlebih dahulu.'], 400);
            }

        case 'class_students_get':
            $classId = (int)($_GET['class_id'] ?? 0);
            $members = $pdo->prepare(
                'SELECT s.id AS student_id, s.nis, u.full_name, u.status
                 FROM students s JOIN users u ON u.id = s.user_id
                 WHERE s.class_id = ? ORDER BY u.full_name ASC'
            );
            $members->execute([$classId]);
            $others = $pdo->prepare(
                'SELECT s.id AS student_id, s.nis, u.full_name, c.name AS current_class
                 FROM students s JOIN users u ON u.id = s.user_id JOIN classes c ON c.id = s.class_id
                 WHERE s.class_id != ? ORDER BY c.name ASC, u.full_name ASC'
            );
            $others->execute([$classId]);
            Security::jsonResponse(['members' => $members->fetchAll(), 'others' => $others->fetchAll()]);

        case 'class_students_assign':
            $classId = (int)($body['class_id'] ?? 0);
            $studentIds = array_filter(array_map('intval', $body['student_ids'] ?? []), static fn($v) => $v > 0);
            if ($classId <= 0 || empty($studentIds)) {
                Security::jsonResponse(['error' => 'Pilih kelas dan minimal satu siswa.'], 400);
            }
            $clsStmt = $pdo->prepare('SELECT department_id, academic_year_id FROM classes WHERE id = ?');
            $clsStmt->execute([$classId]);
            $cls = $clsStmt->fetch();
            if (!$cls) {
                Security::jsonResponse(['error' => 'Kelas tidak ditemukan.'], 404);
            }
            $upd = $pdo->prepare('UPDATE students SET class_id = ?, department_id = ? WHERE id = ?');
            foreach ($studentIds as $sid) {
                $upd->execute([$classId, $cls['department_id'], $sid]);
            }
            AuditLogger::log($pdo, (int)$user['id'], $user['username'], $user['role'], 'ASSIGN_CLASS_STUDENTS', 'class', $classId, count($studentIds) . ' siswa dikelompokkan');
            Security::jsonResponse(['message' => count($studentIds) . ' siswa berhasil dimasukkan ke kelas.']);

        // ==================== MATA PELAJARAN ====================
        case 'subjects_list':
            $rows = $pdo->query(
                'SELECT s.*, u.full_name AS teacher_name, c.name AS class_name, d.code AS department_code
                 FROM subjects s
                 LEFT JOIN teachers t ON t.id = s.teacher_id
                 LEFT JOIN users u ON u.id = t.user_id
                 LEFT JOIN classes c ON c.id = s.class_id
                 LEFT JOIN departments d ON d.id = s.department_id
                 ORDER BY s.name ASC'
            )->fetchAll();
            Security::jsonResponse(['subjects' => $rows]);

        case 'subject_create':
            $code = strtoupper(trim((string)($body['code'] ?? '')));
            $name = trim((string)($body['name'] ?? ''));
            if ($code === '' || $name === '') {
                Security::jsonResponse(['error' => 'Kode dan nama mata pelajaran wajib diisi.'], 400);
            }
            $pdo->prepare('INSERT INTO subjects (code, name, teacher_id, class_id, department_id, status) VALUES (?, ?, ?, ?, ?, ?)')->execute([
                $code,
                $name,
                !empty($body['teacher_id']) ? (int)$body['teacher_id'] : null,
                !empty($body['class_id']) ? (int)$body['class_id'] : null,
                !empty($body['department_id']) ? (int)$body['department_id'] : null,
                ($body['status'] ?? 'active') === 'inactive' ? 'inactive' : 'active',
            ]);
            AuditLogger::log($pdo, (int)$user['id'], $user['username'], $user['role'], 'CREATE_SUBJECT', 'subject', $pdo->lastInsertId(), $code . ' - ' . $name);
            Security::jsonResponse(['message' => 'Mata pelajaran ditambahkan.'], 201);

        case 'subject_update':
            $id = (int)($body['id'] ?? 0);
            $code = strtoupper(trim((string)($body['code'] ?? '')));
            $name = trim((string)($body['name'] ?? ''));
            if ($id <= 0 || $code === '' || $name === '') {
                Security::jsonResponse(['error' => 'Data mata pelajaran tidak valid.'], 400);
            }
            $pdo->prepare('UPDATE subjects SET code = ?, name = ?, teacher_id = ?, class_id = ?, department_id = ?, status = ? WHERE id = ?')->execute([
                $code,
                $name,
                !empty($body['teacher_id']) ? (int)$body['teacher_id'] : null,
                !empty($body['class_id']) ? (int)$body['class_id'] : null,
                !empty($body['department_id']) ? (int)$body['department_id'] : null,
                ($body['status'] ?? 'active') === 'inactive' ? 'inactive' : 'active',
                $id,
            ]);
            AuditLogger::log($pdo, (int)$user['id'], $user['username'], $user['role'], 'UPDATE_SUBJECT', 'subject', $id, $code);
            Security::jsonResponse(['message' => 'Mata pelajaran diperbarui.']);

        case 'subject_delete':
            $id = (int)($body['id'] ?? 0);
            try {
                $pdo->prepare('DELETE FROM subjects WHERE id = ?')->execute([$id]);
                AuditLogger::log($pdo, (int)$user['id'], $user['username'], $user['role'], 'DELETE_SUBJECT', 'subject', $id);
                Security::jsonResponse(['message' => 'Mata pelajaran dihapus.']);
            } catch (Throwable) {
                Security::jsonResponse(['error' => 'Mata pelajaran masih digunakan dalam ujian atau bank soal.'], 400);
            }

        // ==================== TAHUN AJARAN & SEMESTER ====================
        case 'academic_years_list':
            Security::jsonResponse(['academicYears' => $pdo->query('SELECT * FROM academic_years ORDER BY name DESC')->fetchAll()]);

        case 'academic_year_create':
            $name = trim((string)($body['name'] ?? ''));
            if ($name === '') {
                Security::jsonResponse(['error' => 'Nama tahun ajaran wajib diisi.'], 400);
            }
            $pdo->beginTransaction();
            $isAct = !empty($body['is_active']) ? 1 : 0;
            if ($isAct) $pdo->exec('UPDATE academic_years SET is_active = 0');
            $pdo->prepare('INSERT INTO academic_years (name, is_active) VALUES (?, ?)')->execute([$name, $isAct]);
            $yId = (int)$pdo->lastInsertId();
            $pdo->prepare('INSERT IGNORE INTO semesters (academic_year_id, name, is_active) VALUES (?, "Ganjil", 0)')->execute([$yId]);
            $pdo->prepare('INSERT IGNORE INTO semesters (academic_year_id, name, is_active) VALUES (?, "Genap", 0)')->execute([$yId]);
            $pdo->commit();
            Security::jsonResponse(['message' => 'Tahun ajaran berhasil ditambahkan.'], 201);

        case 'academic_year_activate':
            $id = (int)($body['id'] ?? 0);
            $pdo->beginTransaction();
            $pdo->exec('UPDATE academic_years SET is_active = 0');
            $pdo->prepare('UPDATE academic_years SET is_active = 1 WHERE id = ?')->execute([$id]);
            $pdo->commit();
            Security::jsonResponse(['message' => 'Tahun ajaran aktif diperbarui.']);

        case 'semesters_list':
            $rows = $pdo->query('SELECT sem.*, ay.name AS academic_year_name FROM semesters sem JOIN academic_years ay ON ay.id=sem.academic_year_id ORDER BY ay.name DESC, sem.id ASC')->fetchAll();
            Security::jsonResponse(['semesters' => $rows]);

        case 'semester_create':
            $ayId = (int)($body['academic_year_id'] ?? 0);
            $name = trim((string)($body['name'] ?? ''));
            if ($ayId <= 0 || $name === '') {
                Security::jsonResponse(['error' => 'Tahun ajaran dan nama semester wajib diisi.'], 400);
            }
            $pdo->beginTransaction();
            $isAct = !empty($body['is_active']) ? 1 : 0;
            if ($isAct) $pdo->exec('UPDATE semesters SET is_active = 0');
            $pdo->prepare('INSERT INTO semesters (academic_year_id, name, is_active) VALUES (?, ?, ?)')->execute([$ayId, $name, $isAct]);
            $pdo->commit();
            Security::jsonResponse(['message' => 'Semester berhasil ditambahkan.'], 201);

        case 'semester_activate':
            $id = (int)($body['id'] ?? 0);
            $pdo->beginTransaction();
            $pdo->exec('UPDATE semesters SET is_active = 0');
            $pdo->prepare('UPDATE semesters SET is_active = 1 WHERE id = ?')->execute([$id]);
            $pdo->commit();
            Security::jsonResponse(['message' => 'Semester aktif diperbarui.']);

        // ==================== PENGUMUMAN ====================
        case 'announcements_list':
            Security::jsonResponse(['announcements' => $pdo->query('SELECT * FROM announcements ORDER BY id DESC')->fetchAll()]);

        case 'announcement_create':
            $title = trim((string)($body['title'] ?? ''));
            $content = trim((string)($body['content'] ?? ''));
            $target = in_array($body['target_role'] ?? 'ALL', ['ALL', 'SISWA', 'GURU_PENGAWAS'], true) ? $body['target_role'] : 'ALL';
            if ($title === '' || $content === '') {
                Security::jsonResponse(['error' => 'Judul dan isi pengumuman wajib diisi.'], 400);
            }
            $pdo->prepare('INSERT INTO announcements (title, content, target_role, created_by) VALUES (?, ?, ?, ?)')
                ->execute([$title, $content, $target, $user['id']]);
            Security::jsonResponse(['message' => 'Pengumuman dipublikasikan.'], 201);

        case 'announcement_delete':
            $id = (int)($body['id'] ?? 0);
            $pdo->prepare('DELETE FROM announcements WHERE id = ?')->execute([$id]);
            Security::jsonResponse(['message' => 'Pengumuman dihapus.']);

        // ==================== LOGS & SESI AKTIF ====================
        case 'audit_logs':
            $filter = trim((string)($_GET['action_filter'] ?? ''));
            $where = ' WHERE 1=1';
            $params = [];
            if ($filter !== '') {
                $where .= ' AND action_type LIKE ?';
                $params[] = '%' . $filter . '%';
            }

            $cntStmt = $pdo->prepare('SELECT COUNT(*) FROM audit_logs' . $where);
            $cntStmt->execute($params);
            $total = (int)$cntStmt->fetchColumn();

            $perPage = min(100, max(5, (int)($_GET['per_page'] ?? 15)));
            $totalPages = max(1, (int)ceil($total / $perPage));
            $page = min($totalPages, max(1, (int)($_GET['page'] ?? 1)));
            $offset = ($page - 1) * $perPage;

            $st = $pdo->prepare('SELECT * FROM audit_logs' . $where . ' ORDER BY id DESC LIMIT ? OFFSET ?');
            $idx = 1;
            foreach ($params as $p) {
                $st->bindValue($idx++, $p);
            }
            $st->bindValue($idx++, $perPage, PDO::PARAM_INT);
            $st->bindValue($idx++, $offset, PDO::PARAM_INT);
            $st->execute();
            Security::jsonResponse([
                'logs' => $st->fetchAll(),
                'pagination' => [
                    'total' => $total,
                    'page' => $page,
                    'per_page' => $perPage,
                    'total_pages' => $totalPages,
                ],
            ]);

        case 'security_logs':
            $status = trim((string)($_GET['status'] ?? ''));
            $joins = ' FROM security_events se
                       JOIN users u ON u.id = se.user_id
                       LEFT JOIN exams e ON e.id = se.exam_id';
            $where = ' WHERE 1=1';
            $params = [];
            if ($status !== '') {
                $where .= ' AND se.review_status = ?';
                $params[] = $status;
            }

            $cntStmt = $pdo->prepare('SELECT COUNT(*)' . $joins . $where);
            $cntStmt->execute($params);
            $total = (int)$cntStmt->fetchColumn();

            $perPage = min(100, max(5, (int)($_GET['per_page'] ?? 15)));
            $totalPages = max(1, (int)ceil($total / $perPage));
            $page = min($totalPages, max(1, (int)($_GET['page'] ?? 1)));
            $offset = ($page - 1) * $perPage;

            $st = $pdo->prepare('SELECT se.*, u.username, u.full_name, e.title AS exam_title' . $joins . $where . ' ORDER BY se.id DESC LIMIT ? OFFSET ?');
            $idx = 1;
            foreach ($params as $p) {
                $st->bindValue($idx++, $p);
            }
            $st->bindValue($idx++, $perPage, PDO::PARAM_INT);
            $st->bindValue($idx++, $offset, PDO::PARAM_INT);
            $st->execute();
            Security::jsonResponse([
                'events' => $st->fetchAll(),
                'pagination' => [
                    'total' => $total,
                    'page' => $page,
                    'per_page' => $perPage,
                    'total_pages' => $totalPages,
                ],
                'loginHistory' => $pdo->query('SELECT * FROM login_history ORDER BY id DESC LIMIT 50')->fetchAll(),
            ]);

        case 'sessions_list':
            $rows = $pdo->query(
                'SELECT us.id, us.session_id, us.ip_address, us.user_agent, us.is_active, us.expires_at, us.last_activity_at,
                        u.username, u.full_name, r.code AS role_code
                 FROM user_sessions us
                 JOIN users u ON u.id = us.user_id
                 JOIN roles r ON r.id = u.role_id
                 WHERE us.is_active = 1 AND us.expires_at > NOW()
                 ORDER BY us.last_activity_at DESC LIMIT 100'
            )->fetchAll();
            $currTok = $_SESSION['session_token'] ?? '';
            foreach ($rows as &$r) {
                $r['is_current'] = ($r['session_id'] === $currTok);
                $r['session_preview'] = substr($r['session_id'], 0, 10) . '...';
                unset($r['session_id']);
            }
            Security::jsonResponse(['sessions' => $rows]);

        case 'session_revoke':
            $id = (int)($body['id'] ?? 0);
            $pdo->prepare('UPDATE user_sessions SET is_active = 0 WHERE id = ?')->execute([$id]);
            AuditLogger::log($pdo, (int)$user['id'], $user['username'], $user['role'], 'REVOKE_SESSION', 'user_session', $id, 'Menghentikan sesi aktif');
            Security::jsonResponse(['message' => 'Sesi pengguna dihentikan.']);

        // ==================== PENGATURAN, LOGO & PROFIL ====================
        case 'settings_get':
            Security::jsonResponse(['settings' => ExamEngineService::getAllSettings($pdo)]);

        case 'settings_update':
            $allowed = ['school_name', 'school_address', 'school_npsn', 'warning_threshold_1', 'warning_threshold_2', 'warning_threshold_3', 'polling_interval_sec', 'session_timeout_minutes', 'exam_rules_text'];
            $stmt = $pdo->prepare('INSERT INTO system_settings (setting_key, setting_value) VALUES (?, ?) ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)');
            foreach ($allowed as $k) {
                if (isset($body[$k])) {
                    $stmt->execute([$k, (string)$body[$k]]);
                }
            }
            AuditLogger::log($pdo, (int)$user['id'], $user['username'], $user['role'], 'UPDATE_SETTINGS', 'system_settings', null, 'Pembaruan konfigurasi');
            Security::jsonResponse(['message' => 'Pengaturan sistem disimpan.', 'settings' => ExamEngineService::getAllSettings($pdo)]);

        case 'upload_logo':
            if (empty($_FILES['logo']) || $_FILES['logo']['error'] !== UPLOAD_ERR_OK) {
                Security::jsonResponse(['error' => 'File logo gagal diunggah.'], 400);
            }
            if ((int)$_FILES['logo']['size'] > 2097152) {
                Security::jsonResponse(['error' => 'Ukuran maksimal logo 2 MB.'], 400);
            }
            $ext = Security::detectImageExtension($_FILES['logo']['tmp_name']);
            if ($ext === null) {
                Security::jsonResponse(['error' => 'Format file harus PNG, JPG, atau WEBP.'], 400);
            }
            $uploadDir = __DIR__ . '/../public/uploads';
            if (!is_dir($uploadDir)) {
                mkdir($uploadDir, 0755, true);
            }
            $name = 'school-logo-' . time() . '.' . $ext;
            $dest = $uploadDir . DIRECTORY_SEPARATOR . $name;
            if (!move_uploaded_file($_FILES['logo']['tmp_name'], $dest)) {
                Security::jsonResponse(['error' => 'Gagal menyimpan file logo ke server.'], 500);
            }
            $rel = 'public/uploads/' . $name;
            $pdo->prepare('INSERT INTO system_settings (setting_key, setting_value) VALUES ("logo_url", ?) ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)')->execute([$rel]);
            AuditLogger::log($pdo, (int)$user['id'], $user['username'], $user['role'], 'UPLOAD_LOGO', 'system_settings', null, $rel);
            Security::jsonResponse(['message' => 'Logo resmi berhasil diperbarui.', 'logo_url' => $rel]);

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
                if (strlen($newPass) < 8) {
                    Security::jsonResponse(['error' => 'Password baru minimal 8 karakter.'], 400);
                }
                $uStmt = $pdo->prepare('SELECT password_hash FROM users WHERE id = ?');
                $uStmt->execute([$user['id']]);
                $uRow = $uStmt->fetch();
                if (!$uRow || !Security::verifyPassword($currPass, $uRow['password_hash'])) {
                    Security::jsonResponse(['error' => 'Password saat ini tidak cocok.'], 400);
                }
                $pdo->prepare('UPDATE users SET full_name = ?, email = ?, password_hash = ? WHERE id = ?')
                    ->execute([$fullName, $email !== '' ? $email : null, Security::hashPassword($newPass), $user['id']]);
            } else {
                $pdo->prepare('UPDATE users SET full_name = ?, email = ? WHERE id = ?')
                    ->execute([$fullName, $email !== '' ? $email : null, $user['id']]);
            }
            AuditLogger::log($pdo, (int)$user['id'], $user['username'], $user['role'], 'UPDATE_PROFILE', 'user', $user['id'], 'Memperbarui profil Super Admin');
            Security::jsonResponse(['message' => 'Profil berhasil diperbarui.']);

        default:
            Security::jsonResponse(['error' => 'Aksi tidak dikenal.'], 404);
    }
} catch (Throwable $e) {
    if ($pdo instanceof PDO && $pdo->inTransaction()) {
        $pdo->rollBack();
    }
    $act = isset($action) ? $action : 'init';
    Security::logError('api/admin:' . $act, $e);
    if ($e instanceof PDOException) {
        if ((string)$e->getCode() === '23000') {
            Security::jsonResponse(['error' => 'Data duplikat atau masih terkait dengan data lain. Periksa username, NIS, atau kode unik.'], 409);
        }
        Security::jsonResponse(['error' => 'Gagal memproses query database. Silakan coba lagi.'], 500);
    }
    $status = ($e instanceof InvalidArgumentException || $e instanceof RuntimeException) ? 400 : 500;
    Security::jsonResponse(['error' => $e->getMessage()], $status);
}
