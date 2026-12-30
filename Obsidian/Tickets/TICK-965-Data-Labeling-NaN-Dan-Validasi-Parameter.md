# TICK-965 — Kontrak `data_labeling` Umum: NaN, Validasi Parameter, Label Lemah Teks, dan Pengecualian Fitur Sumber Label/`prediction_*`

**Status:** 🟡 Implementasi selesai (verifikasi otomatis lulus; commit menunggu review pengguna)
**Prioritas:** High
**Domain:** Preprocessing / Data Labeling / Feature Exclusion / Parameter Review
**Tanggal dibuat:** 2026-12-27
**Dependency:** [[TICK-964-Target-Encoding-Train-Only]]. Terkait [[TICK-967-Quality-Gate-Baseline-Dummy]] dan [[TICK-970-Enforcement-Leakage-Kandidat]].

## Tujuan

Membuat `data_labeling` deterministik dan aman untuk data umum (teks maupun tabular): baris sumber kosong/tanpa kecocokan dilaporkan dan tidak dilabeli diam-diam, threshold/operator divalidasi, label dari kata kunci/lexicon ditandai **label lemah** dan bisa dievaluasi dengan sampel berlabel manusia, parameter masuk kontrak review, serta kolom sumber label numerik/kategori dan `prediction_*` selalu dikeluarkan dari fitur tanpa membuang kolom teks sumber label.

## Jalur Aktif UI (Acuan Wajib)

Step labeling dijalankan lewat `src/features/pipeline/pipeline.service.ts:177` → `cmd_run_step` (`src-tauri/src/commands/pipeline/execution.rs:1447`) → `run_step_core` → `execute_step_script` (`execution.rs:1303`, sesi `:871`) → `python-engine/routers/session.py:40-51` → `python-engine/core/session_manager.py:68-100` → `python-engine/core/jupyter_kernel_adapter.py:390-556` (kernel Jupyter) → metrik/stdout (`execution.rs:905-921`) → finalisasi (`execution.rs:1088`).

`trainer.py`, `trainer_cv.py`, `trainer_diagnostics.py` **dilewati** oleh jalur UI ini; tes labeling dan pengecualian fitur wajib lewat jalur kernel `cmd_run_step` tersebut.

## Masalah

- `ai-reference/preprocessing/data-labeling-guide.md:37-48,54-60` hanya meminta cek target kosong/1 kelas setelah labeling; tidak ada penanganan NaN kolom sumber sebelum label dibuat. Baris sumber NaN bisa jatuh ke kelas default/fallback.
- Pola keyword/regex/lexicon dan value mapping memakai fallback diam-diam (`fillna("netral")`, `df[target] = "netral"`); teks kosong atau tanpa kecocokan langsung mendapat kelas tanpa dilaporkan.
- Label lemah hanya disebut sebagai catatan prosa; tidak ada penanda terstruktur di hasil dan tidak ada jalur evaluasi terhadap sampel berlabel manusia.
- Aturan pembuangan kolom sumber masih longgar: kolom kategori hanya dibuang "bila hanya menjadi identitas label", dan `prediction_*` hanya contoh di guide evaluasi; belum ada invariant keras bahwa sumber numerik/kategori yang menentukan label dan semua `prediction_*` dikeluarkan dari fitur di seluruh step.
- `ai-reference/prompts/pipeline/run-step.system.md:81-86` tidak mewajibkan pelaporan baris dibuang/tanpa kecocokan, validasi operator/threshold, maupun pengecualian fitur sumber label/`prediction_*`.
- `src-tauri/src/commands/pipeline/execution/parameter_review.rs:19-53` tidak punya kontrak parameter `data_labeling` (`source_column`, `threshold`, `operator`, label, fallback).
- Pemeriksaan kebocoran belum mengecualikan token hasil vektorisasi teks, sehingga kata fitur (`tfidf_*`/`count_*`) berisiko dianggap kandidat leakage dan memblokir pipeline teks.

## Bukti

