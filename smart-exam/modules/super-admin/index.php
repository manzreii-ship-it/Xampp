<?php
declare(strict_types=1);

require_once __DIR__ . '/../../app/core/Database.php';
require_once __DIR__ . '/../../app/core/Security.php';
require_once __DIR__ . '/../../app/core/AuthMiddleware.php';
require_once __DIR__ . '/../../app/services/ExamEngineService.php';

$pdo = Database::conn();
$user = AuthMiddleware::requirePageRole($pdo, ['SUPER_ADMIN']);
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
  <title>Super Admin — SMART EXAM <?= Security::e($schoolName) ?></title>
  <link rel="stylesheet" href="<?= Security::e(Security::assetUrl('public/assets/css/app.css')) ?>">
  <script src="https://cdn.jsdelivr.net/npm/chart.js" defer></script>
</head>
<body>
<div class="sidebar-backdrop" id="sidebar-backdrop"></div>
<div class="app-layout">
  <aside class="sidebar" aria-label="Menu Navigasi Super Admin">
    <div class="sidebar-head">
      <div class="sidebar-brand">
        <div>
          <div class="sidebar-head-title">Menu Navigasi</div>
          <div class="sidebar-head-sub">Portal Super Admin</div>
        </div>
      </div>
      <button type="button" class="sidebar-close-btn" id="sidebar-close-btn" aria-label="Tutup Menu">&times;</button>
    </div>

    <nav class="sidebar-nav" id="admin-nav">
      <!-- A. DASHBOARD -->
      <div class="nav-group open" data-group="dashboard">
        <button type="button" class="nav-group-btn" aria-expanded="true">
          <span class="nav-group-label">
            <svg class="nav-icon" viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/></svg>
            <span>A. Dashboard</span>
          </span>
          <span class="nav-chevron"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg></span>
        </button>
        <div class="nav-submenu">
          <button type="button" class="nav-btn active" data-tab="dashboard">
            <svg class="nav-icon" viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>
            <span>Dashboard Utama</span>
          </button>
        </div>
      </div>

      <!-- B. MASTER DATA -->
      <div class="nav-group" data-group="master">
        <button type="button" class="nav-group-btn" aria-expanded="false">
          <span class="nav-group-label">
            <svg class="nav-icon" viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3"/><path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"/></svg>
            <span>B. Master Data</span>
          </span>
          <span class="nav-chevron"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg></span>
        </button>
        <div class="nav-submenu" hidden>
          <button type="button" class="nav-btn" data-tab="guru">
            <svg class="nav-icon" viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
            <span>Manajemen Guru/Pengawas</span>
          </button>
          <button type="button" class="nav-btn" data-tab="siswa">
            <svg class="nav-icon" viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>
            <span>Manajemen Siswa</span>
          </button>
          <button type="button" class="nav-btn" data-tab="kelas">
            <svg class="nav-icon" viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></svg>
            <span>Manajemen Kelas</span>
          </button>
          <button type="button" class="nav-btn" data-tab="jurusan">
            <svg class="nav-icon" viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/></svg>
            <span>Manajemen Jurusan</span>
          </button>
          <button type="button" class="nav-btn" data-tab="mapel">
            <svg class="nav-icon" viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>
            <span>Manajemen Mata Pelajaran</span>
          </button>
          <button type="button" class="nav-btn" data-tab="tahun_ajaran">
            <svg class="nav-icon" viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
            <span>Tahun Ajaran &amp; Semester</span>
          </button>
        </div>
      </div>

      <!-- C. OPERASIONAL UJIAN -->
      <div class="nav-group" data-group="ujian">
        <button type="button" class="nav-group-btn" aria-expanded="false">
          <span class="nav-group-label">
            <svg class="nav-icon" viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>
            <span>C. Operasional Ujian</span>
          </span>
          <span class="nav-chevron"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg></span>
        </button>
        <div class="nav-submenu" hidden>
          <button type="button" class="nav-btn" data-tab="pengumuman">
            <svg class="nav-icon" viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>
            <span>Pengumuman</span>
          </button>
          <button type="button" class="nav-btn" data-tab="bank_soal">
            <svg class="nav-icon" viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>
            <span>Bank Soal</span>
          </button>
          <button type="button" class="nav-btn" data-tab="ujian">
            <svg class="nav-icon" viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
            <span>Manajemen Ujian</span>
          </button>
          <button type="button" class="nav-btn" data-tab="monitoring">
            <svg class="nav-icon" viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/></svg>
            <span>Monitoring Real-Time</span>
          </button>
          <button type="button" class="nav-btn" data-tab="hasil">
            <svg class="nav-icon" viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/></svg>
            <span>Hasil &amp; Penilaian</span>
          </button>
        </div>
      </div>

      <!-- D. SISTEM -->
      <div class="nav-group" data-group="sistem">
        <button type="button" class="nav-group-btn" aria-expanded="false">
          <span class="nav-group-label">
            <svg class="nav-icon" viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>
            <span>D. Sistem</span>
          </span>
          <span class="nav-chevron"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg></span>
        </button>
        <div class="nav-submenu" hidden>
          <button type="button" class="nav-btn" data-tab="security">
            <svg class="nav-icon" viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>
            <span>Keamanan &amp; Sesi</span>
          </button>
          <button type="button" class="nav-btn" data-tab="audit">
            <svg class="nav-icon" viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><line x1="12" y1="18" x2="12" y2="12"/><line x1="9" y1="15" x2="15" y2="15"/></svg>
            <span>Audit Logs</span>
          </button>
          <button type="button" class="nav-btn" data-tab="backup">
            <svg class="nav-icon" viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
            <span>Backup &amp; Migrasi</span>
          </button>
          <button type="button" class="nav-btn" data-tab="pengaturan">
            <svg class="nav-icon" viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>
            <span>Pengaturan &amp; Logo</span>
          </button>
        </div>
      </div>

      <!-- E. AKUN -->
      <div class="nav-group" data-group="akun">
        <button type="button" class="nav-group-btn" aria-expanded="false">
          <span class="nav-group-label">
            <svg class="nav-icon" viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M6 21v-2a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v2"/></svg>
            <span>E. Akun</span>
          </span>
          <span class="nav-chevron"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg></span>
        </button>
        <div class="nav-submenu" hidden>
          <button type="button" class="nav-btn" data-tab="profil">
            <svg class="nav-icon" viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
            <span>Profil Akun</span>
          </button>
          <a class="nav-btn nav-logout" href="<?= Security::e(Security::url('logout.php')) ?>">
            <svg class="nav-icon" viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>
            <span>Logout</span>
          </a>
        </div>
      </div>
    </nav>

    <div class="sidebar-foot">
      <div style="font-size:11px;color:#93c5fd;">Masuk sebagai: <strong style="color:#fff;"><?= Security::e($user['username']) ?></strong></div>
    </div>
  </aside>

  <div class="main-wrap">
    <header class="topbar">
      <div class="topbar-left">
        <button type="button" class="sidebar-toggle-btn" id="sidebar-toggle-btn" aria-label="Buka atau Lipat Menu Navigasi" title="Menu Navigasi">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/></svg>
        </button>
        <div class="topbar-brand">
          <img src="<?= Security::e(Security::assetUrl($logoUrl)) ?>" alt="Logo <?= Security::e($schoolName) ?>" class="school-logo-sm" id="header-logo-img">
          <div class="topbar-brand-text">
            <div class="topbar-app-line">
              <span class="topbar-app-name">SMART EXAM</span>
              <span class="topbar-school-name">· <?= Security::e($schoolName) ?></span>
            </div>
            <strong class="topbar-page-title" id="page-title">Dashboard Utama</strong>
          </div>
        </div>
      </div>
      <div class="topbar-right">
        <div class="topbar-user-pill">
          <span class="topbar-user-name"><?= Security::e($user['full_name']) ?></span>
          <span class="topbar-role-badge">SUPER_ADMIN</span>
        </div>
      </div>
    </header>

    <main class="main-content" id="admin-root">
      <div class="card" id="boot-loading-card" style="text-align:center;padding:36px 20px;color:#475569;">
        <strong>Memuat data dashboard...</strong>
        <div style="font-size:12px;color:#64748b;margin-top:4px;">Menghubungkan ke server dan mengambil statistik sekolah...</div>
      </div>
    </main>
  </div>
