/** Format durasi mm:ss (atau hh:mm:ss bila 1 jam atau lebih). */
export function formatClock(ms: number): string {
  const safe = Number.isFinite(ms) && ms > 0 ? ms : 0;
  const totalSec = Math.max(0, Math.floor(safe / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  const mm = String(m).padStart(2, '0');
  const ss = String(s).padStart(2, '0');
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

/** Detik dengan pemisah desimal Indonesia, mis. 4,1. */
export function formatSeconds(ms: number, digits = 1): string {
  const safe = Number.isFinite(ms) && ms > 0 ? ms : 0;
  const sec = safe / 1000;
  return sec.toLocaleString('id-ID', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

/** Format angka jawaban dengan tanda minus tampilan. */
export function formatAnswer(value: number | null | undefined): string {
  if (value === null || value === undefined) return '-';
  return String(value).replace('-', '-');
}

/** Format persentase bulat. */
export function formatPercent(ratio: number): string {
  const safe = Number.isFinite(ratio) ? Math.min(1, Math.max(0, ratio)) : 0;
  return `${Math.round(safe * 100)}%`;
}

/** Format ukuran byte yang ramah manusia. */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  const units = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const v = bytes / Math.pow(1024, i);
  return `${v.toLocaleString('id-ID', { maximumFractionDigits: i === 0 ? 0 : 1 })} ${units[i]}`;
}

/** Format tanggal & waktu lokal singkat, mis. "17 Des 2026, 14.05". */
export function formatDateTime(ts: number): string {
  try {
    return new Date(ts).toLocaleString('id-ID', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return new Date(ts).toISOString();
  }
}

/** Format tanggal singkat untuk sumbu grafik, mis. "17/12". */
export function formatShortDate(ts: number): string {
  try {
    return new Date(ts).toLocaleDateString('id-ID', { day: 'numeric', month: 'short' });
  } catch {
    return new Date(ts).toISOString().slice(5, 10);
  }
}
