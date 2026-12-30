# TICK-959 — Konsolidasi Katalog Algoritma ke 5 Model Inti

**Status:** ✅ Selesai — commit `2710505` (2026-12-15); verifikasi desktop dikonfirmasi pengguna 2026-12-18  
**Prioritas:** High  
**Domain:** Python Engine / Rust Backend / Prompts & Guides / Frontend UI  
**Tanggal dibuat:** 2026-12-15  
**Dependency:** Mengikuti pola pembersihan terpusat pada [[TICK-949-Hapus-Regresi-Fokus-Klasifikasi]]. Disarankan berpasangan dengan [[TICK-958-Training-Timeout-Sync-And-Cancel]] untuk menjalankan ke-5 model sekaligus dalam mode Multi-Model.

## Tujuan

Menyederhanakan katalog algoritma klasifikasi MLFlow Studio dari kondisi saat ini (13 kelas di Python, 8 di UI/Prompt, 7 di Rust) menjadi tepat **5 model inti** yang seragam di seluruh lapisan aplikasi, dan menghapus algoritma lainnya. Lima model ini dipilih untuk memaksimalkan keragaman *inductive bias* sehingga mencakup seluruh skenario dan tipe data aplikasi (tabular numerik, kategorikal, campuran, imbalanced, dataset kecil–besar, dan teks bebas TF-IDF).

## 5 Algoritma Inti (Dipertahankan)

| ID (`AlgorithmType`) | Nama Resmi UI & Prompt | Kelas Python | Peran & Kekuatan Utama |
| --- | --- | --- | --- |
| `xgboost` | `XGBoost` | `xgboost.XGBClassifier` | Gradient boosting utama untuk data tabular terstruktur (skala sedang–besar, pola non-linier & interaksi fitur kompleks). |
| `random_forest` | `Random Forest` | `sklearn.ensemble.RandomForestClassifier` | Bagging ensemble yang stabil, tahan noise/outlier, kuat untuk dataset kecil–menengah & fitur campuran. |
| `logistic_regression` | `Logistic Regression` | `sklearn.linear_model.LogisticRegression` | Model linier cepat & interpretabel, probabilitas terkalibrasi, sangat kuat untuk teks TF-IDF / fitur sparse dimensi tinggi. |
| `svm` | `Support Vector Machine (SVM)` | `sklearn.svm.SVC` | Margin pemisah maksimal dengan kernel trick untuk batas keputusan non-linier tajam pada fitur numerik/dimensi tinggi. |
| `mlp_classifier` | `Neural Network (MLP Classifier)` | `sklearn.neural_network.MLPClassifier` | Jaringan saraf tiruan untuk menangkap pola non-linier kontinu yang halus pada fitur numerik/TF-IDF terskala. |

## Definisi Ruang Lingkup

### Dihapus dari Seluruh Lapisan Aplikasi

- **Algoritma yang dihapus:**
  - `K-Nearest Neighbor (KNN)` (`knn` / `sklearn.neighbors.KNeighborsClassifier`)
  - `Naive Bayes` (`naive_bayes` / `sklearn.naive_bayes.GaussianNB`)
  - `Decision Tree` (`decision_tree` / `sklearn.tree.DecisionTreeClassifier`)
  - `Gradient Boosting` sklearn (`sklearn.ensemble.GradientBoostingClassifier`)
  - `AdaBoost` (`sklearn.ensemble.AdaBoostClassifier`)
  - `Extra Trees` (`sklearn.ensemble.ExtraTreesClassifier`)
  - `LightGBM` (`lightgbm.LGBMClassifier`)
  - `CatBoost` (`catboost.CatBoostClassifier`)
- **Guide algoritma yang dihapus / disederhanakan:**
  - Hapus `ai-reference/algorithms/classification/knn.md`
  - Hapus `ai-reference/algorithms/classification/naive-bayes.md`
  - Hapus `ai-reference/algorithms/classification/decision-tree.md`
  - Ganti `ai-reference/algorithms/classification/xgboost-lightgbm-catboost.md` menjadi khusus XGBoost (`xgboost.md` atau bersihkan bagian LightGBM & CatBoost) agar AI tidak lagi mengimpor LightGBM/CatBoost.

### Perubahan Per Lapisan (Hasil Audit Kode)

1. **Python Engine:**
   - `python-engine/core/algorithm_registry.py`: sisakan hanya 5 model inti beserta alias namanya; `get_model_class()` menolak algoritma di luar 5 model inti dengan `ValueError` yang jelas (tidak diam-diam jatuh ke model lain).
   - `python-engine/core/task_types.py`: perbarui `TASK_TYPES[0].candidates` (kandidat default multi-model) agar hanya berisi model dari 5 model inti (bukan `Gradient Boosting Classifier`), dengan opsi default langsung seluruh 5 model inti atau 3 model inti sesuai kesepakatan saat implementasi.
   - `python-engine/core/trainer.py`: hapus `KNeighborsClassifier` dari `SCALE_SENSITIVE_MODELS` (sisakan `LogisticRegression`, `SVC`, `MLPClassifier`).
   - `python-engine/utils/library_catalog.py` & `python-engine/requirements.txt`: putuskan dengan persetujuan pengguna saat implementasi apakah paket `lightgbm` dan `catboost` ikut dihapus dari `default` tier/requirements atau dipindah ke `optional`.
