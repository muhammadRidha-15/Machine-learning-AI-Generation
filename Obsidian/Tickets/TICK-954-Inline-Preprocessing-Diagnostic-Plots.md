# TICK-954 — Grafik Diagnostik Inline pada Step Preprocessing & Galeri Tab Graphics

**Status:** ✅ Implementasi selesai & di-commit `d6b952c`, follow-up `0ebbb68` — tes otomatis lulus; verifikasi visual desktop menunggu konfirmasi pengguna  
**Prioritas:** Medium  
**Domain:** AI Prompts & Preprocessing Guides / Frontend StepCard & Workspace Graphics  
**Tanggal dibuat:** 2026-12-11  
**Tanggal implementasi:** 2026-12-11  
**Dependency:** [[TICK-953-Dynamic-Step-Catalog-Orchestration]] (opsional/paralel dengan [[TICK-945-Text-Step-Types]]). Keputusan arsitektur: [[Decisions/00-Decision-Log|DEC-051]]. Terkait `ADHOC-028`.

## Tujuan

Membantu pengguna memahami dampak nyata setiap langkah preprocessing pada datanya (mis. outlier yang dipotong, distribusi sebelum vs sesudah scaling, keseimbangan kelas setelah balancing, atau distribusi kata pada data teks) lewat **grafik diagnostik ringkas langsung di dalam StepCard terkait** dan **terindeks di tab Graphics sidebar**, tanpa menambah StepCard EDA terpisah di awal (karena tahap awal sudah memiliki tabel preview & profil).

## Latar Masalah

1. Saat ini `StepResultSection.tsx` (baris 89–97) sudah mampu merender output gambar `matplotlib`/`seaborn` (`plt.show()`) dari Jupyter kernel lewat `richImages`, tetapi prompt & guide preprocessing belum mengarahkan kapan grafik diagnostik berguna dan kapan sebaiknya dilewati.
2. `SidebarPlotPreview.tsx` (baris 19–28) dan `GraphicView.tsx` (baris 13–18) memfilter galeri grafik hanya pada `isPlotStepType(step.step_type)` + `execution_result.plots` (4 plot evaluasi saja), sehingga grafik dari step preprocessing yang keluar via `richImages` tidak muncul di tab **Graphics** sidebar.
3. `GraphicView.tsx` (baris 57–137) baru menampilkan bar distribusi **Numerik** dan **Kategorikal**, belum mencerminkan `text_cols` dari `TICK-944`.

## Ruang Lingkup

### 1. Panduan Grafik Diagnostik Inline di Prompt & Guide (`ai-reference/`)
- Perbarui `ai-reference/prompts/pipeline/run-step.system.md` dengan aturan terarah untuk mode interaktif:
  - **Step dengan dampak visual informatif** boleh menambahkan **maksimal 1 grafik ringkas** memakai `matplotlib`/`seaborn` (diakhiri `plt.tight_layout(); plt.show(); plt.close()`) untuk membantu verifikasi user:
    - `outlier_removal`: boxplot / distribusi *before vs after* penanganan outlier.
    - `class_balancing`: bar chart jumlah sampel per kelas *before vs after* balancing.
    - `scaling`: perbandingan distribusi/rentang fitur numerik *before vs after* scaling (maks. 4–6 fitur representatif agar terbaca).
    - `dimensionality_reduction`: kurva *explained variance ratio* (PCA/SVD).
    - `text_cleaning` / `text_vectorization` (selaras [[TICK-945-Text-Step-Types]]): distribusi panjang kata *before vs after* atau top-15 fitur/kata TF-IDF.
    - Step baru buatan AI (`candidate`): opsional 1 plot diagnostik jika memperjelas transformasinya.
  - **Step mekanis tanpa grafik:** `load_data`, `drop_columns`, `split_data`, `train_test_data` tidak membuat grafik.
  - **Aturan keamanan & anti-leakage wajib:**
    - Kode plotting bersifat **read-only** terhadap `df` dan `model` (tidak mengubah kolom/baris).
    - Pada step fase `post_split_feature` (setelah `split_data`), grafik **wajib** hanya memplot baris `df[df['split_set'] == 'train']` (tidak boleh memvisualisasikan statistik data uji `test`).
    - Hanya memakai pustaka yang sudah ada di allowlist AST (`matplotlib`, `seaborn`, `pandas`, `numpy`).
- Perbarui guide preprocessing terkait (`outlier-handling-guide.md`, `class-balancing-guide.md`, `scaling-normalization-guide.md`, `dimensionality-reduction-guide.md`) untuk menyertakan contoh pola plot diagnostik ringkas 5–8 baris.

