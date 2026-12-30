# TICK-939 — Record Evaluasi Jujur dan Token per Step

**Status:** ✅ Selesai — implementasi di commit `e2c80f7` (2026-12-12); verifikasi terakhir 2026-12-18: `cargo test --lib` 396 lulus, `pytest python-engine/tests -q` 254 lulus.  
**Prioritas:** High  
**Domain:** Rust Pipeline Evaluation / Memory  
**Tanggal dibuat:** 2026-11-25  
**Dependency:** TICK-933, TICK-937 (data pemeriksaan parameter). Selaras `DEC-049` (klasifikasi-only), `DEC-050`, dan `DEC-051` (gerbang kualitas *majority-class baseline* & agregasi retrieval).

> **Penyelarasan `DEC-049` / `DEC-051` (2026-12-11):** Aplikasi kini fokus klasifikasi-only (regresi/`rmse` dicabut oleh `TICK-949`). Ditambahkan gerbang kualitas berbasis *majority-class baseline* (`baseline_score`) agar pipeline yang sukses dieksekusi namun hasilnya buruk tidak diberi status `'verified'`, tidak masuk `procedural_memory`, dan ranking template memakai agregat lintas evaluasi `'verified'` + mekanisme *demotion* (`superseded`).

## Tujuan

Menulis hasil evaluasi nyata ke `experience_evaluations` dan menghentikan skor sintetis. Tanpa ini, H1/H2 dan retrieval memakai angka palsu.

## Ruang Lingkup

- Fungsi `record_experience_evaluation(...)` append-only.
- Penulisan setelah evaluasi sukses (klasifikasi-only sesuai `DEC-049`/`DEC-050`):
  - metrik klasifikasi memakai `f1_weighted` (label metrik disimpan sesuai metrik nyata, bukan selalu `accuracy` — tutup `BUG-046`);
  - hitung/terima **`baseline_score`** (*majority-class baseline* `f1_weighted` pada data uji yang sama, 0 token AI) dan simpan secara aditif (`baseline_score REAL`) pada `experience_evaluations`.
  - **Gerbang kualitas (*Quality Gate*, `DEC-051`):**
    - Jika `test_score` valid **dan** `test_score > baseline_score`: tulis status `'verified'`.
    - Jika eksekusi selesai namun `test_score <= baseline_score` (hasil model tidak lebih baik dari tebakan kelas mayoritas): tetap tulis record secara jujur dengan status **`'low_quality'`** (bukan `'verified'`), sehingga tidak pernah dipakai ulang oleh `retrieve_step_template`.
- Nilai yang tidak terukur disimpan `NULL`; tidak ada pengganti `0` atau `0.01`.
- Token per step diambil dari respons provider dan disimpan pada `pipeline_steps`.
- Pemeriksaan parameter dari TICK-937: catat jumlah panggilan, token masuk/keluar, durasi pemeriksaan, dan jumlah kandidat yang lolos. Pisahkan dari generasi skrip dan penjelasan. Catat biaya panggilan yang benar-benar terjadi, termasuk pemeriksaan tanpa kandidat; token tidak diketahui tetap `NULL`.
- Record benchmark mengisi `arm`; sesi interaktif memakai `origin = interactive` dan `arm = NULL`.
- Hentikan penulisan `score_improvement = 0.01` di `execution.rs`, `decisions.rs`, dan `export.rs` (tutup `BUG-047`).
- `procedural_memory` hanya ditulis jika ada skor nyata yang **lolos gerbang kualitas (`test_score > baseline_score`)**; tidak ada skor pengganti dan tidak menyimpan skrip dari pipeline berkualitas buruk.
- **Perbaikan ranking & *demotion* template (`src-tauri/src/db/memory/templates.rs`, `DEC-051`):**
  - Ubah query `FIND_STEP_TEMPLATE` agar meranking kandidat berdasarkan **agregat lintas evaluasi `'verified'`** (`AVG(e.test_score)` — bukan `MAX` satu baris kebetulan) dan tetap menolak evaluasi berstatus `'low_quality'` / tanpa evaluasi `'verified'`.
  - Sediakan mekanisme *auto-demotion / circuit breaker* (memanggil `supersede_template`) ketika sebuah template aktif berulang kali menghasilkan evaluasi `'low_quality'` atau kegagalan beruntun (ambang batas eksplisit terdokumentasi di konstanta bernama), sehingga sesi berikutnya otomatis fallback ke AI (`no_match`).
- Perbaiki BUG-046 dan BUG-047 pada jalur yang disentuh.

## Di Luar Ruang Lingkup

- Harness benchmark (TICK-940).
- Statistik uji hipotesis.
- Perubahan skema di luar kebutuhan pencatatan pemeriksaan parameter (skema dasar: TICK-933).
- Perbaikan UI laporan.

## Acceptance Criteria

1. Sesi klasifikasi menyimpan label metrik nyata (`f1_weighted`) dan `baseline_score`, bukan selalu `accuracy`.
2. Tidak ada record baru dengan `test_score = 0.01` sintetis.
3. Evaluasi tanpa hasil valid atau dengan `test_score <= baseline_score` tidak pernah menulis status `'verified'` (hasil buruk dicatat `'low_quality'`) dan tidak ditulis ke `procedural_memory`.
4. `FIND_STEP_TEMPLATE` meranking template berdasarkan agregat (`AVG`) lintas evaluasi `'verified'` (satu skor kebetulan tinggi tidak menutupi skor buruk lain) dan tidak memilih template yang hanya punya record `'low_quality'`.
5. Template aktif yang melewati ambang kegagalan/`low_quality` beruntun otomatis di-`superseded` sehingga fallback kembali ke AI.
6. Token `0` hanya muncul jika tidak ada panggilan LLM; selebihnya angka nyata atau `NULL`.
7. Record `experience_evaluations` tetap append-only (tidak pernah di-UPDATE atau dihapus).
8. Tes regresi mencakup klasifikasi lolos *quality gate*, klasifikasi `low_quality` (`test_score <= baseline_score`), evaluasi gagal, agregasi ranking, dan *demotion*.
9. Catatan pemeriksaan parameter bisa dibedakan dari generasi dan penjelasan, termasuk ketika ada panggilan tanpa kandidat atau pemakaian token tidak dilaporkan.

## Catatan Teknis

- Titik implementasi: `workspace/evaluation_service.rs` (pencatatan saat finalisasi), `db/memory/evaluations.rs` (tabel `experience_evaluations`), `workspace/quality_gate.rs` (quality gate & baseline), `db/memory/templates.rs` (ranking + demotion), `db/pipeline_steps/provenance.rs` (biaya pemeriksaan parameter).
- `episodic_memory` tetap menyimpan ringkasan UX; bukan sumber analisis.
- Konteks: DEC-042, DEC-048.

## Catatan Implementasi

Selesai di commit `e2c80f7` (25 file, +2214/−443): `db/memory/evaluations.rs`, `workspace/evaluation_service.rs`, `workspace/quality_gate.rs`, `db/memory/templates.rs` (agregasi evaluasi `verified` + demotion), dan `db/pipeline_steps/provenance.rs`. Regresi utama ada di `db/memory/evaluations/tests.rs`, `workspace/evaluation_service/tests.rs`, dan `db/memory/templates/tests/retrieval.rs`. Verifikasi terakhir 2026-12-18: `cargo test --lib` 396 lulus; `pytest python-engine/tests -q` 254 lulus.
