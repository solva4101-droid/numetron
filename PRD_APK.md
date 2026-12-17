# Product Requirements Document (PRD) — **Numetron (Android APK MVP)**

| Metadata | Detail |
| :--- | :--- |
| **Nama Produk** | Numetron |
| **Versi** | v1.0-APK (Personal MVP → Public Release Ready) |
| **Platform** | Android APK (100% Lokal / Offline-First via Capacitor) |
| **Target Ukuran** | APK ≤ 20 MB; Total Aplikasi + Data Lokal < 100 MB |
| **Status** | Final Draft |

---

## 1. Ringkasan Produk & Strategi Rilis
**Numetron** adalah aplikasi Android offline-first untuk mengukur **kecepatan**, **akurasi**, dan **kelemahan berhitung dasar** (*penjumlahan, perkalian, perpangkatan, serta opsi pengurangan dan pembagian*).

Berbeda dari kuis hitung cepat biasa, Numetron mencatat *thinking time* dan *typing time* di setiap soal secara individual, mendeteksi pola kelemahan secara objektif (anti-bias distraksi), memvisualisasikan tren historis per kategori latihan, serta menyediakan sesi latihan penguatan yang menargetkan titik lemah pengguna.

### Strategi 2 Fase
1. **Fase 1 — Uji Coba Pribadi (Personal Dogfooding):** Aplikasi dibuild sebagai `.apk` lokal tanpa server dan tanpa database eksternal untuk diuji langsung di HP sehari-hari hingga formula diagnostik, ergonomi numpad, dan alur latihannya matang.
2. **Fase 2 — Publikasi (Public Release):** Setelah stabil dan tervalidasi dari pemakaian pribadi, aplikasi siap dikemas untuk rilis publik (Play Store / distribusi resmi) dengan fondasi yang sama.

---

## 2. Tujuan Produk & Batasan Arsitektur Lokal
1. **100% Lokal & Tanpa Server:** Tidak ada backend, tidak ada login/akun, tidak ada sinkronisasi cloud, dan tidak membutuhkan koneksi internet untuk berfungsi.
2. **Zero Network Latency:** Seluruh generator soal, timer presisi, dan penyimpanan berjalan langsung di perangkat sehingga respons sentuhan dan pengukuran waktu akurat.
3. **Ukuran Ringan & Terkontrol (< 100 MB):**
   * Ukuran file instalasi `.apk` dijaga ramping (**≤ 15–20 MB**) tanpa aset media berat.
   * Pertumbuhan data historis dikendalikan dengan mekanisme **Auto-Rollup (kompresi log lama)** sehingga pemakaian bertahun-tahun tetap aman di bawah batas 100 MB.

---

## 3. Alur Pengguna (User Flow)

```mermaid
flowchart LR
    A["Halaman Setup (Preset / Custom)"] --> B["Countdown 3-2-1"]
    B --> C["Arena Tes (1 Soal + Numpad + Pause)"]
    C -->|"Tekan OK"| D{"Soal selesai?"}
    D -->|"Belum"| C
    D -->|"Ya"| E["Hasil Sesi, PB & Review Jawaban"]
    E -->|"Klik Perkuat Bagian Ini"| B
    E -->|"Lihat Riwayat"| F["Dashboard Historis, Heatmap & Backup"]
    F -->|"Latih Pola Lemah"| B
```

---

## 4. Kebutuhan Fungsional (Functional Requirements)

### FR-1: Setup, Preset & Kustomisasi Tes
* **Preset Cepat (1-Klik Mulai):**
  * *Perkalian Dasar (1–10)*
  * *Penjumlahan 2 Digit*
  * *Perpangkatan (Kuadrat 1–20)*
  * *Campuran Kilat*
