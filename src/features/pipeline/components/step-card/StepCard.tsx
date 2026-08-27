// filepath: src/features/pipeline/components/step-card/StepCard.tsx
import type { PlannedStep } from '../../../../types'
import { useStepCardPresenter } from '../../hooks/useStepCardPresenter'
import { StepCardHeader } from './StepCardHeader'
import { StepTechniqueSelector } from './StepTechniqueSelector'
import { StepParameterPanel } from './StepParameterPanel'
import { StepExplanation } from './StepExplanation'
import { StepScriptSection } from './StepScriptSection'
import { StepResultSection } from './StepResultSection'
import { StepDataPreview } from './StepDataPreview'
import { StepActionBar } from './StepActionBar'
import { StepCascadeDialog } from './StepCascadeDialog'
import { StepCardSkeleton } from './StepCardSkeleton'

interface StepCardProps {
  step: PlannedStep
  locked?: boolean
  fullEditMode?: boolean
  fullEditScript?: string
  onFullEditScriptChange?: (stepId: string, script: string) => void
}

export function StepCard(props: StepCardProps) {
  const { step, locked = false, fullEditMode = false } = props
  const p = useStepCardPresenter(props)

  if (p.isRegenerating) {
    return <StepCardSkeleton stepName={step.step_name} techniqueName={p.pendingTechnique || p.selectedTechnique} />
  }

  return (
    <div
      id={`step-${step.id}`}
      style={{
        backgroundColor: 'var(--color-surface)',
        border: p.result?.success === false
          ? '2px solid var(--color-error)'
          : `1px solid ${p.result?.success ? 'var(--color-primary)' : 'var(--color-border)'}`,
        borderRadius: '12px',
        overflow: 'hidden',
        opacity: locked ? 0.5 : 1,
        cursor: locked ? 'not-allowed' : 'default',
      }}
    >
      <StepCardHeader
        step={step}
        locked={locked}
        statusColor={p.statusColor}
        statusLabel={p.statusLabel}
        isSuccess={p.result?.success === true}
      />

      {!locked && (
        <StepTechniqueSelector
          techniques={p.techniques}
          selectedTechnique={p.selectedTechnique}
          appliedTechnique={p.appliedTechnique}
          pendingTechnique={p.pendingTechnique}
          recommendedTechnique={step.recommended_technique}
          techniqueReason={step.technique_reason}
          isRegenerating={p.isRegenerating}
          onSelectTechnique={p.setSelectedTechnique}
          onRequestChange={() => p.setPendingTechnique(p.selectedTechnique)}
          onConfirmChange={p.handleConfirmTechniqueChange}
          onCancelChange={() => p.setPendingTechnique(null)}
        />
      )}

      {!locked && p.parameters.length > 0 && (
        <StepParameterPanel
          parameters={p.parameters}
          onApplyParameters={p.handleApplyParameters}
          disabled={p.running || p.isLoading}
        />
      )}

      {!locked && (
        <StepExplanation
          explanationText={p.explanationText}
          visible={p.explanationVisible}
          onToggle={() => p.setExplanationVisible(v => !v)}
        />
      )}

      {!locked && (
        <StepScriptSection
          script={p.script}
          stepName={step.step_name}
          scriptVisible={p.scriptVisible}
          editMode={fullEditMode || p.isSingleEditing}
          isSingleEditing={p.isSingleEditing}
          editedScript={p.editedScript}
          running={p.running}
          onToggleScript={() => p.setScriptVisible(v => !v)}
          onStartSingleEdit={p.handleStartSingleEdit}
          onApplySingleEdit={p.handleApplySingleEdit}
          onCancelSingleEdit={p.handleCancelSingleEdit}
          onScriptChange={p.handleScriptChange}
          onRerun={p.handleRerun}
        />
      )}

      {!locked && (
        <StepResultSection
          result={p.result}
          running={p.running}
          status={step.status}
        />
      )}

      {!locked && (
        <StepDataPreview
          sampleData={p.sampleData}
          secondaryProfiles={p.secondaryProfiles}
          visible={p.previewVisible}
          onToggle={() => p.setPreviewVisible(v => !v)}
        />
      )}

      {!locked && (
        <StepActionBar
          stepType={step.step_type}
          script={p.script}
          result={p.result}
          decided={p.decided}
          running={p.running}
          isLoading={p.isLoading}
          onDownloadDataset={p.handleDownloadDataset}
          onRequestCascade={() => p.setShowCascadeDialog(true)}
          fullEditMode={fullEditMode}
          onRunStep={p.handleRun}
          onApproveStep={p.handleApprove}
        />
      )}

      <StepCascadeDialog
        stepName={step.step_name}
        open={p.showCascadeDialog}
        onClose={() => p.setShowCascadeDialog(false)}
        onConfirm={p.handleConfirmCascade}
      />
    </div>
  )
}
