import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Archive,
  Award,
  BookOpen,
  Building2,
  Calendar,
  CalendarClock,
  ClipboardCheck,
  Database,
  FileText,
  GraduationCap,
  History,
  Home,
  Layers,
  LayoutDashboard,
  LogOut,
  Menu,
  Radio,
  ScrollText,
  Settings,
  ShieldAlert,
  User,
  Users,
  X,
} from 'lucide-react';
import { apiFetch, BrandingStatus, CurrentUser, setCsrfToken } from './lib/api';
import { BootstrapInstaller, LoginView } from './components/BootstrapAndLogin';
import { AdminTab, SuperAdminView } from './components/SuperAdminView';
import { TeacherTab, TeacherView } from './components/TeacherView';
import { StudentTab, StudentView } from './components/StudentView';
import { ConfirmModal, DownloadProjectZipButton, SchoolLogo, ToastProvider, useToast } from './components/UI';

function AppShell() {
  const { pushToast } = useToast();
  const [branding, setBranding] = useState<BrandingStatus | null>(null);
  const [user, setUser] = useState<CurrentUser | null>(null);
  const [bootLoading, setBootLoading] = useState(true);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);

  const [adminTab, setAdminTab] = useState<AdminTab>('dashboard');
  const [teacherTab, setTeacherTab] = useState<TeacherTab>('dashboard');
  const [studentTab, setStudentTab] = useState<StudentTab>('beranda');

  const fetchBranding = useCallback(async () => {
    const status = await apiFetch<BrandingStatus>('/api/auth/status');
    setBranding(status);
    return status;
  }, []);

  const fetchSession = useCallback(async () => {
    try {
      const me = await apiFetch<{ csrfToken: string; user: CurrentUser }>('/api/auth/me');
      setCsrfToken(me.csrfToken);
      setUser(me.user);
    } catch {
      setUser(null);
    }
  }, []);

  useEffect(() => {
    (async () => {
      try {
        await fetchBranding();
        await fetchSession();
      } finally {
        setBootLoading(false);
      }
    })();
  }, [fetchBranding, fetchSession]);

  async function handleLogout() {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST', body: JSON.stringify({}) });
    } catch {
      // clear locally regardless
    }
    setCsrfToken('');
    setUser(null);
    setLogoutConfirmOpen(false);
    pushToast('info', 'Anda telah keluar dari sesi.');
  }

  if (bootLoading || !branding) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center text-sm text-slate-600">
        Memuat SMART EXAM SMK PATRIOT 1 BEKASI...
      </div>
    );
  }

  if (!branding.bootstrapComplete && !user) {
    return (
      <BootstrapInstaller
        branding={branding}
        onSuccess={(u) => {
          setUser(u);
          fetchBranding();
        }}
      />
    );
  }

  if (!user) {
    return (
      <LoginView
        branding={branding}
        onLoginSuccess={(u) => {
          setUser(u);
          fetchSession();
        }}
      />
    );
  }

  const adminNav: Array<{ id: AdminTab; label: string; icon: React.ReactNode }> = [
    { id: 'dashboard', label: 'Dashboard', icon: <LayoutDashboard className="w-4 h-4" /> },
    { id: 'guru', label: 'Manajemen Guru/Pengawas', icon: <Users className="w-4 h-4" /> },
    { id: 'siswa', label: 'Manajemen Siswa', icon: <GraduationCap className="w-4 h-4" /> },
    { id: 'kelas', label: 'Manajemen Kelas', icon: <Building2 className="w-4 h-4" /> },
    { id: 'jurusan', label: 'Manajemen Jurusan', icon: <Layers className="w-4 h-4" /> },
    { id: 'mapel', label: 'Manajemen Mata Pelajaran', icon: <BookOpen className="w-4 h-4" /> },
    { id: 'tahun-ajaran', label: 'Tahun Ajaran', icon: <Calendar className="w-4 h-4" /> },
    { id: 'semester', label: 'Semester', icon: <CalendarClock className="w-4 h-4" /> },
    { id: 'ujian', label: 'Manajemen Ujian', icon: <FileText className="w-4 h-4" /> },
    { id: 'monitoring', label: 'Monitoring Ujian', icon: <Radio className="w-4 h-4" /> },
    { id: 'bank-soal', label: 'Bank Soal', icon: <Database className="w-4 h-4" /> },
    { id: 'hasil', label: 'Hasil Ujian', icon: <Award className="w-4 h-4" /> },
    { id: 'security-logs', label: 'Security Logs', icon: <ShieldAlert className="w-4 h-4" /> },
    { id: 'audit-logs', label: 'Audit Logs', icon: <ScrollText className="w-4 h-4" /> },
    { id: 'pengaturan', label: 'Pengaturan', icon: <Settings className="w-4 h-4" /> },
    { id: 'backup', label: 'Backup Database', icon: <Archive className="w-4 h-4" /> },
    { id: 'profil', label: 'Profil', icon: <User className="w-4 h-4" /> },
  ];

  const teacherNav: Array<{ id: TeacherTab; label: string; icon: React.ReactNode }> = [
    { id: 'dashboard', label: 'Dashboard', icon: <LayoutDashboard className="w-4 h-4" /> },
    { id: 'bank-soal', label: 'Bank Soal', icon: <Database className="w-4 h-4" /> },
    { id: 'ujian', label: 'Manajemen Ujian', icon: <FileText className="w-4 h-4" /> },
    { id: 'monitoring', label: 'Monitoring Ujian', icon: <Radio className="w-4 h-4" /> },
    { id: 'hasil', label: 'Penilaian & Hasil', icon: <ClipboardCheck className="w-4 h-4" /> },
    { id: 'profil', label: 'Profil', icon: <User className="w-4 h-4" /> },
  ];

  const studentNav: Array<{ id: StudentTab; label: string; icon: React.ReactNode }> = [
    { id: 'beranda', label: 'Beranda', icon: <Home className="w-4 h-4" /> },
    { id: 'jadwal', label: 'Jadwal Ujian', icon: <Calendar className="w-4 h-4" /> },
    { id: 'tersedia', label: 'Ujian Tersedia', icon: <Activity className="w-4 h-4" /> },
    { id: 'riwayat', label: 'Riwayat Ujian', icon: <History className="w-4 h-4" /> },
    { id: 'hasil', label: 'Hasil Ujian', icon: <Award className="w-4 h-4" /> },
    { id: 'profil', label: 'Profil', icon: <User className="w-4 h-4" /> },
  ];

  const activeNav = user.role === 'SUPER_ADMIN' ? adminNav : user.role === 'GURU_PENGAWAS' ? teacherNav : studentNav;
  const activeTabId = user.role === 'SUPER_ADMIN' ? adminTab : user.role === 'GURU_PENGAWAS' ? teacherTab : studentTab;
  const activeTitle = activeNav.find((n) => n.id === activeTabId)?.label || 'Dashboard';

  function selectNav(id: string) {
    if (user?.role === 'SUPER_ADMIN') setAdminTab(id as AdminTab);
    else if (user?.role === 'GURU_PENGAWAS') setTeacherTab(id as TeacherTab);
    else setStudentTab(id as StudentTab);
    setMobileMenuOpen(false);
  }

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {/* Mobile Sidebar Backdrop */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-900/50 lg:hidden no-print"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 w-64 bg-[#0F2D6B] text-white flex flex-col transition-transform duration-200 lg:static lg:translate-x-0 no-print ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="p-4 border-b border-blue-900 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <SchoolLogo logoUrl={branding.logoUrl} schoolName={branding.schoolName} size="sm" />
            <div className="min-w-0">
              <div className="text-sm font-extrabold text-[#FACC15] truncate">{branding.appName}</div>
              <div className="text-[11px] text-blue-100 truncate">{branding.schoolName}</div>
            </div>
          </div>
          <button
            onClick={() => setMobileMenuOpen(false)}
            className="lg:hidden p-1 text-blue-200 hover:text-white"
            aria-label="Tutup menu"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto p-3 space-y-1">
          {activeNav.map((item) => {
            const isActive = item.id === activeTabId;
            return (
              <button
                key={item.id}
                onClick={() => selectNav(item.id)}
                className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-xs font-medium text-left transition-colors ${
                  isActive
                    ? 'bg-[#FACC15] text-[#0F2D6B] font-bold'
                    : 'text-blue-100 hover:bg-blue-900/70 hover:text-white'
                }`}
              >
                {item.icon}
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-blue-900 space-y-2">
          <DownloadProjectZipButton variant="gold" size="sm" className="w-full" />
          <button
            onClick={() => setLogoutConfirmOpen(true)}
            className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-xs font-semibold text-blue-100 hover:bg-red-600 hover:text-white transition-colors"
          >
            <LogOut className="w-4 h-4" />
            <span>Logout</span>
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="bg-white border-b border-slate-200 px-4 sm:px-6 h-16 flex items-center justify-between gap-4 sticky top-0 z-30 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50"
              aria-label="Buka navigasi"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-extrabold text-slate-900 truncate">{activeTitle}</h1>
              <div className="text-xs text-slate-500 truncate">{branding.schoolName}</div>
            </div>
          </div>

          <div className="flex items-center gap-2.5 sm:gap-3 shrink-0">
            <DownloadProjectZipButton variant="gold" size="sm" className="hidden sm:inline-flex" />
            <div className="text-right hidden sm:block">
              <div className="text-xs font-bold text-slate-900">{user.full_name}</div>
              <div className="text-[11px] font-medium text-blue-800">{user.role.replace('_', ' ')}</div>
            </div>
            <button
              onClick={() => setLogoutConfirmOpen(true)}
              className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              Keluar
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 max-w-7xl w-full mx-auto">
          {user.role === 'SUPER_ADMIN' && (
            <SuperAdminView
              tab={adminTab}
              user={user}
              branding={branding}
              onNavigate={setAdminTab}
              onBrandingRefresh={fetchBranding}
              onUserRefresh={fetchSession}
            />
          )}
          {user.role === 'GURU_PENGAWAS' && (
            <TeacherView
              tab={teacherTab}
              user={user}
              branding={branding}
              onNavigate={setTeacherTab}
              onUserRefresh={fetchSession}
            />
          )}
          {user.role === 'SISWA' && (
            <StudentView
              tab={studentTab}
              user={user}
              branding={branding}
              onNavigate={setStudentTab}
              onUserRefresh={fetchSession}
            />
          )}
        </main>
      </div>

      <ConfirmModal
        open={logoutConfirmOpen}
        title="Konfirmasi Logout"
        message="Apakah Anda yakin ingin keluar dari sesi SMART EXAM?"
        confirmLabel="Ya, Keluar"
        danger={false}
        onCancel={() => setLogoutConfirmOpen(false)}
        onConfirm={handleLogout}
      />
    </div>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <AppShell />
    </ToastProvider>
  );
}