2. **Rust Backend:**
   - `src-tauri/src/workspace/task_registry.rs`:
     - Perbarui `ALGORITHM_CANDIDATES_CLASSIFICATION` menjadi tepat 5 model inti (ubah `"XGBoost / LightGBM"` → `"XGBoost"`, tambahkan `"Neural Network (MLP Classifier)"`, hapus `Decision Tree`, `KNN`, `Naive Bayes`).
     - Perbarui `DEFAULT_CANDIDATES_CLASSIFICATION` agar konsisten dengan Python & Frontend (hapus `"Gradient Boosting Classifier"`).
   - `src-tauri/src/commands/pipeline/algorithm_service.rs`: perbarui logika heuristik skor (hapus aturan `Decision Tree`/`KNN`, tambahkan penyesuaian wajar untuk `MLP` dan kondisi `text_cols` agar `Logistic Regression`/`SVM` diprioritaskan pada dataset teks).
   - `src-tauri/src/ai/engine/prompt_engine.rs`: perbarui `resolve_algorithm_guide_file()` dan `get_algorithm_init_snippet()` agar hanya memetakan 5 model inti.
3. **Prompts & Guides (`ai-reference/`):**
   - `ai-reference/prompts/algorithm/recommend.system.md` & `ai-reference/prompts/algorithm/validate.system.md`: batasi daftar `EXACT ALGORITHM NAMES TO RETURN` ke tepat 5 nama resmi di atas.
   - `ai-reference/prompts/pipeline/plan-pipeline.system.md`, `plan-pipeline-methods.system.md`, dan `ai-reference/preprocessing/*.md`: bersihkan rekomendasi/contoh algoritma classifier yang dihapus (mis. KNN/Naive Bayes/Decision Tree/LightGBM/CatBoost).
   - **Penting:** Jangan menghapus penyebutan `KNNImputer` atau teknik preprocessing non-classifier bila memang digunakan sebagai metode imputasi/preprocessing yang sah.
4. **Frontend UI:**
   - `src/types/algorithms.ts`: persempit `AlgorithmType` dan `ALGORITHMS` menjadi tepat 5 entri (`xgboost`, `random_forest`, `logistic_regression`, `svm`, `mlp_classifier`), dengan nama `"XGBoost"` (bukan `"XGBoost / LightGBM"`).
   - `src/shared/types/taskTypes.ts`: selaraskan `defaultCandidates` dengan Python & Rust.
   - `src/features/objective/getAlgorithmOptions.ts`: hapus cabang skor/penjelasan untuk `Decision Tree`, `KNN`, `Naive Bayes`, `LightGBM`, dan tambahkan penjelasan fallback untuk `Neural Network (MLP Classifier)`.
5. **Kompatibilitas Proyek / Sesi Lama:**
   - Sesi lama (`.mlflow` / SQLite) yang menyimpan algoritma terhapus (mis. `KNN`, `Decision Tree`, `Naive Bayes`, `Gradient Boosting`) tidak boleh menyebabkan crash saat dibuka. Aplikasi harus menampilkan status bahwa algoritma lama tidak lagi didukung dan mengarahkan pengguna memilih dari 5 model inti sebelum melatih ulang.

## Di Luar Ruang Lingkup

- Menambah jenis tugas baru (regresi, clustering, time series).
- Mengubah protokol benchmark yang sedang dikunci (`LOCK-TICK-940-Experience-Bench-Harness.md`, `DEC-050`) — penyelarasan daftar algoritma benchmark ditangani terpisah saat tiket benchmark dibuka kembali.
- Migrasi otomatis data sesi lama di SQLite.
- Perubahan timeout & tombol cancel (dikerjakan di [[TICK-958-Training-Timeout-Sync-And-Cancel]]).

## Acceptance Criteria

1. Seluruh lapisan (`src/types/algorithms.ts`, `task_registry.rs`, `prompt_engine.rs`, `recommend.system.md`, `algorithm_registry.py`, `task_types.py`) memiliki tepat **5 algoritma inti** yang konsisten namanya satu sama lain.
2. Tidak ada lagi `KNN`, `Naive Bayes`, `Decision Tree`, `Gradient Boosting` (sklearn), `AdaBoost`, `Extra Trees`, `LightGBM`, atau `CatBoost` sebagai pilihan algoritma di UI, rekomendasi AI, kandidat default multi-model, maupun registry trainer Python.
3. Memanggil `/train` atau `get_model_class()` dengan algoritma yang sudah dihapus mengembalikan error jelas (`400` / `ValueError`) tanpa fallback diam-diam ke algoritma lain.
4. Mode **Multi-Model** dapat memilih dan menjalankan hingga seluruh 5 algoritma inti sekaligus dalam satu pipeline, dengan `StandardScaler` aktif otomatis untuk `LogisticRegression`, `SVC`, dan `MLPClassifier`.
5. Proyek/sesi lama dengan algoritma terhapus tetap dapat dibuka tanpa crash dan memberi peringatan untuk memilih algoritma dari 5 model inti.
6. File guide algoritma yang dihapus tidak tersisa di `ai-reference/algorithms/`; audit `grep` tidak menyisakan referensi classifier terhapus pada jalur aktif.
7. Seluruh tes Python, Rust, TypeScript, dan Vitest lulus.

