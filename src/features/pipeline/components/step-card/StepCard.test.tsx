// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { PlannedStep } from '../../../../types'

vi.mock('@tauri-apps/api/event', () => ({
  listen: vi.fn(() => Promise.resolve(() => {})),
}))
vi.mock('@tauri-apps/plugin-dialog', () => ({ save: vi.fn() }))
vi.mock('../../../../shared/utils/tauri', () => ({ tauriInvoke: vi.fn() }))

import { usePipelineStore } from '../../../../stores/pipeline'
import { StepCard } from './StepCard'
import { StepCardSkeleton } from './StepCardSkeleton'

const runningStep: PlannedStep = {
  id: 'step-1',
  step_type: 'training',
  step_name: 'Training Model',
  step_order: 2,
  status: 'running',
  reason: 'Latih model',
}

describe('TICK-958 manual cancel UI', () => {
  const cancelStepExecution = vi.fn().mockResolvedValue(undefined)

  beforeEach(() => {
    vi.clearAllMocks()
    usePipelineStore.setState({
      plannedSteps: [runningStep],
      isLoading: true,
      cancellingStepIds: [],
      cancelStepExecution,
    } as any)
  })

  afterEach(() => cleanup())

  it('shows Hentikan on StepCard loading state and calls cancel for that step', () => {
    render(<StepCard step={runningStep} />)
    expect(screen.getByText('Eksekusi sedang berlangsung')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Hentikan' }))
    expect(cancelStepExecution).toHaveBeenCalledWith('step-1')
  })

  it('shows stopping indicator while cancel is in flight on StepCard', () => {
    usePipelineStore.setState({ cancellingStepIds: ['step-1'] } as any)
    render(<StepCard step={runningStep} />)
    const button = screen.getByRole('button', { name: 'Menghentikan...' })
    expect(button).toBeDisabled()
  })

  it('shows Hentikan on StepCardSkeleton during regeneration and calls cancel', () => {
    const onCancel = vi.fn()
    render(<StepCardSkeleton stepName="Training Model" techniqueName="RandomForest" onCancel={onCancel} />)
    fireEvent.click(screen.getByRole('button', { name: 'Hentikan' }))
    expect(onCancel).toHaveBeenCalledOnce()
  })

  it('shows stopping indicator on StepCardSkeleton when cancelling', () => {
    render(<StepCardSkeleton stepName="Training Model" cancelling onCancel={vi.fn()} />)
    expect(screen.getByRole('button', { name: 'Menghentikan...' })).toBeDisabled()
  })

  it('renders skeleton with cancel wired through StepCard while regenerating', () => {
    usePipelineStore.setState({ regeneratingStepIds: ['step-1'] } as any)
    render(<StepCard step={runningStep} />)
    fireEvent.click(screen.getByRole('button', { name: 'Hentikan' }))
    expect(cancelStepExecution).toHaveBeenCalledWith('step-1')
  })
})
