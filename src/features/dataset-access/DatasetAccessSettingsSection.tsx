// filepath: src/features/dataset-access/DatasetAccessSettingsSection.tsx

import { forwardRef, useEffect, useImperativeHandle, useState, type ReactNode } from 'react'
import { LuDatabase, LuEye, LuShieldCheck } from 'react-icons/lu'
import { Badge, Card } from '../../shared/components/ui'
import { usePipelineStore } from '../../stores/pipeline'
import type { SettingsPanelHandle } from '../settings/settings.types'
import { DATASET_ACCESS_MODE_LABELS, type DatasetAccessMode } from './datasetAccess.types'

const MODES: Array<{
  id: DatasetAccessMode
  icon: ReactNode
  description: string
}> = [
  {
    id: 'structure_only',
    icon: <LuDatabase size={18} />,
    description:
      'Kirim metadata saja. Contoh baris dan nilai kategori teratas tidak disertakan dalam prompt AI.',
  },
  {
    id: 'sample_data',
    icon: <LuEye size={18} />,
    description:
      'Izinkan profil dataset saat ini, termasuk sample terbatas dan nilai kategori teratas.',
  },
]

export interface DatasetAccessSettingsSectionProps {
  onDirtyChange?: (isDirty: boolean) => void
}

export const DatasetAccessSettingsSection = forwardRef<
  SettingsPanelHandle,
  DatasetAccessSettingsSectionProps
>(function DatasetAccessSettingsSection({ onDirtyChange }, ref) {
  const storedMode = usePipelineStore((s) => s.datasetAccessMode)
  const saveDatasetAccessMode = usePipelineStore((s) => s.saveDatasetAccessMode)
  const hasProject = usePipelineStore((s) => Boolean(s.datasetProfile))
  const [draftMode, setDraftMode] = useState<DatasetAccessMode | null>(storedMode)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    setDraftMode(storedMode)
  }, [storedMode])

  const isDirty = hasProject && storedMode !== 'reviewed_columns' && draftMode !== storedMode
  useEffect(() => {
    onDirtyChange?.(isDirty)
  }, [isDirty, onDirtyChange])

  useImperativeHandle(
    ref,
    () => ({
      validate: async () => {
        if (hasProject && !draftMode) {
          return { valid: false, error: 'Pilih mode akses data terlebih dahulu.' }
        }
        return { valid: true }
      },
      save: async () => {
        if (storedMode === 'reviewed_columns' || !hasProject || !draftMode || draftMode === storedMode) {
          return { success: true }
        }
        try {
          await saveDatasetAccessMode(draftMode)
          setError(null)
          return { success: true }
        } catch (err) {
          const message = String(err)
          setError(message)
          return { success: false, error: message }
        }
      },
    }),
    [draftMode, hasProject, saveDatasetAccessMode, storedMode]
  )

  if (storedMode === 'reviewed_columns') {
    return (
      <Card className="space-y-2 p-4">
        <h3 className="text-sm font-semibold text-text-primary">Kolom yang dibagikan ke AI</h3>
        <p className="text-sm text-text-secondary">
          AI menggunakan data dari kolom yang dipertahankan saat impor. Untuk mengubah pilihan, impor ulang CSV.
        </p>
      </Card>
    )
  }

  return (
    <div className="flex flex-col gap-4 text-sm text-text-primary">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-text-primary">Izin Akses Data AI</h3>
        <Badge variant={hasProject ? 'primary' : 'neutral'}>
          {hasProject ? 'Proyek aktif' : 'Belum ada proyek'}
        </Badge>
      </div>

      <Card className="flex flex-col gap-3 p-4">
        <div className="flex items-start gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <LuShieldCheck size={20} />
          </div>
          <p className="text-xs leading-relaxed text-text-secondary">
            Pilihan berlaku untuk panggilan AI berikutnya pada proyek ini. Dataset CSV lokal
            tidak diubah dan tidak dihapus. Provider fallback tetap dapat menerima prompt yang
            sama.
          </p>
        </div>

        <div className="grid gap-2">
          {MODES.map((mode) => {
            const checked = draftMode === mode.id
            return (
              <label
                key={mode.id}
                className={`flex items-start gap-3 rounded-lg border p-3 transition-colors ${
                  checked
                    ? 'border-primary bg-primary/5'
                    : 'border-border bg-surface hover:bg-surface-hover'
                } ${!hasProject ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'}`}
              >
                <input
                  type="radio"
                  name="dataset-access-settings-mode"
                  className="mt-0.5 h-4 w-4 accent-[var(--color-primary)]"
                  checked={checked}
                  disabled={!hasProject}
                  onChange={() => setDraftMode(mode.id)}
                />
                <span className="flex-1">
                  <span className="flex items-center gap-2 text-sm font-medium text-text-primary">
                    {mode.icon}
                    {DATASET_ACCESS_MODE_LABELS[mode.id]}
                  </span>
                  <span className="mt-1 block text-xs leading-relaxed text-text-secondary">
                    {mode.description}
                  </span>
                </span>
              </label>
            )
          })}
        </div>

        {!hasProject && (
          <p className="text-xs text-text-tertiary">
            Upload atau buka proyek untuk mengatur izin akses data.
          </p>
        )}

        {error && (
          <p role="alert" className="rounded-lg border border-error/30 bg-error/10 p-3 text-xs text-error">
            {error}
          </p>
        )}
      </Card>
    </div>
  )
})

DatasetAccessSettingsSection.displayName = 'DatasetAccessSettingsSection'
