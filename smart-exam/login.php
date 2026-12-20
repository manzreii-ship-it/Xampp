<?php
declare(strict_types=1);

require_once __DIR__ . '/app/core/Database.php';
require_once __DIR__ . '/app/core/Security.php';
require_once __DIR__ . '/app/core/AuthMiddleware.php';
require_once __DIR__ . '/app/core/AuditLogger.php';
require_once __DIR__ . '/app/services/ExamEngineService.php';

if (!Database::isConfigured()) {
    header('Location: ' . Security::url('/installer/index.php'));
    exit;
}

$pdo = Database::conn();
if (AuthMiddleware::currentUser($pdo)) {
    header('Location: ' . Security::url('/index.php'));
    exit;
}

$error = '';
if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    if (!Security::verifyCsrf($_POST['csrf_token'] ?? '')) {
        $error = 'Token keamanan tidak valid. Muat ulang halaman.';
    } else {
        $identifier = trim((string)($_POST['identifier'] ?? ''));
        $password   = (string)($_POST['password'] ?? '');
        $ip         = Security::clientIp();
        $rateKey    = $ip . ':' . strtolower($identifier);
        $wait       = Security::checkRateLimit($pdo, $rateKey);

        if ($wait !== null) {
            $error = "Terlalu banyak percobaan login gagal. Coba lagi dalam {$wait} detik.";
        } else {
            $stmt = $pdo->prepare(
                'SELECT u.*, r.code AS role_code FROM users u JOIN roles r ON r.id = u.role_id
                 WHERE LOWER(u.username) = LOWER(?) OR LOWER(COALESCE(u.email, "")) = LOWER(?)'
            );
            $stmt->execute([$identifier, $identifier]);
            $u = $stmt->fetch();

            if (!$u || !Security::verifyPassword($password, $u['password_hash'])) {
                Security::recordFailedLogin($pdo, $rateKey);
                $pdo->prepare('INSERT INTO login_history (user_id, username_attempted, success, ip_address, user_agent, failure_reason) VALUES (?, ?, 0, ?, ?, ?)')
                    ->execute([$u['id'] ?? null, $identifier, $ip, substr($_SERVER['HTTP_USER_AGENT'] ?? '', 0, 250), 'Kredensial salah']);
                $error = 'Username/email atau password salah.';
            } elseif ($u['status'] !== 'active') {
                $error = 'Akun Anda berstatus nonaktif. Hubungi Super Admin.';
            } else {
                Security::clearRateLimit($pdo, $rateKey);
                session_regenerate_id(true);
                $sessToken = bin2hex(random_bytes(32));
                $csrf = Security::csrfToken();
                $timeoutMin = max(15, (int)ExamEngineService::getSetting($pdo, 'session_timeout_minutes', '180'));
                $expires = date('Y-m-d H:i:s', time() + ($timeoutMin * 60));

                $pdo->prepare('INSERT INTO user_sessions (session_id, user_id, csrf_token, ip_address, user_agent, is_active, expires_at) VALUES (?, ?, ?, ?, ?, 1, ?)')
                    ->execute([$sessToken, $u['id'], $csrf, $ip, substr($_SERVER['HTTP_USER_AGENT'] ?? '', 0, 250), $expires]);
                $pdo->prepare('UPDATE users SET last_login_at = NOW() WHERE id = ?')->execute([$u['id']]);
                $pdo->prepare('INSERT INTO login_history (user_id, username_attempted, success, ip_address, user_agent) VALUES (?, ?, 1, ?, ?)')
                    ->execute([$u['id'], $identifier, $ip, substr($_SERVER['HTTP_USER_AGENT'] ?? '', 0, 250)]);

                $_SESSION['user_id'] = (int)$u['id'];
                $_SESSION['session_token'] = $sessToken;

                AuditLogger::log($pdo, (int)$u['id'], $u['username'], $u['role_code'], 'LOGIN', 'session', substr($sessToken, 0, 10), 'Login berhasil');
                header('Location: ' . Security::url('/index.php'));
                exit;
            }
        }
    }
}

$logoUrl = ExamEngineService::getSetting($pdo, 'logo_url', 'public/assets/images/logo-sekolah.jpg');
$schoolName = ExamEngineService::getSetting($pdo, 'school_name', 'SMK PATRIOT 1 BEKASI');
$schoolAddr = ExamEngineService::getSetting($pdo, 'school_address', 'Kota Bekasi');
$csrf = Security::csrfToken();
$loggedOutNotice = !empty($_GET['logged_out']);
?>
<!doctype html>
<html lang="id">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Login — SMART EXAM <?= Security::e($schoolName) ?></title>
  <link rel="stylesheet" href="<?= Security::e(Security::assetUrl('public/assets/css/app.css')) ?>">
</head>
<body class="auth-body">
  <div class="auth-card">
    <div class="auth-brand">
      <img src="<?= Security::e(Security::assetUrl($logoUrl)) ?>" alt="Logo <?= Security::e($schoolName) ?>" class="school-logo-lg">
      <h1>SMART EXAM</h1>
      <p class="school-title"><?= Security::e($schoolName) ?></p>
      <p class="school-sub">Sistem Ujian Sekolah Mandiri · <?= Security::e($schoolAddr) ?></p>
    </div>
    <?php if ($loggedOutNotice && !$error): ?>
      <div class="alert-info">Anda telah keluar dari sesi SMART EXAM dengan aman.</div>
    <?php endif; ?>
    <?php if ($error): ?>
      <div class="alert-error"><?= Security::e($error) ?></div>
    <?php endif; ?>
    <form method="POST" action="<?= Security::e(Security::url('/login.php')) ?>" class="stack-form">
      <input type="hidden" name="csrf_token" value="<?= Security::e($csrf) ?>">
      <label>Username atau Email</label>
      <input type="text" name="identifier" required autocomplete="username" placeholder="Masukkan username / NIS / email">
      <label>Password</label>
      <input type="password" name="password" required autocomplete="current-password" placeholder="Masukkan password">
      <button type="submit" class="btn-primary" style="margin-top:4px;">Masuk ke SMART EXAM</button>
    </form>
    <div style="margin-top:16px;padding-top:12px;border-top:1px solid #f1f5f9;display:flex;justify-content:space-between;font-size:11px;color:#64748b;">
      <span>Super Admin · Guru Pengawas · Siswa</span>
      <span>Sesi Terenkripsi</span>
    </div>
  </div>
</body>
</html>
