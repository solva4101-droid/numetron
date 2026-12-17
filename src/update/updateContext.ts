import { createContext, useContext } from 'react';
import type { UpdateManifest } from '../engine/updateManager';
import type { NativeAppInfo } from '../lib/updater';

export type UpdatePhase =
  | 'idle'
  | 'checking'
  | 'available'
  | 'up_to_date'
  | 'downloading'
  | 'needs_permission'
  | 'installer_opened'
  | 'error';

export interface UpdateContextValue {
  phase: UpdatePhase;
  manifest: UpdateManifest | null;
  progress: number;
  error: string | null;
  info: NativeAppInfo | null;
  /** True setelah info aplikasi native selesai dibaca (atau langsung true di web). */
  ready: boolean;
  /** Native + ENABLE_SELF_UPDATE=true + feed terkonfigurasi. */
  canSelfUpdate: boolean;
  feedConfigured: boolean;
  dialogOpen: boolean;
  /** Cek manual (mengabaikan cooldown). Hanya untuk native. */
  checkNow: () => Promise<void>;
  /** Unduh (atau pakai cache valid) → verifikasi SHA-256 → buka installer. */
  startUpdate: () => Promise<void>;
  openDialog: () => void;
  closeDialog: () => void;
}

export const UpdateContext = createContext<UpdateContextValue | null>(null);

export function useUpdater(): UpdateContextValue {
  const ctx = useContext(UpdateContext);
  if (!ctx) throw new Error('useUpdater harus dipakai di dalam <UpdateProvider>');
  return ctx;
}
