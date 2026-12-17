import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  canAutoCheck,
  isNewerVersion,
  UPDATE_CHECK_COOLDOWN_MS,
  UPDATE_DISMISSED_KEY,
  UPDATE_LAST_CHECK_KEY,
} from '../engine/updateManager';
import {
  SELF_UPDATE_ENABLED,
  UPDATE_FEED_CONFIGURED,
  UPDATE_FEED_URL,
} from '../lib/updateConfig';
import { getSettings, saveSettings } from '../db/repo';
import {
  cleanupUpdateCache,
  checkNativeUpdate,
  downloadUpdateApk,
  getNativeAppInfo,
  installUpdateApk,
  isNative,
  onDownloadProgress,
  type NativeAppInfo,
} from '../lib/updater';
import UpdaterDialog from '../components/UpdaterDialog';
import { UpdateContext, type UpdateContextValue, type UpdatePhase } from './updateContext';

function readStoredNumber(key: string): number | null {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return null;
    const n = Number(raw);
    return Number.isFinite(n) ? n : null;
  } catch {
    return null;
  }
}

function writeStoredNumber(key: string, value: number): void {
  try {
    localStorage.setItem(key, String(value));
  } catch {
    /* penyimpanan tidak tersedia */
  }
}

function friendlyError(err: unknown): string {
  const raw = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  const msg = raw.replace(/^Error:\s*/i, '').trim();
  if (!msg) return 'Periksa koneksi internet lalu coba lagi.';
  if (/failed to fetch|network|fetch failed|load failed|timed? ?out|unknownhost|unable to resolve|http\s*\d+|econn|enotfound|socket|ssl|certificate|offline/i.test(msg)) {
    return 'Periksa koneksi internet lalu coba lagi.';
  }
  // Sembunyikan pesan teknis mentah dari pengguna awam.
  if (/sha|checksum|storage|permission_screen|installer|metadata|json|redirect|cache|apk/i.test(msg)) {
    return 'Pembaruan tidak bisa diselesaikan. Coba lagi sebentar lagi.';
  }
  return 'Periksa koneksi internet lalu coba lagi.';
}