| File:baris | Bukti |
| --- | --- |
| `ai-reference/preprocessing/data-labeling-guide.md:37-48,54-60` | Hanya cek target pasca-label; tanpa NaN sumber; fallback `fillna("netral")` dan kelas default. |
| `ai-reference/preprocessing/data-labeling-guide.md:66-76` | Keyword/regex mulai dari kelas default `netral`; baris tanpa kecocokan tidak dilaporkan. |
| `ai-reference/preprocessing/data-labeling-guide.md:125-138` | Lexicon memetakan teks kosong/tanpa polaritas ke `netral`; hanya distribusi kelas yang dicetak. |
| `ai-reference/preprocessing/data-labeling-guide.md:28-29,140-145` | Weak label hanya catatan prosa; kolom kategori dibuang bersyarat, `prediction_*` tidak diwajibkan. |
| `ai-reference/preprocessing/evaluation-guide.md:66` | `prediction_*` hanya contoh pada filter fitur evaluasi, bukan invariant global. |
| `ai-reference/prompts/pipeline/run-step.system.md:81-86` | Aturan `data_labeling` tanpa NaN sumber/operator/batas threshold/penolakan fallback implisit. |
| `src-tauri/src/commands/pipeline/execution/parameter_review.rs:19-53` | Kontrak parameter step tidak memuat `data_labeling`. |
| `src-tauri/src/models/pipeline.rs:132-157` | `LabelTransform` punya `threshold`/`operator`, tanpa validasi NaN sumber/kelas. |
| `src-tauri/src/commands/pipeline/execution.rs:1303` | Step aktif dieksekusi di kernel; invariant fitur harus ditegakkan di jalur ini. |

Status verifikasi: **TERBUKTI**.

## Dampak

- Dataset dengan skor kosong (mis. `Perceived_Stress_Score` 46 null dari 4500 baris) menghasilkan label fallback salah dan distribusi kelas tidak transparan.
- Teks kosong atau tanpa kata kunci/lexicon mendapat kelas `netral` diam-diam; kualitas label lemah tidak bisa diukur terhadap anotasi manusia.
- Operator `>` vs `>=` di dekat threshold mengubah jumlah kelas material tanpa review.
- Sumber label numerik/kategori atau `prediction_*` bisa masuk fitur dan memberi skor semu; sebaliknya kolom teks sumber label tidak boleh ikut terbuang karena dibutuhkan `text_vectorization`.
- Pemeriksaan leakage yang memblokir token teks dapat menghentikan pipeline sentimen yang sah.

## Ruang Lingkup

1. **Kontrak `data_labeling` umum (numerik, kategori, teks):**
   - Tangani NaN kolom sumber numerik sebelum label: default `drop` baris sumber NaN dan catat jumlahnya; jangan jatuh ke label default.
   - Dukung `operator` `>=`, `>`, `<=`, `<` secara eksplisit; threshold/operator berasal dari `LabelTransform` yang disetujui user. Tolak operator asing/threshold non-numerik.
   - Untuk value mapping, keyword/regex, dan lexicon: hitung serta laporkan `empty_text_count` dan `unmatched_count` (plus contoh indeks/baris) di output/diagnostik. Default baris teks kosong/tanpa kecocokan **tidak diberi kelas** (dibuang dari data berlabel); fallback kelas hanya boleh dipakai bila user menyetujui parameter fallback eksplisit dan tetap dicatat jumlahnya.
   - Cetak jumlah baris dibuang dan distribusi kelas akhir; tolak label jika < 2 kelas atau semua baris terbuang.
   - Data yang sudah berlabel (`target_column` ada, lengkap, >= 2 kelas): mode default **pertahankan label** tanpa relabel dan tanpa menandai label lemah; relabel hanya bila ObjectiveSpec/user meminta eksplisit.
2. **Label lemah (weak label):**
   - Semua label dari kata kunci/regex/lexicon (dan rule deterministik yang diminta) ditandai terstruktur di hasil/diagnostik: `label_weak: true`, `label_source` (`keyword`/`lexicon`/`rule`), `rule_id`/ringkasan aturan.
   - Sediakan jalur evaluasi opsional terhadap sampel berlabel manusia: bila sampel/kolom label manusia tersedia, laporkan accuracy, macro F1, precision/recall/F1 per kelas, confusion matrix, dan contoh ketidakcocokan label lemah vs manusia. Tanpa sampel manusia, pipeline tetap jalan dan hanya melaporkan status label lemah.
