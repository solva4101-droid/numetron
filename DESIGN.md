# Rancangan Desain Aplikasi — **Numetron**

> **Tagline:** *Alat Ukur Kecepatan, Akurasi, & Diagnostik Berhitung Dasar*

---

## 1. Ringkasan Konsep & Nilai Utama
**Numetron** adalah aplikasi web untuk mengukur kecepatan dan akurasi berhitung dasar (penjumlahan, perkalian, perpangkatan, serta opsi pengurangan/pembagian) dengan pendekatan **diagnostik**:
1. **Input ala Kalkulator:** Numpad di layar (`0–9`, `⌫`, `C`, `OK/Enter`, dan opsional `-`) yang juga mendukung penuh keyboard fisik. Jawaban tidak di-*auto-submit* sehingga user bisa mengoreksi sebelum menekan `OK`/`Enter`.
2. **Pengukuran Waktu Presisi per Soal:** Menggunakan `performance.now()` untuk memisahkan *thinking time* (waktu sampai digit pertama ditekan) dan *typing time* (total waktu hingga submit), dilengkapi *median* & *outlier capping*.
3. **Deteksi Kelemahan Berbasis Pola:** Mengidentifikasi kombinasi angka atau operasi di mana user paling lambat atau sering salah, lalu menawarkan sesi **"Perkuat Bagian Ini"** secara otomatis.
4. **Historis Terpisah per Konfigurasi:** Grafik perkembangan kecepatan & akurasi dipisahkan berdasarkan konfigurasi sesi (misalnya *Perkalian 1–10* terpisah dari *Penjumlahan 3 Digit*) agar perbandingan tetap *apple-to-apple*.

---

## 2. Alur Pengguna (User Flow)

```mermaid
flowchart LR
    A["Halaman Utama (Preset & Custom)"] --> B["Countdown 3-2-1"]
    B --> C["Arena Tes (1 Soal + Numpad + Pause)"]
    C -->|"Tekan OK / Enter"| D{"Masih ada soal?"}
    D -->|"Ya"| C
    D -->|"Tidak"| E["Ringkasan Hasil, PB & Review"]
    E -->|"Klik Perkuat Bagian Ini"| B
    E -->|"Lihat Progres"| F["Dashboard Historis & Heatmap"]
    F -->|"Latih Pola Lemah"| B
```

---

## 3. Arsitektur Teknis & Tech Stack
* **Framework:** React + TypeScript + Vite (ringan, instan, *zero network latency* saat tes).
* **Styling:** Tailwind CSS (mudah membuat UI kalkulator responsif untuk HP & desktop).
* **Visualisasi Grafik:** Chart.js (`react-chartjs-2`) untuk grafik tren + komponen Grid CSS kustom untuk Heatmap `1–10 × 1–10`.
* **Penyimpanan Lokal (MVP):** `IndexedDB` (via `dexie` atau `idb`) + fitur Export/Import JSON.
* **Testing:** Vitest untuk menguji mesin generator soal dan logika deteksi kelemahan.

---

## 4. Struktur Folder Proyek

```text
numetron/
├── public/
├── src/
│   ├── engine/
│   │   ├── questionGenerator.ts   # Generator soal random & multi-operasi + tagging
│   │   ├── weaknessAnalyzer.ts    # Analisis median/outlier, thinking time, & drill 70/30
│   │   └── statsCalculator.ts     # Agregasi metrik sesi, PB, & tren historis
│   ├── storage/
│   │   └── db.ts                  # Wrapper IndexedDB + Export/Import JSON
│   ├── components/
│   │   ├── Numpad.tsx             # Numpad kalkulator (0-9, ⌫, C, OK, -) + keyboard listener
│   │   ├── CountdownOverlay.tsx   # Countdown 3-2-1 & layar Pause anti-cheat
│   │   ├── TrendChart.tsx         # Grafik naik/turun per konfigurasi sesi
│   │   └── WeaknessHeatmap.tsx    # Matriks heatmap kelemahan
│   ├── pages/
│   │   ├── SetupPage.tsx          # Preset & kustomisasi tes
│   │   ├── TestArenaPage.tsx      # Layar pengerjaan 1 soal + timer
│   │   ├── ResultPage.tsx         # Statistik akhir, PB, review salah, & progres kelemahan
│   │   └── HistoryPage.tsx        # Grafik historis, peta kelemahan global, & backup
│   ├── types/
│   │   └── index.ts               # Tipe data TS (SessionConfig, Attempt, SessionRecord)
│   ├── App.tsx
│   └── main.tsx
├── tests/
│   ├── questionGenerator.test.ts
│   └── weaknessAnalyzer.test.ts
├── PRD.md
├── DESIGN.md
├── package.json
├── tsconfig.json
├── vite.config.ts
└── README.md
```

---

## 5. Rencana Setup Repositori GitHub
* **Nama Repo:** `numetron`
* **Visibilitas:** `Private` atau `Public` sesuai pilihan pemilik proyek.
* **Strategi Branch:**
  * `main` — versi stabil / siap deploy.
  * `dev` — integrasi fitur sebelum masuk ke `main`.
* **Tahapan Milestone:**
  1. `v0.1 — Core Engine & Test Arena`
  2. `v0.2 — Diagnostic Engine & Results`
  3. `v0.3 — History, Charts & Heatmap`
  4. `v1.0 — Targeted Weakness Drill & Polish`
