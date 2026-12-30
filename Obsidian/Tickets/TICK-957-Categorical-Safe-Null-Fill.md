# TICK-957 — `fillna("")` Aman untuk Kolom `category` di Jalur Trainer

**Status:** ✅ Selesai — 2026-12-13 (commit `d1897d7`); lolos `/code-review-and-quality` + perbaikan OpenCode  
**Prioritas:** Medium  
**Domain:** Python Engine / Trainer / Profiling  
**Tanggal dibuat:** 2026-12-12  
**Dependency:** [[TICK-956-Data-Labeling-Step]] (step pelabelan meng-cast target/kolom ke `category`), [[TICK-950-Runtime-Dataset-Summary]] (profiling kernel). Terkait `BUG-056`.

## Tujuan

Menghilangkan kelas bug yang sama di jalur eksekusi Python: mengisi nilai kosong dengan `""` pada Series/DataFrame yang dtype-nya `category` memicu `TypeError: Cannot setitem on a Categorical with a new category`, sehingga step gagal padahal DataFrame valid.

## Latar Masalah

1. `df[col].fillna("")` / `df.fillna("")` hanya sah bila `""` sudah ada di `categories`. Untuk Categorical tanpa `""` pandas menolak (`TypeError: Cannot setitem on a Categorical with a new category (), set the categories first`), pesan `()` adalah repr dari `""`.
2. Kasus nyata sudah terjadi pada profiling kernel: step `data_labeling` mengakhiri dengan `.astype('category')`, lalu `PROFILE_FAILED: ... KERNEL_METADATA_FAILED: TypeError: Cannot setitem on a Categorical ...` saat sample `head(5)` dibangun. Tiga titik profiling sudah dipatch lokal (`to_string_records()` dengan cast `object` lebih dulu).
3. Pola bug yang sama masih ada di jalur trainer dan belum diperbaiki:
   - `python-engine/core/trainer.py:249-250` — `X_train[col] = X_train[col].fillna("")` untuk `text_cols`.
   - `python-engine/core/trainer_cv.py:85-86` — idem pada CV.
   - `python-engine/core/trainer_export.py:129` — idem pada skrip training yang diekspor.
4. Belum terekspos hari ini karena kolom teks fitur umumnya `object`. Akan meledak bila pengguna/AI meng-cast kolom teks ke `category` (mis. `astype('category')` pada `platform`, atau hasil `data_labeling`/`feature_engineering` yang membuat kolom kategori bertipe pandas `category`).

## Ruang Lingkup

1. **Helper tunggal, bukan tiga patch terpisah.** Tambahkan satu helper null-fill yang categorical-safe dan pakai di ketiga jalur trainer, mis. di `python-engine/core/trainer_utils.py`:
   ```python
   def fill_nulls_with_empty(series: pd.Series) -> pd.Series:
       """Return series with nulls as "", categorical-safe."""
       if isinstance(series.dtype, pd.CategoricalDtype):
           series = series.cat.add_categories([""])
       return series.fillna("")
   ```
   Alternatif yang lebih sederhana (dipilih bila tidak butuh mempertahankan dtype category): `series.astype(object).fillna("")`. Keputusan diambil saat implementasi; yang wajib adalah tidak ada lagi `fillna("")` langsung pada dtype `category`.
2. Terapkan di `trainer.py`, `trainer_cv.py`, dan `trainer_export.py` (skrip ekspor harus memakai bentuk yang sama agar hasil ekspor tidak crash saat dijalankan ulang).
3. Audit sisa pemakaian di jalur lain: `grep -rn 'fillna("")' python-engine` dan pastikan setiap pemakaian menerima dtype `category` atau sudah melalui helper.
4. Regresi: pastikan patch profiling (`to_string_records` di `core/profiling.py`, `routers/profiler.py` `/preview`, ekspresi `get_preview` di `core/jupyter_kernel_adapter.py`) tetap ada, dan tambahkan tes Python yang mengunci perilakunya.

## Di Luar Ruang Lingkup

- Mengubah kontrak `_split_feature_columns` atau daftar kolom teks.
- Memaksa semua kolom teks menjadi `category` atau sebaliknya (tidak ada perubahan semantik dtype).
- Perubahan prompt, `run-step.system.md`, atau panduan preprocessing: ini murni ketahanan kode runtime.
- One-hot/target encoding untuk categorical (sudah ditangani preprocessor).

## Acceptance Criteria

