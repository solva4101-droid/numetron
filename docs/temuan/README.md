# Temuan & Audit Numetron

Workflow ringan ini diadaptasi dari prosedur audit/bug-hunting Alfred (folder referensi: `../alfred/rule/05_Prosedur_Perbaikan` dan `../alfred/rule/06_Laporan_Dan_Audit`) agar sesuai untuk proyek Numetron (offline-first, tanpa backend).

## Aturan pakai
- Temuan baru dicatat di `database_temuan.json` dengan ID unik (`NMT-<KATEGORI>-<NNN>`).
- Status: `BELUM_DIPERBAIKI`, `SEDANG_DIKERJAKAN`, `SUDAH_DIPERBAIKI`, `DITOLAK`.
- Jangan hapus temuan; ubah status.
- Setiap perubahan status/perbaikan ditambah baris baru di `register_perubahan.md` (jangan tulis ulang riwayat).
- Perbaikan wajib punya bukti uji (perintah + hasil).

## Kategori
`SEC`, `BUG`, `UX`, `DATA`, `BUILD`, `REL`, `PERF`.

## Gate sebelum rilis
1. `npm test` lulus.
2. `npm run build` lulus.
3. `npx cap sync android` sukses.
4. Tidak ada temuan `SEC` severity Kritis/Tinggi yang terbuka.
5. APK release dibangun dari CI dengan keystore konsisten (`versionCode` naik).
6. Manifest `latest.json` berisi SHA-256 yang cocok dengan `latest.apk`.
7. Smoke test device: instal, latihan, pause/background/back, export/import JSON, cek update, pasang update, data IndexedDB tetap ada.
