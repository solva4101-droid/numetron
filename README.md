# Numetron

Aplikasi latihan berhitung dasar **offline-first** untuk Android: mengukur kecepatan, akurasi,
dan pola kelemahan berhitung (tambah, kurang, kali, bagi, pangkat, akar), lalu menyusun drill
yang dipersonalisasi dari data di perangkat sendiri.

- **Tanpa server, tanpa akun, tanpa pelacakan.** Seluruh data tersimpan lokal di IndexedDB
  (WebView) dan tidak pernah dikirim ke luar perangkat.
- **APK ringan** (target ≤ 20 MB) dengan UI mobile-first, mode terang/gelap, dan pembaruan
  dalam aplikasi (self-update) langsung dari GitHub Releases.

Versi saat ini: **1.0.0** (lihat `package.json`).

---

## Fitur Utama

| Area | Ringkasan |
| --- | --- |
| Arena Tes | Soal satu per satu, countdown, numpad besar, timer per soal, input keyboard fisik (desktop), tanpa auto-submit. |
| Mode & Preset | Operasi +/−/×/÷/pangkat/akar, rentang angka, jumlah soal, bilangan negatif, Instant Flash, drill kelemahan. |
| Diagnostik | Analisis per sesi: akurasi, median waktu pikir, outlier, Personal Best, tag pola terlemah (mis. `op:mul`, `factor:7`, `has_carry`, `square:11-20`). |
| Progres Drill | Sesi "Perkuat Bagian Ini" menampilkan perbandingan **sebelum vs sesudah** untuk pola fokus (mis. "Perkalian 7 membaik dari 4,1 dtk → 2,8 dtk") beserta perubahan akurasi. |
| Riwayat & Progres | Grafik tren per `configHash`, ringkasan global, 5 pola terlemah, heatmap perkalian 1–10 × 1–10. |
| Data Lokal | IndexedDB via `dexie`, auto-rollup (detail soal penuh hanya untuk 100 sesi terbaru), monitor penyimpanan, ekspor/impor backup JSON. |
| Android Native | Auto-pause saat aplikasi ke background, tombol Back → jeda/konfirmasi, haptik ringan di numpad, ekspor JSON lewat lembar Bagikan/Simpan Android. |
| Self-Update | Cek rilis otomatis (cooldown 30 menit, fail-silent) + manual "Cek Update" di Pengaturan, unduh `latest.apk` dengan progress 0–100%, verifikasi SHA-256, cache reuse, pembersihan cache otomatis, pemasangan via `FileProvider`. |

---

## Teknologi

- **Web**: React 19, TypeScript, Vite 8, Tailwind CSS v4 (inline SVG, tanpa aset gambar/font besar).
- **Chart**: `chart.js` + `react-chartjs-2`.
- **Penyimpanan**: `dexie` (IndexedDB).
- **Android**: Capacitor 9 (`@capacitor/core`, `@capacitor/android`, `@capacitor/app`,
  `@capacitor/haptics`, `@capacitor/filesystem`, `@capacitor/share`) + plugin lokal
  `AppUpdatePlugin.java`.
- **Tes**: Vitest (`tests/**/*.test.ts`), `fake-indexeddb` untuk uji database.

---

## Menjalankan di Lokal (Web)

Prasyarat: Node.js 22+ dan npm.

```bash
npm install
npm run dev        # server pengembangan Vite
npm test           # seluruh unit test Vitest
npm run build      # typecheck (tsc -b) + build produksi ke dist/
npm run preview    # pratinjau hasil build
```

Build web murni tidak menjalankan self-update (self-update hanya aktif di APK Android).

### Variabel Lingkungan Build (Vite)

| Variabel | Default | Fungsi |
| --- | --- | --- |
| `VITE_GITHUB_REPO` | *(kosong)* | `pemilik/repo`; bila diisi, feed pembaruan menjadi `https://github.com/<repo>/releases/latest/download/latest.json`. CI mengisinya otomatis dari `${{ github.repository }}`. |
| `VITE_UPDATE_FEED_URL` | *(kosong)* | URL absolut ke `latest.json` (prioritas di atas `VITE_GITHUB_REPO`). |
| `VITE_ENABLE_SELF_UPDATE` | `true` | `false` menonaktifkan seluruh UI/pengecekan self-update di sisi web. |

Bila keduanya kosong, build lokal memakai placeholder `__OWNER__` dan **melewati** pengecekan
pembaruan (tidak ada request jaringan).

