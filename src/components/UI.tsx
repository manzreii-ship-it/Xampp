import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import Chart from 'chart.js/auto';
import { AlertTriangle, CheckCircle2, Download, Info, X, XCircle } from 'lucide-react';

interface ToastItem {
  id: number;
  type: 'success' | 'error' | 'info';
  message: string;
}

interface ToastContextValue {
  pushToast: (type: 'success' | 'error' | 'info', message: string) => void;
}

const ToastContext = createContext<ToastContextValue>({ pushToast: () => {} });

export function useToast() {
  return useContext(ToastContext);
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const pushToast = useCallback((type: 'success' | 'error' | 'info', message: string) => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setToasts((prev) => [...prev, { id, type, message }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  return (
    <ToastContext.Provider value={{ pushToast }}>
      {children}
      <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm w-full px-4 sm:px-0 pointer-events-none no-print">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`pointer-events-auto flex items-start gap-3 rounded-lg border px-4 py-3 bg-white shadow-lg text-sm ${
              t.type === 'success'
                ? 'border-emerald-200 text-slate-900'
                : t.type === 'error'
                  ? 'border-red-200 text-slate-900'
                  : 'border-blue-200 text-slate-900'
            }`}
          >
            {t.type === 'success' && <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />}
            {t.type === 'error' && <XCircle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />}
            {t.type === 'info' && <Info className="w-5 h-5 text-blue-700 shrink-0 mt-0.5" />}
            <span className="flex-1 leading-snug">{t.message}</span>
            <button
              onClick={() => setToasts((prev) => prev.filter((item) => item.id !== t.id))}
              className="text-slate-400 hover:text-slate-700"
              aria-label="Tutup notifikasi"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function SchoolLogo({
  logoUrl,
  schoolName,
  size = 'md',
}: {
  logoUrl: string;
  schoolName: string;
  size?: 'sm' | 'md' | 'lg';
}) {
  const [failed, setFailed] = useState(false);
  const dim = size === 'lg' ? 'w-16 h-16' : size === 'sm' ? 'w-8 h-8' : 'w-11 h-11';

  useEffect(() => {
    setFailed(false);
  }, [logoUrl]);

  if (failed || !logoUrl) {
    return (
      <div className={`${dim} rounded-lg bg-[#0F2D6B] text-[#FACC15] flex items-center justify-center font-extrabold text-xs shrink-0 border border-blue-900`}>
        SP1
      </div>
    );
  }

  return (
    <img
      src={logoUrl}
      alt={`Logo ${schoolName}`}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`${dim} object-contain bg-transparent shrink-0`}
    />
  );
}

export function Modal({
  open,
  onClose,
  title,
  children,
  maxWidth = 'max-w-lg',
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  maxWidth?: string;
}) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 overflow-y-auto no-print">
      <div className={`bg-white rounded-xl border border-slate-200 w-full ${maxWidth} max-h-[90vh] flex flex-col shadow-xl`}>
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
          <h3 className="text-base font-bold text-slate-900">{title}</h3>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors"
            aria-label="Tutup dialog"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="p-5 overflow-y-auto flex-1">{children}</div>
      </div>
    </div>
  );
}

export function ConfirmModal({
  open,
  title,
  message,
  confirmLabel = 'Hapus',
  danger = true,
  loading = false,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  danger?: boolean;
  loading?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 no-print">
      <div className="bg-white rounded-xl border border-slate-200 max-w-md w-full p-6 shadow-xl">
        <div className="flex items-start gap-3">
          <div className={`p-2 rounded-lg shrink-0 ${danger ? 'bg-red-50 text-red-600' : 'bg-blue-50 text-blue-700'}`}>
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-base font-bold text-slate-900">{title}</h3>
            <p className="text-sm text-slate-600 mt-1 leading-relaxed">{message}</p>
          </div>
        </div>
        <div className="flex items-center justify-end gap-3 mt-6">
          <button
            type="button"
            onClick={onCancel}
            disabled={loading}
            className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap"
          >
            Batal
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={loading}
            className={`px-4 py-2 text-sm font-semibold text-white rounded-lg whitespace-nowrap ${
              danger ? 'bg-red-600 hover:bg-red-700' : 'bg-[#0F2D6B] hover:bg-blue-900'
            } disabled:opacity-60`}
          >
            {loading ? 'Memproses...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

export function StatCard({
  label,
  value,
  subtext,
  accent = 'blue',
}: {
  label: string;
  value: string | number;
  subtext?: string;
  accent?: 'blue' | 'gold' | 'slate' | 'emerald';
}) {
  const accentText =
    accent === 'gold'
      ? 'text-amber-600'
      : accent === 'emerald'
        ? 'text-emerald-700'
        : accent === 'blue'
          ? 'text-[#0F2D6B]'
          : 'text-slate-900';

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-5">
      <div className="text-xs font-medium text-slate-500">{label}</div>
      <div className={`text-2xl font-extrabold mt-2 tabular-nums ${accentText}`}>{value}</div>
      {subtext && <div className="text-xs text-slate-500 mt-1">{subtext}</div>}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
      <h4 className="text-base font-bold text-slate-900">{title}</h4>
      <p className="text-sm text-slate-500 mt-1 max-w-md mx-auto">{description}</p>
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  );
}

export function Pagination({
  page,
  totalItems,
  pageSize,
  onPageChange,
}: {
  page: number;
  totalItems: number;
  pageSize: number;
  onPageChange: (p: number) => void;
}) {
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  if (totalItems <= pageSize) return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 pt-4 text-xs text-slate-600">
      <span className="tabular-nums">
        Menampilkan {(page - 1) * pageSize + 1}–{Math.min(page * pageSize, totalItems)} dari {totalItems} data
      </span>
      <div className="flex items-center gap-1.5">
        <button
          onClick={() => onPageChange(Math.max(1, page - 1))}
          disabled={page <= 1}
          className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-40"
        >
          Sebelumnya
        </button>
        <span className="px-2 font-medium tabular-nums">
          Hal {page} / {totalPages}
        </span>
        <button
          onClick={() => onPageChange(Math.min(totalPages, page + 1))}
          disabled={page >= totalPages}
          className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-40"
        >
          Berikutnya
        </button>
      </div>
    </div>
  );
}

export function ChartPanel({
  type,
  labels,
  datasets,
  height = 240,
}: {
  type: 'bar' | 'doughnut';
  labels: string[];
  datasets: Array<{ label: string; data: number[]; backgroundColor: string | string[] }>;
  height?: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const chartRef = useRef<Chart | null>(null);

  useEffect(() => {
    if (!canvasRef.current) return;
    if (chartRef.current) {
      chartRef.current.destroy();
    }
    chartRef.current = new Chart(canvasRef.current, {
      type,
      data: { labels, datasets },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: {
            display: type === 'doughnut',
            position: 'bottom',
          },
        },
        scales:
          type === 'bar'
            ? {
                y: { beginAtZero: true, max: 100, grid: { color: '#f1f5f9' } },
                x: { grid: { display: false } },
              }
            : undefined,
      },
    });
    return () => {
      chartRef.current?.destroy();
    };
  }, [type, labels, datasets]);

  return (
    <div style={{ height }} className="relative w-full">
      <canvas ref={canvasRef} />
    </div>
  );
}

