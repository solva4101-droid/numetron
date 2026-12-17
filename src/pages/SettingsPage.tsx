import { useCallback, useEffect, useState } from 'react';
import type { AppSettings, BackupData, ThemePreference } from '../types';
import { useTheme } from '../theme';
import { APP_VERSION } from '../lib/appInfo';
import { pickTextFile, saveTextFile } from '../lib/fileio';
import { formatBytes, formatDateTime, formatPercent } from '../lib/format';
import { setHapticsAllowed } from '../lib/native';
import { UPDATE_LAST_CHECK_KEY } from '../engine/updateManager';
import { useUpdater } from '../update/updateContext';
import { cn } from '../lib/cn';
import { backupFilename, parseBackup } from '../db/backup';
import {
  clearAllData,
  exportBackup,
  getSettings,
  getStorageInfo,
  importBackup,
  manualRollup,
  saveSettings,
  type StorageInfo,
} from '../db/repo';
import { ThemeToggle } from '../components/ThemeToggle';
import { Toggle } from '../components/ui';
import {
  ArrowLeftIcon,
  CheckIcon,
  ClockIcon,
  DownloadIcon,
  InfoIcon,
  MonitorIcon,
  MoonIcon,
  RefreshIcon,
  ShieldIcon,
  SlidersIcon,
  SunIcon,
  TrashIcon,
  UploadIcon,
} from '../components/icons';

interface SettingsPageProps {
  onBack: () => void;
  /** Dipanggil setelah data lokal berubah (impor / rollup / hapus) agar App memuat ulang snapshot. */
  onDataChanged: () => Promise<void> | void;
}

type Notice = { tone: 'ok' | 'error' | 'info'; text: string };
type BusyAction = 'export' | 'import' | 'rollup' | 'clear' | null;

const THEME_OPTIONS: Array<{
  value: ThemePreference;
  label: string;
  Icon: typeof SunIcon;
}> = [
  { value: 'system', label: 'Sistem', Icon: MonitorIcon },
  { value: 'light', label: 'Terang', Icon: SunIcon },
  { value: 'dark', label: 'Gelap', Icon: MoonIcon },
];

function noticeClass(tone: Notice['tone']): string {
  if (tone === 'ok') return 'border-good/30 bg-good/10 text-good';
  if (tone === 'error') return 'border-bad/30 bg-bad/10 text-bad';
  return 'border-line bg-panel2 text-muted';
}

