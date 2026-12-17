import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

/** Helper I/O file: unduhan di web, lembar berbagi Android (Share + Filesystem) di APK. */

export type SaveTextResult = 'download' | 'share' | 'cancelled';

function isNative(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

/** Memicu unduhan file teks di browser (mis. backup JSON). */
export function downloadTextFile(
  filename: string,
  content: string,
  mime = 'application/json',
): void {
  const blob = new Blob([content], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 5000);
}

const EXPORT_DIR = 'exports';

/**
 * Menyimpan file teks untuk pengguna:
 * - Native Android: tulis ke Cache lalu buka lembar berbagi (Simpan ke Files/Drive, kirim, dll).
 *   Hanya file ekspor terbaru yang dipertahankan di cache agar tidak menumpuk.
 * - Web: unduh langsung via `<a download>`.
 */
export async function saveTextFile(
  filename: string,
  content: string,
  mime = 'application/json',
): Promise<SaveTextResult> {
  if (!isNative()) {
    downloadTextFile(filename, content, mime);
    return 'download';
  }

  // Bersihkan ekspor lama di cache (best-effort).
  try {
    const listing = await Filesystem.readdir({ path: EXPORT_DIR, directory: Directory.Cache });
    for (const entry of listing.files) {
      if (entry.name !== filename) {
        await Filesystem.deleteFile({ path: `${EXPORT_DIR}/${entry.name}`, directory: Directory.Cache });
      }
    }
  } catch {
    /* direktori belum ada atau tidak bisa dibaca */
  }

  const path = `${EXPORT_DIR}/${filename}`;
  await Filesystem.writeFile({
    path,
    data: content,
    directory: Directory.Cache,
    encoding: Encoding.UTF8,
    recursive: true,
  });
  const { uri } = await Filesystem.getUri({ path, directory: Directory.Cache });

  try {
    await Share.share({
      title: filename,
      url: uri,
      dialogTitle: 'Simpan atau bagikan backup Numetron',
    });
    return 'share';
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (/cancel/i.test(msg)) return 'cancelled';
    throw err;
  }
}

/**
 * Membuka pemilih file dan membaca isi file teks sebagai string.
 * Mengembalikan `null` bila pengguna membatalkan dialog.
 */
export function pickTextFile(
  accept = '.json,application/json,text/plain',
): Promise<{ name: string; text: string } | null> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    // Di Android beberapa file manager menandai .json sebagai octet-stream, jadi izinkan semua.
    input.accept = isNative() ? '*/*' : accept;
    input.style.display = 'none';

    let settled = false;
    const cleanup = () => {
      window.removeEventListener('focus', onFocus);
      input.remove();
    };
    const finish = (value: { name: string; text: string } | null) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(value);
    };
    const fail = (err: unknown) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err instanceof Error ? err : new Error('Gagal membaca file.'));
    };

    // Fallback untuk WebView yang tidak memicu event cancel/change saat dialog ditutup.
    const onFocus = () => {
      window.setTimeout(() => {
        if (settled) return;
        const file = input.files?.[0];
        if (!file) finish(null);
      }, 700);
    };

    input.addEventListener('change', () => {
      const file = input.files?.[0];
      if (!file) {
        finish(null);
        return;
      }
      file.text().then((text) => finish({ name: file.name, text })).catch(fail);
    });
    input.addEventListener('cancel', () => finish(null));
    window.addEventListener('focus', onFocus);

    document.body.appendChild(input);
    input.click();
  });
}
