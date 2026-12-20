<?php
declare(strict_types=1);

class Security
{
    public static function basePath(): string
    {
        static $cached = null;
        if ($cached !== null) {
            return $cached;
        }

        // Primary strategy: strip known application script suffix from SCRIPT_NAME (immune to InfinityFree symlinks)
        $script = str_replace('\\', '/', (string)($_SERVER['SCRIPT_NAME'] ?? ''));
        if ($script !== '') {
            $knownSuffixes = [
                '/modules/super-admin/index.php',
                '/modules/super-admin/',
                '/modules/super-admin',
                '/modules/guru-pengawas/index.php',
                '/modules/guru-pengawas/',
                '/modules/guru-pengawas',
                '/modules/siswa/index.php',
                '/modules/siswa/exam.php',
                '/modules/siswa/',
                '/modules/siswa',
                '/api/admin.php',
                '/api/teacher.php',
                '/api/student.php',
                '/api/monitoring.php',
                '/api/backup.php',
                '/installer/index.php',
                '/installer/',
                '/installer',
                '/index.php',
                '/login.php',
                '/logout.php',
            ];
            foreach ($knownSuffixes as $suffix) {
                if (str_ends_with($script, $suffix)) {
                    $prefix = substr($script, 0, -strlen($suffix));
                    $cached = ($prefix === '/' || $prefix === false) ? '' : rtrim($prefix, '/');
                    return $cached;
                }
            }
        }

        // Fallback strategy: compare filesystem paths
        $appRoot = realpath(__DIR__ . '/../..');
        $docRoot = !empty($_SERVER['DOCUMENT_ROOT']) ? realpath((string)$_SERVER['DOCUMENT_ROOT']) : false;
        if ($appRoot && $docRoot) {
            $appNorm = rtrim(str_replace('\\', '/', $appRoot), '/');
            $docNorm = rtrim(str_replace('\\', '/', $docRoot), '/');
            if ($appNorm === $docNorm) {
                $cached = '';
                return $cached;
            }
            if (str_starts_with($appNorm, $docNorm . '/')) {
                $cached = substr($appNorm, strlen($docNorm));
                return $cached;
            }
        }
        $cached = '';
        return $cached;
    }

    public static function url(string $path): string
    {
        $clean = '/' . ltrim($path, '/');
        return self::basePath() . $clean;
    }

    public static function assetUrl(string $path): string
    {
        $cleanRel = ltrim($path, '/');
        $url = self::url($cleanRel);
        $fsPath = realpath(__DIR__ . '/../../' . $cleanRel);
        if ($fsPath && file_exists($fsPath)) {
            $mtime = @filemtime($fsPath);
            if ($mtime !== false) {
                return $url . '?v=' . $mtime;
            }
        }
        return $url;
    }

    public static function logError(string $context, Throwable $e): void
    {
        $line = sprintf(
            "[%s] [%s] %s in %s:%d — %s\n",
            date('Y-m-d H:i:s'),
            $context,
            get_class($e),
            basename($e->getFile()),
            $e->getLine(),
            $e->getMessage()
        );
        @error_log(trim($line));
        $logDir = __DIR__ . '/../../storage/logs';
        if (!is_dir($logDir)) {
            @mkdir($logDir, 0755, true);
        }
        if (is_dir($logDir) && is_writable($logDir)) {
            @file_put_contents($logDir . '/app.log', $line, FILE_APPEND);
        }
    }

    public static function initApiErrorHandling(): void
    {
        static $initialized = false;
        if ($initialized) {
            return;
        }
        $initialized = true;
        @ini_set('display_errors', '0');
        if (ob_get_level() === 0) {
            ob_start();
        }
        set_exception_handler(static function (Throwable $e): void {
            self::logError('uncaught_exception', $e);
            self::jsonResponse(['error' => 'Terjadi kesalahan pada server. Silakan coba lagi.'], 500);
        });
        register_shutdown_function(static function (): void {
            $err = error_get_last();
            if ($err && in_array($err['type'], [E_ERROR, E_PARSE, E_CORE_ERROR, E_COMPILE_ERROR], true)) {
                @error_log('[shutdown_fatal] ' . ($err['message'] ?? '') . ' in ' . basename((string)($err['file'] ?? '')) . ':' . ($err['line'] ?? 0));
                self::jsonResponse(['error' => 'Terjadi kesalahan fatal pada server PHP.'], 500);
            }
        });
    }

    public static function startSession(): void
    {
        if (session_status() === PHP_SESSION_ACTIVE) {
            return;
        }
        $isHttps = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off')
            || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https');

        session_name('SMARTEXAM_SESSID');
        session_set_cookie_params([
            'lifetime' => 0,
            'path'     => '/',
            'secure'   => $isHttps,
            'httponly' => true,
            'samesite' => 'Lax',
        ]);
        session_start();
    }