</div>

<script src="<?= Security::e(Security::assetUrl('public/assets/js/app.js')) ?>"></script>
<script src="<?= Security::e(Security::assetUrl('public/assets/js/teacher-portal.js')) ?>"></script>
<script src="<?= Security::e(Security::assetUrl('public/assets/js/admin-portal.js')) ?>"></script>
<script>
(function () {
  const root = document.getElementById('admin-root');
  const titleEl = document.getElementById('page-title');
  let currentTab = 'dashboard';

  function escapeText(str) {
    if (window.SmartExam && typeof window.SmartExam.escapeHtml === 'function') {
      return window.SmartExam.escapeHtml(str);
    }
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  function showFatalError(title, message) {
    if (!root) return;
    root.innerHTML =
      '<div class="error-panel">' +
        '<h3>' + escapeText(title) + '</h3>' +
        '<p>' + escapeText(message) + '</p>' +
        '<div class="toolbar-group" style="margin-top:6px;">' +
          '<button type="button" class="btn-primary" id="btn-retry-tab">Coba Lagi</button>' +
          '<a class="btn-secondary" href="<?= Security::e(Security::url('login.php')) ?>">Login Ulang</a>' +
        '</div>' +
      '</div>';
    document.getElementById('btn-retry-tab')?.addEventListener('click', function () {
      if (typeof loadTab === 'function') {
        loadTab(currentTab);
      } else {
        window.location.reload();
      }
    });
  }

  if (!window.SmartExam) {
    showFatalError('Skrip Inti Tidak Termuat', 'File public/assets/js/app.js gagal dimuat oleh browser. Silakan tekan Coba Lagi atau bersihkan cache browser.');
    return;
  }

  let closeSidebar = function () {};
  try {
    closeSidebar = window.SmartExam.initSidebar();
  } catch (initErr) {
    console.error('initSidebar error:', initErr);
  }

  function activateMenu(tab) {
    let activeGroup = null;
    document.querySelectorAll('#admin-nav button[data-tab]').forEach((b) => {
      const isActive = b.dataset.tab === tab;
      b.classList.toggle('active', isActive);
      if (isActive) {
        activeGroup = b.closest('.nav-group');
      }
    });
    if (activeGroup) {
      document.querySelectorAll('#admin-nav .nav-group').forEach((grp) => {
        const isOpen = grp === activeGroup;
        grp.classList.toggle('open', isOpen);
        grp.querySelector('.nav-group-btn')?.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
        const sub = grp.querySelector('.nav-submenu');
        if (sub) sub.hidden = !isOpen;
      });
    }
  }

  async function loadTab(tab) {
    currentTab = tab || 'dashboard';
    activateMenu(currentTab);
    root.innerHTML = '<div class="card" style="text-align:center;padding:36px 20px;color:#475569;"><strong>Memuat data...</strong><div style="font-size:12px;color:#64748b;margin-top:4px;">Mengambil informasi terbaru dari database MySQL.</div></div>';
    closeSidebar();

    try {
      if (!window.SmartExamAdmin || typeof window.SmartExamAdmin.renderTab !== 'function') {
        throw new Error('Modul portal Super Admin (admin-portal.js) gagal dimuat. Muat ulang halaman browser Anda.');
      }
      await window.SmartExamAdmin.renderTab(root, titleEl, currentTab);
    } catch (err) {
      if (err && err.status === 401) {
        root.innerHTML = '<div class="error-panel"><h3>Sesi Login Berakhir</h3><p>Anda akan diarahkan ke halaman login...</p></div>';
        return;
      }
      const msg = (err && err.message) ? err.message : 'Gagal memuat data dari server.';
      showFatalError('Gagal Memuat Data', msg);
    }
  }

  document.querySelectorAll('#admin-nav button[data-tab]').forEach((btn) => {
    btn.addEventListener('click', () => loadTab(btn.dataset.tab));
  });

  loadTab('dashboard');
})();
</script>
</body>
</html>
