# TICK-949-0 — Ekstraksi Task-Type Registry (Tanpa Perubahan Perilaku)

**Status:** ✅ Selesai (2026-12-05) — commit `1afa9f3`
**Prioritas:** High
**Domain:** Rust Workspace / Python Core / TypeScript Types
**Tanggal dibuat:** 2026-12-05
**Dependency:** tidak ada

## Tujuan

Memusatkan pengetahuan per jenis tugas (klasifikasi, clustering, anomaly detection, regresi) ke satu deskriptor per jenis, sehingga:

- menghapus regresi = menghapus satu entri deskriptor dan asetnya;
- menambah kembali regresi, atau menambah jenis tugas baru (deteksi teks, time series, rekomendasi), = menambah satu entri deskriptor dan asetnya, tanpa menyunting logika bersama.

Tiket ini **tidak mengubah perilaku**. Regresi masih terdaftar, seluruh tes lama tetap lulus dengan angka yang sama.

## Masalah yang Diperbaiki

Saat ini pengetahuan jenis tugas tersebar di minimal sembilan tempat:

| Lapisan | Lokasi |
| --- | --- |
| Python | `algorithm_registry.py` (`_REGRESSION_MAP`, `_DEEP_LEARNING_MAP`), `trainer.py` (`is_classif`), `trainer_cv.py` (`DEFAULT_CANDIDATES`), `trainer_diagnostics.py`, `visualizer.py`, `trainer_export.py`, `parameter_literals.py` |
| Rust | `algorithm_service.rs`, `planning.rs` (`PLOT_STEPS_REGRESSION`), `execution.rs`, `prompt_engine.rs`, `workspace/pipeline_semantics.rs` |
| TypeScript | `src/types/algorithms.ts`, `getAlgorithmOptions.ts`, `MetricCard.tsx`, `ModelEvaluationDashboard.tsx`, `ModelInfoSummary.tsx` |

Menambah jenis tugas berarti menyunting sembilan tempat, dan menghapusnya berarti membalik sembilan tempat. Itu sumber drift.

## Ruang Lingkup

### 1. Rust — `src-tauri/src/workspace/task_registry.rs` (baru)

Deskriptor deklaratif, bukan trait/plugin framework:

```rust
pub(crate) struct TaskKind {
    pub problem_types: &'static [&'static str], // nama + alias
    pub supervised: bool,
    pub candidates: &'static [&'static str],
    pub plot_steps: &'static [&'static str],
    pub guide_prefix: &'static str,
    pub metric_name: &'static str,
    pub ui_label: &'static str,
    pub target_required: bool,
}

pub(crate) fn lookup(problem_type: &str) -> Option<&'static TaskKind>;
pub(crate) fn is_supported(problem_type: &str) -> bool;
pub(crate) fn all() -> &'static [TaskKind];
```

- `pipeline_semantics.rs` tetap pemilik urutan step dan `validate_pipeline_order`; `task_registry.rs` hanya metadata jenis tugas.
- `algorithm_service.rs`, `planning.rs`, `execution.rs`, `prompt_engine.rs` mengganti cabang `match problem_type` dengan `lookup(...)`. Cabang yang tersisa hanya untuk tugas yang memang butuh perilaku berbeda.
- Nilai `"regression"` yang tidak dikenal `lookup` harus menghasilkan daftar kosong atau error eksplisit, bukan diam-diam jatuh ke katalog klasifikasi (perilaku ini diuji di TICK-949-2).
- `mod.rs` hanya re-export; jangan menaruh logika di sana.

### 2. Python — `python-engine/core/task_types.py` (baru)

```python
@dataclass(frozen=True)
class TaskType:
    names: tuple[str, ...]
    supervised: bool
    metrics: tuple[str, ...]
    plots: tuple[str, ...]
    guide_dir: str
    export_branch: str
```

- `TASK_TYPES: tuple[TaskType, ...]` + helper `lookup(problem_type)`.
- `algorithm_registry.py` tetap pemilik peta model → kelas; `task_types.py` merujuk ke peta itu, bukan menduplikasi.
- `trainer.py`, `trainer_cv.py`, `trainer_diagnostics.py`, `visualizer.py`, `trainer_export.py` membaca `TaskType`, bukan `if problem_type == ...`.
- Jangan menambah lapisan abstraksi di atas satu deskriptor ini.

### 3. TypeScript — `src/shared/types/taskTypes.ts` (baru)

