import '@testing-library/jest-dom/vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import type { ObjectiveSpec } from '../../interview.types'
import { ObjectiveSpecHeader } from './ObjectiveSpecHeader'

const spec: ObjectiveSpec = {
  objective_text: 'Prediksi pelanggan yang berhenti berlangganan',
  problem_type: 'classification',
  target_column: 'churn',
  algorithm: 'Random Forest',
}

afterEach(cleanup)

describe('ObjectiveSpecHeader', () => {
  it.each(['single', undefined, null] as const)(
    'shows the selected algorithm when training_mode is %s',
    training_mode => {
      render(<ObjectiveSpecHeader
        spec={{ ...spec, training_mode, multi_model_candidates: ['Random Forest', 'XGBoost'] }}
        currentDisplayAlgo="Random Forest"
      />)

      expect(screen.getByText('Algoritma Terpilih')).toBeInTheDocument()
      expect(screen.getByText('Random Forest')).toBeInTheDocument()
      expect(screen.queryByText('Strategi Pelatihan')).not.toBeInTheDocument()
      expect(screen.queryByText(/Multi-Model|Baseline:|^Model:/)).not.toBeInTheDocument()
    },
  )

  it.each([
    { candidates: ['Random Forest', 'XGBoost'] },
    { candidates: ['Random Forest', 'XGBoost', 'Support Vector Machine (SVM)', 'Neural Network (MLP Classifier)'] },
  ])('shows multi-model strategy, count and all candidates for $candidates', ({ candidates }) => {
    render(<ObjectiveSpecHeader
      spec={{ ...spec, training_mode: 'multi', multi_model_candidates: candidates }}
      currentDisplayAlgo="Random Forest"
    />)

    expect(screen.getByText('Strategi Pelatihan')).toBeInTheDocument()
    expect(screen.getByText(`Multi-Model (${candidates.length} Model)`)).toBeInTheDocument()
    expect(screen.getByText(`Model: ${candidates.join(', ')}`)).toBeInTheDocument()
    expect(screen.getByText('Baseline: Random Forest')).toBeInTheDocument()
    expect(screen.queryByText('Algoritma Terpilih')).not.toBeInTheDocument()
  })

  it.each([
    { candidates: [] },
    { candidates: null },
    { candidates: undefined },
  ])('handles empty or missing candidates: $candidates', ({ candidates }) => {
    render(<ObjectiveSpecHeader
      spec={{ ...spec, training_mode: 'multi', multi_model_candidates: candidates }}
      currentDisplayAlgo="Random Forest"
    />)

    expect(screen.getByText('Multi-Model (0 Model)')).toBeInTheDocument()
    expect(screen.queryByText(/^Model:/)).not.toBeInTheDocument()
  })

  it.each([null, undefined])('omits the baseline when algorithm is %s', algorithm => {
    render(<ObjectiveSpecHeader
      spec={{ ...spec, algorithm, training_mode: 'multi', multi_model_candidates: ['XGBoost', 'SVM'] }}
      currentDisplayAlgo="Belum dipilih"
    />)

    expect(screen.getByText('Multi-Model (2 Model)')).toBeInTheDocument()
    expect(screen.getByText('Model: XGBoost, SVM')).toBeInTheDocument()
    expect(screen.queryByText(/Baseline:|Belum dipilih/)).not.toBeInTheDocument()
  })

  it('formats problem types with spaces', () => {
    render(<ObjectiveSpecHeader
      spec={{ ...spec, problem_type: 'MULTICLASS_CLASSIFICATION' }}
      currentDisplayAlgo="Random Forest"
    />)

    expect(screen.getByText('MULTICLASS CLASSIFICATION')).toBeInTheDocument()
    expect(screen.queryByText('MULTICLASS_CLASSIFICATION')).not.toBeInTheDocument()
  })

  it('shows a placeholder for an empty problem type', () => {
    render(<ObjectiveSpecHeader
      spec={{ ...spec, problem_type: '' }}
      currentDisplayAlgo="Random Forest"
    />)

    expect(screen.getByText('-')).toBeInTheDocument()
  })
})
