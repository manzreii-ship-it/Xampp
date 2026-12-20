import React, { useCallback, useEffect, useState } from 'react';
import {
  Archive,
  Download,
  Edit3,
  FileArchive,
  KeyRound,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import { apiFetch, BrandingStatus, CurrentUser, exportToCsv, parseCsvText } from '../lib/api';
import { ChartPanel, ConfirmModal, DownloadProjectZipButton, EmptyState, Modal, SchoolLogo, StatCard, useToast } from './UI';
import { ProfileSection } from './StudentView';
import { TeacherView } from './TeacherView';

export type AdminTab =
  | 'dashboard'
  | 'guru'
  | 'siswa'
  | 'kelas'
  | 'jurusan'
  | 'mapel'
  | 'tahun-ajaran'
  | 'semester'
  | 'ujian'
  | 'monitoring'
  | 'bank-soal'
  | 'hasil'
  | 'security-logs'
  | 'audit-logs'
  | 'pengaturan'
  | 'backup'
  | 'profil';

export function SuperAdminView({
  tab,
  user,
  branding,
  onNavigate,
  onBrandingRefresh,
  onUserRefresh,
}: {
  tab: AdminTab;
  user: CurrentUser;
  branding: BrandingStatus;
  onNavigate: (t: AdminTab) => void;
  onBrandingRefresh: () => void;
  onUserRefresh: () => void;
}) {
  // Delegate exam/question/monitoring/results views to TeacherView with full SUPER_ADMIN authority
  if (tab === 'ujian' || tab === 'monitoring' || tab === 'bank-soal' || tab === 'hasil') {
    return (
      <TeacherView
        tab={tab === 'ujian' ? 'ujian' : tab === 'monitoring' ? 'monitoring' : tab === 'bank-soal' ? 'bank-soal' : 'hasil'}
        user={user}
        branding={branding}
        onNavigate={(t) => onNavigate(t as AdminTab)}
        onUserRefresh={onUserRefresh}
      />
    );
  }

  if (tab === 'profil') {
    return <ProfileSection user={user} onSaved={onUserRefresh} />;
  }

  return (
    <AdminCorePanels
      tab={tab}
      branding={branding}
      onBrandingRefresh={onBrandingRefresh}
    />
  );
}

function AdminCorePanels({
  tab,
  branding,
  onBrandingRefresh,
}: {
  tab: AdminTab;
  branding: BrandingStatus;
  onBrandingRefresh: () => void;
}) {
  const { pushToast } = useToast();

  // Dashboard
  const [dash, setDash] = useState<{
    stats: Record<string, number>;
    recentActivities: Array<Record<string, unknown>>;
    scoreBySubject: Array<{ subject_name: string; avg_score: number }>;
    scoreDistribution: { s_85_100: number; s_75_84: number; s_60_74: number; s_lt_60: number };
  } | null>(null);

  // Entities
  const [teachers, setTeachers] = useState<Array<Record<string, unknown>>>([]);
  const [teacherSearch, setTeacherSearch] = useState('');
  const [teacherStatusFilter, setTeacherStatusFilter] = useState('');
  const [teacherModal, setTeacherModal] = useState<{ open: boolean; item: Record<string, unknown> | null }>({ open: false, item: null });
  const [resetPassTarget, setResetPassTarget] = useState<{ type: 'teachers' | 'students'; id: number; name: string } | null>(null);
  const [newPassVal, setNewPassVal] = useState('');

  const [students, setStudents] = useState<Array<Record<string, unknown>>>([]);
  const [studentSearch, setStudentSearch] = useState('');
  const [studentClassFilter, setStudentClassFilter] = useState(0);
  const [studentModal, setStudentModal] = useState<{ open: boolean; item: Record<string, unknown> | null }>({ open: false, item: null });

  const [classes, setClasses] = useState<Array<Record<string, unknown>>>([]);
  const [classModal, setClassModal] = useState<{ open: boolean; item: Record<string, unknown> | null }>({ open: false, item: null });

  const [departments, setDepartments] = useState<Array<Record<string, unknown>>>([]);
  const [deptModal, setDeptModal] = useState<{ open: boolean; item: Record<string, unknown> | null }>({ open: false, item: null });

  const [subjects, setSubjects] = useState<Array<Record<string, unknown>>>([]);
  const [subjectModal, setSubjectModal] = useState<{ open: boolean; item: Record<string, unknown> | null }>({ open: false, item: null });

  const [academicYears, setAcademicYears] = useState<Array<Record<string, unknown>>>([]);
  const [newYearName, setNewYearName] = useState('');
  const [semesters, setSemesters] = useState<Array<Record<string, unknown>>>([]);
  const [newSemName, setNewSemName] = useState('');
  const [newSemYearId, setNewSemYearId] = useState(0);

  const [secLogs, setSecLogs] = useState<{ events: Array<Record<string, unknown>>; loginHistory: Array<Record<string, unknown>> }>({
    events: [],
    loginHistory: [],
  });
  const [auditLogs, setAuditLogs] = useState<Array<Record<string, unknown>>>([]);
  const [auditFilter, setAuditFilter] = useState('');

  const [settings, setSettings] = useState<Record<string, string>>({});
  const [announcements, setAnnouncements] = useState<Array<Record<string, unknown>>>([]);
  const [annTitle, setAnnTitle] = useState('');
  const [annContent, setAnnContent] = useState('');
  const [pkgInfo, setPkgInfo] = useState<{ available: boolean; filename: string; size: number } | null>(null);

  const [backups, setBackups] = useState<Array<Record<string, unknown>>>([]);
  const [restoreTarget, setRestoreTarget] = useState<Record<string, unknown> | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState<{ url: string; title: string; message: string } | null>(null);

  const loadData = useCallback(async () => {
    try {
      if (tab === 'dashboard') {
        const d = await apiFetch<typeof dash>('/api/admin/dashboard');
        setDash(d);
      } else if (tab === 'guru') {
        const p = new URLSearchParams();
        if (teacherSearch) p.set('search', teacherSearch);
        if (teacherStatusFilter) p.set('status', teacherStatusFilter);
        const d = await apiFetch<{ teachers: Array<Record<string, unknown>> }>(`/api/admin/teachers?${p.toString()}`);
        setTeachers(d.teachers);
      } else if (tab === 'siswa') {
        const p = new URLSearchParams();
        if (studentSearch) p.set('search', studentSearch);
        if (studentClassFilter > 0) p.set('class_id', String(studentClassFilter));
        const [st, cl, dp, ay] = await Promise.all([
          apiFetch<{ students: Array<Record<string, unknown>> }>(`/api/admin/students?${p.toString()}`),
          apiFetch<{ classes: Array<Record<string, unknown>> }>('/api/admin/classes'),
          apiFetch<{ departments: Array<Record<string, unknown>> }>('/api/admin/departments'),
          apiFetch<{ academicYears: Array<Record<string, unknown>> }>('/api/admin/academic-years'),
        ]);
        setStudents(st.students);
        setClasses(cl.classes);
        setDepartments(dp.departments);
        setAcademicYears(ay.academicYears);
      } else if (tab === 'kelas') {
        const [cl, dp, ay] = await Promise.all([
          apiFetch<{ classes: Array<Record<string, unknown>> }>('/api/admin/classes'),
          apiFetch<{ departments: Array<Record<string, unknown>> }>('/api/admin/departments'),
          apiFetch<{ academicYears: Array<Record<string, unknown>> }>('/api/admin/academic-years'),
        ]);
        setClasses(cl.classes);
        setDepartments(dp.departments);
        setAcademicYears(ay.academicYears);
      } else if (tab === 'jurusan') {
        const dp = await apiFetch<{ departments: Array<Record<string, unknown>> }>('/api/admin/departments');
        setDepartments(dp.departments);
      } else if (tab === 'mapel') {
        const [sub, tc, cl, dp] = await Promise.all([
          apiFetch<{ subjects: Array<Record<string, unknown>> }>('/api/admin/subjects'),
          apiFetch<{ teachers: Array<Record<string, unknown>> }>('/api/admin/teachers'),
          apiFetch<{ classes: Array<Record<string, unknown>> }>('/api/admin/classes'),
          apiFetch<{ departments: Array<Record<string, unknown>> }>('/api/admin/departments'),
        ]);
        setSubjects(sub.subjects);
        setTeachers(tc.teachers);
        setClasses(cl.classes);
        setDepartments(dp.departments);
      } else if (tab === 'tahun-ajaran' || tab === 'semester') {
        const [ay, sm] = await Promise.all([
          apiFetch<{ academicYears: Array<Record<string, unknown>> }>('/api/admin/academic-years'),
          apiFetch<{ semesters: Array<Record<string, unknown>> }>('/api/admin/semesters'),
        ]);
        setAcademicYears(ay.academicYears);
        setSemesters(sm.semesters);
        if (ay.academicYears.length > 0 && newSemYearId === 0) {
          setNewSemYearId(Number(ay.academicYears[0].id));
        }
      } else if (tab === 'security-logs') {
        const d = await apiFetch<typeof secLogs>('/api/admin/security-logs');
        setSecLogs(d);
      } else if (tab === 'audit-logs') {
        const d = await apiFetch<{ logs: Array<Record<string, unknown>> }>(
          `/api/admin/audit-logs?action=${encodeURIComponent(auditFilter)}`
        );
        setAuditLogs(d.logs);
      } else if (tab === 'pengaturan') {
        const [s, a, pkg] = await Promise.all([
          apiFetch<{ settings: Record<string, string> }>('/api/admin/settings'),
          apiFetch<{ announcements: Array<Record<string, unknown>> }>('/api/admin/announcements'),
          apiFetch<{ available: boolean; filename: string; size: number }>('/api/package/info'),
        ]);
        setSettings(s.settings);
        setAnnouncements(a.announcements);
        setPkgInfo(pkg);
      } else if (tab === 'backup') {
        const b = await apiFetch<{ backups: Array<Record<string, unknown>> }>('/api/admin/backups');
        setBackups(b.backups);
      }
    } catch (err: unknown) {
      pushToast('error', err instanceof Error ? err.message : 'Gagal memuat data.');
    }
  }, [tab, teacherSearch, teacherStatusFilter, studentSearch, studentClassFilter, auditFilter, newSemYearId, pushToast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  async function handleConfirmDelete() {
    if (!deleteConfirm) return;
    try {
      await apiFetch(deleteConfirm.url, { method: 'DELETE' });
      pushToast('success', 'Data berhasil dihapus.');
      setDeleteConfirm(null);
      loadData();
    } catch (err: unknown) {
      pushToast('error', err instanceof Error ? err.message : 'Gagal menghapus data.');
    }
  }

  async function handleResetPassword(e: React.FormEvent) {
    e.preventDefault();
    if (!resetPassTarget) return;
    try {
      await apiFetch(`/api/admin/${resetPassTarget.type}/${resetPassTarget.id}/reset-password`, {
        method: 'POST',
        body: JSON.stringify({ new_password: newPassVal }),
      });
      pushToast('success', `Password ${resetPassTarget.name} berhasil direset.`);
      setResetPassTarget(null);
      setNewPassVal('');
    } catch (err: unknown) {
      pushToast('error', err instanceof Error ? err.message : 'Gagal reset password.');
    }
  }

  async function handleImportStudentsCsv(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const rows = parseCsvText(text);
      if (rows.length === 0) throw new Error('File CSV kosong atau header tidak valid.');
      const res = await apiFetch<{ message: string; errors: string[] }>('/api/admin/students/import', {
        method: 'POST',
        body: JSON.stringify({ rows }),
      });
      pushToast('success', res.message);
      if (res.errors.length > 0) {
        pushToast('info', `${res.errors.length} baris dilewati: ${res.errors[0]}`);
      }
      loadData();
    } catch (err: unknown) {
      pushToast('error', err instanceof Error ? err.message : 'Gagal impor siswa.');
    }
    e.target.value = '';
  }

  async function handleUploadLogo(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        await apiFetch('/api/admin/settings/logo', {
          method: 'POST',
          body: JSON.stringify({ data_url: reader.result, filename: file.name }),
        });
        pushToast('success', 'Logo resmi sekolah berhasil diperbarui di seluruh halaman.');
        onBrandingRefresh();
        loadData();
      } catch (err: unknown) {
        pushToast('error', err instanceof Error ? err.message : 'Gagal mengunggah logo.');
      }
    };
    reader.readAsDataURL(file);
  }

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch('/api/admin/settings', { method: 'PUT', body: JSON.stringify(settings) });
      pushToast('success', 'Pengaturan sistem berhasil disimpan.');
      onBrandingRefresh();
    } catch (err: unknown) {
      pushToast('error', err instanceof Error ? err.message : 'Gagal menyimpan pengaturan.');
    }
  }

  async function handleCreateBackup() {
    try {
      const res = await apiFetch<{ message: string }>('/api/admin/backups', { method: 'POST', body: JSON.stringify({}) });
      pushToast('success', res.message);
      loadData();
    } catch (err: unknown) {
      pushToast('error', err instanceof Error ? err.message : 'Gagal membuat backup.');
    }
  }

  async function handleRestoreBackup() {
    if (!restoreTarget) return;
    try {
      const res = await apiFetch<{ message: string }>(`/api/admin/backups/${restoreTarget.id}/restore`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      pushToast('success', res.message);
      setRestoreTarget(null);
      loadData();
    } catch (err: unknown) {
      pushToast('error', err instanceof Error ? err.message : 'Gagal memulihkan backup.');
    }
  }

  return (
    <div className="space-y-6">
      {tab === 'dashboard' && dash && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <StatCard label="Total Siswa" value={dash.stats.totalStudents} subtext="Peserta didik terdaftar" accent="blue" />
            <StatCard label="Guru & Pengawas" value={dash.stats.totalTeachers} subtext="Akun pengajar aktif" accent="gold" />
            <StatCard label="Kelas & Mapel" value={`${dash.stats.totalClasses} / ${dash.stats.totalSubjects}`} subtext="Struktur akademik" accent="slate" />
            <StatCard
              label="Status Ujian"
              value={dash.stats.totalExams}
              subtext={`${dash.stats.activeExams} aktif · ${dash.stats.upcomingExams} mendatang · ${dash.stats.closedExams} selesai`}
              accent="emerald"
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <h3 className="text-base font-bold text-slate-900 mb-4">Rata-Rata Nilai per Mata Pelajaran</h3>
              {dash.scoreBySubject.length === 0 ? (
                <div className="h-60 flex items-center justify-center text-sm text-slate-400">Belum ada data nilai ujian.</div>
              ) : (
                <ChartPanel
                  type="bar"
                  labels={dash.scoreBySubject.map((s) => s.subject_name)}
                  datasets={[
                    {
                      label: 'Rata-rata Nilai',
                      data: dash.scoreBySubject.map((s) => Number(s.avg_score)),
                      backgroundColor: '#0F2D6B',
                    },
                  ]}
                />
              )}
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <h3 className="text-base font-bold text-slate-900 mb-4">Distribusi Capaian Nilai</h3>
              <ChartPanel
                type="doughnut"
                labels={['85–100 (Sangat Baik)', '75–84 (Tuntas)', '60–74 (Perlu Perbaikan)', '< 60 (Remedial)']}
                datasets={[
                  {
                    label: 'Jumlah Hasil',
                    data: [
                      Number(dash.scoreDistribution?.s_85_100 || 0),
                      Number(dash.scoreDistribution?.s_75_84 || 0),
                      Number(dash.scoreDistribution?.s_60_74 || 0),
                      Number(dash.scoreDistribution?.s_lt_60 || 0),
                    ],
                    backgroundColor: ['#16A34A', '#1D4ED8', '#EAB308', '#DC2626'],
                  },
                ]}
              />
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <h3 className="text-base font-bold text-slate-900 pb-3 border-b border-slate-100">Aktivitas Sistem Terbaru</h3>
            {dash.recentActivities.length === 0 ? (
              <div className="py-6 text-center text-sm text-slate-500">Belum ada aktivitas tercatat.</div>
            ) : (
              <div className="divide-y divide-slate-100 mt-1">
                {dash.recentActivities.map((a) => (
                  <div key={String(a.id)} className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div>
                      <span className="font-semibold text-slate-900">{String(a.username || 'Sistem')}</span>
                      <span className="text-slate-500"> ({String(a.role_code || '-')}) · </span>
                      <span className="font-mono font-semibold text-blue-800">{String(a.action_type)}</span>
                      <span className="text-slate-600"> — {String(a.details || '')}</span>
                    </div>
                    <span className="font-mono text-slate-400">{String(a.created_at)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}

      {tab === 'guru' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={teacherSearch}
                  onChange={(e) => setTeacherSearch(e.target.value)}
                  placeholder="Cari nama, username, NIP..."
                  className="rounded-lg border border-slate-300 pl-9 pr-3 py-2 text-sm"
                />
              </div>
              <select
                value={teacherStatusFilter}
                onChange={(e) => setTeacherStatusFilter(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
              >
                <option value="">Semua Status</option>
                <option value="active">Aktif</option>
                <option value="inactive">Nonaktif</option>
              </select>
            </div>
            <button
              onClick={() => setTeacherModal({ open: true, item: null })}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0F2D6B] text-white text-sm font-semibold"
            >
              <Plus className="w-4 h-4" />
              Tambah Guru/Pengawas
            </button>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 text-xs text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Nama & NIP</th>
                    <th className="px-4 py-3 font-semibold">Username / Email</th>
                    <th className="px-4 py-3 font-semibold">Bidang</th>
                    <th className="px-4 py-3 font-semibold">Status</th>
                    <th className="px-4 py-3 font-semibold text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {teachers.map((t) => (
                    <tr key={String(t.teacher_id)} className="hover:bg-slate-50">
                      <td className="px-4 py-3">
                        <div className="font-semibold text-slate-900">{String(t.full_name)}</div>
                        <div className="text-xs font-mono text-slate-500">NIP: {String(t.nip || '-')}</div>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-700">
                        <div>{String(t.username)}</div>
                        <div className="text-slate-500">{String(t.email || '-')}</div>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-700">{String(t.specialization || '-')}</td>
                      <td className="px-4 py-3 text-xs font-semibold">
                        <span className={t.status === 'active' ? 'text-emerald-700' : 'text-red-600'}>
                          {t.status === 'active' ? 'Aktif' : 'Nonaktif'}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            onClick={() => setTeacherModal({ open: true, item: t })}
                            className="p-1.5 rounded border border-slate-200 hover:bg-slate-100"
                            title="Edit"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => setResetPassTarget({ type: 'teachers', id: Number(t.teacher_id), name: String(t.full_name) })}
                            className="p-1.5 rounded border border-slate-200 text-amber-700 hover:bg-amber-50"
                            title="Reset Password"
                          >
                            <KeyRound className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() =>
                              setDeleteConfirm({
                                url: `/api/admin/teachers/${t.teacher_id}`,
                                title: 'Hapus Guru/Pengawas',
                                message: `Hapus akun "${String(t.full_name)}"?`,
                              })
                            }
                            className="p-1.5 rounded border border-red-200 text-red-600 hover:bg-red-50"
                            title="Hapus"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'siswa' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={studentSearch}
                  onChange={(e) => setStudentSearch(e.target.value)}
                  placeholder="Cari NIS atau nama siswa..."
                  className="rounded-lg border border-slate-300 pl-9 pr-3 py-2 text-sm"
                />
              </div>
              <select
                value={studentClassFilter}
                onChange={(e) => setStudentClassFilter(Number(e.target.value))}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
              >
                <option value={0}>Semua Kelas</option>
                {classes.map((c) => (
                  <option key={String(c.id)} value={String(c.id)}>
                    {String(c.name)}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                Import CSV
                <input type="file" accept=".csv" onChange={handleImportStudentsCsv} className="hidden" />
              </label>
              <button
                onClick={() =>
                  exportToCsv(
                    `data-siswa-smk-patriot-1-${Date.now()}.csv`,
                    ['NIS', 'Nama Lengkap', 'Username', 'JK', 'Kelas', 'Jurusan', 'Tahun Ajaran', 'Status'],
                    students.map((s) => [
                      String(s.nis),
                      String(s.full_name),
                      String(s.username),
                      String(s.gender),
                      String(s.class_name),
                      String(s.department_code),
                      String(s.academic_year_name),
                      String(s.status),
                    ])
                  )
                }
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold"
              >
                <Download className="w-3.5 h-3.5" />
                Export CSV
              </button>
              <button
                onClick={() => setStudentModal({ open: true, item: null })}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0F2D6B] text-white text-xs font-semibold"
              >
                <Plus className="w-4 h-4" />
                Tambah Siswa
              </button>
            </div>
          </div>

          <div className="text-xs text-slate-500">
            Format kolom Import CSV: <span className="font-mono">nis,full_name,username,password,gender,class_name,department_code,academic_year</span>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 text-xs text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-3 font-semibold">NIS</th>
                    <th className="px-4 py-3 font-semibold">Nama Lengkap</th>
                    <th className="px-4 py-3 font-semibold">Kelas & Jurusan</th>
                    <th className="px-4 py-3 font-semibold">Status</th>
                    <th className="px-4 py-3 font-semibold text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {students.map((s) => (
                    <tr key={String(s.student_id)} className="hover:bg-slate-50">
                      <td className="px-4 py-3 font-mono text-xs font-bold text-slate-900">{String(s.nis)}</td>
                      <td className="px-4 py-3">
                        <div className="font-semibold text-slate-900">{String(s.full_name)}</div>
                        <div className="text-xs text-slate-500">@{String(s.username)} · {s.gender === 'P' ? 'Perempuan' : 'Laki-laki'}</div>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-700">
                        {String(s.class_name)} · {String(s.department_code)}
                      </td>
                      <td className="px-4 py-3 text-xs font-semibold">
                        <span className={s.status === 'active' ? 'text-emerald-700' : 'text-red-600'}>
                          {s.status === 'active' ? 'Aktif' : 'Nonaktif'}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button onClick={() => setStudentModal({ open: true, item: s })} className="p-1.5 rounded border border-slate-200 hover:bg-slate-100" title="Edit">
                            <Edit3 className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => setResetPassTarget({ type: 'students', id: Number(s.student_id), name: String(s.full_name) })}
                            className="p-1.5 rounded border border-slate-200 text-amber-700 hover:bg-amber-50"
                            title="Reset Password"
                          >
                            <KeyRound className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() =>
                              setDeleteConfirm({
                                url: `/api/admin/students/${s.student_id}`,
                                title: 'Hapus Siswa',
                                message: `Hapus siswa "${String(s.full_name)}" (NIS ${String(s.nis)})?`,
                              })
                            }
                            className="p-1.5 rounded border border-red-200 text-red-600 hover:bg-red-50"
                            title="Hapus"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'kelas' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-slate-900">Manajemen Kelas</h2>
            <button onClick={() => setClassModal({ open: true, item: null })} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0F2D6B] text-white text-sm font-semibold">
              <Plus className="w-4 h-4" />
              Tambah Kelas
            </button>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-xs text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="px-4 py-3 font-semibold">Nama Kelas</th>
                  <th className="px-4 py-3 font-semibold">Tingkat</th>
                  <th className="px-4 py-3 font-semibold">Jurusan</th>
                  <th className="px-4 py-3 font-semibold text-right">Jumlah Siswa</th>
                  <th className="px-4 py-3 font-semibold text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {classes.map((c) => (
                  <tr key={String(c.id)}>
                    <td className="px-4 py-3 font-semibold text-slate-900">{String(c.name)}</td>
                    <td className="px-4 py-3 text-slate-700">{String(c.grade_level)}</td>
                    <td className="px-4 py-3 text-slate-700">{String(c.department_code)} — {String(c.department_name)}</td>
                    <td className="px-4 py-3 text-right tabular-nums font-semibold">{String(c.student_count)}</td>
                    <td className="px-4 py-3 text-right">
                      <button onClick={() => setClassModal({ open: true, item: c })} className="p-1.5 rounded border border-slate-200 mr-1">
                        <Edit3 className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => setDeleteConfirm({ url: `/api/admin/classes/${c.id}`, title: 'Hapus Kelas', message: `Hapus kelas "${String(c.name)}"?` })}
                        className="p-1.5 rounded border border-red-200 text-red-600"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'jurusan' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-slate-900">Manajemen Jurusan / Kompetensi Keahlian</h2>
            <button onClick={() => setDeptModal({ open: true, item: null })} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0F2D6B] text-white text-sm font-semibold">
              <Plus className="w-4 h-4" />
              Tambah Jurusan
            </button>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-xs text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="px-4 py-3 font-semibold">Kode</th>
                  <th className="px-4 py-3 font-semibold">Nama Jurusan</th>
                  <th className="px-4 py-3 font-semibold text-right">Kelas / Siswa</th>
                  <th className="px-4 py-3 font-semibold text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {departments.map((d) => (
                  <tr key={String(d.id)}>
                    <td className="px-4 py-3 font-mono font-bold text-[#0F2D6B]">{String(d.code)}</td>
                    <td className="px-4 py-3 font-semibold text-slate-900">{String(d.name)}</td>
                    <td className="px-4 py-3 text-right tabular-nums text-xs">{String(d.class_count)} kelas · {String(d.student_count)} siswa</td>
                    <td className="px-4 py-3 text-right">
                      <button onClick={() => setDeptModal({ open: true, item: d })} className="p-1.5 rounded border border-slate-200 mr-1">
                        <Edit3 className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => setDeleteConfirm({ url: `/api/admin/departments/${d.id}`, title: 'Hapus Jurusan', message: `Hapus jurusan "${String(d.code)}"?` })}
                        className="p-1.5 rounded border border-red-200 text-red-600"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'mapel' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-slate-900">Manajemen Mata Pelajaran</h2>
            <button onClick={() => setSubjectModal({ open: true, item: null })} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0F2D6B] text-white text-sm font-semibold">
              <Plus className="w-4 h-4" />
              Tambah Mata Pelajaran
            </button>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-xs text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="px-4 py-3 font-semibold">Kode</th>
                  <th className="px-4 py-3 font-semibold">Mata Pelajaran</th>
                  <th className="px-4 py-3 font-semibold">Guru Pengampu</th>
                  <th className="px-4 py-3 font-semibold">Kelas / Jurusan</th>
                  <th className="px-4 py-3 font-semibold text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {subjects.map((s) => (
                  <tr key={String(s.id)}>
                    <td className="px-4 py-3 font-mono font-bold text-xs text-[#0F2D6B]">{String(s.code)}</td>
                    <td className="px-4 py-3 font-semibold text-slate-900">{String(s.name)}</td>
                    <td className="px-4 py-3 text-xs text-slate-700">{String(s.teacher_name || '-')}</td>
                    <td className="px-4 py-3 text-xs text-slate-700">{String(s.class_name || 'Umum')} · {String(s.department_code || 'Semua')}</td>
                    <td className="px-4 py-3 text-right">
                      <button onClick={() => setSubjectModal({ open: true, item: s })} className="p-1.5 rounded border border-slate-200 mr-1">
                        <Edit3 className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => setDeleteConfirm({ url: `/api/admin/subjects/${s.id}`, title: 'Hapus Mata Pelajaran', message: `Hapus mapel "${String(s.name)}"?` })}
                        className="p-1.5 rounded border border-red-200 text-red-600"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {(tab === 'tahun-ajaran' || tab === 'semester') && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <h3 className="text-base font-bold text-slate-900">Tahun Ajaran</h3>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await apiFetch('/api/admin/academic-years', { method: 'POST', body: JSON.stringify({ name: newYearName, is_active: true }) });
                setNewYearName('');
                pushToast('success', 'Tahun ajaran ditambahkan.');
                loadData();
              }}
              className="flex gap-2"
            >
              <input
                type="text"
                required
                value={newYearName}
                onChange={(e) => setNewYearName(e.target.value)}
                placeholder="Contoh: 2027/2028"
                className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <button type="submit" className="px-4 py-2 rounded-lg bg-[#0F2D6B] text-white text-sm font-semibold">
                Tambah
              </button>
            </form>
            <div className="divide-y divide-slate-100">
              {academicYears.map((y) => (
                <div key={String(y.id)} className="py-2.5 flex items-center justify-between text-sm">
                  <span className="font-semibold">{String(y.name)}</span>
                  {Number(y.is_active) === 1 ? (
                    <span className="text-xs font-bold text-emerald-700">Aktif</span>
                  ) : (
                    <button
                      onClick={async () => {
                        await apiFetch(`/api/admin/academic-years/${y.id}/activate`, { method: 'POST', body: JSON.stringify({}) });
                        loadData();
                      }}
                      className="text-xs font-semibold text-blue-700 hover:underline"
                    >
                      Aktifkan
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <h3 className="text-base font-bold text-slate-900">Semester</h3>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await apiFetch('/api/admin/semesters', {
                  method: 'POST',
                  body: JSON.stringify({ academic_year_id: newSemYearId, name: newSemName, is_active: true }),
                });
                setNewSemName('');
                pushToast('success', 'Semester ditambahkan.');
                loadData();
              }}
              className="flex gap-2"
            >
              <select
                value={newSemYearId}
                onChange={(e) => setNewSemYearId(Number(e.target.value))}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
              >
                {academicYears.map((y) => (
                  <option key={String(y.id)} value={String(y.id)}>
                    {String(y.name)}
                  </option>
                ))}
              </select>
              <input
                type="text"
                required
                value={newSemName}
                onChange={(e) => setNewSemName(e.target.value)}
                placeholder="Ganjil / Genap"
                className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <button type="submit" className="px-4 py-2 rounded-lg bg-[#0F2D6B] text-white text-sm font-semibold">
                Tambah
              </button>
            </form>
            <div className="divide-y divide-slate-100">
              {semesters.map((s) => (
                <div key={String(s.id)} className="py-2.5 flex items-center justify-between text-sm">
                  <span>
                    <strong className="text-slate-900">{String(s.name)}</strong> · {String(s.academic_year_name)}
                  </span>
                  {Number(s.is_active) === 1 ? (
                    <span className="text-xs font-bold text-emerald-700">Aktif</span>
                  ) : (
                    <button
                      onClick={async () => {
                        await apiFetch(`/api/admin/semesters/${s.id}/activate`, { method: 'POST', body: JSON.stringify({}) });
                        loadData();
                      }}
                      className="text-xs font-semibold text-blue-700 hover:underline"
                    >
                      Aktifkan
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {tab === 'security-logs' && (
        <div className="space-y-6">
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200">
              <h3 className="text-base font-bold text-slate-900">Security Events Ujian & Sesi</h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Waktu</th>
                    <th className="px-4 py-3 font-semibold">Pengguna</th>
                    <th className="px-4 py-3 font-semibold">Ujian</th>
                    <th className="px-4 py-3 font-semibold">Kejadian</th>
                    <th className="px-4 py-3 font-semibold">Status Pemeriksaan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {secLogs.events.map((ev) => (
                    <tr key={String(ev.id)}>
                      <td className="px-4 py-2.5 font-mono text-slate-500">{String(ev.created_at)}</td>
                      <td className="px-4 py-2.5 font-semibold text-slate-900">{String(ev.full_name)}</td>
                      <td className="px-4 py-2.5 text-slate-700">{String(ev.exam_title || '-')}</td>
                      <td className="px-4 py-2.5">
                        <span className="font-mono font-semibold text-amber-800">{String(ev.event_type)}</span> — {String(ev.details)}
                      </td>
                      <td className="px-4 py-2.5 font-semibold">{String(ev.review_status)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200">
              <h3 className="text-base font-bold text-slate-900">Riwayat Login Pengguna</h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Waktu</th>
                    <th className="px-4 py-3 font-semibold">Username Dicoba</th>
                    <th className="px-4 py-3 font-semibold">IP Address</th>
                    <th className="px-4 py-3 font-semibold">Hasil</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {secLogs.loginHistory.map((lh) => (
                    <tr key={String(lh.id)}>
                      <td className="px-4 py-2.5 font-mono text-slate-500">{String(lh.created_at)}</td>
                      <td className="px-4 py-2.5 font-semibold">{String(lh.username_attempted)}</td>
                      <td className="px-4 py-2.5 font-mono">{String(lh.ip_address)}</td>
                      <td className="px-4 py-2.5 font-semibold">
                        <span className={Number(lh.success) === 1 ? 'text-emerald-700' : 'text-red-600'}>
                          {Number(lh.success) === 1 ? 'Berhasil' : `Gagal (${String(lh.failure_reason || '-')})`}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'audit-logs' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4 flex items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-900">Audit Logs Sistem (Immutable)</h2>
              <p className="text-xs text-slate-500">Seluruh tindakan penting tercatat otomatis dan tidak dapat diubah.</p>
            </div>
            <input
              type="text"
              value={auditFilter}
              onChange={(e) => setAuditFilter(e.target.value)}
              placeholder="Filter jenis tindakan..."
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Timestamp Server</th>
                    <th className="px-4 py-3 font-semibold">Pengguna / Role</th>
                    <th className="px-4 py-3 font-semibold">Tindakan</th>
                    <th className="px-4 py-3 font-semibold">Detail</th>
                    <th className="px-4 py-3 font-semibold">IP</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {auditLogs.map((l) => (
                    <tr key={String(l.id)}>
                      <td className="px-4 py-2.5 font-mono text-slate-500 whitespace-nowrap">{String(l.created_at)}</td>
                      <td className="px-4 py-2.5">
                        <span className="font-semibold text-slate-900">{String(l.username || '-')}</span> · {String(l.role_code || '-')}
                      </td>
                      <td className="px-4 py-2.5 font-mono font-bold text-[#0F2D6B]">{String(l.action_type)}</td>
                      <td className="px-4 py-2.5 text-slate-700">{String(l.details || '-')}</td>
                      <td className="px-4 py-2.5 font-mono text-slate-500">{String(l.ip_address || '-')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'pengaturan' && (
        <div className="space-y-6">
          {/* Official School Logo & PHP/MySQL Deployment Package Card */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
              <h3 className="text-base font-bold text-slate-900">Logo Resmi Sekolah</h3>
              <div className="flex items-center gap-4">
                <SchoolLogo logoUrl={branding.logoUrl} schoolName={branding.schoolName} size="lg" />
                <div className="text-xs text-slate-600 space-y-1.5">
                  <p>Unggah file logo asli sekolah (PNG/JPG/WEBP, maks 2 MB) tanpa mengubah bentuk atau tulisan logo.</p>
                  <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#0F2D6B] text-white font-semibold cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    Unggah File Logo Asli
                    <input type="file" accept="image/png,image/jpeg,image/webp" onChange={handleUploadLogo} className="hidden" />
                  </label>
                </div>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <FileArchive className="w-5 h-5 text-[#0F2D6B]" />
                Paket Lengkap PHP 8.2 & MySQL (InfinityFree)
              </h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                Unduh arsip ZIP lengkap berisi seluruh source code PHP 8.2 modular, PDO MySQL schema (26 tabel), installer bootstrap, .htaccess, pengujian, dan panduan deployment shared hosting InfinityFree.
              </p>
              {pkgInfo?.available ? (
                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <span className="text-xs font-mono text-slate-500">
                    {pkgInfo.filename} ({(pkgInfo.size / 1024).toFixed(1)} KB)
                  </span>
                  <DownloadProjectZipButton variant="primary" />
                </div>
              ) : (
                <div className="text-xs text-amber-700">Paket ZIP sedang disiapkan.</div>
              )}
            </div>
          </div>

          <form onSubmit={handleSaveSettings} className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <h3 className="text-base font-bold text-slate-900 pb-3 border-b border-slate-100">Konfigurasi Identitas, Ambang Peringatan & Sesi</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Sekolah</label>
                <input
                  type="text"
                  value={settings.school_name || ''}
                  onChange={(e) => setSettings({ ...settings, school_name: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">NPSN</label>
                <input
                  type="text"
                  value={settings.school_npsn || ''}
                  onChange={(e) => setSettings({ ...settings, school_npsn: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Alamat Sekolah</label>
                <input
                  type="text"
                  value={settings.school_address || ''}
                  onChange={(e) => setSettings({ ...settings, school_address: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Batas Kejadian: PERINGATAN</label>
                <input
                  type="number"
                  min={1}
                  value={settings.warning_threshold_1 || '1'}
                  onChange={(e) => setSettings({ ...settings, warning_threshold_1: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Batas Kejadian: PERLU PERHATIAN</label>
                <input
                  type="number"
                  min={2}
                  value={settings.warning_threshold_2 || '2'}
                  onChange={(e) => setSettings({ ...settings, warning_threshold_2: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Batas Kejadian: PERIKSA PENGAWAS</label>
                <input
                  type="number"
                  min={3}
                  value={settings.warning_threshold_3 || '3'}
                  onChange={(e) => setSettings({ ...settings, warning_threshold_3: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Interval Polling Monitoring (Detik)</label>
                <input
                  type="number"
                  min={3}
                  max={60}
                  value={settings.polling_interval_sec || '5'}
                  onChange={(e) => setSettings({ ...settings, polling_interval_sec: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Timeout Sesi Login (Menit)</label>
                <input
                  type="number"
                  min={15}
                  value={settings.session_timeout_minutes || '180'}
                  onChange={(e) => setSettings({ ...settings, session_timeout_minutes: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Teks Peraturan Ujian (Ditampilkan Sebelum Siswa Mulai)</label>
              <textarea
                rows={4}
                value={settings.exam_rules_text || ''}
                onChange={(e) => setSettings({ ...settings, exam_rules_text: e.target.value })}
                className="w-full rounded-lg border border-slate-300 p-3 text-sm"
              />
            </div>

            <div className="flex justify-end">
              <button type="submit" className="px-4 py-2 rounded-lg bg-[#0F2D6B] text-white text-sm font-semibold">
                Simpan Pengaturan
              </button>
            </div>
          </form>

          {/* Announcements */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <h3 className="text-base font-bold text-slate-900">Pengumuman Portal Siswa</h3>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await apiFetch('/api/admin/announcements', {
                  method: 'POST',
                  body: JSON.stringify({ title: annTitle, content: annContent, target_role: 'ALL' }),
                });
                setAnnTitle('');
                setAnnContent('');
                pushToast('success', 'Pengumuman dipublikasikan.');
                loadData();
              }}
              className="space-y-3"
            >
              <input
                type="text"
                required
                value={annTitle}
                onChange={(e) => setAnnTitle(e.target.value)}
                placeholder="Judul pengumuman"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <textarea
                required
                rows={2}
                value={annContent}
                onChange={(e) => setAnnContent(e.target.value)}
                placeholder="Isi pengumuman untuk siswa dan guru..."
                className="w-full rounded-lg border border-slate-300 p-2.5 text-sm"
              />
              <button type="submit" className="px-4 py-2 rounded-lg bg-[#0F2D6B] text-white text-xs font-semibold">
                Terbitkan Pengumuman
              </button>
            </form>
            <div className="divide-y divide-slate-100">
              {announcements.map((a) => (
                <div key={String(a.id)} className="py-2.5 flex items-start justify-between gap-3 text-xs">
                  <div>
                    <div className="font-bold text-slate-900">{String(a.title)}</div>
                    <div className="text-slate-600 mt-0.5">{String(a.content)}</div>
                  </div>
                  <button
                    onClick={async () => {
                      await apiFetch(`/api/admin/announcements/${a.id}`, { method: 'DELETE' });
                      loadData();
                    }}
                    className="text-red-600 hover:underline font-semibold"
                  >
                    Hapus
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {tab === 'backup' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-bold text-slate-900">Backup & Pemulihan Database</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                File backup disimpan di direktori privat server (di luar URL publik) dan hanya dapat diakses oleh SUPER_ADMIN.
              </p>
            </div>
            <button onClick={handleCreateBackup} className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#0F2D6B] text-white text-sm font-semibold">
              <Archive className="w-4 h-4 text-[#FACC15]" />
              Buat Backup Sekarang
            </button>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            {backups.length === 0 ? (
              <EmptyState title="Belum Ada Backup" description="Klik tombol Buat Backup Sekarang untuk mencadangkan seluruh database sistem." />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="bg-slate-50 text-xs text-slate-600 border-b border-slate-200">
                    <tr>
                      <th className="px-4 py-3 font-semibold">Nama File</th>
                      <th className="px-4 py-3 font-semibold text-right">Ukuran</th>
                      <th className="px-4 py-3 font-semibold">Status</th>
                      <th className="px-4 py-3 font-semibold">Pembuat</th>
                      <th className="px-4 py-3 font-semibold">Waktu</th>
                      <th className="px-4 py-3 font-semibold text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {backups.map((b) => (
                      <tr key={String(b.id)}>
                        <td className="px-4 py-3 font-mono text-xs font-semibold text-slate-900">{String(b.filename)}</td>
                        <td className="px-4 py-3 text-right font-mono text-xs">{(Number(b.file_size) / 1024).toFixed(1)} KB</td>
                        <td className="px-4 py-3 text-xs font-semibold text-emerald-700">{String(b.status)}</td>
                        <td className="px-4 py-3 text-xs">{String(b.creator_name || b.creator_username || '-')}</td>
                        <td className="px-4 py-3 font-mono text-xs text-slate-500">{String(b.created_at)}</td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-2">
                            <a
                              href={`/api/admin/backups/${b.id}/download`}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-slate-300 text-xs font-semibold hover:bg-slate-50"
                            >
                              <Download className="w-3.5 h-3.5" />
                              Unduh
                            </a>
                            <button
                              onClick={() => setRestoreTarget(b)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-amber-300 text-amber-800 bg-amber-50 hover:bg-amber-100 text-xs font-semibold"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              Pulihkan
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Teacher Modal */}
      <TeacherFormModal
        open={teacherModal.open}
        item={teacherModal.item}
        onClose={() => setTeacherModal({ open: false, item: null })}
        onSaved={() => {
          setTeacherModal({ open: false, item: null });
          loadData();
        }}
      />

      {/* Student Modal */}
      <StudentFormModal
        open={studentModal.open}
        item={studentModal.item}
        classes={classes}
        departments={departments}
        academicYears={academicYears}
        onClose={() => setStudentModal({ open: false, item: null })}
        onSaved={() => {
          setStudentModal({ open: false, item: null });
          loadData();
        }}
      />

      {/* Class Modal */}
      <ClassFormModal
        open={classModal.open}
        item={classModal.item}
        departments={departments}
        academicYears={academicYears}
        onClose={() => setClassModal({ open: false, item: null })}
        onSaved={() => {
          setClassModal({ open: false, item: null });
          loadData();
        }}
      />

      {/* Department Modal */}
      <DepartmentFormModal
        open={deptModal.open}
        item={deptModal.item}
        onClose={() => setDeptModal({ open: false, item: null })}
        onSaved={() => {
          setDeptModal({ open: false, item: null });
          loadData();
        }}
      />

      {/* Subject Modal */}
      <SubjectFormModal
        open={subjectModal.open}
        item={subjectModal.item}
        teachers={teachers}
        classes={classes}
        departments={departments}
        onClose={() => setSubjectModal({ open: false, item: null })}
        onSaved={() => {
          setSubjectModal({ open: false, item: null });
          loadData();
        }}
      />

      {/* Reset Password Modal */}
      <Modal open={Boolean(resetPassTarget)} onClose={() => setResetPassTarget(null)} title={`Reset Password — ${resetPassTarget?.name}`}>
        <form onSubmit={handleResetPassword} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Password Baru (Minimal 6 Karakter)</label>
            <input
              type="password"
              required
              minLength={6}
              value={newPassVal}
              onChange={(e) => setNewPassVal(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setResetPassTarget(null)} className="px-4 py-2 rounded-lg border border-slate-300 text-sm">
              Batal
            </button>
            <button type="submit" className="px-4 py-2 rounded-lg bg-[#0F2D6B] text-white text-sm font-semibold">
              Simpan Password Baru
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmModal
        open={Boolean(deleteConfirm)}
        title={deleteConfirm?.title || 'Konfirmasi Hapus'}
        message={deleteConfirm?.message || ''}
        confirmLabel="Hapus"
        onCancel={() => setDeleteConfirm(null)}
        onConfirm={handleConfirmDelete}
      />

      <ConfirmModal
        open={Boolean(restoreTarget)}
        title="Konfirmasi Pemulihan Database"
        message={`Pulihkan seluruh database dari "${String(restoreTarget?.filename || '')}"? Snapshot keamanan kondisi saat ini akan dibuat otomatis sebelum pemulihan.`}
        confirmLabel="Ya, Pulihkan Database"
        danger={true}
        onCancel={() => setRestoreTarget(null)}
        onConfirm={handleRestoreBackup}
      />
    </div>
  );
}

// ==================== ADMIN CRUD MODALS ====================
function TeacherFormModal({
  open,
  item,
  onClose,
  onSaved,
}: {
  open: boolean;
  item: Record<string, unknown> | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { pushToast } = useToast();
  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [nip, setNip] = useState('');
  const [phone, setPhone] = useState('');
  const [spec, setSpec] = useState('');
  const [status, setStatus] = useState<'active' | 'inactive'>('active');

  useEffect(() => {
    if (!open) return;
    if (item) {
      setFullName(String(item.full_name || ''));
      setUsername(String(item.username || ''));
      setEmail(String(item.email || ''));
      setPassword('');
      setNip(String(item.nip || ''));
      setPhone(String(item.phone || ''));
      setSpec(String(item.specialization || ''));
      setStatus(item.status === 'inactive' ? 'inactive' : 'active');
    } else {
      setFullName('');
      setUsername('');
      setEmail('');
      setPassword('');
      setNip('');
      setPhone('');
      setSpec('');
      setStatus('active');
    }
  }, [open, item]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    try {
      if (item) {
        await apiFetch(`/api/admin/teachers/${item.teacher_id}`, {
          method: 'PUT',
          body: JSON.stringify({ full_name: fullName, username, email, nip, phone, specialization: spec, status }),
        });
        pushToast('success', 'Data guru diperbarui.');
      } else {
        await apiFetch('/api/admin/teachers', {
          method: 'POST',
          body: JSON.stringify({ full_name: fullName, username, email, password, nip, phone, specialization: spec }),
        });
        pushToast('success', 'Guru berhasil ditambahkan.');
      }
      onSaved();
    } catch (err: unknown) {
      pushToast('error', err instanceof Error ? err.message : 'Gagal menyimpan guru.');
    }
  }

  return (
    <Modal open={open} onClose={onClose} title={item ? 'Edit Guru / Pengawas' : 'Tambah Guru / Pengawas'}>
      <form onSubmit={submit} className="space-y-3">
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Lengkap</label>
          <input required type="text" value={fullName} onChange={(e) => setFullName(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Username</label>
            <input required type="text" value={username} onChange={(e) => setUsername(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Email</label>
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          </div>
        </div>
        {!item && (
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Password Awal (Min 6)</label>
            <input required minLength={6} type="password" value={password} onChange={(e) => setPassword(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          </div>
        )}
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">NIP / NUPTK</label>
            <input type="text" value={nip} onChange={(e) => setNip(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">No. HP</label>
            <input type="text" value={phone} onChange={(e) => setPhone(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Bidang / Mapel</label>
            <input type="text" value={spec} onChange={(e) => setSpec(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          </div>
          {item && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Status Akun</label>
              <select value={status} onChange={(e) => setStatus(e.target.value as 'active' | 'inactive')} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white">
                <option value="active">Aktif</option>
                <option value="inactive">Nonaktif</option>
              </select>
            </div>
          )}
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="px-4 py-2 rounded-lg border border-slate-300 text-sm">Batal</button>
          <button type="submit" className="px-4 py-2 rounded-lg bg-[#0F2D6B] text-white text-sm font-semibold">Simpan</button>
        </div>
      </form>
    </Modal>
  );
}

function StudentFormModal({
  open,
  item,
  classes,
  departments,
  academicYears,
  onClose,
  onSaved,
}: {
  open: boolean;
  item: Record<string, unknown> | null;
  classes: Array<Record<string, unknown>>;
  departments: Array<Record<string, unknown>>;
  academicYears: Array<Record<string, unknown>>;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { pushToast } = useToast();
  const [nis, setNis] = useState('');
  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [gender, setGender] = useState<'L' | 'P'>('L');
  const [classId, setClassId] = useState(0);
  const [deptId, setDeptId] = useState(0);
  const [yearId, setYearId] = useState(0);
  const [status, setStatus] = useState<'active' | 'inactive'>('active');

  useEffect(() => {
    if (!open) return;
    if (item) {
      setNis(String(item.nis || ''));
      setFullName(String(item.full_name || ''));
      setUsername(String(item.username || ''));
      setPassword('');
      setGender(item.gender === 'P' ? 'P' : 'L');
      setClassId(Number(item.class_id || 0));
      setDeptId(Number(item.department_id || 0));
      setYearId(Number(item.academic_year_id || 0));
      setStatus(item.status === 'inactive' ? 'inactive' : 'active');
    } else {
      setNis('');
      setFullName('');
      setUsername('');
      setPassword('');
      setGender('L');
      setClassId(Number(classes[0]?.id || 0));
      setDeptId(Number(departments[0]?.id || 0));
      setYearId(Number(academicYears.find((y) => Number(y.is_active) === 1)?.id || academicYears[0]?.id || 0));
      setStatus('active');
    }
  }, [open, item, classes, departments, academicYears]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    try {
      if (item) {
        await apiFetch(`/api/admin/students/${item.student_id}`, {
          method: 'PUT',
          body: JSON.stringify({
            nis,
            full_name: fullName,
            username,
            gender,
            class_id: classId,
            department_id: deptId,
            academic_year_id: yearId,
            status,
          }),
        });
        pushToast('success', 'Data siswa diperbarui.');
      } else {
        await apiFetch('/api/admin/students', {
          method: 'POST',
          body: JSON.stringify({
            nis,
            full_name: fullName,
            username,
            password,
            gender,
            class_id: classId,
            department_id: deptId,
            academic_year_id: yearId,
          }),
        });
        pushToast('success', 'Siswa berhasil ditambahkan.');
      }
      onSaved();
    } catch (err: unknown) {
      pushToast('error', err instanceof Error ? err.message : 'Gagal menyimpan siswa.');
    }
  }

  return (
    <Modal open={open} onClose={onClose} title={item ? 'Edit Data Siswa' : 'Tambah Siswa Baru'}>
      <form onSubmit={submit} className="space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">NIS</label>
            <input required type="text" value={nis} onChange={(e) => setNis(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono" />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Jenis Kelamin</label>
            <select value={gender} onChange={(e) => setGender(e.target.value as 'L' | 'P')} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white">
              <option value="L">Laki-laki</option>
              <option value="P">Perempuan</option>
            </select>
          </div>
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Lengkap</label>
          <input required type="text" value={fullName} onChange={(e) => setFullName(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Username</label>
            <input required type="text" value={username} onChange={(e) => setUsername(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          </div>
          {!item ? (
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Password (Min 6)</label>
              <input required minLength={6} type="password" value={password} onChange={(e) => setPassword(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            </div>
          ) : (
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Status Akun</label>
              <select value={status} onChange={(e) => setStatus(e.target.value as 'active' | 'inactive')} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white">
                <option value="active">Aktif</option>
                <option value="inactive">Nonaktif</option>
              </select>
            </div>
          )}
        </div>
        <div className="grid grid-cols-3 gap-2">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Kelas</label>
            <select required value={classId} onChange={(e) => setClassId(Number(e.target.value))} className="w-full rounded-lg border border-slate-300 px-2 py-2 text-xs bg-white">
              {classes.map((c) => (
                <option key={String(c.id)} value={String(c.id)}>{String(c.name)}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Jurusan</label>
            <select required value={deptId} onChange={(e) => setDeptId(Number(e.target.value))} className="w-full rounded-lg border border-slate-300 px-2 py-2 text-xs bg-white">
              {departments.map((d) => (
                <option key={String(d.id)} value={String(d.id)}>{String(d.code)}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Tahun Ajaran</label>
            <select required value={yearId} onChange={(e) => setYearId(Number(e.target.value))} className="w-full rounded-lg border border-slate-300 px-2 py-2 text-xs bg-white">
              {academicYears.map((y) => (
                <option key={String(y.id)} value={String(y.id)}>{String(y.name)}</option>
              ))}
            </select>
          </div>
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="px-4 py-2 rounded-lg border border-slate-300 text-sm">Batal</button>
          <button type="submit" className="px-4 py-2 rounded-lg bg-[#0F2D6B] text-white text-sm font-semibold">Simpan</button>
        </div>
      </form>
    </Modal>
  );
}

function ClassFormModal({
  open,
  item,
  departments,
  academicYears,
  onClose,
  onSaved,
}: {
  open: boolean;
  item: Record<string, unknown> | null;
  departments: Array<Record<string, unknown>>;
  academicYears: Array<Record<string, unknown>>;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { pushToast } = useToast();
  const [name, setName] = useState('');
  const [grade, setGrade] = useState('XII');
  const [deptId, setDeptId] = useState(0);
  const [yearId, setYearId] = useState(0);

  useEffect(() => {
    if (!open) return;
    if (item) {
      setName(String(item.name || ''));
      setGrade(String(item.grade_level || 'XII'));
      setDeptId(Number(item.department_id || 0));
      setYearId(Number(item.academic_year_id || 0));
    } else {
      setName('');
      setGrade('XII');
      setDeptId(Number(departments[0]?.id || 0));
      setYearId(Number(academicYears[0]?.id || 0));
    }
  }, [open, item, departments, academicYears]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    try {
      const url = item ? `/api/admin/classes/${item.id}` : '/api/admin/classes';
      await apiFetch(url, {
        method: item ? 'PUT' : 'POST',
        body: JSON.stringify({ name, grade_level: grade, department_id: deptId, academic_year_id: yearId || null }),
      });
      pushToast('success', 'Data kelas disimpan.');
      onSaved();
    } catch (err: unknown) {
      pushToast('error', err instanceof Error ? err.message : 'Gagal menyimpan kelas.');
    }
  }

  return (
    <Modal open={open} onClose={onClose} title={item ? 'Edit Kelas' : 'Tambah Kelas'}>
      <form onSubmit={submit} className="space-y-3">
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Kelas</label>
          <input required type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="Contoh: XII TKJ 2" className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Tingkat</label>
            <select value={grade} onChange={(e) => setGrade(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white">
              <option value="X">X</option>
              <option value="XI">XI</option>
              <option value="XII">XII</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Jurusan</label>
            <select required value={deptId} onChange={(e) => setDeptId(Number(e.target.value))} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white">
              {departments.map((d) => (
                <option key={String(d.id)} value={String(d.id)}>{String(d.code)} — {String(d.name)}</option>
              ))}
            </select>
          </div>
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="px-4 py-2 rounded-lg border border-slate-300 text-sm">Batal</button>
          <button type="submit" className="px-4 py-2 rounded-lg bg-[#0F2D6B] text-white text-sm font-semibold">Simpan</button>
        </div>
      </form>
    </Modal>
  );
}

function DepartmentFormModal({
  open,
  item,
  onClose,
  onSaved,
}: {
  open: boolean;
  item: Record<string, unknown> | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { pushToast } = useToast();
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [desc, setDesc] = useState('');

  useEffect(() => {
    if (!open) return;
    setCode(String(item?.code || ''));
    setName(String(item?.name || ''));
    setDesc(String(item?.description || ''));
  }, [open, item]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    try {
      const url = item ? `/api/admin/departments/${item.id}` : '/api/admin/departments';
      await apiFetch(url, {
        method: item ? 'PUT' : 'POST',
        body: JSON.stringify({ code, name, description: desc, status: 'active' }),
      });
      pushToast('success', 'Data jurusan disimpan.');
      onSaved();
    } catch (err: unknown) {
      pushToast('error', err instanceof Error ? err.message : 'Gagal menyimpan jurusan.');
    }
  }

  return (
    <Modal open={open} onClose={onClose} title={item ? 'Edit Jurusan' : 'Tambah Jurusan'}>
      <form onSubmit={submit} className="space-y-3">
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">Kode Jurusan</label>
          <input required type="text" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="Contoh: TKJ" className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono uppercase" />
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Kompetensi Keahlian</label>
          <input required type="text" value={name} onChange={(e) => setName(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">Deskripsi</label>
          <input type="text" value={desc} onChange={(e) => setDesc(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="px-4 py-2 rounded-lg border border-slate-300 text-sm">Batal</button>
          <button type="submit" className="px-4 py-2 rounded-lg bg-[#0F2D6B] text-white text-sm font-semibold">Simpan</button>
        </div>
      </form>
    </Modal>
  );
}

function SubjectFormModal({
  open,
  item,
  teachers,
  classes,
  departments,
  onClose,
  onSaved,
}: {
  open: boolean;
  item: Record<string, unknown> | null;
  teachers: Array<Record<string, unknown>>;
  classes: Array<Record<string, unknown>>;
  departments: Array<Record<string, unknown>>;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { pushToast } = useToast();
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [teacherId, setTeacherId] = useState(0);
  const [classId, setClassId] = useState(0);
  const [deptId, setDeptId] = useState(0);

  useEffect(() => {
    if (!open) return;
    setCode(String(item?.code || ''));
    setName(String(item?.name || ''));
    setTeacherId(Number(item?.teacher_id || 0));
    setClassId(Number(item?.class_id || 0));
    setDeptId(Number(item?.department_id || 0));
  }, [open, item]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    try {
      const url = item ? `/api/admin/subjects/${item.id}` : '/api/admin/subjects';
      await apiFetch(url, {
        method: item ? 'PUT' : 'POST',
        body: JSON.stringify({
          code,
          name,
          teacher_id: teacherId || null,
          class_id: classId || null,
          department_id: deptId || null,
          status: 'active',
        }),
      });
      pushToast('success', 'Mata pelajaran disimpan.');
      onSaved();
    } catch (err: unknown) {
      pushToast('error', err instanceof Error ? err.message : 'Gagal menyimpan mata pelajaran.');
    }
  }

  return (
    <Modal open={open} onClose={onClose} title={item ? 'Edit Mata Pelajaran' : 'Tambah Mata Pelajaran'}>
      <form onSubmit={submit} className="space-y-3">
        <div className="grid grid-cols-3 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Kode Mapel</label>
            <input required type="text" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="AIJ-12" className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono uppercase" />
          </div>
          <div className="col-span-2">
            <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Mata Pelajaran</label>
            <input required type="text" value={name} onChange={(e) => setName(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          </div>
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">Guru Pengampu</label>
          <select value={teacherId} onChange={(e) => setTeacherId(Number(e.target.value))} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white">
            <option value={0}>Pilih Guru Pengampu...</option>
            {teachers.map((t) => (
              <option key={String(t.teacher_id)} value={String(t.teacher_id)}>{String(t.full_name)}</option>
            ))}
          </select>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Kelas (Opsional)</label>
            <select value={classId} onChange={(e) => setClassId(Number(e.target.value))} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white">
              <option value={0}>Lintas Kelas</option>
              {classes.map((c) => (
                <option key={String(c.id)} value={String(c.id)}>{String(c.name)}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Jurusan (Opsional)</label>
            <select value={deptId} onChange={(e) => setDeptId(Number(e.target.value))} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white">
              <option value={0}>Semua Jurusan</option>
              {departments.map((d) => (
                <option key={String(d.id)} value={String(d.id)}>{String(d.code)}</option>
              ))}
            </select>
          </div>
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="px-4 py-2 rounded-lg border border-slate-300 text-sm">Batal</button>
          <button type="submit" className="px-4 py-2 rounded-lg bg-[#0F2D6B] text-white text-sm font-semibold">Simpan</button>
        </div>
      </form>
    </Modal>
  );
}
