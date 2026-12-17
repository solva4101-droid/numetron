import { useEffect } from 'react';
import { formatBytes } from '../lib/format';
import { normalizeChangelog } from '../engine/updateManager';
import { APP_VERSION } from '../lib/appInfo';
import { getReleasePageUrl } from '../lib/updater';
import { useUpdater } from '../update/updateContext';
import { CheckIcon, DownloadIcon, InfoIcon, RefreshIcon, XIcon } from './icons';

function friendlyPhaseTitle(phase: string, hasManifest: boolean): string {
  switch (phase) {
    case 'checking':
      return 'Mengecek Pembaruan';
    case 'up_to_date':
      return 'Aplikasi Sudah Terbaru';
    case 'available':
      return 'Pembaruan Tersedia';
    case 'downloading':
      return 'Mengunduh Pembaruan';
    case 'needs_permission':
      return 'Izinkan Pemasangan';
    case 'installer_opened':
      return 'Siap Dipasang';
    case 'error':
      return hasManifest ? 'Gagal Memperbarui' : 'Gagal Mengecek Pembaruan';
    default:
      return 'Pembaruan Aplikasi';
  }
}

export default function UpdaterDialog() {
  const {
    dialogOpen,
    phase,
    manifest,
    progress,
    error,
    info,
    checkNow,
    startUpdate,
    closeDialog,
  } = useUpdater();

  useEffect(() => {
    if (!dialogOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && phase !== 'downloading') closeDialog();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [dialogOpen, phase, closeDialog]);

  if (!dialogOpen) return null;

  const downloading = phase === 'downloading';
  const checking = phase === 'checking';
  const changelog = manifest ? normalizeChangelog(manifest.changelog) : [];
  const pct = Math.max(0, Math.min(100, progress));
  const currentVersion = info?.versionName || APP_VERSION;
  const latestVersion = manifest?.version_name;
  const title = friendlyPhaseTitle(phase, Boolean(manifest));
  const releasePageUrl = getReleasePageUrl();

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
          <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-2xl ${phase === 'up_to_date' || phase === 'installer_opened' ? 'bg-good/15 text-good' : phase === 'error' ? 'bg-bad/10 text-bad' : 'bg-accent-soft text-accent-strong'}`}>
            {phase === 'up_to_date' || phase === 'installer_opened' ? (
              <CheckIcon size={22} />
            ) : downloading ? (
              <DownloadIcon size={22} />
            ) : checking ? (
              <RefreshIcon size={22} className="animate-spin" />
            ) : phase === 'error' ? (
              <InfoIcon size={22} />
            ) : (
              <RefreshIcon size={22} />
            )}
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="update-dialog-title" className="text-lg leading-tight font-extrabold tracking-tight text-ink">
              {title}
            </h2>
            <p className="mt-0.5 text-xs text-muted">
              {manifest && latestVersion && latestVersion !== currentVersion
                ? `Versi ${latestVersion}${manifest.apk_size_bytes ? ` (${formatBytes(manifest.apk_size_bytes)})` : ''}`
                : `Versi ${currentVersion}`}
            </p>
          </div>
          <button
            type="button"
            onClick={closeDialog}
            disabled={downloading}
            aria-label="Tutup"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-line bg-panel2 text-muted transition hover:text-ink active:scale-95 disabled:opacity-40"
          >
            <XIcon size={16} />
          </button>
        </div>

        {checking && (
          <div className="mt-4 flex items-center gap-3 rounded-2xl border border-line bg-panel2/60 p-4" aria-live="polite">
            <RefreshIcon size={18} className="animate-spin text-accent-strong" />
            <p className="text-sm font-medium text-ink">Mengecek pembaruan...</p>
          </div>
        )}

        {phase === 'up_to_date' && (
          <div className="mt-4 rounded-2xl border border-good/30 bg-good/10 p-4">
            <p className="text-sm font-semibold text-ink">Aplikasi sudah versi terbaru.</p>
            <p className="mt-1 text-xs text-muted">Kamu sudah memakai versi paling baru.</p>
          </div>
        )}

        {phase === 'available' && (
          <>
            <p className="mt-4 text-sm leading-relaxed text-muted">Riwayat latihanmu tetap aman saat memperbarui.</p>
            {changelog.length > 0 && (
              <div className="mt-3.5 rounded-2xl border border-line bg-panel2/60 p-3.5">
                <p className="text-[10px] font-bold tracking-[0.12em] text-muted uppercase">Yang baru</p>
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
          </>
        )}

        {downloading && (
          <div className="mt-4" aria-live="polite">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-sm font-semibold text-ink">Mengunduh pembaruan... {pct}%</span>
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
              <div className="h-full rounded-full bg-accent transition-[width] duration-200 ease-out" style={{ width: `${Math.max(3, pct)}%` }} />
            </div>
            <p className="mt-2 text-xs leading-relaxed text-muted">Tunggu sebentar, jangan tutup aplikasi.</p>
          </div>
        )}

        {phase === 'needs_permission' && (
          <div className="mt-4 rounded-2xl border border-warn/35 bg-warn/10 p-4">
            <p className="text-sm font-bold text-ink">Izinkan pemasangan</p>
            <p className="mt-1 text-xs leading-relaxed text-muted">Aktifkan izin pemasangan di Pengaturan HP, lalu kembali ke sini dan tekan Pasang.</p>
          </div>
        )}

        {phase === 'installer_opened' && (
          <div className="mt-4 rounded-2xl border border-good/30 bg-good/10 p-4">
            <p className="text-sm font-bold text-ink">Siap dipasang</p>
            <p className="mt-1 text-xs leading-relaxed text-muted">Ikuti petunjuk di layar untuk menyelesaikan pembaruan.</p>
          </div>
        )}

        {phase === 'error' && (
          <div role="alert" className="mt-4 rounded-2xl border border-bad/35 bg-bad/10 p-4">
            <p className="text-sm font-bold text-bad">{manifest ? 'Gagal Mengunduh' : 'Gagal Mengecek Pembaruan'}</p>
            <p className="mt-1 text-xs leading-relaxed text-muted">{error ?? 'Periksa koneksi internet lalu coba lagi.'}</p>
          </div>
        )}

        <div className="mt-4 flex flex-col gap-2">
          {checking && (
            <button type="button" onClick={closeDialog} className="btn-secondary w-full">Tutup</button>
          )}

          {phase === 'up_to_date' && (
            <div className="flex flex-col-reverse gap-2 sm:flex-row">
              <button type="button" onClick={closeDialog} className="btn-secondary flex-1">Tutup</button>
              <button type="button" onClick={() => void checkNow()} className="btn-primary flex-1">
                <RefreshIcon size={16} />
                Cek Lagi
              </button>
            </div>
          )}

          {phase === 'available' && (
            <div className="flex flex-col-reverse gap-2 sm:flex-row">
              <button type="button" onClick={closeDialog} className="btn-secondary flex-1">Nanti</button>
              <button type="button" onClick={() => void startUpdate()} className="btn-primary flex-1">
                <DownloadIcon size={17} />
                Perbarui Sekarang
              </button>
            </div>
          )}

          {phase === 'needs_permission' && (
            <div className="flex flex-col-reverse gap-2 sm:flex-row">
              <button type="button" onClick={closeDialog} className="btn-secondary flex-1">Nanti</button>
              <button type="button" onClick={() => void startUpdate()} className="btn-primary flex-1">Pasang</button>
            </div>
          )}

          {phase === 'installer_opened' && (
            <div className="flex flex-col-reverse gap-2 sm:flex-row">
              <button type="button" onClick={closeDialog} className="btn-secondary flex-1">Tutup</button>
              <button type="button" onClick={() => void startUpdate()} className="btn-primary flex-1">Pasang Lagi</button>
            </div>
          )}

          {phase === 'error' && (
            <>
              <div className="flex flex-col-reverse gap-2 sm:flex-row">
                <button type="button" onClick={closeDialog} className="btn-secondary flex-1">Tutup</button>
                <button type="button" onClick={() => void (manifest ? startUpdate() : checkNow())} className="btn-primary flex-1">
                  <RefreshIcon size={16} />
                  Coba Lagi
                </button>
              </div>
              <button
                type="button"
                onClick={() => window.open(releasePageUrl, '_blank', 'noopener,noreferrer')}
                className="btn-secondary w-full"
              >
                Unduh Lewat Browser
              </button>
            </>
          )}

          {phase === 'idle' && (
            <button type="button" onClick={closeDialog} className="btn-secondary w-full">Tutup</button>
          )}
        </div>
      </div>
    </div>
  );
}
