import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckSquare,
  Clock,
  Download,
  Edit3,
  Eye,
  FilePlus2,
  ListChecks,
  Plus,
  Printer,
  Radio,
  RefreshCw,
  Search,
  ShieldAlert,
  StopCircle,
  Trash2,
  Upload,
  Users,
} from 'lucide-react';
import { apiFetch, BrandingStatus, CurrentUser, exportToCsv, formatSeconds } from '../lib/api';
import { ConfirmModal, EmptyState, Modal, Pagination, SchoolLogo, StatCard, useToast } from './UI';
import { ProfileSection } from './StudentView';

export type TeacherTab = 'dashboard' | 'bank-soal' | 'ujian' | 'monitoring' | 'hasil' | 'profil';

interface RefData {
  subjects: Array<{ id: number; code: string; name: string; class_name?: string; department_code?: string }>;
  classes: Array<{ id: number; name: string; department_code: string }>;
  departments: Array<{ id: number; code: string; name: string }>;
  teachers: Array<{ id: number; full_name: string }>;
  academicYears: Array<{ id: number; name: string; is_active: number }>;
  semesters: Array<{ id: number; academic_year_id: number; name: string; is_active: number }>;
}

interface QuestionItem {
  id: number;
  subject_id: number;
  subject_name: string;
  subject_code: string;
  category: string;
  question_type: 'multiple_choice' | 'complex_multiple_choice' | 'true_false' | 'essay';
  question_text: string;
  media_url: string | null;
  math_formula: string | null;
  table_json: string | null;
  weight: number;
  internal_explanation: string | null;
  options: Array<{ id: number; option_label: string; option_text: string; is_correct: number }>;
}

interface ExamRow {
  id: number;
  title: string;
  description: string | null;
  subject_id: number;
  subject_name: string;
  class_id: number | null;
  class_name: string | null;
  department_id: number | null;
  department_code: string | null;
  teacher_id: number;
  teacher_name: string;
  duration_minutes: number;
  question_limit: number;
  exam_token: string;
  max_attempts: number;
  shuffle_questions: number;
  shuffle_options: number;
  allow_navigation: number;
  passing_score: number;
  results_published: number;
  status: 'draft' | 'published' | 'active' | 'closed';
  exam_date: string | null;
  start_time: string | null;
  end_time: string | null;
  assigned_question_count: number;
  participant_count: number;
}