* **Mode Custom:**
  * **Jenis Operasi:** Penjumlahan (`+`), Perkalian (`×`), Perpangkatan (`^`), serta opsi lanjutan Pengurangan (`-`) dan Pembagian (`÷`).
  * **Kompleksitas Angka:** Jumlah digit perkalian (`1×1`, `2×1`, `2×2` digit), rentang angka penjumlahan/pengurangan (min–maks), atau rentang basis & eksponen untuk perpangkatan.
  * **Jumlah Operasi per Soal:** `1 operasi` (contoh: `7 × 8`) atau `multi-operasi` (contoh: `5 + 6 × 2`).
  * **Jumlah Soal per Sesi:** Pilihan cepat (`10`, `20`, `30`, `50`) atau input custom.
  * **Mode Feedback:** *Instant Flash* (kilatan visual hijau/merah 150ms saat `OK`) atau *Mode Ujian* (tanpa indikasi benar/salah sampai sesi selesai).

### FR-2: Aturan Generator Soal & Penanganan Edge Cases
* **Aturan Multi-Operasi (KABATAKU / PEMDAS):** Soal multi-operasi mengikuti urutan prioritas operasi matematika standar (pangkat → kali/bagi → tambah/kurang) dan menampilkan tanda kurung eksplisit bila urutan diubah.
* **Batas Realistis Perpangkatan:** Generator perpangkatan dibatasi pada rentang hitungan mental yang wajar (default: kuadrat `1²–30²`, kubik `1³–12³`, atau pangkat `2–10` untuk basis kecil `2–5`).
* **Anti-Duplikat Beruntun:** Soal yang identik tidak boleh muncul dua kali berturut-turut.
* **Aturan Pengurangan & Pembagian (jika aktif):**
  * Pembagian selalu menghasilkan **bilangan bulat** (*exact integer*, tanpa desimal/sisa).
  * Pengurangan memiliki opsi *"Izinkan hasil negatif"* (default: nonaktif). Jika aktif, tombol `-` otomatis muncul di numpad.

### FR-3: Arena Tes, Countdown, Pause & Numpad Mobile-First
* **Countdown Persiapan (`3 - 2 - 1`):** Ditampilkan sebelum soal #1 muncul agar waktu soal pertama tidak bias.
* **Tampilan 1 Soal per Layar:** Soal tampil dengan tipografi besar, kontras tinggi, progress bar (`Soal 4 / 20`), dan timer sesi.
* **Numpad Kalkulator Ergonomis (Thumb-Friendly):**
  * Tombol on-screen besar (`min-height` nyaman untuk jempol di mode *portrait*): `0–9`, **`⌫` (Hapus 1 digit)**, **`C` (Clear All)**, **`OK`**, dan opsional **`-`** (saat mode negatif aktif).
  * Opsional *haptic feedback* ringan saat tombol ditekan agar terasa responsif seperti kalkulator fisik.
  * Tetap mendukung keyboard fisik (berguna saat testing di desktop/emulator).
  * **Tidak Auto-Submit:** Jawaban hanya dikunci setelah menekan `OK` (atau `Enter`).
* **Mode Pause Anti-Cheat & Auto-Pause:**
  * Tombol `Pause` menghentikan timer soal sekaligus **menyembunyikan teks soal** sementara.
  * **Auto-Pause Lifecycle:** Jika pengguna menekan tombol *Home*, pindah aplikasi, atau layar terkunci saat tes berlangsung, timer otomatis masuk mode `Pause` agar pengukuran tidak rusak.
  * **Back Button Handler:** Menekan tombol *Back* Android di tengah Arena Tes memunculkan konfirmasi jeda/keluar agar progres tidak hilang karena salah sentuh.

### FR-4: Pengukuran Waktu & Mesin Deteksi Kelemahan (Diagnostic Engine)
* **Presisi Waktu:** Menggunakan `performance.now()` di sisi klien.
* **Pemisahan *Thinking Time* vs *Typing Time*:**
  * *Thinking Time:* Jeda dari soal muncul hingga tombol angka pertama ditekan.
  * *Typing Time:* Jeda dari tombol angka pertama hingga `OK` ditekan (+ pencatatan `backspaceCount`).
