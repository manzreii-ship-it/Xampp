<?php
declare(strict_types=1);

require_once __DIR__ . '/../../app/core/Database.php';
require_once __DIR__ . '/../../app/core/Security.php';
require_once __DIR__ . '/../../app/core/AuthMiddleware.php';
require_once __DIR__ . '/../../app/services/ExamEngineService.php';

$pdo = Database::conn();
$user = AuthMiddleware::requirePageRole($pdo, ['SISWA']);
$attemptId = (int)($_GET['attempt_id'] ?? 0);
$csrf = Security::csrfToken();
$logoUrl = ExamEngineService::getSetting($pdo, 'logo_url', 'public/assets/images/logo-sekolah.jpg');
$schoolName = ExamEngineService::getSetting($pdo, 'school_name', 'SMK PATRIOT 1 BEKASI');
?>
<!doctype html>
<html lang="id">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="csrf-token" content="<?= Security::e($csrf) ?>">
  <meta name="base-path" content="<?= Security::e(Security::basePath()) ?>">
  <meta name="school-name" content="<?= Security::e($schoolName) ?>">
  <title>Ruang Ujian — SMART EXAM <?= Security::e($schoolName) ?></title>
  <link rel="stylesheet" href="<?= Security::e(Security::assetUrl('public/assets/css/app.css')) ?>">
</head>
<body>
  <header class="topbar">
    <div class="topbar-left">
      <div class="topbar-brand">
        <img id="topbar-logo-img" src="<?= Security::e(Security::assetUrl($logoUrl)) ?>" alt="Logo <?= Security::e($schoolName) ?>" class="school-logo-sm">
        <div class="topbar-brand-text">
          <div class="topbar-app-line">
            <span class="topbar-app-name">SMART EXAM</span>
            <span class="topbar-school-name">· <?= Security::e($schoolName) ?></span>
          </div>
          <strong class="topbar-page-title">Ruang Ujian Aktif</strong>
        </div>
      </div>
    </div>
    <div class="topbar-right">
      <div class="topbar-user-pill">
        <span class="topbar-user-name"><?= Security::e($user['full_name']) ?></span>
        <span class="topbar-role-badge">SISWA</span>
      </div>
      <a class="btn-secondary btn-sm" href="<?= Security::e(Security::url('modules/siswa/index.php')) ?>">Portal Siswa</a>
      <button type="button" class="btn-danger btn-sm" id="exam-logout-top">Logout</button>
    </div>
  </header>
  <main class="main-content" id="exam-workspace" data-attempt-id="<?= $attemptId ?>">
    <div class="card">Memuat lembar soal ujian...</div>
  </main>
  <script src="<?= Security::e(Security::assetUrl('public/assets/js/app.js')) ?>"></script>
  <script src="<?= Security::e(Security::assetUrl('public/assets/js/exam-engine.js')) ?>"></script>
  <script>
    document.getElementById('exam-logout-top')?.addEventListener('click', () => {
      if (window.SmartExam) SmartExam.confirmLogout();
    });
  </script>
</body>
</html>
