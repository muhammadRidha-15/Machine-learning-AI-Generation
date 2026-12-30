import { LuArrowRight, LuTriangleAlert } from 'react-icons/lu'
import { Button, Card } from '../../../shared/components/ui'
import { usePipelineStore } from '../../../stores/pipeline'
import { isSupportedAlgorithm } from '../../../types/algorithms'
import type { ObjectiveSpec } from '../interview.types'
import { useAlgorithmDraft } from '../hooks/useAlgorithmDraft'
import { getAlgorithmOptions } from '../getAlgorithmOptions'
import { ObjectiveSpecHeader, AlgorithmSelectionGrid, PipelinePlanPreview } from './spec-card'
import { TrainingStrategy } from './spec-card/TrainingStrategy'
import { AlgorithmChangeModal } from './spec-card/AlgorithmChangeModal'

export interface ObjectiveSpecCardProps {
  spec: ObjectiveSpec
  onEdit?: () => void
  onConfirm?: () => void
  isConfirmLoading?: boolean
  isPlanningPreview?: boolean
  showActions?: boolean
  confirmText?: string
}

export function ObjectiveSpecCard({ spec, onEdit, onConfirm, isConfirmLoading = false, showActions = true,
  confirmText = 'Setuju & Jalankan Pipeline' }: ObjectiveSpecCardProps) {
  const state = usePipelineStore()
  const draft = useAlgorithmDraft(spec, isConfirmLoading)
  const hasPlan = state.previewPlan.length > 0 || state.plannedSteps.length > 0
  const isPreviewPhase = showActions && state.previewPlan.length > 0 && state.plannedSteps.length === 0
  const isLocked = !showActions || state.plannedSteps.length > 0
  const invalidDraft = draft.validationError !== null
  const buildPlan = () => {
    if (draft.busy || draft.modalOpen || invalidDraft || (hasPlan && draft.dirty)) return
    void state.buildPreviewPlan({ ...draft.activeSpec, algorithm: draft.draft.algorithm,
      training_mode: draft.draft.mode, multi_model_candidates: [...draft.draft.candidates] })
  }
  const options = getAlgorithmOptions(draft.activeSpec, state.algorithmRecommendation, state.datasetAlgorithmCandidates, draft.taskType)
  const legacyAlgorithms = [
    draft.activeAlgorithm,
    ...(draft.activeSpec.training_mode === 'multi' ? draft.activeSpec.multi_model_candidates ?? [] : []),
  ].filter((name): name is string => Boolean(name) && !isSupportedAlgorithm(name))
  const uniqueLegacyAlgorithms = [...new Set(legacyAlgorithms)]
  return (
    <Card className="mt-3 flex min-w-0 flex-col gap-3 border-primary bg-ground p-4">
      <ObjectiveSpecHeader spec={draft.activeSpec} currentDisplayAlgo={draft.activeAlgorithm || 'Belum dipilih'} />
      {uniqueLegacyAlgorithms.length > 0 && (
        <div role="alert" className="flex items-start gap-2 rounded-md border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-900 dark:text-amber-200">
          <LuTriangleAlert className="mt-0.5 shrink-0" aria-hidden="true" />
          <p className="m-0 leading-relaxed">
            Algoritma lama <strong>{uniqueLegacyAlgorithms.join(', ')}</strong> tidak lagi didukung.
            Pilih salah satu dari {draft.taskType.defaultCandidates.length} model inti ({draft.taskType.defaultCandidates.join(', ')}) sebelum melatih ulang.
          </p>
        </div>
      )}
      {!isLocked && <>
        <TrainingStrategy mode={draft.draft.mode} algorithm={draft.draft.algorithm} candidates={draft.draft.candidates}
          taskType={draft.taskType} disabled={draft.busy || draft.modalOpen}
          onMode={mode => draft.edit({ mode })} onCandidates={candidates => draft.edit({ candidates })} />
        <AlgorithmSelectionGrid scoredAlgorithms={options} selectedAlgorithm={draft.draft.algorithm}
          currentDisplayAlgo={draft.activeAlgorithm} onSelectAlgorithm={algorithm => draft.edit({ algorithm })}
          isMultiModel={draft.draft.mode === 'multi'} disabled={draft.busy || draft.modalOpen} />
      </>}
      {isPreviewPhase && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-text-secondary" aria-live="polite">
            {draft.dirty ? `Draft: ${draft.draft.mode === 'multi' ? 'Multi-Model' : draft.draft.algorithm}. Belum diterapkan.` : 'Pilihan sesuai konfigurasi aktif.'}
          </p>
          <div className="flex gap-2">
            <Button variant="secondary" size="sm" disabled={!draft.dirty || draft.busy} onClick={draft.cancel}>Batalkan</Button>
            <Button size="sm" disabled={!draft.dirty || draft.busy || invalidDraft} isLoading={draft.applying} onClick={() => void draft.apply()}>Ubah</Button>
          </div>
        </div>
      )}
      {draft.error && <p role="alert" className="break-words text-sm text-error">{draft.error}</p>}
      {draft.validationError && <p className="text-sm text-error">{draft.validationError}</p>}
      {draft.info && <p role="status" className="text-sm text-text-secondary">{draft.info}</p>}
      {showActions && <>
        <fieldset disabled={draft.busy || draft.modalOpen || invalidDraft || (hasPlan && draft.dirty)} className="min-w-0" aria-label="Rencana pipeline aktif">
          <PipelinePlanPreview isPlanningPreview={state.isPlanningPreview} previewPlan={state.previewPlan}
            planningPreviewError={state.planningPreviewError}
            onRetry={buildPlan} onBuildPlan={buildPlan} />
        </fieldset>
        <div className="flex flex-wrap justify-end gap-2 pt-1">
          {onEdit && <Button variant="secondary" disabled={draft.busy} onClick={onEdit}>Ubah / Tanya Lagi</Button>}
          {onConfirm && state.previewPlan.length > 0 && <Button disabled={draft.busy || draft.dirty || invalidDraft}
            isLoading={isConfirmLoading} onClick={onConfirm} rightIcon={<LuArrowRight />}>{confirmText}</Button>}
        </div>
      </>}
      <AlgorithmChangeModal isOpen={draft.modalOpen} busy={draft.applying} onClose={draft.closeModal} onConfirm={() => void draft.apply(true)} />
    </Card>
  )
}
