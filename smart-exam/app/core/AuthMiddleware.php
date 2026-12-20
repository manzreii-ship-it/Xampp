<?php
declare(strict_types=1);

class AuthMiddleware
{
    public static function currentUser(PDO $pdo): ?array
    {
        Security::startSession();
        if (empty($_SESSION['user_id']) || empty($_SESSION['session_token'])) {
            return null;
        }

        $stmt = $pdo->prepare(
            'SELECT u.id, u.username, u.email, u.full_name, u.status, r.code AS role,
                    t.id AS teacher_id, s.id AS student_id, us.is_active, us.expires_at
             FROM user_sessions us
             JOIN users u ON u.id = us.user_id
             JOIN roles r ON r.id = u.role_id
             LEFT JOIN teachers t ON t.user_id = u.id
             LEFT JOIN students s ON s.user_id = u.id
             WHERE us.session_id = ? AND us.user_id = ?'
        );
        $stmt->execute([$_SESSION['session_token'], $_SESSION['user_id']]);
        $row = $stmt->fetch();

        if (!$row || (int)$row['is_active'] !== 1 || strtotime($row['expires_at']) < time() || $row['status'] !== 'active') {
            return null;
        }

        // Auto-create linked teachers row if a GURU_PENGAWAS account lacks one
        if ($row['role'] === 'GURU_PENGAWAS' && empty($row['teacher_id'])) {
            try {
                $pdo->prepare('INSERT IGNORE INTO teachers (user_id, nip) VALUES (?, ?)')->execute([(int)$row['id'], null]);
                $tStmt = $pdo->prepare('SELECT id FROM teachers WHERE user_id = ? LIMIT 1');
                $tStmt->execute([(int)$row['id']]);
                $tId = $tStmt->fetchColumn();
                if ($tId) {
                    $row['teacher_id'] = (int)$tId;
                }
            } catch (Throwable) {
                // Non-fatal guard
            }
        }

        // Ensure CSRF token exists in session before releasing lock
        Security::csrfToken();

        $pdo->prepare('UPDATE user_sessions SET last_activity_at = NOW() WHERE session_id = ?')->execute([$_SESSION['session_token']]);
        return $row;
    }

    public static function requireApiAuth(PDO $pdo, array $allowedRoles = []): array
    {
        Security::initApiErrorHandling();
        $user = self::currentUser($pdo);
        if (!$user) {
            Security::releaseSessionLock();
            Security::jsonResponse(['error' => 'Sesi tidak valid atau telah berakhir. Silakan login kembali.'], 401);
        }
        if (!empty($allowedRoles) && !in_array($user['role'], $allowedRoles, true)) {
            Security::releaseSessionLock();
            Security::jsonResponse(['error' => 'Anda tidak memiliki hak akses untuk endpoint ini.'], 403);
        }
        if (in_array($_SERVER['REQUEST_METHOD'] ?? 'GET', ['POST', 'PUT', 'PATCH', 'DELETE'], true)) {
            $token = $_SERVER['HTTP_X_CSRF_TOKEN'] ?? ($_POST['csrf_token'] ?? '');
            if (!Security::verifyCsrf($token)) {
                Security::releaseSessionLock();
                Security::jsonResponse(['error' => 'Token CSRF tidak valid. Muat ulang halaman.'], 403);
            }
        }
        // Release PHP session file lock immediately so parallel Promise.all() API requests do not deadlock/stall
        Security::releaseSessionLock();
        return $user;
    }

    public static function requirePageRole(PDO $pdo, array $allowedRoles): array
    {
        if (!headers_sent()) {
            header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');
            header('Pragma: no-cache');
            header('Expires: Thu, 01 Jan 1970 00:00:00 GMT');
        }
        $user = self::currentUser($pdo);
        if (!$user) {
            Security::releaseSessionLock();
            header('Location: ' . Security::url('/login.php'));
            exit;
        }
        if (!in_array($user['role'], $allowedRoles, true)) {
            Security::releaseSessionLock();
            http_response_code(403);
            echo '<!doctype html><html lang="id"><head><meta charset="utf-8"><title>403 Akses Ditolak</title></head><body style="font-family:sans-serif;padding:40px;text-align:center;"><h2>403 - Akses Ditolak</h2><p>Anda tidak memiliki izin mengakses halaman ini.</p><a href="' . Security::e(Security::url('/index.php')) . '">Kembali ke Beranda</a></body></html>';
            exit;
        }
        Security::releaseSessionLock();
        return $user;
    }
}
