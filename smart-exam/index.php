<?php
declare(strict_types=1);

require_once __DIR__ . '/app/core/Database.php';
require_once __DIR__ . '/app/core/Security.php';
require_once __DIR__ . '/app/core/AuthMiddleware.php';

if (!Database::isConfigured() || !file_exists(__DIR__ . '/storage/install.lock')) {
    header('Location: ' . Security::url('/installer/index.php'));
    exit;
}

$pdo = Database::conn();
$user = AuthMiddleware::currentUser($pdo);
if (!$user) {
    header('Location: ' . Security::url('/login.php'));
    exit;
}

switch ($user['role']) {
    case 'SUPER_ADMIN':
        header('Location: ' . Security::url('/modules/super-admin/index.php'));
        break;
    case 'GURU_PENGAWAS':
        header('Location: ' . Security::url('/modules/guru-pengawas/index.php'));
        break;
    default:
        header('Location: ' . Security::url('/modules/siswa/index.php'));
}
exit;
