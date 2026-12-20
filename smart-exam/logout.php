<?php
declare(strict_types=1);

require_once __DIR__ . '/app/core/Database.php';
require_once __DIR__ . '/app/core/Security.php';
require_once __DIR__ . '/app/core/AuthMiddleware.php';
require_once __DIR__ . '/app/core/AuditLogger.php';

if (Database::isConfigured()) {
    try {
        $pdo = Database::conn(false);
        $user = AuthMiddleware::currentUser($pdo);
        if ($user) {
            $pdo->prepare('UPDATE user_sessions SET is_active = 0 WHERE session_id = ?')->execute([$_SESSION['session_token'] ?? '']);
            AuditLogger::log($pdo, (int)$user['id'], $user['username'], $user['role'], 'LOGOUT', 'session', null, 'Logout pengguna');
        }
    } catch (Throwable $e) {
        Security::logError('logout', $e);
    }
}

Security::startSession();
$_SESSION = [];
if (ini_get('session.use_cookies')) {
    $params = session_get_cookie_params();
    setcookie(session_name(), '', [
        'expires'  => time() - 42000,
        'path'     => $params['path'] ?: '/',
        'domain'   => $params['domain'] ?? '',
        'secure'   => (bool)($params['secure'] ?? false),
        'httponly' => true,
        'samesite' => $params['samesite'] ?? 'Lax',
    ]);
}
session_destroy();

if (!headers_sent()) {
    header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');
    header('Pragma: no-cache');
}
header('Location: ' . Security::url('/login.php?logged_out=1'));
exit;
