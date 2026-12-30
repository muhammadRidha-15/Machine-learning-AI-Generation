# TICK-973 — Validator AST Memblokir File I/O DataFrame (`read_*`/`to_*`) Termasuk Jalur `getattr`

**Status:** Planned
**Prioritas:** High
**Domain:** Python Engine / Sandbox Security
**Tanggal dibuat:** 2026-12-27
**Dependency:** Tidak ada (boleh paralel; koordinasi kode trusted dengan TICK-969).

## Tujuan

Menutup celah file I/O di sandbox: kode user/AI tidak boleh membaca/menulis file lewat `pd.read_*`/`df.to_*` maupun akses dinamis `getattr(pd, "read_csv")`, sementara kode sistem tepercaya (load_data, adapter kernel) tetap berjalan.

## Jalur Aktif UI (Acuan Wajib)

Semua step user/AI lewat `cmd_run_step` (`execution.rs:1447`) → `execute_step_script` (`execution.rs:1303`, sesi `:871`) → `/session/{id}/execute` (`routers/session.py:40-51`) → `engine.py:28-42` → `session_manager.py:68-100` (`validate_script(code)` di `:76`) → `jupyter_kernel_adapter.py:390-556`.

Jalur stateless: `engine.py:77-99` `execute_sandbox_step` (`validate_script` di `:86`). Route validasi: `routers/validate.py:49,67`. Kode sistem `load_data` (`workspace/session.rs:586-593`) dan internal kernel (`jupyter_kernel_adapter.py:104,306,352`) memakai `pd.read_csv`/`to_pickle`/`read_pickle` di luar validator user.

## Masalah

- `python-engine/utils/validator.py:13-21,39-57` hanya memblokir import berbahaya dan call tertentu (`eval`, `exec`, `open`, dll.); tidak memeriksa method `read_csv`, `read_excel`, `read_pickle`, `to_csv`, `to_excel`, `to_pickle`, `to_parquet`, dll.
- Celah akses dinamis: `getattr(pd, "read_csv")("x.csv")` atau `getattr(df, "to_csv")("x.csv")` lolos karena bukan attribute access langsung; validator juga tidak memeriksa `getattr` dengan nama method terlarang.
- `safe-execution-guide.md:34-35` melarang `pd.read_csv()`/`df.to_csv()` tetapi tidak ditegakkan.
- `session_manager.py:76` memvalidasi semua kode termasuk `load_data` sistem, sehingga blokir menyeluruh akan mematahkan load_data (dan internal adapter).

## Bukti

| File:baris | Bukti |
| --- | --- |
| `python-engine/utils/validator.py:13-21,39-57` | Daftar larangan tanpa cek `read_*`/`to_*`/`getattr`. |
| `ai-reference/preprocessing/safe-execution-guide.md:34-35` | Panduan melarang file I/O; tidak ditegakkan. |
| `src-tauri/src/workspace/session.rs:586-593` | Skrip sistem `load_data` memakai `pd.read_csv`. |
| `python-engine/core/session_manager.py:76` | Semua kode divalidasi validator yang sama. |
| `python-engine/core/jupyter_kernel_adapter.py:104,306,352` | Internal adapter memakai `read_csv`/`to_pickle`/`read_pickle`. |

Status verifikasi: **TERBUKTI**.

## Dampak

- Kode AI/user bisa membaca file arbitrer atau menimpa file di mesin user lewat pandas, termasuk lewat `getattr`, meski `open()` diblokir.
- Celah privasi & integritas data.

## Ruang Lingkup

1. Perluas `validator.py`:
   - Blokir pemanggilan method/atribut file I/O pandas/polars/numpy: `read_*` (csv, excel, pickle, parquet, json, sql, table, fwf, hdf, orc, feather, sas, stata, clipboard), `to_*` (csv, excel, pickle, parquet, json, sql, hdf, orc, feather, clipboard), `np.load`/`np.save*`, `joblib.load/dump` (kecuali lewat jalur trusted engine).
   - **Tutup celah `getattr`:** tolak `getattr(obj, "read_csv")`/`getattr(obj, "to_csv")` (string literal atau hasil fold konstanta seperti `"to_" + "csv"`/f-string statis), `getattr` bertingkat, `__getattribute__`, `vars()`/`__dict__` untuk modul pandas/numpy/DataFrame, dan `getattr` dengan nama non-konstan pada objek modul/DataFrame yang dikenal. `getattr(model, "feature_importances_", None)` tetap diterima (nama non-I/O).
   - Alasan validasi jelas (`file_io_forbidden`).
   - Jangan salah blokir method non-file: `to_datetime`, `to_numeric`, `to_dict`, `to_list`, `to_numpy`, `readonly`.
