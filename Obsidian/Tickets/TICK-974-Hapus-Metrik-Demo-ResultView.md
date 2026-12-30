# TICK-974 — Hapus Fallback Metrik Demo di `ResultView`

**Status:** Planned
**Prioritas:** Medium
**Domain:** Frontend / Training Result
**Tanggal dibuat:** 2026-12-27
**Dependency:** Tidak ada (boleh paralel dengan TICK-972/973/975).

## Tujuan

Menghilangkan metrik sintetis/demo yang bisa tampil saat hasil training tidak lengkap, sehingga UI hanya menampilkan angka nyata atau state kosong/error yang jujur.

## Masalah

- `src/features/training/components/ResultView.tsx:24-40` memiliki fallback metrik demo ketika `result` tidak memuat metrik, sehingga angka palsu bisa tampil seolah hasil evaluasi.
- Komponen hanya di-re-export lewat `src/features/training/index.ts:7` dan tidak dipakai di tempat lain (kandidat dead code); perlu diputuskan hapus atau sambungkan ke data nyata.

## Bukti

| File:baris | Bukti |
| --- | --- |
| `src/features/training/components/ResultView.tsx:24-40` | Fallback metrik demo/sintetis. |
| `src/features/training/index.ts:7` | Hanya re-export `ResultView`. |

Status verifikasi: **TERBUKTI**.

## Dampak

- User bisa melihat skor fiktif dan mengira model sudah dievaluasi.
- Melanggar aturan anti-skor sintetis (lihat TICK-948).

## Ruang Lingkup

1. Hapus fallback metrik demo di `ResultView.tsx`; bila metrik tidak ada, tampilkan state kosong/error ("Belum ada hasil evaluasi") tanpa angka.
2. Putuskan komponen: bila tidak dipakai di mana pun, hapus komponen + re-export; bila akan dipakai, sambungkan ke data hasil nyata dari store/command. Default: hapus dead code.
3. Pastikan tidak ada teks/angka demo tersisa di komponen training lain (grep).
4. Tes komponen: tanpa metrik → tidak ada angka demo; dengan metrik nyata → angka nyata tampil.

## Di Luar Ruang Lingkup

- Mendesain ulang halaman hasil training.
- Mengubah command/DB hasil evaluasi.
- Mengubah komponen diagnostik lain.

## Rancangan Solusi & File Diubah

- `src/features/training/components/ResultView.tsx` — hapus fallback demo, tambah state kosong (atau hapus file).
- `src/features/training/index.ts` — hapus re-export bila komponen dihapus.
- Tes: `src/features/training/components/ResultView.test.tsx` (baru) atau tes existing yang relevan.

## Acceptance Criteria (Teruji Otomatis)

1. `ResultView` (bila dipertahankan) tidak menampilkan angka metrik apa pun saat `result` tanpa metrik.
2. Tidak ada konstanta/objek metrik demo di `src/features/training/` (tes grep/unit).
3. Bila dihapus, tidak ada import rusak (`npx tsc --noEmit` bersih).
4. Metrik nyata yang diberikan tetap dirender benar.
5. `npx tsc --noEmit` dan `npm test -- --run` lulus.

## Test yang Harus Ditambahkan

- Vitest: render `ResultView` tanpa metrik → tidak ada angka demo; render dengan metrik → nilai sesuai.
- Tes/grep: tidak ada string/angka demo di komponen training.

## Risiko, Pengaruh Data Lama, Rollback

- **Risiko:** bila ada consumer tak terdeteksi, penghapusan bisa mematahkan build; dicek dengan `tsc` + grep import.
- **Data lama:** tidak ada perubahan data/DB.
- **Rollback:** revert file komponen/index.

## Ketergantungan & Ukuran

- Dependency: tidak ada.
- Ukuran: **S** (hapus fallback/dead code + tes).
