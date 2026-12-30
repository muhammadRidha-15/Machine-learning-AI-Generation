# TICK-955 — Katalog Library Terkurasi (Default/Opsional) & Penyuntikan ke Prompt Step

**Status:** ✅ Implementasi selesai & di-commit `ef494cb` — tes otomatis lulus; uji desktop dengan provider nyata belum  
**Prioritas:** High  
**Domain:** Python Sidecar (`validator`, `packages`, `requirements`) / Rust prompt injection / Preprocessing Guides  
**Tanggal dibuat:** 2026-12-11  
**Dependency:** [[TICK-945-Text-Step-Types]], [[TICK-946-Trainer-Text-Preprocessor]] (commit `7e5241f`, `b961e44`). Terkait `ADHOC-029`.

## Tujuan

Mengganti daftar stopword Indonesia mentah di `.md`/`trainer.py` (bias bahasa, boros token) dengan library, dan memberi AI agent daftar library yang **benar-benar terpasang** sebelum menulis kode step. Library dibagi menjadi *core*, *default* (ikut terpasang saat install software), dan *opsional* (dipasang user lewat Library Manager).

## Latar Masalah (temuan kode saat ini)

1. `python-engine/utils/validator.py` `ALLOWED_IMPORTS` hanya 9 modul (`pandas`, `numpy`, `sklearn`, `matplotlib`, `seaborn`, `scipy`, `math`, `json`, `warnings`). `re`, `imblearn`, `xgboost`, `lightgbm`, `catboost` ditolak AST validator padahal guide/`REQUIRED_PACKAGES` menyebutnya.
2. `python-engine/routers/packages.py` punya `REQUIRED_PACKAGES`/`OPTIONAL_PACKAGES` + `/packages/list`, tetapi daftar itu tidak terhubung ke validator maupun prompt. `requirements.txt` tidak memuat `imbalanced-learn`.
3. `src-tauri/src/commands/pipeline/execution/generation.rs` sudah memanggil `list_packages()` hanya untuk mencocokkan template; daftar library terpasang tidak masuk prompt `run-step.system.md` (baris "Use only standard ML libraries ...").
4. `text-cleaning-guide.md`, `text-vectorization-guide.md`, dan `trainer.py` (`INDONESIAN_STOPWORDS`, ±70 baris) membawa daftar stopword Indonesia mentah.

## Ruang Lingkup

### 1. Satu sumber kebenaran katalog (Python)
- File baru `python-engine/utils/library_catalog.py`: daftar entri `{import_name, pip_name, tier, steps, offline}` dengan tier:
  - `core` (wajib, sudah ada): `pandas`, `numpy`, `sklearn`, `scipy`, `matplotlib`, `seaborn`, `math`, `json`, `warnings`.
  - `stdlib` aman baru: `re`, `string`, `unicodedata`, `collections`.
  - `default` (ditambahkan ke `requirements.txt`, ikut terpasang saat install): `imblearn` (`imbalanced-learn`), `xgboost`, `lightgbm`, `catboost` (sudah di `requirements.txt`, tinggal dibuka izin impor), `stopwordsiso`, `Sastrawi` (`PySastrawi`).
  - `optional` (dipasang user via Library Manager): `emoji`, `shap`, `optuna`.
- `validator.py`: `ALLOWED_IMPORTS` diturunkan dari katalog (semua tier). `FORBIDDEN_IMPORTS` dan semua aturan AST lain **tidak berubah**.
- `routers/packages.py` & `models/packages_schemas.py`: `REQUIRED_PACKAGES`/`OPTIONAL_PACKAGES` diturunkan dari katalog (tier `default`/`core` → required, `optional` → optional); `PackageItem` mendapat field aditif `import_name` dan `steps` (default kosong, kompatibel mundur dengan respons lama).
- `requirements.txt`: tambah `imbalanced-learn`, `stopwordsiso`, `PySastrawi` dengan versi dipin mengikuti gaya file.

