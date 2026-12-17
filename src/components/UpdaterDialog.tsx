import { useEffect } from 'react';
import { formatBytes, formatDateTime } from '../lib/format';
import { normalizeChangelog } from '../engine/updateManager';
import { useUpdater } from '../update/updateContext';
import {
  CheckIcon,
  DownloadIcon,
  InfoIcon,
  RefreshIcon,
  ShieldIcon,
  XIcon,
} from './icons';

function releaseDate(iso: string): string | null {
  if (!iso) return null;
  const ts = Date.parse(iso);
  return Number.isNaN(ts) ? null : formatDateTime(ts);
}

/**
 * Dialog/banner pembaruan global: changelog, unduh dengan progress 0-100%,
 * verifikasi SHA-256 (native), lalu buka installer Android via FileProvider.
 */
export default function UpdaterDialog() {
  const {
    dialogOpen,
    phase,
    manifest,
    progress,
    error,
    info,
    startUpdate,
    closeDialog,
  } = useUpdater();

  // Tutup dengan tombol Escape (kecuali saat mengunduh).
  useEffect(() => {
    if (!dialogOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && phase !== 'downloading') closeDialog();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [dialogOpen, phase, closeDialog]);

  if (!dialogOpen || !manifest) return null;

  const downloading = phase === 'downloading';
  const changelog = normalizeChangelog(manifest.changelog);
  const published = releaseDate(manifest.updated_at);
  const pct = Math.max(0, Math.min(100, progress));

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center p-3 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="update-dialog-title"
    >
      <div
        className="absolute inset-0 bg-black/55 backdrop-blur-[2px]"
        onClick={() => {
          if (!downloading) closeDialog();
        }}
        aria-hidden="true"
      />

      <div className="animate-slide-up relative max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-3xl border border-line bg-panel p-5 shadow-2xl">
        <div className="flex items-start gap-3">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-accent-soft text-accent-strong">
            {phase === 'installer_opened' ? (
              <CheckIcon size={22} />
            ) : downloading ? (
              <DownloadIcon size={22} />
            ) : (
              <RefreshIcon size={22} />
            )}
          </span>
          <div className="min-w-0 flex-1">
            <h2
              id="update-dialog-title"
              className="text-lg leading-tight font-extrabold tracking-tight text-ink"
            >
              {phase === 'installer_opened'
                ? 'Installer Dibuka'
                : downloading
                  ? 'Mengunduh Pembaruan'
                  : 'Pembaruan Tersedia'}
            </h2>
            <p className="tnum mt-0.5 text-xs text-muted">
              Numetron v{manifest.version_name} · build {manifest.version_code}
            </p>
          </div>
          <button
            type="button"
            onClick={closeDialog}
            disabled={downloading}
            aria-label="Tutup dialog pembaruan"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-line bg-panel2 text-muted transition hover:text-ink active:scale-95 disabled:opacity-40"
          >
            <XIcon size={16} />
          </button>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className="tnum rounded-full bg-accent-soft px-2.5 py-0.5 font-bold text-accent-strong">
            {formatBytes(manifest.apk_size_bytes)}
          </span>
          <span className="tnum inline-flex items-center gap-1 rounded-full bg-panel2 px-2.5 py-0.5 font-semibold text-muted">
            <ShieldIcon size={11} /> Checksum SHA-256
          </span>
          {info && (
            <span className="tnum rounded-full bg-panel2 px-2.5 py-0.5 font-semibold text-muted">
              Terpasang: build {info.versionCode}
            </span>
          )}
          {published && (
            <span className="tnum rounded-full bg-panel2 px-2.5 py-0.5 font-semibold text-muted">
              {published}
            </span>
          )}
        </div>

        {changelog.length > 0 && (
          <div className="mt-3.5 rounded-2xl border border-line bg-panel2/60 p-3.5">
            <p className="text-[10px] font-bold tracking-[0.12em] text-muted uppercase">
              Yang baru
            </p>
            <ul className="mt-1.5 space-y-1.5">
              {changelog.map((line, i) => (
                <li key={`${i}-${line}`} className="flex gap-2 text-xs leading-relaxed text-ink">
                  <span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-accent" />
                  <span>{line}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* ------------------------------------------------ Status / Progress */}
        {phase === 'available' && (
          <p className="mt-3.5 text-xs leading-relaxed text-muted">
            Unduh dan pasang langsung dari dalam aplikasi. Data lokal (riwayat, rekor, heatmap)
            tetap aman karena pembaruan ditandatangani dengan kunci yang sama.
          </p>
        )}

        {downloading && (
          <div className="mt-4" aria-live="polite">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-xs font-semibold text-ink">
                {pct >= 100 ? 'Memverifikasi SHA-256 & membuka installer…' : 'Mengunduh latest.apk…'}
              </span>
              <span className="tnum text-sm font-extrabold text-accent-strong">{pct}%</span>
            </div>
            <div
              className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-line"
              role="progressbar"
              aria-label="Progres unduhan pembaruan"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={pct}
            >
              <div
                className="h-full rounded-full bg-accent transition-[width] duration-200 ease-out"
                style={{ width: `${Math.max(3, pct)}%` }}
              />
            </div>
            <p className="mt-2 text-[11px] leading-relaxed text-muted">
              Jangan tutup aplikasi. Setelah selesai, layar installer Android akan terbuka dan
              kamu tinggal menekan <span className="font-bold text-ink">Perbarui / Install</span>.
            </p>
          </div>
        )}

        {phase === 'needs_permission' && (
          <div className="mt-3.5 flex items-start gap-2.5 rounded-2xl border border-warn/35 bg-warn/10 p-3.5">
            <InfoIcon size={16} className="mt-0.5 shrink-0 text-warn" />
            <div className="text-xs leading-relaxed text-ink">
              <p className="font-bold">Izinkan pemasangan dari Numetron</p>
              <p className="mt-1 text-muted">
                Layar Pengaturan Android sudah dibuka. Aktifkan{' '}
                <span className="font-semibold text-ink">Izinkan dari sumber ini</span> untuk
                Numetron, lalu kembali ke sini dan tekan{' '}
                <span className="font-semibold text-ink">Pasang Sekarang</span>. File APK sudah
                tersimpan di cache - tidak perlu mengunduh ulang.
              </p>
            </div>
          </div>
        )}

        {phase === 'installer_opened' && (
          <div className="mt-3.5 flex items-start gap-2.5 rounded-2xl border border-good/35 bg-good/10 p-3.5">
            <CheckIcon size={16} className="mt-0.5 shrink-0 text-good" />
            <p className="text-xs leading-relaxed text-ink">
              Layar installer Android sudah terbuka. Ikuti langkahnya untuk memperbarui Numetron.
              Jika layar installer tidak muncul, tekan{' '}
              <span className="font-semibold">Buka Installer Lagi</span>.
            </p>
          </div>
        )}

        {phase === 'error' && (
          <div
            role="alert"
            className="mt-3.5 flex items-start gap-2.5 rounded-2xl border border-bad/35 bg-bad/10 p-3.5"
          >
            <InfoIcon size={16} className="mt-0.5 shrink-0 text-bad" />
            <div className="text-xs leading-relaxed text-ink">
              <p className="font-bold text-bad">Pembaruan gagal</p>
              <p className="mt-0.5 text-muted">{error ?? 'Terjadi kesalahan tak terduga.'}</p>
            </div>
          </div>
        )}

        {/* --------------------------------------------------------- Tombol aksi */}
        <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row">
          {phase === 'available' && (
            <>
              <button type="button" onClick={closeDialog} className="btn-secondary flex-1">
                Nanti
              </button>
              <button
                type="button"
                onClick={() => void startUpdate()}
                className="btn-primary flex-1"
              >
                <DownloadIcon size={17} />
                Update Sekarang
              </button>
            </>
          )}

          {phase === 'needs_permission' && (
            <>
              <button type="button" onClick={closeDialog} className="btn-secondary flex-1">
                Nanti
              </button>
              <button
                type="button"
                onClick={() => void startUpdate()}
                className="btn-primary flex-1"
              >
                <ShieldIcon size={17} />
                Pasang Sekarang
              </button>
            </>
          )}

          {phase === 'installer_opened' && (
            <>
              <button type="button" onClick={closeDialog} className="btn-secondary flex-1">
                Tutup
              </button>
              <button
                type="button"
                onClick={() => void startUpdate()}
                className="btn-primary flex-1"
              >
                <RefreshIcon size={16} />
                Buka Installer Lagi
              </button>
            </>
          )}

          {phase === 'error' && (
            <>
              <button type="button" onClick={closeDialog} className="btn-secondary flex-1">
                Tutup
              </button>
              <button
                type="button"
                onClick={() => void startUpdate()}
                className="btn-primary flex-1"
              >
                <RefreshIcon size={16} />
                Coba Lagi
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