export function UpdateProvider({ children }: { children: ReactNode }) {
  const [info, setInfo] = useState<NativeAppInfo | null>(null);
  const [ready, setReady] = useState(false);
  const [phase, setPhase] = useState<UpdatePhase>('idle');
  const [manifest, setManifest] = useState<UpdateContextValue['manifest']>(null);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const busyRef = useRef(false);

  const performCheck = useCallback(async (current: NativeAppInfo, manual: boolean) => {
    if (busyRef.current) return;
    busyRef.current = true;
    if (manual) {
      setError(null);
      setPhase('checking');
    }
    try {
      const result = await checkNativeUpdate(current.versionCode, UPDATE_FEED_URL);
      const now = Date.now();
      writeStoredNumber(UPDATE_LAST_CHECK_KEY, now);
      void saveSettings({ lastUpdateCheckAt: now }).catch(() => {});

      if (result.updateAvailable) {
        setManifest(result.manifest);
        setPhase('available');
        const dismissed = readStoredNumber(UPDATE_DISMISSED_KEY);
        if (manual || dismissed !== result.manifest.version_code) {
          setDialogOpen(true);
        }
      } else {
        setManifest(null);
        setPhase(manual ? 'up_to_date' : 'idle');
        if (manual) setError(null);
      }
    } catch (err) {
      // Auto-check fail-silent; cek manual menampilkan pesan.
      if (manual) {
        setManifest(null);
        setPhase('error');
        setError(friendlyError(err));
      }
    } finally {
      busyRef.current = false;
    }
  }, []);

  // Inisialisasi: baca info aplikasi native, pembersihan cache, lalu auto-check (dengan cooldown).
  useEffect(() => {
    let alive = true;
    void (async () => {
      const native = isNative();
      const [appInfo, settings] = await Promise.all([
        getNativeAppInfo(),
        getSettings().catch(() => null),
      ]);
      if (!alive) return;
      setInfo(appInfo);
      setReady(true);

      if (!native || !appInfo) return;
      // Selalu bersihkan APK sisa update (mis. setelah berhasil terpasang versi baru).
      void cleanupUpdateCache();
      if (!SELF_UPDATE_ENABLED || !appInfo.selfUpdateEnabled) return;
      if (!UPDATE_FEED_CONFIGURED) return;
      if (settings && settings.autoUpdateCheck === false) return;

      const last = readStoredNumber(UPDATE_LAST_CHECK_KEY);
      if (!canAutoCheck(last, Date.now(), UPDATE_CHECK_COOLDOWN_MS)) return;
      // Tandai percobaan lebih dulu agar kegagalan offline tidak memicu cek berulang tiap buka.
      writeStoredNumber(UPDATE_LAST_CHECK_KEY, Date.now());
      await performCheck(appInfo, false);
    })();
    return () => {
      alive = false;
    };
  }, [performCheck]);

  const canSelfUpdate =
    ready &&
    isNative() &&
    SELF_UPDATE_ENABLED &&
    Boolean(info?.selfUpdateEnabled) &&
    UPDATE_FEED_CONFIGURED;

  const checkNow = useCallback(async () => {
    setDialogOpen(true);
    if (busyRef.current) return;
    setError(null);

    if (!isNative()) {
      setManifest(null);
      setPhase('error');
      setError('Pembaruan otomatis hanya tersedia di aplikasi Android.');
      return;
    }
    if (!SELF_UPDATE_ENABLED || !UPDATE_FEED_CONFIGURED) {
      setManifest(null);
      setPhase('error');
      setError('Pembaruan belum tersedia saat ini. Coba lagi nanti.');
      return;
    }

    let current = info;
    if (!current) {
      setPhase('checking');
      current = await getNativeAppInfo();
      if (current) setInfo(current);
    }
    if (!current) {
      setPhase('error');
      setError('Tidak bisa memeriksa pembaruan saat ini. Coba lagi.');
      return;
    }
    if (!current.selfUpdateEnabled) {
      setManifest(null);
      setPhase('error');
      setError('Pembaruan belum tersedia saat ini. Coba lagi nanti.');
      return;
    }

    // Jika update sudah ditemukan sebelumnya, langsung tampilkan.
    if (manifest && isNewerVersion(current.versionCode, manifest.version_code) && phase === 'available') {
      setDialogOpen(true);
      return;
    }

    await performCheck(current, true);
  }, [info, manifest, performCheck, phase]);

  const startUpdate = useCallback(async () => {
    if (!manifest || busyRef.current) return;
    if (!isNative()) {
      setError('Pembaruan otomatis hanya tersedia di aplikasi Android.');
      setPhase('error');
      setDialogOpen(true);
      return;
    }
    busyRef.current = true;
    setError(null);
    setDialogOpen(true);
    setProgress(0);
    setPhase('downloading');

    const unsubscribe = onDownloadProgress((event) => {
      if (event.versionCode === manifest.version_code) {
        setProgress(Math.max(0, Math.min(100, Math.round(event.progress))));
      }
    });

    try {
      await downloadUpdateApk(manifest, UPDATE_FEED_URL);
      setProgress(100);
      const install = await installUpdateApk(manifest);
      setPhase(install.needsPermission ? 'needs_permission' : 'installer_opened');
    } catch (err) {
      setError(friendlyError(err));
      setPhase('error');
    } finally {
      unsubscribe();
      busyRef.current = false;
    }
  }, [manifest]);

  const openDialog = useCallback(() => {
    if (manifest) {
      setError(null);
      setDialogOpen(true);
    }
  }, [manifest]);

  const closeDialog = useCallback(() => {
    if (busyRef.current) return; // jangan tutup saat sedang mengunduh
    setDialogOpen(false);
    if (manifest) writeStoredNumber(UPDATE_DISMISSED_KEY, manifest.version_code);
  }, [manifest]);

  const value = useMemo<UpdateContextValue>(
    () => ({
      phase,
      manifest,
      progress,
      error,
      info,
      ready,
      canSelfUpdate,
      feedConfigured: UPDATE_FEED_CONFIGURED,
      dialogOpen,
      checkNow,
      startUpdate,
      openDialog,
      closeDialog,
    }),
    [
      phase,
      manifest,
      progress,
      error,
      info,
      ready,
      canSelfUpdate,
      dialogOpen,
      checkNow,
      startUpdate,
      openDialog,
      closeDialog,
    ],
  );

  return (
    <UpdateContext.Provider value={value}>
      {children}
      <UpdaterDialog />
    </UpdateContext.Provider>
  );
}