### 2. Penyuntikan ke prompt (Rust)
- Hitung `available_libraries` = paket berstatus `installed` ∩ katalog (nama impor + langkah yang relevan) dari respons `/packages/list` yang sudah dipanggil di `generation.rs`; cache ringan per sesi dan invalidasi setelah `cmd_install_package`/`cmd_uninstall_package`.
- Tambah variabel `{{available_libraries}}` di `ai-reference/prompts/pipeline/run-step.system.md` (menggantikan kalimat "Use only standard ML libraries ...") dan di `plan-pipeline-methods.system.md`. Isi aturan prompt:
  - hanya impor modul dalam daftar; kalau library opsional/default tidak terpasang, fallback ke `pandas`/`sklearn` dan sebut di `explanation` bahwa user dapat memasangnya lewat Library Manager;
  - deteksi bahasa teks dari profil/sample (jangan mengasumsikan Bahasa Indonesia); stopword lewat `stopwordsiso.stopwords("id" | "en" | [..])` bila terpasang, selain itu `ENGLISH_STOP_WORDS` sklearn.
- `prompt_engine.rs`: sediakan variabel + tes render.

### 3. Guide & trainer
- `text-cleaning-guide.md`, `text-vectorization-guide.md`: hapus daftar `STOPWORDS_ID` mentah; ganti contoh kode dengan `stopwordsiso` (+ fallback `ENGLISH_STOP_WORDS`); tambah catatan `Sastrawi` (stemming opsional, hanya teks Indonesia, dataset kecil/menengah) dan `emoji` (opsional).
- `class-balancing-guide.md`: tegaskan `imblearn` dari katalog + fallback `sklearn.utils.resample` bila belum terpasang.
- `python-engine/core/trainer.py`: hapus `INDONESIAN_STOPWORDS` mentah; `stop_words="indonesian"` memakai `stopwordsiso.stopwords("id")` (impor lazy). Jika paket tidak terpasang → `ValueError` dengan pesan jelas (bukan fallback senyap). Kontrak parameter (`none`/`english`/`indonesian`) **tidak berubah**.

## Di Luar Ruang Lingkup

- Mengizinkan `pip install` bebas dari dalam skrip AI (tetap diblokir).
- Mengubah kontrak parameter `stop_words`/`stopword_language`.
- Bundling PyInstaller (Phase 7): hanya catat di tiket bahwa `stopwordsiso` membawa file data (`--collect-data stopwordsiso`) dan `Sastrawi` membawa kamus; jangan ubah skrip packaging.
- Perubahan UI Library Manager (field `import_name`/`steps` boleh ada di tipe TS, tanpa tampilan baru).
- Template/benchmark (tiket `LOCK-*`).

## Acceptance Criteria

1. `validator.py` menerima impor semua modul katalog (termasuk `re`, `imblearn`, `xgboost`, `stopwordsiso`, `Sastrawi`) dan tetap menolak `os`, `sys`, `subprocess`, `requests`, `pickle`, dll.
2. `ALLOWED_IMPORTS`, `REQUIRED_PACKAGES`, `OPTIONAL_PACKAGES` berasal dari satu katalog; `/packages/list` tetap kompatibel dengan klien Rust/TS lama.
3. `requirements.txt` memuat `imbalanced-learn`, `stopwordsiso`, `PySastrawi`.
4. Prompt `run-step` dan `plan-pipeline-methods` berisi `available_libraries` hasil irisan terpasang ∩ katalog; tes Rust membuktikan paket tidak terpasang tidak muncul.
5. Guide teks tidak lagi memuat daftar stopword mentah dan tidak mengasumsikan bahasa Indonesia.
6. `trainer.py` memakai `stopwordsiso` untuk `indonesian`, pesan error jelas bila tidak terpasang; tes trainer lama tetap lulus.
7. `pytest python-engine/tests -q`, `cargo test --lib`, `npx tsc --noEmit`, `npm test -- --run` lulus.

## Catatan Teknis

- Nama impor ≠ nama pip: `sklearn`↔`scikit-learn`, `imblearn`↔`imbalanced-learn`, `Sastrawi`↔`PySastrawi`. Validator memeriksa nama impor tingkat atas; `/packages/list` memakai nama pip. Katalog menyimpan keduanya.
- `nltk` sengaja tidak dipilih: butuh `nltk.download()` dari internet; `stopwordsiso` bekerja offline.
- Impor tetap lolos validator walau paket belum terpasang (ImportError saat eksekusi); itu sebabnya prompt harus memakai daftar terpasang, bukan daftar katalog.
