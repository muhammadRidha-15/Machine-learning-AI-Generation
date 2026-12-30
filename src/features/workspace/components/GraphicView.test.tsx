// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { usePipelineStore } from '../../../stores/pipeline'
import type { DatasetProfile, PlannedStep, StepResult } from '../../../types'
import { GraphicView } from './GraphicView'

function makeResult(overrides: Partial<StepResult>): StepResult {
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

function makeStep(id: string, step_type: string, step_name: string, result: StepResult): PlannedStep {
  return {
    id,
    step_type,
    step_name,
    step_order: 1,
    reason: '',
    status: 'success',
    execution_result: result,
  }
}

const profile: DatasetProfile = {
  shape: [10, 4],
  columns: ['age', 'income', 'city', 'review'],
  dtypes: {},
  missing_values: {},
  missing_ratio: {},
  numeric_cols: ['age', 'income'],
  categorical_cols: ['city'],
  text_cols: ['review'],
  unique_counts: {},
  sample: [],
  problem_type: 'classification',
  target_candidates: [],
}

describe('GraphicView gallery (TICK-954)', () => {
  beforeEach(() => {
    usePipelineStore.setState(usePipelineStore.getInitialState(), true)
  })

  afterEach(() => {
    cleanup()
    usePipelineStore.setState(usePipelineStore.getInitialState(), true)
  })

  it('shows preprocessing richImages from a successful step with its step name', () => {
    const step = makeStep('s1', 'outlier_removal', 'Penanganan Outlier', makeResult({
      execution_output: {
        preview: null,
        error: null,
        diagnostics: { execution_count: 1, states: [], discarded_display_count: 0, truncated: false },
        displays: [{ mime_type: 'image/png', data: 'cHJlcA==', is_base64: true }],
      },
    }))
    usePipelineStore.setState({ datasetProfile: profile, plannedSteps: [step] })

    render(<GraphicView />)

    expect(screen.getByText('Galeri Grafik Step')).toBeInTheDocument()
    const img = screen.getByAltText('Penanganan Outlier: outlier removal')
    expect(img).toHaveAttribute('src', 'data:image/png;base64,cHJlcA==')
    expect(screen.getByText('Penanganan Outlier')).toBeInTheDocument()
  })

  it('keeps evaluation result.plots visible and dedupes identical images', () => {
    const evaluation = makeStep('s2', 'plot_confusion_matrix', 'Matriks Kebingungan', makeResult({
      plots: { confusion_matrix: 'ZHVw' },
    }))
    const duplicate = makeStep('s3', 'plot_confusion_matrix', 'Matriks Duplikat', makeResult({
      plots: { confusion_matrix: 'ZHVw' },
    }))
    usePipelineStore.setState({ datasetProfile: profile, plannedSteps: [evaluation, duplicate] })

    render(<GraphicView />)

    expect(screen.getByText('Confusion Matrix')).toBeInTheDocument()
    expect(screen.getByText('Matriks Kebingungan')).toBeInTheDocument()
    expect(screen.getByText('1 Grafik')).toBeInTheDocument()
    expect(screen.getByAltText('Matriks Kebingungan: Confusion Matrix')).toBeInTheDocument()
  })

  it('renders Teks segment conditionally and stays safe for legacy profiles without text_cols', () => {
    usePipelineStore.setState({ datasetProfile: profile, plannedSteps: [] })
    const { unmount } = render(<GraphicView />)
    expect(screen.getByText('Teks (1)')).toBeInTheDocument()
    unmount()

    const legacyProfile = { ...profile, text_cols: undefined } as unknown as DatasetProfile
    usePipelineStore.setState({ datasetProfile: legacyProfile, plannedSteps: [] })
    render(<GraphicView />)
    expect(screen.queryByText(/Teks \(/)).not.toBeInTheDocument()
    expect(screen.getByText('Numerik (2)')).toBeInTheDocument()
  })

  it('opens the lightbox dialog with the clicked image', () => {
    const step = makeStep('s1', 'outlier_removal', 'Penanganan Outlier', makeResult({
      execution_output: {
        preview: null,
        error: null,
        diagnostics: { execution_count: 1, states: [], discarded_display_count: 0, truncated: false },
        displays: [{ mime_type: 'image/png', data: 'bGlnaHRib3g=', is_base64: true }],
      },
    }))
    usePipelineStore.setState({ datasetProfile: profile, plannedSteps: [step] })

    render(<GraphicView />)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    fireEvent.click(screen.getByAltText('Penanganan Outlier: outlier removal'))

    const dialog = screen.getByRole('dialog')
    const lightboxImg = within(dialog).getByRole('img')
    expect(lightboxImg).toHaveAttribute('src', 'data:image/png;base64,bGlnaHRib3g=')
  })
})
