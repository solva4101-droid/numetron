import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import {
  githubLatestReleaseApiUrl,
  githubLatestReleasePageUrl,
  isNewerVersion,
  parseManifestFromGitHubRelease,
  parseUpdateManifest,
  resolveApkUrl,
  type UpdateManifest,
} from '../engine/updateManager';
import { UPDATE_FEED_URL, UPDATE_RELEASE_PAGE_URL } from './updateConfig';

export interface NativeAppInfo {
  versionCode: number;
  versionName: string;
  packageName: string;
  selfUpdateEnabled: boolean;
}

export interface DownloadProgressEvent {
  versionCode: number;
  progress: number;
  downloadedBytes: number;
  totalBytes: number;
}

export interface DownloadApkResult {
  path: string;
  sizeBytes: number;
  sha256: string;
  fromCache: boolean;
}

export interface InstallApkResult {
  launched: boolean;
  needsPermission: boolean;
}

export interface CleanupCacheResult {
  removed: number;
  freedBytes: number;
}

interface AppUpdatePlugin {
  getInfo(): Promise<NativeAppInfo>;
  fetchText(options: { url: string }): Promise<{ body: string; status: number }>;
  downloadApk(options: {
    url: string;
    versionCode: number;
    sha256: string;
    expectedSize?: number;
  }): Promise<DownloadApkResult>;
  installApk(options: { versionCode: number; sha256: string }): Promise<InstallApkResult>;
  cleanupCache(): Promise<CleanupCacheResult>;
  addListener(
    eventName: 'downloadProgress',
    listenerFunc: (event: DownloadProgressEvent) => void,
  ): Promise<PluginListenerHandle>;
}

/** Plugin native lokal AppUpdatePlugin.java (hanya tersedia di APK Android). */
const AppUpdate = registerPlugin<AppUpdatePlugin>('AppUpdate');

let directApkUrlCache: string | null = null;

export function isNative(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export function getReleasePageUrl(feedUrl: string = UPDATE_FEED_URL): string {
  return githubLatestReleasePageUrl(feedUrl) ?? UPDATE_RELEASE_PAGE_URL;
}

export async function getNativeAppInfo(): Promise<NativeAppInfo | null> {
  if (!isNative()) return null;
  try {
    return await AppUpdate.getInfo();
  } catch (err) {
    console.warn('[numetron] AppUpdate.getInfo gagal', err);
    return null;
  }
}

async function fetchTextViaWeb(url: string): Promise<string> {
  const res = await fetch(url, {
    cache: 'no-store',
    headers: { Accept: 'application/json, text/plain;q=0.9, */*;q=0.8' },
  });
  if (!res.ok) throw new Error(`Server membalas HTTP ${res.status}.`);
  return res.text();
}

async function fetchTextBestEffort(url: string): Promise<string> {
  if (!/^https:\/\//i.test(url)) throw new Error('Alamat pembaruan harus memakai HTTPS.');
  if (isNative()) {
    try {
      const res = await AppUpdate.fetchText({ url });
      return res.body;
    } catch {
      // Fallback ke fetch() WebView (Chromium) untuk kasus koneksi native bermasalah.
      return await fetchTextViaWeb(url);
    }
  }
  return fetchTextViaWeb(url);
}

/** Mengambil teks dari URL; di native coba plugin dulu lalu fallback fetch() WebView. */
export async function fetchManifestText(url: string = UPDATE_FEED_URL): Promise<string> {
  if (!url) throw new Error('Alamat pembaruan belum dikonfigurasi.');
  if (!/^https:\/\//i.test(url)) throw new Error('Alamat pembaruan harus memakai HTTPS.');
  return fetchTextBestEffort(url);
}

async function fetchManifestFromGitHubApi(feedUrl: string): Promise<UpdateManifest | null> {
  const apiUrl = githubLatestReleaseApiUrl(feedUrl);
  if (!apiUrl) return null;
  // API GitHub mendukung CORS; fetch web cukup.
  const text = await fetchTextViaWeb(apiUrl);
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('Metadata pembaruan bukan JSON yang valid.');
  }
  try {
    const parsed = parseManifestFromGitHubRelease(data);
    directApkUrlCache = parsed.directApkUrl ?? null;
    return parsed.manifest;
  } catch (err) {
    const e = err as Error & { jsonAssetUrl?: string; apkAssetUrl?: string };
    if (e?.message === 'MANIFEST_JSON_ASSET_ONLY' && e.jsonAssetUrl) {
      // URL aset rilis bisa diblokir CORS di WebView; pakai jalur terbaik (native lalu web).
      const manifestText = await fetchTextBestEffort(e.jsonAssetUrl);
      const manifest = parseUpdateManifest(manifestText);
      directApkUrlCache = e.apkAssetUrl || null;
      return manifest;
    }
    throw err;
  }
}

export async function fetchUpdateManifest(url: string = UPDATE_FEED_URL): Promise<UpdateManifest> {
  try {
    const text = await fetchManifestText(url);
    const manifest = parseUpdateManifest(text);
    // simpan URL unduhan langsung default
    directApkUrlCache = null;
    return manifest;
  } catch (err) {
    // Jalur cadangan: GitHub Releases API lewat fetch() WebView (CORS didukung).
    const fallback = await fetchManifestFromGitHubApi(url).catch(() => null);
    if (fallback) return fallback;
    throw err;
  }
}

export async function checkNativeUpdate(
  currentVersionCode: number,
  feedUrl: string = UPDATE_FEED_URL,
): Promise<{ updateAvailable: boolean; manifest: UpdateManifest }> {
  const manifest = await fetchUpdateManifest(feedUrl);
  return { updateAvailable: isNewerVersion(currentVersionCode, manifest.version_code), manifest };
}

export function apkUrlFor(feedUrl: string = UPDATE_FEED_URL): string {
  return directApkUrlCache || resolveApkUrl(feedUrl);
}

export function onDownloadProgress(cb: (event: DownloadProgressEvent) => void): () => void {
  if (!isNative()) return () => {};
  let cancelled = false;
  let handle: PluginListenerHandle | null = null;
  void AppUpdate.addListener('downloadProgress', (event) => {
    if (!cancelled) cb(event);
  })
    .then((h) => {
      if (cancelled) void h.remove();
      else handle = h;
    })
    .catch((err) => console.warn('[numetron] gagal mendaftarkan listener progress', err));
  return () => {
    cancelled = true;
    if (handle) void handle.remove().catch(() => {});
  };
}

export async function downloadUpdateApk(
  manifest: UpdateManifest,
  feedUrl: string = UPDATE_FEED_URL,
): Promise<DownloadApkResult> {
  const url = apkUrlFor(feedUrl);
  if (!url) throw new Error('Alamat unduhan APK tidak dapat dibentuk.');
  return AppUpdate.downloadApk({
    url,
    versionCode: manifest.version_code,
    sha256: manifest.sha256,
    expectedSize: manifest.apk_size_bytes,
  });
}

export async function installUpdateApk(manifest: UpdateManifest): Promise<InstallApkResult> {
  return AppUpdate.installApk({ versionCode: manifest.version_code, sha256: manifest.sha256 });
}

/** Hapus APK cache yang versinya sudah terpasang / lebih lama + sisa unduhan .part. */
export async function cleanupUpdateCache(): Promise<CleanupCacheResult | null> {
  if (!isNative()) return null;
  try {
    return await AppUpdate.cleanupCache();
  } catch (err) {
    console.warn('[numetron] gagal membersihkan cache update', err);
    return null;
  }
}
