import { invoke } from '@tauri-apps/api/core'
import type { DatasetProfile } from '../../types'

export interface DatasetReview {
  path: string
  header: { columns: string[]; fingerprint: string }
  provider: string
}

export const privacyCategories = {
  identity: 'Identitas',
  contact: 'Kontak',
  location: 'Lokasi',
  health: 'Kesehatan',
  financial: 'Keuangan',
  credentials: 'Kredensial',
  other: 'Privasi lain',
}

export interface PrivacyFinding {
  index: number
  category: keyof typeof privacyCategories
  reason: string
}

export async function prepareDatasetReview(path: string): Promise<DatasetReview> {
  const review = await invoke<Omit<DatasetReview, 'path'>>('cmd_prepare_dataset_review', { path })
  return { ...review, path }
}

export function scanDatasetColumns({ path, header, provider }: DatasetReview) {
  return invoke<PrivacyFinding[]>('cmd_review_dataset_columns', { path, fingerprint: header.fingerprint, provider })
}

export function prepareReviewedDataset({ path, header }: DatasetReview, selected: number[]) {
  return invoke<{ csv_path: string; profile: DatasetProfile }>('cmd_upload_csv', {
    path, fingerprint: header.fingerprint, selected,
  })
}