* **Statistik Anti-Distraksi (Median + Outlier Cap):**
  * Metrik kecepatan utama sesi menggunakan **Median** (disertai Mean sebagai referensi).
  * Menerapkan **Outlier Cap** (waktu `> 3×` median sesi ditandai `isOutlier: true`) agar kejadian distraksi tidak langsung dianggap kelemahan permanen.
* **Normalisasi Panjang Digit:** Ambang "lambat" dibandingkan terhadap *baseline* soal dengan jumlah digit jawaban yang setara.
* **Pattern Tagging Otomatis:** Setiap soal diberi tag pola singkat (mis. `op:mul`, `factor:7`, `factor:8`, `digits:2+2`, `has_carry:true`, `square:11-20`) untuk akumulasi profil kelemahan lintas sesi.
* **Sesi "Perkuat Bagian Ini":** Menghasilkan sesi latihan tertarget berisi **70% soal dari pola terlemah** dan **30% soal acak** untuk menjaga ritme.

### FR-5: Halaman Hasil Akhir Sesi & Indikator Progres
* **Ringkasan Metrik:** Akurasi (`%`), jumlah benar/salah, total waktu, median & rata-rata waktu per soal, serta kecepatan (soal/menit).
* **Personal Best (PB):** Penanda otomatis jika memecahkan rekor kecepatan atau akurasi terbaik pada `configHash` yang sama.
* **Review Jawaban Salah:** Tabel perbandingan (`Soal | Jawabanmu | Jawaban Benar | Waktu`).
* **Kartu Diagnosis & Aksi:** Daftar 3–5 soal paling lambat/salah, pola kelemahan utama yang terdeteksi, dan tombol **"Perkuat Bagian Ini"**.
* **Indikator Progres Kelemahan:** Khusus setelah menyelesaikan sesi *"Perkuat Bagian Ini"*, sistem menampilkan perbandingan median *thinking time* & akurasi sebelum vs sesudah (contoh: *"Perkalian 7 membaik dari 4,1 dtk → 2,8 dtk"*).

### FR-6: Data Historis, Grafik, Heatmap & Portabilitas
* **Grafik Tren per Konfigurasi:** Histori dikelompokkan berdasarkan `configHash` (deterministik) dengan grafik garis tren **Kecepatan (detik/soal)** dan **Akurasi (%)**.
* **Dashboard Keseluruhan (Global Overview):** Merangkum performa lintas kategori, daftar 5 pola terlemah secara global, dan **Heatmap Matriks Kelemahan** (tabel `1–10 × 1–10` untuk perkalian dasar berwarna hijau–kuning–merah).
* **Backup & Portabilitas (Export / Import JSON):** Pengguna dapat mengekspor seluruh histori & profil kelemahan ke file `.json` (via Android Share / Save File) dan mengimpornya kembali agar data aman saat uninstall APK atau ganti HP.

### FR-7: Manajemen Ukuran & Retensi Data Lokal (< 100 MB)
* **Penyimpanan Agregat Terpisah (`WeaknessTagStats`):** Profil kelemahan per tag disimpan dalam tabel agregat ringan yang diperbarui setiap selesai sesi, sehingga mesin diagnostik tidak perlu memindai ulang ribuan log lama.
* **Auto-Rollup Data Lama:**
  * Detail `attempts` per butir soal disimpan penuh hanya untuk **100 sesi terbaru** (batas default yang aman untuk review detail).
  * Sesi yang lebih lama dari batas tersebut otomatis diringkas: ringkasan metrik sesi (`accuracy`, `medianTimeMs`, `avgTimeMs`, `totalTimeMs`, `timestamp`, `configHash`) tetap dipertahankan selamanya untuk grafik tren, sedangkan array `attempts` detailnya dihapus (`isRolledUp: true`) agar ukuran database tetap stabil.
* **Monitor Storage:** Halaman Riwayat/Pengaturan menampilkan estimasi pemakaian ruang penyimpanan lokal saat ini beserta tombol manual untuk Export JSON atau membersihkan log detail lama.

