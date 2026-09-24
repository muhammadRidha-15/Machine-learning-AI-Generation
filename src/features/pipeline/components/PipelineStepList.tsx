import type { PlannedStep } from '../../../types'
import { StepCard } from './step-card/StepCard'
import { InsertStepInlineButton } from './step-manipulation/InsertStepInlineButton'

interface PipelineStepListProps {
  steps: PlannedStep[]
}

export function isStepLocked(steps: PlannedStep[], index: number): boolean {
  if (index === 0) return false
  const current = steps[index]
  if (current.step_type === 'download_model') {
    const allPrevFinished = steps.slice(0, index).every((s) => s.status === 'success' || s.execution_result?.success === true)
    return !allPrevFinished
  }
  const prev = steps[index - 1]
  const isPrevSuccess = prev.status === 'success' || prev.execution_result?.success === true
  return !isPrevSuccess
}

export function PipelineStepList({ steps }: PipelineStepListProps) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      {steps.map((step, index) => {
        const isLocked = isStepLocked(steps, index)
        const showInlineInsert = index > 0
        return (
          <div key={step.id} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            {showInlineInsert && <InsertStepInlineButton targetPosition={index} />}
            <StepCard step={step} locked={isLocked} />
          </div>
        )
      })}
    </div>
  )
}
