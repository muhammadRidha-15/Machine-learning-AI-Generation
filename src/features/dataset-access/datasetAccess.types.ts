// filepath: src/features/dataset-access/datasetAccess.types.ts

export type DatasetAccessMode = 'structure_only' | 'sample_data' | 'reviewed_columns'

export const DATASET_ACCESS_MODE_LABELS: Record<DatasetAccessMode, string> = {
  structure_only: 'Struktur dataset saja',
  sample_data: 'Izinkan contoh data',
  reviewed_columns: 'Kolom hasil tinjauan',
}