### FR-8: In-App Self-Update Tanpa Server (GitHub Releases OTA)
* **Mekanisme Tanpa Backend:** Memanfaatkan file statis `latest.json` dan `latest.apk` yang di-build otomatis oleh GitHub Actions dan diunggah ke **GitHub Releases** (tanpa server/VPS atau database).
* **Auto-Check dengan Cooldown & Fail-Silent:** Saat aplikasi dibuka (atau lewat tombol **"Cek Update"** di Pengaturan), aplikasi mengecek `latest.json` maksimal 1 kali per cooldown (mis. 10–60 menit). Jika perangkat sedang offline, pengecekan dilewati secara senyap tanpa mengganggu sesi latihan.
* **Notifikasi & Update Langsung:** Jika `version_code` di `latest.json` lebih tinggi dari `currentVersionCode`, aplikasi menampilkan banner/dialog update beserta *changelog*, lalu pengguna bisa langsung menekan **"Update Sekarang"**.
* **Download, Cache & Verifikasi SHA-256:**
  * Mengunduh `latest.apk` ke direktori cache internal (`cacheDir/updates/`) dengan indikator progress `0–100%`.
  * Memverifikasi checksum `sha256` sebelum meluncurkan installer Android via `FileProvider` (`REQUEST_INSTALL_PACKAGES`). Jika file cache sudah valid, tidak perlu unduh ulang.
  * **Pembersihan Cache Otomatis:** Setelah aplikasi berjalan pada versi baru (`currentVersionCode >= cachedVersionCode`), file `.apk` sisa update di cache otomatis dihapus agar ukuran aplikasi tetap di bawah 100 MB.
* **Build Flavor untuk Publikasi:** Fitur self-update (`REQUEST_INSTALL_PACKAGES`) dikontrol via flag build (`ENABLE_SELF_UPDATE=true` untuk APK pribadi/sideload, `false` untuk rilis Play Store agar sesuai kebijakan toko aplikasi).

---

## 5. Kebutuhan Non-Fungsional (NFR) Khusus APK
* **Ukuran Paket APK:** Target build `.apk` release **≤ 15–20 MB** (tanpa gambar/video/font lokal berukuran besar; gunakan SVG dan CSS Tailwind).
* **Batas Total Footprint:** Gabungan aplikasi + data lokal di perangkat terjaga di bawah **100 MB** untuk penggunaan jangka panjang.
* **Izin Minimal:** Tidak memerlukan izin sensitif (kamera, lokasi, atau kontak). Izin `INTERNET` dan `REQUEST_INSTALL_PACKAGES` hanya digunakan secara opsional untuk fitur *self-update* pada build pribadi (`ENABLE_SELF_UPDATE=true`), sedangkan seluruh mesin soal dan data tetap 100% offline. Izin penyimpanan/share hanya dipicu saat pengguna menekan Export/Import JSON.
* **Responsivitas & Ergonomi:** Desain *mobile-first* untuk layar HP *portrait* (tombol numpad nyaman dijangkau satu tangan/ibu jari), tetap rapi pada tablet/desktop saat pengembangan.
* **Tema Tampilan (Light & Dark Mode):** Mendukung mode **Terang (Light)** dan **Gelap (Dark)** dengan default **mengikuti pengaturan sistem perangkat (`prefers-color-scheme`)**, serta opsi pengalihan manual (*System / Light / Dark*) di Pengaturan yang tersimpan secara lokal. Kontras soal dan numpad tetap terjaga tinggi di kedua mode agar nyaman dipakai lama.

---

## 6. Arsitektur Teknis & Model Data Inti

