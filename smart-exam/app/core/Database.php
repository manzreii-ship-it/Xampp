<?php
declare(strict_types=1);

require_once __DIR__ . '/Migrator.php';

class Database
{
    private static ?PDO $instance = null;

    public static function isConfigured(): bool
    {
        return file_exists(__DIR__ . '/../config/config.php');
    }

    public static function config(): array
    {
        $path = __DIR__ . '/../config/config.php';
        if (!file_exists($path)) {
            throw new RuntimeException('File konfigurasi database belum ditemukan. Jalankan installer terlebih dahulu.');
        }
        return require $path;
    }

    public static function conn(bool $runSync = true): PDO
    {
        @date_default_timezone_set('Asia/Jakarta');
        if (self::$instance !== null) {
            return self::$instance;
        }
        $cfg = self::config()['db'];
        $dsn = sprintf(
            'mysql:host=%s;port=%s;dbname=%s;charset=%s',
            $cfg['host'],
            $cfg['port'] ?? '3306',
            $cfg['database'],
            $cfg['charset'] ?? 'utf8mb4'
        );
        self::$instance = new PDO($dsn, $cfg['username'], $cfg['password'], [
            PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            PDO::ATTR_EMULATE_PREPARES   => false,
        ]);
        try {
            self::$instance->exec("SET time_zone = '+07:00'");
        } catch (Throwable) {
            // Ignore if shared host disallows session time_zone override
        }
        if ($runSync) {
            Migrator::ensureSynced(self::$instance);
        }
        return self::$instance;
    }
}
