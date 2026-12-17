#!/usr/bin/env node
/**
 * Menghasilkan `latest.json` untuk In-App Self-Update dari file APK rilis.
 * Dipakai oleh GitHub Actions (.github/workflows/android-build.yml) dan bisa
 * dijalankan lokal untuk uji coba:
 *
 *   node scripts/generate-latest-json.mjs \
 *     --apk release/latest.apk \
 *     --version-code 10042 \
 *     --version-name 1.0.0 \
 *     --changelog-file release/changelog.txt \
 *     --out release/latest.json
 *
 * Guard ukuran: keluar dengan kode 1 bila APK melebihi --max-mb (default 20).
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (!token.startsWith('--')) continue;
    const key = token.slice(2);
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) {
      args[key] = 'true';
    } else {
      args[key] = next;
      i += 1;
    }
  }
  return args;
}

function fail(message) {
  console.error(`[latest.json] ERROR: ${message}`);
  process.exit(1);
}

const args = parseArgs(process.argv.slice(2));

const apkPath = args.apk;
const versionCode = Number.parseInt(args['version-code'] ?? '', 10);
const versionName = (args['version-name'] ?? '').trim();
const outPath = args.out ?? 'latest.json';
const maxMb = Number.parseFloat(args['max-mb'] ?? '20');
const changelogFile = args['changelog-file'];

if (!apkPath) fail('argumen --apk wajib diisi.');
if (!existsSync(apkPath)) fail(`APK tidak ditemukan: ${apkPath}`);
if (!Number.isSafeInteger(versionCode) || versionCode <= 0) {
  fail('--version-code harus bilangan bulat positif.');
}
if (!versionName) fail('--version-name wajib diisi.');
if (!Number.isFinite(maxMb) || maxMb <= 0) fail('--max-mb tidak valid.');

const apkStat = statSync(apkPath);
if (!apkStat.isFile() || apkStat.size === 0) fail(`APK kosong atau bukan file: ${apkPath}`);

const limitBytes = Math.round(maxMb * 1024 * 1024);
if (apkStat.size > limitBytes) {
  fail(
    `Ukuran APK ${(apkStat.size / 1024 / 1024).toFixed(2)} MB melebihi batas ${maxMb} MB.`,
  );
}

const sha256 = createHash('sha256').update(readFileSync(apkPath)).digest('hex');

let changelog = '';
if (changelogFile && existsSync(changelogFile)) {
  changelog = readFileSync(changelogFile, 'utf8').trim();
}
if (!changelog) {
  changelog = `- Pembaruan Numetron build ${versionCode}.`;
}
changelog = changelog.slice(0, 4000);

const manifest = {
  version_code: versionCode,
  version_name: versionName,
  sha256,
  apk_size_bytes: apkStat.size,
  changelog,
  updated_at: new Date().toISOString(),
};

const outDir = dirname(outPath);
if (outDir && outDir !== '.' && !existsSync(outDir)) mkdirSync(outDir, { recursive: true });
writeFileSync(outPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');

console.log(`[latest.json] Ditulis ke ${outPath}`);
console.log(
  `[latest.json] v${versionName} (build ${versionCode}) · ${(apkStat.size / 1024 / 1024).toFixed(2)} MB · sha256=${sha256.slice(0, 16)}…`,
);
