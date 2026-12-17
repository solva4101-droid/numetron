import { useCallback, useEffect, useState } from 'react';
import type { AppSettings, ArenaKeypadSize, ArenaLayoutSlot, ArenaSubmitPosition, BackupData, ThemePreference } from '../types';
import { DEFAULT_ARENA_LAYOUT } from '../types';
import { useTheme } from '../theme';
import { APP_VERSION } from '../lib/appInfo';
import { pickTextFile, saveTextFile } from '../lib/fileio';
import { setHapticsAllowed } from '../lib/native';
import { playTap, setSoundEnabled } from '../lib/sound';
import { useUpdater } from '../update/updateContext';
import { cn } from '../lib/cn';
import { backupFilename, parseBackup } from '../db/backup';
import { clearAllData, exportBackup, getSettings, importBackup, saveSettings } from '../db/repo';
import { Toggle } from '../components/ui';
import { ArrowLeftIcon, CheckIcon, DownloadIcon, InfoIcon, MonitorIcon, MoonIcon, RefreshIcon, SunIcon, UploadIcon } from '../components/icons';

interface SettingsPageProps {
  onBack: () => void;
  onDataChanged: () => Promise<void> | void;
}

type Notice = { tone: 'ok' | 'error' | 'info'; text: string };
function friendlyStorageError(err: unknown, fallback: string): string {
  const raw = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  const msg = raw.toLowerCase();
  if (/permission|izin|denied/.test(msg)) return 'Izin penyimpanan tidak diberikan.';
  if (/no space|storage|disk full|quota|penyimpanan penuh/.test(msg)) return 'Penyimpanan perangkat penuh.';
  if (/cancel/.test(msg)) return 'Aksi dibatalkan.';
  if (/network|fetch|timeout/.test(msg)) return 'Koneksi bermasalah. Coba lagi.';
  // Pesan dari parseBackup sudah ramah pengguna.
  if (raw && !/exception|stack|fileprovider|capacitor|plugin|undefined|null|http\s*\d+/i.test(raw)) return raw;
  return fallback;
}


const THEME_OPTIONS: Array<{ value: ThemePreference; label: string; Icon: typeof SunIcon }> = [
  { value: 'system', label: 'Ikuti Perangkat', Icon: MonitorIcon },
  { value: 'light', label: 'Terang', Icon: SunIcon },
  { value: 'dark', label: 'Gelap', Icon: MoonIcon },
];

function MiniPreview({ submitPosition, keypadSize }: { submitPosition: ArenaSubmitPosition; keypadSize: ArenaKeypadSize }) {
  const keyH = keypadSize === 'xl' ? 'h-7' : keypadSize === 'normal' ? 'h-4' : 'h-5';
  const keys = Array.from({ length: 9 });
  return (
    <div className="mx-auto w-full max-w-[220px] rounded-2xl border border-line bg-app p-3">
      <div className="mb-2 h-2 w-16 rounded bg-panel3" />
      <div className="mb-2 rounded-xl border border-line bg-panel px-2 py-2 text-center">
        <div className="mx-auto h-2 w-10 rounded bg-panel3" />
        <div className="mx-auto mt-2 h-4 w-14 rounded bg-panel3" />
      </div>
      <div className="grid grid-cols-3 gap-1.5">
        {submitPosition === 'top' && <div className={cn('col-span-3 rounded-lg bg-accent', keyH)} />}
        {keys.map((_, i) => <div key={i} className={cn('rounded-lg bg-panel3', keyH)} />)}
        <div className={cn('rounded-lg bg-panel3', keyH)} />
        <div className={cn('rounded-lg bg-panel3', keyH)} />
        <div className={cn('rounded-lg bg-panel3', keyH)} />
        {submitPosition === 'bottom' && <div className={cn('col-span-3 rounded-lg bg-accent', keyH)} />}
      </div>
    </div>
  );
}