3. **Pengecualian fitur invariant (dipindah dari TICK-970):**
   - **Selalu dikeluarkan dari fitur** tanpa konfirmasi: (a) kolom sumber label numerik atau kategori yang langsung menentukan label (mis. `Perceived_Stress_Score` untuk threshold, `rating`, atau kolom identitas mapping), dan (b) semua kolom `prediction_*` serta `prediction_proba_*`.
   - **Kolom teks sumber label tetap menjadi fitur** untuk `text_vectorization`; jangan membuang kolom teks bebas yang dipakai keyword/lexicon.
   - Invariant berlaku di semua tahap pemilihan fitur, encoding, scaling, training, dan evaluasi jalur aktif, bukan hanya di guide.
   - Pemeriksaan kebocoran **tidak memblokir/menghapus kata hasil vektorisasi teks** (`tfidf_*`, `count_*`, token vectorizer lain); token teks dikecualikan dari pemeriksaan kandidat leakage yang memblokir.
4. `parameter_review.rs` + `models/step_parameters.rs`: tambahkan kontrak parameter `data_labeling` (`source_column`, `threshold`, `operator`, `label_true`, `label_false`, `classes`, `source_kind`, `fallback_label`, `weak_label`) dengan validasi operator/threshold/fallback; integrasikan ke jalur review parameter.
5. Skrip `data_labeling` menerima parameter dari ObjectiveSpec, bukan angka hardcoded baru dari AI.
6. Kasus uji wajib memakai `Social_media_impact_on_life.csv` (4500 baris, 46 `Perceived_Stress_Score` kosong):
   - `>= 27`: 228 high, 4226 normal, 46 dibuang.
   - `> 27`: 181 high, 4273 normal, 46 dibuang.
   - Kandidat fitur bocor (`Mental_Health_Index`, `Overall_Impact`) dilaporkan sebagai kandidat (alur konfirmasi di TICK-970).
7. Kasus uji umum tambahan (end-to-end jalur aktif):
   - Sentimen biner dari kolom teks + keyword/lexicon.
   - Sentimen 3 kelas dari kolom teks + keyword/lexicon.
   - Data tabular tanpa kolom teks.
   - Data yang sudah berlabel.

## Di Luar Ruang Lingkup

- Mode LLM batch-labeling.
- UI editor label baris-per-baris.
- Alur konfirmasi kandidat leakage berbasis korelasi (TICK-970).
- Quality gate/baseline (TICK-967).
- Perubahan model/algoritma training.

## Rancangan Solusi & File Diubah

- `ai-reference/preprocessing/data-labeling-guide.md` — aturan NaN sumber, operator, pelaporan kosong/tanpa kecocokan, label lemah terstruktur + evaluasi sampel manusia, invariant sumber label teks vs numerik/kategori, `prediction_*`.
- `ai-reference/prompts/pipeline/run-step.system.md` — aturan sama untuk step `data_labeling` dan pengecualian fitur di semua step.
- `ai-reference/preprocessing/evaluation-guide.md` — `prediction_*` sebagai invariant, token teks tidak diblokir leakage.
- `src-tauri/src/commands/pipeline/execution/parameter_review.rs` — kontrak parameter `data_labeling`.
- `src-tauri/src/models/step_parameters.rs` — validasi operator/threshold/fallback/source_kind.
- `src-tauri/src/models/pipeline.rs` — validasi operator `LabelTransform` bila perlu.
- Helper/template jalur kernel (`python-engine/core/`, `src-tauri/src/commands/pipeline/execution/generation.rs`) — pengecualian fitur terpusat (sumber numerik/kategori + `prediction_*`), pengecualian token teks dari blokir leakage, metadata label lemah.
- Tes: `python-engine/tests/test_data_labeling.py`, tes Rust `parameter_review`/`step_parameters`, tes E2E jalur `cmd_run_step`.

## Acceptance Criteria (Teruji Otomatis)