export default function SettingsPage({ onBack, onDataChanged }: SettingsPageProps) {
  const { preference, setPreference } = useTheme();
  const {
    phase: updatePhase,
    manifest: updateManifest,
    error: updateError,
    info: appInfo,
    ready: updateReady,
    canSelfUpdate,
    feedConfigured,
    checkNow,
    openDialog,
  } = useUpdater();
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [storage, setStorage] = useState<StorageInfo | null>(null);
  const [busy, setBusy] = useState<BusyAction>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [pendingImport, setPendingImport] = useState<{
    backup: BackupData;
    fileName: string;
  } | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);

  const refreshStorage = useCallback(async () => {
    try {
      setStorage(await getStorageInfo());
    } catch (err) {
      console.warn('[numetron] gagal membaca info penyimpanan', err);
    }
  }, []);

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const s = await getSettings();
        if (alive) setSettings(s);
      } catch (err) {
        console.warn('[numetron] gagal membaca pengaturan', err);
      }
      await refreshStorage();
    })();
    return () => {
      alive = false;
    };
  }, [refreshStorage]);

  const handleHaptics = async (checked: boolean) => {
    setSettings((s) => (s ? { ...s, hapticsEnabled: checked } : s));
    try {
      const next = await saveSettings({ hapticsEnabled: checked });
      setHapticsAllowed(next.hapticsEnabled);
      setSettings(next);
    } catch (err) {
      console.warn('[numetron] gagal menyimpan pengaturan', err);
      setNotice({ tone: 'error', text: 'Gagal menyimpan pengaturan ke penyimpanan lokal.' });
    }
  };

  const handleAutoUpdate = async (checked: boolean) => {
    setSettings((s) => (s ? { ...s, autoUpdateCheck: checked } : s));
    try {
      const next = await saveSettings({ autoUpdateCheck: checked });
      setSettings(next);
    } catch (err) {
      console.warn('[numetron] gagal menyimpan pengaturan pembaruan', err);
      setNotice({ tone: 'error', text: 'Gagal menyimpan pengaturan pembaruan.' });
    }
  };

  const handleExport = async () => {
    setBusy('export');
    setNotice(null);
    try {
      const backup = await exportBackup();
      const saved = await saveTextFile(
        backupFilename(),
        JSON.stringify(backup),
        'application/json',
      );
      if (saved === 'cancelled') {
        setNotice({
          tone: 'info',
          text: 'Ekspor dibatalkan. Tidak ada file yang dibagikan atau disimpan.',
        });
        return;
      }
      setNotice({
        tone: 'ok',
        text: `Backup diekspor: ${backup.sessions.length} sesi, ${backup.tagStats.length} profil pola, ${backup.personalBests.length} rekor, ${backup.mulCells.length} sel heatmap. ${saved === 'share' ? 'Pilih Simpan ke Files/Drive atau bagikan file JSON, lalu simpan di tempat aman.' : 'File JSON tersimpan di folder Unduhan perangkat.'}`,
      });
    } catch (err) {
      setNotice({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Gagal mengekspor data.',
      });
    } finally {
      setBusy(null);
    }
  };

  const handlePickImport = async () => {
    setNotice(null);
    setPendingImport(null);
    try {
      const file = await pickTextFile();
      if (!file) return;
      const parsed = parseBackup(file.text);
      setPendingImport({ backup: parsed, fileName: file.name });
    } catch (err) {
      setNotice({
        tone: 'error',
        text: err instanceof Error ? err.message : 'File backup tidak dapat dibaca.',
      });
    }
  };

  const handleConfirmImport = async () => {
    if (!pendingImport) return;
    setBusy('import');
    setNotice(null);
    try {
      const { backup, fileName } = pendingImport;
      const summary = await importBackup(backup);
      setPendingImport(null);
      if (backup.settings?.theme) setPreference(backup.settings.theme);
      try {
        setSettings(await getSettings());
      } catch {
        /* abaikan */
      }
      await onDataChanged();
      await refreshStorage();
      setNotice({
        tone: 'ok',
        text: `Impor "${fileName}" berhasil: ${summary.sessions} sesi, ${summary.tagStats} profil pola, ${summary.personalBests} rekor, ${summary.mulCells} sel heatmap dipulihkan.`,
      });
    } catch (err) {
      setNotice({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Gagal mengimpor backup.',
      });
    } finally {
      setBusy(null);
    }
  };

  const handleRollup = async () => {
    setBusy('rollup');
    setNotice(null);
    try {
      const plan = await manualRollup();
      setNotice({
        tone: 'ok',
        text:
          plan.updates.length > 0
            ? `${plan.updates.length} sesi lama berhasil diringkas. ${plan.detailedTotal} sesi terbaru tetap menyimpan detail soal.`
            : `Tidak ada yang perlu diringkas. ${plan.detailedTotal} sesi terbaru sudah menyimpan detail penuh dan ringkasan sesi lama tetap aman.`,
      });
      await onDataChanged();
      await refreshStorage();
    } catch (err) {
      setNotice({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Gagal meringkas log lama.',
      });
    } finally {
      setBusy(null);
    }
  };

  const handleClear = async () => {
    setBusy('clear');
    setNotice(null);
    try {
      await clearAllData();
      setConfirmClear(false);
      setPendingImport(null);
      await onDataChanged();
      await refreshStorage();
      setNotice({ tone: 'ok', text: 'Semua data lokal Numetron telah dihapus.' });
    } catch (err) {
      setNotice({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Gagal menghapus data.',
      });
    } finally {
      setBusy(null);
    }
  };

  const usedPercent =
    storage && storage.quotaBytes > 0
      ? Math.min(100, (storage.originUsageBytes / storage.quotaBytes) * 100)
      : null;

  let lastUpdateCheckAt: number | null = null;
  try {
    const raw = localStorage.getItem(UPDATE_LAST_CHECK_KEY);
    const parsed = raw === null ? NaN : Number(raw);
    if (Number.isFinite(parsed) && parsed > 0) lastUpdateCheckAt = parsed;
  } catch {
    /* localStorage tidak tersedia */
  }

  return (
    <div className="min-h-dvh bg-app pb-10 text-ink">
      <div className="mx-auto w-full max-w-2xl px-4 pt-3 sm:px-6">
        <header className="safe-top flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-line bg-panel px-3 text-sm font-semibold text-ink transition active:scale-95 hover:bg-panel2"
          >
            <ArrowLeftIcon size={16} />
            Kembali
          </button>
          <ThemeToggle />
        </header>

        <div className="mt-5">
          <p className="field-label flex items-center gap-1.5">
            <SlidersIcon size={13} />
            Preferensi &amp; Data Lokal
          </p>
          <h1 className="mt-1 text-2xl leading-tight font-extrabold tracking-tight text-ink sm:text-3xl">
            Pengaturan &amp; Data
          </h1>
          <p className="mt-1 text-xs leading-relaxed text-muted sm:text-sm">
            Tema, pengaturan getaran, monitor penyimpanan, serta backup JSON - semuanya diproses
            di perangkat ini tanpa server.
          </p>
        </div>

        {notice && (
          <div
            role="status"
            className={cn(
              'animate-fade mt-4 flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-xs leading-relaxed',
              noticeClass(notice.tone),
            )}
          >
            {notice.tone === 'ok' ? (
              <CheckIcon size={15} className="mt-0.5 shrink-0" />
            ) : (
              <InfoIcon size={15} className="mt-0.5 shrink-0" />
            )}
            <span>{notice.text}</span>
          </div>
        )}

        {/* -------------------------------------------------------- Tampilan */}
        <section className="card mt-5 p-4 sm:p-5" aria-labelledby="tampilan-heading">
          <h2 id="tampilan-heading" className="text-sm font-bold tracking-tight text-ink">
            Tampilan
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-muted">
            Tema default mengikuti pengaturan sistem perangkat. Pilihan manual disimpan di
            perangkat ini.
          </p>
          <div
            role="group"
            aria-label="Pilih tema"
            className="mt-3 grid grid-cols-3 gap-1.5 rounded-xl border border-line bg-panel2 p-1.5"
          >
            {THEME_OPTIONS.map(({ value, label, Icon }) => {
              const active = preference === value;
              return (
                <button
                  key={value}
                  type="button"
                  onClick={() => setPreference(value)}
                  aria-pressed={active}
                  className={cn(
                    'flex h-11 items-center justify-center gap-1.5 rounded-lg text-xs font-bold transition active:scale-95',
                    active
                      ? 'bg-accent text-accent-ink shadow-sm'
                      : 'text-muted hover:bg-panel hover:text-ink',
                  )}
                >
                  <Icon size={15} />
                  {label}
                </button>
              );
            })}
          </div>

          <div className="mt-3 border-t border-line pt-1">
            <Toggle
              checked={settings?.hapticsEnabled ?? true}
              onChange={(checked) => void handleHaptics(checked)}
              label="Getaran saat menekan tombol"
              description="Umpan balik haptik ringan pada numpad di perangkat Android yang mendukung."
            />
          </div>
        </section>

        {/* ------------------------------------------------------ Penyimpanan */}
        <section className="card mt-3 p-4 sm:p-5" aria-labelledby="storage-heading">
          <div className="flex items-center justify-between gap-2">
            <h2
              id="storage-heading"
              className="flex items-center gap-2 text-sm font-bold tracking-tight text-ink"
            >
              <ShieldIcon size={16} className="text-accent-strong" />
              Monitor Penyimpanan
            </h2>
            <button
              type="button"
              onClick={() => void refreshStorage()}
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-line bg-panel px-2 text-[11px] font-semibold text-muted transition active:scale-95 hover:text-ink"
            >
              <RefreshIcon size={12} />
              Muat ulang
            </button>
          </div>

          {storage ? (
            <>
              <div className="mt-3 flex items-baseline gap-2">
                <span className="tnum text-2xl leading-none font-extrabold tracking-tight text-ink">
                  {formatBytes(storage.dataBytes)}
                </span>
                <span className="text-[11px] text-muted">data Numetron (JSON backup)</span>
              </div>

              {usedPercent !== null ? (
                <div className="mt-3">
                  <div className="h-2 w-full overflow-hidden rounded-full bg-line">
                    <div
                      className={cn(
                        'h-full rounded-full transition-[width] duration-500',
                        usedPercent >= 80 ? 'bg-bad' : 'bg-accent',
                      )}
                      style={{ width: `${Math.max(2, usedPercent)}%` }}
                    />
                  </div>
                  <p className="tnum mt-1.5 text-[11px] leading-snug text-muted">
                    Perkiraan pemakaian situs: {formatBytes(storage.originUsageBytes)} dari kuota{' '}
                    {formatBytes(storage.quotaBytes)} ({formatPercent(usedPercent / 100)}). Target
                    total aplikasi + data tetap di bawah 100 MB.
                  </p>
                </div>
              ) : (
                <p className="mt-2 text-[11px] leading-snug text-muted">
                  Kuota origin tidak tersedia di lingkungan ini; ukuran di atas adalah perkiraan
                  isi data Numetron.
                </p>
              )}

              <dl className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
                {[
                  { label: 'Total sesi', value: String(storage.totalSessions) },
                  { label: 'Detail penuh', value: String(storage.detailedSessions) },
                  { label: 'Diringkas (rollup)', value: String(storage.rolledUpSessions) },
                  { label: 'Soal tercatat', value: String(storage.totalQuestions) },
                  { label: 'Profil pola', value: String(storage.tagStats) },
                  { label: 'Rekor PB', value: String(storage.personalBests) },
                ].map((item) => (
                  <div
                    key={item.label}
                    className="rounded-xl border border-line bg-panel2/60 px-3 py-2"
                  >
                    <dt className="text-[10px] font-semibold tracking-wide text-muted uppercase">
                      {item.label}
                    </dt>
                    <dd className="tnum mt-0.5 text-base font-extrabold text-ink">{item.value}</dd>
                  </div>
                ))}
              </dl>

              <p className="mt-3 flex items-start gap-2 rounded-xl bg-panel2/70 px-3 py-2 text-[11px] leading-relaxed text-muted">
                <InfoIcon size={14} className="mt-0.5 shrink-0" />
                <span>
                  Auto-rollup menyimpan detail butir soal hanya untuk 100 sesi terbaru. Sesi lebih
                  lama tetap menyimpan ringkasan metrik untuk grafik tren, Personal Best, dan
                  heatmap.
                </span>
              </p>

              <div className="mt-3 space-y-2">
                <button
                  type="button"
                  onClick={() => void handleRollup()}
                  disabled={busy !== null}
                  className="btn-secondary w-full"
                >
                  <RefreshIcon size={16} />
                  {busy === 'rollup' ? 'Meringkas…' : 'Ringkas Detail Lama Sekarang'}
                </button>

                {!confirmClear ? (
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmClear(true);
                      setNotice(null);
                    }}
                    disabled={busy !== null || storage.totalSessions === 0}
                    className="btn-ghost w-full text-bad hover:bg-bad/10 hover:text-bad"
                  >
                    <TrashIcon size={16} />
                    Hapus Semua Data
                  </button>
                ) : (
                  <div className="animate-fade rounded-xl border border-bad/30 bg-bad/10 p-3">
                    <p className="text-xs leading-relaxed text-ink">
                      Yakin menghapus <span className="font-bold">semua riwayat, profil kelemahan,
                      rekor, heatmap, dan pengaturan</span>? Tindakan ini tidak bisa dibatalkan.
                      Ekspor backup terlebih dahulu bila perlu.
                    </p>
                    <div className="mt-2.5 grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setConfirmClear(false)}
                        disabled={busy !== null}
                        className="btn-secondary h-10 text-xs"
                      >
                        Batal
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleClear()}
                        disabled={busy !== null}
                        className="inline-flex h-10 items-center justify-center gap-1.5 rounded-2xl bg-bad px-3 text-xs font-bold text-white transition active:scale-95 disabled:opacity-50"
                      >
                        <TrashIcon size={14} />
                        {busy === 'clear' ? 'Menghapus…' : 'Hapus Permanen'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </>
          ) : (
            <p className="mt-3 text-xs text-muted">Memuat informasi penyimpanan…</p>
          )}
        </section>

        {/* ---------------------------------------------------------- Backup */}
        <section className="card mt-3 p-4 sm:p-5" aria-labelledby="backup-heading">
          <h2 id="backup-heading" className="text-sm font-bold tracking-tight text-ink">
            Backup &amp; Portabilitas (JSON)
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-muted">
            Ekspor seluruh riwayat sesi, profil kelemahan, Personal Best, heatmap, dan pengaturan ke
            satu file <code className="font-mono text-[11px]">.json</code>. Impor kembali untuk
            memulihkan data setelah uninstall atau ganti perangkat.
          </p>

          <div className="mt-3 grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => void handleExport()}
              disabled={busy !== null}
              className="btn-primary"
            >
              <DownloadIcon size={16} />
              {busy === 'export' ? 'Mengekspor…' : 'Ekspor JSON'}
            </button>
            <button
              type="button"
              onClick={() => void handlePickImport()}
              disabled={busy !== null}
              className="btn-secondary"
            >
              <UploadIcon size={16} />
              Impor JSON
            </button>
          </div>

          {pendingImport && (
            <div className="animate-fade mt-3 rounded-xl border border-accent/35 bg-accent-soft/60 p-3">
              <p className="text-xs leading-relaxed text-ink">
                File <span className="font-bold">{pendingImport.fileName}</span> valid: berisi{' '}
                <span className="font-bold">{pendingImport.backup.sessions.length} sesi</span>,{' '}
                <span className="font-bold">{pendingImport.backup.tagStats.length} profil pola</span>
                , dan <span className="font-bold">{pendingImport.backup.personalBests.length} rekor</span>.
                Mengimpor akan <span className="font-bold">mengganti seluruh data lokal saat ini</span>.
              </p>
              <div className="mt-2.5 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setPendingImport(null)}
                  disabled={busy !== null}
                  className="btn-secondary h-10 text-xs"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={() => void handleConfirmImport()}
                  disabled={busy !== null}
                  className="btn-primary h-10 text-xs"
                >
                  {busy === 'import' ? 'Mengimpor…' : 'Ganti Semua Data'}
                </button>
              </div>
            </div>
          )}

          <p className="mt-3 text-[11px] leading-relaxed text-muted">
            Di APK Android, file backup dapat langsung dibagikan atau disimpan lewat menu
            Bagikan/Simpan File saat ekspor. Semua proses berjalan offline.
          </p>
        </section>

        {/* ------------------------------------------------------ Pembaruan */}
        <section className="card mt-3 p-4 sm:p-5" aria-labelledby="update-heading">
          <div className="flex items-center justify-between gap-2">
            <h2
              id="update-heading"
              className="flex items-center gap-2 text-sm font-bold tracking-tight text-ink"
            >
              <RefreshIcon size={16} className="text-accent-strong" />
              Pembaruan Aplikasi
            </h2>
            {appInfo && (
              <span className="tnum rounded-full bg-panel2 px-2.5 py-0.5 text-[11px] font-semibold text-muted">
                build {appInfo.versionCode}
              </span>
            )}
          </div>

          <p className="mt-1 text-xs leading-relaxed text-muted">
            {!updateReady
              ? 'Memuat info versi aplikasi…'
              : canSelfUpdate
                ? 'Periksa rilis terbaru, unduh langsung di dalam aplikasi, lalu pasang tanpa membuka browser. Data lokal (riwayat, rekor, heatmap) tetap aman karena pembaruan ditandatangani dengan kunci yang sama.'
                : !appInfo
                  ? 'Pembaruan dalam aplikasi hanya tersedia di APK Android. Di browser, muat ulang halaman untuk memakai versi terbaru.'
                  : !feedConfigured
                    ? 'Alamat feed pembaruan belum dikonfigurasi pada build ini. Build CI resmi mengisinya otomatis dari rilis GitHub.'
                    : 'Fitur pembaruan dalam aplikasi dinonaktifkan pada build ini.'}
          </p>

          {canSelfUpdate && (
            <>
              {updatePhase === 'available' && updateManifest && (
                <div className="animate-fade mt-3 rounded-2xl border border-accent/35 bg-accent-soft/60 p-3">
                  <p className="text-xs leading-relaxed text-ink">
                    Pembaruan{' '}
                    <span className="tnum font-extrabold">
                      v{updateManifest.version_name}
                    </span>{' '}
                    tersedia · build {updateManifest.version_code} ·{' '}
                    {formatBytes(updateManifest.apk_size_bytes)}
                  </p>
                  <button
                    type="button"
                    onClick={openDialog}
                    className="btn-primary mt-2.5 h-10 w-full text-xs"
                  >
                    <DownloadIcon size={15} />
                    Lihat Detail &amp; Pasang
                  </button>
                </div>
              )}

              {updatePhase === 'up_to_date' && (
                <p className="animate-fade mt-3 flex items-start gap-2 rounded-xl border border-good/30 bg-good/10 px-3 py-2 text-xs leading-relaxed text-good">
                  <CheckIcon size={15} className="mt-0.5 shrink-0" />
                  <span>
                    Numetron sudah memakai versi terbaru (build {appInfo?.versionCode ?? '-'}).
                  </span>
                </p>
              )}

              {updatePhase === 'error' && (
                <p
                  role="alert"
                  className="animate-fade mt-3 flex items-start gap-2 rounded-xl border border-bad/30 bg-bad/10 px-3 py-2 text-xs leading-relaxed text-bad"
                >
                  <InfoIcon size={15} className="mt-0.5 shrink-0" />
                  <span>{updateError ?? 'Gagal memeriksa pembaruan.'}</span>
                </p>
              )}

              {updatePhase === 'installer_opened' && updateManifest && (
                <div className="animate-fade mt-3 rounded-xl border border-good/30 bg-good/10 p-3">
                  <p className="flex items-start gap-2 text-xs leading-relaxed text-good">
                    <CheckIcon size={15} className="mt-0.5 shrink-0" />
                    <span>
                      Layar installer sudah dibuka. Jika belum muncul, buka lagi detail pembaruan
                      lalu tekan <span className="font-bold">Buka Installer Lagi</span>.
                    </span>
                  </p>
                  <button
                    type="button"
                    onClick={openDialog}
                    className="btn-secondary mt-2.5 h-10 w-full text-xs"
                  >
                    <DownloadIcon size={15} />
                    Buka Detail Pembaruan
                  </button>
                </div>
              )}

              {updatePhase === 'needs_permission' && updateManifest && (
                <div className="animate-fade mt-3 rounded-xl border border-warn/35 bg-warn/10 p-3">
                  <p className="flex items-start gap-2 text-xs leading-relaxed text-ink">
                    <InfoIcon size={15} className="mt-0.5 shrink-0 text-warn" />
                    <span>
                      Izinkan pemasangan dari Numetron di Pengaturan Android. File APK sudah
                      tersimpan di cache - lanjutkan tanpa mengunduh ulang.
                    </span>
                  </p>
                  <button
                    type="button"
                    onClick={openDialog}
                    className="btn-primary mt-2.5 h-10 w-full text-xs"
                  >
                    <ShieldIcon size={15} />
                    Lanjutkan Pemasangan
                  </button>
                </div>
              )}

              <button
                type="button"
                onClick={() => void checkNow()}
                disabled={updatePhase === 'checking' || updatePhase === 'downloading'}
                className="btn-secondary mt-3 w-full"
              >
                <RefreshIcon
                  size={16}
                  className={updatePhase === 'checking' ? 'animate-spin' : undefined}
                />
                {updatePhase === 'checking' ? 'Memeriksa Pembaruan…' : 'Cek Update'}
              </button>

              <div className="mt-2 border-t border-line pt-1">
                <Toggle
                  checked={settings?.autoUpdateCheck ?? true}
                  onChange={(checked) => void handleAutoUpdate(checked)}
                  label="Cek pembaruan otomatis"
                  description="Sekali saat aplikasi dibuka, maksimal setiap 30 menit. Bila sedang offline, pengecekan dilewati diam-diam."
                />
              </div>

              {lastUpdateCheckAt !== null && (
                <p className="mt-1 flex items-center gap-1.5 text-[11px] text-muted">
                  <ClockIcon size={12} />
                  Terakhir dicek: {formatDateTime(lastUpdateCheckAt)}
                </p>
              )}
            </>
          )}
        </section>

        {/* ----------------------------------------------------------- Tentang */}
        <section className="card mt-3 p-4 sm:p-5" aria-labelledby="about-heading">
          <h2 id="about-heading" className="text-sm font-bold tracking-tight text-ink">
            Tentang Numetron
          </h2>
          <dl className="mt-2.5 space-y-2 text-xs">
            <div className="flex items-center justify-between gap-3">
              <dt className="text-muted">Versi aplikasi</dt>
              <dd className="tnum font-bold text-ink">v{APP_VERSION}</dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="text-muted">Mode data</dt>
              <dd className="font-semibold text-ink">100% offline di perangkat</dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="text-muted">Penyimpanan</dt>
              <dd className="font-semibold text-ink">IndexedDB lokal (dexie)</dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="text-muted">Akun / server</dt>
              <dd className="font-semibold text-ink">Tidak ada</dd>
            </div>
          </dl>
          <p className="mt-3 text-[11px] leading-relaxed text-muted">
            Numetron mengukur kecepatan, akurasi, dan pola kelemahan berhitung dasar. Tidak ada
            pelacakan atau pengiriman data ke luar perangkat.
          </p>
        </section>
      </div>
    </div>
  );
}
