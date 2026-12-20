<?php
declare(strict_types=1);

require_once __DIR__ . '/../../app/core/Database.php';
require_once __DIR__ . '/../../app/core/Security.php';
require_once __DIR__ . '/../../app/core/AuthMiddleware.php';
require_once __DIR__ . '/../../app/services/ExamEngineService.php';

$pdo = Database::conn();
$user = AuthMiddleware::requirePageRole($pdo, ['SISWA']);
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
  <title>Portal Siswa — SMART EXAM <?= Security::e($schoolName) ?></title>
  <link rel="stylesheet" href="<?= Security::e(Security::assetUrl('public/assets/css/app.css')) ?>">
</head>
<body>
<div class="sidebar-backdrop" id="sidebar-backdrop"></div>
<div class="app-layout">
  <aside class="sidebar" aria-label="Menu Navigasi Siswa">
    <div class="sidebar-head">
      <div class="sidebar-brand">
        <div>
          <div class="sidebar-head-title">Menu Navigasi</div>
          <div class="sidebar-head-sub">Portal Siswa</div>
        </div>
      </div>
      <button type="button" class="sidebar-close-btn" id="sidebar-close-btn" aria-label="Tutup Menu">&times;</button>
    </div>
    <nav class="sidebar-nav" id="student-nav">
      <button type="button" class="nav-btn active" data-tab="beranda">Beranda</button>
      <button type="button" class="nav-btn" data-tab="jadwal">Jadwal Ujian</button>
      <button type="button" class="nav-btn" data-tab="tersedia">Ujian Tersedia</button>
      <button type="button" class="nav-btn" data-tab="riwayat">Riwayat Ujian</button>
      <button type="button" class="nav-btn" data-tab="hasil">Hasil &amp; Nilai</button>
      <button type="button" class="nav-btn" data-tab="profil">Profil &amp; Akun</button>
      <hr style="border:none;border-top:1px solid rgba(255,255,255,0.14);margin:6px 0;">
      <button type="button" class="nav-btn nav-logout" id="student-logout-nav">Logout</button>
    </nav>
    <div class="sidebar-foot">
      <div style="font-size:11px;color:#bfdbfe;line-height:1.4;">
        SMART EXAM · <?= Security::e($schoolName) ?>
      </div>
    </div>
  </aside>

  <div class="main-wrap">
    <header class="topbar">
      <div class="topbar-left">
        <button type="button" class="sidebar-toggle-btn" id="sidebar-toggle-btn" aria-label="Buka atau Tutup Menu Navigasi" title="Menu Navigasi">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <line x1="3" y1="6" x2="21" y2="6"></line>
            <line x1="3" y1="12" x2="21" y2="12"></line>
            <line x1="3" y1="18" x2="21" y2="18"></line>
          </svg>
        </button>
        <div class="topbar-brand">
          <img id="topbar-logo-img" src="<?= Security::e(Security::assetUrl($logoUrl)) ?>" alt="Logo <?= Security::e($schoolName) ?>" class="school-logo-sm">
          <div class="topbar-brand-text">
            <div class="topbar-app-line">
              <span class="topbar-app-name">SMART EXAM</span>
              <span class="topbar-school-name">· <?= Security::e($schoolName) ?></span>
            </div>
            <strong class="topbar-page-title" id="page-title">Beranda Siswa</strong>
          </div>
        </div>
      </div>
      <div class="topbar-right">
        <div class="topbar-user-pill">
          <span class="topbar-user-name"><?= Security::e($user['full_name']) ?></span>
          <span class="topbar-role-badge">SISWA</span>
        </div>
        <button type="button" class="btn-danger btn-sm no-print" id="student-logout-top">Logout</button>
      </div>
    </header>
    <main class="main-content" id="student-root"><div class="card">Memuat data...</div></main>
  </div>
</div>

<script src="<?= Security::e(Security::assetUrl('public/assets/js/app.js')) ?>"></script>
<script src="<?= Security::e(Security::assetUrl('public/assets/js/student-portal.js')) ?>"></script>
<script>
(function () {
  const root = document.getElementById('student-root');
  const titleEl = document.getElementById('page-title');

  if (typeof window.SmartExam === 'undefined' || typeof window.SmartExamStudent === 'undefined') {
    root.innerHTML = '<div class="error-panel"><h3>Skrip Portal Siswa Gagal Dimuat</h3><p>Pastikan file public/assets/js/app.js dan student-portal.js tersedia di server.</p><div><button type="button" class="btn-primary" onclick="location.reload()">Muat Ulang</button></div></div>';
    return;
  }

  const closeSidebar = SmartExam.initSidebar();

  document.getElementById('student-logout-nav')?.addEventListener('click', () => {
    closeSidebar();
    SmartExam.confirmLogout();
  });
  document.getElementById('student-logout-top')?.addEventListener('click', () => {
    SmartExam.confirmLogout();
  });

  async function loadTab(tab) {
    document.querySelectorAll('#student-nav button[data-tab]').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
    root.innerHTML = '<div class="card">Memuat data...</div>';
    closeSidebar();
    try {
      await SmartExamStudent.renderTab(root, titleEl, tab);
    } catch (err) {
      root.innerHTML = `
        <div class="error-panel">
          <h3>Gagal Memuat Data</h3>
          <p>${SmartExam.escapeHtml(err.message || 'Gagal menghubungi server.')}</p>
          <div><button type="button" class="btn-primary" id="s-retry-btn">Coba Lagi</button></div>
        </div>`;
      document.getElementById('s-retry-btn')?.addEventListener('click', () => loadTab(tab));
    }
  }

  document.querySelectorAll('#student-nav button[data-tab]').forEach((btn) => {
    btn.addEventListener('click', () => loadTab(btn.dataset.tab));
  });
  loadTab('beranda');
})();
</script>
</body>
</html>