1. `fillna("")` tidak lagi dipanggil langsung pada kolom `category` di `trainer.py`, `trainer_cv.py`, `trainer_export.py`.
2. Training dengan kolom fitur teks bertipe `category` (berisi `None`/`NaN`) selesai tanpa `TypeError`; nilai kosong menjadi `""`.
3. `build_profile(df)` dan `/preview` tidak gagal pada target/kolom `category` dengan missing value; sample menampilkan `""`.
4. Tes regresi baru: minimal satu tes trainer dengan kolom `category` + missing, dan satu tes profiling categorical (sudah ada: `test_build_profile_handles_categorical_target`).
5. `pytest python-engine/tests -q` lulus.

## Catatan Teknis

- Titik utama: `python-engine/core/trainer.py:249-250`, `python-engine/core/trainer_cv.py:85-86`, `python-engine/core/trainer_export.py:129`, `python-engine/core/profiling.py` (`to_string_records`), `python-engine/routers/profiler.py:83`, `python-engine/core/jupyter_kernel_adapter.py:432`.
- Pilihan implementasi: varian `cat.add_categories([""])` + `fillna("")` dipakai agar dtype `category` tetap dipertahankan. `astype(object).fillna("")` tidak dipakai karena pada DataFrame campuran memicu FutureWarning downcast pandas.
- Patch profiling (2026-12-13) membuat `build_profile` dan `/profile/preview` memakai `to_string_records()` = `astype(object).mask(frame.isna(), "").astype(str)`; pasca-audit, `JupyterKernelAdapter._start()` juga mengimpor `to_string_records as __mlflow_to_string_records` sehingga `get_preview` memakai helper kanonik yang sama (tanpa duplikasi inline maupun double-slicing). Bentuk `fillna("")` sebelumnya memicu FutureWarning yang ditulis ke stderr kernel dan membuat `_read_json` menganggap kernel gagal.
- Jangan menyentuh `fillna` pada kolom numerik (mean/median) — bug ini khusus nilai pengganti `""`.

## Hasil Implementasi (2026-12-13, commit `d1897d7`)

- `python-engine/core/trainer_utils.py`: `fill_nulls_with_empty()` menambahkan kategori `""` bila perlu, lalu `fillna("")`; dtype `category` dipertahankan.
- `python-engine/core/trainer.py` dan `trainer_cv.py` memakai helper tersebut untuk `text_cols`.
- `python-engine/core/trainer_export.py` menyisipkan `_fill_nulls_with_empty()` secara kondisional hanya bila `text_cols` tidak kosong (menghindari dead code di skrip non-teks) dengan guard satu baris selaras `trainer_utils.py`.
- `python-engine/core/profiling.py`: `to_string_records()` memakai `astype(object).mask(...)` dengan guard `if frame.empty: return []`; bentuk `fillna` sebelumnya memicu FutureWarning downcast pandas yang masuk ke stderr kernel dan membuat `__mlflow_build_profile` gagal (`KERNEL_UNAVAILABLE`). `core/jupyter_kernel_adapter.py` mengimpor `to_string_records as __mlflow_to_string_records` saat bootstrap kernel dan memakainya di `get_preview` (dengan koersi `int(limit)`/`int(offset)`).
- Audit `grep -rn 'fillna("")' python-engine`: tidak ada lagi pemanggilan langsung pada kolom `category`; sisa kemunculan berada di helper dan docstring.
- Tes regresi: helper kategori & `object`, `train_model` + `compare_and_train_models` dengan kolom teks `category` + missing, helper skrip ekspor (termasuk kategori yang sudah berisi `""`, `object`, dan absennya helper saat tanpa `text_cols`), `TestBuildProfile` & `TestToStringRecords` (termasuk `frame.empty` & tanpa warning), `/profile/preview` kategori, dan `test_kernel_preview_handles_categorical_missing` di `test_engine.py`.
- Verifikasi: baseline penuh `pytest python-engine/tests -q` → **226 passed**; pasca-audit `/code-review-and-quality` dan perbaikan OpenCode: `pytest python-engine/tests/test_profiling.py python-engine/tests/test_trainer.py python-engine/tests/test_engine.py python-engine/tests/test_concurrency_offloading.py -q` → **133 passed**, `pytest python-engine/tests/test_jupyter_session_lifecycle.py -q` → **11 passed**, uji mutasi guard `trainer_export.py` tertangkap gagal (`MUTATION_EXIT=1`), `graphify update .` dijalankan. Uji desktop manual belum dilakukan.

## Verifikasi

```bash
pytest python-engine/tests -q
```

Manual: jalankan pipeline dengan target `category` (hasil `data_labeling`) sampai `training` dan periksa tidak ada `TypeError`; ulangi dengan kolom fitur `category`.
