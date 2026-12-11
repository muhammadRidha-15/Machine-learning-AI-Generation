import { useEffect, useState } from 'react'
import { LuSparkles } from 'react-icons/lu'
import { Badge, Button, Input, Modal, Select } from '../../../../shared/components/ui'
import { tauriInvoke } from '../../../../shared/utils/tauri'
import { usePipelineStore } from '../../../../stores/pipeline'
import type { StepCatalogEntry, StepPhase } from '../../../../types'

interface CustomStepModalProps {
  onClose: () => void
  targetPosition?: number
}

type InsertMode = 'catalog' | 'custom' | 'ai_generate'

const PHASE_LABELS: Record<StepPhase, string> = {
  pre_split: 'Pre-Split',
  post_split_feature: 'Post-Split Feature',
  post_training: 'Post-Training',
}

export function CustomStepModal({ onClose, targetPosition }: CustomStepModalProps) {
  const [name, setName] = useState('')
  const [mode, setMode] = useState<InsertMode>('catalog')
  const [prompt, setPrompt] = useState('')
  const [catalog, setCatalog] = useState<StepCatalogEntry[]>([])
  const [selectedStepType, setSelectedStepType] = useState('')
  const [catalogLoaded, setCatalogLoaded] = useState(false)

  const addCustomStep = usePipelineStore((s) => s.addCustomStep)
  const insertStep = usePipelineStore((s) => s.insertStep)
  const plannedStepsLength = usePipelineStore((s) => s.plannedSteps.length)
  const isLoading = usePipelineStore((s) => s.isLoading)

  useEffect(() => {
    let active = true
    tauriInvoke<StepCatalogEntry[]>('cmd_list_step_catalog')
      .then((entries) => {
        if (!active) return
        const insertable = entries.filter((entry) => entry.step_type !== 'load_data')
        setCatalog(insertable)
        if (insertable.length > 0) {
          setSelectedStepType(insertable[0].step_type)
          setName((prev) => prev || insertable[0].display_name)
        } else {
          setMode('custom')
        }
      })
      .catch(() => {
        if (!active) return
        setCatalog([])
        setMode('custom')
      })
      .finally(() => {
        if (active) setCatalogLoaded(true)
      })
    return () => {
      active = false
    }
  }, [])

  const selectedEntry = catalog.find((entry) => entry.step_type === selectedStepType) ?? null

  const handleSelectCatalogStep = (nextType: string) => {
    const previousEntry = selectedEntry
    setSelectedStepType(nextType)
    const nextEntry = catalog.find((entry) => entry.step_type === nextType)
    if (nextEntry && (!name.trim() || name === previousEntry?.display_name)) {
      setName(nextEntry.display_name)
    }
  }

  const canSubmit =
    !isLoading &&
    Boolean(name.trim()) &&
    (mode === 'catalog'
      ? Boolean(selectedEntry)
      : mode === 'ai_generate'
        ? Boolean(prompt.trim())
        : true)

  const handleConfirm = async () => {
    if (!canSubmit) return
    if (mode === 'catalog' && selectedEntry) {
      const pos = typeof targetPosition === 'number' ? targetPosition : plannedStepsLength
      await insertStep({
        step_type: selectedEntry.step_type,
        step_name: name.trim(),
        target_position: pos,
        reason: selectedEntry.description,
      })
      onClose()
      return
    }

    await addCustomStep(
      name.trim(),
      mode === 'ai_generate' ? 'ai_generate' : 'custom',
      prompt.trim(),
      targetPosition,
    )
    onClose()
  }

  return (
    <Modal isOpen onClose={onClose} size="sm" closeOnEscape={!isLoading} closeOnBackdropClick={!isLoading}>
      <Modal.Header>
        <Modal.Title>Sisipkan Langkah Pipeline</Modal.Title>
        <Modal.CloseButton aria-label="Tutup dialog tambah step" />
      </Modal.Header>

      <Modal.Body className="flex flex-col gap-4">
        <div>
          <label className="block text-sm font-medium text-text-secondary mb-1.5">
            Sumber Langkah
          </label>
          <Select
            aria-label="Sumber Langkah"
            value={mode}
            onChange={(e) => setMode(e.target.value as InsertMode)}
          >
            {catalog.length > 0 && <option value="catalog">Dari Katalog Step</option>}
            <option value="custom">Custom (Kode Manual)</option>
            <option value="ai_generate">AI Generate Kode</option>
          </Select>
        </div>

        {mode === 'catalog' && catalog.length > 0 && (
          <div>
            <label className="block text-sm font-medium text-text-secondary mb-1.5">
              Jenis Step Katalog
            </label>
            <Select
              aria-label="Jenis Step Katalog"
              value={selectedStepType}
              onChange={(e) => handleSelectCatalogStep(e.target.value)}
            >
              {catalog.map((entry) => (
                <option key={entry.step_type} value={entry.step_type}>
                  {entry.display_name} ({entry.step_type})
                </option>
              ))}
            </Select>
            {selectedEntry && (
              <div className="mt-2 rounded-md border border-border bg-ground px-3 py-2 text-xs text-text-secondary flex flex-col gap-1">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <Badge variant="neutral" size="sm">
                    {PHASE_LABELS[selectedEntry.phase]}
                  </Badge>
                  <Badge
                    variant={
                      selectedEntry.origin === 'builtin'
                        ? 'primary'
                        : selectedEntry.origin === 'custom'
                          ? 'success'
                          : 'warning'
                    }
                    size="sm"
                  >
                    {selectedEntry.origin === 'builtin'
                      ? 'Built-in'
                      : selectedEntry.origin === 'custom'
                        ? 'Promoted'
                        : 'Kandidat Sesi'}
                  </Badge>
                </div>
                <p className="m-0 leading-relaxed">{selectedEntry.description}</p>
              </div>
            )}
          </div>
        )}

        <div>
          <label className="block text-sm font-medium text-text-secondary mb-1.5">
            Nama Step
          </label>
          <Input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={
              catalogLoaded && mode === 'catalog'
                ? 'Nama tampilan step'
                : 'Contoh: Custom Feature Extraction'
            }
            autoFocus
          />
        </div>

        {mode === 'ai_generate' && (
          <div>
            <label className="flex items-center gap-1.5 text-sm font-medium text-primary mb-1.5">
              <LuSparkles size={14} /> Instruksi untuk AI
            </label>
            <textarea
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="Deskripsikan apa yang ingin dilakukan oleh kode ini (misal: 'Hapus baris yang mengandung nilai ekstrem pada kolom age')..."
              rows={3}
              className="w-full rounded-md border border-border bg-ground px-3 py-2 text-sm text-text-primary outline-none focus:border-primary focus:ring-1 focus:ring-primary resize-y font-inherit"
            />
          </div>
        )}
      </Modal.Body>

      <Modal.Footer className="gap-2">
        <Button variant="outline" onClick={onClose} disabled={isLoading}>
          Batal
        </Button>
        <Button variant="primary" onClick={handleConfirm} disabled={!canSubmit} isLoading={isLoading}>
          {mode === 'ai_generate' ? 'Generate & Tambahkan' : 'Tambahkan'}
        </Button>
      </Modal.Footer>
    </Modal>
  )
}
