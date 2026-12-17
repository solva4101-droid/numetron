# Register Perubahan Numetron

Catatan kronologis audit/perbaikan. Tambah baris baru; jangan tulis ulang riwayat.

| Tanggal | ID | Komponen | Masalah | Perbaikan | Bukti uji | Status |
|---|---|---|---|---|---|---|
| 2026-12-17 | NMT-SEC-001 | `AppUpdatePlugin.java` | URL update/download bisa non-HTTPS; tidak ada batas ukuran APK saat unduhan. | Validasi HTTPS pada redirect/fetch/download; tambah `MAX_APK_BYTES` 30 MB; tolak stream melebihi batas. | `npm test` lulus (11 file, 179 test); `npm run build` lulus; `npx cap sync android` sukses. | SUDAH_DIPERBAIKI |
| 2026-12-17 | NMT-UX-001 | Result page + engine drill | FR-5 v1.0 belum ada indikator progres sebelum vs sesudah sesi drill. | Tambah `drillProgress.ts`, `DrillProgressCard.tsx`, integrasi `ResultPage.tsx`; tampilkan delta median thinking time & akurasi pola fokus. | Tambah `tests/drillProgress.test.ts` (14 test); total 11 file/179 test lulus; build lulus. | SUDAH_DIPERBAIKI |
| 2026-12-17 | NMT-BUILD-001 | Android resources | Ikon/splash masih template Capacitor; `colors.xml` punya komentar XML invalid (`--`). | Ganti ke drawable vektor Numetron + adaptive icon monochrome; hapus PNG template; perbaiki komentar XML. | Parse XML resource valid (15 file); `npx cap sync android` sukses; build lulus. | SUDAH_DIPERBAIKI |
| 2026-12-17 | NMT-REL-001 | Release/CI/device | Belum ada build APK end-to-end & smoke test device nyata. | Belum diperbaiki (butuh SDK/JDK21/keystore/CI/device). | Belum ada. | BELUM_DIPERBAIKI |
