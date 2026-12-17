# Product Requirements Document (PRD) — **Numetron**

| Metadata | Detail |
| :--- | :--- |
| **Nama Produk** | Numetron |
| **Versi** | v1.0 (MVP) |
| **Platform** | Web App (Responsif: Mobile & Desktop) |
| **Status** | Final Draft |

---

## 1. Ringkasan Produk
**Numetron** adalah aplikasi web untuk mengukur **kecepatan**, **akurasi**, dan **kelemahan berhitung dasar**. Tidak seperti kuis hitung cepat biasa yang hanya memberi skor akhir, Numetron mencatat waktu berpikir dan waktu ketik di setiap soal secara individual, mendeteksi pola kelemahan pengguna secara objektif (anti-bias distraksi), memvisualisasikan tren historis per kategori latihan, serta menawarkan sesi latihan penguatan yang langsung menargetkan titik lemah pengguna.

---

## 2. Tujuan Produk & Target Pengguna

### Tujuan Utama
1. Menjadi alat ukur presisi untuk kemampuan berhitung dasar (kecepatan & akurasi).
2. Mengidentifikasi titik lemah berhitung secara akurat berdasarkan pola soal, *thinking time*, dan tingkat kesalahan.
3. Memberikan siklus perbaikan terukur: **Tes → Diagnosis Kelemahan → Latihan Penguatan → Verifikasi Progres**.

### Target Pengguna
* Pelajar & mahasiswa yang ingin melatih fondasi aritmatika.
* Peserta persiapan tes masuk kerja, TPA, psikotes numerik, atau tes kuantitatif.
* Pengguna umum yang ingin menjaga dan mengukur ketajaman berhitung.

---

## 3. Alur Pengguna (User Flow)

