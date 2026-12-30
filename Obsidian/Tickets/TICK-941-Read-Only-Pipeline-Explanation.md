# TICK-941 — Lapisan Penjelasan Pipeline Read-Only

**Status:** 📋 Planned — belum ada kode  
**Prioritas:** Medium  
**Domain:** Rust AI / Pipeline UI  
**Tanggal dibuat:** 2026-11-25  
**Dependency:** TICK-937, TICK-939

## Tujuan

Menjelaskan pipeline dalam bahasa manusia tanpa membiarkan AI mengubah kode, dengan biaya token terukur dan kegagalan yang tidak memblokir eksekusi.

## Ruang Lingkup

- Penjelasan dibuat sekali saat pipeline/spec pertama kali ditampilkan dalam sesi.
- Ditampilkan dalam bagian yang bisa dilipat; dapat dimatikan lewat setelan, default aktif.
- Read-only: tidak ada tombol terapkan dan tidak menulis ke tabel yang memengaruhi eksekusi.
- Cache key `sha256(spec_fp + model_id + prompt_version + locale)`.
- Cache dihapus saat proyek dihapus; tidak dipakai retrieval dan bukan record evaluasi.
- Token dicatat terpisah: `token_explain_input`, `token_explain_output`, `explain_calls`.
- Gagal menghasilkan penjelasan tidak menggagalkan step; UI menampilkan `explain_status = failed` dan fallback deterministik 0 token.
- Prompt penjelasan hanya boleh memuat nama kolom dan statistik agregat, tidak baris data mentah.

## Di Luar Ruang Lingkup

- Mengubah kode atau parameter step.
- Menjadikan penjelasan sebagai bukti kualitas.
- Terjemahan multi-bahasa selain locale yang sudah ada.
- Harness benchmark (TICK-940) yang memanggil fungsi ini.

## Acceptance Criteria

1. Penjelasan tidak pernah mengubah `generated_script` atau `step_parameters`.
2. Cache hit tidak menambah token.
3. Kegagalan AI menghasilkan fallback deterministik dan status `failed`.
4. Token penjelasan terpisah dari token generasi kode.
5. Menghapus proyek menghapus cache penjelasan.
6. Tidak ada panggilan penjelasan pada jalur template murni sampai pipeline ditampilkan.

## Catatan Teknis

- Token penjelasan dihitung dalam H1 sesuai DEC-046.
- Jangan menyimpan penjelasan di `experience_evaluations`; kolom token boleh.
- Konteks: DEC-046, DEC-048.
