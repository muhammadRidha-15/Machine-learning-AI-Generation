// filepath: src/features/dataset-access/DatasetAccessConsentModal.tsx

import { useEffect, useRef, useState, type RefObject } from 'react'
import { LuCheck, LuDatabase, LuShieldCheck, LuTriangleAlert } from 'react-icons/lu'
import { Badge, Button } from '../../shared/components/ui'
import { Modal } from '../../shared/components/ui/Modal'
import { usePipelineStore } from '../../stores/pipeline'
import { datasetAccessService } from './datasetAccess.service'
import { DATASET_ACCESS_MODE_LABELS, type DatasetAccessMode } from './datasetAccess.types'

const PROVIDER_LABELS: Record<string, string> = {
  '9router': '9Router',
  gemini: 'Gemini',
  antigravity: 'Antigravity',
}

interface DatasetAccessConsentModalProps {
  onConfirmed?: () => void
}

export function DatasetAccessConsentModal({ onConfirmed }: DatasetAccessConsentModalProps) {
  const isOpen = usePipelineStore((s) => s.isDatasetAccessModalOpen)
  const saveDatasetAccessMode = usePipelineStore((s) => s.saveDatasetAccessMode)
  const [selected, setSelected] = useState<DatasetAccessMode>('structure_only')
  const [hasChosen, setHasChosen] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [activeProvider, setActiveProvider] = useState<string | null>(null)
  const structureRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!isOpen) return
    setSelected('structure_only')
    setHasChosen(false)
    setIsSaving(false)
    setError(null)
    let cancelled = false
    void datasetAccessService
      .getActiveProvider()
      .then((provider) => { if (!cancelled) setActiveProvider(provider) })
      .catch(() => { if (!cancelled) setActiveProvider(null) })
    return () => { cancelled = true }
  }, [isOpen])

  if (!isOpen) return null

  const providerLabel = activeProvider ? (PROVIDER_LABELS[activeProvider] ?? activeProvider) : 'provider aktif'

  const handleConfirm = async () => {
    if (!hasChosen || isSaving) return
    setIsSaving(true)
    setError(null)
    try {
      await saveDatasetAccessMode(selected)
      onConfirmed?.()
    } catch (err) {
      setError(String(err))
      setIsSaving(false)
    }
  }

  return (
    <Modal.Root
      isOpen={isOpen}
      onClose={() => {}}
      closeOnBackdropClick={false}
      closeOnEscape={false}
      size="lg"
      role="alertdialog"
      initialFocusRef={structureRef}
      titleId="dataset-access-consent-title"
    >
      <Modal.Header className="bg-[var(--color-sage-bg)]">
        <div className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <LuShieldCheck size={20} />
          </span>
          <div>
            <Modal.Title id="dataset-access-consent-title" className="text-base font-semibold">
              Izin Akses Data untuk AI
            </Modal.Title>
            <Modal.Description className="mt-0.5 text-xs text-text-secondary">
              Pilih apa yang boleh dikirim ke provider AI untuk proyek ini.
            </Modal.Description>
          </div>
        </div>
      </Modal.Header>

      <Modal.Body className="space-y-4 p-6">
        <div className="flex items-start gap-2.5 rounded-lg border border-border bg-surface-subtle p-3 text-xs text-text-secondary">
          <LuDatabase size={16} className="mt-0.5 shrink-0 text-primary" />
          <p className="leading-relaxed">
            Dataset CSV tetap tersimpan lokal dan tidak diubah. Pilihan ini hanya mengatur isi
            prompt profil dataset yang dikirim ke <strong>{providerLabel}</strong>. Router AI
            dapat memakai provider fallback, sehingga provider lain yang dikonfigurasi juga
            mungkin menerima prompt yang sama.
          </p>
        </div>

        <div className="grid gap-3">
          <AccessOption
            inputRef={structureRef}
            checked={selected === 'structure_only'}
            onSelect={() => { setSelected('structure_only'); setHasChosen(true) }}
            title={DATASET_ACCESS_MODE_LABELS.structure_only}
            badge="Disarankan"
            description="Hanya metadata: nama kolom, tipe data, jumlah baris/kolom, missing value, cardinality, tipe masalah, dan kandidat target. Contoh baris dan nilai kategori teratas tidak dikirim."
          />
          <AccessOption
            checked={selected === 'sample_data'}
            onSelect={() => { setSelected('sample_data'); setHasChosen(true) }}
            title={DATASET_ACCESS_MODE_LABELS.sample_data}
            description="Profil dataset saat ini boleh dikirim, termasuk contoh baris terbatas dan nilai kategori teratas yang sudah dibatasi oleh profiling."
          />
        </div>

        <div className="flex items-start gap-2.5 rounded-lg border border-warning/30 bg-warning/10 p-3 text-xs text-warning">
          <LuTriangleAlert size={16} className="mt-0.5 shrink-0" />
          <p className="leading-relaxed">
            Provider fallback dapat digunakan bila provider utama gagal. Jangan pilih
            &quot;Izinkan contoh data&quot; bila isi dataset bersifat sensitif.
          </p>
        </div>

        {error && (
          <p role="alert" className="rounded-lg border border-error/30 bg-error/10 p-3 text-xs text-error">
            {error}
          </p>
        )}
      </Modal.Body>

      <Modal.Footer className="justify-between bg-surface-subtle">
        <p className="text-xs text-text-tertiary">
          Wajib dipilih sebelum panggilan AI berbasis dataset.
        </p>
        <Button
          onClick={handleConfirm}
          disabled={!hasChosen || isSaving}
          isLoading={isSaving}
          leftIcon={<LuCheck size={14} />}
        >
          Simpan Pilihan
        </Button>
      </Modal.Footer>
    </Modal.Root>
  )
}

interface AccessOptionProps {
  checked: boolean
  onSelect: () => void
  title: string
  description: string
  badge?: string
  inputRef?: RefObject<HTMLInputElement | null>
}

function AccessOption({ checked, onSelect, title, description, badge, inputRef }: AccessOptionProps) {
  return (
    <label
      className={`flex cursor-pointer items-start gap-3 rounded-xl border p-4 transition-colors ${
        checked ? 'border-primary bg-primary/5' : 'border-border bg-surface hover:bg-surface-hover'
      }`}
    >
      <input
        ref={inputRef}
        type="radio"
        name="dataset-access-mode"
        className="mt-1 h-4 w-4 accent-[var(--color-primary)]"
        checked={checked}
        onChange={onSelect}
        onClick={onSelect}
      />
      <span className="flex-1">
        <span className="flex items-center gap-2">
          <span className="text-sm font-semibold text-text-primary">{title}</span>
          {badge && <Badge variant="success">{badge}</Badge>}
        </span>
        <span className="mt-1 block text-xs leading-relaxed text-text-secondary">{description}</span>
      </span>
    </label>
  )
}