```mermaid
flowchart LR
    A["Halaman Setup (Preset / Custom)"] --> B["Countdown 3-2-1"]
    B --> C["Arena Tes (1 Soal + Numpad + Pause)"]
    C -->|"OK / Enter"| D{"Soal selesai?"}
    D -->|"Belum"| C
    D -->|"Ya"| E["Hasil Sesi, PB & Review Jawaban"]
    E -->|"Klik Perkuat Bagian Ini"| B
    E -->|"Lihat Riwayat"| F["Dashboard Historis, Heatmap & Export/Import"]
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
  * **Kompleksitas Angka:** Jumlah digit perkalian (mis. `1×1`, `2×1`, `2×2` digit), rentang angka penjumlahan/pengurangan (min–maks), atau rentang basis & eksponen untuk perpangkatan.
  * **Jumlah Operasi per Soal:** `1 operasi` (contoh: `7 × 8`) atau `multi-operasi` (contoh: `5 + 6 × 2`).
  * **Jumlah Soal per Sesi:** Pilihan cepat (`10`, `20`, `30`, `50`) atau input custom.
  * **Mode Feedback:** *Instant Flash* (kilatan visual hijau/merah 150ms saat `OK`) atau *Mode Ujian* (tanpa indikasi benar/salah sampai sesi selesai).

### FR-2: Aturan Generator Soal & Penanganan Edge Cases
* **Aturan Multi-Operasi (KABATAKU / PEMDAS):** Soal multi-operasi wajib mengikuti urutan prioritas operasi matematika standar (pangkat → kali/bagi → tambah/kurang), dan menampilkan tanda kurung eksplisit bila urutan operasi diubah agar tidak menimbulkan ambiguitas.
* **Batas Realistis Perpangkatan:** Generator perpangkatan dibatasi pada rentang yang masuk akal untuk hitungan mental (default: kuadrat `1²–30²`, kubik `1³–12³`, atau pangkat `2–10` khusus basis kecil `2–5`).
* **Anti-Duplikat Beruntun:** Sistem mencegah soal yang identik muncul dua kali berturut-turut.
* **Aturan Pengurangan & Pembagian (jika aktif):**
  * Pembagian selalu digenerate agar menghasilkan **bilangan bulat** (*exact integer*, tanpa desimal/sisa).
  * Pengurangan memiliki opsi *"Izinkan hasil negatif"* (default: nonaktif). Jika diaktifkan, tombol tanda minus (`-`) otomatis muncul di numpad.

### FR-3: Arena Tes, Countdown, Pause & Input Kalkulator
* **Countdown Persiapan (`3 - 2 - 1`):** Ditampilkan sebelum soal pertama muncul agar waktu soal #1 tidak bias karena pengguna baru bersiap.
* **Tampilan 1 Soal per Layar:** Soal muncul acak satu per satu dengan tipografi besar, kontras tinggi, progress bar tipis (`Soal 4 / 20`), dan timer sesi.
* **Sistem Input ala Kalkulator:**
  * Numpad on-screen: tombol `0–9`, **`⌫` (Hapus 1 digit)**, **`C` (Clear All / hapus semua digit)**, **`OK / Enter`**, dan opsional **`-`** (khusus mode negatif).
  * **Dukungan Keyboard Fisik Penuh:** `0–9`, `Backspace` (hapus 1 digit), `Escape` / `Delete` (Clear All), dan `Enter` (submit) aktif otomatis tanpa perlu klik kolom input.
  * **Tidak Auto-Submit:** Jawaban hanya dikunci setelah pengguna menekan `OK` atau `Enter`, sehingga pengguna bebas mengoreksi jawaban sebelum lanjut.
* **Mode Pause (Anti-Cheat):** Tersedia tombol `Pause` yang menghentikan timer soal sekaligus **menyembunyikan teks soal** sementara agar pengguna dapat jeda tanpa merusak akurasi pengukuran.

### FR-4: Pengukuran Waktu & Mesin Deteksi Kelemahan (Diagnostic Engine)
* **Presisi Waktu:** Menggunakan `performance.now()` di sisi klien.
* **Pemisahan *Thinking Time* vs *Typing Time*:**
  * *Thinking Time:* Jeda dari soal muncul hingga tombol angka pertama ditekan.
  * *Typing Time:* Jeda dari tombol angka pertama hingga `OK`/`Enter` ditekan (+ jumlah penekanan `⌫`/`C`).
  * Membantu membedakan antara kelemahan berhitung vs salah ketik (*typo*).
* **Statistik Anti-Distraksi (Median + Outlier Cap):**
  * Metrik kecepatan utama sesi menggunakan **Median** (selain Rata-rata/Mean) agar satu kejadian distraksi tidak merusak grafik.
  * Menerapkan **Outlier Cap** (mis. waktu > `3×` median sesi ditandai sebagai outlier/distraksi) agar tidak langsung divonis sebagai kelemahan permanen.
* **Normalisasi Panjang Digit:** Ambang "lambat" dibandingkan terhadap *baseline* soal dengan panjang digit jawaban yang setara.
* **Pattern Tagging Otomatis:** Setiap soal diberi tag pola (mis. `op:mul`, `factor:7`, `factor:8`, `digits:2+2`, `has_carry:true`, `square:11-20`) untuk akumulasi skor kelemahan lintas sesi.
* **Sesi "Perkuat Bagian Ini":** Menghasilkan sesi latihan tertarget berisi **70% soal dari pola terlemah** dan **30% soal acak** untuk menjaga ritme.

### FR-5: Halaman Hasil Akhir Sesi & Indikator Progres
* **Ringkasan Metrik:** Akurasi (`%`), jumlah benar/salah, total waktu, median & rata-rata waktu per soal, serta kecepatan (soal/menit).
* **Personal Best (PB):** Penanda otomatis jika pengguna memecahkan rekor kecepatan atau akurasi terbaik pada konfigurasi yang sama.
* **Review Jawaban Salah:** Tabel perbandingan berdampingan (`Soal | Jawabanmu | Jawaban Benar | Waktu`).
* **Kartu Diagnosis & Aksi:** Daftar 3–5 soal paling lambat/salah, pola kelemahan utama yang terdeteksi, dan tombol **"Perkuat Bagian Ini"**.
* **Indikator Progres Kelemahan:** Khusus setelah menyelesaikan sesi *"Perkuat Bagian Ini"*, sistem menampilkan perbandingan sebelum vs sesudah (contoh: *"Perkalian 7 membaik dari 4,1 dtk → 2,8 dtk"*).

### FR-6: Data Historis, Grafik & Portabilitas Data
* **Grafik Tren per Konfigurasi:** Histori dikelompokkan berdasarkan `configHash` (mis. *Perkalian 1–10* terpisah dari *Penjumlahan 2 Digit*) dengan grafik garis tren naik/turun **Kecepatan (detik/soal)** dan **Akurasi (%)**.
* **Dashboard Keseluruhan (Global Overview):** Merangkum performa lintas kategori, daftar 5 pola terlemah secara global, dan **Heatmap Matriks Kelemahan** (khususnya tabel `1–10 × 1–10` untuk perkalian dasar berwarna hijau–kuning–merah).
* **Backup & Portabilitas (Export / Import JSON):** Pengguna dapat mengekspor seluruh histori & profil kelemahan ke file `.json` dan mengimpornya kembali kapan saja agar data lokal aman saat ganti perangkat atau membersihkan browser.

---

## 5. Kebutuhan Non-Fungsional (NFR)
* **Zero Network Latency:** Seluruh logika generator, timer, dan penyimpanan berjalan 100% di browser (*client-side*) sehingga akurat dan dapat dipakai secara offline.
* **Responsivitas & Ergonomi:** Tata letak numpad kalkulator nyaman dijangkau ibu jari pada layar HP (*portrait*), serta mendukung *keyboard-only workflow* pada desktop.
* **Penyimpanan Lokal:** Menggunakan `IndexedDB` agar mampu menampung ribuan log pengerjaan per soal secara cepat tanpa terbentur batas kapasitas `localStorage`.

---

## 6. Model Data Inti (Ringkas)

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
  attempts: QuestionAttempt[];
}
```

---

## 7. Batasan MVP (Out of Scope v1.0)
* Sistem akun/login dan sinkronisasi cloud otomatis (direncanakan untuk v2).
* Mode *multiplayer* / *leaderboard* online.
* Soal cerita, pecahan/desimal kompleks, atau aljabar simbolik.

---

## 8. Roadmap Pengembangan
1. **v0.1 — Core Engine & Test Arena:** Setup React + TypeScript + Vite + Tailwind, generator soal (+ aturan edge cases), countdown 3-2-1, arena tes numpad + keyboard, dan mode pause.
2. **v0.2 — Diagnostic Engine & Results:** Pencatatan *thinking/typing time*, median + outlier cap, halaman hasil akhir, tabel review salah, dan deteksi Personal Best.
3. **v0.3 — History, Charts & Heatmap:** Penyimpanan `IndexedDB`, grafik tren per konfigurasi, heatmap kelemahan, dan fitur Export/Import JSON.
4. **v1.0 — Targeted Weakness Drill & Polish:** Generator sesi *"Perkuat Bagian Ini"* (70/30), indikator progres sebelum-sesudah, optimasi mobile/PWA, dan deploy.