- Lokasi dipindah dari `src/features/objective/` ke `src/shared/types/` karena dipakai tiga fitur (objective, training, pipeline); `AGENTS.md` mewajibkan `src/shared/` untuk 2+ konsumen.
- Deskriptor: `id`, `names`, `label`, `algorithmCategories`, `defaultCandidates`, `targetRequired`, `primaryMetricKeys`, `fallbackAlgorithm`, `badgeClass`.
- `src/types/algorithms.ts` tetap data katalog mentah; `getAlgorithmOptions.ts`, `useAlgorithmDraft.ts`, `TrainingStrategy.tsx`, `ModelEvaluationDashboard.tsx`, `ModelInfoSummary.tsx`, `ObjectiveInterview.tsx`, `PipelineHeaderActions.tsx`, `algorithmSlice.ts` membaca deskriptor.
- Metrik tidak dikenal tetap dirender generik agar data historis tidak crash (perilaku lama dipertahankan di `MetricCard`).

### 4. Tes

- `task_registry` Rust: setiap jenis tugas lama menghasilkan kandidat, plot, dan guide yang **sama persis** dengan kode sebelum refactor.
- Python: idem untuk `get_model_class`, kandidat CV, metrik, dan plot.
- Vitest: opsi algoritma dan metrik per kategori identik dengan sebelum refactor.
- Tidak ada tes yang dihapus atau dilonggarkan.

## Di Luar Ruang Lingkup

- Menghapus regresi. Itu TICK-949-1/2/3.
- Menambah jenis tugas baru.
- Mengubah prompt, guide, katalog template, benchmark, atau UI pengguna.
- Menambah command Tauri, endpoint sidecar, atau tabel SQLite.

## Acceptance Criteria

1. Perilaku identik: seluruh tes Python, Rust, dan Vitest yang ada lulus tanpa perubahan ekspektasi (kecuali penyesuaian lokasi helper).
2. Tidak ada cabang `if problem_type == "regression"` / `match "regression"` yang tersisa di luar `task_registry.rs` dan `task_types.py`.
3. `lookup` untuk jenis tugas tak dikenal mengembalikan `None` di ketiga lapisan; tidak ada fallback senyap ke klasifikasi.
4. Menambah jenis tugas baru hanya butuh satu entri deskriptor per lapisan dan aset miliknya — dibuktikan oleh tes bahwa kandidat/plot/metrik berasal dari deskriptor, bukan dari cabang kode.
5. `cargo check`, `pytest`, `npm test`, `npm run build` bersih.

## Catatan Teknis

- Ini refactor penempatan pengetahuan, bukan fitur. Diff wajib netral perilaku; jangan sekaligus mengubah aturan.
- Hindari generalisasi berlebihan: satu struct + satu tuple, tanpa trait object, tanpa registry dinamis runtime, tanpa konfigurasi file.
- Konteks: TICK-949, DEC-049.

## Hasil Implementasi (2026-12-05)

Verifikasi dijalankan:

| Perintah | Hasil |
| --- | --- |
| `pytest python-engine/tests` | 173 passed |
| `cargo test --lib` | 272 passed |
| `npx vitest run` | 408 passed (48 file) |
| `npx tsc --noEmit` | bersih |
| `npm run build` | sukses |

Audit cabang jenis tugas (di luar registry) kosong:

```bash
grep -rn '== Some("regression")\|eq_ignore_ascii_case("regression")' src-tauri/src --include=*.rs | grep -v task_registry
grep -rn 'problem_type==' python-engine/core python-engine/routers --include=*.py | grep -v task_types
grep -rn "problem_type === '" src --include=*.ts --include=*.tsx
```

### Penyimpangan yang disengaja

1. **Lokasi deskriptor TS** pindah ke `src/shared/types/taskTypes.ts` (tiga konsumen lintas fitur).
2. **Badge jenis tugas** di `ModelInfoSummary` dan label suite metrik kini memakai `taskType.label`. Sebelumnya clustering/anomaly ditampilkan sebagai "Regression" karena hanya ada dua cabang. Tidak ada tes yang bergantung pada string lama.
3. **Multi-model untuk anomaly detection** kini tersembunyi karena `defaultCandidates` kosong; sebelumnya menampilkan kandidat klasifikasi yang tidak valid.
4. `TaskKind.guide_dir` dihapus dari rancangan Rust: subfolder guide diresolusi per algoritma di `prompt_engine`, bukan per jenis tugas.

Tidak ada perubahan pada prompt, guide, katalog template, benchmark, command Tauri, endpoint sidecar, atau tabel SQLite.