    public static function releaseSessionLock(): void
    {
        if (session_status() === PHP_SESSION_ACTIVE) {
            session_write_close();
        }
    }

    public static function e(?string $str): string
    {
        return htmlspecialchars((string)$str, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
    }

    public static function csrfToken(): string
    {
        if (!empty($_SESSION['csrf_token'])) {
            return $_SESSION['csrf_token'];
        }
        self::startSession();
        if (empty($_SESSION['csrf_token'])) {
            $_SESSION['csrf_token'] = bin2hex(random_bytes(32));
        }
        return $_SESSION['csrf_token'];
    }

    public static function verifyCsrf(?string $token): bool
    {
        self::startSession();
        if (empty($_SESSION['csrf_token']) || empty($token)) {
            return false;
        }
        return hash_equals($_SESSION['csrf_token'], $token);
    }

    public static function hashPassword(string $password): string
    {
        return password_hash($password, PASSWORD_DEFAULT);
    }

    public static function verifyPassword(string $password, string $hash): bool
    {
        return password_verify($password, $hash);
    }

    public static function clientIp(): string
    {
        if (!empty($_SERVER['HTTP_X_FORWARDED_FOR'])) {
            $parts = explode(',', $_SERVER['HTTP_X_FORWARDED_FOR']);
            return trim($parts[0]);
        }
        return $_SERVER['REMOTE_ADDR'] ?? '127.0.0.1';
    }

    public static function detectImageExtension(string $tmpFile): ?string
    {
        $map = ['image/png' => 'png', 'image/jpeg' => 'jpg', 'image/webp' => 'webp'];
        if (class_exists('finfo')) {
            $finfo = new finfo(FILEINFO_MIME_TYPE);
            $mime = $finfo->file($tmpFile);
            if (is_string($mime) && isset($map[$mime])) {
                return $map[$mime];
            }
        }
        $info = @getimagesize($tmpFile);
        if (is_array($info) && !empty($info['mime']) && isset($map[$info['mime']])) {
            return $map[$info['mime']];
        }
        return null;
    }

    public static function checkRateLimit(PDO $pdo, string $key): ?int
    {
        $stmt = $pdo->prepare('SELECT attempt_count, first_attempt_at, locked_until FROM login_rate_limits WHERE rate_key = ?');
        $stmt->execute([$key]);
        $row = $stmt->fetch();
        if (!$row) {
            return null;
        }
        if (!empty($row['locked_until'])) {
            $lockTs = strtotime($row['locked_until']);
            if ($lockTs > time()) {
                return $lockTs - time();
            }
            $pdo->prepare('DELETE FROM login_rate_limits WHERE rate_key = ?')->execute([$key]);
            return null;
        }
        if (strtotime($row['first_attempt_at']) < time() - 900) {
            $pdo->prepare('DELETE FROM login_rate_limits WHERE rate_key = ?')->execute([$key]);
        }
        return null;
    }

    public static function recordFailedLogin(PDO $pdo, string $key): void
    {
        $stmt = $pdo->prepare('SELECT attempt_count FROM login_rate_limits WHERE rate_key = ?');
        $stmt->execute([$key]);
        $row = $stmt->fetch();
        if (!$row) {
            $pdo->prepare('INSERT INTO login_rate_limits (rate_key, attempt_count, first_attempt_at) VALUES (?, 1, NOW())')->execute([$key]);
            return;
        }
        $next = (int)$row['attempt_count'] + 1;
        $lockedUntil = $next >= 5 ? date('Y-m-d H:i:s', time() + 300) : null;
        $pdo->prepare('UPDATE login_rate_limits SET attempt_count = ?, locked_until = ? WHERE rate_key = ?')->execute([$next, $lockedUntil, $key]);
    }

    public static function clearRateLimit(PDO $pdo, string $key): void
    {
        $pdo->prepare('DELETE FROM login_rate_limits WHERE rate_key = ?')->execute([$key]);
    }

    public static function jsonResponse(array $payload, int $status = 200): void
    {
        while (ob_get_level() > 0) {
            @ob_end_clean();
        }
        if (!headers_sent()) {
            http_response_code($status);
            header('Content-Type: application/json; charset=utf-8');
            header('Cache-Control: no-store');
        }
        echo json_encode($payload, JSON_UNESCAPED_UNICODE);
        exit;
    }

    public static function jsonInput(): array
    {
        $raw = file_get_contents('php://input');
        if (!$raw) {
            return [];
        }
        $decoded = json_decode($raw, true);
        return is_array($decoded) ? $decoded : [];
    }
}