---

## Android & Capacitor

Proyek Android berada di folder `android/` (app id `app.numetron.mobile`, `minSdk 26`,
`compileSdk/targetSdk 37`, Java 21).

```bash
npm run build
npx cap sync android      # menyalin dist/ ke android/app/src/main/assets/public + plugin
```

### Build APK Lokal

Prasyarat: JDK 21 dan Android SDK (platform 37, build-tools, platform-tools).

```bash
cd android
./gradlew assembleRelease \
  -PNUMETRON_VERSION_CODE=10001 \
  -PNUMETRON_VERSION_NAME=1.0.0 \
  -PENABLE_SELF_UPDATE=true
# hasil: android/app/build/outputs/apk/release/app-release.apk
```

Properti Gradle yang dikenali (`android/app/build.gradle`):

| Properti | Default | Keterangan |
| --- | --- | --- |
| `NUMETRON_VERSION_CODE` | `1` | `versionCode` APK; harus selalu naik agar bisa menimpa versi lama. |
| `NUMETRON_VERSION_NAME` | `1.0.0` | `versionName` yang ditampilkan. |
| `ENABLE_SELF_UPDATE` | `true` | `true` → `BuildConfig.ENABLE_SELF_UPDATE=true` + izin `REQUEST_INSTALL_PACKAGES`; `false` → fitur update nonaktif + izin `INTERNET` dihapus dari manifest release/debug (cocok untuk build tanpa jaringan / Play Store). Build release tetap `minifyEnabled true`. |

> Tanpa `android/keystore.properties`, build release memakai debug keystore. Itu cukup untuk uji
> lokal, tetapi **tidak bisa** dipakai untuk self-update/distribusi karena kunci berbeda akan
> ditolak Android saat menimpa aplikasi terpasang.

### Keystore Rilis (Wajib Konsisten)

Buat sekali dan simpan selamanya (di luar repo):

```bash
keytool -genkeypair -v \
  -keystore numetron-release.keystore \
  -alias numetron -keyalg RSA -keysize 2048 -validity 10000
```

Salin `android/keystore.properties.example` menjadi `android/keystore.properties`
(sudah di-`.gitignore`):

```properties
storeFile=numetron-release.keystore
storePassword=...
keyAlias=numetron
keyPassword=...
```

Bila keystore hilang/diganti, pengguna harus uninstall → kehilangan data lokal (kecuali sudah
ekspor backup JSON) sebelum bisa memasang APK baru. Jangan pernah commit keystore atau
password-nya.

---

## In-App Self-Update

1. **Manifest feed** `latest.json` (dihasilkan CI):

   ```json
   {
     "version_code": 10001,
     "version_name": "1.0.0",
     "sha256": "<64 hex>",
     "apk_size_bytes": 12345678,
     "changelog": "- Perubahan ...",
     "updated_at": "2026-12-17T08:00:00.000Z"
   }
   ```

   URL APK dibentuk otomatis sebagai sibling `latest.apk` dari URL `latest.json`
   (`.../releases/latest/download/latest.apk`).

2. **Alur di APK** (`AppUpdatePlugin.java` + `src/lib/updater.ts` + `src/update/`):
   - Saat aplikasi dibuka: `cleanupCache` menghapus APK versi lama/terpasang dan sisa `.part`,
     lalu auto-check berjalan bila `autoUpdateCheck` aktif, cooldown 30 menit belum lewat, flag
     self-update aktif, dan feed terkonfigurasi. Kegagalan jaringan diabaikan diam-diam.
   - Metadata diambil lewat `HttpURLConnection` native (bebas CORS, mengikuti redirect).
   - Bila `version_code` lebih tinggi: dialog menampilkan changelog, ukuran, versi terpasang.
   - **Update Sekarang** mengunduh ke `cacheDir/updates/numetron-<code>.apk.part` sambil mengirim
     event progress 0–100%, menghitung SHA-256 selama unduhan, mencocokkan dengan `sha256` dan
     `apk_size_bytes`, lalu mengganti nama ke `.apk`. File valid yang sudah ada di cache dipakai
     ulang tanpa mengunduh lagi. Checksum tidak cocok → file dihapus dan error ditampilkan.
   - `installApk` memverifikasi ulang checksum, memeriksa `canRequestPackageInstalls()`. Bila izin
     belum ada, aplikasi membuka layar *Install unknown apps* untuk Numetron dan menahan fase
     `needs_permission`; setelah diizinkan, tombol **Pasang Sekarang**/Lanjutkan Pemasangan
     membuka installer dari cache.
   - Installer dibuka via `ACTION_VIEW` + `FileProvider` (`${applicationId}.fileprovider`,
     `cache-path` di `res/xml/file_paths.xml`).
   - Setelah versi baru terpasang dan dibuka, `cleanupCache` menghapus APK yang sudah tidak
     diperlukan.

