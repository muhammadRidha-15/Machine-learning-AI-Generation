// filepath: src/shared/types/taskTypes.ts

/**
 * Single source of truth for task-type metadata (client side).
 *
 * Aplikasi hanya mendukung tugas klasifikasi. Menambah jenis tugas baru berarti
 * menambah satu deskriptor di TASK_TYPES beserta asetnya (kategori algoritma,
 * kandidat, metrik) dan membuka validasi di
 * `src-tauri/src/workspace/task_registry.rs` serta
 * `python-engine/core/task_types.py`. Konsumen (objective, training, pipeline)
 * membaca deskriptor, bukan mencocokkan string problem_type sendiri.
 */

import catalog from '../../../ai-reference/algorithms/catalog.json'
import type { AlgorithmCategory } from '../../types/algorithms'

interface AlgorithmCatalogEntry {
  name: string
  category: string
  default_candidate: boolean
}

const DEFAULT_CLASSIFICATION_CANDIDATES = (catalog as unknown as AlgorithmCatalogEntry[])
  .filter((entry) => entry.default_candidate && entry.category === 'classification')
  .map((entry) => entry.name)

export interface TaskTypeDescriptor {
  id: string
  /** Nama `problem_type` yang dipetakan ke jenis tugas ini (lowercase). */
  names: string[]
  /** Label yang ditampilkan di UI. */
  label: string
  /** Kategori algoritma yang boleh dipilih manual. */
  algorithmCategories: AlgorithmCategory[]
  /** Kandidat multi-model default. Kosong = jenis tugas ini tidak mendukung multi-model. */
  defaultCandidates: string[]
  /** Urutan metrik utama di dashboard evaluasi. */
  primaryMetricKeys: string[]
  /** Algoritma yang dipakai bila rekomendasi AI tidak tersedia. */
  fallbackAlgorithm: string
  /** Kelas Tailwind untuk badge jenis tugas. */
  badgeClass: string
}

export const TASK_TYPES: TaskTypeDescriptor[] = [
  {
    id: 'classification',
    names: ['classification', 'binary_classification', 'multiclass_classification'],
    label: 'Classification',
    algorithmCategories: ['classification'],
    defaultCandidates: DEFAULT_CLASSIFICATION_CANDIDATES,
    primaryMetricKeys: ['accuracy', 'f1', 'precision', 'recall', 'roc_auc'],
    fallbackAlgorithm: 'Random Forest',
    badgeClass: 'bg-purple-500/10 text-purple-600 dark:text-purple-400 border-purple-500/20',
  },
]

const FALLBACK = TASK_TYPES[0]

/** Kembalikan deskriptor untuk `problem_type`; `undefined` bila tidak dikenal. */
export function lookupTaskType(problemType: string | null | undefined): TaskTypeDescriptor | undefined {
  const normalized = (problemType ?? '').trim().toLowerCase()
  return TASK_TYPES.find((task) => task.names.includes(normalized))
}

/** Seperti `lookupTaskType`, tetapi nilai tidak dikenal jatuh ke klasifikasi (perilaku lama). */
export function taskTypeFor(problemType: string | null | undefined): TaskTypeDescriptor {
  return lookupTaskType(problemType) ?? FALLBACK
}