2. Jalur eksekusi tepercaya eksplisit untuk kode sistem saja (`load_data`, internal kernel, artifact `joblib`): parameter internal `trusted=True` di `validate_script`/bypass di `SessionManager`/adapter. **Tidak boleh** ada flag trusted dari request user/AI/route `/validate`.
3. Perbarui `safe-execution-guide.md` agar selaras daftar yang ditegakkan.
4. Pastikan `load_data` sistem, artifact training, dan checkpoint replay tetap berjalan.
5. Tes: tolak `pd.read_csv`, `df.to_csv`, `pd.read_pickle`, `df.to_pickle`, `getattr(pd, "read_csv")`, `getattr(df, "to_" + "csv")`; terima `pd.to_datetime`, `df.to_dict`, `df.to_numpy`, `getattr(model, "feature_importances_", None)`; `load_data` sistem lolos lewat trusted; route `/validate` menolak.

## Di Luar Ruang Lingkup

- Mengganti sandbox proses dengan container/OS-level isolation.
- Membatasi akses jaringan di luar daftar import yang ada.
- Mengubah mekanisme persist artifact model selain jalur trusted/allowlist.

## Rancangan Solusi & File Diubah

- `python-engine/utils/validator.py` — daftar method file I/O, deteksi `getattr`/`__getattribute__`/`__dict__`, alasan; `trusted` internal.
- `python-engine/core/session_manager.py`, `engine.py`, `replay_manifest.py`, `routers/validate.py` — bedakan kode sistem vs user/AI; route selalu strict.
- `python-engine/core/jupyter_kernel_adapter.py` — kode internal adapter tidak lewat validator user (atau trusted).
- `src-tauri/src/workspace/session.rs` — tandai script load_data sebagai sistem.
- `ai-reference/preprocessing/safe-execution-guide.md` — sinkronkan daftar.
- Tes: `python-engine/tests/test_script_validator.py`, `test_validate_route.py`, `test_engine.py`, tes E2E jalur `cmd_run_step`/session.

## Acceptance Criteria (Teruji Otomatis)

1. `validate_script("import pandas as pd\npd.read_csv('x.csv')")` → tidak aman dengan alasan file I/O.
2. `df.to_csv(...)`, `df.to_pickle(...)`, `pd.read_pickle(...)` ditolak; `pd.to_datetime`, `df.to_dict`, `df.to_numpy` diterima.
3. **Celah `getattr` tertutup:** `getattr(pd, "read_csv")`, `getattr(df, "to_csv")`, `getattr(pd, "read" + "_csv")`, `pd.__getattribute__("read_csv")` ditolak; `getattr(model, "feature_importances_", None)` diterima.
4. **Tes end-to-end jalur aktif (`cmd_run_step` → `/session/{id}/execute`):** script user dengan `getattr(pd, "read_csv")` ditolak sebelum eksekusi kernel.
5. Route `/validate` selalu strict; tidak ada flag dari request yang bisa melewati.
6. `load_data` sistem berhasil membuat sesi dan memuat CSV melalui jalur trusted.
7. Artifact training (`joblib` via helper tepercaya) tetap berfungsi; tes end-to-end training/evaluasi tidak regresi.
8. `pytest python-engine/tests -q` dan `cargo test --lib` lulus.

## Test yang Harus Ditambahkan

- `test_script_validator.py`: matriks tolak/terima method file I/O + varian `getattr`/`__getattribute__`/`__dict__` + alasan; trusted flag hanya internal.
- `test_validate_route.py`: route menolak `read_csv`/`to_csv` dan `getattr(pd, "read_csv")`.
- `test_engine.py` + tes E2E session/`cmd_run_step`: load_data sistem sukses; kode user dengan `getattr` file I/O ditolak sebelum kernel.

## Risiko, Pengaruh Data Lama, Rollback

- **Risiko:** false positive pada `getattr` dinamis atau method `to_*` non-file. Mitigasi: allowlist method non-file dan `getattr` non-I/O; jalur trusted engine untuk artifact.
- **Data lama:** script tersimpan yang memakai file I/O/`getattr` terlarang ditolak saat dijalankan ulang; pesan error jelas.
- **Rollback:** revert daftar larangan; `trusted` path aditif aman.

## Ketergantungan & Ukuran

- Dependency: tidak ada (koordinasi kode trusted kernel dengan TICK-969).
- Ukuran: **M** (validator + pemisahan trusted path + tes E2E).
