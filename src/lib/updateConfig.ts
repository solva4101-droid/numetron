/**
 * Konfigurasi feed pembaruan saat build.
 * - VITE_UPDATE_FEED_URL: URL absolut ke latest.json (prioritas).
 * - VITE_GITHUB_REPO: pemilik/repo -> https://github.com/<repo>/releases/latest/download/latest.json
 * - VITE_ENABLE_SELF_UPDATE: 'false' menonaktifkan seluruh UI self-update.
 */

const env = import.meta.env as unknown as Record<string, string | undefined>;

const PLACEHOLDER_FEED =
  'https://github.com/__OWNER__/numetron/releases/latest/download/latest.json';

const explicitFeed = (env.VITE_UPDATE_FEED_URL ?? '').trim();
const repo = (env.VITE_GITHUB_REPO ?? '').trim().replace(/^\/+|\/+$/g, '');

export const UPDATE_GITHUB_REPO = repo;

export const UPDATE_FEED_URL =
  explicitFeed ||
  (repo ? `https://github.com/${repo}/releases/latest/download/latest.json` : PLACEHOLDER_FEED);

/** False untuk build lokal tanpa repo/url rilis -> auto-check dilewati diam-diam. */
export const UPDATE_FEED_CONFIGURED = !UPDATE_FEED_URL.includes('__OWNER__');

export const SELF_UPDATE_ENABLED =
  (env.VITE_ENABLE_SELF_UPDATE ?? 'true').trim().toLowerCase() !== 'false';

export const UPDATE_RELEASE_PAGE_URL = repo
  ? `https://github.com/${repo}/releases/latest`
  : 'https://github.com/solva4101-droid/numetron/releases/latest';