### 2. Galeri Grafik Lintas Step di Sidebar (`src/features/`)
- Perbarui [SidebarPlotPreview.tsx](file:///C:/Users/Administrator/orca/workspaces/Machine-learning-AI-Generation/Memory/src/features/training/components/SidebarPlotPreview.tsx) dan [GraphicView.tsx](file:///C:/Users/Administrator/orca/workspaces/Machine-learning-AI-Generation/Memory/src/features/workspace/components/GraphicView.tsx):
  - Ekstrak/gunakan kembali utilitas `getRichImageSources` (`step-card/executionOutput.ts` — pindahkan ke `src/shared/utils/` bila dipakai ≥ 2 fitur sesuai aturan `File_Structure.md`) agar galeri tab **Graphics** mengumpulkan **baik `result.plots` (plot evaluasi) maupun `richImages` (grafik inline preprocessing)** dari semua step yang berhasil.
  - Tampilkan label nama step asal pada setiap kartu thumbnail + tetap dukung modal zoom/lightbox (gunakan primitive `Modal` dari `src/shared/components/ui/` bila menyentuh modal, sesuai aturan UI).
  - Tambahkan segmen **Teks** (`datasetProfile.text_cols?.length ?? 0`) pada bar "Distribusi Tipe Kolom" di `GraphicView.tsx` bila `text_cols` tidak kosong (memakai token warna semantik `DESIGN.md`, bukan hardcoded hex baru).
- Tidak menambahkan grafik EDA baru di tahap upload/awal sebelum preprocessing.

### 3. Isolasi Mode Benchmark (`DEC-050`)
- Template deterministik di katalog benchmark (`TICK-942` / `TICK-947`) dan harness headless (`TICK-940`) tidak wajib dan tidak diharapkan membuat grafik inline, agar eksekusi benchmark tetap cepat dan tidak menambah overhead/token plotting.

## Di Luar Ruang Lingkup

- Membuat jenis StepCard EDA baru di awal setelah upload CSV.
- Menggambar flowchart/diagram pipeline menggunakan Python/`matplotlib`.
- Penjelasan naratif read-only berbasis LLM (ditangani [[TICK-941-Read-Only-Pipeline-Explanation]]).
- Menambah pustaka plotting baru di luar `matplotlib`/`seaborn`.

## Acceptance Criteria

1. `run-step.system.md` dan guide preprocessing (`outlier`, `class_balancing`, `scaling`, `dimensionality_reduction`) memuat panduan grafik diagnostik inline maks. 1 plot, read-only, train-only untuk pasca-split, dan meniadakan grafik untuk step mekanis.
2. Step preprocessing yang menghasilkan output gambar via `plt.show()` (`richImages`) otomatis muncul di dalam `StepCard` **dan** tampil di galeri `SidebarPlotPreview` / tab `GraphicView` dengan nama step asalnya.
3. Step evaluasi (`plot_confusion_matrix`, `plot_roc_curve`, `plot_feature_importance`) tetap tampil normal tanpa regresi.
4. Bar "Distribusi Tipe Kolom" di `GraphicView.tsx` menampilkan segmen `Teks` secara kondisional ketika `text_cols` ada dan aman untuk profil lama tanpa `text_cols`.
5. Tidak ada komponen UI duplikat atau grafik ekstra di tahap upload awal.
6. Tes Vitest baru untuk `GraphicView` / `SidebarPlotPreview` (step preprocessing dengan `richImages` + step evaluasi + `text_cols`) dan `tsc --noEmit` lulus.

## Catatan Teknis

- Titik utama: `ai-reference/prompts/pipeline/run-step.system.md`, `ai-reference/preprocessing/{outlier-handling,class-balancing,scaling-normalization,dimensionality-reduction}-guide.md`, `src/features/pipeline/components/step-card/executionOutput.ts`, `src/features/training/components/SidebarPlotPreview.tsx`, `src/features/workspace/components/GraphicView.tsx`.
- Perhatikan aturan `File_Structure.md`: bila `getRichImageSources` dipakai oleh `pipeline`, `training`, dan `workspace`, pindahkan helper murninya ke `src/shared/utils/` (jangan impor lintas fitur dari dalam sub-folder fitur lain).
- Pastikan semua plot memanggil `plt.close()` agar tidak bocor ke figure step berikutnya di Jupyter kernel yang sama.

## Status Verifikasi (2026-12-11, `local/uncommitted`)

- **Implementasi:** aturan `INLINE DIAGNOSTIC PLOTS` digabung ke `ai-reference/prompts/pipeline/run-step.system.md`, pola plot read-only/train-only pada 4 guide (`outlier-handling`, `class-balancing`, `scaling-normalization`, `dimensionality-reduction`), ekstraksi `src/shared/utils/executionOutput.ts` (+ shim re-export di `step-card/executionOutput.ts`), galeri lintas step (`result.plots` + `richImages` + dedupe + label step + `Modal` primitive + `<button>` aksesibel + preservasi judul multi-plot evaluasi) di `SidebarPlotPreview.tsx`, pembaruan `hasPlots` & segmen `Teks` kondisional (`var(--color-info)`) di `GraphicView.tsx`, serta 5 tes Vitest baru di `GraphicView.test.tsx`.
- **Verifikasi otomatis:** `npx tsc --noEmit` bersih, `npm test -- --run` **52 file / 424 tes lulus**. Belum di-commit dan verifikasi visual desktop belum dijalankan.

## Follow-up (`0ebbb68`)

- `src/shared/utils/executionOutput.ts` menambah helper `collectStepPlotItems` yang dipakai bersama StepCard, `GraphicView.tsx`, dan `SidebarPlotPreview.tsx`.
- 4 guide preprocessing (`class-balancing`, `dimensionality-reduction`, `outlier-handling`, `scaling-normalization`) diperbarui agar plot diagnostik tetap read-only/train-only.
- Verifikasi visual desktop belum tercatat terpisah pada 2026-12-24.