export default function SettingsPage({ onBack, onDataChanged }: SettingsPageProps) {
  const { preference, setPreference } = useTheme();
  const { phase: updatePhase, manifest, checkNow, openDialog } = useUpdater();
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [pendingImport, setPendingImport] = useState<{ backup: BackupData; fileName: string } | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);

  useEffect(() => { window.scrollTo(0, 0); }, []);

  const refresh = useCallback(async () => {
    try { setSettings(await getSettings()); } catch { /* ignore */ }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  const patchSettings = async (patch: Partial<AppSettings>) => {
    try {
      const next = await saveSettings(patch);
      setSettings(next);
      setHapticsAllowed(next.hapticsEnabled);
      setSoundEnabled(next.soundEnabled ?? true);
      await onDataChanged();
    } catch {
      setNotice({ tone: 'error', text: 'Gagal menyimpan pengaturan.' });
    }
  };

  const slot = settings?.arenaLayoutSlot ?? 1;
  const activeLayout = settings?.arenaLayouts?.[slot] ?? DEFAULT_ARENA_LAYOUT;

  const setLayout = async (patch: Partial<{ submitPosition: ArenaSubmitPosition; keypadSize: ArenaKeypadSize }>) => {
    if (!settings) return;
    const nextLayouts = {
      ...settings.arenaLayouts,
      [slot]: { ...activeLayout, ...patch },
    } as AppSettings['arenaLayouts'];
    await patchSettings({ arenaLayouts: nextLayouts });
  };

  const setSlot = async (nextSlot: ArenaLayoutSlot) => {
    await patchSettings({ arenaLayoutSlot: nextSlot });
  };

  const resetLayout = async () => {
    if (!settings) return;
    const nextLayouts = { ...settings.arenaLayouts, [slot]: { ...DEFAULT_ARENA_LAYOUT } } as AppSettings['arenaLayouts'];
    await patchSettings({ arenaLayouts: nextLayouts });
  };

  const handleSound = async (checked: boolean) => {
    await patchSettings({ soundEnabled: checked });
    if (checked) { setSoundEnabled(true); playTap(); }
  };

  const handleHaptics = async (checked: boolean) => {
    await patchSettings({ hapticsEnabled: checked });
  };

  const handleExport = async () => {
    setBusy('export'); setNotice(null);
    try {
      const backup = await exportBackup();
      const saved = await saveTextFile(backupFilename(), JSON.stringify(backup), 'application/json');
      if (saved === 'cancelled') setNotice({ tone: 'info', text: 'Simpan cadangan dibatalkan.' });
      else setNotice({ tone: 'ok', text: 'Cadangan berhasil disimpan. Simpan file ini di tempat aman.' });
    } catch (err) {
      setNotice({ tone: 'error', text: friendlyStorageError(err, 'Gagal menyimpan cadangan.') });
    } finally { setBusy(null); }
  };

  const handlePickImport = async () => {
    setNotice(null); setPendingImport(null);
    try {
      const file = await pickTextFile();
      if (!file) return;
      setPendingImport({ backup: parseBackup(file.text), fileName: file.name });
    } catch (err) {
      setNotice({ tone: 'error', text: friendlyStorageError(err, 'File cadangan tidak bisa dibaca.') });
    }
  };

  const handleConfirmImport = async () => {
    if (!pendingImport) return;
    setBusy('import'); setNotice(null);
    try {
      const { backup, fileName } = pendingImport;
      await importBackup(backup);
      setPendingImport(null);
      if (backup.settings?.theme) setPreference(backup.settings.theme);
      await onDataChanged();
      await refresh();
      setNotice({ tone: 'ok', text: `Data dari "${fileName}" berhasil dipulihkan.` });
    } catch (err) {
      setNotice({ tone: 'error', text: friendlyStorageError(err, 'Gagal memulihkan data.') });
    } finally { setBusy(null); }
  };

  const handleClear = async () => {
    setBusy('clear'); setNotice(null);
    try {
      await clearAllData();
      setConfirmClear(false);
      await onDataChanged();
      await refresh();
      setNotice({ tone: 'ok', text: 'Semua data lokal sudah dihapus.' });
    } catch {
      setNotice({ tone: 'error', text: 'Gagal menghapus data.' });
    } finally { setBusy(null); }
  };

  return (
    <div className="min-h-dvh bg-app px-4 pt-5 pb-28">
      <div className="mx-auto max-w-lg">
        <header className="mb-5 flex items-center gap-2">
          <button type="button" onClick={onBack} className="grid h-10 w-10 place-items-center rounded-xl border border-line bg-panel text-muted hover:text-ink" aria-label="Kembali">
            <ArrowLeftIcon size={18} />
          </button>
          <div>
            <p className="field-label">Pengaturan</p>
            <h1 className="text-2xl font-extrabold tracking-tight text-ink">Atur sesukamu</h1>
          </div>
        </header>

        {notice && (
          <div role="status" className={cn('mb-4 flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-xs leading-relaxed', notice.tone === 'ok' ? 'border-good/30 bg-good/10 text-good' : notice.tone === 'error' ? 'border-bad/30 bg-bad/10 text-bad' : 'border-line bg-panel2 text-muted')}>
            {notice.tone === 'ok' ? <CheckIcon size={15} className="mt-0.5 shrink-0" /> : <InfoIcon size={15} className="mt-0.5 shrink-0" />}
            <span>{notice.text}</span>
          </div>
        )}

        <section className="card p-4 sm:p-5">
          <p className="field-label">Tema Tampilan</p>
          <div role="group" aria-label="Pilih tema" className="mt-3 grid grid-cols-3 gap-2">
            {THEME_OPTIONS.map(({ value, label, Icon }) => {
              const active = preference === value;
              return (
                <button key={value} type="button" onClick={() => setPreference(value)} aria-pressed={active}
                  className={cn('flex min-h-11 flex-col items-center justify-center gap-1.5 rounded-xl border px-2 py-3 text-[11px] font-bold transition', active ? 'border-accent bg-accent-soft text-accent-strong' : 'border-line bg-panel2 text-muted hover:text-ink')}>
                  <Icon size={16} />{label}
                </button>
              );
            })}
          </div>
        </section>

        <section className="card mt-4 p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2">
            <p className="field-label">Tata Letak Arena Latihan</p>
            <button type="button" onClick={() => void resetLayout()} className="text-xs font-semibold text-accent">Reset ke Bawaan</button>
          </div>

          <div className="mt-4">
            <MiniPreview submitPosition={activeLayout.submitPosition} keypadSize={activeLayout.keypadSize} />
          </div>

          <div className="mt-4">
            <p className="text-sm font-semibold text-ink">Simpan di</p>
            <div className="mt-2 grid grid-cols-2 gap-2">
              {([1, 2] as const).map((n) => (
                <button key={n} type="button" onClick={() => void setSlot(n)} aria-pressed={slot === n}
                  className={cn('rounded-xl border px-3 py-2.5 text-sm font-semibold', slot === n ? 'border-accent bg-accent-soft text-accent-strong' : 'border-line bg-panel2 text-muted')}>
                  Pengaturan {n}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-4">
            <p className="text-sm font-semibold text-ink">Posisi Tombol Lanjut</p>
            <div className="mt-2 grid grid-cols-2 gap-2">
              {([
                { value: 'top' as const, label: 'Di Atas Angka' },
                { value: 'bottom' as const, label: 'Di Bawah Angka' },
              ]).map((opt) => (
                <button key={opt.value} type="button" onClick={() => void setLayout({ submitPosition: opt.value })} aria-pressed={activeLayout.submitPosition === opt.value}
                  className={cn('rounded-xl border px-3 py-2.5 text-sm font-semibold', activeLayout.submitPosition === opt.value ? 'border-accent bg-accent-soft text-accent-strong' : 'border-line bg-panel2 text-muted')}>
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-4">
            <p className="text-sm font-semibold text-ink">Ukuran Tombol Angka</p>
            <div className="mt-2 grid grid-cols-3 gap-2">
              {([
                { value: 'normal' as const, label: 'Normal' },
                { value: 'big' as const, label: 'Besar' },
                { value: 'xl' as const, label: 'Ekstra Besar' },
              ]).map((opt) => (
                <button key={opt.value} type="button" onClick={() => void setLayout({ keypadSize: opt.value })} aria-pressed={activeLayout.keypadSize === opt.value}
                  className={cn('rounded-xl border px-2 py-2.5 text-sm font-semibold', activeLayout.keypadSize === opt.value ? 'border-accent bg-accent-soft text-accent-strong' : 'border-line bg-panel2 text-muted')}>
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </section>

        <section className="card mt-4 p-4 sm:p-5">
          <p className="field-label">Suara dan Getaran</p>
          <div className="mt-2 divide-y divide-line/70">
            <Toggle checked={settings?.soundEnabled ?? true} onChange={(v) => void handleSound(v)} label="Efek Suara" description="Bunyi saat tombol ditekan dan saat jawaban dinilai." />
            <Toggle checked={settings?.hapticsEnabled ?? true} onChange={(v) => void handleHaptics(v)} label="Getar Saat Salah" description="Ponsel bergetar sebentar saat jawabanmu salah." />
          </div>
        </section>

        <section className="card mt-4 p-4 sm:p-5">
          <p className="field-label">Data dan Pembaruan</p>
          <p className="mt-2 text-xs leading-relaxed text-muted">Simpan cadangan agar datamu aman saat pindah perangkat.</p>

          <div className="mt-3 grid grid-cols-2 gap-2.5">
            <button type="button" onClick={() => void handleExport()} disabled={busy !== null} className="btn-primary">
              <DownloadIcon size={16} /> {busy === 'export' ? 'Menyimpan...' : 'Simpan Cadangan'}
            </button>
            <button type="button" onClick={() => void handlePickImport()} disabled={busy !== null} className="btn-secondary">
              <UploadIcon size={16} /> Pulihkan Data
            </button>
          </div>

          {pendingImport && (
            <div className="mt-3 rounded-xl border border-accent/35 bg-accent-soft/60 p-3">
              <p className="text-xs leading-relaxed text-ink">
                File <span className="font-bold">{pendingImport.fileName}</span> siap dipulihkan. Data lokal saat ini akan diganti.
              </p>
              <div className="mt-2.5 grid grid-cols-2 gap-2">
                <button type="button" onClick={() => setPendingImport(null)} disabled={busy !== null} className="btn-secondary h-10 text-xs">Batal</button>
                <button type="button" onClick={() => void handleConfirmImport()} disabled={busy !== null} className="btn-primary h-10 text-xs">{busy === 'import' ? 'Memulihkan...' : 'Pulihkan Sekarang'}</button>
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={() => { if (updatePhase === 'available' && manifest) { openDialog(); } else { void checkNow(); } }}
            disabled={updatePhase === 'checking' || updatePhase === 'downloading'}
            className="mt-4 flex w-full items-center justify-between gap-3 rounded-xl bg-panel2 px-3 py-3 text-left transition hover:bg-panel3 disabled:opacity-70"
          >
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <p className="text-sm font-semibold text-ink">Versi {APP_VERSION}</p>
                {updatePhase === 'available' && manifest && (
                  <span className="rounded-full bg-accent-soft px-2 py-0.5 text-[10px] font-bold text-accent-strong">Pembaruan tersedia</span>
                )}
                {updatePhase === 'up_to_date' && (
                  <span className="rounded-full bg-good/10 px-2 py-0.5 text-[10px] font-bold text-good">Sudah terbaru</span>
                )}
              </div>
              <p className="text-[11px] text-muted">
                {updatePhase === 'available' && manifest ? `Versi ${manifest.version_name} siap dipasang.` : updatePhase === 'checking' ? 'Sedang mengecek pembaruan...' : 'Ketuk untuk cek pembaruan.'}
              </p>
            </div>
            <span className="btn-secondary pointer-events-none h-10 shrink-0 px-3 text-xs">
              <RefreshIcon size={14} className={updatePhase === 'checking' ? 'animate-spin' : undefined} />
              {updatePhase === 'checking' ? 'Mengecek...' : 'Cek Pembaruan'}
            </span>
          </button>

          {!confirmClear ? (
            <button type="button" onClick={() => setConfirmClear(true)} className="btn-ghost mt-3 w-full text-bad hover:bg-bad/10 hover:text-bad">Hapus Semua Data</button>
          ) : (
            <div className="mt-3 rounded-xl border border-bad/30 bg-bad/10 p-3">
              <p className="text-xs leading-relaxed text-ink">Yakin hapus semua riwayat dan pengaturan? Tindakan ini tidak bisa dibatalkan.</p>
              <div className="mt-2.5 grid grid-cols-2 gap-2">
                <button type="button" onClick={() => setConfirmClear(false)} className="btn-secondary h-10 text-xs">Batal</button>
                <button type="button" onClick={() => void handleClear()} className="inline-flex h-10 items-center justify-center rounded-2xl bg-bad px-3 text-xs font-bold text-white">Hapus Permanen</button>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
