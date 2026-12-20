import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bookmark,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  FileText,
  Maximize2,
  Play,
  Send,
  ShieldAlert,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { apiFetch, BrandingStatus, CurrentUser, formatSeconds } from '../lib/api';
import { ConfirmModal, EmptyState, Modal, SchoolLogo, StatCard, useToast } from './UI';

export type StudentTab = 'beranda' | 'jadwal' | 'tersedia' | 'riwayat' | 'hasil' | 'profil';

interface ExamItem {
  id: number;
  title: string;
  description: string | null;
  duration_minutes: number;
  question_limit: number;
  max_attempts: number;
  allow_navigation?: number;
  status: string;
  subject_name: string;
  subject_code: string;
  teacher_name: string;
  exam_date: string | null;
  start_time: string | null;
  end_time: string | null;
  used_attempts: number;
  active_attempt_id: number | null;
}

interface ExamQuestion {
  display_order: number;
  question_id: number;
  question_type: 'multiple_choice' | 'complex_multiple_choice' | 'true_false' | 'essay';
  question_text: string;
  media_url: string | null;
  math_formula: string | null;
  table_json: string[][] | null;
  is_flagged: boolean;
  options: Array<{ id: number; display_label: string; option_text: string }>;
  saved_answer: {
    selected_option_ids: number[];
    essay_text: string;
    saved_at: string | null;
  };
}

interface AttemptInfo {
  id: number;
  exam_id: number;
  exam_title: string;
  subject_name: string;
  teacher_name: string;
  duration_minutes: number;
  extra_minutes: number;
  allow_navigation: boolean;
  session_token: string;
  warning_count: number;
  warning_level: string;
  remaining_seconds: number;
}

