import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { usePipelineStore } from '../../../../stores/pipeline'
import { canDeleteStep, DeleteStepButton } from './DeleteStepButton'

describe('DeleteStepButton', () => {
  const deleteStep = vi.fn()

  beforeEach(() => {
    deleteStep.mockReset().mockResolvedValue(undefined)
    usePipelineStore.setState({ deleteStep, isLoading: false })
  })

  it('allows pending and failed non-anchor steps only', () => {
    expect(canDeleteStep('pending', 'drop_columns')).toBe(true)
    expect(canDeleteStep('failed', 'drop_columns')).toBe(true)
    expect(canDeleteStep('success', 'drop_columns')).toBe(false)
    expect(canDeleteStep('running', 'drop_columns')).toBe(false)
    for (const anchor of ['load_data', 'split_data', 'train_test_data', 'training', 'model_comparison', 'evaluation']) {
      expect(canDeleteStep('pending', anchor)).toBe(false)
      expect(canDeleteStep('failed', anchor)).toBe(false)
    }
  })

  it('renders for a failed non-anchor step and deletes after confirmation', async () => {
    render(<DeleteStepButton stepId="drop-1" status="failed" stepType="drop_columns" />)

    fireEvent.click(screen.getByTitle('Hapus Step'))
    fireEvent.click(screen.getByRole('button', { name: 'Hapus' }))

    await waitFor(() => expect(deleteStep).toHaveBeenCalledWith('drop-1'))
  })

  it('hides for successful steps and mandatory anchors', () => {
    const { rerender, container } = render(
      <DeleteStepButton stepId="drop-1" status="success" stepType="drop_columns" />,
    )
    expect(container.querySelector('button')).toBeNull()

    for (const anchor of ['load_data', 'split_data', 'train_test_data', 'training', 'model_comparison', 'evaluation']) {
      rerender(<DeleteStepButton stepId="anchor" status="failed" stepType={anchor} />)
      expect(container.querySelector('button')).toBeNull()
    }

    rerender(<DeleteStepButton stepId="scale" status="pending" stepType="scaling" />)
    expect(screen.getByTitle('Hapus Step')).toBeTruthy()
  })
})