export function TeacherView({
  tab,
  user,
  branding,
  onNavigate,
  onUserRefresh,
}: {
  tab: TeacherTab;
  user: CurrentUser;
  branding: BrandingStatus;
  onNavigate: (t: TeacherTab) => void;
  onUserRefresh: () => void;
}) {
  const { pushToast } = useToast();
  const [refs, setRefs] = useState<RefData>({
    subjects: [],
    classes: [],
    departments: [],
    teachers: [],
    academicYears: [],
    semesters: [],
  });

  // Dashboard state
  const [dashStats, setDashStats] = useState({ activeExams: 0, upcomingExams: 0, closedExams: 0, participantCount: 0 });
  const [recentExams, setRecentExams] = useState<ExamRow[]>([]);
  const [recentLogs, setRecentLogs] = useState<Array<Record<string, unknown>>>([]);

  // Bank Soal state
  const [questions, setQuestions] = useState<QuestionItem[]>([]);
  const [qSearch, setQSearch] = useState('');
  const [qSubjectFilter, setQSubjectFilter] = useState(0);
  const [qTypeFilter, setQTypeFilter] = useState('');
  const [qPage, setQPage] = useState(1);
  const [questionModalOpen, setQuestionModalOpen] = useState(false);
  const [editingQuestion, setEditingQuestion] = useState<QuestionItem | null>(null);
  const [deleteQuestionTarget, setDeleteQuestionTarget] = useState<QuestionItem | null>(null);

  // Exam state
  const [exams, setExams] = useState<ExamRow[]>([]);
  const [examModalOpen, setExamModalOpen] = useState(false);
  const [editingExam, setEditingExam] = useState<ExamRow | null>(null);
  const [deleteExamTarget, setDeleteExamTarget] = useState<ExamRow | null>(null);
  const [assignQExam, setAssignQExam] = useState<ExamRow | null>(null);
  const [assignPartExam, setAssignPartExam] = useState<ExamRow | null>(null);

  // Monitoring state
  const [monitorExamId, setMonitorExamId] = useState<number>(0);

  // Results state
  const [results, setResults] = useState<Array<Record<string, unknown>>>([]);
  const [resExamFilter, setResExamFilter] = useState(0);
  const [resClassFilter, setResClassFilter] = useState(0);
  const [resDeptFilter, setResDeptFilter] = useState(0);
  const [resSubjectFilter, setResSubjectFilter] = useState(0);
  const [gradeTarget, setGradeTarget] = useState<{ attemptId: number; studentName: string } | null>(null);
  const [printReportMode, setPrintReportMode] = useState(false);

  const loadReferences = useCallback(async () => {
    try {
      const data = await apiFetch<RefData>('/api/teacher/references');
      setRefs(data);
    } catch {
      // handled per view
    }
  }, []);

  const loadTabData = useCallback(async () => {
    try {
      if (tab === 'dashboard') {
        const d = await apiFetch<{
          stats: { activeExams: number; upcomingExams: number; closedExams: number; participantCount: number };
          recentExams: ExamRow[];
          recentLogs: Array<Record<string, unknown>>;
        }>('/api/teacher/dashboard');
        setDashStats(d.stats);
        setRecentExams(d.recentExams);
        setRecentLogs(d.recentLogs);
      } else if (tab === 'bank-soal') {
        const params = new URLSearchParams();
        if (qSubjectFilter > 0) params.set('subject_id', String(qSubjectFilter));
        if (qTypeFilter) params.set('question_type', qTypeFilter);
        if (qSearch) params.set('search', qSearch);
        const d = await apiFetch<{ questions: QuestionItem[] }>(`/api/teacher/questions?${params.toString()}`);
        setQuestions(d.questions);
      } else if (tab === 'ujian' || tab === 'monitoring') {
        const d = await apiFetch<{ exams: ExamRow[] }>('/api/teacher/exams');
        setExams(d.exams);
        if (tab === 'monitoring' && d.exams.length > 0 && monitorExamId === 0) {
          const active = d.exams.find((e) => e.status === 'active') || d.exams[0];
          setMonitorExamId(active.id);
        }
      } else if (tab === 'hasil') {
        const exRes = await apiFetch<{ exams: ExamRow[] }>('/api/teacher/exams');
        setExams(exRes.exams);
        const params = new URLSearchParams();
        if (resExamFilter > 0) params.set('exam_id', String(resExamFilter));
        if (resClassFilter > 0) params.set('class_id', String(resClassFilter));
        if (resDeptFilter > 0) params.set('department_id', String(resDeptFilter));
        if (resSubjectFilter > 0) params.set('subject_id', String(resSubjectFilter));
        const r = await apiFetch<{ results: Array<Record<string, unknown>> }>(`/api/teacher/results?${params.toString()}`);
        setResults(r.results);
      }
    } catch (err: unknown) {
      pushToast('error', err instanceof Error ? err.message : 'Gagal memuat data.');
    }
  }, [tab, qSubjectFilter, qTypeFilter, qSearch, resExamFilter, resClassFilter, resDeptFilter, resSubjectFilter, monitorExamId, pushToast]);

  useEffect(() => {
    loadReferences();
  }, [loadReferences]);

  useEffect(() => {
    loadTabData();
  }, [loadTabData]);

  async function handleDeleteQuestion() {
    if (!deleteQuestionTarget) return;
    try {
      await apiFetch(`/api/teacher/questions/${deleteQuestionTarget.id}`, { method: 'DELETE' });
      pushToast('success', 'Soal berhasil dihapus.');
      setDeleteQuestionTarget(null);
      loadTabData();
    } catch (err: unknown) {
      pushToast('error', err instanceof Error ? err.message : 'Gagal menghapus soal.');
    }
  }

  async function handleDeleteExam() {
    if (!deleteExamTarget) return;
    try {
      await apiFetch(`/api/teacher/exams/${deleteExamTarget.id}`, { method: 'DELETE' });
      pushToast('success', 'Ujian berhasil dihapus.');
      setDeleteExamTarget(null);
      loadTabData();
    } catch (err: unknown) {
      pushToast('error', err instanceof Error ? err.message : 'Gagal menghapus ujian.');
    }
  }

  function handleExportQuestionsJson() {
    const payload = JSON.stringify(questions, null, 2);
    const blob = new Blob([payload], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `bank-soal-smk-patriot-1-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleImportQuestionsJson(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const defaultSubject = qSubjectFilter || refs.subjects[0]?.id;
    if (!defaultSubject) {
      pushToast('error', 'Pilih atau buat mata pelajaran terlebih dahulu sebelum mengimpor soal.');
      return;
    }
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const list = Array.isArray(parsed) ? parsed : parsed.questions;
      if (!Array.isArray(list)) throw new Error('Format JSON harus berupa array soal.');
      const res = await apiFetch<{ message: string }>('/api/teacher/questions/import', {
        method: 'POST',
        body: JSON.stringify({ subject_id: defaultSubject, questions: list }),
      });
      pushToast('success', res.message);
      loadTabData();
    } catch (err: unknown) {
      pushToast('error', err instanceof Error ? err.message : 'Gagal mengimpor file soal.');
    }
    e.target.value = '';
  }

  async function handleTogglePublish(examId: number, publish: boolean) {
    try {
      const res = await apiFetch<{ message: string }>(`/api/teacher/exams/${examId}/publish-results`, {
        method: 'POST',
        body: JSON.stringify({ publish }),
      });
      pushToast('success', res.message);
      loadTabData();
    } catch (err: unknown) {
      pushToast('error', err instanceof Error ? err.message : 'Gagal mengubah status publikasi.');
    }
  }

  const pagedQuestions = useMemo(() => {
    const start = (qPage - 1) * 10;
    return questions.slice(start, start + 10);
  }, [questions, qPage]);

  return (
    <div className="space-y-6">
      {tab === 'dashboard' && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <StatCard label="Ujian Aktif" value={dashStats.activeExams} subtext="Sedang berlangsung" accent="emerald" />
            <StatCard label="Ujian Mendatang" value={dashStats.upcomingExams} subtext="Draft & dijadwalkan" accent="blue" />
            <StatCard label="Ujian Selesai" value={dashStats.closedExams} subtext="Telah ditutup" accent="slate" />
            <StatCard label="Total Peserta" value={dashStats.participantCount} subtext="Terdaftar pada ujian" accent="gold" />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <h3 className="text-base font-bold text-slate-900">Ujian Terbaru</h3>
                <button onClick={() => onNavigate('ujian')} className="text-xs font-semibold text-blue-700 hover:underline">
                  Kelola Ujian
                </button>
              </div>
              {recentExams.length === 0 ? (
                <div className="py-8 text-center text-sm text-slate-500">Belum ada ujian dibuat.</div>
              ) : (
                <div className="divide-y divide-slate-100 mt-2">
                  {recentExams.map((ex) => (
                    <div key={ex.id} className="py-3 flex items-center justify-between gap-3">
                      <div>
                        <div className="text-sm font-semibold text-slate-900">{ex.title}</div>
                        <div className="text-xs text-slate-500 mt-0.5 tabular-nums">
                          {ex.subject_name} · Token: <span className="font-mono font-bold text-slate-800">{ex.exam_token}</span> · {ex.participant_count} peserta
                        </div>
                      </div>
                      <button
                        onClick={() => {
                          setMonitorExamId(ex.id);
                          onNavigate('monitoring');
                        }}
                        className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                      >
                        Monitor
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <div className="pb-3 border-b border-slate-100">
                <h3 className="text-base font-bold text-slate-900">Aktivitas Terbaru Anda</h3>
              </div>
              {recentLogs.length === 0 ? (
                <div className="py-8 text-center text-sm text-slate-500">Belum ada aktivitas tercatat.</div>
              ) : (
                <div className="divide-y divide-slate-100 mt-2">
                  {recentLogs.map((l) => (
                    <div key={String(l.id)} className="py-2.5 text-xs">
                      <div className="font-semibold text-slate-800">{String(l.action_type)}</div>
                      <div className="text-slate-600 mt-0.5">{String(l.details || '-')}</div>
                      <div className="text-slate-400 font-mono mt-0.5">{String(l.created_at)}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </>
      )}

      {tab === 'bank-soal' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5 flex-1">
              <div className="relative min-w-[200px] flex-1 max-w-xs">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={qSearch}
                  onChange={(e) => {
                    setQSearch(e.target.value);
                    setQPage(1);
                  }}
                  placeholder="Cari isi soal atau kategori..."
                  className="w-full rounded-lg border border-slate-300 pl-9 pr-3 py-2 text-sm"
                />
              </div>
              <select
                value={qSubjectFilter}
                onChange={(e) => {
                  setQSubjectFilter(Number(e.target.value));
                  setQPage(1);
                }}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
              >
                <option value={0}>Semua Mata Pelajaran</option>
                {refs.subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.code} — {s.name}
                  </option>
                ))}
              </select>
              <select
                value={qTypeFilter}
                onChange={(e) => {
                  setQTypeFilter(e.target.value);
                  setQPage(1);
                }}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
              >
                <option value="">Semua Jenis Soal</option>
                <option value="multiple_choice">Pilihan Ganda</option>
                <option value="complex_multiple_choice">Pilihan Ganda Kompleks</option>
                <option value="true_false">Benar / Salah</option>
                <option value="essay">Esai</option>
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                Impor JSON
                <input type="file" accept=".json" onChange={handleImportQuestionsJson} className="hidden" />
              </label>
              <button
                type="button"
                onClick={handleExportQuestionsJson}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700"
              >
                <Download className="w-3.5 h-3.5" />
                Ekspor JSON
              </button>
              <button
                type="button"
                onClick={() => {
                  setEditingQuestion(null);
                  setQuestionModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0F2D6B] hover:bg-blue-900 text-white text-xs font-semibold"
              >
                <Plus className="w-4 h-4" />
                Buat Soal Baru
              </button>
            </div>
          </div>

          {questions.length === 0 ? (
            <EmptyState
              title="Bank Soal Masih Kosong"
              description="Tambahkan butir soal Pilihan Ganda, Pilihan Ganda Kompleks, Benar/Salah, atau Esai untuk digunakan pada ujian."
            />
          ) : (
            <div className="space-y-3">
              {pagedQuestions.map((q) => (
                <div key={q.id} className="bg-white border border-slate-200 rounded-xl p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1 flex-1">
                      <div className="text-xs text-slate-500">
                        {q.subject_code} — {q.subject_name} · {q.category || 'Umum'} ·{' '}
                        <span className="font-semibold text-slate-800">{q.question_type}</span> · Bobot {q.weight}
                      </div>
                      <p className="text-sm font-medium text-slate-900 whitespace-pre-line">{q.question_text}</p>
                      {q.math_formula && (
                        <div className="text-xs font-mono bg-slate-50 border border-slate-200 rounded px-2.5 py-1.5 inline-block">
                          Rumus: {q.math_formula}
                        </div>
                      )}
                      {q.options && q.options.length > 0 && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-2 text-xs">
                          {q.options.map((opt) => (
                            <div
                              key={opt.id}
                              className={`px-2.5 py-1.5 rounded border ${
                                opt.is_correct ? 'border-emerald-300 bg-emerald-50 text-emerald-900 font-semibold' : 'border-slate-200 text-slate-700'
                              }`}
                            >
                              {opt.option_label}. {opt.option_text}
                            </div>
                          ))}
                        </div>
                      )}
                      {q.internal_explanation && (
                        <div className="text-xs text-slate-500 pt-1">
                          Pembahasan internal: <span className="text-slate-700">{q.internal_explanation}</span>
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        onClick={() => {
                          setEditingQuestion(q);
                          setQuestionModalOpen(true);
                        }}
                        className="p-2 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50"
                        title="Edit Soal"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => setDeleteQuestionTarget(q)}
                        className="p-2 rounded-lg border border-red-200 text-red-600 hover:bg-red-50"
                        title="Hapus Soal"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
              <Pagination page={qPage} totalItems={questions.length} pageSize={10} onPageChange={setQPage} />
            </div>
          )}
        </div>
      )}

      {tab === 'ujian' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-slate-900">Manajemen Ujian & Penjadwalan</h2>
            <button
              onClick={() => {
                setEditingExam(null);
                setExamModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0F2D6B] hover:bg-blue-900 text-white text-sm font-semibold"
            >
              <FilePlus2 className="w-4 h-4" />
              Buat Ujian Baru
            </button>
          </div>

          {exams.length === 0 ? (
            <EmptyState title="Belum Ada Ujian" description="Buat jadwal ujian baru, tautkan soal dari Bank Soal, dan tambahkan peserta." />
          ) : (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="bg-slate-50 text-xs text-slate-600 border-b border-slate-200">
                    <tr>
                      <th className="px-4 py-3 font-semibold">Judul Ujian</th>
                      <th className="px-4 py-3 font-semibold">Mapel / Kelas</th>
                      <th className="px-4 py-3 font-semibold">Jadwal & Durasi</th>
                      <th className="px-4 py-3 font-semibold">Token</th>
                      <th className="px-4 py-3 font-semibold text-right">Soal / Peserta</th>
                      <th className="px-4 py-3 font-semibold">Status</th>
                      <th className="px-4 py-3 font-semibold text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {exams.map((ex) => (
                      <tr key={ex.id} className="hover:bg-slate-50">
                        <td className="px-4 py-3">
                          <div className="font-semibold text-slate-900">{ex.title}</div>
                          <div className="text-xs text-slate-500">Pengawas: {ex.teacher_name}</div>
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-700">
                          <div>{ex.subject_name}</div>
                          <div className="text-slate-500">{ex.class_name || 'Lintas Kelas'}</div>
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-700 tabular-nums">
                          <div>{ex.exam_date || 'Fleksibel'}</div>
                          <div className="text-slate-500">
                            {ex.start_time ? `${ex.start_time}–${ex.end_time} · ` : ''}
                            {ex.duration_minutes} menit
                          </div>
                        </td>
                        <td className="px-4 py-3 font-mono font-bold text-xs text-[#0F2D6B]">{ex.exam_token}</td>
                        <td className="px-4 py-3 text-right text-xs tabular-nums">
                          {ex.assigned_question_count} soal · {ex.participant_count} siswa
                        </td>
                        <td className="px-4 py-3 text-xs font-semibold uppercase text-slate-800">{ex.status}</td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-1">
                            <button
                              onClick={() => setAssignQExam(ex)}
                              className="p-1.5 rounded border border-slate-200 text-slate-700 hover:bg-slate-100"
                              title="Pilih Soal"
                            >
                              <ListChecks className="w-4 h-4" />
                            </button>
                            <button
                              onClick={() => setAssignPartExam(ex)}
                              className="p-1.5 rounded border border-slate-200 text-slate-700 hover:bg-slate-100"
                              title="Kelola Peserta"
                            >
                              <Users className="w-4 h-4" />
                            </button>
                            <button
                              onClick={() => {
                                setMonitorExamId(ex.id);
                                onNavigate('monitoring');
                              }}
                              className="p-1.5 rounded border border-slate-200 text-blue-700 hover:bg-blue-50"
                              title="Monitoring"
                            >
                              <Radio className="w-4 h-4" />
                            </button>
                            <button
                              onClick={() => {
                                setEditingExam(ex);
                                setExamModalOpen(true);
                              }}
                              className="p-1.5 rounded border border-slate-200 text-slate-700 hover:bg-slate-100"
                              title="Edit Ujian"
                            >
                              <Edit3 className="w-4 h-4" />
                            </button>
                            <button
                              onClick={() => setDeleteExamTarget(ex)}
                              className="p-1.5 rounded border border-red-200 text-red-600 hover:bg-red-50"
                              title="Hapus Ujian"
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
          )}
        </div>
      )}

      {tab === 'monitoring' && (
        <MonitoringPanel exams={exams} selectedExamId={monitorExamId} onSelectExam={setMonitorExamId} />
      )}

      {tab === 'hasil' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3 no-print">
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={resExamFilter}
                onChange={(e) => setResExamFilter(Number(e.target.value))}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
              >
                <option value={0}>Semua Ujian</option>
                {exams.map((ex) => (
                  <option key={ex.id} value={ex.id}>
                    {ex.title}
                  </option>
                ))}
              </select>
              <select
                value={resClassFilter}
                onChange={(e) => setResClassFilter(Number(e.target.value))}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
              >
                <option value={0}>Semua Kelas</option>
                {refs.classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <select
                value={resDeptFilter}
                onChange={(e) => setResDeptFilter(Number(e.target.value))}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
              >
                <option value={0}>Semua Jurusan</option>
                {refs.departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.code}
                  </option>
                ))}
              </select>
              <select
                value={resSubjectFilter}
                onChange={(e) => setResSubjectFilter(Number(e.target.value))}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
              >
                <option value={0}>Semua Mapel</option>
                {refs.subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {resExamFilter > 0 && (
                <>
                  <button
                    onClick={() => handleTogglePublish(resExamFilter, true)}
                    className="px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
                  >
                    Publikasikan Nilai
                  </button>
                  <button
                    onClick={() => handleTogglePublish(resExamFilter, false)}
                    className="px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700"
                  >
                    Tarik Publikasi
                  </button>
                </>
              )}
              <button
                onClick={() =>
                  exportToCsv(
                    `hasil-ujian-smk-patriot-1-${Date.now()}.csv`,
                    ['NIS', 'Nama Siswa', 'Kelas', 'Jurusan', 'Mata Pelajaran', 'Ujian', 'Benar', 'Salah', 'Nilai Akhir', 'Status'],
                    results.map((r) => [
                      String(r.nis),
                      String(r.student_name),
                      String(r.class_name),
                      String(r.department_code),
                      String(r.subject_name),
                      String(r.exam_title),
                      Number(r.correct_count),
                      Number(r.wrong_count),
                      Number(r.final_score),
                      String(r.grading_status),
                    ])
                  )
                }
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700"
              >
                <Download className="w-3.5 h-3.5" />
                Ekspor CSV
              </button>
              <button
                onClick={() => {
                  setPrintReportMode(true);
                  setTimeout(() => window.print(), 150);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#0F2D6B] hover:bg-blue-900 text-white text-xs font-semibold"
              >
                <Printer className="w-3.5 h-3.5" />
                Laporan Cetak
              </button>
            </div>
          </div>

          {/* Printable School Header */}
          <div className={`${printReportMode ? 'block' : 'hidden print:block'} bg-white border border-slate-300 rounded-xl p-5`}>
            <div className="flex items-center gap-4 border-b border-slate-300 pb-4">
              <SchoolLogo logoUrl={branding.logoUrl} schoolName={branding.schoolName} size="lg" />
              <div>
                <h2 className="text-lg font-extrabold text-slate-900">LAPORAN HASIL UJIAN SEKOLAH — {branding.schoolName}</h2>
                <p className="text-xs text-slate-600">{branding.schoolAddress}</p>
                <p className="text-xs text-slate-500 font-mono mt-0.5">Dicetak: {new Date().toLocaleString('id-ID')}</p>
              </div>
              {printReportMode && (
                <button onClick={() => setPrintReportMode(false)} className="ml-auto text-xs text-blue-700 underline no-print">
                  Tutup Mode Cetak
                </button>
              )}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            {results.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">Belum ada hasil ujian yang sesuai filter.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="bg-slate-50 text-xs text-slate-600 border-b border-slate-200">
                    <tr>
                      <th className="px-4 py-3 font-semibold">NIS / Siswa</th>
                      <th className="px-4 py-3 font-semibold">Kelas / Jurusan</th>
                      <th className="px-4 py-3 font-semibold">Mata Pelajaran & Ujian</th>
                      <th className="px-4 py-3 font-semibold text-right">Benar / Salah</th>
                      <th className="px-4 py-3 font-semibold text-right">Nilai</th>
                      <th className="px-4 py-3 font-semibold">Publikasi</th>
                      <th className="px-4 py-3 font-semibold text-right no-print">Penilaian</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {results.map((r) => (
                      <tr key={String(r.id)} className="hover:bg-slate-50">
                        <td className="px-4 py-3">
                          <div className="font-semibold text-slate-900">{String(r.student_name)}</div>
                          <div className="text-xs font-mono text-slate-500">NIS {String(r.nis)}</div>
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-700">
                          {String(r.class_name)} · {String(r.department_code)}
                        </td>
                        <td className="px-4 py-3 text-xs">
                          <div className="font-semibold text-slate-900">{String(r.exam_title)}</div>
                          <div className="text-slate-500">{String(r.subject_name)}</div>
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums text-xs">
                          <span className="text-emerald-700 font-bold">{String(r.correct_count)}</span> /{' '}
                          <span className="text-red-600 font-bold">{String(r.wrong_count)}</span>
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums font-extrabold text-slate-900">
                          {Number(r.final_score).toFixed(1)}
                        </td>
                        <td className="px-4 py-3 text-xs">
                          <span className={Number(r.is_published) === 1 ? 'text-emerald-700 font-semibold' : 'text-slate-500'}>
                            {Number(r.is_published) === 1 ? 'Dipublikasikan' : 'Belum Publik'}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right no-print">
                          <button
                            onClick={() =>
                              setGradeTarget({
                                attemptId: Number(r.attempt_id),
                                studentName: String(r.student_name),
                              })
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            <CheckSquare className="w-3.5 h-3.5" />
                            Koreksi / Esai
                          </button>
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

      {tab === 'profil' && <ProfileSection user={user} onSaved={onUserRefresh} />}

      {/* Question Editor Modal */}
      <QuestionEditorModal
        open={questionModalOpen}
        question={editingQuestion}
        subjects={refs.subjects}
        onClose={() => setQuestionModalOpen(false)}
        onSaved={() => {
          setQuestionModalOpen(false);
          loadTabData();
        }}
      />

      {/* Exam Editor Modal */}
      <ExamEditorModal
        open={examModalOpen}
        exam={editingExam}
        refs={refs}
        isSuperAdmin={user.role === 'SUPER_ADMIN'}
        onClose={() => setExamModalOpen(false)}
        onSaved={() => {
          setExamModalOpen(false);
          loadTabData();
        }}
      />

      {/* Assign Questions Modal */}
      {assignQExam && (
        <AssignQuestionsModal
          exam={assignQExam}
          onClose={() => setAssignQExam(null)}
          onSaved={() => {
            setAssignQExam(null);
            loadTabData();
          }}
        />
      )}

      {/* Assign Participants Modal */}
      {assignPartExam && (
        <AssignParticipantsModal
          exam={assignPartExam}
          classes={refs.classes}
          onClose={() => setAssignPartExam(null)}
          onSaved={() => {
            setAssignPartExam(null);
            loadTabData();
          }}
        />
      )}

      {/* Grade Essay / Score Correction Modal */}
      {gradeTarget && (
        <GradeAttemptModal
          attemptId={gradeTarget.attemptId}
          studentName={gradeTarget.studentName}
          onClose={() => setGradeTarget(null)}
          onSaved={() => {
            setGradeTarget(null);
            loadTabData();
          }}
        />
      )}

      <ConfirmModal
        open={Boolean(deleteQuestionTarget)}
        title="Hapus Butir Soal"
        message="Soal yang dihapus tidak dapat dikembalikan. Pastikan soal tidak sedang digunakan pada ujian aktif."
        confirmLabel="Hapus Soal"
        onCancel={() => setDeleteQuestionTarget(null)}
        onConfirm={handleDeleteQuestion}
      />

      <ConfirmModal
        open={Boolean(deleteExamTarget)}
        title="Hapus Ujian"
        message={`Hapus ujian "${deleteExamTarget?.title}" beserta seluruh jadwal dan data percobaan terkait?`}
        confirmLabel="Hapus Ujian"
        onCancel={() => setDeleteExamTarget(null)}
        onConfirm={handleDeleteExam}
      />
    </div>
  );
}

// ==================== QUESTION EDITOR MODAL ====================
function QuestionEditorModal({
  open,
  question,
  subjects,
  onClose,
  onSaved,
}: {
  open: boolean;
  question: QuestionItem | null;
  subjects: RefData['subjects'];
  onClose: () => void;
  onSaved: () => void;
}) {
  const { pushToast } = useToast();
  const [subjectId, setSubjectId] = useState<number>(0);
  const [category, setCategory] = useState('Umum');
  const [qType, setQType] = useState<QuestionItem['question_type']>('multiple_choice');
  const [qText, setQText] = useState('');
  const [mediaUrl, setMediaUrl] = useState('');
  const [mathFormula, setMathFormula] = useState('');
  const [tableCsv, setTableCsv] = useState('');
  const [weight, setWeight] = useState(1);
  const [explanation, setExplanation] = useState('');
  const [options, setOptions] = useState<Array<{ label: string; text: string; is_correct: boolean }>>([
    { label: 'A', text: '', is_correct: true },
    { label: 'B', text: '', is_correct: false },
    { label: 'C', text: '', is_correct: false },
    { label: 'D', text: '', is_correct: false },
  ]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (question) {
      setSubjectId(question.subject_id);
      setCategory(question.category || 'Umum');
      setQType(question.question_type);
      setQText(question.question_text);
      setMediaUrl(question.media_url || '');
      setMathFormula(question.math_formula || '');
      if (question.table_json) {
        try {
          const parsed = JSON.parse(question.table_json) as string[][];
          setTableCsv(parsed.map((r) => r.join(' | ')).join('\n'));
        } catch {
          setTableCsv('');
        }
      } else {
        setTableCsv('');
      }
      setWeight(question.weight);
      setExplanation(question.internal_explanation || '');
      setOptions(
        question.options.length > 0
          ? question.options.map((o) => ({ label: o.option_label, text: o.option_text, is_correct: o.is_correct === 1 }))
          : [
              { label: 'A', text: '', is_correct: true },
              { label: 'B', text: '', is_correct: false },
            ]
      );
    } else {
      setSubjectId(subjects[0]?.id || 0);
      setCategory('Umum');
      setQType('multiple_choice');
      setQText('');
      setMediaUrl('');
      setMathFormula('');
      setTableCsv('');
      setWeight(1);
      setExplanation('');
      setOptions([
        { label: 'A', text: '', is_correct: true },
        { label: 'B', text: '', is_correct: false },
        { label: 'C', text: '', is_correct: false },
        { label: 'D', text: '', is_correct: false },
      ]);
    }
  }, [open, question, subjects]);

  function handleTypeChange(nextType: QuestionItem['question_type']) {
    setQType(nextType);
    if (nextType === 'true_false') {
      setOptions([
        { label: 'A', text: 'Benar', is_correct: true },
        { label: 'B', text: 'Salah', is_correct: false },
      ]);
    } else if (nextType === 'multiple_choice' || nextType === 'complex_multiple_choice') {
      if (options.length < 3) {
        setOptions([
          { label: 'A', text: '', is_correct: true },
          { label: 'B', text: '', is_correct: false },
          { label: 'C', text: '', is_correct: false },
          { label: 'D', text: '', is_correct: false },
        ]);
      }
    }
  }

  async function handleImageUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const res = await apiFetch<{ url: string }>('/api/teacher/questions/upload-image', {
          method: 'POST',
          body: JSON.stringify({ data_url: reader.result }),
        });
        setMediaUrl(res.url);
        pushToast('success', 'Gambar soal berhasil diunggah.');
      } catch (err: unknown) {
        pushToast('error', err instanceof Error ? err.message : 'Gagal unggah gambar.');
      }
    };
    reader.readAsDataURL(file);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const tableJson = tableCsv.trim()
        ? tableCsv
            .split('\n')
            .filter((l) => l.trim())
            .map((l) => l.split('|').map((c) => c.trim()))
        : null;

      const payload = {
        subject_id: subjectId,
        category,
        question_type: qType,
        question_text: qText,
        media_url: mediaUrl || null,
        math_formula: mathFormula || null,
        table_json: tableJson,
        weight: Number(weight || 1),
        internal_explanation: explanation || null,
        options: qType === 'essay' ? [] : options,
      };

      if (question) {
        await apiFetch(`/api/teacher/questions/${question.id}`, { method: 'PUT', body: JSON.stringify(payload) });
        pushToast('success', 'Soal diperbarui.');
      } else {
        await apiFetch('/api/teacher/questions', { method: 'POST', body: JSON.stringify(payload) });
        pushToast('success', 'Soal ditambahkan ke Bank Soal.');
      }
      onSaved();
    } catch (err: unknown) {
      pushToast('error', err instanceof Error ? err.message : 'Gagal menyimpan soal.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title={question ? 'Edit Butir Soal' : 'Buat Soal Baru'} maxWidth="max-w-2xl">
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Mata Pelajaran</label>
            <select
              required
              value={subjectId}
              onChange={(e) => setSubjectId(Number(e.target.value))}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
            >
              <option value={0}>Pilih Mapel...</option>
              {subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Jenis Soal</label>
            <select
              value={qType}
              onChange={(e) => handleTypeChange(e.target.value as QuestionItem['question_type'])}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
            >
              <option value="multiple_choice">Pilihan Ganda</option>
              <option value="complex_multiple_choice">Pilihan Ganda Kompleks</option>
              <option value="true_false">Benar / Salah</option>
              <option value="essay">Esai</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Kategori & Bobot</label>
            <div className="flex gap-2">
              <input
                type="text"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder="BAB 1"
                className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-sm"
              />
              <input
                type="number"
                step="0.5"
                min="0.5"
                value={weight}
                onChange={(e) => setWeight(Number(e.target.value))}
                className="w-20 rounded-lg border border-slate-300 px-2.5 py-2 text-sm tabular-nums"
              />
            </div>
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">Pertanyaan / Isi Soal</label>
          <textarea
            required
            rows={4}
            value={qText}
            onChange={(e) => setQText(e.target.value)}
            placeholder="Tuliskan pertanyaan ujian dengan jelas..."
            className="w-full rounded-lg border border-slate-300 p-3 text-sm"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Gambar Soal (Opsional)</label>
            <div className="flex items-center gap-2">
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={handleImageUpload}
                className="text-xs text-slate-600 file:mr-2 file:py-1.5 file:px-3 file:rounded-lg file:border file:border-slate-300 file:bg-slate-50 file:text-xs file:font-semibold"
              />
              {mediaUrl && (
                <button type="button" onClick={() => setMediaUrl('')} className="text-xs text-red-600 hover:underline">
                  Hapus
                </button>
              )}
            </div>
            {mediaUrl && <img src={mediaUrl} alt="Preview lampiran" className="mt-2 h-20 rounded border border-slate-200 object-contain" />}
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Rumus Matematika (Opsional)</label>
            <input
              type="text"
              value={mathFormula}
              onChange={(e) => setMathFormula(e.target.value)}
              placeholder="Contoh: V = I × R  atau  f(x) = x² + 2x - 3"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">Tabel Sederhana (Opsional — pisahkan kolom dengan | dan baris dengan Enter)</label>
          <textarea
            rows={2}
            value={tableCsv}
            onChange={(e) => setTableCsv(e.target.value)}
            placeholder="Tegangan (V) | Arus (A)&#10;12 | 2"
            className="w-full rounded-lg border border-slate-300 p-2.5 text-xs font-mono"
          />
        </div>

        {qType !== 'essay' && (
          <div className="space-y-2 border border-slate-200 rounded-lg p-3.5 bg-slate-50">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-800">
                Pilihan Jawaban & Kunci ({qType === 'complex_multiple_choice' ? 'Bisa pilih >1 kunci' : 'Pilih 1 kunci'})
              </span>
              {qType !== 'true_false' && (
                <button
                  type="button"
                  onClick={() =>
                    setOptions((prev) => [
                      ...prev,
                      { label: String.fromCharCode(65 + prev.length), text: '', is_correct: false },
                    ])
                  }
                  className="text-xs font-semibold text-blue-700 hover:underline"
                >
                  + Tambah Opsi
                </button>
              )}
            </div>
            {options.map((opt, idx) => (
              <div key={idx} className="flex items-center gap-2">
                <input
                  type={qType === 'complex_multiple_choice' ? 'checkbox' : 'radio'}
                  name="correct_option_key"
                  checked={opt.is_correct}
                  onChange={() => {
                    setOptions((prev) =>
                      prev.map((o, i) =>
                        qType === 'complex_multiple_choice'
                          ? i === idx
                            ? { ...o, is_correct: !o.is_correct }
                            : o
                          : { ...o, is_correct: i === idx }
                      )
                    );
                  }}
                />
                <span className="w-6 text-xs font-bold text-slate-700">{opt.label}.</span>
                <input
                  type="text"
                  required
                  value={opt.text}
                  onChange={(e) => {
                    const val = e.target.value;
                    setOptions((prev) => prev.map((o, i) => (i === idx ? { ...o, text: val } : o)));
                  }}
                  placeholder={`Isi opsi ${opt.label}`}
                  className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
                />
              </div>
            ))}
          </div>
        )}

        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">
            Pembahasan Internal Guru (Tidak dikirim ke browser siswa saat ujian)
          </label>
          <textarea
            rows={2}
            value={explanation}
            onChange={(e) => setExplanation(e.target.value)}
            placeholder="Catatan kunci atau rubrik penilaian internal..."
            className="w-full rounded-lg border border-slate-300 p-2.5 text-sm"
          />
        </div>

        <div className="flex justify-end gap-3 pt-2">
          <button type="button" onClick={onClose} className="px-4 py-2 rounded-lg border border-slate-300 text-sm font-medium text-slate-700">
            Batal
          </button>
          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2 rounded-lg bg-[#0F2D6B] hover:bg-blue-900 text-white text-sm font-semibold disabled:opacity-60"
          >
            {saving ? 'Menyimpan...' : 'Simpan Soal'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

// ==================== EXAM EDITOR MODAL ====================
function ExamEditorModal({
  open,
  exam,
  refs,
  isSuperAdmin,
  onClose,
  onSaved,
}: {
  open: boolean;
  exam: ExamRow | null;
  refs: RefData;
  isSuperAdmin: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { pushToast } = useToast();
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [subjectId, setSubjectId] = useState(0);
  const [classId, setClassId] = useState(0);
  const [departmentId, setDepartmentId] = useState(0);
  const [teacherId, setTeacherId] = useState(0);
  const [examDate, setExamDate] = useState('');
  const [startTime, setStartTime] = useState('08:00');
  const [endTime, setEndTime] = useState('10:00');
  const [duration, setDuration] = useState(60);
  const [qLimit, setQLimit] = useState(20);
  const [token, setToken] = useState('');
  const [maxAttempts, setMaxAttempts] = useState(1);
  const [passingScore, setPassingScore] = useState(75);
  const [shuffleQ, setShuffleQ] = useState(true);
  const [shuffleO, setShuffleO] = useState(true);
  const [allowNav, setAllowNav] = useState(true);
  const [status, setStatus] = useState<'draft' | 'published' | 'active' | 'closed'>('active');
  const [autoEnroll, setAutoEnroll] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (exam) {
      setTitle(exam.title);
      setDescription(exam.description || '');
      setSubjectId(exam.subject_id);
      setClassId(exam.class_id || 0);
      setDepartmentId(exam.department_id || 0);
      setTeacherId(exam.teacher_id);
      setExamDate(exam.exam_date || '');
      setStartTime(exam.start_time || '08:00');
      setEndTime(exam.end_time || '10:00');
      setDuration(exam.duration_minutes);
      setQLimit(exam.question_limit);
      setToken(exam.exam_token);
      setMaxAttempts(exam.max_attempts);
      setPassingScore(exam.passing_score);
      setShuffleQ(exam.shuffle_questions === 1);
      setShuffleO(exam.shuffle_options === 1);
      setAllowNav(exam.allow_navigation === 1);
      setStatus(exam.status);
      setAutoEnroll(false);
    } else {
      const today = new Date().toISOString().slice(0, 10);
      setTitle('');
      setDescription('');
      setSubjectId(refs.subjects[0]?.id || 0);
      setClassId(refs.classes[0]?.id || 0);
      setDepartmentId(0);
      setTeacherId(refs.teachers[0]?.id || 0);
      setExamDate(today);
      setStartTime('07:00');
      setEndTime('23:59');
      setDuration(60);
      setQLimit(20);
      setToken(Math.random().toString(36).substring(2, 8).toUpperCase());
      setMaxAttempts(1);
      setPassingScore(75);
      setShuffleQ(true);
      setShuffleO(true);
      setAllowNav(true);
      setStatus('active');
      setAutoEnroll(true);
    }
  }, [open, exam, refs]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        title,
        description,
        subject_id: subjectId,
        class_id: classId || null,
        department_id: departmentId || null,
        teacher_id: teacherId || undefined,
        exam_date: examDate || null,
        start_time: startTime || null,
        end_time: endTime || null,
        duration_minutes: duration,
        question_limit: qLimit,
        exam_token: token,
        max_attempts: maxAttempts,
        passing_score: passingScore,
        shuffle_questions: shuffleQ,
        shuffle_options: shuffleO,
        allow_navigation: allowNav,
        status,
        auto_enroll_class: autoEnroll,
      };
      if (exam) {
        await apiFetch(`/api/teacher/exams/${exam.id}`, { method: 'PUT', body: JSON.stringify(payload) });
        pushToast('success', 'Konfigurasi ujian diperbarui.');
      } else {
        await apiFetch('/api/teacher/exams', { method: 'POST', body: JSON.stringify(payload) });
        pushToast('success', 'Ujian berhasil dibuat.');
      }
      onSaved();
    } catch (err: unknown) {
      pushToast('error', err instanceof Error ? err.message : 'Gagal menyimpan ujian.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title={exam ? 'Edit Konfigurasi Ujian' : 'Buat Ujian Baru'} maxWidth="max-w-2xl">
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Ujian</label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Contoh: Penilaian Akhir Semester — Administrasi Infrastruktur Jaringan"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Mata Pelajaran</label>
            <select
              required
              value={subjectId}
              onChange={(e) => setSubjectId(Number(e.target.value))}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
            >
              <option value={0}>Pilih Mapel...</option>
              {refs.subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Kelas Target</label>
            <select
              value={classId}
              onChange={(e) => setClassId(Number(e.target.value))}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
            >
              <option value={0}>Semua / Manual Peserta</option>
              {refs.classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.department_code})
                </option>
              ))}
            </select>
          </div>

          {isSuperAdmin && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Guru Pengawas</label>
              <select
                required
                value={teacherId}
                onChange={(e) => setTeacherId(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
              >
                <option value={0}>Pilih Guru...</option>
                {refs.teachers.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.full_name}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Status Ujian</label>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as ExamRow['status'])}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
            >
              <option value="draft">Draft</option>
              <option value="published">Published (Siap Jadwal)</option>
              <option value="active">Active (Sedang Berlangsung)</option>
              <option value="closed">Closed (Ditutup)</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Tanggal Ujian</label>
            <input type="date" value={examDate} onChange={(e) => setExamDate(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Jam Mulai</label>
              <input type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Jam Selesai</label>
              <input type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-sm" />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Durasi (Menit) & Jumlah Soal</label>
            <div className="grid grid-cols-2 gap-2">
              <input type="number" min={5} value={duration} onChange={(e) => setDuration(Number(e.target.value))} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums" />
              <input type="number" min={1} value={qLimit} onChange={(e) => setQLimit(Number(e.target.value))} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums" />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Token Ujian</label>
            <div className="flex gap-2">
              <input
                type="text"
                required
                value={token}
                onChange={(e) => setToken(e.target.value.toUpperCase())}
                className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono uppercase"
              />
              <button
                type="button"
                onClick={() => setToken(Math.random().toString(36).substring(2, 8).toUpperCase())}
                className="px-3 py-2 rounded-lg border border-slate-300 text-xs font-semibold hover:bg-slate-50"
              >
                Acak
              </button>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Batas Percobaan & KKM</label>
            <div className="grid grid-cols-2 gap-2">
              <input type="number" min={1} value={maxAttempts} onChange={(e) => setMaxAttempts(Number(e.target.value))} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums" />
              <input type="number" min={0} max={100} value={passingScore} onChange={(e) => setPassingScore(Number(e.target.value))} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums" />
            </div>
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">Deskripsi Ujian (Opsional)</label>
          <textarea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} className="w-full rounded-lg border border-slate-300 p-2.5 text-sm" />
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1 text-xs text-slate-700">
          <label className="flex items-center gap-2 cursor-pointer">
            <input type="checkbox" checked={shuffleQ} onChange={(e) => setShuffleQ(e.target.checked)} />
            Acak Soal
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input type="checkbox" checked={shuffleO} onChange={(e) => setShuffleO(e.target.checked)} />
            Acak Pilihan
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input type="checkbox" checked={allowNav} onChange={(e) => setAllowNav(e.target.checked)} />
            Bebas Navigasi
          </label>
          {!exam && classId > 0 && (
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={autoEnroll} onChange={(e) => setAutoEnroll(e.target.checked)} />
              Masukkan Siswa Kelas
            </label>
          )}
        </div>

        <div className="flex justify-end gap-3 pt-2">
          <button type="button" onClick={onClose} className="px-4 py-2 rounded-lg border border-slate-300 text-sm font-medium text-slate-700">
            Batal
          </button>
          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2 rounded-lg bg-[#0F2D6B] hover:bg-blue-900 text-white text-sm font-semibold disabled:opacity-60"
          >
            {saving ? 'Menyimpan...' : 'Simpan Ujian'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

// ==================== ASSIGN QUESTIONS MODAL ====================
function AssignQuestionsModal({ exam, onClose, onSaved }: { exam: ExamRow; onClose: () => void; onSaved: () => void }) {
  const { pushToast } = useToast();
  const [bank, setBank] = useState<QuestionItem[]>([]);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    Promise.all([
      apiFetch<{ questions: QuestionItem[] }>(`/api/teacher/questions?subject_id=${exam.subject_id}`),
      apiFetch<{ assigned: Array<{ id: number }> }>(`/api/teacher/exams/${exam.id}/questions`),
    ])
      .then(([b, a]) => {
        setBank(b.questions);
        setSelectedIds(a.assigned.map((item) => item.id));
      })
      .catch((err: unknown) => pushToast('error', err instanceof Error ? err.message : 'Gagal memuat soal.'));
  }, [exam, pushToast]);

  async function handleSave() {
    setSaving(true);
    try {
      await apiFetch(`/api/teacher/exams/${exam.id}/questions`, {
        method: 'POST',
        body: JSON.stringify({ question_ids: selectedIds }),
      });
      pushToast('success', `${selectedIds.length} soal ditautkan ke ujian.`);
      onSaved();
    } catch (err: unknown) {
      pushToast('error', err instanceof Error ? err.message : 'Gagal menautkan soal.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal open onClose={onClose} title={`Pilih Soal — ${exam.title}`} maxWidth="max-w-2xl">
      <div className="space-y-4">
        <div className="flex items-center justify-between text-xs text-slate-600">
          <span>Terpilih: <strong className="text-slate-900">{selectedIds.length}</strong> soal (Batas tampil: {exam.question_limit})</span>
          <button
            type="button"
            onClick={() => setSelectedIds(selectedIds.length === bank.length ? [] : bank.map((q) => q.id))}
            className="text-blue-700 font-semibold hover:underline"
          >
            {selectedIds.length === bank.length ? 'Batal Pilih Semua' : 'Pilih Semua'}
          </button>
        </div>
        <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-lg">
          {bank.length === 0 ? (
            <div className="p-6 text-center text-sm text-slate-500">Belum ada soal pada mata pelajaran {exam.subject_name}.</div>
          ) : (
            bank.map((q) => {
              const checked = selectedIds.includes(q.id);
              return (
                <label key={q.id} className="flex items-start gap-3 p-3 hover:bg-slate-50 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() =>
                      setSelectedIds((prev) => (checked ? prev.filter((id) => id !== q.id) : [...prev, q.id]))
                    }
                    className="mt-1"
                  />
                  <div className="text-xs">
                    <div className="font-semibold text-slate-900">{q.question_text}</div>
                    <div className="text-slate-500 mt-0.5">
                      {q.question_type} · {q.category} · Bobot {q.weight}
                    </div>
                  </div>
                </label>
              );
            })
          )}
        </div>
        <div className="flex justify-end gap-3">
          <button onClick={onClose} className="px-4 py-2 rounded-lg border border-slate-300 text-sm font-medium">
            Batal
          </button>
          <button
            onClick={handleSave}
            disabled={saving}
            className="px-4 py-2 rounded-lg bg-[#0F2D6B] text-white text-sm font-semibold disabled:opacity-60"
          >
            {saving ? 'Menyimpan...' : 'Simpan Daftar Soal'}
          </button>
        </div>
      </div>
    </Modal>
  );
}

// ==================== ASSIGN PARTICIPANTS MODAL ====================
function AssignParticipantsModal({
  exam,
  classes,
  onClose,
  onSaved,
}: {
  exam: ExamRow;
  classes: RefData['classes'];
  onClose: () => void;
  onSaved: () => void;
}) {
  const { pushToast } = useToast();
  const [participants, setParticipants] = useState<Array<Record<string, unknown>>>([]);
  const [available, setAvailable] = useState<Array<Record<string, unknown>>>([]);
  const [selectedClassId, setSelectedClassId] = useState<number>(0);

  const load = useCallback(async () => {
    try {
      const d = await apiFetch<{ participants: Array<Record<string, unknown>>; availableStudents: Array<Record<string, unknown>> }>(
        `/api/teacher/exams/${exam.id}/participants`
      );
      setParticipants(d.participants);
      setAvailable(d.availableStudents);
    } catch (err: unknown) {
      pushToast('error', err instanceof Error ? err.message : 'Gagal memuat peserta.');
    }
  }, [exam.id, pushToast]);

  useEffect(() => {
    load();
  }, [load]);

  async function addByClass() {
    if (!selectedClassId) return;
    await apiFetch(`/api/teacher/exams/${exam.id}/participants`, {
      method: 'POST',
      body: JSON.stringify({ class_id: selectedClassId }),
    });
    pushToast('success', 'Siswa kelas ditambahkan.');
    load();
  }

  async function addSingle(studentId: number) {
    await apiFetch(`/api/teacher/exams/${exam.id}/participants`, {
      method: 'POST',
      body: JSON.stringify({ student_ids: [studentId] }),
    });
    load();
  }

  async function removeParticipant(studentId: number) {
    try {
      await apiFetch(`/api/teacher/exams/${exam.id}/participants/${studentId}`, { method: 'DELETE' });
      load();
    } catch (err: unknown) {
      pushToast('error', err instanceof Error ? err.message : 'Gagal menghapus peserta.');
    }
  }

  return (
    <Modal open onClose={() => { onSaved(); onClose(); }} title={`Kelola Peserta — ${exam.title}`} maxWidth="max-w-3xl">
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2 bg-slate-50 border border-slate-200 rounded-lg p-3">
          <select
            value={selectedClassId}
            onChange={(e) => setSelectedClassId(Number(e.target.value))}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm bg-white"
          >
            <option value={0}>Pilih Kelas untuk Ditambahkan...</option>
            {classes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <button onClick={addByClass} className="px-3 py-1.5 rounded-lg bg-[#0F2D6B] text-white text-xs font-semibold">
            Tambahkan Satu Kelas
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-800">
              Peserta Terdaftar ({participants.length})
            </div>
            <div className="max-h-72 overflow-y-auto divide-y divide-slate-100">
              {participants.map((p) => (
                <div key={String(p.student_id)} className="px-3 py-2 flex items-center justify-between text-xs">
                  <div>
                    <div className="font-semibold text-slate-900">{String(p.full_name)}</div>
                    <div className="text-slate-500 tabular-nums">
                      NIS {String(p.nis)} · {String(p.class_name)} · {String(p.attempt_status || 'Belum mulai')}
                    </div>
                  </div>
                  {!p.attempt_status && (
                    <button onClick={() => removeParticipant(Number(p.student_id))} className="text-red-600 hover:underline font-semibold">
                      Hapus
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-800">
              Siswa Tersedia ({available.length})
            </div>
            <div className="max-h-72 overflow-y-auto divide-y divide-slate-100">
              {available.map((s) => (
                <div key={String(s.student_id)} className="px-3 py-2 flex items-center justify-between text-xs">
                  <div>
                    <div className="font-semibold text-slate-900">{String(s.full_name)}</div>
                    <div className="text-slate-500 tabular-nums">
                      NIS {String(s.nis)} · {String(s.class_name)}
                    </div>
                  </div>
                  <button onClick={() => addSingle(Number(s.student_id))} className="text-blue-700 hover:underline font-semibold">
                    + Tambah
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </Modal>
  );
}

// ==================== REAL-TIME MONITORING PANEL (AJAX POLLING) ====================
function MonitoringPanel({
  exams,
  selectedExamId,
  onSelectExam,
}: {
  exams: ExamRow[];
  selectedExamId: number;
  onSelectExam: (id: number) => void;
}) {
  const { pushToast } = useToast();
  const [data, setData] = useState<{
    exam: ExamRow | null;
    participants: Array<Record<string, unknown>>;
    recentEvents: Array<Record<string, unknown>>;
    pollingIntervalSec: number;
    serverTime: string;
  } | null>(null);

  const [extraTimeTarget, setExtraTimeTarget] = useState<{ attemptId: number; name: string } | null>(null);
  const [extraMinutes, setExtraMinutes] = useState(10);
  const [extraReason, setExtraReason] = useState('');

  const [forceEndTarget, setForceEndTarget] = useState<{ attemptId: number; name: string } | null>(null);
  const [inspectTarget, setInspectTarget] = useState<{ attemptId: number; name: string } | null>(null);
  const [inspectData, setInspectData] = useState<{ answers: Array<Record<string, unknown>>; events: Array<Record<string, unknown>> } | null>(null);
  const [reviewTarget, setReviewTarget] = useState<Record<string, unknown> | null>(null);
  const [reviewStatus, setReviewStatus] = useState('reviewed');
  const [reviewNote, setReviewNote] = useState('');

  const fetchMonitor = useCallback(async () => {
    if (!selectedExamId) return;
    try {
      const res = await apiFetch<typeof data>(`/api/teacher/monitoring/${selectedExamId}`);
      setData(res);
    } catch {
      // keep existing state on transient error
    }
  }, [selectedExamId]);

  useEffect(() => {
    fetchMonitor();
    const intervalMs = Math.max(3000, (data?.pollingIntervalSec || 5) * 1000);
    const timer = setInterval(fetchMonitor, intervalMs);
    return () => clearInterval(timer);
  }, [fetchMonitor, data?.pollingIntervalSec]);

  async function handleAddExtraTime(e: React.FormEvent) {
    e.preventDefault();
    if (!extraTimeTarget) return;
    try {
      const res = await apiFetch<{ message: string }>(`/api/teacher/monitoring/attempts/${extraTimeTarget.attemptId}/extra-time`, {
        method: 'POST',
        body: JSON.stringify({ minutes: extraMinutes, reason: extraReason }),
      });
      pushToast('success', res.message);
      setExtraTimeTarget(null);
      setExtraReason('');
      fetchMonitor();
    } catch (err: unknown) {
      pushToast('error', err instanceof Error ? err.message : 'Gagal menambah waktu.');
    }
  }

  async function handleForceEnd() {
    if (!forceEndTarget) return;
    try {
      const res = await apiFetch<{ message: string }>(`/api/teacher/monitoring/attempts/${forceEndTarget.attemptId}/force-end`, {
        method: 'POST',
        body: JSON.stringify({ reason: 'Dihentikan pengawas melalui monitoring' }),
      });
      pushToast('success', res.message);
      setForceEndTarget(null);
      fetchMonitor();
    } catch (err: unknown) {
      pushToast('error', err instanceof Error ? err.message : 'Gagal menghentikan ujian.');
    }
  }

  async function openInspect(attemptId: number, name: string) {
    setInspectTarget({ attemptId, name });
    try {
      const res = await apiFetch<{ answers: Array<Record<string, unknown>>; events: Array<Record<string, unknown>> }>(
        `/api/teacher/monitoring/attempts/${attemptId}/answers`
      );
      setInspectData(res);
    } catch (err: unknown) {
      pushToast('error', err instanceof Error ? err.message : 'Gagal memuat jawaban.');
    }
  }

  async function handleReviewEvent(e: React.FormEvent) {
    e.preventDefault();
    if (!reviewTarget) return;
    try {
      await apiFetch(`/api/teacher/security-events/${reviewTarget.id}/review`, {
        method: 'POST',
        body: JSON.stringify({ review_status: reviewStatus, reviewer_note: reviewNote }),
      });
      pushToast('success', 'Catatan pengawas tersimpan.');
      setReviewTarget(null);
      setReviewNote('');
      fetchMonitor();
    } catch (err: unknown) {
      pushToast('error', err instanceof Error ? err.message : 'Gagal menyimpan tinjauan.');
    }
  }

  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <select
            value={selectedExamId}
            onChange={(e) => onSelectExam(Number(e.target.value))}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white min-w-[260px]"
          >
            <option value={0}>Pilih Ujian untuk Dipantau...</option>
            {exams.map((ex) => (
              <option key={ex.id} value={ex.id}>
                {ex.title} ({ex.status})
              </option>
            ))}
          </select>
          {data?.exam && (
            <div className="text-xs text-slate-600">
              Token Ujian: <span className="font-mono font-bold text-[#0F2D6B]">{data.exam.exam_token}</span>
            </div>
          )}
        </div>

        <div className="flex items-center gap-3 text-xs text-slate-500">
          <span>Polling otomatis setiap {data?.pollingIntervalSec || 5} detik</span>
          <button
            onClick={fetchMonitor}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 font-semibold text-slate-700"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Muat Ulang
          </button>
        </div>
      </div>

      {!selectedExamId || !data ? (
        <EmptyState title="Pilih Ujian" description="Pilih salah satu ujian di atas untuk melihat status peserta secara real-time." />
      ) : (
        <>
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 text-xs text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Nama Siswa / NIS</th>
                    <th className="px-4 py-3 font-semibold">Kelas</th>
                    <th className="px-4 py-3 font-semibold">Status</th>
                    <th className="px-4 py-3 font-semibold">Koneksi</th>
                    <th className="px-4 py-3 font-semibold">Sisa Waktu</th>
                    <th className="px-4 py-3 font-semibold">Progres</th>
                    <th className="px-4 py-3 font-semibold">Peringatan</th>
                    <th className="px-4 py-3 font-semibold text-right">Aksi Pengawas</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.participants.map((p) => {
                    const liveStatus = String(p.live_status);
                    const conn = String(p.connection_display);
                    const warnLevel = String(p.warning_level || 'NORMAL');
                    return (
                      <tr key={String(p.student_id)} className="hover:bg-slate-50">
                        <td className="px-4 py-3">
                          <div className="font-semibold text-slate-900">{String(p.full_name)}</div>
                          <div className="text-xs font-mono text-slate-500">NIS {String(p.nis)}</div>
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-700">{String(p.class_name)}</td>
                        <td className="px-4 py-3 text-xs font-semibold text-slate-800">{liveStatus}</td>
                        <td className="px-4 py-3 text-xs font-semibold">
                          <span className={conn === 'ONLINE' ? 'text-emerald-700' : conn === 'TERPUTUS' ? 'text-red-600' : 'text-slate-400'}>
                            {conn}
                          </span>
                        </td>
                        <td className="px-4 py-3 font-mono text-xs tabular-nums">
                          {p.attempt_id && liveStatus === 'SEDANG MENGERJAKAN' ? formatSeconds(Number(p.remaining_seconds)) : '-'}
                        </td>
                        <td className="px-4 py-3 text-xs tabular-nums">
                          {p.attempt_id ? `${String(p.answered_questions || 0)} / ${String(p.total_questions || 0)}` : '-'}
                        </td>
                        <td className="px-4 py-3 text-xs">
                          <span
                            className={`font-semibold ${
                              warnLevel === 'PERLU PEMERIKSAAN PENGAWAS'
                                ? 'text-red-700'
                                : warnLevel === 'PERLU PERHATIAN' || warnLevel === 'PERINGATAN'
                                  ? 'text-amber-700'
                                  : 'text-slate-600'
                            }`}
                          >
                            {Number(p.warning_count || 0)} ({warnLevel})
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right">
                          {p.attempt_id ? (
                            <div className="inline-flex items-center gap-1">
                              <button
                                onClick={() => openInspect(Number(p.attempt_id), String(p.full_name))}
                                className="p-1.5 rounded border border-slate-200 text-slate-700 hover:bg-slate-100"
                                title="Lihat Jawaban Tersimpan"
                              >
                                <Eye className="w-3.5 h-3.5" />
                              </button>
                              {liveStatus === 'SEDANG MENGERJAKAN' && (
                                <>
                                  <button
                                    onClick={() => setExtraTimeTarget({ attemptId: Number(p.attempt_id), name: String(p.full_name) })}
                                    className="p-1.5 rounded border border-slate-200 text-blue-700 hover:bg-blue-50"
                                    title="Tambah Waktu"
                                  >
                                    <Clock className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    onClick={() => setForceEndTarget({ attemptId: Number(p.attempt_id), name: String(p.full_name) })}
                                    className="p-1.5 rounded border border-red-200 text-red-600 hover:bg-red-50"
                                    title="Akhiri Ujian"
                                  >
                                    <StopCircle className="w-3.5 h-3.5" />
                                  </button>
                                </>
                              )}
                            </div>
                          ) : (
                            <span className="text-xs text-slate-400">-</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <h3 className="text-sm font-bold text-slate-900 pb-3 border-b border-slate-100 flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-amber-600" />
              Log Kejadian Browser & Jaringan Terbaru
            </h3>
            {data.recentEvents.length === 0 ? (
              <div className="py-6 text-center text-xs text-slate-500">Belum ada kejadian browser tercatat pada ujian ini.</div>
            ) : (
              <div className="divide-y divide-slate-100 mt-2">
                {data.recentEvents.map((ev) => (
                  <div key={String(ev.id)} className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div>
                      <span className="font-semibold text-slate-900">{String(ev.full_name)}</span>
                      <span className="text-slate-500"> · {String(ev.event_type)} ({String(ev.category)}) · {String(ev.details)}</span>
                      <div className="text-slate-400 font-mono mt-0.5">
                        {String(ev.created_at)} · Status: {String(ev.review_status)}
                        {ev.reviewer_note ? ` · Catatan: ${String(ev.reviewer_note)}` : ''}
                      </div>
                    </div>
                    <button
                      onClick={() => {
                        setReviewTarget(ev);
                        setReviewStatus(String(ev.review_status === 'pending' ? 'reviewed' : ev.review_status));
                        setReviewNote(String(ev.reviewer_note || ''));
                      }}
                      className="px-2.5 py-1 rounded border border-slate-300 text-xs font-semibold hover:bg-slate-50"
                    >
                      Tinjau & Catat
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}

      {/* Add Extra Time Modal */}
      <Modal open={Boolean(extraTimeTarget)} onClose={() => setExtraTimeTarget(null)} title={`Tambah Waktu — ${extraTimeTarget?.name}`}>
        <form onSubmit={handleAddExtraTime} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Tambahan Waktu (Menit)</label>
            <input
              type="number"
              min={1}
              max={120}
              required
              value={extraMinutes}
              onChange={(e) => setExtraMinutes(Number(e.target.value))}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Alasan Penambahan Waktu (Tercatat di Audit Log)</label>
            <textarea
              required
              minLength={3}
              rows={3}
              value={extraReason}
              onChange={(e) => setExtraReason(e.target.value)}
              placeholder="Contoh: Gangguan listrik/jaringan di ruang lab selama 10 menit"
              className="w-full rounded-lg border border-slate-300 p-2.5 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setExtraTimeTarget(null)} className="px-4 py-2 rounded-lg border border-slate-300 text-sm">
              Batal
            </button>
            <button type="submit" className="px-4 py-2 rounded-lg bg-[#0F2D6B] text-white text-sm font-semibold">
              Simpan Tambahan Waktu
            </button>
          </div>
        </form>
      </Modal>

      {/* Force End Confirmation */}
      <ConfirmModal
        open={Boolean(forceEndTarget)}
        title="Akhiri Ujian Peserta"
        message={`Hentikan paksa ujian milik ${forceEndTarget?.name}? Semua jawaban yang sudah tersimpan akan langsung dikumpulkan dan dinilai.`}
        confirmLabel="Akhiri Ujian"
        onCancel={() => setForceEndTarget(null)}
        onConfirm={handleForceEnd}
      />

      {/* Inspect Answers Modal */}
      <Modal
        open={Boolean(inspectTarget)}
        onClose={() => {
          setInspectTarget(null);
          setInspectData(null);
        }}
        title={`Jawaban Tersimpan — ${inspectTarget?.name}`}
        maxWidth="max-w-2xl"
      >
        {!inspectData ? (
          <div className="py-8 text-center text-sm text-slate-500">Memuat data jawaban...</div>
        ) : (
          <div className="space-y-3 max-h-[65vh] overflow-y-auto">
            {inspectData.answers.map((a) => (
              <div key={String(a.question_id)} className="border border-slate-200 rounded-lg p-3 text-xs">
                <div className="font-bold text-slate-900">
                  No. {String(a.display_order)} ({String(a.question_type)})
                </div>
                <div className="text-slate-700 mt-1">{String(a.question_text)}</div>
                <div className="mt-2 pt-2 border-t border-slate-100 text-slate-600">
                  {a.essay_text
                    ? `Jawaban Esai: ${String(a.essay_text)}`
                    : a.selected_option_ids_json
                      ? `Opsi Terpilih ID: ${String(a.selected_option_ids_json)} · Disimpan: ${String(a.saved_at || '-')}`
                      : 'Belum dijawab'}
                </div>
              </div>
            ))}
          </div>
        )}
      </Modal>

      {/* Security Event Review Modal */}
      <Modal open={Boolean(reviewTarget)} onClose={() => setReviewTarget(null)} title="Tinjau Kejadian Keamanan">
        <form onSubmit={handleReviewEvent} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Keputusan Pengawas</label>
            <select
              value={reviewStatus}
              onChange={(e) => setReviewStatus(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
            >
              <option value="reviewed">Sudah Diperiksa (Normal)</option>
              <option value="excused">Dimaklumi (Kendala Teknis/Jaringan)</option>
              <option value="flagged">Ditandai Pelanggaran Tata Tertib</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Catatan Pengawas</label>
            <textarea
              rows={3}
              value={reviewNote}
              onChange={(e) => setReviewNote(e.target.value)}
              placeholder="Tuliskan hasil pemeriksaan..."
              className="w-full rounded-lg border border-slate-300 p-2.5 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setReviewTarget(null)} className="px-4 py-2 rounded-lg border border-slate-300 text-sm">
              Batal
            </button>
            <button type="submit" className="px-4 py-2 rounded-lg bg-[#0F2D6B] text-white text-sm font-semibold">
              Simpan Keputusan
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

// ==================== GRADE ESSAY / SCORE CORRECTION MODAL ====================
function GradeAttemptModal({
  attemptId,
  studentName,
  onClose,
  onSaved,
}: {
  attemptId: number;
  studentName: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { pushToast } = useToast();
  const [answers, setAnswers] = useState<Array<Record<string, unknown>>>([]);
  const [grades, setGrades] = useState<Record<number, { score: number; note: string }>>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    apiFetch<{ answers: Array<Record<string, unknown>> }>(`/api/teacher/monitoring/attempts/${attemptId}/answers`)
      .then((res) => {
        setAnswers(res.answers);
        const init: Record<number, { score: number; note: string }> = {};
        for (const a of res.answers) {
          init[Number(a.question_id)] = {
            score: Number(a.score_awarded || 0),
            note: String(a.grading_note || ''),
          };
        }
        setGrades(init);
      })
      .catch((err: unknown) => pushToast('error', err instanceof Error ? err.message : 'Gagal memuat jawaban.'));
  }, [attemptId, pushToast]);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = Object.entries(grades).map(([qId, val]) => ({
        question_id: Number(qId),
        score_awarded: val.score,
        grading_note: val.note,
      }));
      await apiFetch(`/api/teacher/results/attempt/${attemptId}/grade`, {
        method: 'POST',
        body: JSON.stringify({ grades: payload }),
      });
      pushToast('success', 'Nilai berhasil diperbarui dan dicatat di Audit Log.');
      onSaved();
    } catch (err: unknown) {
      pushToast('error', err instanceof Error ? err.message : 'Gagal menyimpan nilai.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal open onClose={onClose} title={`Penilaian & Koreksi — ${studentName}`} maxWidth="max-w-2xl">
      <form onSubmit={handleSave} className="space-y-4">
        <div className="max-h-[60vh] overflow-y-auto space-y-3">
          {answers.map((a) => {
            const qid = Number(a.question_id);
            const g = grades[qid] || { score: 0, note: '' };
            return (
              <div key={qid} className="border border-slate-200 rounded-lg p-3.5 text-xs space-y-2">
                <div className="flex items-center justify-between font-bold text-slate-900">
                  <span>
                    No. {String(a.display_order)} · {String(a.question_type)}
                  </span>
                  <span>Bobot Maks: {String(a.weight)}</span>
                </div>
                <p className="text-slate-700">{String(a.question_text)}</p>
                <div className="bg-slate-50 border border-slate-200 rounded p-2.5 text-slate-800">
                  {a.question_type === 'essay'
                    ? String(a.essay_text || '(Tidak dijawab)')
                    : `Opsi Dipilih: ${String(a.selected_option_ids_json || '[]')}`}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">Skor Diberikan</label>
                    <input
                      type="number"
                      step="0.25"
                      min="0"
                      max={Number(a.weight)}
                      value={g.score}
                      onChange={(e) =>
                        setGrades((prev) => ({ ...prev, [qid]: { ...prev[qid], score: Number(e.target.value) } }))
                      }
                      className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-sm tabular-nums"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">Catatan Koreksi</label>
                    <input
                      type="text"
                      value={g.note}
                      onChange={(e) => setGrades((prev) => ({ ...prev, [qid]: { ...prev[qid], note: e.target.value } }))}
                      placeholder="Opsional"
                      className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-sm"
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="px-4 py-2 rounded-lg border border-slate-300 text-sm">
            Batal
          </button>
          <button type="submit" disabled={saving} className="px-4 py-2 rounded-lg bg-[#0F2D6B] text-white text-sm font-semibold">
            {saving ? 'Menyimpan...' : 'Simpan & Hitung Ulang Nilai'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
