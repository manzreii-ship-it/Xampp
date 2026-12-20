<?php
declare(strict_types=1);

require_once __DIR__ . '/../core/Migrator.php';

class BackupService
{
    public static function backupDir(): string
    {
        $dir = __DIR__ . '/../../storage/backups';
        if (!is_dir($dir)) {
            mkdir($dir, 0750, true);
        }
        return realpath($dir) ?: $dir;
    }

    public static function createBackup(PDO $pdo, int $userId, string $username): array
    {
        $filename = 'smart_exam_backup_' . date('Ymd_His') . '.sql';
        $target = self::backupDir() . DIRECTORY_SEPARATOR . $filename;

        $sql  = "-- SMART EXAM SMK PATRIOT 1 BEKASI Backup\n";
        $sql .= "-- Generated: " . date('c') . "\n";
        $sql .= "SET FOREIGN_KEY_CHECKS=0;\n\n";

        $tables = $pdo->query('SHOW TABLES')->fetchAll(PDO::FETCH_COLUMN);
        foreach ($tables as $table) {
            $safeTable = str_replace('`', '``', (string)$table);
            $createRow = $pdo->query("SHOW CREATE TABLE `{$safeTable}`")->fetch(PDO::FETCH_NUM);
            $sql .= "DROP TABLE IF EXISTS `{$safeTable}`;\n";
            $sql .= $createRow[1] . ";\n\n";

            $rows = $pdo->query("SELECT * FROM `{$safeTable}`")->fetchAll(PDO::FETCH_ASSOC);
            if (!empty($rows)) {
                $cols = array_keys($rows[0]);
                $colList = implode('`, `', array_map(static fn($c) => str_replace('`', '``', (string)$c), $cols));
                foreach ($rows as $r) {
                    $vals = array_map(static function ($v) use ($pdo) {
                        return $v === null ? 'NULL' : $pdo->quote((string)$v);
                    }, array_values($r));
                    $sql .= "INSERT INTO `{$safeTable}` (`{$colList}`) VALUES (" . implode(', ', $vals) . ");\n";
                }
                $sql .= "\n";
            }
        }
        $sql .= "SET FOREIGN_KEY_CHECKS=1;\n";

        file_put_contents($target, $sql);
        $size = filesize($target) ?: 0;

        $pdo->prepare('INSERT INTO backups_metadata (filename, file_size, status, created_by) VALUES (?, ?, "completed", ?)')
            ->execute([$filename, $size, $userId]);

        AuditLogger::log($pdo, $userId, $username, 'SUPER_ADMIN', 'CREATE_BACKUP', 'backup', $filename, "Size: {$size} bytes");
        return ['filename' => $filename, 'file_size' => $size];
    }

    public static function validateSqlContent(string $content): array
    {
        $trimmed = trim($content);
        if ($trimmed === '') {
            throw new RuntimeException('File SQL kosong.');
        }
        if (str_contains($trimmed, "\0")) {
            throw new RuntimeException('File bukan teks SQL yang valid.');
        }
        $statements = Migrator::splitStatements($trimmed);
        $hasValidStmt = false;
        foreach ($statements as $st) {
            if (preg_match('/^(CREATE|INSERT|DROP\s+TABLE|SET|UPDATE|ALTER)\b/i', ltrim($st))) {
                $hasValidStmt = true;
                break;
            }
        }
        if (!$hasValidStmt) {
            throw new RuntimeException('File backup SQL tidak mengandung perintah tabel/data SMART EXAM yang valid.');
        }
        return $statements;
    }

    public static function restoreFromSql(PDO $pdo, string $content, string $sourceLabel, int $userId, string $username): void
    {
        $statements = self::validateSqlContent($content);
        self::createBackup($pdo, $userId, $username);

        $pdo->exec('SET FOREIGN_KEY_CHECKS=0');
        try {
            foreach ($statements as $sql) {
                if ($sql !== '') {
                    $pdo->exec($sql);
                }
            }
            $pdo->exec('SET FOREIGN_KEY_CHECKS=1');
        } catch (Throwable $e) {
            $pdo->exec('SET FOREIGN_KEY_CHECKS=1');
            throw $e;
        }
        AuditLogger::log($pdo, $userId, $username, 'SUPER_ADMIN', 'RESTORE_BACKUP', 'backup', $sourceLabel, 'Restored from ' . $sourceLabel);
    }

    public static function restoreBackup(PDO $pdo, int $backupId, int $userId, string $username): void
    {
        $stmt = $pdo->prepare('SELECT filename FROM backups_metadata WHERE id = ?');
        $stmt->execute([$backupId]);
        $row = $stmt->fetch();
        if (!$row) {
            throw new RuntimeException('Data backup tidak ditemukan.');
        }

        $safeFile = basename($row['filename']);
        $fullPath = realpath(self::backupDir() . DIRECTORY_SEPARATOR . $safeFile);
        if (!$fullPath || !str_starts_with($fullPath, self::backupDir() . DIRECTORY_SEPARATOR) || !file_exists($fullPath)) {
            throw new RuntimeException('File backup tidak ditemukan di server.');
        }

        $content = file_get_contents($fullPath);
        if ($content === false) {
            throw new RuntimeException('Gagal membaca file backup.');
        }

        self::restoreFromSql($pdo, $content, $safeFile, $userId, $username);
        $pdo->prepare('UPDATE backups_metadata SET status = "restored" WHERE id = ?')->execute([$backupId]);
    }
}