const PROJECT_ZIP_FILENAME = 'SMART-EXAM-SMK-PATRIOT-1-BEKASI.zip';
const PROJECT_ZIP_URL = `/download/${PROJECT_ZIP_FILENAME}`;

export function DownloadProjectZipButton({
  variant = 'primary',
  size = 'md',
  showMeta = false,
  className = '',
}: {
  variant?: 'primary' | 'gold' | 'outline';
  size?: 'sm' | 'md';
  showMeta?: boolean;
  className?: string;
}) {
  const { pushToast } = useToast();
  const [downloading, setDownloading] = useState(false);
  const [zipSizeKb, setZipSizeKb] = useState<string | null>(null);

  useEffect(() => {
    if (!showMeta) return;
    let active = true;
    fetch('/api/package/info')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (active && data?.available && typeof data.size === 'number') {
          setZipSizeKb(`${(data.size / 1024).toFixed(1)} KB`);
        }
      })
      .catch(() => {
        // optional metadata
      });
    return () => {
      active = false;
    };
  }, [showMeta]);

  async function handleDownload(e: React.MouseEvent<HTMLAnchorElement>) {
    e.preventDefault();
    if (downloading) return;
    setDownloading(true);
    try {
      const res = await fetch(PROJECT_ZIP_URL, { method: 'GET', cache: 'no-store' });
      const contentType = (res.headers.get('content-type') || '').toLowerCase();
      if (!res.ok || !contentType.includes('zip')) {
        throw new Error('Respon server bukan arsip ZIP yang valid.');
      }

      const buf = await res.arrayBuffer();
      const bytes = new Uint8Array(buf);
      if (bytes.length < 4 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
        throw new Error('File yang diterima bukan format arsip ZIP (header PK tidak valid).');
      }

      const blob = new Blob([buf], { type: 'application/zip' });
      const blobUrl = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = blobUrl;
      anchor.download = PROJECT_ZIP_FILENAME;
      anchor.rel = 'noopener';
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);

      pushToast('success', `Mengunduh ${PROJECT_ZIP_FILENAME} (${(bytes.length / 1024).toFixed(1)} KB).`);
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? `${err.message} Mencoba unduhan langsung...` : 'Gagal memverifikasi ZIP. Mencoba unduhan langsung...'
      );
      window.location.assign(PROJECT_ZIP_URL);
    } finally {
      setDownloading(false);
    }
  }

  const styleVariant =
    variant === 'gold'
      ? 'bg-[#FACC15] hover:bg-amber-300 text-[#0F2D6B] border border-amber-400'
      : variant === 'outline'
        ? 'bg-white hover:bg-slate-50 text-[#0F2D6B] border border-slate-300'
        : 'bg-[#0F2D6B] hover:bg-blue-900 text-white border border-[#0F2D6B]';

  const sizeStyle = size === 'sm' ? 'px-3 py-1.5 text-xs gap-1.5' : 'px-4 py-2.5 text-xs sm:text-sm gap-2';

  return (
    <a
      href={PROJECT_ZIP_URL}
      download={PROJECT_ZIP_FILENAME}
      onClick={handleDownload}
      aria-busy={downloading}
      className={`inline-flex items-center justify-center rounded-lg font-bold tracking-wide transition-colors whitespace-nowrap shrink-0 ${styleVariant} ${sizeStyle} ${downloading ? 'opacity-70 pointer-events-none' : ''} ${className}`}
    >
      <Download className={`w-4 h-4 shrink-0 ${variant === 'primary' ? 'text-[#FACC15]' : 'text-[#0F2D6B]'}`} />
      <span>{downloading ? 'MENGUNDUH ZIP...' : 'DOWNLOAD PROJECT ZIP'}</span>
      {showMeta && zipSizeKb && <span className="font-mono text-[11px] opacity-80">({zipSizeKb})</span>}
    </a>
  );
}