## Catatan Teknis

- **Keputusan yang perlu dikonfirmasi sebelum eksekusi:**
  1. Apakah `defaultCandidates` saat pengguna memilih mode Multi-Model langsung diisi **seluruh 5 model inti** (sehingga 1 klik langsung melatih 5 model sekaligus), atau default 3 (`Random Forest`, `XGBoost`, `Logistic Regression`) lalu 2 lainnya bisa ditambah?
  2. Apakah paket `lightgbm` dan `catboost` ikut dihapus dari `python-engine/requirements.txt` & `library_catalog.py`, atau cukup dihapus dari katalog algoritma saja?
- **Perbedaan dengan benchmark terkunci:** `LOCK-TICK-940` saat ini masih menyebut `Gradient Boosting` sklearn sesuai `DEC-050`; jangan menyentuh file `LOCK-*` selama tiket ini dikerjakan.
- **Jangan mengubah nama command Tauri** yang dipakai frontend.

## Hasil Audit `/code-review-and-quality` & Perbaikan (2026-12-15, commit `2710505`)

- **Audit read-only** (`dispatch: ctx_21aa52a888bd`): 2 High, 5 Medium, 7 Low/Nit.
- **Perbaikan OpenCode** (`dispatch: ctx_765722aee620`):
  - **H1:** `prompt_engine.rs` tidak lagi memakai fallback diam-diam ke `RandomForestClassifier` (helper mengembalikan `Option<String>` + penanda tidak didukung untuk algoritma terhapus/tak dikenal).
  - **H2:** `trainer_cv.py` memvalidasi seluruh kandidat lewat `get_model_class` sebelum loop CV sehingga `POST /train` (single maupun multi) mengembalikan HTTP `400` untuk algoritma terhapus.
  - **M1:** `runStep` (`pipeline.service.ts`) meneruskan `trainingMode` dan `multiModelCandidates` ke `getAlgorithmStrategyError`.
  - **M2:** Tes `ObjectiveSpecCard.test.tsx` menguji fase preview dengan `showActions={true}` dan membuktikan peringatan tampil + tombol Ubah/Konfirmasi/Coba Rancang Ulang disabled tanpa IPC.
  - **M3:** Residu penyebutan DT/NB/GB/LightGBM/CatBoost dibersihkan di `plan-pipeline-methods.system.md`, `mlp-neural-network.md`, `random-forest.md`, dan `README.md`.
  - **M5:** `task_registry.rs` menyediakan allowlist 5 model inti + alias yang ditegakkan oleh `normalize_strategy` (`algorithm_change.rs`) beserta unit test penolakan.
  - **L1–L4, L6:** Paritas alias TS (`logistic`, `supportvectormachine`), derivasi daftar 5 model tanpa duplikasi literal, pesan error khusus bila paket `xgboost` belum terpasang, fixture `models/pipeline.rs` diperbarui ke `"XGBoost"`, dan tes scaler `test_trainer.py` diperluas mencakup `SVC` & `MLPClassifier`.
- **Catatan staging commit (M4):** File baru `ai-reference/algorithms/classification/xgboost.md` dan `src/features/objective/algorithmStrategy.test.ts` masih berstatus untracked — wajib di-`git add` saat commit TICK-959.
- **Verifikasi akhir:** `pytest python-engine/tests -q` **249 passed**, `cargo test --manifest-path src-tauri/Cargo.toml --lib` **370 passed**, `npx tsc --noEmit` **0 error**, `npm test` **54 file / 439 passed**, `npm run build` **OK**, `graphify update .` **OK** (`4475 nodes, 11222 edges`). Uji desktop manual belum dilakukan.

## Verifikasi

```bash
pytest python-engine/tests -q
cargo test --manifest-path src-tauri/Cargo.toml --lib
npx tsc --noEmit
npm test
npm run build
```

Audit manual referensi classifier terhapus:

```bash
rg -n "KNeighborsClassifier|GaussianNB|DecisionTreeClassifier|GradientBoostingClassifier|AdaBoostClassifier|ExtraTreesClassifier|LGBMClassifier|CatBoostClassifier|naive_bayes|decision_tree|\"knn\"|'knn'" \
  python-engine/core python-engine/routers src-tauri/src src ai-reference/prompts ai-reference/algorithms
```
