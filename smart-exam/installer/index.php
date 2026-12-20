<?php
declare(strict_types=1);

require_once __DIR__ . '/../app/core/Security.php';
require_once __DIR__ . '/../app/core/Migrator.php';

$lockFile = __DIR__ . '/../storage/install.lock';
if (file_exists($lockFile)) {
    http_response_code(403);
    echo '<!doctype html><html lang="id"><head><meta charset="utf-8"><title>Installer Terkunci</title><link rel="stylesheet" href="' . Security::e(Security::url('/public/assets/css/app.css')) . '"></head><body class="auth-body"><div class="auth-card"><h2>Installer Dikunci</h2><p>SMART EXAM SMK PATRIOT 1 BEKASI sudah terpasang dan endpoint instalasi telah dikunci permanen demi keamanan.</p><a class="btn-primary" href="' . Security::e(Security::url('/login.php')) . '" style="display:inline-block;text-align:center;margin-top:12px;">Ke Halaman Login</a></div></body></html>';
    exit;
}

$error = '';
if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    $dbHost = trim((string)($_POST['db_host'] ?? ''));
    $dbPort = trim((string)($_POST['db_port'] ?? '3306'));
    $dbName = trim((string)($_POST['db_name'] ?? ''));
    $dbUser = trim((string)($_POST['db_user'] ?? ''));
    $dbPass = (string)($_POST['db_pass'] ?? '');

    $adminName = trim((string)($_POST['admin_name'] ?? ''));
    $adminUser = trim((string)($_POST['admin_username'] ?? ''));
    $adminEmail = trim((string)($_POST['admin_email'] ?? ''));
    $adminPass = (string)($_POST['admin_password'] ?? '');

    if ($dbHost === '' || $dbName === '' || $dbUser === '' || $adminName === '' || strlen($adminUser) < 4 || strlen($adminPass) < 8) {
        $error = 'Lengkapi seluruh data database dan Super Admin (username min. 4 karakter, password min. 8 karakter).';
    } else {
        try {
            $dsn = "mysql:host={$dbHost};port={$dbPort};dbname={$dbName};charset=utf8mb4";
            $pdo = new PDO($dsn, $dbUser, $dbPass, [
                PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
                PDO::ATTR_EMULATE_PREPARES => false,
            ]);

            $schemaSql = file_get_contents(__DIR__ . '/../database/schema.sql');
            $seedSql   = file_get_contents(__DIR__ . '/../database/seed.sql');
            foreach (Migrator::splitStatements($schemaSql . "\n" . $seedSql) as $stmtSql) {
                $pdo->exec($stmtSql);
            }
            Migrator::ensureSynced($pdo);

            // Prevent creating duplicate SUPER_ADMIN if already exists
            $cnt = (int)$pdo->query("SELECT COUNT(*) FROM users u JOIN roles r ON r.id = u.role_id WHERE r.code = 'SUPER_ADMIN'")->fetchColumn();
            if ($cnt > 0) {
                throw new RuntimeException('Akun SUPER_ADMIN sudah ada di database.');
            }

            $roleId = (int)$pdo->query("SELECT id FROM roles WHERE code = 'SUPER_ADMIN'")->fetchColumn();
            $stmt = $pdo->prepare('INSERT INTO users (role_id, username, email, password_hash, full_name, status) VALUES (?, ?, ?, ?, ?, "active")');
            $stmt->execute([$roleId, $adminUser, $adminEmail ?: null, Security::hashPassword($adminPass), $adminName]);

            $pdo->prepare('INSERT INTO system_settings (setting_key, setting_value) VALUES ("bootstrap_locked", "1") ON DUPLICATE KEY UPDATE setting_value = "1"')->execute();

            $configContent = "<?php\ndeclare(strict_types=1);\nreturn " . var_export([
                'db' => [
                    'host' => $dbHost,
                    'port' => $dbPort,
                    'database' => $dbName,
                    'username' => $dbUser,
                    'password' => $dbPass,
                    'charset' => 'utf8mb4',
                ],
                'app' => [
                    'name' => 'SMART EXAM',
                    'school' => 'SMK PATRIOT 1 BEKASI',
                    'session_name' => 'SMARTEXAM_SESSID',
                    'session_minutes' => 180,
                    'upload_max_bytes' => 2097152,
                ],
            ], true) . ";\n";

            file_put_contents(__DIR__ . '/../app/config/config.php', $configContent);
            if (!is_dir(__DIR__ . '/../storage')) {
                mkdir(__DIR__ . '/../storage', 0750, true);
            }
            file_put_contents($lockFile, 'LOCKED AT ' . date('c') . "\n");

            header('Location: ' . Security::url('/login.php'));
            exit;
        } catch (Throwable $e) {
            $error = 'Instalasi gagal: ' . $e->getMessage();
        }
    }
}
?>
<!doctype html>
<html lang="id">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Installer — SMART EXAM SMK PATRIOT 1 BEKASI</title>
  <link rel="stylesheet" href="<?= Security::e(Security::url('/public/assets/css/app.css')) ?>">
</head>
<body class="auth-body">
  <div class="auth-card" style="max-width:560px;">
    <div class="auth-brand">
      <img src="<?= Security::e(Security::assetUrl('public/assets/images/logo-sekolah.jpg')) ?>" alt="Logo SMK Patriot 1 Bekasi" class="school-logo-lg">
      <h1>Installer SMART EXAM</h1>
      <p class="school-title">SMK PATRIOT 1 BEKASI</p>
      <p class="school-sub">Konfigurasi Database MySQL & Akun SUPER_ADMIN Pertama</p>
    </div>
    <?php if ($error): ?>
      <div class="alert-error"><?= Security::e($error) ?></div>
    <?php endif; ?>
    <form method="POST" class="stack-form">
      <h3>1. Koneksi MySQL / MariaDB (InfinityFree)</h3>
      <input type="text" name="db_host" required placeholder="MySQL Host (mis. sqlXXX.infinityfree.com)">
      <input type="text" name="db_port" value="3306" required placeholder="Port">
      <input type="text" name="db_name" required placeholder="Nama Database">
      <input type="text" name="db_user" required placeholder="Username Database">
      <input type="password" name="db_pass" placeholder="Password Database">

      <h3 style="margin-top:14px;">2. Buat Akun SUPER_ADMIN Pertama</h3>
      <input type="text" name="admin_name" required placeholder="Nama Lengkap Super Admin">
      <input type="text" name="admin_username" required minlength="4" placeholder="Username (min. 4 karakter)">
      <input type="email" name="admin_email" placeholder="Email (opsional)">
      <input type="password" name="admin_password" required minlength="8" placeholder="Password Kuat (min. 8 karakter)">

      <button type="submit" class="btn-primary">Pasang Sistem & Kunci Installer</button>
    </form>
  </div>
</body>
</html>
