// filepath: src/features/workspace/components/GraphicView.test.tsx
import '@testing-library/jest-dom/vitest'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import type { DatasetProfile, PlannedStep, StepResult } from '../../../types'
import { usePipelineStore } from '../../../stores/pipeline'
import { GraphicView } from './GraphicView'

const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

function profile(textCols: string[]): DatasetProfile {
  return {
    shape: [10, 3],
    columns: ['a', 'b', 'c'],
    dtypes: {},
    missing_values: {},
    missing_ratio: {},
    numeric_cols: ['a'],
    categorical_cols: ['b'],
    text_cols: textCols,
    unique_counts: {},
    sample: [],
    problem_type: 'classification',
    target_candidates: ['c'],
  }
}

function stepResult(overrides: Partial<StepResult> = {}): StepResult {
  return {
    success: true,
    stdout: '',
    stderr: '',
    output_csv_path: null,
    new_profile: null,
    execution_time_ms: 1,
    generated_script: '',
    provider_used: 'system',
    ...overrides,
  }
}

function plannedStep(overrides: Partial<PlannedStep> = {}): PlannedStep {
  return {
    id: 'step-1',
    step_type: 'outlier_removal',
    step_name: 'Tangani Outlier',
    step_order: 1,
    reason: '',
    status: 'success',
    ...overrides,
  }
}

function richImageResult(): StepResult {
  return stepResult({
    execution_output: {
      preview: null,
      displays: [{ mime_type: 'image/png', data: PNG, is_base64: true }],
      error: null,
      diagnostics: { execution_count: 1, states: [], discarded_display_count: 0, truncated: false },
    },
  })
}

beforeEach(() => {
  usePipelineStore.setState({ datasetProfile: null, plannedSteps: [] })
})

afterEach(() => {
  cleanup()
  usePipelineStore.setState({ datasetProfile: null, plannedSteps: [] })
})

describe('GraphicView step plot gallery', () => {
  it('shows inline preprocessing rich images with their origin step name', () => {
    usePipelineStore.setState({
      datasetProfile: profile([]),
      plannedSteps: [plannedStep({ execution_result: richImageResult() })],
    })

    render(<GraphicView />)

    expect(screen.getByText('Galeri Grafik Step')).toBeInTheDocument()
    expect(screen.getByAltText('Grafik Diagnostik')).toHaveAttribute(
      'src',
      `data:image/png;base64,${PNG}`,
    )
    expect(screen.getByText('Tangani Outlier')).toBeInTheDocument()
  })

  it('keeps evaluation plots visible without regression', () => {
    usePipelineStore.setState({
      datasetProfile: profile([]),
      plannedSteps: [
        plannedStep({
          id: 'step-plot',
          step_type: 'plot_confusion_matrix',
          step_name: 'Confusion Matrix Step',
          execution_result: stepResult({
            plots: { confusion_matrix: `data:image/png;base64,${PNG}` },
          }),
        }),
      ],
    })

    render(<GraphicView />)

    expect(screen.getByAltText('Confusion Matrix')).toBeInTheDocument()
    expect(screen.getByText('Confusion Matrix Step')).toBeInTheDocument()
  })

  it('preserves individual plot titles on multi-plot evaluation steps', () => {
    const PNG_2 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
    usePipelineStore.setState({
      datasetProfile: profile([]),
      plannedSteps: [
        plannedStep({
          id: 'step-eval',
          step_type: 'evaluation',
          step_name: 'Evaluasi Model',
          execution_result: stepResult({
            plots: {
              confusion_matrix: `data:image/png;base64,${PNG}`,
              roc_curve: `data:image/png;base64,${PNG_2}`,
            },
          }),
        }),
      ],
    })

    render(<GraphicView />)

    expect(screen.getByAltText('Confusion Matrix')).toBeInTheDocument()
    expect(screen.getByAltText('ROC Curve')).toBeInTheDocument()
    expect(screen.queryByAltText('evaluation')).not.toBeInTheDocument()
  })

  it('renders a Teks segment only when text_cols is present', () => {
    usePipelineStore.setState({ datasetProfile: profile(['c']), plannedSteps: [] })
    const { unmount } = render(<GraphicView />)
    expect(screen.getByText('Teks (1)')).toBeInTheDocument()
    unmount()

    const legacy = profile([])
    delete (legacy as Partial<DatasetProfile>).text_cols
    usePipelineStore.setState({ datasetProfile: legacy, plannedSteps: [] })
    render(<GraphicView />)
    expect(screen.queryByText(/^Teks \(/)).not.toBeInTheDocument()
    expect(screen.getByText('Numerik (1)')).toBeInTheDocument()
  })

  it('opens the lightbox dialog with the clicked image', () => {
    usePipelineStore.setState({
      datasetProfile: profile([]),
      plannedSteps: [
        plannedStep({
          id: 'step-plot',
          step_type: 'plot_confusion_matrix',
          step_name: 'Confusion Matrix Step',
          execution_result: stepResult({
            plots: { confusion_matrix: `data:image/png;base64,${PNG}` },
          }),
        }),
      ],
    })

    render(<GraphicView />)
    fireEvent.click(screen.getByAltText('Confusion Matrix'))

    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByRole('img', { name: 'Confusion Matrix Step: Confusion Matrix' })).toHaveAttribute(
      'src',
      `data:image/png;base64,${PNG}`,
    )
  })
})