export function StudentView({
  tab,
  user,
  branding,
  onNavigate,
  onUserRefresh,
}: {
  tab: StudentTab;
  user: CurrentUser;
  branding: BrandingStatus;
  onNavigate: (t: StudentTab) => void;
  onUserRefresh: () => void;
}) {
  const { pushToast } = useToast();
  const [loading, setLoading] = useState(true);
  const [profile, setProfile] = useState<Record<string, string> | null>(null);
  const [exams, setExams] = useState<ExamItem[]>([]);
  const [announcements, setAnnouncements] = useState<Array<{ id: number; title: string; content: string; created_at: string }>>([]);
  const [examRulesText, setExamRulesText] = useState('');
  const [history, setHistory] = useState<Array<Record<string, unknown>>>([]);
  const [results, setResults] = useState<Array<Record<string, unknown>>>([]);

  // Exam launch confirmation state
  const [selectedExamToStart, setSelectedExamToStart] = useState<ExamItem | null>(null);
  const [tokenInput, setTokenInput] = useState('');
  const [agreeRules, setAgreeRules] = useState(false);
  const [startingExam, setStartingExam] = useState(false);

  // Active Exam Engine state
  const [activeAttemptId, setActiveAttemptId] = useState<number | null>(null);
  const [activeSessionToken, setActiveSessionToken] = useState<string>('');

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const dash = await apiFetch<{
        profile: Record<string, string>;
        exams: ExamItem[];
        announcements: Array<{ id: number; title: string; content: string; created_at: string }>;
        examRulesText: string;
      }>('/api/student/dashboard');
      setProfile(dash.profile);
      setExams(dash.exams);
      setAnnouncements(dash.announcements);
      setExamRulesText(dash.examRulesText);

      if (tab === 'riwayat') {
        const h = await apiFetch<{ history: Array<Record<string, unknown>> }>('/api/student/history');
        setHistory(h.history);
      } else if (tab === 'hasil') {
        const r = await apiFetch<{ results: Array<Record<string, unknown>> }>('/api/student/results');
        setResults(r.results);
      }
    } catch (err: unknown) {
      pushToast('error', err instanceof Error ? err.message : 'Gagal memuat data siswa.');
    } finally {
      setLoading(false);
    }
  }, [tab, pushToast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  async function handleStartExam(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedExamToStart) return;
    if (!agreeRules) {
      pushToast('error', 'Anda wajib menyetujui peraturan ujian terlebih dahulu.');
      return;
    }
    setStartingExam(true);
    try {
      const fp = `${navigator.platform || 'web'}-${screen.width}x${screen.height}`;
      const res = await apiFetch<{ attempt: { id: number; session_token: string }; resumed: boolean }>(
        `/api/student/exams/${selectedExamToStart.id}/start`,
        {
          method: 'POST',
          body: JSON.stringify({
            token: tokenInput,
            confirmed: true,
            device_fingerprint: fp,
          }),
        }
      );
      setSelectedExamToStart(null);
      setTokenInput('');
      setAgreeRules(false);
      setActiveAttemptId(res.attempt.id);
      setActiveSessionToken(res.attempt.session_token);
      pushToast('info', res.resumed ? 'Melanjutkan sesi ujian Anda sebelumnya.' : 'Ujian dimulai. Selamat mengerjakan.');
    } catch (err: unknown) {
      pushToast('error', err instanceof Error ? err.message : 'Gagal memulai ujian.');
    } finally {
      setStartingExam(false);
    }
  }

  if (activeAttemptId) {
    return (
      <ExamRunner
        attemptId={activeAttemptId}
        initialSessionToken={activeSessionToken}
        branding={branding}
        user={user}
        onFinished={() => {
          setActiveAttemptId(null);
          setActiveSessionToken('');
          loadData();
          onNavigate('riwayat');
        }}
      />
    );
  }

  const availableExams = exams.filter((e) => ['published', 'active'].includes(e.status));
  const finishedCount = exams.filter((e) => e.used_attempts > 0 && !e.active_attempt_id).length;

  return (
    <div className="space-y-6">
      {tab === 'beranda' && (
        <>
          <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <div className="text-xs text-slate-500">
                NIS {profile?.nis || '-'} · {profile?.class_name || '-'} · {profile?.department_name || '-'}
              </div>
              <h2 className="text-xl font-extrabold text-slate-900 mt-1">Selamat Datang, {user.full_name}</h2>
              <p className="text-sm text-slate-600 mt-1">Tahun Ajaran {profile?.academic_year || '-'}</p>
            </div>
            <button
              onClick={() => onNavigate('tersedia')}
              className="inline-flex items-center gap-2 rounded-lg bg-[#0F2D6B] hover:bg-blue-900 text-white px-4 py-2.5 text-sm font-semibold whitespace-nowrap shrink-0"
            >
              <Play className="w-4 h-4 text-[#FACC15]" />
              Buka Ujian Tersedia
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <StatCard label="Ujian Tersedia" value={availableExams.length} subtext="Siap diikuti atau dilanjutkan" accent="blue" />
            <StatCard label="Jadwal Terdaftar" value={exams.length} subtext="Total agenda ujian Anda" accent="gold" />
            <StatCard label="Ujian Selesai" value={finishedCount} subtext="Riwayat pengerjaan tersimpan" accent="emerald" />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <h3 className="text-base font-bold text-slate-900">Ujian Mendatang & Aktif</h3>
                <button onClick={() => onNavigate('jadwal')} className="text-xs font-semibold text-blue-700 hover:underline">
                  Lihat Semua
                </button>
              </div>
              {loading ? (
                <div className="py-8 text-center text-sm text-slate-500">Memuat jadwal ujian...</div>
              ) : exams.length === 0 ? (
                <div className="py-8 text-center text-sm text-slate-500">Belum ada ujian yang dijadwalkan untuk Anda.</div>
              ) : (
                <div className="divide-y divide-slate-100 mt-2">
                  {exams.slice(0, 5).map((ex) => (
                    <div key={ex.id} className="py-3 flex items-center justify-between gap-3">
                      <div>
                        <div className="text-sm font-semibold text-slate-900">{ex.title}</div>
                        <div className="text-xs text-slate-500 mt-0.5 tabular-nums">
                          {ex.subject_name} · {ex.exam_date || 'Fleksibel'} {ex.start_time ? `${ex.start_time}–${ex.end_time}` : ''} · {ex.duration_minutes} menit
                        </div>
                      </div>
                      {ex.active_attempt_id ? (
                        <button
                          onClick={() => {
                            setActiveAttemptId(ex.active_attempt_id);
                          }}
                          className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-white text-xs font-semibold whitespace-nowrap"
                        >
                          Lanjutkan
                        </button>
                      ) : ex.used_attempts < ex.max_attempts && ['published', 'active'].includes(ex.status) ? (
                        <button
                          onClick={() => setSelectedExamToStart(ex)}
                          className="px-3 py-1.5 rounded-lg bg-[#0F2D6B] hover:bg-blue-900 text-white text-xs font-semibold whitespace-nowrap"
                        >
                          Mulai
                        </button>
                      ) : (
                        <span className="text-xs font-medium text-slate-500">Selesai</span>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <div className="pb-3 border-b border-slate-100">
                <h3 className="text-base font-bold text-slate-900">Pengumuman Sekolah</h3>
              </div>
              {announcements.length === 0 ? (
                <div className="py-8 text-center text-sm text-slate-500">Belum ada pengumuman terbaru.</div>
              ) : (
                <div className="divide-y divide-slate-100 mt-2">
                  {announcements.map((a) => (
                    <div key={a.id} className="py-3">
                      <div className="text-sm font-semibold text-slate-900">{a.title}</div>
                      <p className="text-xs text-slate-600 mt-1 whitespace-pre-line leading-relaxed">{a.content}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </>
      )}

      {(tab === 'jadwal' || tab === 'tersedia') && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-slate-900">
              {tab === 'jadwal' ? 'Jadwal Ujian Sekolah' : 'Ujian Tersedia'}
            </h2>
          </div>

          {(tab === 'tersedia' ? availableExams : exams).length === 0 ? (
            <EmptyState
              title="Belum Ada Ujian"
              description="Saat guru atau pengawas menugaskan Anda ke jadwal ujian, daftar ujian akan muncul di halaman ini."
            />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {(tab === 'tersedia' ? availableExams : exams).map((ex) => {
                const canStart = ['published', 'active'].includes(ex.status) && (ex.active_attempt_id || ex.used_attempts < ex.max_attempts);
                return (
                  <div key={ex.id} className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4">
                    <div>
                      <div className="text-xs font-medium text-slate-500">
                        {ex.subject_code} · {ex.subject_name} · Pengawas: {ex.teacher_name}
                      </div>
                      <h3 className="text-base font-bold text-slate-900 mt-1">{ex.title}</h3>
                      {ex.description && <p className="text-xs text-slate-600 mt-1">{ex.description}</p>}
                      <div className="mt-3 pt-3 border-t border-slate-100 grid grid-cols-2 gap-2 text-xs text-slate-600 tabular-nums">
                        <div>Tanggal: <span className="font-semibold text-slate-900">{ex.exam_date || 'Sesuai sesi'}</span></div>
                        <div>Waktu: <span className="font-semibold text-slate-900">{ex.start_time ? `${ex.start_time}–${ex.end_time}` : 'Aktif'}</span></div>
                        <div>Durasi: <span className="font-semibold text-slate-900">{ex.duration_minutes} menit</span></div>
                        <div>Percobaan: <span className="font-semibold text-slate-900">{ex.used_attempts} / {ex.max_attempts}</span></div>
                      </div>
                    </div>

                    <div className="flex items-center justify-end">
                      {ex.active_attempt_id ? (
                        <button
                          onClick={() => setActiveAttemptId(ex.active_attempt_id)}
                          className="w-full sm:w-auto px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-600 text-white text-sm font-semibold"
                        >
                          Lanjutkan Sesi Ujian
                        </button>
                      ) : canStart ? (
                        <button
                          onClick={() => setSelectedExamToStart(ex)}
                          className="w-full sm:w-auto px-4 py-2 rounded-lg bg-[#0F2D6B] hover:bg-blue-900 text-white text-sm font-semibold"
                        >
                          Masuk & Konfirmasi Ujian
                        </button>
                      ) : (
                        <span className="text-xs font-semibold text-slate-500">
                          {ex.status === 'closed' ? 'Ujian Ditutup' : 'Batas Percobaan Tercapai'}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {tab === 'riwayat' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200">
            <h2 className="text-base font-bold text-slate-900">Riwayat Pengerjaan Ujian</h2>
          </div>
          {history.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">Anda belum pernah mengikuti ujian.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 text-xs text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Ujian</th>
                    <th className="px-4 py-3 font-semibold">Mata Pelajaran</th>
                    <th className="px-4 py-3 font-semibold">Mulai</th>
                    <th className="px-4 py-3 font-semibold">Selesai</th>
                    <th className="px-4 py-3 font-semibold">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {history.map((h) => (
                    <tr key={String(h.attempt_id)} className="hover:bg-slate-50">
                      <td className="px-4 py-3 font-medium text-slate-900">{String(h.exam_title)}</td>
                      <td className="px-4 py-3 text-slate-600">{String(h.subject_name)}</td>
                      <td className="px-4 py-3 text-xs font-mono text-slate-600">{String(h.started_at || '-').slice(0, 16)}</td>
                      <td className="px-4 py-3 text-xs font-mono text-slate-600">{String(h.submitted_at || '-').slice(0, 16)}</td>
                      <td className="px-4 py-3 text-xs font-semibold text-slate-800">{String(h.status)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {tab === 'hasil' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200">
            <h2 className="text-base font-bold text-slate-900">Hasil Ujian Resmi</h2>
            <p className="text-xs text-slate-500 mt-0.5">Nilai hanya ditampilkan setelah dipublikasikan oleh Guru Pengampu atau Super Admin.</p>
          </div>
          {results.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">Belum ada hasil ujian yang dipublikasikan.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 text-xs text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Ujian</th>
                    <th className="px-4 py-3 font-semibold">Mata Pelajaran</th>
                    <th className="px-4 py-3 font-semibold text-right">Benar</th>
                    <th className="px-4 py-3 font-semibold text-right">Salah</th>
                    <th className="px-4 py-3 font-semibold text-right">Nilai Akhir</th>
                    <th className="px-4 py-3 font-semibold">Keterangan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {results.map((r) => {
                    const score = Number(r.final_score || 0);
                    const kkm = Number(r.passing_score || 75);
                    return (
                      <tr key={String(r.id)} className="hover:bg-slate-50">
                        <td className="px-4 py-3 font-medium text-slate-900">{String(r.exam_title)}</td>
                        <td className="px-4 py-3 text-slate-600">{String(r.subject_name)}</td>
                        <td className="px-4 py-3 text-right tabular-nums text-emerald-700 font-semibold">{String(r.correct_count)}</td>
                        <td className="px-4 py-3 text-right tabular-nums text-red-600 font-semibold">{String(r.wrong_count)}</td>
                        <td className="px-4 py-3 text-right tabular-nums font-extrabold text-slate-900">{score.toFixed(1)}</td>
                        <td className="px-4 py-3 text-xs font-semibold">
                          <span className={score >= kkm ? 'text-emerald-700' : 'text-amber-700'}>
                            {score >= kkm ? `Tuntas (KKM ${kkm})` : `Belum Tuntas (KKM ${kkm})`}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {tab === 'profil' && <ProfileSection user={user} onSaved={onUserRefresh} />}

      {/* Pre-exam Mandatory Confirmation Screen */}
      <Modal
        open={Boolean(selectedExamToStart)}
        onClose={() => setSelectedExamToStart(null)}
        title="Konfirmasi Sebelum Memulai Ujian"
        maxWidth="max-w-xl"
      >
        {selectedExamToStart && (
          <form onSubmit={handleStartExam} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs bg-slate-50 border border-slate-200 rounded-lg p-4">
              <div>
                <div className="text-slate-500">Nama Peserta</div>
                <div className="font-bold text-slate-900 mt-0.5">{user.full_name}</div>
              </div>
              <div>
                <div className="text-slate-500">NIS / Kelas</div>
                <div className="font-bold text-slate-900 mt-0.5 tabular-nums">
                  {profile?.nis} · {profile?.class_name}
                </div>
              </div>
              <div>
                <div className="text-slate-500">Nama Ujian</div>
                <div className="font-bold text-slate-900 mt-0.5">{selectedExamToStart.title}</div>
              </div>
              <div>
                <div className="text-slate-500">Mata Pelajaran & Durasi</div>
                <div className="font-bold text-slate-900 mt-0.5 tabular-nums">
                  {selectedExamToStart.subject_name} · {selectedExamToStart.duration_minutes} menit
                </div>
              </div>
            </div>

            <div className="border border-slate-200 rounded-lg p-4">
              <div className="text-xs font-bold text-slate-900 mb-1.5">Peraturan Ujian</div>
              <p className="text-xs text-slate-600 whitespace-pre-line leading-relaxed">{examRulesText}</p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Token Ujian (Dari Pengawas)</label>
              <input
                type="text"
                required
                value={tokenInput}
                onChange={(e) => setTokenInput(e.target.value.toUpperCase())}
                placeholder="Masukkan token ujian, contoh: A1B2C3"
                className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm font-mono uppercase tracking-wider focus:outline-none focus:ring-2 focus:ring-[#0F2D6B]"
              />
            </div>

            <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={agreeRules}
                onChange={(e) => setAgreeRules(e.target.checked)}
                className="mt-0.5 rounded border-slate-300"
              />
              <span>Saya menyatakan identitas di atas benar, telah membaca peraturan ujian, dan siap memulai ujian.</span>
            </label>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setSelectedExamToStart(null)}
                className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={startingExam || !agreeRules}
                className="px-4 py-2 text-sm font-semibold text-white bg-[#0F2D6B] hover:bg-blue-900 rounded-lg disabled:opacity-50"
              >
                {startingExam ? 'Mempersiapkan Soal...' : 'Mulai Ujian Sekarang'}
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}

// ==================== EXAM ENGINE WORKSPACE ====================
function ExamRunner({
  attemptId,
  initialSessionToken,
  branding,
  user,
  onFinished,
}: {
  attemptId: number;
  initialSessionToken: string;
  branding: BrandingStatus;
  user: CurrentUser;
  onFinished: () => void;
}) {
  const { pushToast } = useToast();
  const [attempt, setAttempt] = useState<AttemptInfo | null>(null);
  const [questions, setQuestions] = useState<ExamQuestion[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [remainingSeconds, setRemainingSeconds] = useState(0);
  const [saveState, setSaveState] = useState<'Tersimpan' | 'Menyimpan...' | 'Gagal Simpan'>('Tersimpan');
  const [isOnline, setIsOnline] = useState<boolean>(navigator.onLine);
  const [showSubmitModal, setShowSubmitModal] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [loading, setLoading] = useState(true);
  const [securityBanner, setSecurityBanner] = useState<string>('');
  const sessionTokenRef = useRef(initialSessionToken);

  const loadAttempt = useCallback(async () => {
    setLoading(true);
    try {
      const headers: Record<string, string> = {};
      if (sessionTokenRef.current) headers['X-Attempt-Token'] = sessionTokenRef.current;
      const data = await apiFetch<{ attempt: AttemptInfo; questions: ExamQuestion[] }>(`/api/student/attempts/${attemptId}`, {
        headers,
      });
      setAttempt(data.attempt);
      sessionTokenRef.current = data.attempt.session_token;
      setQuestions(data.questions);
      setRemainingSeconds(data.attempt.remaining_seconds);
    } catch (err: unknown) {
      pushToast('error', err instanceof Error ? err.message : 'Sesi ujian berakhir.');
      onFinished();
    } finally {
      setLoading(false);
    }
  }, [attemptId, pushToast, onFinished]);

  useEffect(() => {
    loadAttempt();
  }, [loadAttempt]);

  // Server-synced countdown & heartbeat
  useEffect(() => {
    if (!attempt) return;
    const tick = setInterval(() => {
      setRemainingSeconds((prev) => {
        if (prev <= 1) {
          clearInterval(tick);
          handleAutoSubmit();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    const hb = setInterval(async () => {
      if (!navigator.onLine) return;
      try {
        const res = await apiFetch<{ status: string; remaining_seconds: number }>(`/api/student/attempts/${attemptId}/heartbeat`, {
          method: 'POST',
          body: JSON.stringify({}),
        });
        if (res.status !== 'in_progress') {
          pushToast('info', 'Ujian telah diakhiri atau dikumpulkan otomatis oleh server.');
          onFinished();
        } else {
          setRemainingSeconds(res.remaining_seconds);
        }
      } catch {
        // Ignore transient network errors; handled by offline listener
      }
    }, 10000);

    return () => {
      clearInterval(tick);
      clearInterval(hb);
    };
  }, [attempt, attemptId]);

  // Anti-cheating Browser Activity & Network Separation Listeners
  useEffect(() => {
    if (!attempt) return;

    const sendEvent = async (eventType: string, category: 'security' | 'network' | 'session', details: string) => {
      try {
        const res = await apiFetch<{ warning_count: number; warning_level: string }>(
          `/api/student/attempts/${attemptId}/security-event`,
          {
            method: 'POST',
            body: JSON.stringify({ event_type: eventType, category, details }),
          }
        );
        if (category === 'security') {
          setAttempt((prev) =>
            prev ? { ...prev, warning_count: res.warning_count, warning_level: res.warning_level } : prev
          );
          setSecurityBanner(`Aktivitas tercatat (${res.warning_level}): ${details}`);
        }
      } catch {
        // Ignore if offline
      }
    };

    const onVisibility = () => {
      if (document.hidden) {
        sendEvent('TAB_SWITCH_OR_HIDDEN', 'security', 'Siswa berpindah tab atau meminimalkan jendela ujian');
      } else {
        sendEvent('RETURN_TO_EXAM', 'session', 'Siswa kembali ke halaman ujian');
      }
    };

    const onBlur = () => {
      sendEvent('WINDOW_BLUR', 'security', 'Halaman ujian kehilangan fokus');
    };

    const onFullscreen = () => {
      if (!document.fullscreenElement) {
        sendEvent('EXIT_FULLSCREEN', 'security', 'Siswa keluar dari mode layar penuh');
      }
    };

    const onOffline = () => {
      setIsOnline(false);
      sendEvent('NETWORK_OFFLINE', 'network', 'Koneksi internet perangkat terputus sementara');
    };

    const onOnline = () => {
      setIsOnline(true);
      sendEvent('NETWORK_ONLINE', 'network', 'Koneksi internet perangkat tersambung kembali');
    };

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('blur', onBlur);
    document.addEventListener('fullscreenchange', onFullscreen);
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);

    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('fullscreenchange', onFullscreen);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
    };
  }, [attempt?.id]);

  async function handleAutoSubmit() {
    if (submitting) return;
    setSubmitting(true);
    try {
      await apiFetch(`/api/student/attempts/${attemptId}/submit`, {
        method: 'POST',
        body: JSON.stringify({ auto: true }),
      });
      pushToast('info', 'Waktu habis. Jawaban Anda telah dikumpulkan otomatis.');
      onFinished();
    } catch {
      onFinished();
    }
  }

  async function saveAnswer(q: ExamQuestion, nextOptionIds: number[], nextEssayText: string, nextFlag: boolean) {
    setSaveState('Menyimpan...');
    setQuestions((prev) =>
      prev.map((item) =>
        item.question_id === q.question_id
          ? {
              ...item,
              is_flagged: nextFlag,
              saved_answer: {
                selected_option_ids: nextOptionIds,
                essay_text: nextEssayText,
                saved_at: new Date().toISOString(),
              },
            }
          : item
      )
    );

    try {
      await apiFetch(`/api/student/attempts/${attemptId}/answer`, {
        method: 'POST',
        body: JSON.stringify({
          question_id: q.question_id,
          selected_option_ids: nextOptionIds,
          essay_text: nextEssayText,
          is_flagged: nextFlag,
          session_token: sessionTokenRef.current,
        }),
      });
      setSaveState('Tersimpan');
    } catch (err: unknown) {
      setSaveState('Gagal Simpan');
      pushToast('error', err instanceof Error ? err.message : 'Gagal menyimpan jawaban.');
    }
  }

  async function handleManualSubmit() {
    setSubmitting(true);
    try {
      await apiFetch(`/api/student/attempts/${attemptId}/submit`, {
        method: 'POST',
        body: JSON.stringify({ auto: false }),
      });
      if (document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
      }
      pushToast('success', 'Ujian berhasil dikumpulkan.');
      onFinished();
    } catch (err: unknown) {
      pushToast('error', err instanceof Error ? err.message : 'Gagal mengumpulkan ujian.');
      setSubmitting(false);
    }
  }

  if (loading || !attempt || questions.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-600">
        Memuat lembar ujian dan menyinkronkan waktu server...
      </div>
    );
  }

  const currentQ = questions[currentIndex];
  const answeredCount = questions.filter(
    (q) => q.saved_answer.selected_option_ids.length > 0 || q.saved_answer.essay_text.trim().length > 0
  ).length;
  const flaggedCount = questions.filter((q) => q.is_flagged).length;

  return (
    <div className="space-y-4">
      {/* Top Exam Header Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <SchoolLogo logoUrl={branding.logoUrl} schoolName={branding.schoolName} size="sm" />
          <div>
            <h2 className="text-sm sm:text-base font-bold text-slate-900">{attempt.exam_title}</h2>
            <div className="text-xs text-slate-500">
              {attempt.subject_name} · Pengawas: {attempt.teacher_name} · {user.full_name}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-3 flex-wrap">
          <span className={`inline-flex items-center gap-1.5 text-xs font-semibold ${isOnline ? 'text-emerald-700' : 'text-red-600'}`}>
            {isOnline ? <Wifi className="w-4 h-4" /> : <WifiOff className="w-4 h-4" />}
            {isOnline ? 'Terhubung' : 'Koneksi Terputus'}
          </span>

          <span className="text-xs font-medium text-slate-600">
            Status: <span className="font-semibold text-slate-900">{saveState}</span>
          </span>

          <div className={`px-3 py-1.5 rounded-lg border font-mono text-sm font-bold tabular-nums flex items-center gap-1.5 ${
            remainingSeconds <= 300 ? 'bg-red-50 border-red-200 text-red-700' : 'bg-blue-50 border-blue-200 text-[#0F2D6B]'
          }`}>
            <Clock className="w-4 h-4" />
            {formatSeconds(remainingSeconds)}
          </div>

          <button
            type="button"
            onClick={() => document.documentElement.requestFullscreen?.().catch(() => {})}
            className="p-2 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50"
            title="Mode Layar Penuh"
          >
            <Maximize2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      {securityBanner && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 flex items-center justify-between gap-3 text-xs text-amber-900">
          <span className="flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 shrink-0 text-amber-700" />
            {securityBanner}
          </span>
          <button onClick={() => setSecurityBanner('')} className="font-semibold hover:underline">
            Tutup
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-4 gap-5 items-start">
        {/* Main Question Area */}
        <div className="lg:col-span-3 bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5">
          <div className="flex items-center justify-between pb-4 border-b border-slate-100">
            <div className="text-sm font-bold text-[#0F2D6B] tabular-nums">
              Soal Nomor {currentQ.display_order} dari {questions.length}
            </div>
            <button
              type="button"
              onClick={() =>
                saveAnswer(
                  currentQ,
                  currentQ.saved_answer.selected_option_ids,
                  currentQ.saved_answer.essay_text,
                  !currentQ.is_flagged
                )
              }
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors ${
                currentQ.is_flagged
                  ? 'bg-amber-50 border-amber-300 text-amber-800'
                  : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Bookmark className="w-3.5 h-3.5" />
              {currentQ.is_flagged ? 'Ditandai Ragu-Ragu' : 'Tandai Soal'}
            </button>
          </div>

          <div className="space-y-4">
            <p className="text-base text-slate-900 leading-relaxed whitespace-pre-line">{currentQ.question_text}</p>

            {currentQ.media_url && (
              <div className="border border-slate-200 rounded-lg p-2 inline-block bg-slate-50">
                <img
                  src={currentQ.media_url}
                  alt={`Lampiran soal nomor ${currentQ.display_order}`}
                  referrerPolicy="no-referrer"
                  className="max-h-72 rounded object-contain"
                />
              </div>
            )}

            {currentQ.math_formula && (
              <div className="bg-slate-50 border border-slate-200 rounded-lg px-4 py-3 font-mono text-sm text-slate-800">
                {currentQ.math_formula}
              </div>
            )}

            {currentQ.table_json && Array.isArray(currentQ.table_json) && (
              <div className="overflow-x-auto">
                <table className="border border-slate-300 text-xs">
                  <tbody>
                    {currentQ.table_json.map((row, rIdx) => (
                      <tr key={rIdx} className={rIdx === 0 ? 'bg-slate-100 font-semibold' : 'bg-white'}>
                        {row.map((cell, cIdx) => (
                          <td key={cIdx} className="border border-slate-300 px-3 py-1.5">
                            {cell}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Answer Input Area */}
          <div className="pt-2 space-y-2.5">
            {(currentQ.question_type === 'multiple_choice' || currentQ.question_type === 'true_false') &&
              currentQ.options.map((opt) => {
                const selected = currentQ.saved_answer.selected_option_ids.includes(opt.id);
                return (
                  <label
                    key={opt.id}
                    className={`flex items-start gap-3 p-3.5 rounded-lg border cursor-pointer transition-colors ${
                      selected
                        ? 'border-[#0F2D6B] bg-blue-50/70'
                        : 'border-slate-200 hover:border-slate-300 bg-white'
                    }`}
                  >
                    <input
                      type="radio"
                      name={`q_${currentQ.question_id}`}
                      checked={selected}
                      onChange={() => saveAnswer(currentQ, [opt.id], '', currentQ.is_flagged)}
                      className="mt-1"
                    />
                    <span className="font-bold text-sm text-slate-800 shrink-0">{opt.display_label}.</span>
                    <span className="text-sm text-slate-800">{opt.option_text}</span>
                  </label>
                );
              })}

            {currentQ.question_type === 'complex_multiple_choice' && (
              <>
                <div className="text-xs text-slate-500 mb-1">Pilihan Ganda Kompleks — Anda dapat memilih lebih dari satu jawaban.</div>
                {currentQ.options.map((opt) => {
                  const selected = currentQ.saved_answer.selected_option_ids.includes(opt.id);
                  return (
                    <label
                      key={opt.id}
                      className={`flex items-start gap-3 p-3.5 rounded-lg border cursor-pointer transition-colors ${
                        selected ? 'border-[#0F2D6B] bg-blue-50/70' : 'border-slate-200 hover:border-slate-300 bg-white'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={selected}
                        onChange={() => {
                          const prev = currentQ.saved_answer.selected_option_ids;
                          const next = selected ? prev.filter((id) => id !== opt.id) : [...prev, opt.id];
                          saveAnswer(currentQ, next, '', currentQ.is_flagged);
                        }}
                        className="mt-1 rounded"
                      />
                      <span className="font-bold text-sm text-slate-800 shrink-0">{opt.display_label}.</span>
                      <span className="text-sm text-slate-800">{opt.option_text}</span>
                    </label>
                  );
                })}
              </>
            )}

            {currentQ.question_type === 'essay' && (
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">Jawaban Esai Anda</label>
                <textarea
                  rows={6}
                  value={currentQ.saved_answer.essay_text}
                  onChange={(e) => {
                    const val = e.target.value;
                    setQuestions((prev) =>
                      prev.map((item) =>
                        item.question_id === currentQ.question_id
                          ? { ...item, saved_answer: { ...item.saved_answer, essay_text: val } }
                          : item
                      )
                    );
                  }}
                  onBlur={(e) => saveAnswer(currentQ, [], e.target.value, currentQ.is_flagged)}
                  placeholder="Ketik jawaban esai Anda di sini... Jawaban otomatis tersimpan saat Anda berpindah atau selesai mengetik."
                  className="w-full rounded-lg border border-slate-300 p-3.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#0F2D6B]"
                />
                <div className="flex justify-end mt-2">
                  <button
                    type="button"
                    onClick={() => saveAnswer(currentQ, [], currentQ.saved_answer.essay_text, currentQ.is_flagged)}
                    className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 hover:bg-slate-50"
                  >
                    Simpan Jawaban Esai
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Bottom Prev / Next / Submit */}
          <div className="pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              disabled={!attempt.allow_navigation || currentIndex === 0}
              onClick={() => setCurrentIndex((i) => Math.max(0, i - 1))}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              <ChevronLeft className="w-4 h-4" />
              Sebelumnya
            </button>

            <div className="flex items-center gap-2">
              {currentIndex < questions.length - 1 ? (
                <button
                  type="button"
                  onClick={() => setCurrentIndex((i) => Math.min(questions.length - 1, i + 1))}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0F2D6B] hover:bg-blue-900 text-white text-sm font-semibold"
                >
                  Selanjutnya
                  <ChevronRight className="w-4 h-4" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowSubmitModal(true)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold"
                >
                  <Send className="w-4 h-4" />
                  Kumpulkan Ujian
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Question Navigator Sidebar */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900">Navigasi Nomor Soal</h3>
            <span className="text-xs font-mono text-slate-500">
              {answeredCount}/{questions.length}
            </span>
          </div>

          <div className="grid grid-cols-5 gap-2">
            {questions.map((q, idx) => {
              const isAnswered = q.saved_answer.selected_option_ids.length > 0 || q.saved_answer.essay_text.trim().length > 0;
              const isCurrent = idx === currentIndex;
              let btnClass = 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50';
              if (q.is_flagged) btnClass = 'bg-amber-100 border-amber-400 text-amber-900';
              else if (isAnswered) btnClass = 'bg-emerald-600 border-emerald-600 text-white';

              return (
                <button
                  key={q.question_id}
                  type="button"
                  disabled={!attempt.allow_navigation && idx < currentIndex}
                  onClick={() => setCurrentIndex(idx)}
                  className={`h-9 rounded-lg border text-xs font-bold tabular-nums transition-colors ${btnClass} ${
                    isCurrent ? 'ring-2 ring-[#0F2D6B] ring-offset-1' : ''
                  }`}
                >
                  {q.display_order}
                </button>
              );
            })}
          </div>

          <div className="pt-3 border-t border-slate-100 space-y-1.5 text-xs text-slate-600">
            <div>Terjawab: <span className="font-bold text-emerald-700 tabular-nums">{answeredCount}</span></div>
            <div>Belum dijawab: <span className="font-bold text-slate-900 tabular-nums">{questions.length - answeredCount}</span></div>
            <div>Ditandai ragu-ragu: <span className="font-bold text-amber-700 tabular-nums">{flaggedCount}</span></div>
          </div>

          <button
            type="button"
            onClick={() => setShowSubmitModal(true)}
            className="w-full py-2.5 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold flex items-center justify-center gap-2"
          >
            <CheckCircle2 className="w-4 h-4" />
            Kumpulkan Ujian
          </button>
        </div>
      </div>

      <ConfirmModal
        open={showSubmitModal}
        title="Konfirmasi Pengumpulan Ujian"
        message={`Anda telah menjawab ${answeredCount} dari ${questions.length} soal (${questions.length - answeredCount} belum dijawab, ${flaggedCount} ditandai). Setelah dikumpulkan, jawaban tidak dapat diubah lagi.`}
        confirmLabel="Ya, Kumpulkan Sekarang"
        danger={false}
        loading={submitting}
        onCancel={() => setShowSubmitModal(false)}
        onConfirm={handleManualSubmit}
      />
    </div>
  );
}

export function ProfileSection({ user, onSaved }: { user: CurrentUser; onSaved: () => void }) {
  const { pushToast } = useToast();
  const [fullName, setFullName] = useState(user.full_name);
  const [email, setEmail] = useState(user.email || '');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [saving, setSaving] = useState(false);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await apiFetch('/api/auth/profile', {
        method: 'PUT',
        body: JSON.stringify({
          full_name: fullName,
          email: email || null,
          current_password: currentPassword || undefined,
          new_password: newPassword || undefined,
        }),
      });
      setCurrentPassword('');
      setNewPassword('');
      pushToast('success', 'Profil berhasil diperbarui.');
      onSaved();
    } catch (err: unknown) {
      pushToast('error', err instanceof Error ? err.message : 'Gagal memperbarui profil.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="max-w-xl bg-white border border-slate-200 rounded-xl p-6">
      <h2 className="text-base font-bold text-slate-900 pb-4 border-b border-slate-100">Profil & Keamanan Akun</h2>
      <form onSubmit={handleSave} className="mt-4 space-y-4">
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">Username</label>
          <input type="text" disabled value={user.username} className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm text-slate-500" />
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Lengkap</label>
          <input
            type="text"
            required
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">Email</label>
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm"
          />
        </div>
        <div className="pt-3 border-t border-slate-100">
          <div className="text-xs font-bold text-slate-800 mb-3">Ubah Password (Opsional)</div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Password Saat Ini</label>
              <input
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Password Baru (Min 8)</label>
              <input
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm"
              />
            </div>
          </div>
        </div>
        <div className="flex justify-end pt-2">
          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2 rounded-lg bg-[#0F2D6B] hover:bg-blue-900 text-white text-sm font-semibold disabled:opacity-60"
          >
            {saving ? 'Menyimpan...' : 'Simpan Perubahan'}
          </button>
        </div>
      </form>
    </div>
  );
}
