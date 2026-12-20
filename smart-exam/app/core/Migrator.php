<?php
declare(strict_types=1);

class Migrator
{
    private const CURRENT_VERSION = '004_production_sync';

    public static function ensureSynced(PDO $pdo): void
    {
        static $checked = false;
        if ($checked) {
            return;
        }
        $checked = true;

        try {
            $stmt = $pdo->prepare('SELECT setting_value FROM system_settings WHERE setting_key = ?');
            $stmt->execute(['migration_version']);
            $row = $stmt->fetch();
            if ($row && $row['setting_value'] === self::CURRENT_VERSION) {
                return;
            }
        } catch (Throwable) {
            // system_settings may not exist yet on partial install; continue safely
        }

        $migrationFiles = [
            __DIR__ . '/../../database/migrations/001_production_sync.sql',
            __DIR__ . '/../../database/migrations/002_production_sync.sql',
            __DIR__ . '/../../database/migrations/003_production_sync.sql',
            __DIR__ . '/../../database/migrations/004_production_sync.sql',
        ];
        foreach ($migrationFiles as $migrationFile) {
            if (file_exists($migrationFile)) {
                $sql = file_get_contents($migrationFile);
                if ($sql !== false) {
                    foreach (self::splitStatements($sql) as $statement) {
                        try {
                            $pdo->exec($statement);
                        } catch (Throwable) {
                            // Non-destructive guard: ignore already-applied structures
                        }
                    }
                }
            }
        }

        try {
            $pdo->prepare(
                'INSERT INTO system_settings (setting_key, setting_value) VALUES (?, ?)
                 ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)'
            )->execute(['migration_version', self::CURRENT_VERSION]);
        } catch (Throwable) {
            // ignore if table unavailable
        }
    }

    public static function splitStatements(string $sql): array
    {
        $statements = [];
        $buf = '';
        $inSingle = false;
        $inDouble = false;
        $escaped = false;
        $len = strlen($sql);

        for ($i = 0; $i < $len; $i++) {
            $ch = $sql[$i];
            if ($escaped) {
                $buf .= $ch;
                $escaped = false;
                continue;
            }
            if ($ch === '\\' && ($inSingle || $inDouble)) {
                $buf .= $ch;
                $escaped = true;
                continue;
            }
            if (!$inSingle && !$inDouble && $ch === '-' && ($sql[$i + 1] ?? '') === '-') {
                $nl = strpos($sql, "\n", $i);
                if ($nl === false) {
                    break;
                }
                $i = $nl;
                continue;
            }
            if ($ch === "'" && !$inDouble) {
                if ($inSingle && ($sql[$i + 1] ?? '') === "'") {
                    $buf .= "''";
                    $i++;
                    continue;
                }
                $inSingle = !$inSingle;
                $buf .= $ch;
                continue;
            }
            if ($ch === '"' && !$inSingle) {
                $inDouble = !$inDouble;
                $buf .= $ch;
                continue;
            }
            if ($ch === ';' && !$inSingle && !$inDouble) {
                $trimmed = trim($buf);
                if ($trimmed !== '') {
                    $statements[] = $trimmed;
                }
                $buf = '';
                continue;
            }
            $buf .= $ch;
        }
        $trimmed = trim($buf);
        if ($trimmed !== '') {
            $statements[] = $trimmed;
        }
        return $statements;
    }
}