### Stack Teknologi
* **Frontend Core:** React + TypeScript + Vite + Tailwind CSS
* **Native Android Wrapper:** Capacitor (`@capacitor/core`, `@capacitor/android`, `@capacitor/app` untuk lifecycle auto-pause & back button, `@capacitor/haptics` untuk getar ringan numpad, `@capacitor/filesystem` / `@capacitor/share` untuk Export JSON)
* **Penyimpanan Lokal:** `IndexedDB` via `dexie` (ringan, cepat, mudah di-query per `configHash`)
* **Grafik & Visualisasi:** Chart.js (`react-chartjs-2`, tree-shaken) + Grid CSS custom untuk Heatmap `1–10 × 1–10`
* **Testing:** Vitest (unit test generator soal, parser KABATAKU, mesin diagnostik, dan logika rollup)

### Model Data Inti (Ringkas)

```ts
interface SessionConfig {
  configHash: string;
  label: string;
  operations: ('add' | 'mul' | 'pow' | 'sub' | 'div')[];
  digitConfig: Record<string, { min: number; max: number }>;
  opsPerQuestion: number;
  totalQuestions: number;
  allowNegative: boolean;
  feedbackMode: 'instant' | 'exam';
  isWeaknessDrill?: boolean;
  targetTags?: string[];
}

interface QuestionAttempt {
  questionText: string;
  correctAnswer: number;
  userAnswer: number | null;
  isCorrect: boolean;
  thinkingTimeMs: number;
  totalTimeMs: number;
  backspaceCount: number;
  isOutlier: boolean;
  tags: string[];
}

interface SessionRecord {
  id: string;
  configHash: string;
  config: SessionConfig;
  timestamp: number;
  accuracy: number;
  medianTimeMs: number;
  avgTimeMs: number;
  totalTimeMs: number;
  isPersonalBest: boolean;
  isRolledUp?: boolean; // true jika attempts detail sudah diringkas untuk hemat ruang
  attempts: QuestionAttempt[];
}

interface WeaknessTagStats {
  tag: string;
  totalAttempts: number;
  wrongCount: number;
  outlierCount: number;
  medianThinkingMs: number;
  recentThinkingMs: number[]; // window kecil (mis. 20 sampel terbaru) untuk tren
  weaknessScore: number;
  updatedAt: number;
}
```

---

## 7. Batasan MVP (Out of Scope v1.0-APK)
* Sistem akun/login, backend server, dan sinkronisasi cloud.
* Mode *multiplayer* atau *leaderboard* online.
* Soal cerita, pecahan/desimal kompleks, atau aljabar simbolik.
* Dukungan iOS App Store (fokus Android `.apk` terlebih dahulu pada tahap MVP).

---

## 8. Roadmap Pengembangan APK
1. **v0.1 — Core Engine & Mobile Test Arena:** Setup React + TypeScript + Vite + Tailwind, generator soal (+ aturan edge cases & KABATAKU), countdown `3-2-1`, arena tes dengan numpad *thumb-friendly* + keyboard support, dan mode pause.
2. **v0.2 — Diagnostic Engine & Results:** Pencatatan `performance.now()` (*thinking/typing time*), median + outlier cap, normalisasi digit, halaman hasil akhir, tabel review salah, dan deteksi Personal Best.
3. **v0.3 — Local Storage, Auto-Rollup, Charts & Heatmap:** Integrasi `IndexedDB` (`dexie`), tabel `WeaknessTagStats`, mekanisme *auto-rollup* 100 sesi, grafik tren per `configHash`, heatmap `1–10 × 1–10`, monitor storage, dan Export/Import JSON.
4. **v0.4 — Capacitor Android Packaging, CI Signing & Self-Update:** Integrasi Capacitor Android, auto-pause saat aplikasi masuk background, handler tombol Back Android, haptic feedback numpad, setup GitHub Actions (`latest.apk` + `latest.json` dengan keystore konsisten agar update menimpa tanpa menghapus data `IndexedDB`), serta fitur *In-App Self-Update* (`ENABLE_SELF_UPDATE=true`), target APK ≤ 20 MB.
5. **v1.0 — Targeted Weakness Drill & Release Polish:** Generator sesi *"Perkuat Bagian Ini"* (70/30), indikator progres sebelum-sesudah, penyempurnaan UX hasil uji coba pribadi, dan kesiapan rilis publik.
