<?php
declare(strict_types=1);

require_once __DIR__ . '/../app/core/Security.php';
Security::initApiErrorHandling();
require_once __DIR__ . '/../app/core/Database.php';
require_once __DIR__ . '/../app/core/AuthMiddleware.php';
require_once __DIR__ . '/../app/core/AuditLogger.php';
require_once __DIR__ . '/../app/services/BackupService.php';

$action = (string)($_GET['action'] ?? 'list');

try {
    $pdo = Database::conn();
    $user = AuthMiddleware::requireApiAuth($pdo, ['SUPER_ADMIN']);
    if ($action === 'list') {
        $rows = $pdo->query(
            'SELECT b.*, u.full_name AS creator_name
             FROM backups_metadata b LEFT JOIN users u ON u.id = b.created_by
             ORDER BY b.id DESC'
        )->fetchAll();
        $migRow = $pdo->query("SELECT setting_value FROM system_settings WHERE setting_key='migration_version'")->fetch();
        Security::jsonResponse([
            'backups' => $rows,
            'migrationVersion' => $migRow['setting_value'] ?? '002_production_sync',
        ]);
    }
    if ($action === 'create') {
        $res = BackupService::createBackup($pdo, (int)$user['id'], $user['username']);
        Security::jsonResponse(['message' => 'Backup database SQL berhasil dibuat.', 'backup' => $res], 201);
    }
    if ($action === 'download') {
        $id = (int)($_GET['id'] ?? 0);
        $stmt = $pdo->prepare('SELECT filename FROM backups_metadata WHERE id = ?');
        $stmt->execute([$id]);
        $row = $stmt->fetch();
        if (!$row) {
            Security::jsonResponse(['error' => 'Backup tidak ditemukan.'], 404);
        }
        $file = realpath(BackupService::backupDir() . DIRECTORY_SEPARATOR . basename($row['filename']));
        if (!$file || !str_starts_with($file, BackupService::backupDir() . DIRECTORY_SEPARATOR) || !file_exists($file)) {
            Security::jsonResponse(['error' => 'File fisik backup hilang.'], 404);
        }
        header('Content-Type: application/sql; charset=utf-8');
        header('Content-Disposition: attachment; filename="' . basename($file) . '"');
        header('Content-Length: ' . filesize($file));
        readfile($file);
        exit;
    }
    if ($action === 'restore') {
        $body = Security::jsonInput();
        BackupService::restoreBackup($pdo, (int)($body['id'] ?? 0), (int)$user['id'], $user['username']);
        Security::jsonResponse(['message' => 'Database berhasil dipulihkan dari arsip backup.']);
    }
    if ($action === 'upload_restore') {
        if (empty($_FILES['sql_file']) || $_FILES['sql_file']['error'] !== UPLOAD_ERR_OK) {
            Security::jsonResponse(['error' => 'Pilih file backup .sql yang valid terlebih dahulu.'], 400);
        }
        $name = (string)$_FILES['sql_file']['name'];
        if (!str_ends_with(strtolower($name), '.sql')) {
            Security::jsonResponse(['error' => 'Format file harus .sql.'], 400);
        }
        if ((int)$_FILES['sql_file']['size'] > 10485760) {
            Security::jsonResponse(['error' => 'Ukuran file backup maksimal 10 MB.'], 400);
        }
        $content = file_get_contents((string)$_FILES['sql_file']['tmp_name']);
        if ($content === false) {
            Security::jsonResponse(['error' => 'Gagal membaca file SQL yang diunggah.'], 400);
        }
        BackupService::restoreFromSql($pdo, $content, basename($name), (int)$user['id'], $user['username']);
        Security::jsonResponse(['message' => 'File backup tervalidasi dan database berhasil dipulihkan.']);
    }
    if ($action === 'migrate_sync') {
        $pdo->prepare("DELETE FROM system_settings WHERE setting_key = 'migration_version'")->execute();
        Migrator::ensureSynced($pdo);
        AuditLogger::log($pdo, (int)$user['id'], $user['username'], $user['role'], 'RUN_MIGRATION', 'database', null, 'Sinkronisasi non-destruktif 001_production_sync');
        Security::jsonResponse(['message' => 'Sinkronisasi migrasi non-destruktif berhasil dijalankan tanpa mengubah data yang ada.']);
    }
    Security::jsonResponse(['error' => 'Aksi tidak valid.'], 404);
} catch (Throwable $e) {
    Security::logError('api/backup:' . $action, $e);
    if ($e instanceof PDOException) {
        Security::jsonResponse(['error' => 'Gagal memproses operasi database backup.'], 500);
    }
    Security::jsonResponse(['error' => $e->getMessage()], 400);
}