1. **Tes end-to-end jalur aktif (`cmd_run_step` → kernel):** skrip `data_labeling` dengan `>= 27` pada dataset uji menghasilkan tepat **228 high, 4226 normal, 46 dibuang**.
2. **Tes end-to-end jalur aktif:** operator `> 27` menghasilkan tepat **181 high, 4273 normal, 46 dibuang**.
3. Tidak ada baris dengan sumber NaN yang mendapat label high/normal (46 dibuang).
4. Operator tidak valid ditolak; threshold non-numerik ditolak.
5. Parameter `data_labeling` muncul dalam kontrak review dan tidak bisa diubah AI tanpa persetujuan/validasi.
6. Laporan kandidat fitur bocor (`Mental_Health_Index`, `Overall_Impact`) muncul di output/diagnostik.
7. **Invariant fitur:** sumber label numerik/kategori dan semua `prediction_*`/`prediction_proba_*` tidak pernah ada di daftar fitur training/encoding/scaling/evaluasi; kolom teks sumber label tetap ada dan dipakai `text_vectorization`.
8. **Label lemah:** label keyword/lexicon ditandai `label_weak: true` + `label_source`; evaluasi dengan sampel berlabel manusia menghasilkan accuracy, macro F1, metrik per kelas, dan confusion matrix.
9. **Teks kosong/tanpa kecocokan:** dilaporkan jumlah + contoh; tidak diberi kelas secara diam-diam (tanpa fallback eksplisit user).
10. **Leakage tidak memblokir teks:** token hasil vektorisasi (`tfidf_*`/`count_*`) tidak memicu blokir/penghapusan otomatis; pipeline teks sentimen tetap selesai.
11. **Empat E2E umum:** sentimen biner, sentimen 3 kelas, data tanpa kolom teks, dan data sudah berlabel semuanya lulus kontrak (label lemah/empty/no-match hanya aktif saat relevan; data berlabel dipertahankan).
12. `pytest python-engine/tests -q` dan `cargo test --lib` lulus.

## Test yang Harus Ditambahkan

- `python-engine/tests/test_data_labeling.py`: kedua operator; assert counts, 46 dropped, tidak ada label pada NaN sumber; teks kosong/tanpa kecocokan dilaporkan dan tidak dilabeli default; fallback eksplisit tercatat.
- Tes label lemah: metadata `label_weak`/`label_source`; evaluasi sampel manusia (accuracy, macro F1, per kelas, confusion matrix).
- Tes E2E jalur `cmd_run_step` untuk **sentimen biner** (kolom teks dipertahankan, token `tfidf_*` tidak diblokir, label lemah ditandai, empty/no-match dilaporkan).
- Tes E2E jalur `cmd_run_step` untuk **sentimen 3 kelas** (tiga kelas terbentuk, metrik per kelas terhadap sampel manusia terbaca).
- Tes E2E jalur `cmd_run_step` untuk **data tanpa kolom teks** (threshold numerik, sumber numerik dibuang, tidak ada pemeriksaan teks yang salah aktif).
- Tes E2E jalur `cmd_run_step` untuk **data sudah berlabel** (label dipertahankan, tidak ditandai lemah tanpa relabel, distribusi divalidasi, `prediction_*` tetap dikeluarkan dari fitur).
- Tes E2E jalur `cmd_run_step`/kernel: labeling → split → training/evaluasi kecil; assert distribusi label dan metrik terbaca dari stdout menuju finalisasi.
- Tes Rust: `parameter_review` menerima/menolak operator, threshold, fallback, `source_kind` `data_labeling`; `validate_label_transform` menolak operator asing.
- Tes invariant fitur: sumber label numerik/kategori dan `prediction_*` selalu hilang; sumber label teks tetap ada.
- Tes laporan kandidat leakage: `Mental_Health_Index` dan `Overall_Impact` terdeteksi sebagai kandidat.

## Risiko, Pengaruh Data Lama, Rollback

- **Risiko:** drop NaN/tanpa kecocokan menurunkan jumlah baris pelatihan; harus dilaporkan jelas. Operator `>` vs `>=` dari ObjectiveSpec dihormati. Perubahan fallback implisit dapat menolak data yang dulu mendapat kelas `netral`; user perlu fallback eksplisit.
- **Data lama:** proyek lama dengan script labeling tersimpan tetap bisa dibuka; label lemah lama tidak otomatis ditandai ulang; regenerasi memakai kontrak baru. Tidak ada migrasi DB.
- **Rollback:** revert guide/prompt/validasi parameter/invariant fitur; skrip dan label tersimpan tidak diubah.

## Ketergantungan & Ukuran

- Dependency: TICK-964 (kontrak preprocessing train-only).
- Ukuran: **M** (guide/prompt + validasi Rust + invariant fitur + tes E2E umum).
