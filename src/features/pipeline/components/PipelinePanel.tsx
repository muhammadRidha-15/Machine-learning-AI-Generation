import { useMemo } from 'react'
import { usePipelineStore } from '../../../stores/pipeline'
import { createInitialLoadStep } from '../pipeline.service'
import { PipelineStepList } from './PipelineStepList'
import { PipelineHeaderActions } from './PipelineHeaderActions'
import { AddCustomStepButton } from './step-manipulation/AddCustomStepButton'
import { CustomStepReviewModal } from './CustomStepReviewModal'

export function PipelinePanel() {
  const csvPath = usePipelineStore((s) => s.csvPath)
  const datasetProfile = usePipelineStore((s) => s.datasetProfile)
  const secondaryFiles = usePipelineStore((s) => s.secondaryFiles)
  const plannedSteps = usePipelineStore((s) => s.plannedSteps)

  const initialLoadStep = useMemo(() => {
    if (!datasetProfile) return null
    return createInitialLoadStep(datasetProfile, csvPath, secondaryFiles)
  }, [datasetProfile, csvPath, secondaryFiles])

  const hasFullPipeline = plannedSteps.some((s) => s.step_type !== 'load_data')
  const displaySteps = plannedSteps.length > 0 ? plannedSteps : (initialLoadStep ? [initialLoadStep] : [])

  if (!hasFullPipeline) {
    if (!datasetProfile || displaySteps.length === 0) return null
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
        <PipelineStepList steps={displaySteps} />
        <PipelineHeaderActions />
      </div>
    )
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      <PipelineStepList steps={plannedSteps} />
      <AddCustomStepButton />
      <CustomStepReviewModal />
    </div>
  )
}
