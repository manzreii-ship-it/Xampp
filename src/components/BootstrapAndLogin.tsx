import React, { useState } from 'react';
import { Eye, EyeOff, FileArchive, Lock, ShieldCheck, UserCheck } from 'lucide-react';
import { apiFetch, BrandingStatus, CurrentUser, setCsrfToken } from '../lib/api';
import { DownloadProjectZipButton, SchoolLogo, useToast } from './UI';

export function BootstrapInstaller({
  branding,
  onSuccess,
}: {
  branding: BrandingStatus;
  onSuccess: (user: CurrentUser) => void;
}) {
  const { pushToast } = useToast();
  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [npsn, setNpsn] = useState(branding.schoolNpsn || '20223112');
  const [address, setAddress] = useState(branding.schoolAddress || '');
  const [showPass, setShowPass] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (password !== confirmPassword) {
      setError('Konfirmasi password tidak cocok.');
      return;
    }
    if (password.length < 8) {
      setError('Password Super Admin minimal 8 karakter.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiFetch<{ csrfToken: string; user: CurrentUser }>('/api/auth/bootstrap', {
        method: 'POST',
        body: JSON.stringify({
          full_name: fullName,
          username,
          email: email || undefined,
          password,
          school_npsn: npsn,
          school_address: address,
        }),
      });
      setCsrfToken(res.csrfToken);
      pushToast('success', 'Akun Super Admin pertama berhasil dibuat. Installer telah dikunci.');
      onSuccess(res.user);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Gagal menyelesaikan instalasi.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-center py-8 px-4">
      <div className="max-w-xl w-full mx-auto space-y-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="p-2 rounded-lg bg-blue-50 text-[#0F2D6B] shrink-0">
              <FileArchive className="w-5 h-5" />
            </div>
            <div>
              <div className="text-xs font-bold text-slate-900">Paket Produksi PHP 8.2 + PDO MySQL (InfinityFree)</div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                SMART-EXAM-SMK-PATRIOT-1-BEKASI.zip · Siap upload ke shared hosting
              </div>
            </div>
          </div>
          <DownloadProjectZipButton variant="gold" showMeta className="w-full sm:w-auto" />
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8">
          <div className="flex items-center gap-4 pb-6 border-b border-slate-200">
            <SchoolLogo logoUrl={branding.logoUrl} schoolName={branding.schoolName} size="lg" />
            <div>
              <div className="text-xs font-semibold text-blue-800">Instalasi Awal Sistem</div>
              <h1 className="text-xl font-extrabold text-slate-900 mt-0.5">{branding.appName} — {branding.schoolName}</h1>
              <p className="text-xs text-slate-500 mt-0.5">
                Buat akun Super Admin pertama. Setelah selesai, halaman instalasi dikunci permanen di server.
              </p>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            {error && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">Nama Lengkap Super Admin</label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Contoh: Drs. Ahmad Fauzi, M.Pd."
                  className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-700"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">Username Login</label>
                <input
                  type="text"
                  required
                  minLength={4}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Minimal 4 karakter"
                  className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-700"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">Email Resmi (Opsional)</label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="admin@smkpatriot1bekasi.sch.id"
                  className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-700"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">Password (Min. 8 Karakter)</label>
                <div className="relative">
                  <input
                    type={showPass ? 'text' : 'password'}
                    required
                    minLength={8}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 pr-10 text-sm focus:outline-none focus:ring-2 focus:ring-blue-700"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPass(!showPass)}
                    className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-700"
                  >
                    {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">Ulangi Password</label>
                <input
                  type={showPass ? 'text' : 'password'}
                  required
                  minLength={8}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-700"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">NPSN Sekolah</label>
                <input
                  type="text"
                  value={npsn}
                  onChange={(e) => setNpsn(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-blue-700"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">Alamat Sekolah</label>
                <input
                  type="text"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-700"
                />
              </div>
            </div>

            <div className="pt-2">
              <button
                type="submit"
                disabled={loading}
                className="w-full flex items-center justify-center gap-2 rounded-lg bg-[#0F2D6B] hover:bg-blue-900 text-white font-semibold py-3 px-4 text-sm transition-colors disabled:opacity-60"
              >
                <ShieldCheck className="w-4 h-4 text-[#FACC15]" />
                {loading ? 'Menyimpan & Mengunci Installer...' : 'Buat Super Admin & Kunci Instalasi'}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}

export function LoginView({
  branding,
  onLoginSuccess,
}: {
  branding: BrandingStatus;
  onLoginSuccess: (user: CurrentUser) => void;
}) {
  const { pushToast } = useToast();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await apiFetch<{ csrfToken: string; user: CurrentUser }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ identifier, password }),
      });
      setCsrfToken(res.csrfToken);
      pushToast('success', `Selamat datang, ${res.user.full_name}`);
      onLoginSuccess(res.user);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Login gagal.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-between">
      <div className="h-1.5 bg-[#0F2D6B] w-full">
        <div className="h-full bg-[#FACC15] w-1/3" />
      </div>

      <main className="flex-1 flex items-center justify-center px-4 py-8">
        <div className="max-w-md w-full space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8">
            <div className="flex flex-col items-center text-center pb-6 border-b border-slate-200">
              <SchoolLogo logoUrl={branding.logoUrl} schoolName={branding.schoolName} size="lg" />
              <h1 className="text-2xl font-extrabold text-[#0F2D6B] mt-4 tracking-tight">{branding.appName}</h1>
              <p className="text-sm font-semibold text-slate-800 mt-0.5">{branding.schoolName}</p>
              <p className="text-xs text-slate-500 mt-1">Sistem Ujian Sekolah Mandiri Terintegrasi</p>
            </div>

            <form onSubmit={handleSubmit} className="mt-6 space-y-4">
              {error && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">Username atau Email</label>
                <input
                  type="text"
                  required
                  autoComplete="username"
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder="Masukkan username atau NIS/email"
                  className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#0F2D6B]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">Password</label>
                <div className="relative">
                  <input
                    type={showPass ? 'text' : 'password'}
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Masukkan password Anda"
                    className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 pr-10 text-sm focus:outline-none focus:ring-2 focus:ring-[#0F2D6B]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPass(!showPass)}
                    className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-700"
                    aria-label="Tampilkan atau sembunyikan password"
                  >
                    {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full flex items-center justify-center gap-2 rounded-lg bg-[#0F2D6B] hover:bg-blue-900 text-white font-semibold py-2.5 px-4 text-sm transition-colors disabled:opacity-60"
              >
                <Lock className="w-4 h-4 text-[#FACC15]" />
                {loading ? 'Memverifikasi...' : 'Masuk ke SMART EXAM'}
              </button>
            </form>

            <div className="mt-6 pt-4 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
              <span className="flex items-center gap-1.5">
                <UserCheck className="w-3.5 h-3.5 text-blue-700" />
                Super Admin · Guru Pengawas · Siswa
              </span>
              <span>Sesi Terenkripsi</span>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col gap-3">
            <div className="flex items-start gap-2.5">
              <FileArchive className="w-4 h-4 text-[#0F2D6B] shrink-0 mt-0.5" />
              <div>
                <div className="text-xs font-bold text-slate-900">Source Code Produksi PHP 8.2 &amp; MySQL</div>
                <div className="text-[11px] text-slate-500">
                  Unduh paket deploy InfinityFree tanpa perlu login terlebih dahulu.
                </div>
              </div>
            </div>
            <DownloadProjectZipButton variant="gold" showMeta className="w-full" />
          </div>
        </div>
      </main>

      <footer className="py-4 text-center text-xs text-slate-500 border-t border-slate-200 bg-white">
        {branding.appName} — {branding.schoolName} · {branding.schoolAddress || 'Kota Bekasi'}
      </footer>
    </div>
  );
}