3. **Pengaturan → Pembaruan Aplikasi**: tombol **Cek Update** manual (mengabaikan cooldown,
   menampilkan status "sudah terbaru"/error), toggle cek otomatis, dan waktu cek terakhir.
   Izin `REQUEST_INSTALL_PACKAGES` hanya ada di build dengan `ENABLE_SELF_UPDATE=true`;
   `INTERNET` dihapus saat flag `false`.

Data IndexedDB tetap utuh saat update selama APK baru ditandatangani keystore yang sama dan
`versionCode` lebih tinggi.

---

## CI/CD — GitHub Actions

Workflow `.github/workflows/android-build.yml` berjalan pada push ke `main` atau manual
(`workflow_dispatch` dengan opsi `enable_self_update`).

Urutan: checkout → Node 22 → Java 21 (Temurin) → Android SDK (API 37) → `npm ci` → `npm test`
→ `npm run build` (dengan `VITE_GITHUB_REPO=${{ github.repository }}`) → `npx cap sync android`
→ menyiapkan keystore dari secrets → `./gradlew assembleRelease` → membuat `latest.json`
(sekaligus memvalidasi ukuran APK ≤ 20 MB) → upload artifact → menerbitkan GitHub Release
dengan `latest.apk` + `latest.json` dan `make_latest: true`.

- `versionName` diambil dari `package.json` (`version`).
- `versionCode` = `10000 + GITHUB_RUN_NUMBER` (monoton naik selama riwayat run tidak dihapus).
- Tag rilis: `v<versionName>-b<versionCode>`; aset selalu bernama `latest.apk` dan `latest.json`
  agar URL `releases/latest/download/...` stabil untuk self-update.

### Secrets & Variables yang Perlu Disiapkan

Di **Settings → Secrets and variables → Actions** repositori GitHub:

| Nama | Jenis | Isi |
| --- | --- | --- |
| `ANDROID_KEYSTORE_BASE64` | Secret | Isi file `.keystore` yang di-encode Base64 satu baris. Linux/macOS: `base64 -w0 numetron-release.keystore`; PowerShell: `[Convert]::ToBase64String([IO.File]::ReadAllBytes("numetron-release.keystore"))`. |
| `ANDROID_KEYSTORE_PASSWORD` | Secret | Password keystore (`storePassword`). |
| `ANDROID_KEY_ALIAS` | Secret | Alias kunci (`keyAlias`). |
| `ANDROID_KEY_PASSWORD` | Secret | Password kunci (`keyPassword`). |
| `ENABLE_SELF_UPDATE` | Variable (opsional) | `true` (default bila kosong) atau `false`. Dapat dioverride saat menjalankan workflow manual. |

Bila `ANDROID_KEYSTORE_BASE64` belum diisi, workflow tetap membangun APK dengan debug signing
dan menampilkan peringatan; jangan pakai build tersebut untuk distribusi/self-update. Workflow
juga membutuhkan izin `contents: write` (sudah diatur) untuk membuat Release.

> Catatan: repositori ini belum diinisialisasi sebagai repo git. Setelah `git init` dan push ke
> GitHub, sesuaikan nama branch di `on.push.branches` bila bukan `main`.

---

## Ekspor / Impor Backup JSON

- Format: `{ app: "numetron", schemaVersion: 1, exportedAt, sessions, tagStats, personalBests,
  mulCells, settings }`; nama file `numetron-backup-YYYYMMDD-HHmm.json`.
- Di browser: tombol **Ekspor JSON** mengunduh file langsung.
- Di APK: file ditulis ke cache lalu dibuka lembar Bagikan Android (Simpan ke Files/Drive,
  kirim via aplikasi lain, dll). Hanya ekspor terbaru yang dipertahankan di cache.
- **Impor JSON** memvalidasi struktur dan mengganti seluruh data lokal (mode replace) setelah
  konfirmasi.

---

## Struktur Proyek

