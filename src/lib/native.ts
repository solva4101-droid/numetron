import { Capacitor } from '@capacitor/core';
import { Haptics, ImpactStyle } from '@capacitor/haptics';

/** True saat berjalan di dalam APK Capacitor (Android), false di browser biasa. */
export function isNativePlatform(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

let hapticsAllowed = true;

/** Sinkronkan preferensi getaran dari pengaturan lokal. */
export function setHapticsAllowed(value: boolean): void {
  hapticsAllowed = value;
}

export function getHapticsAllowed(): boolean {
  return hapticsAllowed;
}

let lastHapticAt = 0;

/**
 * Getaran ringan saat tombol ditekan (hanya di perangkat native).
 * Fail-silent: perangkat tanpa motor getar tidak menimbulkan error.
 */
export async function tapHaptic(style: 'light' | 'medium' = 'light'): Promise<void> {
  if (!hapticsAllowed || !Capacitor.isNativePlatform()) return;
  const now = Date.now();
  if (now - lastHapticAt < 18) return; // hindari antrean getaran saat menekan sangat cepat
  lastHapticAt = now;
  try {
    await Haptics.impact({ style: style === 'medium' ? ImpactStyle.Medium : ImpactStyle.Light });
  } catch {
    /* abaikan */
  }
}


/** Getaran notifikasi saat jawaban salah (hanya jika diizinkan). */
export async function errorHaptic(): Promise<void> {
  if (!hapticsAllowed || !Capacitor.isNativePlatform()) return;
  try {
    await Haptics.impact({ style: ImpactStyle.Medium });
  } catch {
    /* abaikan */
  }
}
