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


export interface GitHubReleaseAsset {
  name?: unknown;
  browser_download_url?: unknown;
  size?: unknown;
  digest?: unknown;
}

export interface GitHubReleaseLike {
  tag_name?: unknown;
  name?: unknown;
  body?: unknown;
  published_at?: unknown;
  updated_at?: unknown;
  assets?: unknown;
}

export interface ManifestWithSource {
  manifest: UpdateManifest;
  directApkUrl?: string;
}

export function parseGitHubRepoFromFeedUrl(feedUrl: string): { owner: string; repo: string } | null {
  try {
    const u = new URL(feedUrl);
    if (u.protocol !== 'https:' || u.hostname.toLowerCase() !== 'github.com') return null;
    const parts = u.pathname.split('/').filter(Boolean);
    // /owner/repo/releases/latest/download/latest.json
    if (parts.length >= 2) {
      const owner = parts[0];
      const repo = parts[1];
      if (owner && repo) return { owner, repo };
    }
    return null;
  } catch {
    return null;
  }
}

export function githubLatestReleaseApiUrl(feedUrl: string): string | null {
  const repo = parseGitHubRepoFromFeedUrl(feedUrl);
  if (!repo) return null;
  return `https://api.github.com/repos/${repo.owner}/${repo.repo}/releases/latest`;
}

export function githubLatestReleasePageUrl(feedUrl: string): string | null {
  const repo = parseGitHubRepoFromFeedUrl(feedUrl);
  if (!repo) return null;
  return `https://github.com/${repo.owner}/${repo.repo}/releases/latest`;
}

function pickAsset(assets: unknown, name: string): { url: string; size: number; digest: string } | null {
  if (!Array.isArray(assets)) return null;
  for (const item of assets) {
    if (!isObject(item)) continue;
    const n = typeof item.name === 'string' ? item.name.toLowerCase() : '';
    if (n !== name.toLowerCase()) continue;
    const url = typeof item.browser_download_url === 'string' ? item.browser_download_url : '';
    const size = typeof item.size === 'number' && Number.isFinite(item.size) ? item.size : 0;
    const digestRaw = typeof item.digest === 'string' ? item.digest.trim().toLowerCase() : '';
    const digest = digestRaw.startsWith('sha256:') ? digestRaw.slice('sha256:'.length) : '';
    if (url && /^https:\/\//i.test(url)) return { url, size, digest };
  }
  return null;
}

function parseVersionCodeFromTag(tag: unknown): number | null {
  if (typeof tag !== 'string') return null;
  // Dukungan pola build metadata: v1.0.0+10008
  const plus = tag.match(/\+(\d+)\s*$/);
  if (plus) {
    const n = Number(plus[1]);
    if (Number.isSafeInteger(n) && n > 0) return n;
  }
  const m = tag.match(/(\d+)/g);
  if (!m || m.length === 0) return null;
  // Pilih angka yang paling masuk akal sebagai versionCode (>= 100), kalau ada.
  const candidates = m.map((x) => Number(x)).filter((n) => Number.isSafeInteger(n) && n > 0);
  const preferred = [...candidates].reverse().find((n) => n >= 100);
  if (preferred) return preferred;
  const last = candidates[candidates.length - 1];
  return last ?? null;
}

function parseVersionNameFromTag(tag: unknown): string {
  if (typeof tag !== 'string') return '';
  return tag.trim().replace(/^v/i, '').slice(0, 60);
}

/** Parse GitHub Releases API response into UpdateManifest when possible. */
export function parseManifestFromGitHubRelease(input: unknown): ManifestWithSource {
  const data = isObject(input) ? (input as GitHubReleaseLike) : null;
  if (!data) throw new Error('Respons pembaruan tidak dikenali.');

  const assets = data.assets;
  const apkAsset = pickAsset(assets, 'latest.apk');
  const jsonAsset = pickAsset(assets, 'latest.json');

  // If there is no usable metadata, fail clearly.
  const tagName = parseVersionNameFromTag(data.tag_name ?? data.name);
  const versionCode = parseVersionCodeFromTag(data.tag_name) ?? parseVersionCodeFromTag(data.name);
  const changelog = typeof data.body === 'string' ? data.body.slice(0, 4000) : '';
  const updatedAt = typeof data.published_at === 'string' ? data.published_at : (typeof data.updated_at === 'string' ? data.updated_at : '');

  // Prefer APK asset digest if present.
  if (apkAsset && apkAsset.digest && SHA256_RE.test(apkAsset.digest) && versionCode && tagName) {
    const manifest = parseUpdateManifest({
      version_code: versionCode,
      version_name: tagName,
      sha256: apkAsset.digest,
      apk_size_bytes: apkAsset.size > 0 ? apkAsset.size : 1,
      changelog,
      updated_at: updatedAt,
    });
    return { manifest, directApkUrl: apkAsset.url };
  }

  // Fallback: no digest in API. Return json asset URL info via special error so caller can fetch latest.json.
  if (jsonAsset) {
    throw Object.assign(new Error('MANIFEST_JSON_ASSET_ONLY'), { jsonAssetUrl: jsonAsset.url, apkAssetUrl: apkAsset?.url ?? '' });
  }

  throw new Error('Metadata pembaruan tidak lengkap.');
}


export function friendlyUpdateError(err: unknown): string {
  const raw = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  const msg = raw.replace(/^Error:\s*/i, '').trim();
  const lower = msg.toLowerCase();

  if (!msg) return 'Tidak dapat terhubung ke layanan pembaruan. Periksa koneksi internet lalu coba lagi.';

  // Jaringan / timeout / DNS / offline
  if (/failed to fetch|network|load failed|timed?\s*out|timeout|unknownhost|unable to resolve|econn|enotfound|socket|ssl|certificate|offline|unreachable|connection|aborted|reset|eof/.test(lower)) {
    return 'Tidak dapat terhubung ke layanan pembaruan. Periksa koneksi internet lalu coba lagi.';
  }

  // Batas layanan / server sibuk / HTTP 429/5xx
  if (/http\s*429|too many requests|rate limit|server sibuk|http\s*5\d\d|service unavailable|temporar/.test(lower)) {
    return 'Layanan pembaruan sedang sibuk. Coba lagi sebentar lagi.';
  }

  // Izin / pemasangan
  if (/izin|permission|install|pasang|packageinstaller|activitynotfound/.test(lower)) {
    return 'Gagal membuka pemasangan di perangkat.';
  }

  // Metadata / verifikasi / penyimpanan / ukuran / checksum
  if (/sha|checksum|metadata|json|ukuran|size|storage|cache|ruang|terlalu besar|digest|signature|corrupt|rusak|valid/.test(lower)) {
    return 'Pembaruan gagal diproses. Coba unduh ulang.';
  }

  // 404 / not found dari server pembaruan
  if (/http\s*404|not found|tidak ditemukan/.test(lower)) {
    return 'Pembaruan belum tersedia saat ini. Coba lagi nanti.';
  }

  return 'Pembaruan gagal diproses. Coba lagi sebentar lagi.';
}
