/**
 * Logika murni In-App Self-Update (tanpa dependensi Capacitor/DOM) agar mudah diuji.
 * Metadata berasal dari aset rilis `latest.json` di GitHub Releases.
 */

export interface UpdateManifest {
  version_code: number;
  version_name: string;
  sha256: string;
  apk_size_bytes: number;
  changelog: string;
  updated_at: string;
}

/** Cooldown auto-check saat aplikasi dibuka: 30 menit. */
export const UPDATE_CHECK_COOLDOWN_MS = 30 * 60 * 1000;

export const UPDATE_LAST_CHECK_KEY = 'numetron.update.lastCheckAt';
export const UPDATE_DISMISSED_KEY = 'numetron.update.dismissedVersionCode';

const SHA256_RE = /^[0-9a-f]{64}$/;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Memvalidasi & menormalkan metadata `latest.json`.
 * Menerima string JSON maupun objek hasil parse; melempar Error berpesan jelas bila tidak valid.
 */
export function parseUpdateManifest(input: unknown): UpdateManifest {
  let data: unknown = input;
  if (typeof input === 'string') {
    if (input.trim() === '') throw new Error('Metadata update kosong.');
    try {
      data = JSON.parse(input);
    } catch {
      throw new Error('Metadata update bukan JSON yang valid.');
    }
  }
  if (!isObject(data)) throw new Error('Metadata update tidak dikenali.');

  const versionCode = data.version_code;
  if (typeof versionCode !== 'number' || !Number.isSafeInteger(versionCode) || versionCode <= 0) {
    throw new Error('Metadata update tidak valid: version_code.');
  }

  const versionName = typeof data.version_name === 'string' ? data.version_name.trim() : '';
  if (versionName === '' || versionName.length > 60) {
    throw new Error('Metadata update tidak valid: version_name.');
  }

  const sha256 = typeof data.sha256 === 'string' ? data.sha256.trim().toLowerCase() : '';
  if (!SHA256_RE.test(sha256)) {
    throw new Error('Metadata update tidak valid: sha256.');
  }

  const apkSize = data.apk_size_bytes;
  if (typeof apkSize !== 'number' || !Number.isSafeInteger(apkSize) || apkSize <= 0) {
    throw new Error('Metadata update tidak valid: apk_size_bytes.');
  }

  const changelog = typeof data.changelog === 'string' ? data.changelog.slice(0, 4000) : '';
  const updatedAt = typeof data.updated_at === 'string' ? data.updated_at.slice(0, 80) : '';

  return {
    version_code: versionCode,
    version_name: versionName,
    sha256,
    apk_size_bytes: apkSize,
    changelog,
    updated_at: updatedAt,
  };
}

/** True bila `manifestVersionCode` lebih tinggi dari versi terpasang. */
export function isNewerVersion(currentVersionCode: number, manifestVersionCode: number): boolean {
  return (
    Number.isFinite(currentVersionCode) &&
    currentVersionCode >= 0 &&
    Number.isSafeInteger(manifestVersionCode) &&
    manifestVersionCode > currentVersionCode
  );
}

/**
 * Apakah pengecekan otomatis boleh berjalan sekarang?
 * - Belum pernah cek → boleh.
 * - Sudah lewat cooldown → boleh.
 * - Jam perangkat mundur (now < last) → boleh agar tidak terkunci selamanya.
 */
export function canAutoCheck(
  lastCheckAt: number | null | undefined,
  now: number,
  cooldownMs: number = UPDATE_CHECK_COOLDOWN_MS,
): boolean {
  if (typeof lastCheckAt !== 'number' || !Number.isFinite(lastCheckAt) || lastCheckAt <= 0) return true;
  if (!Number.isFinite(now)) return true;
  const elapsed = now - lastCheckAt;
  if (elapsed < 0) return true;
  return elapsed >= cooldownMs;
}

function isTechnicalChangelogLine(line: string): boolean {
  if (/^(feat|fix|chore|refactor|docs|test|build|ci|perf|style)(\([^)]+\))?!?:\s/i.test(line)) return true;
  if (/\([0-9a-f]{7,40}\)\s*$/i.test(line)) return true;
  if (/^[0-9a-f]{7,40}$/i.test(line)) return true;
  if (/^merge\s/i.test(line)) return true;
  return false;
}

/** Mengubah changelog menjadi daftar poin singkat ramah pengguna (maks. 3). */
export function normalizeChangelog(changelog: string): string[] {
  const lines = changelog
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*[-*\u2022]\s*/, '').trim())
    .filter((line) => line.length > 0)
    .filter((line) => !isTechnicalChangelogLine(line))
    .map((line) => line.replace(/\s*\([0-9a-f]{7,40}\)\s*$/i, '').trim())
    .filter((line) => line.length > 0);
  return lines.slice(0, 3);
}

/** URL sibling `latest.apk` relatif terhadap URL `latest.json`. */
export function resolveApkUrl(feedUrl: string): string {
  try {
    const resolved = new URL('latest.apk', feedUrl);
    if (resolved.protocol !== 'https:') return '';
    return resolved.toString();
  } catch {
    return '';
  }
}