```
├─ src/
│  ├─ engine/          # generator soal, parser KABATAKU, analyzer kelemahan, statistik, rollup, drillProgress, updateManager
│  ├─ db/              # skema dexie, repo, rollup, backup JSON
│  ├─ lib/             # format, fileio, native (haptics), updater, updateConfig, appInfo
│  ├─ update/          # UpdateProvider + context
│  ├─ components/      # UI: Numpad, PauseOverlay, TrendChart, WeaknessHeatmap, UpdaterDialog, DrillProgressCard, dll
│  ├─ pages/           # SetupPage, TestArenaPage, ResultPage, HistoryPage, SettingsPage
│  ├─ App.tsx          # navigasi layar + handler Back Android + sinkronisasi snapshot/pengaturan
│  └─ theme.tsx        # tema Sistem/Terang/Gelap
├─ tests/              # Vitest: engine, db, backup, rollup, updateManager, dll
├─ android/            # proyek Capacitor Android (MainActivity, AppUpdatePlugin.java, manifest overlay)
├─ scripts/            # generate-latest-json.mjs
├─ .github/workflows/  # android-build.yml (CI build + release)
├─ PRD_APK.md, DESIGN.md, PRD.md
└─ capacitor.config.ts
```

### Android — Berkas Penting

| Berkas | Peran |
| --- | --- |
| `android/app/src/main/java/app/numetron/mobile/AppUpdatePlugin.java` | Plugin native `AppUpdate`: `getInfo`, `fetchText`, `downloadApk`, `installApk`, `cleanupCache`, event `downloadProgress`. |
| `android/app/src/main/java/app/numetron/mobile/MainActivity.java` | Mendaftarkan `AppUpdatePlugin` sebelum `super.onCreate`. |
| `android/app/src/selfUpdate/AndroidManifest.xml` | Overlay `ENABLE_SELF_UPDATE=true`: menambah `REQUEST_INSTALL_PACKAGES`. |
| `android/app/src/noSelfUpdate/AndroidManifest.xml` | Overlay `ENABLE_SELF_UPDATE=false`: menghapus `INTERNET` (mode tanpa jaringan). |
| `android/app/build.gradle` | Versi dari properti Gradle, `BuildConfig.ENABLE_SELF_UPDATE`, signing dari `keystore.properties`, overlay manifest per flag. |
| `android/keystore.properties.example` | Contoh konfigurasi signing lokal. |
| `android/app/src/main/res/drawable/ic_numetron_*.xml`, `splash.xml`, `mipmap-anydpi-v26/` | Ikon adaptif (termasuk monochrome) & splash berbasis vektor khas Numetron — tanpa PNG berat. |

---

## Privasi & Data

- Semua data sesi, profil kelemahan, Personal Best, heatmap, dan pengaturan berada di IndexedDB
  perangkat. Tidak ada akun, backend, analitik, atau iklan.
- Satu-satunya koneksi jaringan adalah pengecekan/unduhan pembaruan dari GitHub Releases saat
  build mengaktifkan self-update; dapat dimatikan lewat toggle "Cek pembaruan otomatis" atau
  build dengan `ENABLE_SELF_UPDATE=false` (tanpa izin `INTERNET`).
- Target ukuran: APK ≤ 20 MB dan total aplikasi + data < 100 MB. Workflow CI menolak APK > 20 MB.

---

## Troubleshooting

| Gejala | Penyebab & Solusi |
| --- | --- |
| "Alamat feed pembaruan belum dikonfigurasi" di Pengaturan | Build web/lokal tanpa `VITE_GITHUB_REPO`/`VITE_UPDATE_FEED_URL`. Pakai APK hasil CI atau isi variabel env saat build. |
| Cek Update gagal / "Tidak dapat terhubung…" | Perangkat offline atau belum ada Release di GitHub; coba lagi setelah terhubung. Auto-check berikutnya minimal 30 menit. |
| Installer tidak mau menimpa aplikasi | APK baru ditandatangani keystore berbeda atau `versionCode` tidak lebih tinggi. Gunakan keystore & workflow CI yang sama. |
| "File pembaruan di cache rusak" | Checksum cache tidak cocok; cache dihapus otomatis. Tekan Coba Lagi untuk mengunduh ulang. |
| Build Gradle gagal `Unsupported class file major version` | Gunakan JDK 21 (sesuai `capacitor.build.gradle`). |
| `sdkmanager` tidak menemukan `platforms;android-37` | Perbarui Android SDK Command-line Tools lalu jalankan `sdkmanager --licenses`. |
